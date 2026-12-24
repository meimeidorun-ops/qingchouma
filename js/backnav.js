// 個股頁返回鍵：回到「點進來的那一頁」（2026-12-04，許願池：策略頁點進標的按上一頁會直接回首頁）
// 排行、雷達、盤後報告、小哥戰法各自已有處理（各檔 capture 攔 #btn-back）；這裡補其他「更多」裡的頁面：
// 極端行情選股（screen-panic）、操作計畫（screen-portfolio）。只切回原畫面、不重新載入，清單和捲動位置都保留。
// 本檔要在其他攔 #btn-back 的檔案之後載入：它們先處理、處理了就 stopImmediatePropagation，輪不到這裡。
const BackNav = { from: null, scroll: 0 };
const BACKNAV_SCREENS = ['screen-panic', 'screen-portfolio', 'screen-fn', 'screen-help'];  // screen-fn＝財經重點新聞（12/07）、screen-help＝使用說明（12/24）

{
  const origOpen = openStock;
  openStock = function (stock, opts) {  // eslint-disable-line no-global-assign
    const cur = (document.querySelector('.screen.active') || {}).id;
    if (BACKNAV_SCREENS.includes(cur)) {
      const sc = document.querySelector(`#${cur} .pf-scroll`);
      BackNav.from = cur;
      BackNav.scroll = sc ? sc.scrollTop : 0;
      // 別的頁面留下的「從我這裡來的」記號清掉，免得它們先攔走返回鍵
      if (typeof Radar !== 'undefined') Radar.fromRadar = false;
      if (typeof Rank !== 'undefined') Rank.fromRank = false;
      if (typeof Rep !== 'undefined') Rep.fromStock = Rep.fromRank = false;
      if (typeof Xg !== 'undefined') Xg.fromStock = false;
    } else if (cur !== 'screen-detail') {
      BackNav.from = null;  // 從別的頁面進個股：照各自原本的返回方式
    }
    return origOpen.apply(this, arguments);
  };
  const origShow = showScreen;
  showScreen = id => { if (id !== 'screen-detail' && id !== BackNav.from) BackNav.from = null; origShow(id); };  // eslint-disable-line no-global-assign
}

$('#btn-back').addEventListener('click', e => {
  const to = BackNav.from;
  if (!to) return;
  e.stopImmediatePropagation();
  BackNav.from = null;
  stopRtTimer();
  showScreen(to);
  const sc = document.querySelector(`#${to} .pf-scroll`);
  if (sc) sc.scrollTop = BackNav.scroll || 0;
}, true);
