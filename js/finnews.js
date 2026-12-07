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
  if (!Fn.data) body.innerHTML = '<p class="hint" style="padding:12px">載入中…</p>';
  try {
    const r = await fetch('mk/news.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    Fn.data = await r.json();
  } catch (e) {
    if (!Fn.data) { body.innerHTML = '<p class="hint" style="padding:12px">新聞暫時抓不到（' + fnEsc(e.message) + '）</p>'; return; }
  }
  fnPaint();
}

function fnPaint() {
  const d = Fn.data, body = document.getElementById('fn-body');
  if (!d || !body) return;
  const mine = new Set(getWatchlist().map(x => String((x && (x.stock_id || x.id)) || x)));
  const secs = d.sec || [];
  if (!secs.some(s => s.k === Fn.tab)) Fn.tab = secs[0] ? secs[0].k : 'head';
  const sec = secs.find(s => s.k === Fn.tab) || { items: [] };
  const items = sec.items.slice().sort((a, b) => (b.tw || []).some(c => mine.has(c)) - (a.tw || []).some(c => mine.has(c)));
  const upd = new Date(d.t * 1000);
  body.innerHTML = `
    <div class="fn-seg">${secs.map(s => `<button data-k="${s.k}" class="${s.k === Fn.tab ? 'on' : ''}">${fnEsc(s.name)}</button>`).join('')}</div>
    <div class="fn-list">${items.length ? items.map(x => {
      const star = (x.tw || []).some(c => mine.has(c));
      const chips = (x.tw || []).map(c => `<button class="fn-code${mine.has(c) ? ' mine' : ''}" data-c="${fnEsc(c)}">${fnEsc(c)}</button>`).join('');
      return `<div class="fn-item">
        <a class="fn-title" href="https://news.cnyes.com/news/id/${encodeURIComponent(x.id)}" target="_blank" rel="noopener">${star ? '<b class="fn-star">★</b>' : ''}${fnEsc(x.title)}</a>
        ${x.sum ? `<div class="fn-sum">${fnEsc(x.sum)}</div>` : ''}
        <div class="fn-meta"><span>${fnAgo(x.t)}・${fnEsc(x.cat)}</span>${chips}</div>
      </div>`;
    }).join('') : '<p class="hint" style="padding:12px">這段目前沒有新聞</p>'}</div>
    <p class="hint fn-foot">資料：${fnEsc(d.src || '鉅亨網')}（每段近 24 小時、分類頭條優先，最多 8 則；★＝跟你自選股有關）。整理時間 ${upd.getMonth() + 1}/${upd.getDate()} ${String(upd.getHours()).padStart(2, '0')}:${String(upd.getMinutes()).padStart(2, '0')}，早上 7 點多與傍晚會更新。只是新聞整理，不是買賣建議。</p>`;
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
