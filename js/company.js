// 公司介紹（2026-12-26 重寫，v151）。個股「即時」頁最上面一行 #co-entry，點開底部面板 .cx：
//   一句話做什麼 → 賺不賺錢（4 格數字）→ 該盯什麼 → 這一行怎麼運作（收合）→ 同類的股票 → 產業鏈與題材（收合、點開才抓）→ 連結。
// 資料：
//   mk/company.json＝AI 整理的一般性介紹（{date, t:{產業:[名稱,怎麼賺錢,[供應鏈],看,小心]}, s:{代號:[名稱,短句,長句,產業,第幾段] 或 '產業'}, x:{代號:[併購起月,迄月]}}），
//     由 台股AI盯盤Agent/company_intro/build.py 產生。**不寫個別公司的數字、排名、預測；不抓財報狗內容。**
//   數字＝mk/f（財報、營收，o＝今年累計的營業利益／業外）、val（交易所本益比、殖利率、淨值比）、shares（市值）；同類中間值用同一個「產業」自己算；
//   沒有介紹的公司補「公司登記的業務」（鉅亨公司資料，非公開 API，常很簡略 → coReg 整理）；
//   產業鏈、題材＝資金流向雷達的 data-sub.js（櫃買產業價值鏈＋自訂族群）。
// 規矩：每個來源各自到、各自畫，慢的不擋快的；抓不到就寫抓不到、給重試，不可以寫成「沒有」。
const CO_SUB_URL = 'https://meimeidorun-ops.github.io/zijin-radar/data-sub.js';
const CoCache = { info: {}, sub: null };

// 檔案格式不對（少了該有的欄位）當成沒抓到，不要讓整張面板卡住
const coOk = (d, ...ks) => !!d && ks.every(k => d[k] && typeof d[k] === 'object');
const coMk = (n, ...ks) => { const c = Mk.cache[n]; return c && coOk(c.data, ...ks) ? c.data : undefined; };
const coNeed = (n, ...ks) => Mk.load(n).then(d => { if (!coOk(d, ...ks)) { delete Mk.cache[n]; throw new Error('格式不對'); } return d; });
const coData = () => { const d = coMk('company', 's', 't'); return d ? Promise.resolve(d) : coNeed('company', 's', 't'); };
function coSub() {
  if (!CoCache.sub) {
    CoCache.sub = fetchT(`${CO_SUB_URL}?t=${Math.floor(Date.now() / 864e5)}`)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(t => JSON.parse(t.slice(t.indexOf('=') + 1).trim().replace(/;$/, '')).cats)
      .catch(e => { CoCache.sub = null; throw e; });
  }
  return CoCache.sub;
}
// 鉅亨的代號：上市櫃 TWS、興櫃 TWG（股票清單還沒載入時分不出來，所以兩個都試）
function coInfo(id) {
  if (!CoCache.info[id]) {
    const get = p => fetchT(`https://marketinfo.api.cnyes.com/mi/api/v1/${p}:${encodeURIComponent(id)}:STOCK/info`, {}, 10000)
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(j => { if (!j || !j.data) throw new Error('沒有資料'); return j.data; });
    const [a, b] = isEmergingStock(id) ? ['TWG', 'TWS'] : ['TWS', 'TWG'];
    CoCache.info[id] = get(a).catch(() => get(b)).catch(e => { delete CoCache.info[id]; throw e; });
  }
  return CoCache.info[id];
}
// mkShard 抓失敗也回 null，這裡分清楚「這檔沒有」和「沒抓到」
async function coShard(id) {
  const f = await mkShard(id), e = MkF[String(id).slice(0, 2)];
  if (!f && e && e.at === 0) throw new Error('network');
  return f;
}

// 這檔的介紹：{ short, long, tk 產業代號, seg 第幾段 }。改名、借殼的（名字跟行情檔對不上）不用舊介紹
function coOf(D, id) {
  const a = D && D.s[id];
  if (!a) return {};
  if (typeof a === 'string') return { tk: a };
  const day = Mk.cache.day && Mk.cache.day.data, row = day && (day._map ? day._map.get(id) : null);
  const z = x => String(x || '').replace(/[*＊\s]/g, '').replace(/-?(KY|DR|創)$/i, '');
  if (row && z(row.name) !== z(a[0])) return {};
  return { short: a[1], long: a[2], tk: a[3], seg: a[4] };
}
// 產業別：官方分類（行情檔），興櫃用鉅亨公司資料的
function coInd(id, info) {
  const I = coMk('ind', 's', 'names');
  return (I && I.s[id] && I.names[I.s[id]]) || (info && info.industryType) || '';
}

// ── 入口那一行 ──
async function coEntry(stock) {
  const box = $('#co-entry'), sid = stock.stock_id;
  if (!box) return;
  if (/^00/.test(sid) || !/^\d{4}[A-Z]?$/.test(sid)) { box.innerHTML = ''; return; }  // ETF、權證沒有
  // 高度固定，字晚到只換字，下面的走勢圖不會跳
  box.innerHTML = '<button type="button" class="co-entry"><b>公司介紹</b><span></span><i></i></button>';
  box.firstChild.addEventListener('click', () => openCompany(stock));
  const paint = () => {
    const D = coMk('company', 's', 't'), c = coOf(D, sid), sp = $('#co-entry span');
    if (currentStock === stock && sp) sp.textContent = c.short || (c.tk && D.t[c.tk] ? D.t[c.tk][0] : '') || (coInd(sid) === '其他' ? '' : coInd(sid)) || '這家公司在做什麼';
  };
  if (coMk('company', 's', 't')) paint();
  try { await Promise.all([coData(), Mk.load('ind').catch(() => null), Mk.dayMap().catch(() => null)]); } catch (e) { console.warn('company entry failed', e); }
  paint();
}

// ── 公司登記的業務：拿掉代碼、套話、只有「○○製造業」的項目；整理完沒東西就不顯示 ──
const CO_BAD = /許可業務|法令|限制|貿易|進出口|轉投資|投標|報價|工廠|核准|^前|^其[他它]|^(上述|本公司|一般|有關)|相關(業務|產品|服務)?$|設備設施管理|專案承包|軟體服務$|供應服務$|^(電子|機械|化學)[業品]$|^(投資|管理|買賣|製造|產製|生產|產銷|銷售|行銷|加工|零售|批發|代理|經銷|維修|安裝|按裝|研發|研究|開發|設計|測試|服務|租賃|業務|產品|以上|工程|組裝|裝配|特殊|零件|鑄造|鍛造|擠型|無)$|(製造|批發|零售|服務|設計|處理|安裝|租賃|供應|顧問|管理|工程|經紀|投資|開發|營運|倉儲|承攬|輸入|設備)業$/;
// 鉅亨這份資料是把原本一行 30 個字的文字用句號接起來 → 剛好 30 個字寬的地方是斷行不是句點，要接回去（「設備零。組件」）
function coUnwrap(t) {
  let out = '', at = [0], w = 0;
  for (const ch of t) {
    if (ch === '。' && at.some(s => Math.abs(w - s - 30) <= 0.5)) { at = [w]; continue; }
    out += ch;
    w += ch.charCodeAt(0) < 256 ? 0.5 : 1;
    if (ch === '。') at.push(w);
  }
  return out;
}
function coReg(t) {
  const out = [];
  t = coUnwrap(String(t || '').trim()).replace(/[(（][^()（）]*[)）]/g, '').replace(/[A-Z]{1,3}\d{5,7}[A-Z0-9]?/g, '、');
  for (let s of t.split(/[。．；;、,，:：\n\r]+|\.(?!\d)|\d+[.)）]\s*/)) {
    s = s.replace(/^[\s\-–•◎●★()（）]+|[\s()（）]+$/g, '').replace(/^(及其|以及|及|與|暨|和|或)/, '').replace(/^(產品為|有關|關於|從事|經營|各種|各類|各式|主要)+/, '').replace(/及其[他它].{0,2}$/, '')
      .replace(/^((研究|研發|開發|設計|製造|生產|加工|銷售|買賣)(及|與|和|暨|、))+(研究|研發|開發|設計|製造|生產|加工|銷售|買賣)(?=.{2})/, '');
    s = (s0 => /委託$/.test(s0) ? s : s0)(s.replace(/(等)?(之|的)?(研究|研發|開發|設計|製造|生產|加工|產銷|製銷|銷售|買賣|行銷|經營|及|與|和|暨|、)+(等)?(業務|服務)?$/, '')).replace(/(之)?業務$/, '').trim();
    if (s.length < 2 || s.length > 18 || CO_BAD.test(s) || !/[\u4e00-\u9fff]/.test(s) || out.some(x => x.includes(s))) continue;
    out.push(s);
    if (out.length === 4) break;
  }
  return out.join('、');
}

// ── 數字：只講算得出來的事實 ──
const coF1 = (v, d = 1) => { const x = +v.toFixed(d) || 0; return x.toFixed(d); };  // 不出現 -0.0
const coYm = d => `${d.slice(0, 4)} 第 ${Math.ceil(Number(d.slice(5, 7)) / 3)} 季`;
function coRev(f, mg) {
  const r = (f && f.r) || [];
  if (!r.length) return null;
  const map = new Map(r.map(([y, m, v]) => [y * 12 + m, v])), [y, m, v] = r[r.length - 1], k = y * 12 + m;
  const at = i => map.get(i) > 0 && map.get(i - 12) > 0 ? (map.get(i) / map.get(i - 12) - 1) * 100 : null;  // 任一邊 ≤0 就不能算年增
  const yoy = at(k), c = { k: `${m} 月營收`, tab: 'revenue' }, last = map.get(k - 12);
  if (v < 0) return { ...c, v: fmtMoney(v), s: '投資賠錢，營收是負的' };
  if (v === 0) return { ...c, v: '0', s: '這個月沒有營收' };
  if (yoy == null) return { ...c, v: fmtMoney(v), s: last == null ? '沒有去年同月的數字' : last < 0 ? '去年同月是負的' : '去年同月沒有營收' };
  let n = 1;
  while (at(k - n) != null && (at(k - n) > 0) === (yoy > 0)) n++;
  const more = !map.has(k - n - 12), w = yoy > 0 ? '多' : '少', r1 = +yoy.toFixed(1), ym = y * 100 + m;
  c.v = yoy >= 1000 ? '10 倍以上' : `${r1 > 0 ? '+' : ''}${coF1(yoy, Math.abs(yoy) >= 100 ? 0 : 1)}%`;
  c.cls = signClass(r1);
  c.s = mg && ym >= mg[0] && ym <= mg[1] ? '有併購，不能直接比' : yoy > 300 && n < 6 ? '去年基數小，參考就好'
    : r1 === 0 ? '跟去年同月差不多' : n > 1 ? `連 ${n}${more ? '+' : ''} 個月比去年${w}` : `比去年同月${w}`;
  return c;
}
// 近四季、前四季 EPS（中間缺一季就不加，免得跨到別的期間）
function coEps(q) {
  const gap = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  const sum = a => a.length === 4 && a.every(x => x[4] != null) && gap(a[0][0], a[3][0]) < 300 ? a.reduce((s, x) => s + x[4], 0) : null;
  const n = q.length, last = n ? q[n - 1] : null;
  // 淨利和 EPS 正負相反＝那一季股數大變動，EPS 不能用；賺不賺看淨利
  const odd = !!last && last[3] && last[4] && last[3] * last[4] < 0 && Math.abs(last[4]) >= 0.05;
  const ni = a => a.length === 4 && a.every(x => x[3] != null) ? a.reduce((s, x) => s + x[3], 0) : null, y = last ? q.filter(x => x[0].slice(0, 4) === last[0].slice(0, 4)) : [];
  return { n4: ni(q.slice(-4)), pn4: n >= 8 ? ni(q.slice(-8, -4)) : null, ytd: y.length > 1 && y.every(x => x[3] != null) ? y.reduce((s, x) => s + x[3], 0) : null, e4: sum(q.slice(-4)), p4: n >= 8 ? sum(q.slice(-8, -4)) : null, last, odd, lq: last ? (last[3] != null ? last[3] : last[4]) : null };
}
// 賺的錢是不是靠本業（o＝今年累計 [年, 季, 營業利益, 業外收支]）。期貨、證券的利息收入本來就列在業外，不套這條
function coCore(q, o, tk) {
  if (!o || tk === 'broker') return '';
  const y = q.filter(x => x[0].slice(0, 4) === String(o[0])), rev = y.reduce((s, x) => s + (x[1] || 0), 0), gp = y.reduce((s, x) => s + (x[2] || 0), 0), op = o[2], out = o[3];
  if (op > 0 && gp > 0 && op > gp) return 'once';                          // 營業利益比毛利還多＝賣廠等一次性收入記在裡面
  if (rev > 0 && Math.abs(op) < rev * 0.01) return out > 0 ? 'flat' : '';
  if (op <= 0) return 'loss';
  const w = out / (op + out);
  return out <= 0 ? '' : w > 0.6 ? 'other' : w >= 0.4 ? 'half' : '';
}
const CO_CORE = { once: '，但有一次性收入', flat: '，本業大約打平', loss: '，但本業虧錢', other: '，但多半不是靠本業', half: '，業外也占不少' };
// 標題＝答案。賺錢但不是靠本業的，一定要在標題講清楚
function coVerdict({ e4, p4, last, lq, n4, pn4, ytd }, o, kind, tk) {
  const mix = n4 != null && pn4 != null && p4 && (e4 > p4) !== (n4 > pn4);  // 每股和總額方向相反（股數變了）→ 不說比前一年多或少
  if (!last || last[4] == null) return '';
  const yr = last[0].slice(0, 4) === String(new Date().getFullYear()) ? '今年' : `${last[0].slice(0, 4)} 年`;   // 跨年後最新一季還是去年的
  const core = kind && e4 > 0 && lq > 0 ? (tk === 'invest' && (kind === 'other' || kind === 'loss' || kind === 'flat') ? '，主要來自轉投資' : CO_CORE[kind]) : '';
  if (e4 == null) return lq > 0 ? '最近一季有賺錢' : lq < 0 ? '最近一季虧錢' : '最近一季打平';
  const a = +e4.toFixed(2), b = p4 == null ? null : +p4.toFixed(2);
  if (a === 0) return '近四季大約打平';
  if (a > 0) {
    if (ytd < 0) return `近四季有賺，但${yr}虧錢`;
    if (lq < 0) return kind === 'loss' ? '有賺，但本業和最近一季都虧' : '近四季有賺，但最近一季虧錢';
    if (core) return (b < 0 ? '轉虧為盈' : '有賺錢') + core;
    if (b == null) return '近四季有賺錢';
    if (b < 0) return '轉虧為盈';
    if (b === 0) return '有賺錢，比前一年多';
    const g = a / b - 1;
    return mix && Math.abs(g) > 0.1 ? '近四季有賺錢' : `有賺錢，${Math.abs(g) <= 0.1 ? '跟前一年差不多' : g > 0 ? '比前一年多' : '比前一年少'}`;
  }
  if (lq > 0) return '近四季虧錢，最近一季有賺';
  if (o && o[2] > 0 && kind !== 'flat' && tk !== 'broker') return b == null || b < 0 ? '還在虧錢，但本業有賺' : '由盈轉虧，但本業有賺';
  if (b == null) return '近四季虧錢';
  if (b >= 0) return '由盈轉虧';
  const g = a / b - 1;
  return mix && Math.abs(g) > 0.1 ? '還在虧錢' : `還在虧錢，${Math.abs(g) <= 0.1 ? '跟前一年差不多' : g > 0 ? '虧得比前一年多' : '虧得比前一年少'}`;
}
const CO_CYC = new Set(['memory', 'container', 'bulk', 'panel', 'petro', 'steel', 'broker']);  // 景氣循環股：賺最多的時候本益比最低
const CO_INS = new Set(['2881', '2882', '2883', '2884', '2885', '2887', '2891', '2892', '5880']);  // 有壽險子公司的金控
// S：f 財報分檔、V 估值、I 產業別、D 介紹（拿來分同類）、day 行情。回傳 {t 標題, d 財報季, cells, note}
function coNums(id, { f, V, I, D, day }) {
  const q = (f && f.q) || [], E = coEps(q), L = E.last, val = V && V.s ? V.s[id] : null, ind = I && I.s && I.s[id];
  const cells = [], notes = [], bank = ind === '17' && !(L && L[2] != null), tk = coOf(D, id).tk, asset = bank || tk === 'lease';
  // 同類（同一個「產業」）的中間值，不含自己；不到 5 檔就不比
  const mid = i => {
    const a = D && tk && V && V.s ? Object.keys(D.s).filter(x => x !== id && (typeof D.s[x] === 'string' ? D.s[x] : D.s[x][3]) === tk && V.s[x] && V.s[x][i] > 0).map(x => V.s[x][i]).sort((x, y) => x - y) : [];
    return a.length >= 5 ? `同類中間 ${+((a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2).toFixed(2)} 倍` : '';
  };
  const o = f && f.o, kind = coCore(q, o, tk);
  if (L && L[4] != null) {
    const ytd = L[5] != null && L[0].slice(5) !== '03-31' ? `${L[0].slice(0, 4) === String(new Date().getFullYear()) ? '今年' : L[0].slice(0, 4) + ' 年'}前 ${Math.ceil(Number(L[0].slice(5, 7)) / 3)} 季 ${coF1(L[5], 2)} 元` : '還湊不滿四季';
    cells.push(E.odd ? { k: '近四季 EPS', v: '—', s: '股數大變動，看獲利頁', tab: 'profit' }
      : E.e4 != null ? { k: '近四季 EPS', v: coF1(E.e4, 2), u: '元', s: E.p4 != null ? `前四季 ${coF1(E.p4, 2)} 元` : '前四季沒有資料', tab: 'profit' }
      : { k: `${coYm(L[0])} EPS`, v: coF1(L[4], 2), u: '元', s: ytd, tab: 'profit' });
  }
  const rv = bank ? null : coRev(f, D && D.x && D.x[id]);  // 金融業月營收含投資賺賠，2026 年保險又換會計制度，年增率會誤導
  if (rv) cells.push(rv);
  if (!asset && L && L[1] > 0 && L[2] != null) {
    const gm = q.filter(x => x[1] > 0 && x[2] != null).map(x => x[2] / x[1] * 100), g = gm[gm.length - 1], P = q.find(x => x[0] === `${Number(L[0].slice(0, 4)) - 1}${L[0].slice(4)}`), g0 = P && P[1] > 0 && P[2] != null ? P[2] / P[1] * 100 : null;
    cells.push(Math.abs(g) > 100 ? { k: '毛利率', v: '—', s: '營收太少，看不出意義', tab: 'profit' }
      : { k: '毛利率', v: coF1(g), u: '%', s: g < 0 ? '賣得比成本還低' : gm.length >= 12 && g >= Math.max(...gm) ? '近三年最高' : gm.length >= 12 && g <= Math.min(...gm) ? '近三年最低' : g0 != null && Math.abs(g0) <= 100 ? `去年同季 ${coF1(g0)}%` : '扣掉成本後剩的', tab: 'profit' });
  }
  if (val) {
    if (!asset || bank) {
      const pe = val[0], d = day && day.get(id), im = pe > 0 && d && d.close ? d.close / pe : null, c = { k: '本益比', tab: 'profit' };
      if (E.e4 != null ? E.e4 < 0 : pe == null && (E.lq < 0 || E.n4 < 0)) Object.assign(c, { v: '—', s: '虧錢，沒有本益比' });
      else if (pe == null) Object.assign(c, { v: '—', s: '獲利太少，算不出來' });
      else if (pe > 300) Object.assign(c, { v: '300+', u: '倍', s: '獲利太少，沒有參考性' });
      else Object.assign(c, { v: pe, u: '倍', s: kind === 'once' ? '有一次性收入，僅參考' : kind && kind !== 'half' ? '含業外，參考就好' : CO_CYC.has(tk) && pe < 15 ? '循環股，低不代表便宜' : im && E.e4 > 0 && !E.odd && Math.abs(E.e4 / im - 1) > 0.1 ? '交易所用最新股數算' : mid(0) || '股價÷近四季 EPS' });
      cells.push(c);
    }
    if (asset) {
      cells.push({ k: '股價淨值比', v: val[2] != null ? val[2] : '—', u: val[2] != null ? '倍' : '', s: mid(2) || '股價÷每股淨值', tab: 'profit' });
      cells.push(!(val[1] > 0) ? { k: '現金殖利率', v: '—', s: '近一年度沒有配現金', tab: 'div' } : val[10] ? { k: '殖利率', v: val[1], u: '%', s: '含配股（照面額算）', tab: 'div' } : { k: '現金殖利率', v: val[1], u: '%', s: '交易所算的，最近年度', tab: 'div' });
    }
  }
  const t = coVerdict(E, o, kind, tk);
  if (o && /本業|業外|一次性|轉投資/.test(t)) {
    const say = v => `${v < 0 ? '虧' : '賺'} ${fmtMoney(Math.abs(v))}`, when = `${o[0]} 年${o[1] < 4 ? `前 ${o[1]} 季` : '全年'}`;
    notes.push(kind === 'once' ? `${when}營業利益 ${fmtMoney(o[2])}，比毛利還多，通常是賣廠房設備等一次性收入算在裡面。`
      : `${when}本業${say(o[2])}；業外（投資、匯率、賣資產等）${say(o[3])}，都是稅前。${E.e4 < 0 && o[2] + o[3] > 0 ? '扣掉稅和其他股東的份，才變成虧。' : ''}`);
  }
  if ((tk === 'ins' || CO_INS.has(id)) && L && /^2026/.test(L[0])) notes.push(`${tk === 'ins' ? '' : '旗下有保險公司。'}保險業 2026 年起換會計制度，獲利跟前一年比只能參考。`);
  return { t: t || (f && !(L && L[4] != null) ? '財報還沒接上（新上市或剛換代號）' : ''), d: L && L[4] != null ? coYm(L[0]) : '', cells, note: notes.join('') };
}
// 公司多大：市值（集保股數 × 收盤價）、近 12 個月營收（金融業不列）
function coSize(id, { f, sh, day, I }) {
  const n = sh && sh.s && sh.s[id], d = day && day.get(id), r = ((f && f.r) || []).slice(-12), out = [], big = v => v >= 1e12 ? `${numFmt(v / 1e12, 1)} 兆` : fmtMoney(v);
  if (n && d && d.close && !/^91/.test(id)) out.push(`市值約 ${big(n * 1000 * d.close)}`);
  if (r.length === 12 && r[11][0] * 12 + r[11][1] - r[0][0] * 12 - r[0][1] === 11 && !(I && I.s && I.s[id] === '17')) out.push(`近 12 個月營收 ${big(r.reduce((s, x) => s + x[2], 0))}`);
  return out.join('・');
}

// ── 面板 ──
async function openCompany(stock, back) {
  const sid = stock.stock_id, S = {}, day0 = Mk.cache.day && Mk.cache.day.data;
  // 記憶體裡有的先用（5 分鐘後 Mk.load 會重問伺服器，沒訊號時要等很久）
  for (const [k, ...a] of [['D', 'company', 's', 't'], ['V', 'val', 's'], ['sh', 'shares', 's'], ['I', 'ind', 's', 'names']]) { const d = coMk(...a); if (d) S[k] = d; }
  if (day0 && day0._map) S.day = day0._map;
  const sk = '<span class="cx-sk"></span>', ph = t => `<div class="cx-t">${t}</div><div class="cx-c0">${sk}${sk}</div>`;
  showModal(`<div class="cx" role="dialog" aria-label="公司介紹">
    <div class="cx-h"><b>${mkEsc(stock.stock_name)}</b><i>${mkEsc(sid)}</i><small></small><button type="button" data-x aria-label="關閉"></button></div>
    <div class="cx-b">
      <div id="cx-one"><p class="cx-1">${sk}</p></div><p class="cx-n" id="cx-size"></p>
      <div id="cx-num"><div class="cx-t">賺不賺錢</div><div class="cx-g">${`<div class="cx-c0">${sk}</div>`.repeat(4)}</div></div>
      <div id="cx-watch">${/^91/.test(sid) || isEmergingStock(sid) ? '' : ph('該盯什麼')}</div>
      <div id="cx-peer">${/^91/.test(sid) || isEmergingStock(sid) ? '' : ph('同類的股票')}</div>
      <details class="cx-d" id="cx-chain"><summary>產業鏈與題材分類</summary><div></div></details>
      <div id="cx-conf"></div>
      <div class="cx-k"><a target="_blank" rel="noopener" href="${mkEsc((sdogLink(stock).match(/href="([^"]+)"/) || [])[1] || '')}">財報狗 ↗</a></div>
      <p class="cx-n">公司和產業說明由 AI 整理<span id="cx-ai"></span>，是一般性介紹，可能過時；數字來自公開財報與交易所。不是買賣建議。</p>
    </div></div>`);
  const seq = modalSeq, root = $('#modal-card .cx'), body = root.querySelector('.cx-b');
  const alive = () => seq === modalSeq && root.isConnected && $('#modal').classList.contains('active');
  const el = id => root.querySelector(id);
  const fail = (box, what, key) => failLine(box, what, () => { delete S[key]; get(key); });

  // 各段各自畫；S[k]：undefined＝還沒到、null＝沒抓到
  const paint = {
    head() {
      const d = S.day && S.day.get(sid), ind = coInd(sid, S.info), mk = isEmergingStock(sid) ? '興櫃' : d ? (d.mkt === 'TWO' ? '上櫃' : '上市') : '';
      el('.cx-h small').textContent = [ind === '其他' ? '' : ind, mk].filter(Boolean).join('・');
    },
    one() {
      const box = el('#cx-one');
      if (S.D === undefined) return;
      if (S.D === null) { fail(box, '公司介紹', 'D'); el('#cx-watch').innerHTML = ''; return; }
      const c = coOf(S.D, sid), T = c.tk && S.D.t[c.tk];
      el('#cx-ai').textContent = `（${S.D.date}）`;
      if (c.long) { box.innerHTML = `<p class="cx-1">${mkEsc(c.long)}</p>`; return; }
      // 沒寫介紹的：先說屬於哪一行，再補公司自己登記的業務
      const ind = coInd(sid, S.info), reg = S.info ? coReg(S.info.description) : '';
const belong = T ? `屬於「${mkEsc(T[0])}」這一行` : ind && ind !== '其他' ? `屬於「${mkEsc(ind)}」產業` : '';
      box.innerHTML = !T && reg ? `<p class="cx-1 s">${mkEsc(reg)}</p><p class="cx-w">這是公司自己登記的業務${belong ? `，${belong}` : ''}。</p>`
        : `<p class="cx-1 s">${belong || '這家公司還沒有整理介紹'}</p><p class="cx-w">${reg ? `公司登記的業務：${mkEsc(reg)}` : S.info === undefined ? '公司登記的業務載入中…' : S.info === null ? '' : '公司登記的業務寫得很籠統，看不出細節。'}</p>`;
      if (S.info === null) { const b = document.createElement('div'); box.appendChild(b); fail(b, '公司登記的業務', 'info'); }
    },
    size() { el('#cx-size').textContent = coSize(sid, S); el('#cx-size').hidden = /^91/.test(sid) || isEmergingStock(sid); },
    num() {
      const box = el('#cx-num'), wait = ['f', 'V', 'I', 'D', 'day'].some(k => S[k] === undefined);
      if (/^91/.test(sid)) { box.innerHTML = '<div class="cx-t">賺不賺錢</div><p class="cx-w">存託憑證：公司在國外上市，這裡沒有它的財報。</p>'; return; }
      if (S.f === undefined || (wait && !paint.late)) return;
      if (S.f === null && MkF[sid.slice(0, 2)] && MkF[sid.slice(0, 2)].at === 0) { box.innerHTML = '<div class="cx-t">賺不賺錢</div><div></div>'; fail(box.lastChild, '財報和營收', 'f'); return; }
      const N = coNums(sid, S);
      if (!N.cells.length || (!S.f && !N.t)) {
        box.innerHTML = `<div class="cx-t">賺不賺錢</div><button type="button" class="cx-go" data-tab="profit">${isEmergingStock(sid) ? '興櫃公司半年公布一次財報，' : ''}看「獲利」頁<i></i></button><button type="button" class="cx-go" data-tab="revenue">每月營收，看「營收」頁<i></i></button>`;
        return;
      }
      box.innerHTML = `<div class="cx-t">${N.t || '賺不賺錢'}${N.d ? `<small>${N.d}財報</small>` : ''}</div>
        <div class="cx-g">${N.cells.map(c => `<button type="button" data-tab="${c.tab}"><span>${c.k}</span><b${c.cls ? ` class="${c.cls}"` : ''}>${c.v}${c.u ? `<small>${c.u}</small>` : ''}</b><em>${c.s}</em></button>`).join('')}${S.V === undefined ? `<div class="cx-c0">${sk}</div>`.repeat(Math.max(0, 4 - N.cells.length)) : ''}</div>${N.note ? `<p class="cx-n">${N.note}</p>` : ''}`;
      if (S.V === null) { const b = document.createElement('div'); box.appendChild(b); fail(b, '本益比', 'V'); }
    },
    watch() {
      if (!S.D) return;
      const c = coOf(S.D, sid), T = c.tk && S.D.t[c.tk];
      el('#cx-watch').innerHTML = T ? `<div class="cx-t">該盯什麼<small>${mkEsc(T[0])}</small></div>
        <dl class="cx-l"><dt>看</dt><dd>${mkEsc(T[3])}</dd><dt>小心</dt><dd>${mkEsc(T[4])}</dd></dl>
        <details class="cx-d" id="cx-how"><summary>這一行怎麼賺錢</summary><div><p class="cx-w">${mkEsc(T[1])}</p>
        <div class="cx-f">${T[2].map((x, i) => `<span${i === c.seg ? ' class="on"' : ''}>${mkEsc(x)}</span>`).join('<i>›</i>')}</div>${c.seg != null ? '<p class="cx-n">金色＝這家公司主要在的位置</p>' : ''}</div></details>` : '';
      if (T && back && back.how) el('#cx-how').open = true;
    },
    peer() {
      const box = el('#cx-peer');
      if (S.day === undefined || S.D === undefined || S.I === undefined) return;
      if (S.day === null) { box.innerHTML = '<div class="cx-t">同類的股票</div><div></div>'; fail(box.lastChild, '股價', 'day'); return; }
      const c = coOf(S.D, sid), T = c.tk && S.D.t[c.tk], tk = x => typeof x === 'string' ? x : x[3], I = S.I, ind = I && I.s[sid];
      let ids = T ? Object.keys(S.D.s).filter(i => tk(S.D.s[i]) === c.tk) : [], nm = '同類的股票';
      const has = a => a.filter(i => i !== sid && S.day.has(i) && !/^(00|91)/.test(i));
      ids = has(ids);
      if (ids.length < 2 && ind && I.names[ind] !== '其他') { ids = has(Object.keys(I.s).filter(i => I.s[i] === ind)); nm = `同樣是${I.names[ind]}的股票`; }
      if (!ids.length) { box.innerHTML = ''; return; }
      const rows = ids.map(i => S.day.get(i)).sort((a, b) => (b.money20 || 0) - (a.money20 || 0)).slice(0, 6), d = Mk.cache.day.data.date;
      box.innerHTML = `<div class="cx-t">${mkEsc(nm)}<small id="cx-at">${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} 收盤</small></div>
        <div class="cx-c">${rows.map(r => `<button type="button" data-co="${mkEsc(r.id)}">${mkEsc(r.name)}<span class="${signClass(r.pct)}">${coPc(r.pct)}</span></button>`).join('')}</div>
        ${ind ? '<button type="button" class="cx-go" data-peer>跟同業一檔一檔比<i></i></button>' : ''}`;
      if (twMarketOpen()) coLive(rows, alive, el);
    },
    link() {
      const i = S.info, k = el('.cx-k');
      if (!i) return;
      let u = String(i.url || '').trim();
      if (u && !/^[a-z]+:/i.test(u)) u = 'https://' + u;
      try { const p = new URL(/\s/.test(u) ? '' : u); u = /^https?:$/.test(p.protocol) && /\w\.\w/.test(p.hostname) ? p.href : ''; } catch (e) { u = ''; }
      if (u && !k.children[1]) k.insertAdjacentHTML('beforeend', `<a target="_blank" rel="noopener" href="${mkEsc(u)}">公司官網 ↗</a>`);
      const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), cd = String(i.conferenceDate || '').replace(/\//g, '-');
      el('#cx-conf').innerHTML = /^\d{4}-\d\d-\d\d$/.test(cd) && cd >= today ? `<div class="cx-r">下次法說會<b>${Number(cd.slice(5, 7))}/${Number(cd.slice(8))}</b></div>` : '';
    },
  };
  const src = {
    D: [coData, ['one', 'watch', 'num', 'peer']], f: [() => coShard(sid), ['num', 'size']], V: [() => coNeed('val', 's'), ['num']], sh: [() => coNeed('shares', 's'), ['size']],
    I: [() => coNeed('ind', 's', 'names'), ['head', 'one', 'num', 'size', 'peer']], day: [() => Mk.dayMap(), ['head', 'one', 'num', 'size', 'peer']], info: [() => coInfo(sid), ['head', 'one', 'link']],
  };
  const draw = ks => ks.forEach(k => { try { paint[k](); } catch (e) { console.warn('company', k, e); } });
  const get = k => src[k][0]().then(v => { S[k] = v == null ? null : v; }, e => { S[k] = null; console.warn('company', k, e.message); }).then(() => { if (alive()) { draw(src[k][1]); restore(); } });
  // 從別檔返回：停在原本看到的位置（內容分批到，所以每到一批對一次；手指碰到就不再動）
  let want = back && back.top;
  const restore = () => { if (want && body.scrollHeight - body.clientHeight >= want - 40) { body.scrollTop = want; } };
  body.addEventListener('touchstart', () => { want = 0; }, { once: true, passive: true });
  draw(Object.keys(paint));
  setTimeout(() => { paint.late = true; if (alive()) { draw(['num']); restore(); } }, 1200);  // 估值慢就先畫有的，晚到再補
  setTimeout(() => { const t = el('#cx-num .cx-t'); if (alive() && S.f === undefined && t && !t.children.length) t.insertAdjacentHTML('beforeend', '<small>財報還在載入，比較慢…</small>'); }, 5000);
  Object.keys(src).forEach(get);
  restore();

  const chain = el('#cx-chain');
  const loadChain = () => {
    const box = chain.lastElementChild;
    box.innerHTML = '<p class="cx-n">載入中…</p>';
    coSub().then(cats => { if (alive()) box.innerHTML = coChain(cats, sid); }, () => { if (alive()) failLine(box, '產業鏈分類', loadChain); });
  };
  chain.addEventListener('toggle', () => { if (chain.open && !chain.lastElementChild.innerHTML) loadChain(); });
  if (back && back.chain) chain.open = true;

  // 離開前記住開著的樣子，按 ‹ 回來時重開
  const mark = () => { const p = stockStack[stockStack.length - 1]; if (p) p.co = { top: body.scrollTop, how: !!(el('#cx-how') || {}).open, chain: chain.open }; };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-co],[data-tab],[data-peer]');
    if (!b) return;
    if (b.dataset.co) {
      const d = S.day.get(b.dataset.co), n = stockStack.length;
      openStock({ stock_id: d.id, stock_name: d.name });
      if (stockStack.length > n || n === 20) mark();
      closeModal();
      return;
    }
    const go = b.dataset.tab || 'revenue';
    if (!jumpTab(go)) return;
    mark();
    closeModal();
    if ('peer' in b.dataset) coPeer(stock);
  });
}
const coPc = v => v == null ? '—' : `${+v.toFixed(2) > 0 ? '+' : ''}${coF1(v, 2)}%`;

// 盤中：同類的 6 檔換成即時漲跌
async function coLive(rows, alive, el) {
  try {
    const q = await Backend.quote(rows.map(r => ({ stock_id: r.id, stock_name: r.name, market: r.mkt })));
    if (!alive()) return;
    let t = '';
    rows.forEach(r => {
      const x = q[r.id], sp = el(`[data-co="${r.id}"] span`);
      if (!x || !sp || x.changePercent == null || x.date < Mk.cache.day.data.date.replace(/-/g, '')) return;
      sp.className = signClass(x.changePercent); sp.textContent = coPc(x.changePercent);
      if (x.time > t) t = x.time;
    });
    if (t) el('#cx-at').textContent = `${t.slice(0, 5)} 盤中`;
  } catch (e) { console.warn('company live', e); }
}

// 產業鏈（櫃買中心）＋常被歸在的題材；同一大類併成一列，「其他」不列
function coChain(cats, sid) {
  const mine = cats.filter(c => c[2].includes(sid)), th = mine.filter(c => c[1] === '自訂').map(c => c[0]), g = new Map();
  for (const [n, big] of mine) if (big !== '自訂' && big !== '其他' && !/^其他/.test(n)) { if (!g.has(big)) g.set(big, []); const s = n.replace(/[(（].*?[)）]/g, ''); if (!g.get(big).includes(s)) g.get(big).push(s); }
  const all = [...g].sort((a, b) => b[1].length - a[1].length), rows = all.slice(0, 6);
  if (!th.length && !rows.length) return '<p class="cx-n">櫃買中心的產業價值鏈沒有把這檔歸類。</p>';
  return `<dl class="cx-l wide">${th.length ? `<dt>題材</dt><dd>${mkEsc(th.join('、'))}</dd>` : ''}${rows.map(([b, a]) => `<dt>${mkEsc(b)}</dt><dd>${mkEsc(a.slice(0, 6).join('、'))}${a.length > 6 ? ` 等 ${a.length} 項` : ''}</dd>`).join('')}</dl>
    <p class="cx-n">${all.length > 6 ? `另外還有 ${all.length - 6} 類。` : ''}櫃買中心的產業價值鏈分類；列在裡面不代表主要靠它賺錢。</p>`;
}

// 同業表在營收頁最下面，上面的圖晚一點才畫好 → 對幾次位置，手指碰到就停（同 paintPeNow）
function coPeer(stock) {
  let n = 0, hit = 0, stop = false;
  document.addEventListener('touchstart', () => { stop = true; }, { once: true, passive: true });
  const go = () => {
    if (stop || n++ > 30 || !$('#pane-revenue').classList.contains('active') || currentStock !== stock) return;
    const el = $('#peer-box .pb') || $('#peer-box .peer-sum') || $('#peer-box .table-wrap');
    if (el) { el.scrollIntoView({ block: 'start' }); if (++hit >= 3) return; }
    setTimeout(go, el ? 350 : 150);
  };
  setTimeout(go, 60);
}

// 換股時更新入口那一行
(() => {
  const open = openStock;
  openStock = function (stock, opts) {
    const p = open.call(this, stock, opts);
    coEntry(stock);
    return p;
  };
})();
