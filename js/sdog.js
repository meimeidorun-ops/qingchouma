// 財報狗連結（2026-12-07，許願池 change）：營收／獲利頁籤最上面一行「財報狗分析 ↗」。
// 財報狗是使用者自己的付費帳號：這裡只開連結（用手機上已登入的帳號看），不抓、不存任何付費內容。
(function () {
  function sdogUrl() {
    const id = (typeof currentStock !== 'undefined' && currentStock) ? String(currentStock.stock_id || '') : '';
    return /^\d{4,6}[A-Z]?$/.test(id) ? 'https://statementdog.com/analysis/' + id : 'https://statementdog.com/';
  }
  function addLink(paneId) {
    const pane = document.getElementById(paneId);
    if (!pane || pane.querySelector('.sdog-link')) return;
    const a = document.createElement('a');
    a.className = 'sdog-link';
    a.href = 'https://statementdog.com/';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = '財報狗分析 ↗';
    // 點的當下才組網址，換股不用另外更新
    a.addEventListener('click', () => { a.href = sdogUrl(); });
    pane.insertBefore(a, pane.firstChild);
  }
  function init() { addLink('pane-revenue'); addLink('pane-profit'); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
