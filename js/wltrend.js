// 自選清單 1日／5日／20日 法人趨勢格（2026-12-13，前端 v127；許願池 change「頁面換成圖2、空格塞 1/5/20 日趨勢買賣」）
// 口徑（寫死不調，要改就改 WLT_VER 並記在 CLAUDE.md）：
//   最近 N 個交易日「外資＋投信」買賣超合計（張，不含自營：自營多是避險、權證，雜訊大）
//   ÷（20 日均量 × N）。20 日均量＝day.json money20（百萬）×1000 ÷ 收盤（張）。
//   門檻用 12/11 全市場 4 碼股分布定（中立約一半、大買／大賣各約 6～7%）：
//     1日 小 ≥8%、大 ≥25%；5日 小 ≥4%、大 ≥12%；20日 小 ≥3%、大 ≥10%；|合計| <30 張一律中立。
//   資料是收盤後的 mk/inst.json（近 40 天），盤中不會變。只描述法人買賣力道，不是買賣建議。
// 不想看：localStorage.wlt_off='1'。
const WLT_VER = 1;
const WLT_RULE = [
  { n: 1, small: 8, big: 25 },
  { n: 5, small: 4, big: 12 },
  { n: 20, small: 3, big: 10 },
];
const WLT_MIN_LOTS = 30;
let wltCache = null; // { key, map: Map(id -> [{lv, sum, pct}×3]) , date }

function wltCalc(inst, day, id) {
  // ETF（00 開頭，申購贖回會讓法人張數暴增）、DR（91 開頭）不判斷
  if (/^(00|91)/.test(id)) return null;
  const I = inst.s[id];
  if (!I) return null;
  const d = day.get(id);
  const avg = d && d.money20 && d.close ? d.money20 * 1000 / d.close : 0;
  if (!(avg > 0)) return null;
  const L = inst.days.length;
  // 這檔完全沒資料（例如剛上市）就不畫
  if (I[0].length < L || I[1].length < L) return null;
  if (I[0][L - 1] == null && I[1][L - 1] == null) return null;
  return WLT_RULE.map(R => {
    if (L < R.n) return null;
    for (let i = L - R.n; i < L; i++) if (I[0][i] == null && I[1][i] == null) return null;
    let sum = 0;
    for (let i = L - R.n; i < L; i++) sum += (I[0][i] || 0) + (I[1][i] || 0);
    const pct = avg > 0 ? sum / (avg * R.n) * 100 : null;
    let lv = 0;
    if (pct != null && Math.abs(sum) >= WLT_MIN_LOTS) {
      const a = Math.abs(pct);
      lv = a >= R.big ? 2 : a >= R.small ? 1 : 0;
      if (sum < 0) lv = -lv;
    }
    return { lv, sum, pct };
  });
}

const WLT_TXT = { 2: ['大', '買', 'up big'], 1: ['小', '買', 'up'], 0: ['·', '', 'mid'], '-1': ['小', '賣', 'down'], '-2': ['大', '賣', 'down big'] };

function wltBox(r, n) {
  if (!r) return `<span class="wlt-box na">—</span>`;
  const t = WLT_TXT[r.lv];
  const tip = `${n}日 外資＋投信 ${r.sum > 0 ? '+' : ''}${numFmt(Math.round(r.sum))} 張${r.pct != null ? `（約均量 ${r.pct > 0 ? '+' : ''}${r.pct.toFixed(1)}%）` : ''}`;
  return `<span class="wlt-box ${t[2]}" title="${tip}" role="img" aria-label="${n}日${r.lv ? t[0] + t[1] : '差不多'}"><i></i></span>`;
}

async function wlPaintTrend() {
  const head = $('#wl-head');
  const items = $$('#watchlist .wl-item');
  const off = (() => { try { return localStorage.getItem('wlt_off') === '1'; } catch (e) { return false; } })();
  document.body.classList.toggle('wlt-off', off);
  if (head) head.hidden = !items.length;  // 表頭還有排序，關掉小格子時也要留著
  if (off || !items.length) return;
  let inst, day;
  try { inst = await Mk.load('inst'); day = await Mk.dayMap(); } catch (e) { return; }
  const key = inst.updated + '|' + (inst.days || []).length;
  if (!wltCache || wltCache.key !== key) wltCache = { key, map: new Map(), date: (inst.days || [])[inst.days.length - 1] || '' };
  for (const el of $$('#watchlist .wl-item')) {
    const id = el.dataset.id;
    let box = el.querySelector('.wl-trend');
    if (!box) {
      box = document.createElement('div');
      box.className = 'wl-trend';
      const right = el.querySelector('.wl-right');
      el.insertBefore(box, right);
    }
    if (!wltCache.map.has(id)) wltCache.map.set(id, wltCalc(inst, day, id));
    const res = wltCache.map.get(id);
    const html = res ? res.map((r, j) => wltBox(r, WLT_RULE[j].n)).join('') : WLT_RULE.map(() => `<span class="wlt-box na">—</span>`).join('');
    if (box.innerHTML !== html) box.innerHTML = html;
  }
}

// 點表頭「1日 5日 20日」看口徑說明，順便說明清單上其他標籤
document.addEventListener('click', ev => {
  if (!ev.target.closest('#wl-head-help')) return;
  showModal(`<div class="modal-title">1日／5日／20日 長條</div>
    <p class="md-p">最近 1、5、20 個交易日，<b>外資＋投信</b>合起來買超還是賣超，跟這檔平常的成交量比。往上紅＝買，往下綠＝賣，越長越多；「—」＝不判斷（ETF 等）。</p>
    <div class="md-legend"><span><b class="wlt-box up big"><i></i></b>大買</span><span><b class="wlt-box up"><i></i></b>小買</span><span><b class="wlt-box mid"><i></i></b>差不多</span><span><b class="wlt-box down"><i></i></b>小賣</span><span><b class="wlt-box down big"><i></i></b>大賣</span></div>
    <div class="sh-g">其他標籤</div>
    <div class="wl-lgd">
      <b class="gold">77</b><span>評分，0～100。成交值前 350 大裡的排名，不是推薦</span>
      <span class="nf-tag info">1/5除息</span><span>10 天內要除權息</span>
      <span class="nf-tag bad">處置</span><span>被限制交易，撮合變慢</span>
      <span class="nf-tag warn">注意</span><span>交易所公布，近期漲跌或成交量比較大</span>
      <span class="wl-turn">投信轉買</span><span>投信前 3 天都賣，最新一天轉成買（外資看前 5 天）</span>
      <i class="wl-pinbar"></i><span>左邊有金線＝釘選，永遠在最上面</span>
      <span class="wl-live warn">量增</span><span>盤中成交值是平常的 2.5 倍以上</span>
    </div>
    <details class="md-more"><summary>長條怎麼算的</summary>
      <p class="md-p">買賣超張數 ÷（近 20 日平均成交量 × 天數）：<br>1日：8% 以上小買、25% 以上大買<br>5日：4% 以上小買、12% 以上大買<br>20日：3% 以上小買、10% 以上大買<br>賣的方向相同；合計不到 30 張算中立。</p>
      <p class="md-p">不含自營商（多是避險）。ETF、DR 不判斷，顯示「—」。投信調整 ETF 成分股時，可能出現假的大買或大賣。</p></details>
    <p class="hint">收盤後的資料，晚上更新，盤中不會變。只描述籌碼，不是買賣建議。</p>
    <button class="modal-btn" style="text-align:center;margin-top:12px" onclick="closeModal()">關閉</button>`);
});
