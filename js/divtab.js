// 個股「股利」頁籤（2026-12-03，許願池）：下次除權息、最近幾次填息天數、歷年股利。
// 資料：下次除權息＝mk/notice.json（證交所 TWT48U／櫃買預告）＋FinMind 股利表裡日期在今天之後的；
// 填息＝5 年日K（klLongDaily，未還原權息的收盤價）；歷年股利＝tab-fundamental.js loadDividends（原本在獲利頁底部）。
// 只描述過去發生的事；填息天數不是預測。

const DIV_FILL_N = 8;  // 填息表最多列幾次

function divDateTxt(d) {
  if (!d) return '—';
  const w = '日一二三四五六'[new Date(d + 'T00:00:00+08:00').getDay()];
  return `${d.slice(0, 4)}/${d.slice(5, 7)}/${d.slice(8, 10)}（${w}）`;
}

// 填息：除息前一個交易日收盤價 = 目標；除息日起第幾個交易日收盤 ≥ 目標就算填息（除息當天就達到＝當天）
function divFillStats(list, rows) {
  const out = [];
  if (!rows || !rows.length) return out;
  const r = rows.filter(x => x && x.date && x.close > 0).sort((a, b) => a.date < b.date ? -1 : 1);
  const first = r[0].date, last = r[r.length - 1];
  for (const e of list) {
    if (!e.exDate || e.exDate > last.date || e.exDate <= first) continue;
    const i = r.findIndex(x => x.date >= e.exDate);
    if (i <= 0) continue;
    const pre = r[i - 1].close;
    let j = -1;
    for (let k = i; k < r.length; k++) { if (r[k].close >= pre) { j = k; break; } }
    out.push({
      exDate: e.exDate, cash: e.cash, stock: e.stock, pre,
      days: j >= 0 ? j - i + 1 : null,             // 交易日數（當天＝1）
      fillDate: j >= 0 ? r[j].date : '',
      gap: j >= 0 ? 0 : (pre - last.close) / pre * 100,  // 還差幾 %
    });
    if (out.length >= DIV_FILL_N) break;
  }
  return out;
}

let divNextSeq = 0;  // 同一頁籤會畫兩次（先預告、後補 FinMind），晚回來的舊那次不可蓋掉新的
async function divPaintNext(stock, list, tk) {
  const box = $('#div-next');
  if (!box) return;
  const seq = ++divNextSeq;
  const today = typeof twDateStr === 'function' ? twDateStr() : new Date().toISOString().slice(0, 10);
  let ev = null;
  try {
    const n = await Mk.load('notice');
    const ex = (n.exdiv || []).filter(x => x[1] === stock.stock_id && x[0] >= today).sort((a, b) => a[0] < b[0] ? -1 : 1)[0];
    if (ex) ev = { date: ex[0], kind: ex[3] || '息', cash: Number(ex[4]) || 0, src: '交易所預告' };
  } catch (e) { /* 公告檔抓不到就只看 FinMind */ }
  if (!ev && list) {
    const f = list.filter(x => x.exDate && x.exDate >= today).sort((a, b) => a.exDate < b.exDate ? -1 : 1)[0];
    if (f) ev = { date: f.exDate, kind: f.stock && f.cash ? '權息' : f.stock ? '權' : '息', cash: f.cash, src: '公司公告' };
  }
  if (!tabLive('div', tk, stock) || seq !== divNextSeq) return;
  const price = parseFloat((($('#dq-price') || {}).textContent || '').replace(/,/g, ''));
  if (ev) {
    const dd = Math.round((new Date(ev.date + 'T00:00:00+08:00') - new Date(today + 'T00:00:00+08:00')) / 86400e3);
    const yld = price > 0 && ev.cash ? ` ・約 ${(ev.cash / price * 100).toFixed(2)}%` : '';
    box.innerHTML = `<div class="div-next on"><div class="dn-t">下次除${ev.kind}</div>
      <div class="dn-v"><b>${divDateTxt(ev.date)}</b>${dd === 0 ? '　<b>今天</b>' : `　還有 ${dd} 天`}</div>
      ${ev.cash ? `<div class="dn-s">現金股利 <b>${+ev.cash.toFixed(3)}</b> 元${yld}</div>` : ''}
      <div class="dn-h">要領股利：除${ev.kind}日前一個交易日收盤前買進（${ev.src}）</div></div>`;
  } else {
    const lastEx = (list || []).find(x => x.exDate && x.exDate < today);
    box.innerHTML = `<div class="div-next"><div class="dn-t">下次除權息</div>
      <div class="dn-v">還沒公告</div>
      <div class="dn-h">${/^00/.test(stock.stock_id) ? 'ETF 通常在除息前 1～3 週公告' : '公司通常在除權息前 2～4 週公告'}${lastEx ? `；上一次是 ${divDateTxt(lastEx.exDate)}` : ''}</div></div>`;
  }
}

async function divPaintFill(stock, list, tk) {
  const box = $('#div-fill');
  if (!box) return;
  if (!list || !list.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<div class="section-label">填息紀錄</div><div class="loading" style="padding:10px">載入中…</div>';
  let rows = null;
  try { rows = await klLongDaily(stock); } catch (e) { console.warn('div fill daily failed', e); }
  if (!tabLive('div', tk, stock)) return;
  const st = divFillStats(list, rows);
  if (!st.length) { box.innerHTML = '<div class="section-label">填息紀錄</div><div class="empty-hint" style="padding:12px">近 5 年的日 K 抓不到，暫時無法計算</div>'; return; }
  const done = st.filter(x => x.days != null);
  const avg = done.length ? Math.round(done.reduce((a, x) => a + x.days, 0) / done.length) : null;
  const med = done.length ? (() => { const s = done.map(x => x.days).sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; })() : null;
  box.innerHTML = `<div class="section-label">填息紀錄（最近 ${st.length} 次）</div>
    <div class="branch-summary"><span>已填息 <b>${done.length}/${st.length}</b> 次</span>${done.length ? `<span>天數中位數 <b>${med}</b> 天</span><span>平均 <b>${avg}</b> 天</span>` : ''}</div>
    <div class="table-wrap"><table class="data-table compact"><thead><tr><th>除權息日</th><th>現金</th><th>除息前收盤</th><th>填息</th></tr></thead><tbody>
      ${st.map(x => `<tr><td>${x.exDate.slice(2).replace(/-/g, '/')}</td><td>${x.cash ? +x.cash.toFixed(3) : '—'}${x.stock ? `<span class="dim">＋股${+x.stock.toFixed(2)}</span>` : ''}</td><td>${numFmt(x.pre, 2)}</td>
        <td>${x.days == null ? `<span class="dim">還沒（差 ${x.gap.toFixed(1)}%）</span>` : x.days === 1 ? '當天' : `${x.days} 天<span class="dim"> ${(x.fillDate.slice(0, 4) === x.exDate.slice(0, 4) ? x.fillDate.slice(5) : x.fillDate.slice(2)).replace(/-/g, '/')}</span>`}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="hint" style="padding:2px 16px 10px">填息＝除息日起，某天收盤價回到除息前一天的收盤價；天數是交易日。只是過去紀錄，不代表下次也會這樣。</p>`;
}

async function loadDivTab() {
  const stock = currentStock, tk = tabTicket('div');
  ['#div-next', '#div-fill'].forEach(s => { const b = $(s); if (b) b.innerHTML = ''; });
  divPaintNext(stock, null, tk);  // 先用交易所預告畫，FinMind 回來再補
  const list = await loadDividends(stock, '#div-tab', 'div', tk);
  if (!tabLive('div', tk, stock)) return;
  divPaintNext(stock, list, tk);
  divPaintFill(stock, list, tk);
}
