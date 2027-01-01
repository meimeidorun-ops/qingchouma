// 全市場資料（2026-10-13）：排行榜、大盤指數、任何一檔的法人／資券／評分，不限自選清單。
// 資料：mk/day.json、inst.json、margin.json、scores.json（台股AI盯盤Agent/market_export.py 每個交易日 17:30、19:30、21:40 產生並部署，
// 來源是證交所／櫃買官方公開資料）＋盤中即時報價直接問鉅亨。
const Mk = {
  cache: {}, stamp: {}, busy: {},
  // 5 分鐘內重複用記憶體裡的；過了 5 分鐘再問一次伺服器，新檔上線最慢 5 分鐘看得到。
  // 2026-12-14（v128，許願池「變超慢的」）：
  //   ①同一個檔案同時被好幾處要（開 App 時清單、盤勢卡、定時檢查…）只下載一次（原本 844KB 的 inst.json 會同時下載兩次）；
  //   ②網址不再帶時間參數、改用 no-cache 向伺服器確認：檔案沒變時伺服器只回「沒變」（幾乎 0 流量），
  //     而且版本標記（ETag／Last-Modified）跟上一份一樣就沿用已解析好的資料，不重新解析（原本每 5 分鐘重新下載＋解析約 1.6MB）。
  async load(name) {
    const c = Mk.cache[name];
    if (c && Date.now() - c.at < 3e5) return c.data;
    if (Mk.busy[name]) return Mk.busy[name];
    Mk.busy[name] = (async () => {
      try {
        // 已有一份：先只問標頭（HEAD 不經過 SW、沒有內容），沒變就完全不用下載
        if (c && c.tag) {
          try {
            const h = await fetchT(`mk/${name}.json`, { method: 'HEAD', cache: 'no-cache' }, 8000);
            const ht = h.ok ? (h.headers.get('etag') || h.headers.get('last-modified') || '') : '';
            if (ht && ht === c.tag) { c.at = Date.now(); return c.data; }
          } catch (e) {}
        }
        const res = await fetchT(`mk/${name}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const tag = res.headers.get('etag') || res.headers.get('last-modified') || '';
        if (c && tag && c.tag === tag) {
          try { res.body && res.body.cancel(); } catch (e) {}
          c.at = Date.now();
          return c.data;
        }
        const data = await res.json();
        Mk.cache[name] = { at: Date.now(), data, tag };
        return data;
      } catch (e) {
        if (c) return c.data;  // 離線或暫時失敗：用上一份
        throw e;
      } finally {
        delete Mk.busy[name];
      }
    })();
    return Mk.busy[name];
  },
  async dayMap() {
    const d = await Mk.load('day');
    if (!d._map) d._map = new Map(d.rows.map(r => [r[0], { id: r[0], name: r[1], close: r[2], pct: r[3], vol: r[4], money: r[5], pct5: r[6], pct20: r[7], mkt: r[8], money20: r[9], money5: r[10], ex: r[11] ? '除' + r[11] : '' }]));
    return d._map;
  },
  // 近 45 個交易日內減資／分割過：回傳 [恢復買賣日, 價格倍率, 股數倍率]（day.json 的 cap；要先載入過 day）
  capOf(id) { const c = Mk.cache.day; return (c && c.data.cap && c.data.cap[id]) || null; },
  // from 那天的張數要 × 多少才能跟現在比（減資後同樣的錢張數變少：競國融資看起來少 11%，其實多 26%）
  capDay(id, date) { const c = Mk.capOf(id); return c && date === c[0] ? c[2] : 1; },  // 那天剛好是恢復買賣日 → 前一天的張數要換算
  capSh(id, from) { const c = Mk.capOf(id); return c && from < c[0] ? c[2] : 1; },
  // 盤中即時：成交值前 700 檔（＋自選）直接問鉅亨，一次 50 檔平行抓，約 0.5 秒。15 秒內重複用。
  // 2026-12-26：同時要好幾次只抓一次；沒抓到的批次隔 0.7 秒再抓一次，還是沒有就先用上一份、都沒有才算「沒抓到」（miss）。
  // 只留「最新那一天」的報價：停牌、今天還沒成交的，鉅亨會給好幾天前的數字，混進來會排錯。回傳 Map，另外有 date、time、miss。
  liveAt: 0, liveT0: 0, liveData: null, liveBusy: null,
  live() {
    if (Mk.liveData && Date.now() - Mk.liveAt < 1.5e4) return Promise.resolve(Mk.liveData);
    if (!Mk.liveBusy) Mk.liveT0 = Date.now();
    return Mk.liveBusy || (Mk.liveBusy = Mk.liveGet().finally(() => { Mk.liveBusy = null; }));
  },
  async liveGet() {
    const [map] = await Promise.all([Mk.dayMap(), Mk.load('notice').catch(() => null)]);
    const ids = [...map.values()].sort((a, b) => b.money - a.money).slice(0, 700).map(r => r.id);
    for (const s of getWatchlist()) if (map.has(s.stock_id) && !ids.includes(s.stock_id)) ids.push(s.stock_id);
    const all = [], prev = Mk.liveData, asked = new Set();
    const get = async c => {
      try {
        const data = await cnyesGet('/v2/quote/quotes/' + c.map(cnyesSym).join(','), 8000);
        c.forEach(id => asked.add(id));
        for (const d of data || []) {
          if (!d['200010'] || d['6'] == null || !d['200007']) continue;
          const t = twTime(d['200007']), id = d['200010'], q = { id, name: d['200009'], close: d['6'], pct: d['56'], chg: d['11'], vol: Math.round(d['200013'] || 0), money: (d['200067'] || 0) / 1e6, date: t.date, time: t.hms };
          const rf = exRef(id, t.date, d['21']);
          if (rf) { q.chg = q.close - rf; q.pct = q.chg / rf * 100; } else if (rf === 0) { q.pct = q.chg = null; q.ex = '除權'; }
          all.push(q);
        }
      } catch (e) { return c; }
      return null;
    };
    const chunks = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    // 一次最多 5 批，不要 14 批一起送（鉅亨會擋掉一部分）
    const run = async list => { const bad = []; let i = 0; await Promise.all(Array.from({ length: 5 }, async () => { while (i < list.length) { const r = await get(list[i++]); if (r) bad.push(r); } })); return bad; };
    const bad = await run(chunks);
    if (bad.length && bad.length < chunks.length) { await new Promise(r => setTimeout(r, 700)); await run(bad); }
    if (all.length < 50) throw new Error('即時報價抓不到');
    const date = all.reduce((m, q) => (q.date > m ? q.date : m), ''), out = new Map();
    for (const q of all) if (q.date === date) out.set(q.id, q);
    out.date = date; out.time = [...out.values()].reduce((m, q) => (q.time > m ? q.time : m), '');
    out.miss = 0;
    for (const id of ids) if (!asked.has(id)) { const o = prev && prev.date === date && prev.get(id); if (o) out.set(id, o); else out.miss++; }
    Mk.liveData = out;
    Mk.liveAt = Date.now();
    return out;
  },
};
const mkEsc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- 個股：法人／資券改用官方全市場資料
// 最近 40 個交易日用 mk（官方、當天傍晚就有、不耗 FinMind 額度）；更早的歷史才用 FinMind。
// FinMind 沒填授權碼或額度用完時，至少還有最近 40 天。
(() => {
  const merge = async (fmCall, mkRows, since) => {
    const own = mkRows.filter(r => r.date >= since);
    if (!own.length) return fmCall();
    const first = own[0].date;
    if (first <= since) return own;  // mk 已經涵蓋整段 → 完全不用 FinMind
    let old = [];
    try { old = (await fmCall()).filter(r => r.date < first); } catch (e) { console.warn('FinMind 歷史抓不到，只顯示近 40 日', e.message); }
    return old.concat(own);
  };
  const instFm = Api.institutional.bind(Api);
  Api.institutional = async (id, days = 90) => {
    let rows = [];
    try {
      const d = await Mk.load('inst');
      const a = d.s[id];
      if (a) d.days.forEach((date, i) => [['Foreign_Investor', a[0][i]], ['Investment_Trust', a[1][i]], ['Dealer', a[2][i]]].forEach(([name, v]) =>
        rows.push({ date, stock_id: id, name, buy: v > 0 ? v * 1000 : 0, sell: v < 0 ? -v * 1000 : 0 })));
    } catch (e) {}
    return merge(() => instFm(id, days), rows, daysAgo(days));
  };
  const marginFm = Api.margin.bind(Api);
  Api.margin = async (id, days = 180) => {
    let rows = [];
    try {
      const d = await Mk.load('margin');
      const a = d.s[id];
      if (a) d.days.forEach((date, i) => { if (i > 0) rows.push({ date, stock_id: id, MarginPurchaseTodayBalance: a[0][i], MarginPurchaseYesterdayBalance: a[0][i - 1],
        ShortSaleTodayBalance: a[1][i], ShortSaleYesterdayBalance: a[1][i - 1] }); });
    } catch (e) {}
    return merge(() => marginFm(id, days), rows, daysAgo(days));
  };
})();

// ---------------------------------------------------------------- 個股：月營收、季財報改用電腦先做好的靜態檔（2026-11-21）
// 起因：手機直接打 FinMind 常「載入失敗」（免費額度、要授權碼）。mk/f/<代號前兩碼>.json ← Agent fin_export.py
// （月營收＝官方＋FinMind 歷史、季財報＝公開資訊觀測站綜合損益表彙總，單季、元）。檔裡沒有的（ETF、新上市）才退回 FinMind。
const MkF = {};
async function mkShard(id) {
  if (/^00/.test(id)) return null;  // ETF 沒有這份檔，不用白問一次
  const k = String(id).slice(0, 2);
  if (!MkF[k] || Date.now() - MkF[k].at > 6 * 3600e3) {
    // 2026-12-05：抓失敗不快取 6 小時（之前網路斷一下，股利／營收備援整段時間都是空的）
    const ent = { at: Date.now() };
    ent.p = fetchT(`mk/f/${k}.json?t=${Math.floor(Date.now() / 36e5)}`).then(r => { if (!r.ok) ent.at = 0; return r.ok ? r.json() : {}; }).catch(() => { ent.at = 0; return {}; });
    MkF[k] = ent;
  }
  return (await MkF[k].p)[id] || null;
}
(() => {
  const revFm = Api.monthRevenue.bind(Api);
  Api.monthRevenue = async (id, months = 36) => {
    const x = await mkShard(id);
    if (x && x.r && x.r.length >= 13) {
      return x.r.map(([y, m, v]) => ({ date: `${y}-${String(m).padStart(2, '0')}-01`, stock_id: id, revenue_year: y, revenue_month: m, revenue: v }));
    }
    return revFm(id, months);
  };
  const finFm = Api.financials.bind(Api);
  Api.financials = async (id, years = 3) => {
    const x = await mkShard(id);
    if (x && x.q && x.q.length) {
      const rows = [];
      for (const [date, rev, gp, ni, eps] of x.q) {
        if (rev != null) rows.push({ date, stock_id: id, type: 'Revenue', value: rev });
        if (gp != null) rows.push({ date, stock_id: id, type: 'GrossProfit', value: gp });
        if (ni != null) rows.push({ date, stock_id: id, type: 'IncomeAfterTaxes', value: ni });
        if (eps != null) rows.push({ date, stock_id: id, type: 'EPS', value: eps });
      }
      return rows;
    }
    return finFm(id, years);
  };
})();

// 搜尋：FinMind 股票清單抓不到（沒授權碼／額度用完）時，才改用全市場行情檔的代號＋名稱＋上市/上櫃。
// 2026-10-14 修：v52 曾在一開啟就直接用行情檔蓋掉 stockIndex（沒有上市/上櫃欄位）→ marketFor() 把上櫃股都當上市，
// 備援報價查錯市場、新加入的上櫃股也被記成上市。現在只在 FinMind 失敗時備援，而且帶 type。
(() => {
  const fm = Api.stockList.bind(Api);
  Api.stockList = async () => {
    try { return await fm(); } catch (e) {
      const map = await Mk.dayMap();
      return [...map.values()].map(r => ({ stock_id: r.id, stock_name: r.name, type: r.mkt === 'TWO' ? 'tpex' : 'twse' }));
    }
  };
})();

// ---------------------------------------------------------------- 個股：不在自選清單也有評分（全市場成交金額前 350 大）
const MK_PARTS = [['營收創新高', 2], ['營收轉折', 3], ['接近一年高點', 4], ['估值（本益比低）', 5], ['低波動（穩健版才算）', 6]];
async function mkPaintDetailScore(stock) {
  const box = $('#dt-score');
  let d;
  try { d = await Mk.load('scores'); } catch (e) { return; }
  const it = d.items[stock.stock_id];
  if (!it || currentStock !== stock) return;
  const safe = typeof scoreMode !== 'undefined' && scoreMode === 'safe';
  const sc = safe ? it[1] : it[0];
  box.innerHTML = `<span class="sc-badge has ${scoreClass(sc)}">${sc ?? '—'}</span><span class="dt-score-lbl">全市場評分${safe ? '（穩健）' : ''}</span><span class="dt-score-more">細項 ›</span>`;
  box.onclick = () => mkOpenScore(stock.stock_id, stock.stock_name);
  box.hidden = false;
}
// 清單上沒有後端分數的股票（訪客、或後端評分還沒涵蓋）→ 用全市場評分補徽章，排序也算進去
async function mkFillScores(list) {
  let d;
  try { d = await Mk.load('scores'); } catch (e) { return; }
  const safe = scoreMode === 'safe';
  let n = 0;
  for (const s of list) {
    const cur = scoreMap.get(s.stock_id);
    if (cur && cur.score != null && !cur.mk) continue;  // mk＝全市場檔補的：切換積極／穩健時要重算
    const a = d.items[s.stock_id];
    const sc = a ? (safe ? a[1] : a[0]) : null;
    if (sc == null) continue;
    scoreMap.set(s.stock_id, { id: s.stock_id, score: sc, mk: true, signals: (cur && cur.signals) || [] });
    const b = $(`#wl-sc-${s.stock_id}`);
    if (b) { b.textContent = sc; b.className = `sc-badge has ${scoreClass(sc)}`; }
    n++;
  }
  if (n) applyWatchlistSort(list);
}
async function mkOpenScore(id, name) {
  const d = await Mk.load('scores');
  const it = d.items[id];
  if (!it) return;
  const bar = v => v == null ? '<span class="dim">沒有資料</span>' : `<span style="display:inline-block;width:90px;height:6px;border-radius:3px;background:var(--border);vertical-align:middle;margin-right:8px"><span style="display:block;height:6px;border-radius:3px;width:${v}%;background:${v >= 70 ? 'var(--up)' : v >= 50 ? '#f2c744' : '#8b949e'}"></span></span>${v}`;
  showModal(`<div class="modal-title">${mkEsc(name || id)} <span class="dim" style="font-size:13px">${id}</span></div>
    <div style="margin:6px 0 12px">積極版 <b class="sc-badge has ${scoreClass(it[0])}">${it[0] ?? '—'}</b>　穩健版 <b class="sc-badge has ${scoreClass(it[1])}">${it[1] ?? '—'}</b></div>
    ${MK_PARTS.map(([lbl, i]) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border);font-size:14px"><span>${lbl}</span><span>${bar(it[i])}</span></div>`).join('')}
    <div style="padding:6px 0;font-size:14px;display:flex;justify-content:space-between"><span>近四季本益比</span><span>${it[7] == null ? '—（虧損或無資料）' : it[7] + ' 倍'}</span></div>
    ${mkScoreHistSlot()}
    <p class="hint" style="margin-top:10px">每一項＝在全市場成交金額前 ${d.popN} 大普通股裡的百分位（0～100，越高越好）。積極版＝前四項平均；穩健版再加低波動。更新 ${d.asOf.slice(5)}。規則計算，非投資建議。</p>
    <button class="modal-btn" id="mk-sc-close" style="text-align:center;margin-top:12px">關閉</button>`);
  $('#mk-sc-close').onclick = closeModal;
  const safe = localStorage.getItem('score_mode') === 'safe';
  mkFillScoreHist(safe ? it[1] : it[0], safe);
}

// 2026-11-10：分數細項裡的「歷史上同分數區間的成績」（mk/score_stats.json，Agent backtest/score_buckets.py 產生）
function mkScoreHistSlot() { return '<div id="sc-hist" class="sc-hist"></div>'; }
async function mkFillScoreHist(score, safe) {
  const box = $('#sc-hist');
  if (!box || score == null) return;
  try {
    const d = await Mk.load('score_stats');
    const m = d.modes[safe ? 'safe' : 'aggr'];
    const b = m.buckets.find(x => score >= x.lo && score <= x.hi);
    if (!b || !b['3']) return;
    const s1 = b['1'] || {}, s3 = b['3'];
    const sg = v => `${v > 0 ? '+' : ''}${v}%`;
    const cls = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
    const rowsAll = m.buckets.filter(x => x['3']).map(x => `<tr${x === b ? ' class="on"' : ''}><td>${x.lo}～${x.hi}</td><td class="${cls(x['3'].avg)}">${sg(x['3'].avg)}</td><td>${x['3'].up}%</td><td>${x['3'].beat}%</td><td>${x['3'].crash}%</td></tr>`).join('');
    box.innerHTML = `<div class="sc-hist-title">歷史上 ${b.lo}～${b.hi} 分的股票（${safe ? '穩健' : '積極'}版）</div>
      <div class="sc-hist-grid">
        <div><span class="dim">3 個月後平均</span><b class="${cls(s3.avg)}">${sg(s3.avg)}</b><span class="dim">中位數 ${sg(s3.med)}</span></div>
        <div><span class="dim">3 個月後上漲機率</span><b>${s3.up}%</b><span class="dim">1 個月 ${s1.up ?? '—'}%</span></div>
        <div><span class="dim">贏過同期市場平均</span><b>${s3.beat}%</b><span class="dim">平均多 ${sg(s3.exAvg)}</span></div>
        <div><span class="dim">3 個月跌超過 20%</span><b>${s3.crash}%</b><span class="dim">漲超過 30%：${s3.boom}%</span></div>
      </div>
      <details class="sc-hist-more"><summary>看各分數區間比較</summary>
        <table class="data-table compact"><thead><tr><th>分數</th><th>3月平均</th><th>上漲</th><th>贏大盤</th><th>跌>20%</th></tr></thead><tbody>${rowsAll}</tbody></table>
        <div class="dim">全部股票平均：3 個月 ${sg(m.all['3'].avg)}、上漲機率 ${m.all['3'].up}%。</div>
      </details>
      <div class="dim" style="margin-top:6px">${d.from.slice(0, 7)}～${d.to.slice(0, 7)} 每個月用「當時」的資料算分數，再看之後的實際報酬（${s3.n.toLocaleString()} 筆）。不含手續費、股利；過去成績不代表未來，個股差異很大。</div>`;
  } catch (e) { /* 統計檔抓不到就不顯示 */ }
}

// ---------------------------------------------------------------- 首頁：大盤指數（加權、櫃買），盤中 20 秒更新
async function paintIndexBar() {
  const box = $('#idx-bar');
  if (!box) return;
  try {
    const data = await cnyesGet('/v1/quote/quotes/TWS:TSE01:INDEX,TWS:OTC01:INDEX');
    // 2026-12-31（v154）：左右各一個指數＋今天走勢小圖；拿掉漲跌點數（點進大盤頁看）
    const ids = { TSE01: 'tse', OTC01: 'otc' };
    const html = (data || []).map(d => {
      const k = ids[d['200010']] || 'tse', cls = signClass(d['11']);
      return `<div class="idx-item"><span class="dim">${k === 'tse' ? '加權' : '櫃買'}</span><b>${numFmt(d['6'], 0)}</b><span class="${cls}">${pctFmt(d['56'])}</span><i data-sp="${k}">${idxSpark[k] || ''}</i></div>`;
    }).join('');
    if (box._h !== html) { box._h = html; box.innerHTML = html; }
    box.hidden = false;
    const tse = (data || []).find(d => d['200010'] === 'TSE01');
    if (tse && tse['200007'] && noteIndexDay(twTime(tse['200007']).ymd) && wlList.length) paintQuoteTime(Backend.quotePeek(wlList) || {});
    paintIndexSpark(data || []);
  } catch (e) { /* 抓不到就維持原樣 */ }
}
// 今天走勢小圖：1 分鐘最多抓一次；抓不到就不畫（不影響數字）
const idxSpark = {};
let idxSparkAt = 0;
async function paintIndexSpark(q) {
  if (Date.now() - idxSparkAt < (twMarketOpen() ? 55e3 : 30 * 60e3)) return;
  idxSparkAt = Date.now();
  const now = Math.floor(idxSparkAt / 1000);
  await Promise.all([['tse', 'TSE01'], ['otc', 'OTC01']].map(async ([k, s]) => {
    try {
      const rows = cnyesRows(await cnyesGet(`/v1/charting/history?resolution=1&symbol=TWS:${s}:INDEX&from=${now}&to=${now - 86400 * 6}&quote=1`, 8000));
      if (!rows.length) return;
      const day = twTime(rows[rows.length - 1].t).date, d = q.find(x => x['200010'] === s), ref = d && d['6'] != null && d['11'] != null ? d['6'] - d['11'] : null;
      const pts = rows.filter(r => twTime(r.t).date === day).map(r => { const h = twTime(r.t).hms; return [Math.min(1, Math.max(0, (+h.slice(0, 2) * 60 + +h.slice(3, 5) - 540) / 270)), r.c]; });
      idxSpark[k] = vzSpark(pts, { ref });
      const el = document.querySelector(`#idx-bar [data-sp="${k}"]`);
      if (el) el.innerHTML = idxSpark[k];
    } catch (e) { idxSparkAt = Date.now() - (twMarketOpen() ? 30e3 : 29 * 60e3); }
  }));
}

// 全市場排行：2026-12-26 搬到 js/rank.js

// ---------------------------------------------------------------- 自動更新：不管停在哪一頁，資料有新的就換上
const mkActive = id => { const el = $(id); return !!el && el.classList.contains('active'); };
let mkTabAt = {};  // 個股各頁籤上次載入時間
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.tab-btn'); if (b) mkTabAt[b.dataset.tab] = Date.now(); }, true);

async function mkAutoRefresh(resume) {
  if (document.hidden) return;
  if (homeActive() && (resume || twMarketOpen())) paintIndexBar();
  if (mkActive('#screen-rank')) rkTick(resume);
  if (resume && mkActive('#screen-radar') && typeof openRadar === 'function') openRadar();
  if (resume && mkActive('#screen-portfolio') && typeof openPortfolio === 'function' && !mkActive('#modal')) openPortfolio(true);
  // 官方資料檔有新版（法人 17:30／19:30、資券 21:40）→ 正在看的法人／資券／日K 重新載入
  for (const name of ['inst', 'margin', 'scores']) {
    let d;
    try { d = await Mk.load(name); } catch (e) { continue; }
    const stamp = d.updated || d.asOf, old = Mk.stamp[name];
    Mk.stamp[name] = stamp;
    if (!old || old === stamp || !mkActive('#screen-detail') || !currentStock) continue;
    if (name === 'inst' && mkActive('#pane-inst')) loadInstitutional();
    if (name === 'inst' && mkActive('#pane-kline') && klineInterval === '1d') loadKline(true);
    if (name === 'margin' && mkActive('#pane-margin')) loadMargin();
    if (name !== 'scores' && mkActive('#pane-ov')) loadOverview();
  }
  // 分點：券商頁面傍晚才更新，停在這頁超過 20 分鐘就重抓一次
  if (mkActive('#screen-detail') && currentStock && mkActive('#pane-branch') && Date.now() - (mkTabAt.branch || 0) > 12e5) { mkTabAt.branch = Date.now(); loadBranch(true); }
}
setInterval(() => mkAutoRefresh(false), 20000);
(() => {
  let last = 0;
  const on = () => { if (document.hidden || Date.now() - last < 1500) return; last = Date.now(); mkAutoRefresh(true); };
  document.addEventListener('visibilitychange', on);
  window.addEventListener('pageshow', on);
  window.addEventListener('focus', on);
})();
paintIndexBar();
setTimeout(() => mkAutoRefresh(false), 2500);  // 2026-12-03 第 9 步：先讓清單報價跑，法人／資券戳記晚一點

// ---------------------------------------------------------------- 上市／上櫃以官方最新資料為準（2026-10-14）
// FinMind 股票清單裡「上櫃轉上市」的股票新舊兩筆都在（例：矽格、鈺邦、富鼎），marketFor 可能拿到舊的 → 後端被記錯市場。
// 現在先看 mk/day.json（證交所／櫃買當天資料），沒有才用 FinMind。擁有者的清單若有記錯的，每天自動更正一次（fixMarket）。
(() => {
  const fmFor = marketFor;
  marketFor = id => {
    const c = Mk.cache.day, r = c && c.data._map && c.data._map.get(id);
    return r && r.mkt ? r.mkt : fmFor(id);
  };
})();
Mk.dayMap().then(map => {
  if (!isOwner()) return;
  const key = 'mkfix_' + twToday();
  if (localStorage.getItem(key)) return;
  setTimeout(async () => {  // 等清單從後端同步完再比（本機清單不存市場，要看後端那份）
    try {
      const remote = await Backend.list();
      const fix = remote.filter(s => s.market && map.has(s.stock_id) && map.get(s.stock_id).mkt && s.market !== map.get(s.stock_id).mkt);
      if (fix.length) {
        await Backend.bulkUpsert(fix.map(s => ({ stock_id: s.stock_id, stock_name: s.stock_name, market: map.get(s.stock_id).mkt, fixMarket: true })));
        console.info('已更正上市/上櫃：', fix.map(s => s.stock_id).join(','));
      }
      localStorage.setItem(key, '1');
    } catch (e) { console.warn('上市/上櫃更正失敗', e); }
  }, 15000);
}).catch(() => {});
