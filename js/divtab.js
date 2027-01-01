// 個股「股利」頁籤（2026-12-03，許願池）：下次除權息、最近幾次填息天數、歷年股利。
// 資料：下次除權息＝mk/notice.json（證交所 TWT48U／櫃買預告）＋FinMind 股利表裡日期在今天之後的；
// 填息＝5 年日K（klLongDaily，未還原權息的收盤價）；歷年股利＝tab-fundamental.js divLoad／divSummary。
// 只描述過去發生的事；填息天數不是預測。

const DIV_FILL_N = 8;  // 填息表最多列幾次

function divDateTxt(d) {
  if (!d) return '—';
  const w = '日一二三四五六'[new Date(d + 'T00:00:00+08:00').getDay()];
  return `${d.slice(0, 4)}/${d.slice(5, 7)}/${d.slice(8, 10)}（${w}）`;
}

// 填息：除息前一個交易日收盤價 = 目標；除息日起第幾個交易日收盤 ≥ 目標就算填息（除息當天就達到＝當天）
// ev：股數變動（分割、減資、大量配股）→ 之後的股價要乘回倍數才能跟除息前比
function divFillStats(list, rows, ev = []) {
  const out = [];
  if (!rows || !rows.length) return out;
  const r = rows.filter(x => x && x.date && x.close > 0).sort((a, b) => a.date < b.date ? -1 : 1);
  const first = r[0].date, last = r[r.length - 1];
  for (const e of list) {
    if (!e.exDate || e.exDate > last.date || e.exDate <= first) continue;
    if (!e.cash && e.stock >= DIV_BIG) continue;  // 等於股票分割，談不上填息
    const i = r.findIndex(x => x.date >= e.exDate);
    if (i <= 0) continue;
    const pre = r[i - 1].close, at = x => x.close * divMul(ev, e.exDate, x.date);
    let j = -1;
    for (let k = i; k < r.length; k++) { if (at(r[k]) >= pre) { j = k; break; } }
    out.push({
      exDate: e.exDate, cash: e.cash, stock: e.stock, pre,
      days: j >= 0 ? j - i + 1 : null,             // 交易日數（當天＝1）
      fillDate: j >= 0 ? r[j].date : '',
      gap: j >= 0 ? 0 : (pre - at(last)) / pre * 100,  // 還差幾 %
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
  const price = hdrPx.id === stock.stock_id ? hdrPx.v : NaN;
  box.classList.toggle('on', !!ev);
  if (ev) {
    const dd = Math.round((new Date(ev.date + 'T00:00:00+08:00') - new Date(today + 'T00:00:00+08:00')) / 86400e3);
    const yld = price > 0 && ev.cash ? `・約股價的 ${(ev.cash / price * 100).toFixed(2)}%` : '';
    box.innerHTML = `<div class="div-next on"><div class="dn-t">下次除${ev.kind}</div>
      <div class="dn-v"><b>${divDateTxt(ev.date)}</b>${dd === 0 ? '　<b>今天</b>' : `　還有 ${dd} 天`}</div>
      ${ev.cash ? `<div class="dn-s">現金股利 <b>${+ev.cash.toFixed(3)}</b> 元${yld}</div>` : ''}
      <div class="dn-h">前一個交易日收盤前買進才領得到（${ev.src}）</div></div>`;
  } else {
    const lastEx = (list || []).find(x => x.exDate && x.exDate < today);
    box.innerHTML = `<div class="dn-one">下次除權息　還沒公告<span>${lastEx ? `上次 ${divDateTxt(lastEx.exDate)}` : '&nbsp;'}</span></div>`;
  }
}

async function divPaintFill(stock, D, tk) {
  const box = $('#div-fill'), sum = () => $('#div-fs');
  if (!box) return;
  box.innerHTML = '<div class="section-label">填息紀錄</div><div class="loading" style="padding:10px">載入中…</div>';
  let rows = null;
  try { rows = await klLongDaily(stock); } catch (e) { console.warn('div fill daily failed', e); }
  if (!tabLive('div', tk, stock)) return;
  if (!rows || !rows.length) { box.innerHTML = '<div class="section-label">填息紀錄</div><div></div>'; if (sum()) sum().innerHTML = '&nbsp;'; failLine(box.lastChild, '近 5 年的股價', () => divPaintFill(stock, D, tk)); return; }
  const st = divFillStats(D.list, rows, D.ev);
  if (!st.length) { box.innerHTML = ''; if (sum()) sum().innerHTML = '&nbsp;'; return; }
  const done = st.filter(x => x.days != null);
  const med = done.length ? (() => { const s = done.map(x => x.days).sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; })() : null;
  if (sum()) sum().innerHTML = `最近 ${st.length} 次除息，<b>${done.length}</b> 次填息${done.length ? `，通常要 <b>${med}</b> 個交易日` : ''}`;
  box.innerHTML = `<div class="section-label"><span>填息紀錄${infoBtn('填息', `填息＝除息後，收盤價回到除息前一天的收盤價。天數是交易日，只算過去發生的，不代表下次也會這樣。${D.ev.length ? '股票分割、減資、大量配股過的，已用換算後的股價比。' : ''}`)}</span> <small>最近 ${st.length} 次</small></div>
    <div class="table-wrap"><table class="data-table compact"><thead><tr><th>除權息日</th><th>現金</th><th>除息前收盤</th><th>幾天填息</th></tr></thead><tbody>
      ${st.map(x => `<tr><td>${x.exDate.slice(2).replace(/-/g, '/')}</td><td>${x.cash ? +x.cash.toFixed(3) : '—'}${x.stock ? `<span class="dim">＋股${+x.stock.toFixed(2)}</span>` : ''}</td><td>${pxFmt(x.pre)}</td>
        <td>${x.days == null ? `<span class="dim">還沒（差 ${x.gap.toFixed(1)}%）</span>` : x.days === 1 ? '當天' : `${x.days} 天<span class="dim"> ${(x.fillDate.slice(0, 4) === x.exDate.slice(0, 4) ? x.fillDate.slice(5) : x.fillDate.slice(2)).replace(/-/g, '/')}</span>`}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// 答案：近一年配多少、殖利率；連續幾年、填息紀錄
function divPaintAns(D, S, price) {
  const ok = price > 0, y = ok && S.ttm ? S.ttm / price * 100 : null, extra = [];
  if (S.small) extra.push(`另配股票股利 ${numFmt(S.small, 2)} 元${y != null || ok ? `，合計約 <b>${((y || 0) + S.small * 10).toFixed(2)}%</b>（除權後股價漲回來才算數）` : ''}`);
  if (S.big) extra.push(`近一年配股 ${numFmt(S.big, 1)} 元，等於股票分割，不算進殖利率`);
  $('#div-ans').innerHTML = ansHtml('近一年現金股利', S.n > 1 ? `配 ${S.n} 次` : '', `${S.ttm ? numFmt(S.ttm, 2) + ' 元' : '沒有配現金'}${y != null ? `<small class="t">現金殖利率 <b>${y.toFixed(2)}%</b></small>` : ''}`,
    ...extra, S.run === 1 ? '' : S.run ? `連續 <b>${S.run}${S.run >= 8 ? ' 年以上' : ' 年'}</b>配現金` : '最近一年度沒有配現金', '<span id="div-fs">填息紀錄計算中…</span>');
}

async function loadDivTab() {
  const stock = currentStock, tk = tabTicket('div');
  ['#div-next', '#div-fill', '#div-tab'].forEach(s => { const b = $(s); if (b) b.innerHTML = ''; });
  $('#div-ans').innerHTML = ansWait('近一年現金股利', 2);
  divPaintNext(stock, null, tk);  // 先用交易所預告畫，FinMind 回來再補
  let D;
  try { D = await divLoad(stock); } catch (e) {
    console.warn('loadDividends failed', e);
    if (!tabLive('div', tk, stock)) return;
    $('#div-ans').innerHTML = '';
    $('#div-tab').innerHTML = `<div class="error-msg can-retry">歷年股利載入失敗：${errText(e)}</div>`;
    return;
  }
  if (!tabLive('div', tk, stock)) return;
  if (!D.list.length) {
    // 剛上市、換代號（例：中光電 5371 → 3718）的查不到舊紀錄，不能寫成「沒配過」
    const f = /^00/.test(stock.stock_id) ? null : await mkShard(stock.stock_id).catch(() => null), young = !f || (f.q || []).length < 8;
    if (!tabLive('div', tk, stock)) return;
    $('#div-ans').innerHTML = ''; $('#div-tab').innerHTML = `<div class="error-msg plain">${young ? '這個代號還沒有配息紀錄' : '近 8 年沒有配過股利'}</div>`; divPaintNext(stock, D.list, tk); return; }
  const S = divSummary(D);
  divPaintTable(D, S);
  divPaintAns(D, S, hdrPx.id === stock.stock_id ? hdrPx.v : NaN);
  divPaintNext(stock, D.list, tk);
  const fill = divPaintFill(stock, D, tk);
  if (hdrPx.id !== stock.stock_id) {  // 股價晚一點到 → 補上殖利率
    const p = await headerPrice(stock);
    await fill;
    if (tabLive('div', tk, stock) && p > 0) { const t = $('#div-fs') ? $('#div-fs').innerHTML : '&nbsp;'; divPaintAns(D, S, p); $('#div-fs').innerHTML = t; divPaintNext(stock, D.list, tk); }
  }
}
