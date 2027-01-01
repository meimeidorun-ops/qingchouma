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

  let gone = 0, none = false;
  sum.setAttribute('role', 'button'); sum.tabIndex = 0;
  const el = id => document.getElementById(id);
  const has = id => { const e = el(id); return !!(e && !e.hidden && e.textContent.trim()); };

  // 2026-12-25（v146）：一行固定四格「基本 偏多｜估值 中性｜籌碼 …｜技術 …」，375px 放得下、不用左右滑；
  // 評分放在股名旁、處置／除息／轉折放在代號旁（只放最重要的一個，其餘展開看）。ETF 沒有四格 → 顯示評分、溫度。
  function build() {
    const sc = el('dt-sc'), tags = el('dt-tags');
    const b = has('dt-score') ? el('dt-score').querySelector('.sc-badge') : null, n = b ? parseInt(b.textContent, 10) : NaN;
    if (sc) { sc.textContent = isFinite(n) ? String(n) : ''; sc.className = `dt-sc${n >= 70 ? ' hi' : ''}`; sc.setAttribute('aria-label', isFinite(n) ? `評分 ${n}` : ''); }
    if (tags) {
      const nf = has('dt-flags') ? el('dt-flags').querySelector('.nf.bad, .nf.warn') || el('dt-flags').querySelector('.nf') : null, t = has('dt-turn') ? el('dt-turn') : null;
      tags.innerHTML = nf ? `<span class="${nf.className}">${nf.classList.contains('bad') ? '處置' : nf.classList.contains('warn') ? '注意' : (nf.textContent.match(/除[權息]+/) || ['除息'])[0]}</span>` : t ? `<span class="wl-turn ${t.dataset.cls || ''}">${t.dataset.short || ''}</span>` : '';
    }
    if (has('dt-insight')) {
      const full = { 基: '基本', 估: '估值', 籌: '籌碼', 技: '技術' };
      const chips = [...el('dt-insight').querySelectorAll('.ins-chip')].map(c => {
        const lbl = (c.querySelector('i') || {}).textContent || '';
        return `<span class="ds4">${full[lbl] || lbl}<b>${c.textContent.replace(lbl, '').trim()}</b></span>`;
      });
      if (chips.length) return chips.join('');
    }
    const temp = has('dt-temp') ? el('dt-temp').querySelector('b') : null;
    return (isFinite(n) ? `<span class="ds4">評分<b>${n}</b></span>` : '') + (temp ? `<span class="ds4">漲跌溫度${temp.outerHTML}</span>` : '') || `<span class="ds4">${has('dt-flags') ? el('dt-flags').querySelector('.nf').textContent : '重點'}</span>`;
  }

  function apply() {
    const any = ids.some(has), cells = build();
    // 換股時先留著一行的位置（資料通常 1 秒內到），下面的頁籤才不會上下跳；8 秒還沒有就收掉
    if (any) { clearTimeout(gone); gone = 0; card.hidden = false; }
    else {
      // ETF、興櫃沒有這張卡 → 直接收掉（原本「重點整理中…」留 8 秒再往上跳）
      const id = typeof currentStock === 'object' && currentStock ? currentStock.stock_id : '';
      if (none || /^00/.test(id) || (id && isEmergingStock(id))) { clearTimeout(gone); gone = 0; card.hidden = true; return; }
      card.hidden = false;
      if (!gone) gone = setTimeout(() => { gone = 0; if (!ids.some(has)) { none = true; card.hidden = true; } }, 8000); card.classList.add('collapsed'); sum.innerHTML = '<span class="ds4 dim">重點整理中…</span>'; return; }
    card.classList.toggle('collapsed', !open);
    sum.innerHTML = cells + '<i class="ds-chev"></i>';
    sum.setAttribute('aria-expanded', String(open));
  }

  // 「總覽」頁不顯示這張卡（四面向已經在頁面裡）→ 評分改成點股名旁的數字
  if (el('dt-sc')) el('dt-sc').addEventListener('click', () => { const b = el('dt-score'); if (b && !b.hidden && b.onclick) b.onclick(); });

  sum.addEventListener('click', e => {
    e.stopPropagation();
    open = !open;
    try { localStorage.setItem('dt_open', open ? '1' : '0'); } catch (err) {}
    apply();
  });

  window.dtCardReset = () => { clearTimeout(gone); gone = 0; none = false; apply(); };  // openStock 換股時呼叫

  // 各條自己更新時跟著重算（換股、資料晚到）
  let t = 0;
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 30); });
  ids.forEach(id => { const e = el(id); if (e) mo.observe(e, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true }); });
  apply();
})();
