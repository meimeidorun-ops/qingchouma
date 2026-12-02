// 首頁「今日盤勢卡」#mkt-card（2026-12-02，前端 v93）
// 把原本四條（#idx-bar 大盤、#temp-bar 溫度、#glb-bar 國際盤、#rep-bar 盤後報告）包成一張卡。
// 各條的程式（market.js／temp.js／global.js／report.js）完全不動，它們照舊自己設 hidden。
// 收合時（預設）只顯示：大盤＋依時段挑一條（平日 13:30 前＝國際盤，之後與假日＝盤後報告；那條沒資料就換另一條）。
// 收合狀態存 localStorage.mc_open（'1'＝展開）。
(function () {
  const card = document.getElementById('mkt-card');
  const btn = document.getElementById('mc-toggle');
  if (!card || !btn) return;
  const ids = ['idx-bar', 'temp-bar', 'glb-bar', 'rep-bar'];
  const names = { 'temp-bar': '溫度', 'glb-bar': '國際盤', 'rep-bar': '盤後報告' };
  let open = false;
  try { open = localStorage.getItem('mc_open') === '1'; } catch (e) {}

  function hasData(id) { const el = document.getElementById(id); return !!(el && !el.hidden && el.textContent.trim()); }

  function pickKeep() {
    const now = new Date(Date.now() + (480 + new Date().getTimezoneOffset()) * 60000); // 台北時間
    const wd = now.getDay(), hm = now.getHours() * 100 + now.getMinutes();
    const order = (wd >= 1 && wd <= 5 && hm < 1330) ? ['glb-bar', 'rep-bar', 'temp-bar'] : ['rep-bar', 'glb-bar', 'temp-bar'];
    return order.find(hasData) || null;
  }

  function apply() {
    const keep = pickKeep();
    card.classList.toggle('collapsed', !open);
    ids.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('mc-keep', id === 'idx-bar' || id === keep);
    });
    const hidden = ids.filter(id => id !== 'idx-bar' && id !== keep && hasData(id)).map(id => names[id]);
    btn.hidden = !open && !hidden.length;
    btn.textContent = open ? '▴ 收合' : '▾ ' + hidden.join('・');
    card.hidden = !ids.some(hasData);
  }

  btn.addEventListener('click', e => {
    e.stopPropagation();
    open = !open;
    try { localStorage.setItem('mc_open', open ? '1' : '0'); } catch (err) {}
    apply();
  });

  // 各條自己更新內容／hidden 時跟著重算（不輪詢）
  let t = 0;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 50); });
  ids.forEach(id => { const el = document.getElementById(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'], childList: true }); });
  setInterval(apply, 60000); // 跨過 13:30 時換條
  apply();
})();
