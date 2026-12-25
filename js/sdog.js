// 財報狗連結（2026-12-07，許願池 change）：營收／獲利頁最上面那一行右邊的「財報狗 ↗」。
// 財報狗是使用者自己的付費帳號：這裡只開連結（用手機上已登入的帳號看），不抓、不存任何付費內容。
function sdogLink(stock) {
  const id = String((stock && stock.stock_id) || '');
  return `<a class="sdog-link" target="_blank" rel="noopener" href="https://statementdog.com/${/^\d{4,6}[A-Z]?$/.test(id) ? 'analysis/' + id : ''}">財報狗 ↗</a>`;
}
