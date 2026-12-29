// 網站暫時密碼鎖。
// 要換密碼：改下面引號裡的數字。
// 要拿掉密碼：把 PASSWORD 改成 ''（空的），或刪掉每個網頁裡 <script src="gate.js"></script> 那一行。
(function () {
  var PASSWORD = '321';
  if (!PASSWORD) return;
  try { if (sessionStorage.getItem('haiyu_ok') === '1') return; } catch (e) {}

  var hide = document.createElement('style');
  hide.id = 'gate-style';
  hide.textContent = 'body>*:not(#gate){display:none!important}';
  document.head.appendChild(hide);

  document.addEventListener('DOMContentLoaded', function () {
    var box = document.createElement('div');
    box.id = 'gate';
    box.setAttribute('style', 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0E3B53;padding:20px;font-family:"Noto Sans TC",system-ui,sans-serif;z-index:9999');
    box.innerHTML =
      '<form style="background:#FFFFFF;border-radius:20px;padding:32px 28px;width:100%;max-width:340px;text-align:center;box-sizing:border-box">' +
      '<img src="logo.png" alt="" style="width:72px;height:72px;border-radius:50%">' +
      '<h1 style="margin:12px 0 4px;font-size:20.8px;color:#0E3B53">58.8 海寓</h1>' +
      '<p style="margin:0 0 18px;color:#4D6470;font-size:11.2pt">網站準備中，請輸入密碼</p>' +
      '<label for="gate-pw" style="position:absolute;left:-9999px">密碼</label>' +
      '<input id="gate-pw" type="password" inputmode="numeric" autocomplete="off" style="width:100%;box-sizing:border-box;font-size:11.2pt;padding:12px 14px;border:1.5px solid #D6E6EA;border-radius:12px;text-align:center">' +
      '<p id="gate-err" role="alert" style="margin:8px 0 0;min-height:20px;color:#A3221A;font-size:11.2pt"></p>' +
      '<button type="submit" style="margin-top:8px;width:100%;padding:12px;border:0;border-radius:999px;background:#0E3B53;color:#FFFFFF;font-size:11.2pt;font-weight:700;cursor:pointer">進入</button>' +
      '</form>';
    document.body.appendChild(box);
    var input = box.querySelector('#gate-pw');
    input.focus();
    box.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (input.value === PASSWORD) {
        try { sessionStorage.setItem('haiyu_ok', '1'); } catch (err) {}
        box.remove();
        hide.remove();
      } else {
        box.querySelector('#gate-err').textContent = '密碼不對，請再試一次';
        input.value = '';
        input.focus();
      }
    });
  });
})();
