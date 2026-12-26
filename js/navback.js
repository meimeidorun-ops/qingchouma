// 手機的「返回」手勢（2026-12-24，v144）：iPhone 從左邊緣往右滑、Android 返回鍵 → 關掉最上面那一層，不是離開 App。
// 做法：畫面每深一層，瀏覽紀錄就多墊一格（history.state.q＝墊到第幾格）；按返回時消耗一格，依序關掉
//   彈窗 → 設定頁 → 編輯清單 → 首頁搜尋框 → 目前畫面左上角的 ‹（各頁原本的返回邏輯不動，等於幫使用者按那顆鈕）。
// 用畫面上的 ‹ 返回時不動瀏覽紀錄，多出來的格子下次再用；回到首頁還有剩就一路退掉。
// 本檔要最後載入。另外：讓鍵盤（Enter）也能點清單列。
{
  const at = () => (history.state && history.state.q) || 0;
  const path = ['screen-home'];  // 走過的畫面，用來算現在第幾層
  let last = at();
  const active = () => (document.querySelector('.screen.active') || {}).id || 'screen-home';
  const need = () => {
    const cur = active(), i = path.lastIndexOf(cur);
    if (cur === 'screen-home') path.length = 1;
    else if (i >= 0) path.length = i + 1;
    else path.push(cur);
    return path.length - 1 + ['#modal.active', '#settings-panel.active', '#screen-home.active.search-open', '#screen-home.active.wl-editing'].filter(s => document.querySelector(s)).length;
  };
  const sync = () => {
    for (let n = at() + 1, to = need(); n <= to; n++) { try { history.pushState({ q: n }, ''); } catch (e) { return; } }
    last = at();
  };
  const backOnce = () => {
    if ($('#modal').classList.contains('active')) return typeof modalBack === 'function' ? modalBack() : closeModal();
    if ($('#settings-panel').classList.contains('active')) return $('#settings-panel').classList.remove('active');
    if (document.querySelector('#screen-home.active.wl-editing')) return wlEditClose();
    if (document.querySelector('#screen-home.active.search-open')) return $('#home-tools [data-k="search"]').click();
    const b = document.querySelector('.screen.active .back-btn');
    if (b) b.click();
  };
  window.addEventListener('popstate', () => {
    const was = last;
    last = at();
    if (last >= was) return;                 // 往前（不是返回）
    if (!need()) { history.back(); return; }  // 已經在首頁：把剩下的格子退掉
    backOnce();
    setTimeout(sync, 60);  // 同一個畫面裡退一層（例如類股成分股 → 類股）時，補回一格
  });
  let t = 0;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(sync, 0); });
  document.querySelectorAll('.screen, #modal, #settings-panel').forEach(el => mo.observe(el, { attributes: true, attributeFilter: ['class'] }));
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const el = e.target;
  if (el.matches && el.matches('[role="button"][tabindex]')) { e.preventDefault(); el.click(); }
});

// 「載入失敗」那塊點一下就重抓目前這一頁（.can-retry；彈窗裡的不算，關掉重開就好）
document.addEventListener('click', e => {
  const m = e.target.closest('.error-msg.can-retry');
  if (!m || e.target.closest('button') || m.closest('#modal')) return;
  const cur = (document.querySelector('.screen.active') || {}).id, tab = $('.tab-btn.active');
  const go = { 'screen-detail': () => TAB_LOADERS[tab.dataset.tab](), 'screen-rank': openRank, 'screen-index': () => openIndex(), 'screen-radar': openRadar, 'screen-panic': openPanic,
    'screen-xg': () => openXiaoge(), 'screen-report': openReport, 'screen-fn': openFinNews, 'screen-global': openGlobal, 'screen-home': renderWatchlist }[cur];
  if (!go) return;
  m.classList.remove('can-retry');
  m.textContent = '重新載入中…';
  go();
});

// 2026-12-26：在背景放超過 10 分鐘回來會整頁重開（app.js onResume）→ 開回原本那一頁，不要跳回自選
window.addEventListener('load', () => {
  let b = null;
  try { b = JSON.parse(sessionStorage.qc_back || 'null'); sessionStorage.removeItem('qc_back'); } catch (e) {}
  if (!b || Date.now() - b[1] > 30000) return;
  const go = { 'screen-global': () => openGlobal(), 'screen-index': () => openIndex(), 'screen-rank': () => openRank(), 'screen-report': () => openReport() }[b[0]];
  if (go && document.querySelector('#screen-home.active')) go();
});
