// 選股篩選器（2026-11-21）：排行裡的「選股」分類。勾條件 → 全市場（上市櫃普通股）同時符合的股票。
// 資料都是已經在用的全市場檔：mk/day.json、inst.json、margin.json、scores.json、temp.json、ind.json。
// 2026-12-24：「中長線」單選，mk/ml.json（Agent midlong_screen.py，回測與名單同一套規則）。前 4 條有統計支持，其他收在「沒通過的 8 條」
const SCR_ML = { mlV2: 'v2', mlRevHi: 'revHi', mlRevTurn: 'revTurn', mlTrend: 'trend', mlNear: 'near52', mlLowPB: 'lowPB', mlMacd: 'mmacd', mlYield: 'yield', mlGarp: 'garp', mlMom: 'mom', mlInst: 'inst', mlLowVol: 'lowVol' };
const SCR_ML_MAIN = 4;
const SCR_ML_NAME = { mlV2: '營收＋估值綜合前 20%', mlRevHi: '營收創兩年高', mlRevTurn: '營收由衰轉盛', mlTrend: '多頭排列＋成長', mlNear: '接近一年新高', mlLowPB: '低淨值比轉好', mlMacd: '月K MACD 向上', mlYield: '高息穩營收', mlGarp: '便宜成長股', mlMom: '長期強勢股', mlInst: '法人長期買進', mlLowVol: '低波動高息' };
const SCR_GROUPS = [
  ['中長線', Object.entries(SCR_ML_NAME)],
  ['籌碼', [
    ['fbuy3', '外資連買 3 天↑'], ['tbuy3', '投信連買 3 天↑'], ['ft5', '土洋同買（5 日）'], ['inst5', '三大法人 5 日買超'],
    ['tfirst', '投信剛開始買'], ['mgdn5', '融資 5 日減少'], ['sbldn5', '借券 5 日回補'], ['lowdt', '當沖占比 <30%'],
    ['fsell3', '外資連賣 3 天↑'], ['mgup5', '融資 5 日增 10%↑'], ['sblup5', '借券 5 日增加'],
  ]],
  ['技術', [
    ['up', '今天上漲'], ['ma60', '站上季線'], ['high60', '創 60 日新高'], ['up5', '5 日上漲'],
    ['rsiLow', 'RSI<30 超賣'], ['notHot', '溫度不過熱（<80）'], ['cold', '溫度偏冷（<40）'], ['volUp', '量增（成交值>20日均×1.5）'],
  ]],
  // 2026-12-24（許願池）：月K MACD 柱狀體，四顆單選；mk/mmacd.json（Agent macd_month_export.py）
  // 2026-12-25（許願池）：週K版 mk/wmacd.json（同一支程式，只用收完的週）；週、月各自單選，可以一起勾（取交集）
  ['週K柱', [['wkUp', '柱向上'], ['wkNeg', '綠柱縮短'], ['wkTurn', '剛翻紅'], ['wkPos', '紅柱變長']]],
  ['月K柱', [['mmUp', '柱向上'], ['mmNeg', '綠柱縮短'], ['mmTurn', '剛翻紅'], ['mmPos', '紅柱變長']]],
  ['基本面', [
    ['score70', '評分 ≥70'], ['revHigh', '營收創新高'], ['revTurn', '營收轉好'], ['pe15', '本益比 <15'],
    ['yld5', '殖利率 ≥5%'], ['yoy20', '月營收年增 ≥20%'], ['rev12', '月營收創一年新高'], ['pb1', '淨值比 <1'],
  ]],
  ['範圍', [['liq', '成交值 ≥1 億'], ['liq5', '成交值 ≥5 億'], ['tse', '只看上市'], ['otc', '只看上櫃']]],
];
const SCR_LABEL = Object.fromEntries(SCR_GROUPS.flatMap(g => g[1]));
const SCR_MM = { mmUp: 0, mmNeg: 1, mmTurn: 2, mmPos: 3 };  // 值＝mmacd.json 狀態碼（0＝三種都算）
Object.assign(SCR_LABEL, { mmUp: '月K MACD 柱向上', mmNeg: '月K MACD 綠柱縮短', mmTurn: '月K MACD 剛翻紅', mmPos: '月K MACD 紅柱變長' });
const SCR_WK = { wkUp: 0, wkNeg: 1, wkTurn: 2, wkPos: 3 };  // 同上，wmacd.json
Object.assign(SCR_LABEL, { wkUp: '週K MACD 柱向上', wkNeg: '週K MACD 綠柱縮短', wkTurn: '週K MACD 剛翻紅', wkPos: '週K MACD 紅柱變長' });
const scrWkKey = () => Object.keys(SCR_WK).find(k => Scr.on.has(k)) || null;
const scrMlKey = () => Object.keys(SCR_ML).find(k => Scr.on.has(k)) || null;
const scrMmKey = () => Object.keys(SCR_MM).find(k => Scr.on.has(k)) || null;
const SCR_SORT = [['money', '成交值'], ['pct', '漲跌幅'], ['score', '評分'], ['f5', '外資5日'], ['t5', '投信5日']];
const SCR_START = ['mlV2', 'mlRevHi', 'tbuy3', 'yld5'];
const Scr = {
  open: false,
  on: new Set((() => { try { return JSON.parse(localStorage.getItem('scr_on') || 'null') || ['liq']; } catch (e) { return ['liq']; } })()),
  sort: localStorage.getItem('scr_sort') || 'money',
  save() { try { localStorage.setItem('scr_on', JSON.stringify([...this.on])); localStorage.setItem('scr_sort', this.sort); } catch (e) {} },
};

// 中長線：選到的規則過去表現（Scr.ml＝scrRows 剛載入的 mk/ml.json）
function scrMlCard() {
  const k = scrMlKey(), m = Scr.ml, st = k && m && m.st[SCR_ML[k]];
  if (!st) return '';
  const sg = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`), H = [['60', '3 個月'], ['120', '半年'], ['240', '1 年']];
  const has = st['120'] && st['120'].net != null, s6 = has && st['120'];
  return `<div class="ml-card"><div class="ml-h"><b>${SCR_ML_NAME[k]}</b><span class="${st.ok ? 'ml-ok' : 'ml-no'}">${st.ok ? '有統計支持' : `觀察：${st.why || '還沒回測'}`}</span></div>
    <div class="dim">${st.desc}</div>${!has ? '' : `
    <table><tr><th>買進後抱</th>${H.map(h => `<th>${h[1]}</th>`).join('')}</tr>
      <tr><td>平均比同期股票多賺</td>${H.map(h => `<td>${sg(st[h[0]].net)}</td>`).join('')}</tr>
      <tr><td>贏過同期股票的比例</td>${H.map(h => `<td>${st[h[0]].win.toFixed(0)}%</td>`).join('')}</tr>
      <tr><td>跌超過兩成的比例</td>${H.map(h => `<td>${st[h[0]].bad.toFixed(0)}%</td>`).join('')}</tr>
      <tr><td class="dim">（全部股票）</td>${H.map(h => `<td class="dim">${m.base[h[0]].bad.toFixed(0)}%</td>`).join('')}</tr></table>
    <div class="dim">半年多賺：2017～2020 ${sg(s6.h1.ex - 0.47)}、2021 以後 ${sg(s6.h2.ex - 0.47)}。${s6.win < 50 && s6.net > 0 ? '贏的不到一半，平均是靠少數大漲股拉高，' : ''}這是每月約 ${Math.round(st.perMonth)} 檔一起算的結果，單買一兩檔可能差很多。</div>
    <details class="dim"><summary>怎麼算的</summary>成交值前 350 大、每月取樣一次、隔天收盤買進，含股利、扣成本 0.47%；「同期股票」＝同一天成交值相近的股票。這些條件本來就是從這段歷史研究出來的，以後效果可能變差。過去統計，不是買賣建議。</details>`}</div>`;
}

function scrPanelHtml() {
  const mlOpen = Scr.mlMore || Object.keys(SCR_ML).indexOf(scrMlKey()) >= SCR_ML_MAIN;
  const all = SCR_GROUPS.map(([g, items]) => `<div class="scr-grp"><span class="scr-g">${g}</span>${items.filter((x, i) => g !== '中長線' || i < SCR_ML_MAIN || mlOpen).map(([k, l], i) =>
    `<button class="scr-chip${Scr.on.has(k) ? ' on' : ''}${g === '中長線' && i >= SCR_ML_MAIN ? ' obs' : ''}" data-scr="${k}">${l}</button>`).join('')}${g === '中長線' && !mlOpen ? '<button class="scr-chip obs" data-scrmlmore="1">沒通過回測的 8 條 ▾</button>' : ''}</div>`).join('') + `
    <div class="scr-grp"><span class="scr-g">排序</span>${SCR_SORT.map(([k, l]) => `<button class="scr-chip sort${Scr.sort === k ? ' on' : ''}" data-scrsort="${k}">${l}</button>`).join('')}
      <button class="scr-chip clear" data-scrclear="1">清除條件</button></div>`;
  // 2026-12-24（v144）：46 顆條件原本整片攤開，結果被推到第二頁 → 收成一行，只列已選的（點 × 拿掉）；還沒選條件時給幾個起點
  const on = [...Scr.on].filter(k => SCR_LABEL[k]), few = on.every(k => k === 'liq' || k === 'liq5');
  return `<div class="scr-panel"><details class="scr-d"${Scr.open ? ' open' : ''}><summary>${on.length ? `${on.length} 個條件` : '沒有條件'}<span class="scr-ed">修改</span></summary>${all}</details>
    ${Scr.open ? '' : `<div class="scr-grp">${on.map(k => `<button class="scr-chip on" data-scr="${k}" aria-label="拿掉 ${SCR_LABEL[k]}">${SCR_LABEL[k]}<i>×</i></button>`).join('')}</div>
      ${few ? `<div class="scr-grp"><span class="scr-g">試試看</span>${SCR_START.map(k => `<button class="scr-chip" data-scr="${k}">${SCR_LABEL[k]}</button>`).join('')}</div>` : ''}`}
    ${scrMlCard()}</div>`;
}
$('#rk-list').addEventListener('toggle', e => {
  if (!e.target.classList.contains('scr-d') || Scr.open === e.target.open) return;
  Scr.open = e.target.open;
  openRank();  // 收合時換成「已選條件」那一行
}, true);

async function scrRows(day, px) {
  const mmK = scrMmKey(), mlK = scrMlKey();
  const ml = Scr.ml = mlK ? await Mk.load('ml').catch(() => null) : null;
  if (mlK && !ml) throw new Error('中長線資料暫時抓不到');
  const mlBit = mlK ? 1 << ml.keys.indexOf(SCR_ML[mlK]) : 0;
  let mlN = 0;
  const wkK = scrWkKey();
  const [inst, mg, sc, tp, dtd, val, mm, wk] = await Promise.all(['inst', 'margin', 'scores', 'temp', 'dt', 'val', mmK && 'mmacd', wkK && 'wmacd'].map(n => n ? Mk.load(n).catch(() => null) : null));
  if (mmK && !mm) throw new Error('月K MACD 資料暫時抓不到');
  if (wkK && !wk) throw new Error('週K MACD 資料暫時抓不到');
  let mmN = 0, wkN = 0;  // 只看月K（週K）條件、不管其他條件有幾檔
  // 條件要用的資料檔沒抓到 → 直接說抓不到（原本會顯示「符合 0 檔」，像是條件太嚴）
  const NEED = [[inst, ['fbuy3', 'tbuy3', 'ft5', 'inst5', 'fsell3', 'tfirst']], [mg, ['mgdn5', 'mgup5']], [sc, ['score70', 'revHigh', 'revTurn', 'pe15']],
    [tp, ['ma60', 'high60', 'rsiLow', 'notHot', 'cold']], [dtd, ['lowdt', 'sbldn5', 'sblup5']], [val, ['yld5', 'yoy20', 'rev12', 'pb1']]];
  for (const [file, ks] of NEED) { const k = !file && ks.find(x => Scr.on.has(x)); if (k) throw new Error(`「${SCR_LABEL[k]}」的資料暫時抓不到`); }
  // 營收創新高的股票很多檔並列第一（百分位取平均，最高常只有 7x）→ 門檻跟當天最高分取小的，才不會永遠 0 檔
  const revHiCut = sc ? Math.min(80, Math.max(...Object.values(sc.items).map(x => x[2] || 0))) : 80;
  const DL = dtd ? dtd.days.length : 0;
  const on = Scr.on, L = inst ? inst.days.length : 0, ML = mg ? mg.days.length : 0;
  const run = (a, sgn) => { let n = 0; while (a && n < a.length && a[a.length - 1 - n] * sgn > 0) n++; return n; };
  const sum = (a, n) => { let s = 0; if (a) for (let i = Math.max(0, a.length - n); i < a.length; i++) s += a[i] || 0; return s; };
  const need = k => on.has(k);
  const rows = [];
  for (const [id, d] of day) {
    if (!/^[1-9]\d{3}$/.test(id)) continue;  // 普通股
    const p = px.get(id) || d;
    if (p.pct == null || p.close == null) continue;
    const MM = mm && mm.s[id];  // [狀態碼, 柱連續往上/往下月數, 柱÷股價%, DIF 在 0 軸上]
    const Q = ml && ml.s[id];  // [規則位元, 前350大, 近3月營收年增%, 本益比, 殖利率%, 距一年高點%(100＝在高點), 法人60日%]
    const mmOk = !mmK || (MM && MM[0] && (!SCR_MM[mmK] || MM[0] === SCR_MM[mmK])), mlOk = !mlK || (Q && Q[1] && (Q[0] & mlBit));  // 中長線只列前 350 大，跟回測的股票池一致
    if (mmK && mmOk) mmN++;  // 兩種條件各自算有幾檔（原本先過月K再算中長線，檔數會少報）
    if (mlK && mlOk) mlN++;
    const WK = wk && wk.s[id];
    const wkOk = !wkK || (WK && WK[0] && (!SCR_WK[wkK] || WK[0] === SCR_WK[wkK]));
    if (wkK && wkOk) wkN++;
    if (!mmOk || !mlOk || !wkOk) continue;
    if (need('liq') && !(p.money >= 100)) continue;
    if (need('liq5') && !(p.money >= 500)) continue;
    if (need('tse') && d.mkt !== 'TPE') continue;
    if (need('otc') && d.mkt !== 'TWO') continue;
    if (need('up') && !(p.pct > 0)) continue;
    if (need('up5') && !(d.pct5 > 0)) continue;
    const I = inst && inst.s[id], f = I && I[0], t = I && I[1], dl = I && I[2];
    if ((need('fbuy3') || need('tbuy3') || need('ft5') || need('inst5') || need('fsell3') || need('tfirst')) && !I) continue;
    if (need('fbuy3') && run(f, 1) < 3) continue;
    if (need('tbuy3') && run(t, 1) < 3) continue;
    if (need('fsell3') && run(f, -1) < 3) continue;
    if (need('ft5') && !(sum(f, 5) > 0 && sum(t, 5) > 0)) continue;
    if (need('inst5') && !(sum(f, 5) + sum(t, 5) + sum(dl, 5) > 0)) continue;
    // 投信剛開始買：最近 1～2 天買超，之前 10 天幾乎沒買（合計 ≤0）
    if (need('tfirst') && !(t && t[L - 1] > 0 && run(t, 1) <= 2 && sum(t.slice(0, Math.max(0, L - run(t, 1))), 10) <= 0)) continue;
    const M = mg && mg.s[id] && mg.s[id][0];
    if (need('mgdn5') || need('mgup5')) {
      if (!M || M[ML - 1] == null || M[ML - 6] == null || M[ML - 6] < 200) continue;
      const m5 = M[ML - 6] * Mk.capSh(id, mg.days[ML - 6]), chg = (M[ML - 1] - m5) / m5;
      if (need('mgdn5') && !(chg < 0)) continue;
      if (need('mgup5') && !(chg >= 0.1)) continue;
    }
    const D = dtd && dtd.s[id];  // [當沖占比%[], 借券餘額[], 借券賣出[]]
    if (need('lowdt') && !(D && D[0][DL - 1] != null && D[0][DL - 1] < 30)) continue;
    if (need('sbldn5') || need('sblup5')) {
      const b0 = D && D[1][DL - 1], b5 = D && D[1][DL - 6] != null ? D[1][DL - 6] * Mk.capSh(id, dtd.days[DL - 6]) : null;
      if (b0 == null || b5 == null || b5 < 100) continue;
      if (need('sbldn5') && !(b0 < b5)) continue;
      if (need('sblup5') && !(b0 > b5)) continue;
    }
    const T = tp && tp.stk.s[id];  // [溫度, 60日乖離%, 20日漲跌%, RSI, 區間位置%]
    if ((need('ma60') || need('high60') || need('rsiLow') || need('notHot') || need('cold')) && !T) continue;
    if (need('ma60') && !(T[1] > 0)) continue;
    if (need('high60') && !(T[4] >= 98)) continue;
    if (need('rsiLow') && !(T[3] < 30)) continue;
    if (need('notHot') && !(T[0] < 80)) continue;
    if (need('cold') && !(T[0] < 40)) continue;
    // 量增：今天成交值 ≥ 前 20 日平均 ×1.5（day.json 第 10 欄；盤中用即時成交值，早盤自然比較難達到）
    if (need('volUp') && !(d.money20 && p.money >= d.money20 * 1.5)) continue;
    const V = val && val.s[id];  // [本益比, 殖利率, 淨值比, 營收億, 月增, 年增, 累計年增, 創N月新高, 近3月年增]
    if ((need('yld5') || need('yoy20') || need('rev12') || need('pb1')) && !V) continue;
    if (need('yld5') && !(V[1] >= 5)) continue;
    if (need('pb1') && !(V[2] > 0 && V[2] < 1)) continue;
    if (need('yoy20') && !(V[5] >= 20 && V[3] >= 1)) continue;
    if (need('rev12') && !(V[7] >= 12)) continue;
    const S = sc && sc.items[id];  // [積極, 穩健, 營收創高, 轉折, 近高點, 估值, 低波動, 本益比]
    if ((need('score70') || need('revHigh') || need('revTurn')) && !S) continue;
    if (need('score70') && !(S[0] >= 70)) continue;
    if (need('revHigh') && !(S[2] >= revHiCut)) continue;
    if (need('revTurn') && !(S[3] >= 80)) continue;
    if (need('pe15') && !(S && S[7] != null && S[7] > 0 && S[7] < 15)) continue;
    const f5 = sum(f, 5) * p.close, t5 = sum(t, 5) * p.close;  // 張×元＝千元
    rows.push({ id, name: d.name, px: p, score: S ? S[0] : null, f5, t5, temp: T ? T[0] : null, mm: mmK ? MM : null, wk: wkK ? WK : null, ml: mlK ? Q : null,
      v: { money: p.money || 0, pct: p.pct, score: S ? S[0] ?? -1 : -1, f5, t5 }[Scr.sort] });
  }
  rows.sort((a, b) => b.v - a.v);
  const total = rows.length;
  const bar = (v, head, unit) => (v ? { t: `${head}柱${['', '綠縮', '翻紅', '紅增'][v[0]]} ${v[1]}${unit}`, c: v[0] === 1 ? 'down' : 'up' } : null);
  const bars = r => [bar(r.wk, '週', '週'), bar(r.mm, '月', '月')].filter(Boolean);  // 週、月都勾＝兩行
  const out = rows.map(r => ({ id: r.id, name: r.name, px: r.px, score: r.score, cls: bars(r)[0]?.c || 'flat', main: bars(r)[0]?.t || '', cls2: bars(r)[1]?.c, main2: bars(r)[1]?.t,
    sub: r.ml ? `近3月營收年增 ${r.ml[2] == null ? '—' : `${r.ml[2] > 0 ? '+' : ''}${r.ml[2]}%`}｜本益比 ${r.ml[3] > 0 ? r.ml[3] : '—'}｜殖利率 ${r.ml[4] == null ? '—' : `${r.ml[4]}%`}｜離一年高點 ${r.ml[5] == null ? '—' : `${r.ml[5] - 100}%`}` : `成交 ${numFmt((r.px.money || 0) / 100, 1)} 億｜外資5日 ${r.f5 >= 0 ? '+' : ''}${numFmt(r.f5 / 1e5, 1)} 億｜投信5日 ${r.t5 >= 0 ? '+' : ''}${numFmt(r.t5 / 1e5, 1)} 億${r.temp != null ? `｜溫度 ${r.temp}` : ''}` }));
  // 2026-12-24（v144）：說明原本擠成一大段 → 第一行只講符合幾檔，條件看下面的膠囊就好
  const part = (k, n, attr) => (!k || (total === n && [...on].length === 1) ? '' : `<div class="scr-part">光看「${SCR_LABEL[k]}」有 ${n} 檔${[...on].some(x => x !== k && x !== 'liq' && x !== 'liq5') ? `<button ${attr}="1">只看這個</button>` : ''}</div>`);
  const note = `<div class="scr-sum"><b>符合 ${total} 檔</b>${total > 100 ? '，先列前 100' : ''}</div>${part(mlK, mlN, 'data-scrml')}${part(wkK, wkN, 'data-scrwk')}${part(mmK, mmN, 'data-scrmm')}` +
    (wkK ? `<div>週K向上＝柱子連續 2 週以上往上（右邊週數＝已連幾週往上），算到 ${wk.date.slice(5).replace('-', '/')} 收完的那一週；圖上本週還沒收完，可能不一樣。沒有回測，不是買賣訊號。</div>` : '') +
    (mmK ? '<div>月K向上＝柱子連續 2 個月以上往上。這個月還沒收完，月底前可能變。沒有回測，不是買賣訊號。</div>' : '') +
    `法人 ${inst ? inst.days[L - 1].slice(5) : '—'}、融資 ${mg ? mg.days[ML - 1].slice(5) : '—'}`;
  return { rows: out, note };
}
// 「只看這個」：留那一個條件（中長線／週K／月K）＋成交值門檻，其他清掉（按鈕在 #rk-summary，每次重畫）
$('#rk-summary').addEventListener('click', e => {
  const b = e.target.closest('[data-scrml], [data-scrwk], [data-scrmm]');
  if (!b) return;
  const k = b.dataset.scrml ? scrMlKey() : b.dataset.scrwk ? scrWkKey() : scrMmKey();
  if (!k) return;
  Scr.on = new Set([Scr.on.has('liq5') ? 'liq5' : 'liq', k]);
  Scr.save();
  openRank();
});

// 條件按鈕（事件綁在 #rk-list，畫面重畫也有效）
$('#rk-list').addEventListener('click', e => {
  const b = e.target.closest('.scr-chip');
  if (!b) return;
  e.stopPropagation();
  if (b.dataset.scr) {
    const k = b.dataset.scr;
    if (Scr.on.has(k)) Scr.on.delete(k); else {
      Scr.on.add(k);
      // 互斥的條件
      const ex = { tse: 'otc', otc: 'tse', liq: 'liq5', liq5: 'liq', fbuy3: 'fsell3', fsell3: 'fbuy3', mgdn5: 'mgup5', mgup5: 'mgdn5', notHot: 'cold', cold: 'notHot', sbldn5: 'sblup5', sblup5: 'sbldn5' }[k];
      if (ex) Scr.on.delete(ex);
      if (k in SCR_ML) for (const o in SCR_ML) if (o !== k) Scr.on.delete(o);
      if (k in SCR_MM) for (const o in SCR_MM) if (o !== k) Scr.on.delete(o);
      if (k in SCR_WK) for (const o in SCR_WK) if (o !== k) Scr.on.delete(o);
    }
  } else if (b.dataset.scrmlmore) Scr.mlMore = true;
  else if (b.dataset.scrsort) Scr.sort = b.dataset.scrsort;
  else if (b.dataset.scrclear) Scr.on = new Set(['liq']);
  Scr.save();
  openRank();
}, true);
