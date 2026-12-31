// 財經重點新聞（2026-12-07，許願池 change「整理國內外財經重點新聞」）
// 資料 mk/news.json ← 台股AI盯盤Agent/news_export.py（鉅亨網新聞列表；早上排程＋market_export 每次）。
// 四段：頭條／台股／國際股市／總經・匯市，每段最多 8 則；點標題開鉅亨原文；自選股相關的加 ★ 排前面。
const Fn = { tab: (() => { try { return localStorage.getItem('fn_tab') || 'head'; } catch (e) { return 'head'; } })() };

function fnEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fnAgo(t) {
  const m = Math.max(0, Math.round((Date.now() / 1000 - t) / 60));
  if (m < 60) return m + ' 分鐘前';
  if (m < 24 * 60) return Math.round(m / 60) + ' 小時前';
  const d = new Date(t * 1000);
  return (d.getMonth() + 1) + '/' + d.getDate();
}

async function openFinNews() {
  showScreen('screen-fn');
  const body = document.getElementById('fn-body');
  if (!Fn.data) body.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const r = await fetchT('mk/news.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    Fn.data = await r.json();
  } catch (e) {
    if (!Fn.data) { body.innerHTML = `<div class="error-msg can-retry">新聞暫時抓不到：${fnEsc(errText(e))}</div>`; return; }
  }
  fnPaint();
  if (!stockIndex.length) Promise.resolve(ensureStockIndex()).then(fnPaint).catch(() => {});   // 股名
  if (!wlMk('day')) Mk.dayMap().then(fnPaint).catch(() => {});                                  // 漲跌
}

function fnPaint() {
  const d = Fn.data, body = document.getElementById('fn-body');
  if (!d || !body) return;
  const mine = new Set(getWatchlist().map(x => String((x && (x.stock_id || x.id)) || x)));
  const secs = d.sec || [];
  if (!secs.some(s => s.k === Fn.tab)) Fn.tab = secs[0] ? secs[0].k : 'head';
  const sec = secs.find(s => s.k === Fn.tab) || { items: [] };
  const isMine = x => (x.tw || []).some(c => mine.has(c)), nMine = sec.items.filter(isMine).length;
  if (!nMine) Fn.mine = false;
  const items = Fn.mine ? sec.items.filter(isMine) : sec.items, upd = new Date(d.t * 1000);
  const nameOf = c => { const r = wlDayOf(c), s = r ? null : stockIndex.find(z => z.stock_id === c); return r ? r.name : s ? s.stock_name : c; };
  // 2026-12-31（v154）：第一則大、其餘一行一則；股票寫名字和漲跌、最多兩檔；摘要拿掉（點標題看原文）
  const chips = x => (x.tw || []).slice().sort((a, b) => mine.has(b) - mine.has(a)).slice(0, 2).map(c => { const r = wlDayOf(c); return `<button class="fn-code${mine.has(c) ? ' mine' : ''}" data-c="${fnEsc(c)}">${mine.has(c) ? '★' : ''}${fnEsc(nameOf(c))}${r && r.pct != null ? `<b class="${signClass(r.pct)}">${pctFmt(r.pct, 1)}</b>` : ''}</button>`; }).join('');
  body.innerHTML = `
    <div class="fn-seg">${secs.map(s => `<button data-k="${s.k}" class="${s.k === Fn.tab ? 'on' : ''}">${fnEsc(s.name)}</button>`).join('')}</div>
    ${nMine ? `<div class="fn-mine"><button type="button" class="wl-chip${Fn.mine ? ' on' : ''}" aria-pressed="${!!Fn.mine}">★ 我的自選 <b>${nMine}</b></button></div>` : ''}
    <div class="fn-list">${items.length ? items.map((x, i) => `<div class="fn-item${i ? '' : ' big'}">
        <a class="fn-title" href="https://news.cnyes.com/news/id/${encodeURIComponent(x.id)}" target="_blank" rel="noopener">${fnEsc(x.title)}</a>
        <div class="fn-meta"><span>${fnAgo(x.t)}</span>${chips(x)}</div></div>`).join('') : '<div class="empty-hint">這段目前沒有新聞</div>'}</div>
    <p class="fn-foot">${fnEsc(d.src || '鉅亨網')}・${upd.getMonth() + 1}/${upd.getDate()} ${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')} 整理${wlMk('day') ? `・漲跌是 ${mdTxt(wlMk('day').date)} 收盤` : ''}</p>`;
  const mb = body.querySelector('.fn-mine button');
  if (mb) mb.addEventListener('click', () => { Fn.mine = !Fn.mine; fnPaint(); });
  body.querySelectorAll('.fn-seg button').forEach(b => b.addEventListener('click', () => {
    Fn.tab = b.dataset.k; try { localStorage.setItem('fn_tab', Fn.tab); } catch (e) { /* ignore */ }
    fnPaint();
  }));
  body.querySelectorAll('.fn-code').forEach(b => b.addEventListener('click', () => {
    const c = b.dataset.c, hit = (typeof stockIndex !== 'undefined' ? stockIndex : []).find(s => s.stock_id === c);
    openStock({ stock_id: c, stock_name: hit ? hit.stock_name : c });
  }));
}

document.addEventListener('DOMContentLoaded', () => {
  const back = document.getElementById('btn-fn-back');
  if (back) back.addEventListener('click', () => goHome());
});
