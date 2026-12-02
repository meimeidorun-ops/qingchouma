// 籌碼轉折標記（2026-12-02，前端 v99；許願池最終目標路線圖第 3 步）
// 外資／投信「連賣轉買」「連買轉賣」、融資減價漲 → 自選清單代號旁一個小標籤（.wl-turn）＋個股頁重點卡一條（#dt-turn）。
// 資料：mk/inst.json、mk/margin.json（近 40 交易日，張）、mk/day.json（pct5、20 日均成交值）、mk/notice.json（除權息）。
// 門檻由專家小組用實際資料定（成交值前 350 大每天約各 5 檔）：
//   外資：前 5 天每天都賣超（累計 ≥ 門檻）＋最新一天買超 ≥ max(200 張, 20 日均量 2%)；反向＝轉賣。
//   投信：前 3 天每天都賣超（累計 ≥ 門檻）＋最新一天買超 ≥ max(50 張, 20 日均量 1%)；反向＝轉賣。
//   融資減價漲：5 天前融資 ≥ 1000 張、5 日減少 ≥ 8%，且股價 5 日漲幅 ≥ 全市場中位數 +5 個百分點（至少 +3%）；
//     融資日期要和行情檔同一天（股價和融資對得上），近 5 個交易日～未來 10 天有除權息的不算（強制回補、除息會失真）。
//   只算 4 位數普通股（排除 ETF、DR）。只描述籌碼變化，沒有經過歷史回測，不是買賣訊號。
// 不想看：localStorage.turn_off='1'。
const TURN_RULE = {
  f: { name: '外資', prev: 5, minLots: 200, pctVol: 0.02 },
  t: { name: '投信', prev: 3, minLots: 50, pctVol: 0.01 },
};

let turnCache = null; // { key, map: Map(id -> result) }

async function turnData() {
  const [inst, margin, notice] = await Promise.all([Mk.load('inst'), Mk.load('margin'), Mk.load('notice').catch(() => null)]);
  const dayRaw = await Mk.load('day');
  const key = `${inst.updated}|${margin.updated}|${dayRaw.updated}`;
  if (turnCache && turnCache.key === key) return turnCache;
  const day = await Mk.dayMap();
  // 全市場 5 日漲幅中位數（4 位數普通股）
  const p5 = [];
  day.forEach(d => { if (/^\d{4}$/.test(d.id) && d.pct5 != null) p5.push(d.pct5); });
  p5.sort((a, b) => a - b);
  const med5 = p5.length ? p5[Math.floor(p5.length / 2)] : 0;
  turnCache = { key, inst, margin, notice, day, dayDate: dayRaw.date, med5, map: new Map() };
  return turnCache;
}

const mmdd = s => (s || '').slice(5).replace('-', '/');

function lastIdx(a) { if (!a) return -1; for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return i; return -1; }

function turnFor(C, id) {
  if (C.map.has(id)) return C.map.get(id);
  const out = { inst: [], margin: null, instDay: null, mgDay: null };
  C.map.set(id, out);
  if (!/^\d{4}$/.test(id)) return out;
  const d = C.day.get(id);
  const avgLots = d && d.money20 && d.close ? d.money20 * 1000 / d.close : 0; // 20 日均成交值（百萬）÷ 收盤 → 張
  const I = C.inst.s[id];
  if (I) {
    ['f', 't'].forEach((k, j) => {
      const a = I[j], R = TURN_RULE[k];
      const li = lastIdx(a);
      if (li < R.prev) return;
      const v = a[li];
      const thr = Math.max(R.minLots, avgLots * R.pctVol);
      if (Math.abs(v) < thr) return;
      const dir = v > 0 ? 1 : -1;
      let run = 0, sum = 0;
      for (let i = li - 1; i >= 0 && a[i] != null && a[i] * dir < 0; i--) { run++; sum += a[i]; }
      if (run < R.prev || Math.abs(sum) < thr) return;
      out.inst.push({ k, dir, v, run, sum });
      out.instDay = C.inst.days[li];
    });
  }
  const M = C.margin.s[id];
  if (M && d && d.pct5 != null) {
    const a = M[0], li = lastIdx(a);
    const mgDay = C.margin.days[li];
    const today = twDateStr();
    const from = C.margin.days[Math.max(0, li - 5)];
    const until = new Date(Date.parse(today) + 10 * 864e5).toISOString().slice(0, 10);
    const exdiv = C.notice && C.notice.exdiv.some(x => x[1] === id && x[0] >= from && x[0] <= until);
    if (li >= 5 && mgDay === C.dayDate && !exdiv && a[li - 5] >= 1000) {
      const chg = (a[li] / a[li - 5] - 1) * 100;
      const need = Math.max(3, C.med5 + 5);
      if (chg <= -8 && d.pct5 >= need) { out.margin = { chg, pct5: d.pct5, from: a[li - 5], to: a[li] }; out.mgDay = mgDay; }
    }
  }
  return out;
}

// 清單上的小標籤：最多 1 個、最多 3 個字
function turnShort(r) {
  if (r.inst.length) {
    const f = r.inst.find(x => x.k === 'f'), t = r.inst.find(x => x.k === 't');
    if (f && t && f.dir === t.dir) return { txt: `外投${f.dir > 0 ? '↗' : '↘'}`, cls: f.dir > 0 ? 'up' : 'down' };
    const x = f || t;
    return { txt: `${x.k === 'f' ? '外' : '投'}${x.dir > 0 ? '↗' : '↘'}`, cls: x.dir > 0 ? 'up' : 'down' };
  }
  if (r.margin) return { txt: '資減漲', cls: 'up' };
  return null;
}

function turnLines(r) {
  const L = [];
  r.inst.forEach(x => L.push({ cls: x.dir > 0 ? 'up' : 'down',
    txt: `${TURN_RULE[x.k].name}連${x.dir > 0 ? '賣' : '買'} ${x.run} 天→${x.dir > 0 ? '轉買' : '轉賣'} ${numFmt(Math.abs(Math.round(x.v)))} 張` }));
  if (r.margin) L.push({ cls: 'up', txt: `融資 5 日 ${r.margin.chg.toFixed(1)}%・股價 5 日 +${r.margin.pct5.toFixed(1)}%` });
  return L;
}

const turnOff = () => { try { return localStorage.getItem('turn_off') === '1'; } catch (e) { return false; } };

async function turnPaintWatch() {
  const items = $$('#watchlist .wl-item');
  items.forEach(el => { const x = el.querySelector('.wl-turn'); if (x) x.remove(); const n = el.querySelector('.nf-tag'); if (n) n.hidden = false; });
  if (turnOff() || !items.length) return;
  let C;
  try { C = await turnData(); } catch (e) { return; }
  for (const el of items) {
    const r = turnFor(C, el.dataset.id), s = turnShort(r);
    if (!s) continue;
    const code = el.querySelector('.wl-code');
    if (!code || code.querySelector('.wl-turn')) continue;
    // 處置、注意 > 轉折 > 除權息：只有除權息標籤時讓位
    const nf = code.querySelector('.nf-tag');
    if (nf && nf.classList.contains('info')) nf.hidden = true;
    const tag = document.createElement('span');
    tag.className = `wl-turn ${s.cls}`;
    tag.textContent = s.txt;
    code.appendChild(tag);
  }
}

function turnExplain(stock, C, r) {
  const I = C.inst.s[stock.stock_id], days = C.inst.days;
  const n = Math.min(10, days.length);
  const fmt = v => v == null ? '—' : `<span class="${signClass(v)}">${v > 0 ? '+' : ''}${numFmt(Math.round(v))}</span>`;
  const rows = I ? days.slice(-n).map((dd, k) => { const i = days.length - n + k; return `<tr><td>${mmdd(dd)}</td><td>${fmt(I[0][i])}</td><td>${fmt(I[1][i])}</td></tr>`; }).reverse().join('') : '';
  showModal(`<div class="modal-title">${stock.stock_name || stock.stock_id} 籌碼轉折</div>
    ${turnLines(r).map(x => `<div class="nf-row"><span class="wl-turn ${x.cls}" style="margin-left:0">${x.txt}</span></div>`).join('')}
    <div class="dim" style="margin-top:8px;line-height:1.6">
      ・法人資料 ${mmdd(r.instDay || days[days.length - 1])}${r.mgDay ? `、融資資料 ${mmdd(r.mgDay)}` : ''}（盤後公布；盤中看到的是上一個交易日）<br>
      ・外資：前 5 天每天都賣（買），最新一天反過來買（賣）超過 200 張且超過 20 日均量 2%<br>
      ・投信：前 3 天每天都賣（買），最新一天反過來超過 50 張且超過 20 日均量 1%<br>
      ・融資減價漲：融資 5 日減 8% 以上、股價 5 日漲幅比全市場中位數多 5 個百分點以上（近期有除權息的不算）</div>
    ${rows ? `<table class="turn-tbl"><tr class="dim"><td>日期</td><td>外資（張）</td><td>投信（張）</td></tr>${rows}</table>` : ''}
    <div class="dim" style="margin-top:8px">只描述籌碼變化，還沒經過歷史回測，不是買賣訊號。</div>
    <button class="modal-btn" id="turn-close" style="text-align:center;margin-top:10px">關閉</button>`);
  $('#turn-close').addEventListener('click', closeModal);
}

async function turnPaintDetail(stock) {
  const box = $('#dt-turn');
  if (!box) return;
  box.hidden = true;
  box.innerHTML = '';
  if (turnOff()) return;
  try {
    const C = await turnData();
    if (currentStock !== stock) return;
    const r = turnFor(C, stock.stock_id), L = turnLines(r);
    if (!L.length) return;
    const s = turnShort(r);
    box.dataset.short = s.txt;
    box.dataset.cls = s.cls;
    box.innerHTML = `<span class="dim">籌碼轉折</span>${L.map(x => `<span class="wl-turn ${x.cls}">${x.txt}</span>`).join('')}`;
    box.onclick = () => turnExplain(stock, C, r);
    box.hidden = false;
  } catch (e) { /* 沒資料就不顯示 */ }
}

// 掛在原本的清單公告標籤、個股公告之後（不改母程式）
if (typeof noticePaintWatchTags === 'function') {
  const _np = noticePaintWatchTags;
  noticePaintWatchTags = async function () { await _np.apply(this, arguments); await turnPaintWatch(); };
}
if (typeof paintDetailFlags === 'function') {
  const _pf = paintDetailFlags;
  paintDetailFlags = function (stock) { turnPaintDetail(stock); return _pf.apply(this, arguments); };
}
