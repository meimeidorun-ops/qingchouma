// 個股頁標題下「重點卡」#dt-card（2026-12-02，前端 v97；許願池最終目標路線圖第 2 步）
// 把原本四條（#dt-score 評分、#dt-temp 溫度、#dt-flags 公告、#dt-insight 規則摘要）包成一張卡。
// 各條的程式（app.js／market.js／temp.js／notice.js／insight.js）完全不動，它們照舊自己設 hidden、innerHTML、onclick。
// 收合時（預設）只顯示一行 #dt-sum：分數、溫度、公告標籤、四面向小標籤；點一下展開四條（各條點了照舊開說明）。
// 收合狀態存 localStorage.dt_open（'1'＝展開）。
(function () {
  const card = document.getElementById('dt-card');
  const sum = document.getElementById('dt-sum');
  if (!card || !sum) return;
  const ids = ['dt-score', 'dt-temp', 'dt-flags', 'dt-turn', 'dt-insight'];
  let open = false;
  try { open = localStorage.getItem('dt_open') === '1'; } catch (e) {}

  const el = id => document.getElementById(id);
  const has = id => { const e = el(id); return !!(e && !e.hidden && e.textContent.trim()); };

  function build() {
    const parts = [];
    if (has('dt-score')) {
      const b = el('dt-score').querySelector('.sc-badge');
      if (b) parts.push(`<span class="ds-item"><span class="dim">評分</span>${b.outerHTML}</span>`);
    }
    if (has('dt-temp')) {
      const b = el('dt-temp').querySelector('b');
      if (b) parts.push(`<span class="ds-item"><span class="dim">溫度</span>${b.outerHTML}</span>`);
    }
    if (has('dt-flags')) el('dt-flags').querySelectorAll('.nf').forEach(n => parts.push(n.outerHTML));
    // 籌碼轉折（chipturn.js，v99）：收合時只放一個小標籤
    if (has('dt-turn')) { const t = el('dt-turn'); parts.push(`<span class="wl-turn ds-turn ${t.dataset.cls || ''}">${t.dataset.short || ''}</span>`); }
    if (has('dt-insight')) {
      const chips = [...el('dt-insight').querySelectorAll('.ins-chip')].map(c => {
        const lbl = (c.querySelector('i') || {}).textContent || '';
        const txt = c.textContent.replace(lbl, '').trim();
        return `<span class="ds-chip ${[...c.classList].filter(k => k !== 'ins-chip').join(' ')}"><span class="dim">${lbl.slice(0, 1)}</span>${txt}</span>`;
      });
      if (chips.length) parts.push(`<span class="ds-item">${chips.join('')}</span>`);
    }
    return parts.join('');
  }

  function apply() {
    const any = ids.some(has);
    card.hidden = !any;
    if (!any) return;
    card.classList.toggle('collapsed', !open);
    sum.innerHTML = (open ? '<span class="dim">重點</span>' : build()) + `<span class="ds-more">${open ? '▴ 收合' : '▾'}</span>`;
  }

  sum.addEventListener('click', e => {
    e.stopPropagation();
    open = !open;
    try { localStorage.setItem('dt_open', open ? '1' : '0'); } catch (err) {}
    apply();
  });

  // 各條自己更新時跟著重算（換股、資料晚到）
  let t = 0;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 30); });
  ids.forEach(id => { const e = el(id); if (e) mo.observe(e, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true }); });
  apply();
})();
