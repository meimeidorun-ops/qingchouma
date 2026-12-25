// 選股（2026-12-26 重寫，畫面在 rank.js）：一排膠囊＝現在的條件；「＋條件」打開底部面板，每個條件後面寫「加上去剩幾檔」。
// 資料都是全市場檔：day、inst、margin、scores、temp、dt、val、mmacd、wmacd、ml（只列上市櫃普通股）。
// 中長線（mk/ml.json，Agent midlong_screen.py）：回測與名單同一套規則，前 4 條有統計支持，其他 8 條沒通過 → 規則和門檻不可以調。
const SCR_ML = { mlV2: 'v2', mlRevHi: 'revHi', mlRevTurn: 'revTurn', mlTrend: 'trend', mlNear: 'near52', mlLowPB: 'lowPB', mlMacd: 'mmacd', mlYield: 'yield', mlGarp: 'garp', mlMom: 'mom', mlInst: 'inst', mlLowVol: 'lowVol' };
const SCR_ML_MAIN = 4;
const SCR_MM = { mmUp: 0, mmNeg: 1, mmTurn: 2, mmPos: 3 }, SCR_WK = { wkUp: 0, wkNeg: 1, wkTurn: 2, wkPos: 3 };  // 值＝mmacd／wmacd.json 狀態碼（0＝三種向上都算）
const SCR_LABEL = {
  mlV2: '四項綜合前 20%', mlRevHi: '營收創兩年高', mlRevTurn: '營收由衰轉盛', mlTrend: '多頭排列＋成長', mlNear: '接近一年新高', mlLowPB: '低淨值比轉好', mlMacd: '月 K MACD 向上', mlYield: '高息穩營收', mlGarp: '便宜成長股', mlMom: '長期強勢股', mlInst: '法人長期買進', mlLowVol: '低波動高息',
  fbuy3: '外資連買 3 天以上', fsell3: '外資連賣 3 天以上', tbuy3: '投信連買 3 天以上', tfirst: '投信剛轉買', ft5: '外資投信 5 日同買', inst5: '三大法人 5 日買超',
  mgdn5: '融資 5 日減少', mgup5: '融資 5 日增逾 10%', sbldn5: '借券 5 日減少', sblup5: '借券 5 日增加', lowdt: '當沖占比 <30%',
  up: '今天上漲', up5: '5 日上漲', ma60: '站上季線', high60: '接近 60 日新高', rsiLow: 'RSI 低於 30', volUp: '成交放大 1.5 倍', notHot: '溫度不過熱', cold: '溫度偏冷',
  wkUp: '週 K 柱向上', wkNeg: '週 K 綠柱縮短', wkTurn: '週 K 剛翻紅', wkPos: '週 K 紅柱變長', mmUp: '月 K 柱向上', mmNeg: '月 K 綠柱縮短', mmTurn: '月 K 剛翻紅', mmPos: '月 K 紅柱變長',
  score70: '評分 70 以上', pe15: '本益比 <15', yld5: '殖利率 ≥5%', pb1: '淨值比 <1', yoy20: '單月年增 ≥20%', rev12: '單月營收一年新高', revHigh: '近 3 月營收創高', revTurn: '營收轉強',
  tse: '只看上市', otc: '只看上櫃', liq: '成交值 ≥1 億', liq5: '成交值 ≥5 億',
};
// 面板：字串＝膠囊；{l, o}＝一排只能選一個
const SCR_SHEET = [
  ['範圍', '', [{ l: '成交值', o: [['liq', '≥1 億'], ['liq5', '≥5 億']] }, { l: '市場', o: [['tse', '上市'], ['otc', '上櫃']] }]],
  ['中長線（抱 3 個月～1 年）', '選一個・做過 9 年回測', ['ML']],
  ['法人', C => (C.inst ? `到 ${mdTxt(C.inst.days[C.inst.days.length - 1])}` : ''), [{ l: '外資', o: [['fbuy3', '連買 3 天'], ['fsell3', '連賣 3 天']] }, { l: '投信', o: [['tbuy3', '連買 3 天'], ['tfirst', '剛轉買']] }, 'ft5', 'inst5']],
  ['融資・借券・當沖', C => (C.margin ? `融資到 ${mdTxt(C.margin.days[C.margin.days.length - 1])}` : ''), [{ l: '融資 5 日', o: [['mgdn5', '減少'], ['mgup5', '增逾 10%']] }, { l: '借券 5 日', o: [['sbldn5', '減少'], ['sblup5', '增加']] }, 'lowdt']],
  ['股價', '', ['up', 'up5', 'ma60', 'high60', 'volUp', 'rsiLow', { l: '溫度', o: [['notHot', '不過熱 <80'], ['cold', '偏冷 <40']] }]],
  ['MACD 柱子', '綠縮＝綠柱變短；紅長＝紅柱變長', [{ l: '週 K 線', o: [['wkUp', '向上'], ['wkNeg', '綠縮'], ['wkTurn', '翻紅'], ['wkPos', '紅長']] }, { l: '月 K 線', o: [['mmUp', '向上'], ['mmNeg', '綠縮'], ['mmTurn', '翻紅'], ['mmPos', '紅長']] }]],
  ['基本面', '', ['score70', 'pe15', 'yld5', 'pb1', 'yoy20', 'rev12', 'revHigh', 'revTurn']],
];
const SCR_ONE = [...SCR_SHEET.flatMap(g => g[2]).filter(x => x.o).map(x => x.o.map(y => y[0])), Object.keys(SCR_ML)];  // 互斥的一組
const SCR_SETS = [['中長線綜合', ['mlV2', 'liq']], ['外資投信同買', ['ft5', 'ma60', 'liq']], ['營收大增', ['yoy20', 'rev12', 'liq']], ['高配息', ['yld5', 'liq']]];
const SCR_START = ['mlV2', 'mlRevHi', 'tbuy3', 'yld5'];
const SCR_SORT = [['money', '成交值', '高到低'], ['pct', '今日漲跌', '漲最多在前'], ['score', '評分', '高到低'], ['f5', '外資 5 日買超', '多到少'], ['t5', '投信 5 日買超', '多到少'], ['yoy', '營收單月年增', '高到低'], ['yld', '殖利率', '高到低'], ['pe', '本益比', '低到高']];
const SCR_FILE = { inst: ['fbuy3', 'fsell3', 'tbuy3', 'tfirst', 'ft5', 'inst5'], margin: ['mgdn5', 'mgup5'], dt: ['lowdt', 'sbldn5', 'sblup5'], temp: ['ma60', 'high60', 'rsiLow', 'notHot', 'cold'], scores: ['score70', 'revHigh', 'revTurn'], val: ['pe15', 'yld5', 'pb1', 'yoy20', 'rev12'], mmacd: Object.keys(SCR_MM), wmacd: Object.keys(SCR_WK), ml: Object.keys(SCR_ML) };
const SCR_OF = Object.fromEntries(Object.entries(SCR_FILE).flatMap(([f, ks]) => ks.map(k => [k, f])));
const scrRead = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return Array.isArray(v) ? v : d; } catch (e) { return d; } };
const Scr = {
  on: new Set(scrRead('scr_on', ['liq']).filter(k => k in SCR_LABEL)), sort: SCR_SORT.some(x => x[0] === localStorage.getItem('scr_sort')) ? localStorage.getItem('scr_sort') : 'money', sets: scrRead('scr_sets', []).filter(s => s && s.n && Array.isArray(s.on)),
  save() { rkLs('scr_on', JSON.stringify([...this.on])); rkLs('scr_sort', this.sort); rkLs('scr_sets', JSON.stringify(this.sets)); },
};
const scrKey = O => Object.keys(O).find(k => Scr.on.has(k)) || null;
const scrWkKey = () => scrKey(SCR_WK), scrMmKey = () => scrKey(SCR_MM), scrMlKey = () => scrKey(SCR_ML);
const scrRival = k => (SCR_ONE.find(g => g.includes(k)) || []).filter(x => x !== k);

// ---------------------------------------------------------------- 條件
const scrRunLen = (a, sgn) => { let n = 0; while (a && n < a.length && a[a.length - 1 - n] * sgn > 0) n++; return n; };
const scrSum = (a, n) => { let s = 0; if (a) for (let i = Math.max(0, a.length - n); i < a.length; i++) s += a[i] || 0; return s; };
const SCR_T = {
  liq: r => r.amt >= 100, liq5: r => r.amt >= 500, tse: r => r.d.mkt === 'TPE', otc: r => r.d.mkt === 'TWO',
  up: r => !r.p.old && r.p.pct > 0, up5: r => r.d.pct5 > 0, volUp: r => !r.p.old && r.d.money20 > 0 && r.p.money >= r.d.money20 * 1.5,
  fbuy3: r => scrRunLen(r.f, 1) >= 3, fsell3: r => scrRunLen(r.f, -1) >= 3, tbuy3: r => scrRunLen(r.t, 1) >= 3,
  tfirst: r => { const n = scrRunLen(r.t, 1), b = r.t && r.t.slice(0, r.t.length - n); return n > 0 && n <= 2 && scrSum(b, 10) <= 0 && !b.slice(-5).some(v => v > 0); },  // 最近 1～2 天才買，之前 5 天都沒買、10 天合計沒買超
  ft5: r => scrSum(r.f, 5) > 0 && scrSum(r.t, 5) > 0, inst5: r => scrSum(r.f, 5) + scrSum(r.t, 5) + scrSum(r.dl, 5) > 0,
  mgdn5: r => r.mg5 != null && r.mg5 < 0, mgup5: r => r.mg5 != null && r.mg5 >= 0.1, sbldn5: r => r.sb5 != null && r.sb5 < 0, sblup5: r => r.sb5 != null && r.sb5 > 0, lowdt: r => r.dtp != null && r.dtp < 30,
  ma60: r => r.T && r.T[1] > 0, high60: r => r.T && r.T[4] >= 98, rsiLow: r => r.T && r.T[3] < 30, notHot: r => r.T && r.T[0] < 80, cold: r => r.T && r.T[0] < 40,  // temp：[溫度, 60日乖離%, 20日漲跌%, RSI, 60 日區間位置%]
  score70: r => r.S && r.S[0] >= 70, revHigh: (r, C) => r.S && r.S[2] >= C.revCut, revTurn: r => r.S && r.S[3] >= 80,
  pe15: r => r.V && r.V[0] > 0 && r.V[0] < 15, yld5: r => r.V && r.V[1] >= 5 && r.V[1] <= 30, pb1: r => r.V && r.V[2] > 0 && r.V[2] < 1, yoy20: r => r.V && r.V[5] >= 20 && r.V[3] >= 1, rev12: r => r.V && r.V[7] >= 12 && r.V[3] >= 1,
};
for (const k in SCR_ML) SCR_T[k] = (r, C) => r.Q && r.Q[1] && (r.Q[0] & (1 << C.ml.keys.indexOf(SCR_ML[k])));  // 中長線只列前 350 大，跟回測的股票池一致
for (const k in SCR_MM) SCR_T[k] = r => r.MM && r.MM[0] && (!SCR_MM[k] || r.MM[0] === SCR_MM[k]);
for (const k in SCR_WK) SCR_T[k] = r => r.WK && r.WK[0] && (!SCR_WK[k] || r.WK[0] === SCR_WK[k]);

// 把每檔的資料備好；資料沒變就沿用上一份（面板裡每點一下都要重算全部條件的檔數）
async function scrCtx(P, all) {
  const need = new Set(['inst', 'scores', 'val', ...(all ? Object.keys(SCR_FILE) : [...Scr.on].map(k => SCR_OF[k]).filter(Boolean))]);
  const F = {};
  await Promise.all([...need].map(async f => { F[f] = await Mk.load(f).catch(() => null); }));
  const old = Scr.ctx;
  if (old && old.live === P.live && old.day === P.day && old.open === P.open && Object.keys(F).every(f => old[f] === F[f])) return old;
  const C = Object.assign({ live: P.live, day: P.day, open: P.open, P, rows: [], bits: {} }, F), { inst, margin: mg, scores: sc, temp: tp, dt, val, mmacd, wmacd, ml } = F;
  // 營收創高的股票很多檔並列第一（百分位取平均，最高常只有 7x）→ 門檻跟當天最高分取小的，才不會永遠 0 檔
  C.revCut = sc ? Math.min(80, Math.max(...Object.values(sc.items).map(x => x[2] || 0))) : 80;
  const ML = mg ? mg.days.length : 0, DL = dt ? dt.days.length : 0;
  for (const [id, d] of P.day) {
    if (!/^[1-9]\d{3}$/.test(id)) continue;  // 普通股
    const p = P.get(id);
    if (!p || p.close == null) continue;
    const r = { id, d, p, amt: rkAmt(p, P), V: val && val.s[id], S: sc && sc.items[id], T: tp && tp.stk.s[id], MM: mmacd && mmacd.s[id], WK: wmacd && wmacd.s[id], Q: ml && ml.s[id] };
    if (inst && inst.s[id]) { r.f = rkInstRow(inst, id, 0); r.t = rkInstRow(inst, id, 1); r.dl = rkInstRow(inst, id, 2); }
    const M = mg && mg.s[id] && mg.s[id][0], D = dt && dt.s[id];
    if (M && M[ML - 1] != null && M[ML - 6] >= 200) { const b = M[ML - 6] * Mk.capSh(id, mg.days[ML - 6]); r.mg5 = (M[ML - 1] - b) / b; }
    if (D) { r.dtp = D[0][DL - 1]; const b = D[1][DL - 6] == null ? null : Math.round(D[1][DL - 6] * Mk.capSh(id, dt.days[DL - 6])); if (b >= 100 && D[1][DL - 1] != null) r.sb5 = D[1][DL - 1] - b; }
    r.f5 = inst ? scrSum(r.f, 5) * (d.close || p.close) : null; r.t5 = inst ? scrSum(r.t, 5) * (d.close || p.close) : null;  // 張×元＝千元
    C.rows.push(r);
  }
  return (Scr.ctx = C);
}
const scrHas = (C, k) => !SCR_OF[k] || !!C[SCR_OF[k]];
function scrBit(C, k) { return C.bits[k] || (C.bits[k] = Uint8Array.from(C.rows, r => (SCR_T[k](r, C) ? 1 : 0))); }
function scrCount(C, ks) { const B = ks.filter(k => scrHas(C, k)).map(k => scrBit(C, k)); let n = 0; for (let i = 0; i < C.rows.length; i++) if (B.every(b => b[i])) n++; return n; }
const scrWith = k => [...Scr.on].filter(x => x !== k && !scrRival(k).includes(x)).concat(k);

async function scrRun(P) {
  const C = await scrCtx(P, !!$('#modal-card .ss'));
  scrMlLine(C);
  const bad = [...Scr.on].find(k => !scrHas(C, k));
  if (bad) throw Object.assign(new Error(bad), { what: `「${SCR_LABEL[bad]}」的資料` });
  const on = [...Scr.on], B = on.map(k => scrBit(C, k)), S = Scr.sort, wk = scrWkKey(), mm = scrMmKey(), ml = scrMlKey(), md = [];
  const yi = v => (v == null ? '—' : rkYi(v)), yi1 = v => { if (v == null) return '—'; const a = v / 1e5, t = Math.abs(a) >= 100 ? numFmt(Math.round(a)) : a.toFixed(1); return /^-?0\.0$/.test(t) ? '0' : `${a > 0 ? '+' : ''}${t} 億`; };
  const bar = (v, h, u) => `${h}${['', '綠柱縮短', '剛翻紅', '紅柱變長'][v[0]]} ${v[1]} ${u}`;
  C.rows.forEach((r, i) => { if (B.every(b => b[i])) md.push(r); });
  const rows = md.map(r => {
    const V = r.V || [], v = { money: r.p.old ? 0 : r.p.money || 0, pct: r.p.old || r.p.pct == null ? -999 : r.p.pct, score: r.S ? r.S[0] ?? -1 : -1, f5: r.f5 ?? -1e15, t5: r.t5 ?? -1e15, yoy: V[5] ?? -9999, yld: V[1] > 30 ? -1 : V[1] ?? -1, pe: V[0] > 0 ? -V[0] : -1e6 }[S];
    const big = { money: () => rkYi(v * 1e3, false), pct: () => (v === -999 ? '—' : pctFmt(v)), score: () => (v < 0 ? '—' : v), f5: () => yi(r.f5), t5: () => yi(r.t5), yoy: () => rkP(V[5]), yld: () => (V[1] == null ? '—' : `${V[1].toFixed(2)}%`), pe: () => (V[0] > 0 ? `${rkNum(V[0])}<small>倍</small>` : '虧損') }[S]();
    const Q = ml && r.Q, sub = wk || mm ? [wk && bar(r.WK, mm ? '週' : '週 K ', '週'), mm && bar(r.MM, wk ? '月' : '月 K ', '個月')] : Q ? [`近 3 月年增 ${rkP(Q[2], 0)}`, `本益比 ${Q[3] > 0 ? rkNum(Q[3]) : '虧損'}`] : [`5日外資 ${yi1(r.f5)}`, `投信 ${yi1(r.t5)}`];
    return { id: r.id, p: r.p, v, big, c: ['pct', 'f5', 't5', 'yoy'].includes(S) && v > -999 ? signClass(v) : S === 'score' && v >= 70 ? 'gold' : '', sub, score: S === 'score' ? null : r.S ? r.S[0] : null, act: S === 'score' && v >= 0 ? 'score' : '' };
  }).sort((a, b) => b.v - a.v);
  const { inst } = C, L = inst ? inst.days[inst.days.length - 1] : '';
  return { rows, day: rows.length <= 400 ? P.date : '', left: `<b>符合 ${rows.length} 檔</b>`, right: `<button type="button" data-b="sort">依${SCR_SORT.find(x => x[0] === S)[1]}</button>`, empty: rows.length ? '' : scrZero(C), warn: P.warn,
    extra: [`股價 ${P.txt}${L ? `，法人到 ${mdTxt(L)}` : ''}。${wk || mm || ml ? '' : '左下角的外資、投信＝近 5 日買賣超金額（約）。'}`,
      wk ? `週 K 柱向上＝柱子連續 2 週以上往上，後面的數字是連幾週。只算到 ${mdTxt(C.wmacd.date)} 收完的那一週，圖上本週還沒收完，可能不一樣。` : '', mm ? '月 K 柱向上＝柱子連續 2 個月以上往上。這個月還沒收完，月底前可能變。' : '', wk || mm ? '這組沒有回測，不是買賣訊號。' : ''].filter(Boolean).join('</p><p class="rk-hp">') };
}
function scrZero(C) {
  const on = [...Scr.on], B = (a, k, t, n) => `<button type="button" data-${a}="${k}"><span>${t}</span><b>${n} 檔</b></button>`;
  const drop = on.map(k => [k, scrCount(C, on.filter(x => x !== k))]).filter(x => x[1]).sort((a, b) => a[1] - b[1]).slice(0, 3);
  const base = on.filter(k => k === 'liq' || k === 'liq5'), solo = on.filter(k => !base.includes(k)).map(k => [k, scrCount(C, [k, ...base])]).filter(x => x[1]).slice(0, 4);
  return `<div class="rk-0"><b>沒有同時符合的股票</b>${drop.length ? `<p>拿掉一個條件會變成</p>${drop.map(([k, n]) => B('drop', k, `拿掉「${SCR_LABEL[k]}」`, n)).join('')}` : ''}${on.length > 1 && solo.length ? `<p>或只看其中一個</p>${solo.map(([k, n]) => B('only', k, SCR_LABEL[k], n)).join('')}` : ''}</div>`;
}

// ---------------------------------------------------------------- 一排膠囊、中長線成績
function scrChips() {
  const on = [...Scr.on].sort((a, b) => /^liq/.test(a) - /^liq/.test(b)), few = on.every(k => /^liq/.test(k));
  return `<button type="button" class="add" data-sc="sheet">${few ? '＋ 條件' : `${on.length} 個條件`}</button>${on.map(k => `<button type="button" class="on" data-off="${k}" aria-label="拿掉 ${SCR_LABEL[k]}">${SCR_LABEL[k]}<i>×</i></button>`).join('')}${few ? SCR_START.map(k => `<button type="button" data-add="${k}">${SCR_LABEL[k]}</button>`).join('') : ''}`;
}
const scrSg = v => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
function scrMlLine(C) {
  const k = scrMlKey(), st = k && C.ml && C.ml.st[SCR_ML[k]], box = $('#rk-ml'), s = st && st['120'];
  Scr.ml = C.ml; box.hidden = !st;
  if (st) box.innerHTML = s && s.net != null ? (st.ok ? `<span>抱半年比同期股票多賺 <b>${scrSg(s.net)}</b></span><span>贏過 <b>${s.win.toFixed(0)}%</b></span>` : `<span class="w">回測沒通過</span><span>抱半年比同期多賺 <b>${scrSg(s.net)}</b></span>`) : '<span>還沒回測，看說明</span>';
}
function scrMlModal() {
  const k = scrMlKey(), m = Scr.ml, st = k && m && m.st[SCR_ML[k]];
  if (!st) return;
  const H = [['60', '3 個月'], ['120', '半年'], ['240', '1 年']], s = st['120'], has = s && s.net != null, row = (t, f, c = '') => `<tr class="${c}"><td>${t}</td>${H.map(h => `<td>${f(st[h[0]], h[0])}</td>`).join('')}</tr>`;
  showModal(`<div class="modal-title">${SCR_LABEL[k]}</div><p class="rk-hp a">${st.desc}</p><p class="rk-hp">${st.ok ? '9 年回測，抱半年有統計支持（其他長度只供參考）。' : `回測沒通過：${st.why || '還沒回測'}。只能當觀察。`}</p>
    ${!has ? '' : `<table class="ml-t"><tr><th>買進後抱</th>${H.map(h => `<th>${h[1]}</th>`).join('')}</tr>${row('平均比同期股票多賺', x => scrSg(x.net))}${row('贏過同期股票（沒扣成本）', x => `${x.win.toFixed(0)}%`)}${row('跌超過兩成的比例', x => `${x.bad.toFixed(0)}%`)}${row('（全部股票）', (x, h) => `${m.base[h].bad.toFixed(0)}%`, 'dim')}</table>
    <p class="rk-hp">半年多賺：2017～2020 ${scrSg(s.h1.ex - 0.47)}、2021 以後 ${scrSg(s.h2.ex - 0.47)}。${s.win < 50 && s.net > 0 ? '贏的不到一半，平均是靠少數大漲股拉高。' : ''}這是每月約 ${Math.round(st.perMonth)} 檔一起算的，單買一兩檔可能差很多。</p>
    <p class="rk-hp">算法：成交值前 350 大、每月取樣一次、隔天收盤買進，含股利、扣成本 0.47%。「同期股票」＝同一天成交值相近的股票。條件本來就是從這段歷史找出來的，以後效果可能變差。過去統計，不是買賣建議。</p>`}
    <button class="modal-btn sh-no" id="ml-x">關閉</button>`);
  $('#ml-x').onclick = closeModal;
}

// ---------------------------------------------------------------- 底部面板
function scrToggle(k, on = !Scr.on.has(k)) { for (const x of scrRival(k)) Scr.on.delete(x); if (on) Scr.on.add(k); else Scr.on.delete(k); }
function scrApply() { Scr.save(); rkScroll().scrollTop = 0; openRank(); if ($('#modal-card .ss')) scrSheetPaint(); }
function scrSheet() {
  showModal(`<div class="ss"><div class="ss-h"><b>選股條件</b><button type="button" data-x="clear"></button></div><div class="ss-b"></div><div class="ss-f"><button type="button" data-x="ok">讀取中…</button></div></div>`);
  Scr.more = Object.keys(SCR_ML).indexOf(scrMlKey()) >= SCR_ML_MAIN; Scr.naming = false; Scr.back = null;
  $('#modal-card .ss').addEventListener('click', scrSheetClick);
  scrSheetPaint();
}
const scrSame = a => a.length === Scr.on.size && a.every(k => Scr.on.has(k));
async function scrSheetPaint() {
  const box = $('#modal-card .ss-b'), t = ++modalSeq;
  let C;
  try { C = await scrCtx(await rkPrices(), true); } catch (e) { if (t === modalSeq && box) { failLine(box, '選股資料', scrSheetPaint); $('#modal-card [data-x="ok"]').textContent = '關閉'; } return; }
  if (t !== modalSeq || !box || !box.isConnected) return;
  const cls = (k, n) => `${Scr.on.has(k) ? 'on' : n === 0 ? 'z' : ''}`, cnt = k => (scrHas(C, k) ? scrCount(C, scrWith(k)) : null);
  const chip = k => { const n = cnt(k); return `<button type="button" class="${cls(k, n)}" data-c="${k}"${n == null && !Scr.on.has(k) ? ' disabled' : ''}>${SCR_LABEL[k]}<s>${n == null ? '—' : n}</s></button>`; };
  const seg = x => { const none = !x.o.some(y => Scr.on.has(y[0])); return `<div class="ss-l"><span>${x.l}</span><div class="rk-s"><button type="button" class="${none ? 'on' : ''}" data-n="${x.o[0][0]}">不限</button>${x.o.map(([k, l]) => { const n = cnt(k); return `<button type="button" class="${cls(k, n)}" data-c="${k}"${n == null && !Scr.on.has(k) ? ' disabled' : ''}>${l}</button>`; }).join('')}</div></div>`; };
  const mls = Object.keys(SCR_ML), set = (n, on, i) => `<button type="button" class="${scrSame(on) ? 'on' : ''}" data-set="${i}">${mkEsc(n)}${typeof i === 'string' ? `<i data-del="${i}" aria-label="刪除">×</i>` : ''}</button>`;
  const mine = Scr.sets.some(s => scrSame(s.on)) || SCR_SETS.some(s => scrSame(s[1])) || !Scr.on.size;
  let h = `<div class="ss-g">現成的組合${mine || Scr.naming ? '' : '<button type="button" data-x="name">＋ 存目前條件</button>'}</div>${Scr.naming ? '<div class="ss-n"><input class="sh-in" maxlength="10" placeholder="取個名字，10 個字內" enterkeyhint="done"><button type="button" data-x="save">存</button></div>' : ''}<div class="ss-w">${Scr.sets.map((s, i) => set(s.n, s.on, 'm' + i)).join('')}${SCR_SETS.map((s, i) => set(s[0], s[1], i)).join('')}</div>`;
  for (const [g, note, items] of SCR_SHEET) {
    const nt = typeof note === 'function' ? note(C) : note;
    h += `<div class="ss-g">${g}${nt ? `<small>${nt}</small>` : ''}</div>`;
    let w = [];
    const flush = () => { if (w.length) h += `<div class="ss-w">${w.join('')}</div>`; w = []; };
    for (const x of items) {
      if (x === 'ML') { w = mls.slice(0, Scr.more ? 99 : SCR_ML_MAIN).map(chip); if (!Scr.more) w.push('<button type="button" class="q" data-x="more">其他 8 條（回測沒通過）</button>'); } else if (typeof x === 'string') w.push(chip(x)); else { flush(); h += seg(x); }
    }
    flush();
  }
  const was = box.querySelector('.sh-in'), typed = was ? was.value : '', foc = was && document.activeElement === was;
  if (box._h !== h) { const top = box.scrollTop; box._h = h; box.innerHTML = h; box.scrollTop = top; }
  $('#modal-card [data-x="ok"]').textContent = [...Scr.on].some(k => !scrHas(C, k)) ? '有資料沒抓到' : `看 ${scrCount(C, [...Scr.on])} 檔`;
  $('#modal-card [data-x="clear"]').textContent = Scr.back ? '復原' : scrSame(['liq']) ? '' : '清除';
  const inp = box.querySelector('.sh-in');
  if (inp && inp !== was) { inp.value = typed; if (foc || Scr.naming === 1) inp.focus(); Scr.naming = 2; inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); scrSaveSet(inp.value); } }; }
}
function scrSaveSet(v) {
  const n = String(v || '').trim() || [...Scr.on].filter(k => !/^liq/.test(k)).slice(0, 1).map(k => SCR_LABEL[k])[0] || '我的組合';
  if (Scr.sets.length >= 12) return toastShow('最多存 12 組，先刪掉一組再存', 'warn');
  Scr.sets.unshift({ n: n.slice(0, 12), on: [...Scr.on], sort: Scr.sort });
  try { localStorage.setItem('scr_sets', JSON.stringify(Scr.sets)); } catch (e) { Scr.sets.shift(); return toastShow('手機空間滿了，沒有存成', 'warn'); }
  Scr.naming = false; Scr.save(); scrSheetPaint();
}
function scrSheetClick(e) {
  e.stopPropagation();  // 彈窗共用的「按 data-x 就關閉」（homelist.js）不要管這個面板
  const del = e.target.closest('[data-del]'), b = e.target.closest('button');
  if (!b || b.disabled) return;
  const { c, n, x, set } = b.dataset;
  if (del) { const i = +del.dataset.del.slice(1), [s] = Scr.sets.splice(i, 1); Scr.save(); scrSheetPaint(); toastOk(`已刪除「${s.n}」`, () => { Scr.sets.splice(i, 0, s); Scr.save(); if ($('#modal-card .ss')) scrSheetPaint(); }); return; }
  if (x === 'ok') return closeModal();
  if (x === 'more') { Scr.more = true; return scrSheetPaint(); }
  if (x === 'name') { Scr.naming = 1; return scrSheetPaint(); }
  if (x === 'save') return scrSaveSet($('#modal-card .ss .sh-in').value);
  if (x === 'clear') { if (Scr.back) { Scr.on = new Set(Scr.back); Scr.back = null; } else { Scr.back = [...Scr.on]; Scr.on = new Set(['liq']); } return scrApply(); }
  Scr.back = null;
  if (set != null) { const s = set[0] === 'm' ? Scr.sets[+set.slice(1)] : { on: SCR_SETS[+set][1] }; Scr.on = new Set(s.on.filter(k => k in SCR_LABEL)); if (s.sort) Scr.sort = s.sort; } else if (n) scrRival(n).concat(n).forEach(k => Scr.on.delete(k)); else if (c) scrToggle(c); else return;
  scrApply();
}
function scrSortSheet() {
  showModal(`<div class="sh-hd"><b>排序</b></div><div class="sh-list">${SCR_SORT.map(([k, l, d]) => `<button type="button" class="sh-row${k === Scr.sort ? ' cur' : ''}" data-k="${k}">${l}<small>${k === Scr.sort ? '✓　' : ''}${d}</small></button>`).join('')}</div>`);
  $('#modal-card .sh-list').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; Scr.sort = b.dataset.k; closeModal(); scrApply(); };
}

$('#rk-sub').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || Rank.cat !== 'screen') return;
  if (b.dataset.sc) return scrSheet();
  if (b.dataset.off) scrToggle(b.dataset.off, false); else if (b.dataset.add) scrToggle(b.dataset.add, true); else return;
  $('#rk-sub').scrollLeft = 0;
  scrApply();
});
$('#rk-ml').addEventListener('click', scrMlModal);
$('#rk-list').addEventListener('click', e => {
  const b = e.target.closest('[data-drop], [data-only]');
  if (!b) return;
  e.stopImmediatePropagation();
  if (b.dataset.drop) Scr.on.delete(b.dataset.drop); else Scr.on = new Set([...Scr.on].filter(k => /^liq/.test(k)).concat(b.dataset.only));
  scrApply();
}, true);