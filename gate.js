// 58.8 海寓 線上訂房後台（Cloudflare Worker + D1）
// 整個檔案複製貼上到 Cloudflare Worker 的編輯器即可。
// 需要的設定（在 Cloudflare 後台設定，不要寫在這裡）：
//   D1 資料庫綁定名稱：DB
//   密碼（Secret）：ADMIN_PASSWORD   ← 管理後台登入密碼
//   選填：RESEND_API_KEY、NOTIFY_EMAIL ← 有新訂單時寄 Email 通知你

// ===== 你可以改的設定 =====
const ROOMS = {
  '1': { name: '1號 親子房', weekday: 2700, weekend: 4500, tags: '球池、浴缸、陽台' },
  '2': { name: '2號 雙人房', weekday: 1800, weekend: 3000, tags: '淋浴' },
  '3': { name: '3號 四人房', weekday: 2700, weekend: 4500, tags: '浴缸、陽台' },
  '5': { name: '5號 雙人房', weekday: 1800, weekend: 3000, tags: '淋浴' },
};
const HOLD_HOURS = 48;       // 沒匯款的訂單保留幾小時
const DEPOSIT_RATE = 0.3;    // 訂金比例（0.3 = 30%，1 = 全額）
const MAX_NIGHTS = 14;       // 一次最多訂幾晚
const BOOK_AHEAD_DAYS = 365; // 最遠可以訂到幾天後
// ===== 設定結束 =====

const DAY = 86400000;
let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      room TEXT NOT NULL,
      checkin TEXT NOT NULL,
      checkout TEXT NOT NULL,
      nights INTEGER NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      line_id TEXT,
      guests INTEGER,
      pets INTEGER DEFAULT 0,
      note TEXT,
      total INTEGER NOT NULL,
      deposit INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      expires_at INTEGER
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS nights (
      room TEXT NOT NULL,
      date TEXT NOT NULL,
      booking_id INTEGER,
      PRIMARY KEY (room, date)
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS holidays (date TEXT PRIMARY KEY)`),
  ]);
  schemaReady = true;
}

// ---------- 日期工具（全部用台灣時間） ----------
function todayTW() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}
function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}
function addDays(s, n) {
  return new Date(Date.parse(s + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
}
function nightList(checkin, checkout) {
  const out = [];
  for (let d = checkin; d < checkout; d = addDays(d, 1)) out.push(d);
  return out;
}
function isSaturday(s) {
  return new Date(s + 'T00:00:00Z').getUTCDay() === 6;
}

// ---------- 回應工具 ----------
function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password',
    'Access-Control-Max-Age': '86400',
  };
}
function json(env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env) },
  });
}
function fail(env, message, status = 400) {
  return json(env, { ok: false, error: message }, status);
}
function clean(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

// ---------- 共用查詢 ----------
async function releaseExpired(db) {
  const now = Date.now();
  await db.batch([
    db.prepare(`DELETE FROM nights WHERE booking_id IN
      (SELECT id FROM bookings WHERE status = 'pending' AND expires_at < ?)`).bind(now),
    db.prepare(`UPDATE bookings SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`).bind(now),
  ]);
}
async function holidaySet(db, from, to) {
  const r = await db.prepare('SELECT date FROM holidays WHERE date >= ? AND date <= ?').bind(from, to).all();
  return new Set(r.results.map((x) => x.date));
}
function priceFor(roomId, nights, holidays) {
  const room = ROOMS[roomId];
  const detail = nights.map((d) => {
    const weekend = isSaturday(d) || holidays.has(d);
    return { date: d, weekend, price: weekend ? room.weekend : room.weekday };
  });
  const total = detail.reduce((s, x) => s + x.price, 0);
  return { detail, total, deposit: Math.ceil((total * DEPOSIT_RATE) / 100) * 100 };
}
function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let s = 'HY';
  for (const b of bytes) s += chars[b % chars.length];
  return s;
}

// ---------- 客人用的 API ----------
async function apiInfo(env) {
  const from = todayTW();
  const hol = await holidaySet(env.DB, from, addDays(from, BOOK_AHEAD_DAYS + 30));
  return json(env, {
    ok: true, today: from, rooms: ROOMS, holdHours: HOLD_HOURS, depositRate: DEPOSIT_RATE,
    maxNights: MAX_NIGHTS, bookAheadDays: BOOK_AHEAD_DAYS, holidays: [...hol],
  });
}

async function apiAvailability(env, url) {
  const from = url.searchParams.get('from') || todayTW();
  const to = url.searchParams.get('to') || addDays(from, BOOK_AHEAD_DAYS + 30);
  if (!isDate(from) || !isDate(to) || daysBetween(from, to) > 800) return fail(env, '日期格式不對');
  const r = await env.DB.prepare(`SELECT n.room, n.date FROM nights n
      LEFT JOIN bookings b ON b.id = n.booking_id
      WHERE n.date >= ? AND n.date <= ?
        AND (n.booking_id IS NULL OR b.status = 'confirmed' OR (b.status = 'pending' AND b.expires_at > ?))`)
    .bind(from, to, Date.now()).all();
  const taken = {};
  for (const id of Object.keys(ROOMS)) taken[id] = [];
  for (const row of r.results) if (taken[row.room]) taken[row.room].push(row.date);
  return json(env, { ok: true, taken });
}

async function apiBook(env, request, ctx) {
  let body;
  try { body = await request.json(); } catch { return fail(env, '資料格式不對'); }
  if (body.website) return fail(env, '送出失敗'); // 防機器人欄位

  const room = clean(body.room, 4);
  const checkin = clean(body.checkin, 10);
  const checkout = clean(body.checkout, 10);
  const name = clean(body.name, 30);
  const phone = clean(body.phone, 20).replace(/[\s-]/g, '');
  const lineId = clean(body.line, 40);
  const guests = Math.max(1, Math.min(10, parseInt(body.guests, 10) || 1));
  const pets = body.pets ? 1 : 0;
  const note = clean(body.note, 300);

  if (!ROOMS[room]) return fail(env, '請選擇房間');
  if (!isDate(checkin) || !isDate(checkout)) return fail(env, '請選擇入住和退房日期');
  const today = todayTW();
  const n = daysBetween(checkin, checkout);
  if (checkin < today) return fail(env, '入住日期已經過了');
  if (n < 1) return fail(env, '退房日期要在入住日期之後');
  if (n > MAX_NIGHTS) return fail(env, `一次最多可以訂 ${MAX_NIGHTS} 晚，更長請直接來電`);
  if (daysBetween(today, checkin) > BOOK_AHEAD_DAYS) return fail(env, '這個日期還沒開放訂房');
  if (!name) return fail(env, '請填寫姓名');
  if (!/^\+?\d{8,15}$/.test(phone)) return fail(env, '請填寫正確的手機號碼');

  const db = env.DB;
  await releaseExpired(db);

  const pending = await db.prepare(`SELECT COUNT(*) AS c FROM bookings WHERE phone = ? AND status = 'pending'`)
    .bind(phone).first();
  if (pending && pending.c >= 3) return fail(env, '這支電話已經有 3 筆還沒匯款的訂單，請先來電確認');

  const nights = nightList(checkin, checkout);
  const hol = await holidaySet(db, checkin, checkout);
  const price = priceFor(room, nights, hol);
  const now = Date.now();
  const expires = now + HOLD_HOURS * 3600000;
  const code = makeCode();

  const stmts = [
    db.prepare(`INSERT INTO bookings (code, room, checkin, checkout, nights, name, phone, line_id, guests, pets, note,
      total, deposit, status, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`)
      .bind(code, room, checkin, checkout, n, name, phone, lineId, guests, pets, note, price.total, price.deposit, now, expires),
    ...nights.map((d) =>
      db.prepare(`INSERT INTO nights (room, date, booking_id) VALUES (?, ?, (SELECT id FROM bookings WHERE code = ?))`)
        .bind(room, d, code)),
  ];
  try {
    await db.batch(stmts); // 全部成功或全部取消，避免重複訂房
  } catch (e) {
    if (String(e).includes('UNIQUE') || String(e).includes('constraint')) {
      return fail(env, '這幾天剛好被訂走了，請重新選擇日期', 409);
    }
    throw e;
  }

  if (env.RESEND_API_KEY && env.NOTIFY_EMAIL) {
    ctx.waitUntil(notify(env, { code, room, checkin, checkout, n, name, phone, lineId, guests, pets, note, price }));
  }
  return json(env, {
    ok: true, code, room, roomName: ROOMS[room].name, checkin, checkout, nights: n,
    total: price.total, deposit: price.deposit, detail: price.detail, expiresAt: expires,
  });
}

async function notify(env, b) {
  const lines = [
    `訂單編號：${b.code}`,
    `房間：${ROOMS[b.room].name}`,
    `日期：${b.checkin} 入住，${b.checkout} 退房（${b.n} 晚）`,
    `姓名：${b.name}`,
    `電話：${b.phone}`,
    `LINE：${b.lineId || '—'}`,
    `人數：${b.guests}　寵物：${b.pets ? '有' : '無'}`,
    `備註：${b.note || '—'}`,
    `總價：$${b.price.total}　訂金：$${b.price.deposit}`,
    ``,
    `請在 ${HOLD_HOURS} 小時內聯絡客人提供匯款資訊，收到款項後到管理後台按「確認」。`,
  ];
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.NOTIFY_FROM || '海寓訂房 <onboarding@resend.dev>',
        to: [env.NOTIFY_EMAIL],
        subject: `【海寓新訂單】${b.name} ${b.checkin} ${ROOMS[b.room].name}`,
        text: lines.join('\n'),
      }),
    });
  } catch (e) { /* 通知失敗不影響訂單 */ }
}

// ---------- 管理後台 API ----------
async function checkAdmin(env, request) {
  const given = request.headers.get('X-Admin-Password') || '';
  const real = env.ADMIN_PASSWORD || '';
  if (!real) return '還沒有設定 ADMIN_PASSWORD';
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(real)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  if (diff !== 0) {
    await new Promise((r) => setTimeout(r, 800));
    return '密碼不對';
  }
  return null;
}

async function apiAdmin(env, request, path, url) {
  const err = await checkAdmin(env, request);
  if (err) return fail(env, err, 401);
  const db = env.DB;
  await releaseExpired(db);
  let body = {};
  if (request.method === 'POST') { try { body = await request.json(); } catch { body = {}; } }

  if (path === 'login') return json(env, { ok: true });

  if (path === 'bookings') {
    const since = addDays(todayTW(), -60);
    const r = await db.prepare(`SELECT * FROM bookings WHERE checkout >= ? ORDER BY
        CASE status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END, checkin ASC, id DESC LIMIT 300`)
      .bind(since).all();
    return json(env, { ok: true, rooms: ROOMS, bookings: r.results, now: Date.now() });
  }

  if (path === 'calendar') {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || daysBetween(from, to) > 120) return fail(env, '日期格式不對');
    const r = await db.prepare(`SELECT n.room, n.date, n.booking_id, b.code, b.name, b.status FROM nights n
        LEFT JOIN bookings b ON b.id = n.booking_id WHERE n.date >= ? AND n.date <= ?`).bind(from, to).all();
    const hol = await holidaySet(db, from, to);
    return json(env, { ok: true, rooms: ROOMS, nights: r.results, holidays: [...hol] });
  }

  if (path === 'confirm' || path === 'cancel') {
    const id = parseInt(body.id, 10);
    const b = await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first();
    if (!b) return fail(env, '找不到這筆訂單', 404);
    if (path === 'confirm') {
      if (b.status === 'confirmed') return json(env, { ok: true });
      if (b.status !== 'pending') return fail(env, '這筆訂單已經過期或取消，房間可能已被釋出，請請客人重新訂房');
      await db.prepare(`UPDATE bookings SET status = 'confirmed', expires_at = NULL WHERE id = ?`).bind(id).run();
    } else {
      await db.batch([
        db.prepare('DELETE FROM nights WHERE booking_id = ?').bind(id),
        db.prepare(`UPDATE bookings SET status = 'cancelled', expires_at = NULL WHERE id = ?`).bind(id),
      ]);
    }
    return json(env, { ok: true });
  }

  if (path === 'extend') {
    const id = parseInt(body.id, 10);
    const hours = Math.max(1, Math.min(168, parseInt(body.hours, 10) || 24));
    const r = await db.prepare(`UPDATE bookings SET expires_at = expires_at + ? WHERE id = ? AND status = 'pending'`)
      .bind(hours * 3600000, id).run();
    if (!r.meta.changes) return fail(env, '只有等待匯款的訂單可以延長');
    return json(env, { ok: true });
  }

  if (path === 'close' || path === 'open') {
    const rooms = body.room === 'all' ? Object.keys(ROOMS) : [String(body.room)];
    if (!rooms.every((x) => ROOMS[x])) return fail(env, '房間不對');
    const from = body.from, to = body.to || body.from;
    if (!isDate(from) || !isDate(to) || to < from || daysBetween(from, to) > 120) return fail(env, '日期不對');
    const dates = nightList(from, addDays(to, 1));
    const stmts = [];
    for (const rm of rooms) for (const d of dates) {
      stmts.push(path === 'close'
        ? db.prepare('INSERT OR IGNORE INTO nights (room, date, booking_id) VALUES (?, ?, NULL)').bind(rm, d)
        : db.prepare('DELETE FROM nights WHERE room = ? AND date = ? AND booking_id IS NULL').bind(rm, d));
    }
    await db.batch(stmts);
    return json(env, { ok: true });
  }

  if (path === 'holiday') {
    if (!isDate(body.date)) return fail(env, '日期不對');
    await db.prepare(body.on ? 'INSERT OR IGNORE INTO holidays (date) VALUES (?)' : 'DELETE FROM holidays WHERE date = ?')
      .bind(body.date).run();
    return json(env, { ok: true });
  }

  return fail(env, '找不到這個功能', 404);
}

// ---------- 入口 ----------
export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (!env.DB) return fail(env, '還沒有綁定 D1 資料庫（名稱要叫 DB）', 500);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    try {
      await ensureSchema(env.DB);
      if (path === '' || path === '/') return json(env, { ok: true, message: '海寓訂房系統運作中' });
      if (path === '/api/info' && request.method === 'GET') return await apiInfo(env);
      if (path === '/api/availability' && request.method === 'GET') return await apiAvailability(env, url);
      if (path === '/api/book' && request.method === 'POST') return await apiBook(env, request, ctx);
      if (path.startsWith('/api/admin/')) return await apiAdmin(env, request, path.slice(11), url);
      return fail(env, '找不到', 404);
    } catch (e) {
      return fail(env, '系統忙碌，請稍後再試或直接來電', 500);
    }
  },
  async scheduled(event, env) {
    await ensureSchema(env.DB);
    await releaseExpired(env.DB);
  },
};
