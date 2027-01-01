// 排行選股（2026-12-26 從 market.js 拆出來重寫）：五組（選股／熱力圖／行情／籌碼／基本面）→ 分類 → 選項 → 一排說明 → 清單。
// 固定格式：左＝股名、代號＋最多兩個數字；右＝「這個榜用什麼排」的數字，下面是股價和今天漲跌。說明全部收在 ⓘ。
// 選股條件在 screener.js、熱力圖在 heatmap.js、族群強弱圖在 sectorquad.js。
const RK_KEEP = ['etf', 'sec', 'dtk', 'bigk', 'annk', 'valk', 'revk', 'sblk', 'secKind', 'safe', 'etfD'];
const Rank = Object.assign((() => { try { return JSON.parse(localStorage.getItem('rk_opt') || '{}') || {}; } catch (e) { return {}; } })(), {
  cat: localStorage.getItem('rk_cat') || 'up', dir: localStorage.getItem('rk_dir') || 'buy', n: Number(localStorage.getItem('rk_n') || 1),
  noEtf: localStorage.getItem('rk_noetf') === '1', liq: localStorage.getItem('rk_liq') !== '0', mine: '', onlyNew: false, seq: 0, rows: [], secCode: null, heatSec: null, secM: null,
});
const rkLs = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const rkSave = () => rkLs('rk_opt', JSON.stringify(Object.fromEntries(RK_KEEP.filter(k => Rank[k] !== undefined).map(k => [k, Rank[k]]))));

const RK_GRP = [['選股', ['screen']], ['熱力圖', ['heat']], ['行情', ['up', 'down', 'money', 'sector', 'etf', 'ann']],
  ['籌碼', ['f', 't', 'ft', 'fta', 'margin', 'sbl', 'dt', 'big', 'd']], ['基本面', ['val', 'rev', 'score']]];
const RK_NAME = { up: '漲幅', down: '跌幅', money: '成交值', sector: '族群', etf: 'ETF', ann: '處置・除息', f: '外資', t: '投信', ft: '外投', fta: '三大', margin: '融資', sbl: '借券', dt: '當沖', big: '大戶', d: '自營', val: '殖利率・本益比', rev: '營收', score: '評分' };
const RK_WHO = { f: '外資', t: '投信', d: '自營商', ft: '外資＋投信', fta: '三大法人' };
const RK_LEGS = { f: [0], t: [1], d: [2], ft: [0, 1], fta: [0, 1, 2] };  // inst.json 的欄位：外資、投信、自營
const RK_PRICE = ['up', 'down', 'money'];
const rkIsInst = () => Rank.cat in RK_LEGS;
const rkIsEtf = id => id.startsWith('00');
const rkEtfOk = id => !rkIsEtf(id) || (Rank.cat === 'd' ? !!Rank.etfD : !Rank.noEtf);
const RK_STAR = '<svg class="rk-star" viewBox="0 0 24 24" aria-label="自選"><path d="M12 2.5l2.9 5.9 6.5.9-4.7 4.600 1.100 6.500L12 17.300l-5.800 3.100 1.100-6.500L2.600 9.300l6.500-.9z"/></svg>';

// 選項：{k:要改的欄位, o:[[值,名稱]…]}＝單選；{pill, k}＝開關。值沒選過或壞掉就用第一個
const RK_OPT = {
  dir1: { k: 'dir', o: [['buy', '買超'], ['sell', '賣超'], ['streakBuy', '連買'], ['streakSell', '連賣']] },
  dir2: { k: 'dir', o: [['buy', '同買'], ['sell', '同賣'], ['streakBuy', '連買'], ['streakSell', '連賣']] },
  mg: { k: 'dir', o: [['buy', '增加'], ['sell', '減少']] }, n: { k: 'n', o: [[1, '1日'], [5, '5日'], [10, '10日'], [20, '20日']] },
  dtk: { k: 'dtk', o: [['hi', '占比高'], ['lo', '占比低'], ['jump', '比平常高']] }, sblk: { k: 'sblk', o: [['up5', '5 日增加'], ['dn5', '5 日減少'], ['sell', '今天賣出']] },
  valk: { k: 'valk', o: [['yld', '殖利率高'], ['pe', '本益比低'], ['pb', '淨值比低']] }, annk: { k: 'annk', o: [['exdiv', '除權息'], ['punish', '處置股'], ['notice', '注意股']] },
  rev1: { k: 'revk', o: [['yoy', '單月年增'], ['y3', '近3月'], ['ytd', '累計'], ['mom', '月增']] }, rev2: { k: 'revk', o: [['ath', '5年新高'], ['high12', '1年新高']] },
  big1: { k: 'bigk', o: [['up', '大戶增'], ['dn', '大戶減'], ['pplup', '股東增']] }, big2: { k: 'bigk', o: [['hi', '大戶%'], ['k1', '千張%'], ['ppl', '股東數']] },
  etf: { k: 'etf', o: [['prem', '溢價'], ['disc', '折價'], ['in', '流入'], ['out', '流出'], ['size', '規模']] },
  kind: { k: 'secKind', o: [['ind', '產業'], ['con', '概念']] }, sec: { k: 'sec', o: [['chg', '今日'], ['chg5', '5日'], ['money', '成交'], ['f', '外資'], ['t', '投信']] },
  safe: { k: 'safe', o: [[false, '積極版'], [true, '穩健版']] },
};
function rkOptRows() {
  const c = Rank.cat, streak = String(Rank.dir).startsWith('streak');
  if (RK_PRICE.includes(c)) return [...(c === 'money' ? [] : [{ pill: '成交值 ≥1 億', k: 'liq', on: Rank.liq }]), { pill: '含 ETF', k: 'noEtf', on: !Rank.noEtf }];
  if (rkIsInst()) return [c === 'ft' || c === 'fta' ? 'dir2' : 'dir1', ...(streak ? [] : ['n']), { pill: '+ETF', k: c === 'd' ? 'etfD' : 'noEtf', on: c === 'd' ? !!Rank.etfD : !Rank.noEtf }];
  if (c === 'margin') return ['mg', 'n', { pill: '+ETF', k: 'noEtf', on: !Rank.noEtf }];
  if (c === 'etf') return ['etf', ...(/^(in|out)/.test(Rank.etf) ? [{ pill: '近 5 日', k: 'etf5', on: /5$/.test(Rank.etf) }] : [])];
  if (c === 'sector') return Rank.secCode ? ['sec'] : ['kind', 'sec'];
  return { dt: ['dtk'], sbl: ['sblk'], val: ['valk'], ann: ['annk'], rev: ['rev1', 'rev2'], big: ['big1', 'big2'], score: ['safe'] }[c] || [];
}
function rkFix() {  // 沒選過、或存壞的值 → 用預設
  if (!(Rank.cat in RK_NAME) && !['screen', 'heat'].includes(Rank.cat)) Rank.cat = 'up';
  const ok = (k, ...sets) => { if (!sets.some(s => RK_OPT[s].o.some(x => x[0] === Rank[k]))) Rank[k] = RK_OPT[sets[0]].o[0][0]; };
  ok('dir', 'dir1'); ok('n', 'n'); ok('dtk', 'dtk'); ok('sblk', 'sblk'); ok('valk', 'valk'); ok('annk', 'annk'); ok('revk', 'rev1', 'rev2'); ok('bigk', 'big1', 'big2');
  if (!['in5', 'out5'].includes(Rank.etf)) ok('etf', 'etf');
  if (!Rank.secCode) Rank.secM = null;
  ok('secKind', 'kind'); ok('sec', 'sec'); Rank.safe = Rank.safe === true;
  if (Rank.cat === 'margin' && Rank.dir.startsWith('streak')) Rank.dir = Rank.dir === 'streakSell' ? 'sell' : 'buy';
}
const rkSecKey = () => Rank.secCode && Rank.secM ? Rank.secM : Rank.sec;  // 成分股裡的排序自己記，回到族群清單不會被改掉

function rkHead(title) {
  const g = RK_GRP.find(x => x[1].includes(Rank.cat)) || RK_GRP[2], S = $('#screen-rank');
  Rank.lastIn = Object.assign(Rank.lastIn || {}, { [g[0]]: Rank.cat });
  S.classList.toggle('push', !!(Rank.cat === 'sector' ? Rank.secCode : Rank.cat === 'heat' && Rank.heatSec));
  if (title) $('#rk-title').textContent = title;
  const put = (el, h) => { if (el._h !== h) { el._h = h; el.innerHTML = h; return true; } return false; };
  put($('#rk-seg'), RK_GRP.map(x => `<button type="button" class="${x === g ? 'on' : ''}" data-cat="${Rank.lastIn[x[0]] || x[1][0]}">${x[0]}</button>`).join(''));
  const cat = $('#rk-cat'), many = g[1].length > 7;
  cat.hidden = g[1].length < 2 || S.classList.contains('push');
  cat.classList.toggle('many', many);
  if (put(cat, g[1].map(k => `<button type="button" class="${k === Rank.cat ? 'on' : ''}" data-cat="${k}">${RK_NAME[k]}</button>`).join(''))) scrollTabIntoView(cat.querySelector('.on'));
  const sub = $('#rk-sub');
  if (Rank.cat === 'screen') { put(sub, scrChips()); sub.className = 'rk-op chips'; sub.hidden = false; return; }
  const h = Rank.cat === 'heat' ? heatOps() : rkOptRows().map(x => {
    if (typeof x !== 'string') return `<button type="button" class="rk-p${x.on ? ' on' : ''}" data-t="${x.k}" aria-pressed="${!!x.on}">${x.pill}</button>`;
    const O = RK_OPT[x], cur = O.k === 'sec' ? rkSecKey() : O.k === 'etf' ? String(Rank.etf).replace('5', '') : Rank[O.k];
    return `<div class="rk-s">${O.o.map(([v, l]) => `<button type="button" class="${cur === v ? 'on' : ''}" data-k="${O.k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  }).join('');
  sub.className = 'rk-op';
  sub.hidden = !h;
  put(sub, h);
}

// ---------------------------------------------------------------- 價格：收盤檔已經是最新的一天就用它（全部股票）；不然用鉅亨即時（成交值前 700 檔＋自選）
async function rkPrices() {
  const [day, file] = [await Mk.dayMap(), await Mk.load('day')], D = file.date;
  const P = { day, D, date: D, live: null, txt: `收盤 ${mdTxt(D)}`, get: id => day.get(id) };
  if (!twMarketOpen() && String(expectedQuoteDay()).replace(/-/g, '') <= D.replace(/-/g, '')) return P;
  // 剛剛抓到過的（同一天）：這次失敗或太慢就留著用，不要整個榜跳回昨天收盤
  const last = Mk.liveData && Mk.liveData.date > D && Mk.liveData.date.replace(/-/g, '') === twToday() ? Mk.liveData : null;
  let slow = false;
  try {
    if (Date.now() - (Rank.liveBad || 0) < 2e4) throw 0;  // 剛失敗過，20 秒內不再等
    const get = Mk.live();
    let L = await Promise.race([get, new Promise(r => setTimeout(r, Math.max(0, 2500 - (Date.now() - Mk.liveT0)), null))]);
    if (!L) {  // 2.5 秒還沒回來 → 先放手上有的，回來（或確定失敗）再換上
      if (!Rank.redo) {
        Rank.redo = true;
        const redo = () => { Rank.redo = false; if (mkActive('#screen-rank')) openRank({ soft: true }); };
        get.then(redo, () => { Rank.liveBad = Date.now(); redo(); });
      }
      if (!last) return Object.assign(P, { warn: `即時股價還在抓，先放 ${mdTxt(D)} 收盤` });
      L = last; slow = true;
    }
    return rkLive(P, L, slow ? '' : null);
  } catch (e) {
    if (e) Rank.liveBad = Date.now();
    if (last) return rkLive(P, last, `停在 ${last.time.slice(0, 5)}・重試`);
    P.warn = `即時抓不到，股價是 ${mdTxt(D)} 收盤`; return P;
  }
}
function rkLive(P, L, warn) {
    const { D, day } = P;
    if (!(L.date > D)) return P;  // 今天休市
    const open = twMarketOpen();
    return Object.assign(P, { live: L, open, date: L.date, txt: open ? `即時 ${L.time.slice(0, 5)}` : `收盤 ${mdTxt(L.date)}`, miss: L.miss, warn: warn != null ? warn : L.miss ? `有 ${L.miss} 檔沒抓到` : '',
      get: id => L.get(id) || (day.has(id) ? Object.assign({}, day.get(id), { old: D }) : null) });  // old＝今天沒有報價，數字是哪一天的
}
// 成交值門檻：盤中累計到現在的量還不夠，改用前 20 日平均跟今天取大的
const rkDayC = (P, id) => (P.day.get(id) || P.get(id) || {}).close || 0;  // 籌碼金額＝張數 × 收盤檔那天的收盤價（盤中不跟著今天的股價跳）
const rkAmt = (p, P) => !p ? 0 : P.open ? Math.max(p.old ? 0 : p.money || 0, (P.day.get(p.id) || {}).money20 || 0) : p.money || 0;

// ---------------------------------------------------------------- 寫數字
const rkYi = (k, sign = true) => { const a = Math.abs(k), s = k < 0 ? '-' : sign && k > 0 ? '+' : ''; return a >= 1e4 ? `${s}${numFmt(a / 1e5, a >= 1e8 ? 0 : 1)} 億` : `${s}${numFmt(a / 10)} 萬`; };  // 千元
const rkLots = v => `${v > 0 ? '+' : ''}${numFmt(v)} 張`;
const rkP = (v, d = 1) => v == null ? '—' : `${v > 0 ? '+' : ''}${Math.abs(v) >= 100 ? numFmt(v) : v.toFixed(d)}%`;
const rkNum = v => v == null ? '—' : v >= 100 ? numFmt(v) : String(v);
const rkTag = (t, c = '') => `<span class="tag ${c}">${t}</span>`;
function rkLow(p) {
  if (!p || p.close == null) return '&nbsp;';
  if (p.old) return `${pxFmt(p.close)} <em class="dim">${mdTxt(p.old)}</em>`;
  return `${pxFmt(p.close)} <em class="${p.pct == null ? 'dim' : signClass(+p.pct.toFixed(2))}">${p.pct == null ? p.ex || '—' : pctFmt(p.pct).replace('+0.00', '0.00')}</em>`;
}

// 右上已經是今天漲跌 % 的榜，下面改寫漲跌幾元，不要同一個數字寫兩次
function rkChg(p) {
  let chg = p.chg;
  if (chg == null) {  // 收盤檔只有漲跌 %（兩位小數）→ 推回昨收，再對到股價的跳動單位，才不會差一分錢
    const x = p.close / (1 + p.pct / 100), t = x < 10 ? 0.01 : x < 50 ? 0.05 : x < 100 ? 0.1 : x < 500 ? 0.5 : x < 1000 ? 1 : 5, r = Math.round(x / t) * t;
    chg = p.close - (Math.abs(r - x) < x * 0.00012 ? r : x);
  }
  return `${pxFmt(p.close)} <em class="${signClass(chg)}">${chg > 0 ? '+' : ''}${pxFmt(chg, p.close)}</em>`;
}

// ---------------------------------------------------------------- 各分類怎麼排。回傳 {rows, metric 右邊那欄叫什麼, left 資料日, day 資料日（比「新」用）}
const RK_RUN = {
  price(P) {
    const c = Rank.cat, src = P.live ? [...P.live.values()] : [...P.day.values()];
    const rows = src.filter(r => (r.pct != null || c === 'money' && r.ex) && rkEtfOk(r.id) && (c === 'money' || !Rank.liq || rkAmt(r, P) >= 100) && (c === 'money' || (c === 'up' ? r.pct > 0 : r.pct < 0)));
    rows.sort(c === 'up' ? (a, b) => b.pct - a.pct || b.money - a.money : c === 'down' ? (a, b) => a.pct - b.pct || b.money - a.money : (a, b) => b.money - a.money);
    return { metric: RK_NAME[c], left: P.txt, rows: rows.map(r => {
      return c === 'money' ? { id: r.id, big: rkYi(r.money * 1e3, false), sub: [`${numFmt(r.vol)} 張`], p: r }
        : { id: r.id, big: pctFmt(r.pct), c: signClass(r.pct), sub: [`成交 ${rkYi(r.money * 1e3, false)}`], low: rkChg(r), p: r };
    }) };
  },
  async inst(P) {
    const d = await Mk.load('inst'), legs = RK_LEGS[Rank.cat], same = legs.length > 1, L = d.days.length, WHO = ['外資', '投信', '自營'];
    const streak = Rank.dir.startsWith('streak'), sgn = Rank.dir === 'buy' || Rank.dir === 'streakBuy' ? 1 : -1, minRun = same ? 2 : 3, rows = [];
    for (const id in d.s) {
      const p = P.get(id);
      if (!rkEtfOk(id) || !p) continue;
      const each = legs.map(k => rkInstRow(d, id, k)), c = rkDayC(P, id);
      let n = 0;
      const tots = legs.map(() => 0);
      if (streak) {  // 從最新一天往回數：那一天「每一方」都同方向才算一天
        while (n < L && each.every(a => a[L - 1 - n] * sgn > 0)) { each.forEach((a, j) => { tots[j] += a[L - 1 - n]; }); n++; }
        if (n < minRun) continue;
      } else {
        each.forEach((a, j) => { for (let i = Math.max(0, L - Rank.n); i < L; i++) tots[j] += a[i] || 0; });
        if (!tots.every(x => x * sgn > 0)) continue;
      }
      const lots = Math.round(tots.reduce((s, x) => s + x, 0)), amt = Math.abs(lots) * c, cls = sgn > 0 ? 'up' : 'down';
      rows.push({ id, v: streak ? n : amt, v2: amt, c: cls, big: streak ? `${n}<small>${n >= L ? '天以上' : '天'}</small>` : rkYi(amt * sgn),
        sub: streak ? [rkLots(lots), rkYi(amt, false)] : same ? legs.slice(0, 2).map((k, j) => `${WHO[k]} ${tots[j] > 0 ? '+' : ''}${numFmt(tots[j])}${j ? '' : ' 張'}`) : [rkLots(lots)] });
    }
    rows.sort((a, b) => b.v - a.v || b.v2 - a.v2);
    const w = (same ? '同' : '') + (sgn > 0 ? '買' : '賣');
    return { rows, day: d.days[L - 1], left: `法人到 ${mdTxt(d.days[L - 1])}`, metric: streak ? `${same ? '一起' : ''}連${sgn > 0 ? '買' : '賣'}天數` : `${Rank.n > 1 ? '約 ' : ''}${Rank.n} 日${same ? w : w + '超'}${Rank.n > 1 ? '' : '金額'}` };
  },
  async margin(P) {
    const d = await Mk.load('margin'), L = d.days.length, back = Math.min(Rank.n, L - 1), sgn = Rank.dir === 'sell' ? -1 : 1, rows = [];
    for (const id in d.s) {
      if (!rkEtfOk(id) || !P.day.has(id)) continue;
      const a = d.s[id][0], now = a[L - 1], was = a[L - 1 - back] * Mk.capSh(id, d.days[L - 1 - back]);
      if (was < 500 || (now - was) * sgn <= 0) continue;  // 餘額不到 500 張的不排
      const v = (now - was) / was * 100;
      rows.push({ id, v: v * sgn, big: rkP(v), sub: [rkLots(Math.round(now - was)), `餘額 ${numFmt(now)} 張`] });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.days[L - 1], left: `融資到 ${mdTxt(d.days[L - 1])}`, metric: `${back} 日${sgn > 0 ? '增加' : '減少'}` };
  },
  async dt(P) {
    const d = await Mk.load('dt'), L = d.days.length, k = Rank.dtk, rows = [];
    for (const [id, s] of Object.entries(d.s)) {
      const q = P.day.get(id), r = s[0][L - 1];
      if (!/^[1-9]\d{3}$/.test(id) || !q || r == null || !(q.money >= 100)) continue;
      const prev = s[0].slice(0, L - 1).filter(x => x != null), avg = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
      const v = k === 'hi' ? r : k === 'lo' ? -r : avg == null ? null : r - avg;
      if (v == null || (k === 'jump' && v <= 0)) continue;
      rows.push({ id, v, big: k === 'jump' ? `+${(r - avg).toFixed(1)}` : `${r.toFixed(1)}%`, sub: k === 'jump' ? [`今天 ${r.toFixed(1)}%`, `平常 ${avg.toFixed(1)}%`] : [`平常 ${avg == null ? '—' : avg.toFixed(1)}%`, `成交 ${rkYi(q.money * 1e3, false)}`] });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.days[L - 1], left: `當沖到 ${mdTxt(d.days[L - 1])}`, metric: k === 'jump' ? '比平常多幾個百分點' : '當沖占成交量', extra: `大盤當沖占比：上市 ${d.mkt.tse[L - 1] ?? '—'}%、上櫃 ${d.mkt.otc[L - 1] ?? '—'}%。` };
  },
  async sbl(P) {
    const d = await Mk.load('dt'), L = d.days.length, k = Rank.sblk, rows = [];
    for (const [id, s] of Object.entries(d.s)) {
      const p = P.get(id);
      if (!/^[1-9]\d{3}$/.test(id) || !p) continue;
      const b = s[1], b0 = b[L - 1], b5 = b[L - 6] == null ? null : Math.round(b[L - 6] * Mk.capSh(id, d.days[L - 6])), c = rkDayC(P, id);
      if (k === 'sell') { const x = s[2][L - 1]; if (x) rows.push({ id, v: x * c, big: rkYi(x * c, false), sub: [`${numFmt(x)} 張`, `餘額 ${numFmt(b0)} 張`] }); continue; }
      if (b0 == null || b5 == null || b5 < 100 || b0 === b5 || (k === 'up5') !== (b0 > b5)) continue;
      const g = b0 - b5;
      rows.push({ id, v: Math.abs(g) * c, big: rkYi(g * c), sub: [rkLots(g), rkP(g / b5 * 100)] });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.days[L - 1], left: `借券到 ${mdTxt(d.days[L - 1])}`, metric: k === 'sell' ? '借券賣出金額' : `約 5 日${k === 'up5' ? '增加' : '減少'}` };
  },
  async big(P) {
    const d = await Mk.load('tdcc'), W = d.weeks.length, k = Rank.bigk, rows = [];
    for (const [id, s] of Object.entries(d.s)) {
      if (!/^[1-9]\d{3}$/.test(id) || !P.day.has(id) || !(P.day.get(id).money >= 50)) continue;  // 普通股、成交值 5,000 萬以上
      const [big, k1, , pp] = s, b = big[W - 1], b1 = W > 1 ? big[W - 2] : null, q = pp[W - 1], q1 = W > 1 ? pp[W - 2] : null;
      if (b == null || !(q >= 100)) continue;  // 股東不到 100 人（控股、轉換中）不排
      const R = (v, txt, c, sub) => rows.push({ id, v, big: txt, c, sub }), ppl = `股東 ${numFmt(q)} 人`, bt = `大戶占 ${b.toFixed(1)}%`;
      if (k === 'up' || k === 'dn') { const g = b1 == null ? 0 : +(b - b1).toFixed(2); if (g && (k === 'up') === (g > 0)) R(Math.abs(g), `${g > 0 ? '+' : ''}${g.toFixed(2)}`, '', [bt, ppl]); }
      else if (k === 'pplup') { if (q1 && q > q1) R((q - q1) / q1, rkP((q - q1) / q1 * 100), '', [`${q > q1 ? '+' : ''}${numFmt(q - q1)} 人`, bt]); }
      else if (k === 'hi') R(b, `${b.toFixed(1)}%`, '', [`千張 ${k1[W - 1] == null ? '—' : k1[W - 1].toFixed(1) + '%'}`, ppl]);
      else if (k === 'k1') { if (k1[W - 1] != null) R(k1[W - 1], `${k1[W - 1].toFixed(1)}%`, '', [bt, ppl]); }
      else R(q, `${numFmt(q)}<small>人</small>`, '', [bt, b1 == null ? '' : `這週 ${b - b1 >= 0 ? '+' : ''}${(b - b1).toFixed(2)}`]);
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.weeks[W - 1], left: `集保 ${mdTxt(d.weeks[W - 1])} 這週`, metric: { up: '一週增加百分點', dn: '一週減少百分點', pplup: '股東人數週增', hi: '大戶持股', k1: '千張大戶持股', ppl: '股東人數' }[k],
      extra: W < 2 && ['up', 'dn', 'pplup'].includes(k) ? '目前只有一週的資料，下週六更新後才能比較。' : '' };
  },
  async val(P) {
    const d = await Mk.load('val'), k = Rank.valk, rows = [];
    for (const [id, v] of Object.entries(d.s)) {
      const p0 = P.day.get(id), [pe, yld, pb] = v;
      if (!p0 || !(p0.money >= 30)) continue;  // 成交值 3,000 萬以下不排（冷門股數字常失真）
      const PE = pe > 0 ? `本益比 ${rkNum(pe)}` : '虧損', PB = `淨值比 ${rkNum(pb)}`, Y = yld > 0 ? `殖利率 ${yld}%` : '沒配息';
      if (k === 'yld') { if (yld > 0 && yld <= 30) rows.push({ id, v: yld, big: `${yld.toFixed(2)}%`, sub: [v[10] ? rkTag('含配股', 'w') : '', PE, v[10] ? '' : PB] }); }  // 超過 30% 多半是減資退還、一次性配發
      else if (k === 'pe') { if (pe > 0) rows.push({ id, v: -pe, big: `${pe}<small>倍</small>`, sub: [Y, PB] }); }
      else if (pb > 0) rows.push({ id, v: -pb, big: `${pb}<small>倍</small>`, sub: [PE, Y] });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.perDate, left: `收盤 ${mdTxt(d.perDate || P.D)}`, metric: { yld: '殖利率', pe: '本益比', pb: '淨值比' }[k] };
  },
  async rev(P) {
    const d = await Mk.load('val'), k = Rank.revk, m0 = d.revYm ? +d.revYm.slice(5) : '', rows = [];
    for (const [id, v] of Object.entries(d.s)) {
      const p0 = P.day.get(id), [, , , rev, mom, yoy, ytd, hi, y3, ym] = v;
      if (!p0 || !(p0.money >= 30) || rev == null || rev < 1) continue;  // 成交值 3,000 萬、月營收 1 億以下不排（基期太小）
      const m = ym ? +String(ym).slice(-2) : m0, amt = `${m === m0 ? '' : m + ' 月 '}${rkNum(rev >= 100 ? Math.round(rev) : rev)} 億`, top = hi >= 24 ? `近 ${Math.floor(hi / 12)} 年新高` : hi >= 12 ? '近 1 年新高' : '';
      if (k === 'ath' || k === 'high12') { if (hi >= (k === 'ath' ? 60 : 12)) rows.push({ id, v: yoy ?? -999, big: rkP(yoy), c: signClass(yoy), sub: [rkTag(top, 'g'), amt] }); continue; }
      const x = { yoy, mom, ytd, y3 }[k];
      if (x != null) rows.push({ id, v: x, big: rkP(x), c: signClass(x), sub: [top ? rkTag(top, 'g') : '', amt, top ? '' : k === 'yoy' ? `月增 ${rkP(mom)}` : `單月年增 ${rkP(yoy)}`] });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, day: d.revYm, left: `${m0} 月營收`, metric: { yoy: '單月年增', y3: '近 3 個月年增', ytd: `${String(d.revYm || '').slice(0, 4) === String(new Date().getFullYear()) ? '今年' : String(d.revYm || '').slice(0, 4) + ' 年'}累計年增`, mom: '比上個月', ath: '單月年增', high12: '單月年增' }[k] };
  },
  async score(P) {
    const d = await Mk.load('scores'), i = Rank.safe ? 1 : 0, N = [[2, '營收創高'], [3, '營收轉強'], [4, '近高點'], [5, '本益比低'], ...(Rank.safe ? [[6, '波動小']] : [])];
    const rows = Object.entries(d.items).filter(([id, a]) => a[i] != null && P.day.has(id)).sort((a, b) => b[1][i] - a[1][i] || b[1][1 - i] - a[1][1 - i])
      .map(([id, a]) => ({ id, act: 'score', big: a[i], c: a[i] >= 70 ? 'gold' : '', sub: N.map(([j, t]) => [a[j], t]).filter(x => x[0] != null).sort((x, y) => y[0] - x[0]).slice(0, 2).map(x => `${x[1]} ${x[0]}`) }));
    return { rows, day: d.asOf.slice(0, 10), left: `評分到 ${mdTxt(P.D)}`, metric: '評分（點它看細項）', extra: `從成交金額前 ${d.popN} 大的普通股裡排名。` };
  },
  async ann(P) {
    const n = await Mk.load('notice'), k = Rank.annk, today = twDateStr(), y0 = +today.slice(0, 4), rows = [];
    if (k === 'exdiv') {
      for (const [date, id, nm, typ, cash, sr, cr, cp] of n.exdiv) {
        if (date < today) continue;
        const p = P.get(id), yld = cash && p && p.close ? cash / p.close * 100 : null;
        rows.push({ id, name: (P.day.get(id) || {}).name || nm, v: date, big: mdTxt(date), sub: [rkTag(`除${typ}`), cash ? `${+Number(cash).toFixed(3)} 元` : '', sr > 0 ? `每千股配 ${numFmt(sr * 1000)} 股` : cr > 0 ? `增資${cp ? `，認購價 ${cp}` : ''}` : cash ? '' : /權/.test(typ) ? '配股或增資' : '金額待公告', yld ? `殖利率 ${yld.toFixed(2)}%` : ''] });
      }
      rows.sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0));
      return { rows, left: `公告到 ${mdTxt(n.updated)}`, metric: k === 'exdiv' ? '除權息日' : '' };
    }
    if (k === 'punish') {
      const full = md => { const [m, d] = md.split('/').map(Number), mo = +today.slice(5, 7); return `${m - mo > 6 ? y0 - 1 : mo - m > 6 ? y0 + 1 : y0}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };  // 只有月日：跨年時補對年份
      for (const [id, x] of Object.entries(n.punish)) {
        const [a, b] = String(x[1]).split('~');
        if (!b || full(b) < today) continue;  // 已經出關
        rows.push({ id, name: x[0], v: full(b), big: mdTxt(full(b)), sub: [rkTag(x[2].replace(/處置|措施/g, '') || '處置', /再|二|三|四|五/.test(x[2]) ? 'w' : ''), full(a) > today ? `${mdTxt(full(a))} 才開始` : `${mdTxt(full(a))} 起`] });
      }
      rows.sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0));
      return { rows, left: `公告到 ${mdTxt(n.updated)}`, metric: '處置到' };
    }
    const WHY = [['漲幅', '漲太多'], ['跌幅', '跌太多'], ['價差', '價格變動太大'], ['成交量', '成交量暴增'], ['週轉', '週轉率過高'], ['沖銷', '當沖過高'], ['溢價', '溢價過高'], ['折價', '折價過高'], ['本益比', '本益比異常'], ['券商', '集中在少數券商']];
    const why = t => { let at = 1e9, w = '交易異常'; for (const [k, s] of WHY) { const i = String(t).indexOf(k); if (i >= 0 && i < at) { at = i; w = s; } } return w; };  // 公告裡最先寫到的那一條
    for (const [id, x] of Object.entries(n.notice)) rows.push({ id, name: x[0], v: x[2] + String(x[1]).padStart(3, '0'), big: mdTxt(x[2]), sub: [x[1] > 1 ? rkTag(`累計 ${x[1]} 次`, x[1] >= 3 ? 'w' : '') : '', why(x[3])] });
    rows.sort((a, b) => (a.v < b.v ? 1 : -1));
    return { rows, left: `公告到 ${mdTxt(n.updated)}`, metric: '公布日' };
  },
  async etf(P) {
    const m = await etfData(), k = Rank.etf, H = /5$/.test(k) ? await Mk.load('etf_hist') : null, rows = [];
    for (const e of m.values()) {
      if (e.price == null || !e.units) continue;
      const size = e.units * (e.nav || e.price), q = P.get(e.id), p = q && !q.old ? q : { close: e.price, pct: null }, S = `規模 ${yi(size)} 億`, nav = e.nav ? `淨值 ${numFmt(e.nav, 2)}` : '';
      if (size < 5e8 && k !== 'size') continue;  // 5 億以下的小 ETF 不排（折溢價常常很誇張、成交量很小）
      const flow = f => { if (f && /^in/.test(k) === f > 0) rows.push({ id: e.id, name: q && q.name || e.name, p, v: Math.abs(f), big: rkYi(f / 1e3), sub: [S, nav] }); };
      if (k === 'prem' || k === 'disc') { if (e.prem != null && (k === 'prem') === e.prem > 0 && e.prem) rows.push({ id: e.id, name: q && q.name || e.name, p, v: Math.abs(e.prem), big: `${Math.abs(e.prem).toFixed(2)}%`, sub: [nav, S] }); }
      else if (k === 'size') rows.push({ id: e.id, name: q && q.name || e.name, p, v: size, big: `${yi(size)} 億`, sub: [nav, e.prem == null ? '' : premTxt(e.prem)] });
      else if (!H) flow(e.dUnits * (e.prevNav || e.nav || e.price));
      else if (H.s[e.id]) { const [u, nv] = H.s[e.id], L = H.days.length; let f = 0; for (let i = Math.max(1, L - 5); i < L; i++) if (u[i] != null && u[i - 1] != null && nv[i] != null) f += (u[i] - u[i - 1]) * nv[i]; flow(f); }
    }
    rows.sort((a, b) => b.v - a.v);
    const a = m.values().next().value || {}, w = a.date ? `${+a.date.slice(4, 6)}/${+a.date.slice(6)}` : '';
    return { rows, left: a.live && P.open ? `即時 ${(a.time || '').slice(0, 5)}` : `收盤 ${w}`, metric: { prem: '溢價', disc: '折價', in: a.live && P.open ? '前一日流入' : '今天流入', out: a.live && P.open ? '前一日流出' : '今天流出', in5: '近 5 日流入', out5: '近 5 日流出', size: '規模' }[k] };
  },
  async sector(P) {
    const con = Rank.secKind === 'con', k = rkSecKey();
    const [I, inst, C] = await Promise.all([Mk.load('ind'), Mk.load('inst').catch(() => null), con ? Mk.load('concept') : null]);
    if (!inst && (k === 'f' || k === 't')) throw new Error('法人資料');
    const names = con ? C.names : I.names, L = inst ? inst.days.length : 0, mem = new Map();
    if (con) for (const [g, ids] of Object.entries(C.mem)) mem.set(g, ids);
    else for (const [id, code] of Object.entries(I.s)) { if (!mem.has(code)) mem.set(code, []); mem.get(code).push(id); }
    const amt = (id, w) => { const a = inst && inst.s[id] && inst.s[id][w]; return a ? a[L - 1] * rkDayC(P, id) : 0; }, yi0 = v => (inst ? rkYi(v) : '—');  // 千元
    const left = k === 'f' || k === 't' ? `法人 ${mdTxt(inst.days[L - 1])} 這天` : k === 'chg5' ? `收盤 ${mdTxt(P.D)}` : P.txt;
    const metric = { chg: '今日漲跌', chg5: '5 日漲跌', money: '成交值', f: '外資買賣超', t: '投信買賣超' }[k];
    if (Rank.secCode) {
      const rows = [];
      for (const id of mem.get(Rank.secCode) || []) {
        const p = P.get(id), d0 = P.day.get(id) || {};
        if (!p || p.pct == null) continue;
        const f = amt(id, 0), t = amt(id, 1), v = { chg: p.old ? -998 : p.pct, chg5: d0.pct5 ?? -999, money: p.old ? 0 : p.money || 0, f, t }[k];
        const big = { chg: p.old ? '—' : pctFmt(p.pct), chg5: d0.pct5 == null ? '—' : pctFmt(d0.pct5), money: rkYi((p.old ? 0 : p.money || 0) * 1e3, false), f: rkYi(f), t: rkYi(t) }[k];
        rows.push({ id, v, big, c: k === 'money' || big === '—' ? '' : signClass(v), low: k === 'chg' && !p.old ? rkChg(p) : null, sub: [k === 'money' ? `5日 ${rkP(d0.pct5)}` : `成交 ${rkYi((p.old ? 0 : p.money || 0) * 1e3, false)}`, k === 'chg' ? `5日 ${rkP(d0.pct5)}` : k === 'f' ? `投信 ${yi0(t)}` : `外資 ${yi0(f)}`] });
      }
      rows.sort((a, b) => b.v - a.v);
      return { rows, left, metric, title: `${names[Rank.secCode] || '成分股'}　${rows.length} 檔` };
    }
    const rows = [];
    for (const [code, ids] of mem) {
      let w = 0, wp = 0, wa = 0, w20 = 0, wp5 = 0, up = 0, dn = 0, n = 0, all = 0, f = 0, t = 0, best = null;
      for (const id of ids) {
        const p = P.get(id), d0 = P.day.get(id);
        if (!p) continue;
        if (d0 && d0.pct5 != null && d0.money20) { w20 += d0.money20; wp5 += d0.pct5 * d0.money20; }
        f += amt(id, 0); t += amt(id, 1); all++;
        if (p.old || p.pct == null) continue;  // 盤中沒有即時報價的（冷門股）不拿昨天的數字混進來
        const m = p.money || 0;
        const a = (d0 && d0.money20) || m; w += m; wa += a; wp += p.pct * a; n++; if (p.pct > 0) up++; else if (p.pct < 0) dn++;
        if (!best || m > best.m) best = { m, name: p.name || (d0 || {}).name };
      }
      if (all < (con ? 2 : 3) || !(w > 0)) continue;
      const pct = wa ? wp / wa : 0, pct5 = w20 ? wp5 / w20 : null, v = { chg: pct, chg5: pct5 ?? -999, money: w, f, t }[k], sh = best.m / w * 100;
      rows.push({ id: code, sector: code, name: names[code], v, big: { chg: pctFmt(pct), chg5: rkP(pct5, 2), money: rkYi(w * 1e3, false), f: rkYi(f), t: rkYi(t) }[k], c: k === 'money' ? '' : signClass(v),
        sub: [sh >= 50 && all > 2 ? rkTag(`${mkEsc(best.name)}占 ${sh.toFixed(0)}%`, 'w') : '', `漲 ${up} 跌 ${dn}${n < all ? `（${n}/${all}）` : ''}`, k === 'money' || (sh >= 50 && all > 2) ? '' : `成交 ${rkYi(w * 1e3, false)}`],
        low: k === 'chg5' ? `今日 <em class="${signClass(pct)}">${pctFmt(pct)}</em>` : k === 'chg' ? `5日 <em class="${signClass(pct5)}">${rkP(pct5, 2)}</em>` : `今日 <em class="${signClass(pct)}">${pctFmt(pct)}</em>` });
    }
    rows.sort((a, b) => b.v - a.v);
    return { rows, left, metric };
  },
};
// 一檔某一方每天的買賣超張數；近期減資／分割過的，之前的張數換算成現在的股數再加總
function rkInstRow(d, id, k) {
  const a = (d.s[id] && d.s[id][k]) || [];
  return Mk.capOf(id) ? a.map((v, i) => v * Mk.capSh(id, d.days[i])) : a;
}

// ---------------------------------------------------------------- ⓘ 說明：這個榜是什麼、怎麼排
const RK_SRC = '資料：證交所、櫃買中心每天公布（法人約 17:30～19:30、融資約 21:40 更新到這裡），盤中股價是鉅亨即時報價。只整理資訊，不是買賣建議。';
const RK_HELP = {
  up: ['漲幅', '今天漲最多的股票。', '收盤後排全部上市櫃股票；盤中只排成交值前 700 檔和你的自選（要即時報價才能排）。盤中的「成交值 ≥1 億」用前 20 日平均判斷，不會因為剛開盤量還小就漏掉。除權息當天是跟「參考價」比，不會把配息當成下跌。'],
  money: ['成交值', '今天最多錢在買賣的股票，代表市場的注意力在哪。', '成交值大不代表漲，漲跌看右下角。'],
  sector: ['族群', '同產業或同概念的股票放在一起看。點一個族群看裡面的股票。', '漲跌＝用近 20 天平均成交值加權，跟盤後報告同一套（熱力圖用市值加權，會不一樣）。橘色「○○占 90%」＝這個族群的成交幾乎都是那一檔，漲跌其實是在說它。概念股是自訂名單，一檔可以在好幾個概念裡。盤中只算有即時報價的，括號裡是「有報價／全部」。'],
  etf: ['ETF', '溢價＝市價比它手上股票的價值（淨值）貴；折價＝比較便宜。流入＝有人拿錢申購，流出＝贖回。', '淨值是投信盤中估算。溢價買進，之後縮回來就是損失。規模 5 億以下不排（規模榜除外）。'],
  exdiv: ['除權息', '接下來要配息或配股的股票，由近到遠。', '要在除息日的前一個交易日收盤前買進才領得到。除息當天股價會先扣掉股利，所以不是白拿。殖利率只算這一次。'],
  punish: ['處置股', '漲跌或週轉太誇張，被交易所放慢交易的股票，由快解除到晚解除。', '處置期間大約 5～20 分鐘才撮合一次，大量買賣要先付錢。橘色＝短期內再次處置，限制更嚴。'],
  notice: ['注意股', '近幾天交易異常、被交易所點名的股票。', '一直被點名就會變成處置股。這只是提醒，不代表一定會跌。'],
  inst: ['法人買賣', '外資、投信、自營商最近買賣最多的股票。', '金額＝張數×那天的收盤價，是概算。「外投」＝外資和投信都買（或都賣）；「三大」＝外資、投信、自營商三方同方向。三大榜的自營商張數沒有寫出來，金額是三方合計。「連買」＝每一天都買（單一法人至少 3 天、一起買至少 2 天），資料最多 40 個交易日。自營商含避險（賣權證要買股票避險），參考價值較低，所以放最後、預設不含 ETF。'],
  margin: ['融資', '散戶借錢買股票的餘額。', '增加＝更多人借錢買，股價跌的時候容易被迫賣出。減少又沒跌，代表籌碼比較穩。餘額 500 張以下不排。有減資、分割的已換算。'],
  dt: ['當沖', '同一天買進又賣出，占成交量多少。', '占比高＝短線的人多、波動大，不代表會漲或跌。只排成交值 1 億以上的股票。'],
  sbl: ['借券', '借股票來賣的部位，多半是法人放空或避險。', '增加＝空方變多；減少＝把股票買回來還（回補）。依金額排序。'],
  big: ['大戶', '集保每週公布一次，每週六更新。大戶＝持有 400 張以上的人，千張＝1,000 張以上。', '大戶增加＝股票往少數人手上集中；股東增加＝往多數人手上分散。單位「百分點」：50% 變 52% 是增加 2 個百分點。只排成交值 5,000 萬以上。'],
  val: ['殖利率・本益比', '跟現在的股價比，配息多不多、賺得多不多、貴不貴。', '殖利率用最近一年的股利；橘色「含配股」＝把股票股利也算進去了，實際領到的現金比較少。本益比低不一定便宜，景氣循環股常常是賺最多的時候最低。成交值 3,000 萬以下不排。'],
  rev: ['營收', '上個月生意好不好。年增＝跟去年同一個月比，月增＝跟上個月比。', '每月 10 日前公布上個月的。基期太低時年增會很誇張，配合「近 3 月」一起看。「近 N 年新高」＝在我們有的 12 年資料裡，最近 N 年最高。月營收 1 億、成交值 3,000 萬以下不排。'],
  score: ['評分', '把營收、本益比、股價位置各排名次，平均起來的分數（0～100）。', '分數高＝這幾項的排名都在前面，不是預測會漲。穩健版多算一項「波動小」。點分數看細項和過去同分數的表現。'],
  heat: ['熱力圖', '一格一檔股票，越大市值越大，紅漲綠跌。', '「全部」＝上市櫃所有普通股。有字的格子點了看個股，沒字的小格和產業名稱點了放大那個產業。'],
  screen: ['選股', '挑幾個條件，列出同時符合的股票。', '在「＋條件」裡選。每個條件後面的數字＝加上去還剩幾檔。中長線那一組做過 9 年回測，其他條件沒有。'],
};
const rkHelpKey = () => (Rank.cat === 'down' ? 'up' : rkIsInst() ? 'inst' : Rank.cat === 'ann' ? Rank.annk : Rank.cat);
function rkInfo() {
  const h = RK_HELP[rkHelpKey()], x = Rank.res || {}, p = [h[1], h[2], x.extra, x.newFrom ? `「新」＝你上次（${mdTxt(x.newFrom)}）看的時候，還不在這個榜上。` : '', /^(up|down|dn)$/.test(Rank.cat) ? '成交值條件在盤中是用近 20 天平均來看，所以榜上可能有今天還沒成交那麼多的。' : '', Rank.cat === 'heat' ? '' : '「自選」按鈕：點一下只看自選，再點一下變成不含自選，再點一下恢復。', RK_SRC].filter(Boolean);
  showModal(`<div class="modal-title">${h[0]}</div>${p.map((t, i) => `<p class="rk-hp${i ? '' : ' a'}">${t}</p>`).join('')}
    <button class="modal-btn sh-no" data-go="help">名詞小辭典</button><button class="modal-btn sh-no" data-go="x">關閉</button>`);
  $('#modal-card').querySelector('[data-go="help"]').onclick = () => { closeModal(); openHelp(); };
  $('#modal-card').querySelector('[data-go="x"]').onclick = closeModal;
}

// ---------------------------------------------------------------- 「新」：跟上次看的那個資料日比，這次多了誰
function rkMarkNew(key, day, ids) {
  let S = {};
  try { S = JSON.parse(localStorage.getItem('rk_seen') || '{}') || {}; } catch (e) {}
  let e = S[key];
  if (!Array.isArray(e) || e.length !== 4) e = [day, ids, null, null];
  else if (e[0] < day) e = [day, ids, e[0], e[1]];
  else if (e[0] === day) e = [day, ids, e[2], e[3]];
  else return null;
  delete S[key]; S[key] = e;
  const ks = Object.keys(S);
  while (ks.length > 30) delete S[ks.shift()];
  rkLs('rk_seen', JSON.stringify(S));
  return e[2] ? { from: e[2], has: new Set(e[3]) } : null;
}
const rkKey = () => [Rank.cat, ...(Rank.cat === 'screen' ? [...Scr.on].sort() : rkIsInst() ? [Rank.dir, Rank.dir.startsWith('streak') ? '' : Rank.n, rkEtfOk('00')] : Rank.cat === 'margin' ? [Rank.dir, Rank.n, Rank.noEtf]
  : [{ dt: Rank.dtk, sbl: Rank.sblk, big: Rank.bigk, val: Rank.valk, rev: Rank.revk, ann: Rank.annk, etf: Rank.etf, score: Rank.safe, sector: [Rank.secKind, Rank.secCode, rkSecKey()], heat: Rank.heatSec, up: [Rank.liq, Rank.noEtf], down: [Rank.liq, Rank.noEtf], money: Rank.noEtf }[Rank.cat]])].join('|');

// ---------------------------------------------------------------- 畫面
function rkRowHtml(r, i, mine) {
  return `<div class="rk-row${r.sector ? ' go' : ''}" role="button" tabindex="0" data-i="${i}"><span class="rk-no">${i + 1}</span>
    <div class="rk-l"><div class="rk-nm"><span>${mkEsc(r.name || r.id)}</span>${r.score != null ? `<i data-score="1" class="${r.score >= 70 ? 'hi' : ''}" aria-label="評分 ${r.score}">${r.score}</i>` : ''}${mine ? RK_STAR : ''}${r.isNew ? '<em>新</em>' : ''}</div>
      <div class="rk-m">${r.sector ? '' : `<span class="id">${r.id}</span>`}${r.sub.filter(Boolean).map(x => (x[0] === '<' ? x : `<span>${x}</span>`)).join('')}</div></div>
    <div class="rk-v"><b class="${r.c || ''}"${r.act ? ' data-score="1"' : ''}>${r.big}</b><div>${r.low != null ? r.low : rkLow(r.p)}</div></div></div>`;
}
const rkSkel = () => `<div class="rk-sk">${'<i></i>'.repeat(8)}</div>`;
function rkBar(o) {
  const h = `<span class="l${o.warn ? ' warn' : ''}">${o.warn ? `<button type="button" data-b="retry">${o.warn}</button>` : `<span>${o.left || ''}</span>`}<button type="button" class="rk-i" data-b="info" aria-label="說明">i</button></span>${o.pills || ''}<span class="r">${o.right || ''}</span>`;
  const el = $('#rk-summary');
  if (el._h !== h) { el._h = h; el.innerHTML = h; }
}
function rkRender() {
  const x = Rank.res, box = $('#rk-list');
  if (!x) return;
  const W = new Set(getWatchlist().map(s => s.stock_id)), sec = x.rows.length && x.rows[0].sector;
  const nMine = sec ? 0 : x.rows.filter(r => W.has(r.id)).length;
  let list = x.rows;
  if (!sec && Rank.mine) list = list.filter(r => W.has(r.id) === (Rank.mine === 'in'));
  const nNew = x.newFrom ? x.rows.filter((r, i) => r.isNew && i < x.cap).length : 0;
  if (Rank.onlyNew && nNew) list = list.filter(r => r.isNew); else Rank.onlyNew = Rank.onlyNew && !!nNew;
  const total = list.length;
  Rank.rows = list = list.slice(0, 100);
  const pill = (b, on, t, off) => `<button type="button" class="rk-pill${on ? ' on' : ''}" data-b="${b}"${off ? ' disabled' : ''}>${t}</button>`;
  const pills = (sec || !W.size ? '' : pill('mine', Rank.mine, Rank.mine === 'in' ? `只看自選 ${nMine}` : Rank.mine === 'out' ? '不含自選' : `自選 ${nMine}`, !Rank.mine && !nMine)) + (nNew ? pill('new', Rank.onlyNew, `新 ${nNew}`) : '');
  rkBar({ left: x.left, warn: x.warn, pills, right: x.right || x.metric });
  let hs = list.map((r, i) => rkRowHtml(r, i, W.has(r.id)));
  if (!list.length) hs = [x.empty && !Rank.mine && !Rank.onlyNew ? x.empty : `<div class="rk-0"><b>${Rank.mine === 'in' ? '你的自選不在這個榜上' : '沒有符合的股票'}</b>${Rank.mine ? '<button type="button" data-b="all">看全部<i>›</i></button>' : ''}</div>`];
  hs.push(`<div class="rk-ft">${total > 100 ? `共 ${numFmt(total)} 檔，列出前 100` : total && !sec ? `共 ${total} 檔` : ''}</div>`);
  // 一列一列比，有變才換：整片重畫會讓正在按的那一列失效
  const same = box.dataset.key === x.key && box._n === hs.length && box.children.length === hs.length;
  if (same) hs.forEach((h, i) => { const e = box.children[i]; if (e._h === h) return; const t = document.createElement('template'); t.innerHTML = h.trim(); const n = t.content.firstElementChild; n._h = h; e.replaceWith(n); });
  else { box.innerHTML = hs.join(''); [...box.children].forEach((e, i) => { e._h = hs[i]; }); }
  box.dataset.key = x.key; box.dataset.cat = Rank.cat; box._n = hs.length;
}
const rkHold = () => Rank.press && Date.now() - Rank.press < 8000 || Date.now() - (Rank.moved || 0) < 1500;

// soft＝背景更新：不換畫面、不動版面，失敗就留著原本的
async function openRank(o = {}) {
  const soft = o && o.soft === true, box = $('#rk-list');
  if (!soft) showScreen('screen-rank');
  rkFix();
  const c = Rank.cat, key = rkKey(), seq = ++Rank.seq;
  if (!soft) rkHead(Rank.cat === 'heat' ? HEAT_NAME[Rank.heatSec] : '');
  $('#screen-rank').dataset.cat = c;
  if (c === 'sector' && !Rank.secCode) rqLoad(); else $('#rk-quad').hidden = true;
  if (c !== 'screen') $('#rk-ml').hidden = true;
  if (c === 'heat') return heatMarket(seq, soft);
  if (!soft && box.dataset.key !== key) {
    if (box.dataset.cat !== c || !box.children.length || !box.querySelector('.rk-row')) { box.innerHTML = rkSkel(); box.dataset.key = ''; rkBar({ left: '&nbsp;' }); }
    else box.classList.add('busy');
  }
  try {
    const P = await rkPrices();
    const x = await (c === 'screen' ? scrRun(P) : RK_RUN[RK_PRICE.includes(c) ? 'price' : rkIsInst() ? 'inst' : c](P));
    if (seq !== Rank.seq) return;
    if (soft && rkHold()) { clearTimeout(Rank.later); Rank.later = setTimeout(() => { if (mkActive('#screen-rank')) openRank({ soft: true }); }, 2500); return; }
    x.key = key; x.cap = c === 'screen' ? 400 : 100;
    for (const r of x.rows) { if (!r.sector) { r.p = r.p || P.get(r.id); r.name = r.name || (r.p && r.p.name) || (P.day.get(r.id) || {}).name; } }
    if (P.open && !/即時/.test(x.left) && c !== 'sector' && !x.warn) x.left += `・價 ${P.live.time.slice(0, 5)}`;
    if (P.warn && !x.warn && !(c === 'sector' && !Rank.secCode && ['f', 't', 'chg5'].includes(Rank.sec))) x.warn = P.warn;
    if (x.day && x.rows.length && !x.rows[0].sector) {
      const m = rkMarkNew(key, x.day, x.rows.slice(0, x.cap).map(r => r.id));
      const fresh = m && x.rows.slice(0, x.cap).filter(r => !m.has.has(r.id));
      if (fresh && fresh.length <= 40) { x.newFrom = m.from; fresh.forEach(r => { r.isNew = true; }); }  // 大半都是新的（例如融資）就不標，標了等於沒標
    }
    Rank.res = x; Rank.at = Date.now();
    if (x.title) rkHead(x.title);
    box.classList.remove('busy');
    rkRender();
    if (c === 'screen') rkHead();
  } catch (e) {
    if (seq !== Rank.seq) return;
    console.warn('排行', c, e);
    box.classList.remove('busy');
    if (soft && box.querySelector('.rk-row')) return;
    Rank.res = null; box.dataset.key = '';
    rkBar({ left: '&nbsp;' });
    failLine(box, `${e && e.what || (c === 'screen' ? '選股資料' : RK_NAME[c] + '資料')}`, () => openRank());
    if (c === 'screen') rkHead();
  }
}

// ---------------------------------------------------------------- 操作
const rkScroll = () => $('#screen-rank .pf-scroll');
const rkLeaveRep = () => { if (typeof Rep !== 'undefined') Rep.fromRank = false; };  // 從盤後報告進來、但自己改看別的 → ‹ 不再跳回報告
function rkGoCat(c) {
  Rank.cat = c; Rank.secCode = Rank.heatSec = Rank.secM = null; Rank.onlyNew = false;
  rkLs('rk_cat', c); rkLeaveRep();
  rkScroll().scrollTop = 0;
  openRank();
}
function rkEnterSec(code) {
  Rank.secScroll = rkScroll().scrollTop; Rank.secM = Rank.sec; Rank.secCode = code;
  $('#rk-list').innerHTML = ''; rkScroll().scrollTop = 0;
  openRank();
}
for (const el of ['#rk-seg', '#rk-cat']) $(el).addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) rkGoCat(b.dataset.cat); });
$('#rk-sub').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || Rank.cat === 'screen') return;
  const { k, v, t } = b.dataset;
  if (b.dataset.hrng) { heatSet('heat_rng', b.dataset.hrng); rkScroll().scrollTop = 0; $('#rk-list').dataset.key = ''; return openRank(); }
  if (b.dataset.hsize) { heatSet('heat_size', b.dataset.hsize); return openRank(); }
  if (t === 'etf5') Rank.etf = /5$/.test(Rank.etf) ? Rank.etf.slice(0, -1) : Rank.etf + '5';
  else if (t) Rank[t] = !Rank[t];
  else if (k === 'sec' && Rank.secCode) Rank.secM = v;
  else if (k) Rank[k] = k === 'n' ? Number(v) : k === 'safe' ? v === 'true' : v;
  rkLs('rk_dir', Rank.dir); rkLs('rk_n', Rank.n); rkLs('rk_noetf', Rank.noEtf ? '1' : '0'); rkLs('rk_liq', Rank.liq ? '1' : '0');
  if (Rank.secKind) rkLs('rk_seckind', Rank.secKind);
  rkSave(); rkScroll().scrollTop = 0;
  openRank();
});
$('#rk-summary').addEventListener('click', e => {
  const b = e.target.closest('[data-b]');
  if (!b) return;
  if (b.dataset.b === 'info') return rkInfo();
  if (b.dataset.b === 'sort') return scrSortSheet();
  if (b.dataset.b === 'retry') { b.textContent = '重新抓取中…'; Mk.liveAt = Rank.liveBad = 0; $('#rk-summary')._h = ''; return openRank(); }
  if (b.dataset.b === 'mine') Rank.mine = { '': 'in', in: 'out', out: '' }[Rank.mine];
  if (b.dataset.b === 'new') Rank.onlyNew = !Rank.onlyNew;
  rkScroll().scrollTop = 0;
  rkRender();
});
$('#rk-list').addEventListener('click', e => {
  if (e.target.closest('[data-b="all"]')) { Rank.mine = ''; return rkRender(); }
  const el = e.target.closest('.rk-row'), r = el && Rank.rows[Number(el.dataset.i)];
  if (!r) return;
  if (e.target.closest('[data-score]')) return mkOpenScore(r.id, r.name);
  if (r.sector) return rkEnterSec(r.sector);
  // 用週K／月K MACD 條件選出來的 → 直接開那個週期＋MACD＋還原權息（只限這次，不改使用者存的設定）
  const iv = Rank.cat === 'screen' && (scrWkKey() ? '1w' : scrMmKey() ? '1M' : null);
  rkOpen(r.id, Rank.rows, iv ? { keepTab: 'kline', klTmp: iv } : {});
});
function rkOpen(id, rows, opt = {}) {
  Rank.scroll = rkScroll().scrollTop;
  Rank.fromRank = true;
  navStocks = rows.map(x => ({ stock_id: x.id || x.stock_id, stock_name: x.name || x.stock_name || x.id }));  // 上一檔／下一檔跟著排行順序
  openStock(navStocks.find(x => x.stock_id === id), opt);
}
['pointerdown', 'pointerup', 'pointercancel'].forEach(t => $('#rk-list').addEventListener(t, () => { Rank.press = t === 'pointerdown' ? Date.now() : 0; }, { passive: true }));
rkScroll().addEventListener('scroll', () => { Rank.moved = Date.now(); if (Rank.press) Rank.press = 0; }, { passive: true });

$('#btn-rank').addEventListener('click', () => { Rank.scroll = 0; Rank.secCode = Rank.heatSec = Rank.secM = null; openRank(); });
$('#btn-rk-back').addEventListener('click', () => {
  if (Date.now() - (Rank.backAt || 0) < 500) return;  // 從個股按 ‹ 回來時連點兩下，不要一路退回首頁
  Rank.fromRank = false;
  if (Rank.cat === 'sector' && Rank.secCode) {
    Rank.secCode = Rank.secM = null; $('#rk-list').innerHTML = '';
    openRank().then(() => { rkScroll().scrollTop = Rank.secScroll || 0; });
    return;
  }
  if (Rank.cat === 'heat' && Rank.heatSec) { Rank.heatSec = null; $('#rk-list').innerHTML = ''; openRank().then(() => { rkScroll().scrollTop = Rank.heatScroll || 0; }); return; }
  goHome();
});
// 從排行進個股 → 返回鍵回到排行原本的位置（capture 階段先攔）。畫面還在，先回到原位、再在背景更新，不會捲到一半被拉走
$('#btn-back').addEventListener('click', e => {
  if (!Rank.fromRank) return;
  e.stopImmediatePropagation();
  Rank.fromRank = false; Rank.backAt = Date.now();
  stopRtTimer();
  showScreen('screen-rank');
  rkScroll().scrollTop = Rank.scroll || 0;
  if (!$('#rk-list').querySelector('.rk-row, .hm-map')) openRank().then(() => { rkScroll().scrollTop = Rank.scroll || 0; });
  else { rkRender0(); if (Date.now() - (Rank.at || 0) > 2e4) openRank({ soft: true }); }
}, true);
function rkRender0() { if (Rank.cat !== 'heat' && Rank.res) rkRender(); }  // 個股頁加了／拿掉自選 → 星星跟著變
// 每 20 秒（market.js mkAutoRefresh）：盤中更新數字；收盤後 5 分鐘看一次有沒有新資料。ETF 走後端，1 分鐘一次
function rkTick(resume) {
  if (mkActive('#modal') && !$('#modal-card .ss')) return;
  const age = Date.now() - (Rank.at || 0);
  if (resume || age > (twMarketOpen() ? (Rank.cat === 'etf' ? 55e3 : 15e3) : 3e5)) openRank({ soft: true });
}