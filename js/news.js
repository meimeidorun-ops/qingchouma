// 個股新聞（2026-11-21）：快速後端 action=news（鉅亨個股新聞，CDN 快取 5 分鐘）。點標題用新分頁開鉅亨原文。
async function loadNews() {
  const box = $('#news-body');
  const stock = currentStock, tk = tabTicket('news');
  box.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    let j;
    try { j = await (await fetch(`${FAST_URL}?action=news&id=${encodeURIComponent(stock.stock_id)}`, { signal: ctl.signal })).json(); }
    finally { clearTimeout(t); }
    if (!tabLive('news', tk, stock)) return;
    if (j.status !== 200) throw new Error(j.error || '抓不到');
    const items = (j.data || []).filter(n => !/^營收速報.*一覽/.test(n.title || ''));  // 每月「全部公司一覽」不是這檔的新聞
    if (!items.length) { box.innerHTML = '<div class="empty-hint">鉅亨沒有這檔的相關新聞</div>'; return; }
    const ago = sec => {
      const m = Math.floor((Date.now() / 1000 - sec) / 60);
      if (m < 60) return `${Math.max(1, m)} 分鐘前`;
      if (m < 1440) return `${Math.floor(m / 60)} 小時前`;
      const s = new Date((sec + 28800) * 1000).toISOString();
      return `${s.slice(5, 10).replace('-', '/')} ${s.slice(11, 16)}`;
    };
    const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    box.innerHTML = items.map((n, i) => `
      <a class="news-item${i >= 8 ? ' more' : ''}" href="https://news.cnyes.com/news/id/${encodeURIComponent(n.id)}" target="_blank" rel="noopener">
        <div class="news-title">${esc(n.title)}</div>
        <div class="news-time">${ago(n.t)}</div>
      </a>`).join('') + (items.length > 8 ? `<button type="button" class="tb-more nw">再看 ${items.length - 8} 則</button>` : '') + '<p class="hint pad">來源：鉅亨網，點標題看原文。</p>';
    const mb = box.querySelector('.nw'); if (mb) mb.onclick = () => { box.classList.add('all'); mb.remove(); };
    box.classList.remove('all');
  } catch (e) {
    if (tabLive('news', tk, stock)) box.innerHTML = `<div class="error-msg can-retry">新聞載入失敗：${errText(e)}</div>`;
  }
}
