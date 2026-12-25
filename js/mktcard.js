// 首頁上方精簡（2026-12-15，前端 v132；許願池 change「個股一次只能看到三檔股票，把上排一些功能變成圖示，要用的時候再去點，只留加權指數」）
// 盤勢卡 #mkt-card 只留 #idx-bar（加權／櫃買）。搜尋、週MACD、小哥、國際盤、溫度、盤後報告 → topbar 右邊一排小圖示 #home-tools。
// 各條（#wk-bar #xg-bar #glb-bar #temp-bar #rep-bar）的程式完全不動，照舊在背景更新內容、設 hidden；
// 圖示點了＝觸發那條原本的 click（開對應畫面）。那條沒資料（hidden／空白）時圖示變淡、點了顯示「還沒有資料」。
// 圖示上的小點：週K＝紅／綠（週MACD 柱色）、小哥＝金點（有沒看過的新名單）、報告＝金點（自選有命中）。
// 搜尋：點 🔍 展開搜尋框並 focus；搜尋框空白且失去焦點時收回。
// 想回到舊版（整條都顯示）：localStorage.home_full='1'。
(function () {
  const home = document.getElementById('screen-home');
  const card = document.getElementById('mkt-card');
  const btn = document.getElementById('mc-toggle');
  const topbar = home && home.querySelector('.topbar');
  if (!home || !card || !topbar) return;
  let full = false;
  try { full = localStorage.getItem('home_full') === '1'; } catch (e) {}
  if (btn) btn.hidden = true;

  function hasData(id) { const el = document.getElementById(id); return !!(el && !el.hidden && el.textContent.trim()); }

  if (full) {  // 舊版：全部展開
    card.classList.remove('collapsed');
    const upd = () => { card.hidden = !['idx-bar', 'wk-bar', 'xg-bar', 'temp-bar', 'glb-bar', 'rep-bar'].some(hasData); };
    new MutationObserver(upd).observe(card, { subtree: true, attributes: true, attributeFilter: ['hidden'], childList: true });
    upd();
    return;
  }

  home.classList.add('home-compact');
  card.classList.remove('collapsed');

  const TOOLS = [
    { k: 'search', ic: icon('search'), t: '搜尋' },
    { k: 'xg-bar', ic: icon('xiaoge'), t: '小哥戰法', why: '小哥戰法' },
    { k: 'rep-bar', ic: icon('report'), t: '盤後報告', why: '盤後報告' },
  ];
  // 12/18（v137，許願池「各年齡層試用」使用者答「照你建議改」）：週K、溫度都是開大盤頁、國際跟底部重複 → 拿掉這三個圖示。
  // 週MACD 紅綠點改貼在底部導覽「大盤」鈕上（navbar.js 載入較晚，用 #bottom-nav 找；找不到就略過）。
  const box = document.createElement('div');
  box.className = 'home-tools';
  box.id = 'home-tools';
  box.innerHTML = TOOLS.map(x => `<button type="button" class="ht-btn" data-k="${x.k}" aria-label="${x.why || x.t}"><span class="ht-ic">${x.ic}<i class="ht-dot"></i></span><span class="ht-t">${x.t}</span></button>`).join('');
  const spacer = topbar.querySelector('.spacer');
  topbar.insertBefore(box, spacer ? spacer.nextSibling : null);

  // ---- 搜尋框：預設收起，點 🔍 才出來
  const sbox = home.querySelector('.search-box');
  const sinp = document.getElementById('search-input');
  function setSearch(on) {
    home.classList.toggle('search-open', on);
    box.querySelector('[data-k="search"]').classList.toggle('on', on);
    if (on && sinp) setTimeout(() => sinp.focus(), 30);
    if (!on && sinp && sinp.value) { sinp.value = ''; sinp.dispatchEvent(new Event('input')); }  // 不然結果還蓋在清單上
  }
  const cancel = document.getElementById('search-cancel');
  if (cancel) cancel.addEventListener('click', () => { if (sinp) sinp.blur(); setSearch(false); });
  if (sinp) sinp.addEventListener('blur', () => {
    setTimeout(() => { if (!sinp.value.trim() && document.activeElement !== sinp) setSearch(false); }, 200);
  });

  function toast(msg) {
    let el = document.getElementById('ht-toast');
    if (!el) { el = document.createElement('div'); el.id = 'ht-toast'; el.className = 'ht-toast'; document.body.appendChild(el); }
    el.textContent = msg; el.classList.add('show');
    clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  box.addEventListener('click', e => {
    const b = e.target.closest('.ht-btn');
    if (!b) return;
    e.stopPropagation();
    const k = b.dataset.k;
    if (k === 'search') { setSearch(!home.classList.contains('search-open')); return; }
    const el = document.getElementById(k);
    if (!hasData(k)) { const x = TOOLS.find(t => t.k === k); toast(`${x.why}還沒有資料，稍後再試`); return; }
    el.click();
  });

  // ---- 圖示狀態（跟著各條內容變）
  function apply() {
    TOOLS.forEach(x => {
      if (x.k === 'search') return;
      const b = box.querySelector(`[data-k="${x.k}"]`);
      const el = document.getElementById(x.k);
      const ok = hasData(x.k);
      b.classList.toggle('off', !ok);
      let dot = '';
      if (ok && x.k === 'wk-bar') dot = el.querySelector('b.up') ? 'up' : el.querySelector('b.down') ? 'down' : '';
      if (ok && x.k === 'xg-bar' && el.querySelector('.xg-new')) dot = 'gold';
      if (ok && x.k === 'rep-bar' && el.querySelector('.rep-hit')) dot = 'gold';
      b.querySelector('.ht-dot').className = 'ht-dot' + (dot ? ' ' + dot : '');
      b.title = ok ? el.textContent.replace(/\s+/g, ' ').trim() : `${x.why}：還沒有資料`;
    });
    card.hidden = !hasData('idx-bar');
    // 週MACD 點 → 底部「大盤」鈕
    const nb = document.querySelector('#bottom-nav [data-nav="index"] .bn-ic');
    if (nb) {
      let d = nb.querySelector('.ht-dot');
      if (!d) { d = document.createElement('i'); d.className = 'ht-dot'; nb.appendChild(d); }
      const wk = document.getElementById('wk-bar');
      const wd = hasData('wk-bar') ? (wk.querySelector('b.up') ? 'up' : wk.querySelector('b.down') ? 'down' : '') : '';
      d.className = 'ht-dot' + (wd ? ' ' + wd : '');
      nb.parentNode.title = hasData('wk-bar') ? wk.textContent.replace(/\s+/g, ' ').trim() : '';
    }
  }
  let t = 0;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 50); });
  mo.observe(card, { subtree: true, attributes: true, attributeFilter: ['hidden', 'class'], childList: true, characterData: true });
  apply();
  setTimeout(apply, 0);  // 底部導覽列在這之後才建立，等它出來再貼一次點
})();
