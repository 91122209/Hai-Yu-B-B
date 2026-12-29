/* 58.8 海寓 線上訂房（放在 booking.html 用） */
(function () {
  // ↓↓↓ 設定好 Cloudflare 之後，把你的 Worker 網址貼在這裡（最後不要有 /）
  var API_URL = 'https://withered-rice-d12bhaiyu-booking.b121174098.workers.dev';
  // ↑↑↑ 例如 'https://haiyu-booking.你的帳號.workers.dev'

  var box = document.getElementById('online-booking');
  if (!box) return;
  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var S = { info: null, taken: {}, room: null, checkin: null, checkout: null, month: null, sending: false };

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (attrs[k] == null) continue;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function addDays(s, n) { return new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function dow(s) { return new Date(s + 'T00:00:00Z').getUTCDay(); }
  function nice(s) { var p = s.split('-'); return (+p[1]) + '/' + (+p[2]) + '（' + WEEK[dow(s)] + '）'; }
  function isWeekend(s) { return dow(s) === 6 || S.info.holidays.indexOf(s) >= 0; }
  function isTaken(room, d) {
    if (room === 'all') return Object.keys(S.info.rooms).some(function (id) { return isTaken(id, d); });
    return (S.taken[room] || []).indexOf(d) >= 0;
  }
  function roomOf(id) { return id === 'all' ? S.info.whole : S.info.rooms[id]; }
  function roomIds() { var ids = Object.keys(S.info.rooms); if (S.info.whole) ids.push('all'); return ids; }
  function nightsOf(a, b) { var out = []; for (var d = a; d < b; d = addDays(d, 1)) out.push(d); return out; }
  function maxDate() { return addDays(S.info.today, S.info.bookAheadDays); }

  function api(path, opts) {
    return fetch(API_URL + path, opts).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: '系統忙碌，請稍後再試' }; });
    });
  }

  function offline(msg) {
    box.innerHTML = '';
    box.appendChild(el('div', { class: 'ob-card ob-off' }, [
      el('p', { text: msg || '線上訂房暫時無法使用，請直接來電或加 LINE 訂房。' }),
      el('a', { class: 'ob-btn', href: 'tel:0937636773', text: '來電 0937-636-773' }),
    ]));
  }

  function load() {
    if (!API_URL) { offline('線上訂房即將開放，目前請來電或加 LINE 訂房。'); return; }
    box.innerHTML = '<div class="ob-card ob-loading">正在讀取空房…</div>';
    Promise.all([api('/api/info'), api('/api/availability')]).then(function (r) {
      if (!r[0].ok || !r[1].ok) return offline();
      S.info = r[0]; S.taken = r[1].taken;
      if (!S.month) S.month = S.info.today.slice(0, 7);
      render();
    }).catch(function () { offline(); });
  }

  function refreshTaken() {
    return api('/api/availability').then(function (r) { if (r.ok) S.taken = r.taken; });
  }

  // ---------- 畫面 ----------
  function render() {
    box.innerHTML = '';
    box.appendChild(stepRooms());
    if (S.room) box.appendChild(stepDates());
    if (S.room && S.checkin && S.checkout) box.appendChild(stepForm());
    box.appendChild(lookupCard());
  }

  // ---------- 查詢訂單／回報匯款 ----------
  function lookupCard() {
    var wrap = el('details', { class: 'ob-card ob-lookup' }, [el('summary', { text: '已經訂過了？查看匯款資訊、回報匯款' })]);
    var form = el('form', { class: 'ob-form', novalidate: '' });
    form.appendChild(el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: '訂單編號' }),
      el('input', { name: 'code', maxlength: '8', placeholder: 'HY 開頭的 8 碼', autocapitalize: 'characters', autocomplete: 'off' })]));
    form.appendChild(el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: '訂房時填的手機' }),
      el('input', { name: 'phone', type: 'tel', inputmode: 'tel', maxlength: '20', autocomplete: 'tel' })]));
    var err = el('p', { class: 'ob-err', role: 'alert' });
    var btn = el('button', { type: 'submit', class: 'ob-btn', text: '查詢' });
    form.appendChild(err); form.appendChild(btn);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var code = form.elements.code.value.trim().toUpperCase(), phone = form.elements.phone.value;
      if (!code || !phone) { err.textContent = '請填訂單編號和手機'; return; }
      btn.disabled = true; err.textContent = '';
      api('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code, phone: phone }) })
        .then(function (res) { btn.disabled = false; if (res.ok) { S.lastPhone = phone; done(res); } else err.textContent = res.error || '查不到'; })
        .catch(function () { btn.disabled = false; err.textContent = '網路連線有問題，請稍後再試'; });
    });
    wrap.appendChild(form);
    return wrap;
  }

  function stepRooms() {
    var wrap = el('div', { class: 'ob-card' }, [el('h3', { text: '1. 選擇房間' })]);
    var grid = el('div', { class: 'ob-rooms', role: 'radiogroup', 'aria-label': '選擇房間' });
    roomIds().forEach(function (id) {
      var r = roomOf(id);
      var on = S.room === id;
      grid.appendChild(el('button', {
        type: 'button', class: 'ob-room' + (on ? ' on' : '') + (id === 'all' ? ' whole' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false',
        onclick: function () {
          S.room = id;
          if (S.checkin && S.checkout && nightsOf(S.checkin, S.checkout).some(function (d) { return isTaken(id, d); })) {
            S.checkin = S.checkout = null;
          }
          render();
          var cal = box.querySelector('.ob-cal-card'); if (cal && !S.checkin) cal.scrollIntoView({ behavior: 'smooth', block: 'start' });
        },
      }, [
        el('span', { class: 'ob-room-name', text: r.name }),
        el('span', { class: 'ob-room-tags', text: r.tags }),
        el('span', { class: 'ob-room-price', text: '平日 ' + money(r.weekday) + '｜假日 ' + money(r.weekend) }),
        id === 'all' ? el('span', { class: 'ob-room-price', text: r.baseGuests + ' 人以內，超過每人每晚 +' + money(r.extraPerPerson) }) : null,
        id === 'all' ? el('span', { class: 'ob-room-price', text: (S.info.kidAge || 6) + ' 歲以下不佔床免費' }) : null,
      ]));
    });
    wrap.appendChild(grid);
    return wrap;
  }

  function stepDates() {
    var wrap = el('div', { class: 'ob-card ob-cal-card' }, [el('h3', { text: '2. 選擇日期' })]);
    var hint = !S.checkin ? '請點選「入住」日期' : !S.checkout ? '請點選「退房」日期（再按一次入住日可以取消）' : '';
    wrap.appendChild(el('p', { class: 'ob-hint', 'aria-live': 'polite', text: hint || (nice(S.checkin) + ' 入住 → ' + nice(S.checkout) + ' 退房，共 ' + nightsOf(S.checkin, S.checkout).length + ' 晚') }));

    var y = +S.month.slice(0, 4), m = +S.month.slice(5, 7);
    var minMonth = S.info.today.slice(0, 7), maxMonth = maxDate().slice(0, 7);
    function shift(k) { var d = new Date(Date.UTC(y, m - 1 + k, 1)); S.month = d.toISOString().slice(0, 7); render(); }
    var head = el('div', { class: 'ob-cal-head' }, [
      el('button', { type: 'button', class: 'ob-nav', 'aria-label': '上個月', onclick: function () { shift(-1); }, text: '‹' }),
      el('strong', { text: y + ' 年 ' + m + ' 月' }),
      el('button', { type: 'button', class: 'ob-nav', 'aria-label': '下個月', onclick: function () { shift(1); }, text: '›' }),
    ]);
    if (S.month <= minMonth) head.children[0].disabled = true;
    if (S.month >= maxMonth) head.children[2].disabled = true;
    wrap.appendChild(head);

    var grid = el('div', { class: 'ob-cal' });
    WEEK.forEach(function (w, i) { grid.appendChild(el('div', { class: 'ob-wk' + (i === 6 ? ' sat' : ''), text: w })); });
    var first = S.month + '-01';
    for (var i = 0; i < dow(first); i++) grid.appendChild(el('div'));
    var r = roomOf(S.room);
    for (var d = first; d.slice(0, 7) === S.month; d = addDays(d, 1)) grid.appendChild(dayCell(d, r));
    wrap.appendChild(grid);
    wrap.appendChild(el('div', { class: 'ob-legend' }, [
      el('span', {}, [el('i', { class: 'lg-free' }), '可訂']),
      el('span', {}, [el('i', { class: 'lg-wkd' }), '假日價']),
      el('span', {}, [el('i', { class: 'lg-full' }), '已訂滿']),
    ]));
    if (S.checkin) wrap.appendChild(el('button', { type: 'button', class: 'ob-link', text: '重新選日期', onclick: function () { S.checkin = S.checkout = null; render(); } }));
    return wrap;
  }

  function dayCell(d, r) {
    var past = d < S.info.today, tooFar = d > maxDate();
    var taken = isTaken(S.room, d);
    var wk = isWeekend(d);
    var cls = 'ob-day';
    var canClick = false, label = '';
    if (!S.checkin || S.checkout) {
      // 選入住日：這一晚要有空
      canClick = !past && !tooFar && !taken;
    } else {
      // 選退房日：入住日之後，中間每一晚都要有空
      if (d > S.checkin && nightsOf(S.checkin, d).length <= S.info.maxNights) {
        canClick = !nightsOf(S.checkin, d).some(function (x) { return isTaken(S.room, x); });
      }
      if (d <= S.checkin && !past && !taken) canClick = true; // 改選較早的入住日，或再按一次取消
    }
    if (d === S.checkin || d === S.checkout) canClick = true; // 已選的日期可以再按一次取消
    if (past || tooFar) cls += ' past';
    else if (taken) cls += ' full';
    if (wk && !past && !taken) cls += ' wkd';
    if (d === S.checkin) { cls += ' sel start'; label = '入住'; }
    if (d === S.checkout) { cls += ' sel end'; label = '退房'; }
    if (S.checkin && S.checkout && d > S.checkin && d < S.checkout) cls += ' mid';
    var sub = label || (past || tooFar ? '' : taken ? '已訂' : money(wk ? r.weekend : r.weekday));
    var b = el('button', {
      type: 'button', class: cls, 'aria-label': nice(d) + (taken ? ' 已訂滿' : '') + (label ? ' ' + label : ''),
      onclick: function () { pick(d); },
    }, [el('span', { class: 'n', text: String(+d.slice(8)) }), el('span', { class: 's', text: sub })]);
    if (!canClick) b.disabled = true;
    return b;
  }

  function pick(d) {
    if (d === S.checkout) { S.checkout = null; render(); return; }            // 再按一次退房日：取消退房
    if (d === S.checkin) { S.checkin = S.checkout = null; render(); return; } // 再按一次入住日：全部取消
    if (!S.checkin || S.checkout || d < S.checkin) { S.checkin = d; S.checkout = null; }
    else S.checkout = d;
    render();
    if (S.checkout) { var f = box.querySelector('.ob-form-card'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  }

  function calcPrice(guests) {
    var r = roomOf(S.room);
    var extra = S.room === 'all' ? Math.max(0, guests - r.baseGuests) * r.extraPerPerson : 0;
    var nights = nightsOf(S.checkin, S.checkout), total = 0, rows = [];
    nights.forEach(function (d) {
      var p = (isWeekend(d) ? r.weekend : r.weekday) + extra; total += p;
      rows.push({ d: d, p: p });
    });
    return { r: r, nights: nights, rows: rows, total: total, extra: extra, deposit: Math.ceil(total * S.info.depositRate / 100) * 100 };
  }

  function summary(guests) {
    var c = calcPrice(guests);
    return el('div', { class: 'ob-sum' }, [
      el('p', { class: 'ob-sum-room', text: c.r.name }),
      el('p', { text: nice(S.checkin) + ' 15:00 後入住 → ' + nice(S.checkout) + ' 11:00 前退房' }),
      el('ul', {}, c.rows.map(function (x) {
        return el('li', {}, [el('span', { text: nice(x.d) + (isWeekend(x.d) ? ' 假日' : ' 平日') }), el('span', { text: money(x.p) })]);
      })),
      c.extra ? el('p', { class: 'ob-note', text: '已含加人費：' + (guests - c.r.baseGuests) + ' 人 × ' + money(c.r.extraPerPerson) + '，每晚 +' + money(c.extra) }) : null,
      el('p', { class: 'ob-total' }, [el('span', { text: '共 ' + c.nights.length + ' 晚' }), el('strong', { text: money(c.total) })]),
      el('p', { class: 'ob-dep', text: S.info.depositRate >= 1 ? '需匯全額 ' + money(c.total) : '訂金 ' + money(c.deposit) + '（房價 ' + Math.round(S.info.depositRate * 100) + '%），餘款入住時付清' }),
    ]);
  }

  function stepForm() {
    var whole = S.room === 'all';
    var wrap = el('div', { class: 'ob-card ob-form-card' }, [el('h3', { text: '3. 填寫資料' })]);
    var defGuests = whole ? S.info.whole.baseGuests : (S.room === '3' || S.room === '1' ? 4 : 2);
    var sum = summary(defGuests);
    wrap.appendChild(sum);

    var form = el('form', { class: 'ob-form', novalidate: '' });
    function field(label, input, note) {
      return el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: label }), input, note ? el('span', { class: 'ob-note', text: note }) : null]);
    }
    form.appendChild(field('姓名 *', el('input', { name: 'name', required: '', maxlength: '30', autocomplete: 'name' })));
    form.appendChild(field('手機 *', el('input', { name: 'phone', required: '', type: 'tel', inputmode: 'tel', maxlength: '20', autocomplete: 'tel', placeholder: '0912-345-678' })));
    form.appendChild(field('LINE ID（選填）', el('input', { name: 'line', maxlength: '40' }), '方便我們用 LINE 跟你聯絡'));
    var g = el('select', { name: 'guests' });
    var maxG = whole ? S.info.whole.maxGuests : 8;
    for (var i = 1; i <= maxG; i++) g.appendChild(el('option', { value: String(i), text: i + ' 人' }));
    g.value = String(defGuests);
    g.addEventListener('change', function () { var n = summary(+g.value); wrap.replaceChild(n, sum); sum = n; });
    var kidAge = S.info.kidAge || 6;
    var kidSel = el('select', { name: 'kids' });
    for (var k = 0; k <= (S.info.maxKids || 8); k++) kidSel.appendChild(el('option', { value: String(k), text: k ? k + ' 位' : '沒有' }));
    form.appendChild(field('大人＋' + kidAge + ' 歲以上兒童', g, whole ? S.info.whole.baseGuests + ' 人以內不加價，超過每人每晚 +' + money(S.info.whole.extraPerPerson) + '，價格會自動算' : '加床每人 $500，請在備註說明'));
    form.appendChild(field(kidAge + ' 歲以下幼兒（不佔床免費）', kidSel, whole ? '幼兒不算加人費，但會算進總人數，包棟總人數最多 ' + S.info.whole.maxGuests + ' 人' : '和大人同睡、不加床就免費'));
    form.appendChild(el('label', { class: 'ob-check' }, [el('input', { type: 'checkbox', name: 'pets' }), el('span', { text: '會帶寵物（寵物不可上床）' })]));
    form.appendChild(field('備註（選填）', el('textarea', { name: 'note', rows: '3', maxlength: '300' })));
    form.appendChild(el('input', { type: 'text', name: 'website', class: 'ob-hp', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' }));
    form.appendChild(el('label', { class: 'ob-check' }, [
      el('input', { type: 'checkbox', name: 'agree' }),
      el('span', { html: '我已閱讀<a href="notice.html" target="_blank">入住須知</a>與<a href="notice.html#cancel" target="_blank">退訂政策</a>' }),
    ]));
    var err = el('p', { class: 'ob-err', role: 'alert' });
    form.appendChild(err);
    var btn = el('button', { type: 'submit', class: 'ob-btn ob-submit', text: '送出訂房' });
    form.appendChild(btn);
    form.appendChild(el('p', { class: 'ob-note', text: '送出後畫面會顯示匯款資訊，房間為你保留 ' + S.info.holdHours + ' 小時，請在時間內匯款。' }));

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (S.sending) return;
      var f = form.elements;
      var msg = !f.name.value.trim() ? '請填寫姓名'
        : !/^\+?\d{8,15}$/.test(f.phone.value.replace(/[\s-]/g, '')) ? '請填寫正確的手機號碼'
        : whole && (+f.guests.value + +f.kids.value) > S.info.whole.maxGuests ? '包棟總人數（含幼兒）最多 ' + S.info.whole.maxGuests + ' 人'
        : !f.agree.checked ? '請勾選已閱讀入住須知與退訂政策' : '';
      if (msg) { err.textContent = msg; return; }
      err.textContent = '';
      S.sending = true; btn.disabled = true; btn.textContent = '送出中…';
      api('/api/book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: S.room, checkin: S.checkin, checkout: S.checkout, name: f.name.value, phone: f.phone.value,
          line: f.line.value, guests: f.guests.value, kids: f.kids.value, pets: f.pets.checked, note: f.note.value, website: f.website.value,
        }),
      }).then(function (res) {
        S.sending = false;
        if (res.ok) { S.lastPhone = f.phone.value; return done(res); }
        btn.disabled = false; btn.textContent = '送出訂房';
        err.textContent = res.error || '送出失敗，請稍後再試';
        if (/訂走/.test(res.error || '')) refreshTaken().then(function () { S.checkin = S.checkout = null; render(); var h = box.querySelector('.ob-hint'); if (h) h.textContent = '剛剛那幾天被訂走了，請重新選擇日期'; });
      }).catch(function () {
        S.sending = false; btn.disabled = false; btn.textContent = '送出訂房';
        err.textContent = '網路連線有問題，請稍後再試或直接來電';
      });
    });
    wrap.appendChild(form);
    return wrap;
  }

  function twTime(ms) {
    var t = new Date(ms + 8 * 3600000);
    return (t.getUTCMonth() + 1) + '/' + t.getUTCDate() + ' ' + String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0');
  }

  function copyBtn(text, label) {
    var b = el('button', { type: 'button', class: 'ob-copy', text: label || '複製' });
    b.addEventListener('click', function () {
      var ok = function () { b.textContent = '已複製'; setTimeout(function () { b.textContent = label || '複製'; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, function () { fallback(); });
      else fallback();
      function fallback() {
        var t = el('textarea', {}); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); ok(); } catch (e) { b.textContent = '請長按手動複製'; }
        document.body.removeChild(t);
      }
    });
    return b;
  }

  function done(res) {
    box.innerHTML = '';
    var card = el('div', { class: 'ob-card ob-done' });
    var badge = { pending: '已收到你的訂房', paid: '已收到你的匯款回報', confirmed: '訂房已確認', expired: '訂單已過期', cancelled: '訂單已取消' }[res.status] || '訂單';
    card.appendChild(el('p', { class: 'ob-done-badge' + (res.status === 'expired' || res.status === 'cancelled' ? ' off' : ''), text: badge }));
    card.appendChild(el('p', { class: 'ob-code' }, ['訂單編號 ', el('strong', { text: res.code }), ' ', copyBtn(res.code)]));
    card.appendChild(el('p', { text: res.roomName + '｜' + nice(res.checkin) + ' 入住 → ' + nice(res.checkout) + ' 退房，' + res.nights + ' 晚' }));
    card.appendChild(el('p', { text: '總價 ' + money(res.total) + '，訂金 ' + money(res.deposit) }));

    if (res.status === 'pending' || res.status === 'paid') {
      if (res.bankInfo) {
        var bank = el('div', { class: 'ob-bank' }, [
          el('p', { class: 'ob-bank-title', text: '匯款資訊' }),
          el('p', { class: 'ob-bank-amt' }, ['請匯訂金 ', el('strong', { text: money(res.deposit) })]),
          el('pre', { class: 'ob-bank-info', text: res.bankInfo }),
        ]);
        var acct = (res.bankInfo.match(/\d[\d\s-]{7,}\d/) || [''])[0].replace(/[\s-]/g, '');
        var row = el('div', { class: 'ob-bank-btns' }, [copyBtn(res.bankInfo, '複製匯款資訊')]);
        if (acct) row.appendChild(copyBtn(acct, '只複製帳號'));
        bank.appendChild(row);
        card.appendChild(bank);
      } else {
        card.appendChild(el('p', { class: 'ob-warn', text: '我們會盡快用電話或 LINE 提供匯款資訊。' }));
      }
    }
    if (res.status === 'pending') {
      card.appendChild(el('p', { class: 'ob-warn', text: '房間保留到 ' + twTime(res.expiresAt) + '，請在這之前匯款，並按下面的「我已匯款」告訴我們。時間內沒有匯款，房間會自動釋出。' }));
      card.appendChild(paidForm(res));
    } else if (res.status === 'paid') {
      card.appendChild(el('p', { class: 'ob-ok', text: '已收到你的匯款回報（末 5 碼 ' + res.paidLast5 + '），我們核對款項後會用電話或 LINE 跟你確認。房間已為你保留。' }));
    } else if (res.status === 'confirmed') {
      card.appendChild(el('p', { class: 'ob-ok', text: '已確認收到訂金，期待你的光臨！入住時間 15:00 後，退房 11:00 前。' }));
    } else {
      card.appendChild(el('p', { class: 'ob-warn', text: '這筆訂單已經不保留房間了。如果已經匯款，請直接來電 0937-636-773。' }));
    }
    card.appendChild(el('p', { class: 'ob-note', text: '請截圖保存訂單編號。之後可以在這頁最下面「已經訂過了？」用訂單編號和手機查詢。' }));
    card.appendChild(el('button', { type: 'button', class: 'ob-link', text: '回到訂房', onclick: function () { S.room = S.checkin = S.checkout = null; load(); } }));
    box.appendChild(card);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function paidForm(res) {
    var form = el('form', { class: 'ob-form ob-paid', novalidate: '' }, [el('p', { class: 'ob-bank-title', text: '我已匯款' })]);
    form.appendChild(el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: '你的匯款帳號末 5 碼 *' }),
      el('input', { name: 'last5', inputmode: 'numeric', maxlength: '5', pattern: '[0-9]{5}', autocomplete: 'off' })]));
    var amt = el('input', { name: 'amount', inputmode: 'numeric', maxlength: '7' }); amt.value = String(res.deposit);
    form.appendChild(el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: '匯款金額' }), amt]));
    form.appendChild(el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: '備註（選填）' }),
      el('input', { name: 'note', maxlength: '100', placeholder: '例如：用家人帳戶匯款' })]));
    var err = el('p', { class: 'ob-err', role: 'alert' });
    var btn = el('button', { type: 'submit', class: 'ob-btn ob-submit', text: '送出匯款回報' });
    form.appendChild(err); form.appendChild(btn);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = form.elements;
      if (!/^\d{5}$/.test(f.last5.value.trim())) { err.textContent = '請填 5 個數字'; return; }
      btn.disabled = true; btn.textContent = '送出中…'; err.textContent = '';
      api('/api/paid', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: res.code, phone: S.lastPhone || '', last5: f.last5.value.trim(), amount: f.amount.value, note: f.note.value }),
      }).then(function (r) {
        if (r.ok) return done(r);
        btn.disabled = false; btn.textContent = '送出匯款回報'; err.textContent = r.error || '送出失敗';
      }).catch(function () { btn.disabled = false; btn.textContent = '送出匯款回報'; err.textContent = '網路連線有問題，請稍後再試'; });
    });
    return form;
  }

  load();
})();
