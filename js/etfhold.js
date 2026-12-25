// ETF 成分股異動＋換股公告（2026-12-10，前端 v123；許願池「ETF 的成分哪時候要換股，換了什麼股」）
// 資料：mk/etf_hold.json ← Agent etf_hold_export.py（market_export 17:10、21:40 呼叫）
//   etfs：元大 0050／0056／00713／00940、國泰 00878、群益 00919 的每日持股（投信官網）；chg：前後兩天持股比出的新增／刪除；
//   notices：臺灣指數公司官方「成分股定期審核結果」等公告（生效日與名單在 PDF，點連結看）；kw：公告標題對到 ETF 的關鍵字。
// 畫面：ETF 頁籤折溢價卡下面一行收合 <details id="eh-box">（體驗：預設收合，摘要一行看最近一次換股）。
// 只描述換了什麼，不是買賣建議。
let EhD = null;
async function ehLoad() { if (!EhD) EhD = await Mk.load('etf_hold'); return EhD; }
const ehMd = d => d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '';
const ehEsc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function ehStocks(list, cls) {
  return list.map(r => `<span class="eh-st ${cls}" data-id="${ehEsc(r[0])}" data-name="${ehEsc(r[1])}" role="button">${ehEsc(r[1])}<i>${ehEsc(r[0])}</i></span>`).join('');
}
function ehHtml(id, D) {
  const e = D.etfs && D.etfs[id];
  const chg = (D.chg || []).filter(c => c.etf === id);
  const kw = D.kw && D.kw[id];
  const mine = kw ? (D.notices || []).filter(n => n.t.includes(kw)) : [];
  const last = chg[0];
  let sum;
  const nr = mine.find(n => n.cat === '定審結果');
  if (nr && (!last || nr.d > last.d)) sum = `成分股：${ehMd(nr.d)} 公布新一次審核結果（看 PDF）`;
  else if (!e) sum = '成分股換股：這檔還沒追蹤（看官方公告）';
  else if (last) sum = `成分股換股：最近 ${ehMd(last.d)}　新增 ${last.add.length}・刪除 ${last.del.length}`;
  else sum = `成分股：${ehMd(e.from)} 以來沒有換股`;
  let body = '';
  if (e) {
    body += chg.length ? chg.slice(0, 6).map(c => `<div class="eh-chg"><div class="eh-d">${ehMd(c.d)}<span class="dim">（跟 ${ehMd(c.p)} 比）</span></div>
        ${c.add.length ? `<div class="eh-row"><b class="eh-tag add">新增</b>${ehStocks(c.add, 'add')}</div>` : ''}
        ${c.del.length ? `<div class="eh-row"><b class="eh-tag del">刪除</b>${ehStocks(c.del, 'del')}</div>` : ''}</div>`).join('')
      : `<p class="hint">${ehMd(e.from)}～${ehMd(e.date)} 持股名單沒有變動。</p>`;
    body += `<details class="eh-sub"><summary>目前持股 ${e.n} 檔（${ehMd(e.date)}，投信公告）</summary><div class="eh-hold">${e.h.map(r =>
      `<span class="eh-st" data-id="${ehEsc(r[0])}" data-name="${ehEsc(r[1])}" role="button">${ehEsc(r[1])}<i>${r[2]}%</i></span>`).join('')}</div></details>`;
  }
  const nl = (mine.length ? mine : []).slice(0, 4);
  const others = (D.notices || []).filter(n => !nl.includes(n)).slice(0, 6);
  const li = n => `<a class="eh-n" href="${ehEsc(n.url)}" target="_blank" rel="noopener">${ehMd(n.d)}・${ehEsc(n.t)} ↗</a>`;
  if (nl.length) body += `<div class="eh-lab">這檔指數的官方公告（生效日、名單在 PDF）</div>${nl.map(li).join('')}`;
  else if (!e) body += `<p class="hint">目前追蹤持股的：${Object.keys(D.etfs || {}).join('、')}。其他 ETF 可看下面指數公司的公告。</p>`;
  else if (kw === undefined) body += `<p class="hint">${id === '00878' ? '00878 追蹤 MSCI 指數，換股公告不在臺灣指數公司；' : ''}換股名單以持股比對為準。</p>`;
  body += `<details class="eh-sub"><summary>其他指數最近公告</summary>${others.map(li).join('')}</details>`;
  body += `<p class="hint">「新增／刪除」＝投信每天公告的持股，前後兩天比對出來的（不看權重微調）。指數公司通常在生效前 1～2 週公布審核結果。只描述換了什麼，不是買賣建議。</p>`;
  return `<details id="eh-box"><summary>${sum}</summary><div class="eh-body">${body}</div></details>`;
}
async function ehPaint(stock) {
  const box = $('#etf-body');
  if (!box || !stock || !/^00/.test(stock.stock_id)) return;
  let D;
  try { D = await ehLoad(); } catch (e) {
    const w = $('#eh-box');
    if (w && currentStock === stock) { w.innerHTML = '<summary><span class="dim">成分股換股這次沒抓到　點這裡重試</span></summary>'; w.firstChild.onclick = ev => { ev.preventDefault(); ehPaint(stock); }; }
    return;
  }
  if (currentStock !== stock || !box.querySelector('.etf-card')) return;
  const old = $('#eh-box'); if (old) old.remove();
  box.querySelector('.etf-card').insertAdjacentHTML('afterend', ehHtml(stock.stock_id, D));
  const el = $('#eh-box');
  try { if (localStorage.eh_open === '1') el.open = true; } catch (e) {}
  el.addEventListener('toggle', () => { try { localStorage.eh_open = el.open ? '1' : '0'; } catch (e) {} });
  el.querySelectorAll('.eh-st').forEach(s => s.onclick = () => openStock({ stock_id: s.dataset.id, stock_name: s.dataset.name }));
}
if (typeof loadEtf === 'function') {
  const _ehLoadEtf = loadEtf;
  loadEtf = async function () { const st = currentStock; await _ehLoadEtf.apply(this, arguments); ehPaint(st); };
}
