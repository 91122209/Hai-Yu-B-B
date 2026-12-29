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
  function isTaken(room, d) { return (S.taken[room] || []).indexOf(d) >= 0; }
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
  }

  function stepRooms() {
    var wrap = el('div', { class: 'ob-card' }, [el('h3', { text: '1. 選擇房間' })]);
    var grid = el('div', { class: 'ob-rooms', role: 'radiogroup', 'aria-label': '選擇房間' });
    Object.keys(S.info.rooms).forEach(function (id) {
      var r = S.info.rooms[id];
      var on = S.room === id;
      grid.appendChild(el('button', {
        type: 'button', class: 'ob-room' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false',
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
      ]));
    });
    wrap.appendChild(grid);
    return wrap;
  }

  function stepDates() {
    var wrap = el('div', { class: 'ob-card ob-cal-card' }, [el('h3', { text: '2. 選擇日期' })]);
    var hint = !S.checkin ? '請點選「入住」日期' : !S.checkout ? '請點選「退房」日期' : '';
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
    var r = S.info.rooms[S.room];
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
      if (d <= S.checkin && !past && !taken) canClick = true; // 改選較早的入住日
    }
    if (past || tooFar) cls += ' past';
    else if (taken) cls += ' full';
    if (wk && !past && !taken) cls += ' wkd';
    if (d === S.checkin) { cls += ' sel start'; label = '入住'; }
    if (d === S.checkout) { cls += ' sel end'; label = '退房'; }
    if (S.checkin && S.checkout && d > S.checkin && d < S.checkout) cls += ' mid';
    var sub = label || (past || tooFar ? '' : taken ? '已訂' : String(wk ? r.weekend : r.weekday));
    var b = el('button', {
      type: 'button', class: cls, 'aria-label': nice(d) + (taken ? ' 已訂滿' : '') + (label ? ' ' + label : ''),
      onclick: function () { pick(d); },
    }, [el('span', { class: 'n', text: String(+d.slice(8)) }), el('span', { class: 's', text: sub })]);
    if (!canClick) b.disabled = true;
    return b;
  }

  function pick(d) {
    if (!S.checkin || S.checkout || d <= S.checkin) { S.checkin = d; S.checkout = null; }
    else S.checkout = d;
    render();
    if (S.checkout) { var f = box.querySelector('.ob-form-card'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }

  function stepForm() {
    var r = S.info.rooms[S.room];
    var nights = nightsOf(S.checkin, S.checkout);
    var total = 0, rows = [];
    nights.forEach(function (d) {
      var p = isWeekend(d) ? r.weekend : r.weekday; total += p;
      rows.push(el('li', {}, [el('span', { text: nice(d) + (isWeekend(d) ? ' 假日' : ' 平日') }), el('span', { text: money(p) })]));
    });
    var deposit = Math.ceil(total * S.info.depositRate / 100) * 100;
    var wrap = el('div', { class: 'ob-card ob-form-card' }, [el('h3', { text: '3. 填寫資料' })]);
    wrap.appendChild(el('div', { class: 'ob-sum' }, [
      el('p', { class: 'ob-sum-room', text: r.name }),
      el('p', { text: nice(S.checkin) + ' 15:00 後入住 → ' + nice(S.checkout) + ' 11:00 前退房' }),
      el('ul', {}, rows),
      el('p', { class: 'ob-total' }, [el('span', { text: '共 ' + nights.length + ' 晚' }), el('strong', { text: money(total) })]),
      el('p', { class: 'ob-dep', text: S.info.depositRate >= 1 ? '需匯全額 ' + money(total) : '訂金 ' + money(deposit) + '（房價 ' + Math.round(S.info.depositRate * 100) + '%），餘款入住時付清' }),
    ]));

    var form = el('form', { class: 'ob-form', novalidate: '' });
    function field(label, input, note) {
      return el('label', { class: 'ob-field' }, [el('span', { class: 'ob-label', text: label }), input, note ? el('span', { class: 'ob-note', text: note }) : null]);
    }
    form.appendChild(field('姓名 *', el('input', { name: 'name', required: '', maxlength: '30', autocomplete: 'name' })));
    form.appendChild(field('手機 *', el('input', { name: 'phone', required: '', type: 'tel', inputmode: 'tel', maxlength: '20', autocomplete: 'tel', placeholder: '0912-345-678' })));
    form.appendChild(field('LINE ID（選填）', el('input', { name: 'line', maxlength: '40' }), '方便我們用 LINE 傳匯款資訊給你'));
    var g = el('select', { name: 'guests' });
    for (var i = 1; i <= 8; i++) g.appendChild(el('option', { value: String(i), text: i + ' 人' }));
    g.value = S.room === '3' || S.room === '1' ? '4' : '2';
    form.appendChild(field('入住人數', g, '加床每人 $500，請在備註說明'));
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
    form.appendChild(el('p', { class: 'ob-note', text: '送出後房間會為你保留 ' + S.info.holdHours + ' 小時，我們會用電話或 LINE 提供匯款資訊。' }));

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (S.sending) return;
      var f = form.elements;
      var msg = !f.name.value.trim() ? '請填寫姓名'
        : !/^\+?\d{8,15}$/.test(f.phone.value.replace(/[\s-]/g, '')) ? '請填寫正確的手機號碼'
        : !f.agree.checked ? '請勾選已閱讀入住須知與退訂政策' : '';
      if (msg) { err.textContent = msg; return; }
      err.textContent = '';
      S.sending = true; btn.disabled = true; btn.textContent = '送出中…';
      api('/api/book', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: S.room, checkin: S.checkin, checkout: S.checkout, name: f.name.value, phone: f.phone.value,
          line: f.line.value, guests: f.guests.value, pets: f.pets.checked, note: f.note.value, website: f.website.value,
        }),
      }).then(function (res) {
        S.sending = false;
        if (res.ok) return done(res);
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

  function done(res) {
    var t = new Date(res.expiresAt + 8 * 3600000);
    var exp = (t.getUTCMonth() + 1) + '/' + t.getUTCDate() + ' ' + String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0');
    box.innerHTML = '';
    box.appendChild(el('div', { class: 'ob-card ob-done' }, [
      el('p', { class: 'ob-done-badge', text: '已收到你的訂房' }),
      el('p', { class: 'ob-code' }, ['訂單編號 ', el('strong', { text: res.code })]),
      el('p', { text: res.roomName + '｜' + nice(res.checkin) + ' 入住 → ' + nice(res.checkout) + ' 退房，' + res.nights + ' 晚' }),
      el('p', { text: '總價 ' + money(res.total) + '，訂金 ' + money(res.deposit) }),
      el('p', { class: 'ob-warn', text: '房間保留到 ' + exp + '。我們會盡快用電話或 LINE 提供匯款資訊；時間內沒有完成匯款，房間會自動釋出。' }),
      el('p', { class: 'ob-note', text: '請把訂單編號截圖保存，匯款後告知帳號末 5 碼。' }),
      el('button', { type: 'button', class: 'ob-link', text: '再訂一間', onclick: function () { S.room = S.checkin = S.checkout = null; load(); } }),
    ]));
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  load();
})();
