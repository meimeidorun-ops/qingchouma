// 訊號歷史統計（2026-12-03，前端 v104；許願池最終目標路線圖第 8 步）
// 資料：mk/sig_stats.json ← Agent backtest/signal_stats.py（手動重跑；2016 起全市場前 350 大）。
// 每條訊號：之後 20 天跟同一天、成交額相近股票比的超額報酬（隔天收盤進場、還原權息；買進型扣 0.47% 成本）、
// 樣本數、前期（2016～2020）／後期（2021～）是否一致。門檻事先定好（量化專家），不要為了讓訊號「有效」回頭調。
// 呈現（手機體驗專家）：有統計支持的維持紅綠；沒有的一律變淡灰（.obs，清單上字數不變、不隱藏）；
// 數字只放在分數細項彈窗、籌碼轉折說明裡，每條訊號下面一行。
let SigS = null, sigsP = null;
function sigStatsLoad() {
  if (!sigsP) sigsP = Mk.load('sig_stats').then(d => (SigS = d)).catch(() => { sigsP = null; return null; });
  return sigsP;
}
const sigBase = sig => sigKey(sig.key);              // instUp3 → instUp、rev11410 → rev（pe15 不變，app.js）
const sigRec = k => (SigS && SigS.sigs && SigS.sigs[k]) || null;
const sigOk = k => { const r = sigRec(k); return !SigS || !r ? null : !!r.ok; };  // null＝還不知道
function sigYears() {
  if (!SigS) return '';
  const y = (Date.parse(SigS.to) - Date.parse(SigS.from)) / 3.156e10;
  return y >= 1 ? `過去 ${Math.round(y)} 年` : '過去';
}
function sigLine(k) {
  if (!SigS) return '歷史統計載入中…';
  const r = sigRec(k);
  if (!r) return '觀察｜沒有歷史統計';
  const h = SigS.hold || 20, s = r[String(h)] || {}, R = SigS.rule || {};
  if (!s.n || s.n < (R.minN || 300) || s.dates < (R.minDates || 100)) return `觀察｜${sigYears()}只出現 ${numFmt(s.n || 0)} 次，次數太少無法判斷`;
  const good = r.kind === 'good';
  const v = good ? s.net : s.ex;
  const sg = x => `${x > 0 ? '+' : ''}${x}%`;
  const main = `${sigYears()} ${numFmt(s.n)} 次，之後 ${h} 天平均比同類股 ${sg(v)}（${good ? '已扣成本' : '未扣成本'}）`;
  const extra = k === 'pe15' ? '；歷史用實際本益比近似' : '';
  return r.ok ? `${main}，前後期一致${extra}` : `觀察｜${main}，${r.why}${extra}`;
}
function sigNoteHtml(k) {
  const ok = sigOk(k);
  return `<div class="sig-st${ok ? ' ok' : ''}">${sigLine(k)}</div>`;
}
const SIG_FOOT = '<div class="sig-foot">灰色＝觀察：歷史上沒有統計優勢（跟同一天、成交額相近的股票比，隔天收盤進場、看 20 天）。只描述發生了什麼，不是買賣建議。</div>';

// ---- 清單：一檔只顯示一個訊號 → 有統計支持的優先，其次警示；沒證據的變灰 ----
function sigPick(sigs) {
  if (!sigs || !sigs.length) return null;
  return sigs.find(x => sigOk(sigBase(x))) || sigs.find(x => x.level === 'warn') || sigs[0];
}
function sigRepaintWatch(list) {
  for (const s of list || []) {
    const g = $(`#wl-sig-${s.stock_id}`);
    if (!g) continue;
    const it = scoreMap.get(s.stock_id);
    const sig = sigPick(it && it.signals);
    g.textContent = sig ? sigShort(sig) : '';
    g.className = `sc-sig ${sig ? sig.level : ''}${sig && sigOk(sigBase(sig)) === false ? ' obs' : ''}`;
  }
}
if (typeof paintScores === 'function') {
  const _ps = paintScores;
  paintScores = async function (list) {
    sigStatsLoad();
    const r = await _ps.apply(this, arguments);
    await sigStatsLoad();
    sigRepaintWatch(list);
    return r;
  };
}

// ---- 個股頁評分條：順序照原本（警示在前），沒證據的變灰 ----
if (typeof paintDetailScore === 'function') {
  const _pd = paintDetailScore;
  paintDetailScore = async function (stock) {
    sigStatsLoad();
    const r = await _pd.apply(this, arguments);
    await sigStatsLoad();
    const box = $('#dt-score');
    const it = scoreMap.get(stock.stock_id);
    if (!box || !it || it.mk || currentStock !== stock) return r;
    const sigs = (it.signals || []).slice().sort((a, b) => (b.level === 'warn') - (a.level === 'warn'));
    box.querySelectorAll('.sc-sig').forEach((el, i) => { if (sigs[i] && sigOk(sigBase(sigs[i])) === false) el.classList.add('obs'); });
    return r;
  };
}

// ---- 分數細項彈窗：每條訊號下面一行統計 ----
async function sigPatchModal(it) {
  await sigStatsLoad();
  const box = document.querySelector('#modal-card .sd-sigs');
  if (!box || box.dataset.sig) return;
  const els = box.querySelectorAll('.sd-sig');
  if (!els.length) return;
  box.dataset.sig = '1';
  els.forEach((el, i) => {
    const s = (it.signals || [])[i];
    if (!s) return;
    const k = sigBase(s);
    if (sigOk(k) === false) el.classList.add('obs');
    el.insertAdjacentHTML('afterend', sigNoteHtml(k));
  });
  box.insertAdjacentHTML('beforeend', SIG_FOOT);
}
if (typeof openScoreDetail === 'function') {
  const _os = openScoreDetail;
  openScoreDetail = function (id) {
    const r = _os.apply(this, arguments);
    const it = scoreMap.get(id);
    if (it && !it.mk && it.signals && it.signals.length) sigPatchModal(it);
    return r;
  };
}

// ---- 籌碼轉折（chipturn.js）：標籤與說明 ----
function turnKeys(r) {
  const ks = r.inst.map(x => `turn_${x.k}${x.dir > 0 ? 'Up' : 'Dn'}`);
  if (r.margin) ks.push('turn_mg');
  return ks;
}
if (typeof turnShort === 'function') {
  const _ts = turnShort;
  turnShort = function (r) {
    const s = _ts.apply(this, arguments);
    if (!s || !SigS) return s;
    const shown = s.txt === '融資減' ? ['turn_mg'] : turnKeys(r).filter(k => k !== 'turn_mg');
    return shown.length && shown.every(k => sigOk(k) === false) ? Object.assign({}, s, { cls: `${s.cls} obs` }) : s;
  };
}
if (typeof turnLines === 'function') {
  const _tl = turnLines;
  turnLines = function (r) {
    const L = _tl.apply(this, arguments), ks = turnKeys(r);
    return L.map((x, i) => (ks[i] && sigOk(ks[i]) === false ? Object.assign({}, x, { cls: `${x.cls} obs` }) : x));
  };
}
if (typeof turnPaintWatch === 'function') {
  const _tw = turnPaintWatch;
  turnPaintWatch = async function () { await sigStatsLoad(); return _tw.apply(this, arguments); };
}
if (typeof turnPaintDetail === 'function') {
  const _td = turnPaintDetail;
  turnPaintDetail = async function () { await sigStatsLoad(); return _td.apply(this, arguments); };
}
if (typeof turnExplain === 'function') {
  const _te = turnExplain;
  turnExplain = function (stock, C, r) {
    const out = _te.apply(this, arguments);
    const card = $('#modal-card');
    const rows = card ? card.querySelectorAll('.nf-row') : [];
    const ks = turnKeys(r);
    rows.forEach((el, i) => { if (ks[i]) el.insertAdjacentHTML('afterend', sigNoteHtml(ks[i])); });
    if (card) card.querySelectorAll('.dim').forEach(el => {
      if (/還沒經過歷史回測/.test(el.textContent)) el.innerHTML = SIG_FOOT;
    });
    return out;
  };
}
sigStatsLoad();
