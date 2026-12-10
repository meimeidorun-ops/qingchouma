// K 線型態自動標註（2026-12-03，前端 v102；許願池路線圖第 6 步）
// 日 K 疊圖列「型態」（預設關，localStorage.kl_pat）。只描述 K 棒長相，不是買賣訊號（12/10 起附歷史回測，見檔案下方 kpStat）。
// 規則由專家小組定（技術線型派給門檻、量化風控把關）：
//  ・只判斷「已收完」的 K 棒（盤中最後一根不判斷）；均量、箱型都只用「前幾根」（不含當根），不偷看未來
//  ・除權息當天不判斷缺口／箱型／吞噬（參考價扣股利造成假缺口）；一字棒不算缺口；ETF、20 日均量 <500 張不標
//  ・標記統一用金色（不用紅綠，避免被看成買進／賣出點），箭頭方向＝型態方向；同一根只留 1 個、整張最多 8 個
const KP_RULE = {
  look: 60,            // 只標最近 60 根
  gapPct: 1,           // 跳空缺口 ≥1%
  boxN: 20, boxW: 15,  // 箱型：前 20 根高低區間 ≤15%
  boxVol: 1.5,         // 突破／跌破量 ≥ 20 日均量 1.5 倍
  engBody: 1.5, engPct: 2, // 吞噬：實體 ≥ 前 10 根平均實體 1.5 倍且 ≥2%
  divN: 30, divVol: 0.7,   // 背離：收盤創 30 根新高，但近 5 日均量 < 之前 20 日均量 70%
  minVol: 500,         // 20 日均量（張）門檻
  max: 8,
};
const KP_PRI = { '吞': 4, '突': 3, '破': 3, '缺': 2, '背': 1 };

function kpDetect(rows, o = {}) {
  const n = rows.length, out = [];
  out.reason = '';
  if (n < 35) { out.reason = 'K 棒太少'; return out; }
  const O = rows.map(r => r.open), H = rows.map(r => r.max), L = rows.map(r => r.min), C = rows.map(r => r.close), V = rows.map(r => r.Trading_Volume || 0);
  const avg = (a, s, e) => { let t = 0, k = 0; for (let j = Math.max(0, s); j <= e; j++) { t += a[j]; k++; } return k ? t / k : 0; };
  const last = o.skipLast ? n - 2 : n - 1;
  if (avg(V, last - 19, last) / 1000 < KP_RULE.minVol) { out.reason = '成交量太小（20 日均量不到 500 張）不標'; return out; }
  const exd = new Set(o.exd || []);
  const body = C.map((c, i) => Math.abs(c - O[i]));
  const f2 = v => Number(v).toLocaleString('zh-TW', { maximumFractionDigits: 2 });
  const lastSig = {};
  for (let i = Math.max(31, n - KP_RULE.look); i <= last; i++) {
    const d = rows[i].date, vr = V[i] / (avg(V, i - 20, i - 1) || 1), ex = exd.has(d);
    const cand = [];
    // 1. 跳空缺口（只標到最新一根都還沒回補的）
    if (!ex && !(O[i] === H[i] && H[i] === L[i] && L[i] === C[i]) && vr >= 1) {
      if (L[i] > H[i - 1] * (1 + KP_RULE.gapPct / 100)) {
        let filled = false; for (let j = i + 1; j < n; j++) if (L[j] <= H[i - 1]) { filled = true; break; }
        if (!filled) cand.push({ k: '缺', dir: 1, desc: `向上跳空 ${((L[i] / H[i - 1] - 1) * 100).toFixed(1)}%（缺口 ${f2(H[i - 1])}～${f2(L[i])}，到最新一根還沒回補）` });
      } else if (H[i] < L[i - 1] * (1 - KP_RULE.gapPct / 100)) {
        let filled = false; for (let j = i + 1; j < n; j++) if (H[j] >= L[i - 1]) { filled = true; break; }
        if (!filled) cand.push({ k: '缺', dir: -1, desc: `向下跳空 ${((1 - H[i] / L[i - 1]) * 100).toFixed(1)}%（缺口 ${f2(H[i])}～${f2(L[i - 1])}，到最新一根還沒回補）` });
      }
    }
    // 2. 箱型突破／跌破：前 20 根（不含當根）高低區間 ≤15%，收盤站上／跌破＋帶量
    if (!ex) {
      let mx = -Infinity, mn = Infinity;
      for (let j = i - KP_RULE.boxN; j < i; j++) { if (H[j] > mx) mx = H[j]; if (L[j] < mn) mn = L[j]; }
      const w = (mx - mn) / mn * 100;
      if (w <= KP_RULE.boxW && vr >= KP_RULE.boxVol) {
        if (C[i] > mx && C[i] > C[i - 1] && !(lastSig['突'] >= i - 5)) cand.push({ k: '突', dir: 1, desc: `收盤 ${f2(C[i])} 站上前 20 日高點 ${f2(mx)}（箱型寬 ${w.toFixed(0)}%），量是 20 日均量 ${vr.toFixed(1)} 倍` });
        else if (C[i] < mn && C[i] < C[i - 1] && !(lastSig['破'] >= i - 5)) cand.push({ k: '破', dir: -1, desc: `收盤 ${f2(C[i])} 跌破前 20 日低點 ${f2(mn)}（箱型寬 ${w.toFixed(0)}%），量是 20 日均量 ${vr.toFixed(1)} 倍` });
      }
    }
    // 3. 長紅／長黑吞噬：實體完全包住前一根相反色 K 棒，且之前 5 根是反方向走勢
    if (!ex && !exd.has(rows[i - 1].date) && vr >= 1) {
      const big = body[i] >= KP_RULE.engBody * avg(body, i - 10, i - 1) && body[i] / O[i] * 100 >= KP_RULE.engPct;
      if (big && C[i - 1] < O[i - 1] && C[i] > O[i] && O[i] <= C[i - 1] && C[i] >= O[i - 1] && C[i - 1] < C[i - 6])
        cand.push({ k: '吞', dir: 1, desc: `長紅吞噬：紅 K 實體包住前一根黑 K（前 5 天下跌），量 ${vr.toFixed(1)} 倍` });
      else if (big && C[i - 1] > O[i - 1] && C[i] < O[i] && O[i] >= C[i - 1] && C[i] <= O[i - 1] && C[i - 1] > C[i - 6])
        cand.push({ k: '吞', dir: -1, desc: `長黑吞噬：黑 K 實體包住前一根紅 K（前 5 天上漲），量 ${vr.toFixed(1)} 倍` });
    }
    // 4. 量價背離（只做「價創新高、量縮」；底部量縮容易誤判，不做）
    {
      let mx = -Infinity; for (let j = i - KP_RULE.divN + 1; j < i; j++) if (C[j] > mx) mx = C[j];
      const v5 = avg(V, i - 4, i), v20 = avg(V, i - 24, i - 5);
      if (C[i] >= mx && v20 > 0 && v5 < KP_RULE.divVol * v20 && !(lastSig['背'] >= i - 10))
        cand.push({ k: '背', dir: 0, desc: `量價背離：收盤創 30 日新高，但近 5 日均量只有之前的 ${(v5 / v20 * 100).toFixed(0)}%（價漲量縮）` });
    }
    if (!cand.length) continue;
    cand.sort((a, b) => KP_PRI[b.k] - KP_PRI[a.k]);
    const c = cand[0];
    cand.forEach(x => { lastSig[x.k] = i; });
    // 3 根內同型態同方向只留最新一個
    for (let j = out.length - 1; j >= 0 && out[j].i >= i - 3; j--) if (out[j].k === c.k && out[j].dir === c.dir) out.splice(j, 1);
    const st = kpStat(c.k, c.dir);
    out.push({ i, time: d, k: c.k, dir: c.dir, desc: st ? `${c.desc}｜${st}` : c.desc });
  }
  const res = out.slice(-KP_RULE.max);
  res.reason = '';
  return res;
}

// ---- 歷史回測統計（2026-12-10，v122；許願池「型態的吞、突幫我回測」）----
// mk/pat_stats.json ← Agent backtest/pattern_stats.py（手動重跑；同 signal_stats 方法：2016 起前 350 大、隔天收盤進場、
// 跟同一天成交額相近的股票比、多方扣 0.47% 成本；門檻事先定好，不准回頭調）。12/10 結果：5 種型態＋3 個組合都沒有統計優勢。
let PatS = null, patsP = null;
const KP_KEY = { '缺1': 'gapUp', '缺-1': 'gapDn', '突1': 'brkUp', '破-1': 'brkDn', '吞1': 'engUp', '吞-1': 'engDn', '背0': 'divTop' };
function kpStatsLoad() {
  if (!patsP && typeof Mk !== 'undefined') patsP = Mk.load('pat_stats').then(d => {
    PatS = d;
    try { if (typeof klineOpts !== 'undefined' && klineOpts.showPat && typeof redrawKline === 'function') redrawKline(true); } catch (e) {}
    return d;
  }).catch(() => { patsP = null; return null; });
  return patsP;
}
function kpYears() { return PatS ? Math.round((Date.parse(PatS.to) - Date.parse(PatS.from)) / 3.156e10) : 0; }
function kpStat(k, dir) {
  if (!PatS) { kpStatsLoad(); return ''; }
  const r = PatS.sigs && PatS.sigs[KP_KEY[k + dir]];
  if (!r) return '';
  const good = r.kind === 'good', s20 = r['20'] || {}, s5 = r['5'] || {};
  const sg = x => x == null ? '—' : `${x > 0 ? '+' : ''}${x}%`;
  const v20 = good ? s20.net : s20.ex, v5 = good ? s5.net : s5.ex;
  return `回測 ${kpYears()} 年 ${Number(s20.n || 0).toLocaleString('zh-TW')} 次：之後 5 天比同類股 ${sg(v5)}、20 天 ${sg(v20)}（${good ? '已扣成本' : '未扣成本'}）→ ${r.ok || r.ok5 ? '有統計支持' : '沒有統計優勢'}`;
}
function kpLegendNote() {
  if (!PatS) { kpStatsLoad(); return '回測載入中'; }
  const ks = Object.values(KP_KEY), okN = ks.filter(k => PatS.sigs[k] && (PatS.sigs[k].ok || PatS.sigs[k].ok5)).length;
  return okN ? `已回測 ${kpYears()} 年：${okN} 種有統計支持（長按看）` : `已回測 ${kpYears()} 年：都沒有統計優勢，只描述 K 棒長相，不是買賣訊號`;
}

function kpMarkers(list) {
  return list.map(p => ({ time: p.time, position: p.dir > 0 ? 'belowBar' : 'aboveBar', shape: p.dir > 0 ? 'arrowUp' : p.dir < 0 ? 'arrowDown' : 'circle',
    color: '#ffd166', text: p.k, size: 1 }));
}
