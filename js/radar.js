// 首頁 🎯「權證分點雷達」：全市場哪幾檔股票最近有分點在收它的認購權證（2026-10-09）。
// 資料：wb/radar.json（權證超跌反彈/export_app.py 每天全市場掃描後產生，約 20:10 更新）。
// 每列＝「股票 × 分點」，依期間內認購權證淨買超金額排序；點一列 → 打開個股頁的「分點 › 權證分點」。
const Radar = { n: Number(localStorage.getItem('rd_n') || 5), steadyOnly: localStorage.getItem('rd_steady') === '1',
  noHq: localStorage.getItem('rd_nohq') === '1', noFlip: localStorage.getItem('rd_noflip') === '1', turnOnly: localStorage.getItem('rd_turn') === '1', data: null, at: 0 };

// 分點類型標籤（權證超跌反彈/branch_profile.py：大買後 2 天內倒貨率 ≥60% 隔日沖、≤30% 波段）
function branchTypeTag(r) {
  if (!r.t) return '';
  const color = r.t === '隔日沖' ? 'var(--accent)' : r.t === '波段' ? '#7AA2F7' : 'var(--t3)';  // 不用紅綠：紅綠只留給漲跌、買賣超
  return ` <span class="bt" style="color:${color}" title="大買後 2 天內倒貨率 ${Math.round((r.fr || 0) * 100)}%">${r.t}</span>`;
}

async function radarFetch() {
  if (Radar.data && Date.now() - Radar.at < 6e5) return Radar.data;
  const d = await fetchJsonRetry('wb/radar.json');
  if (!d) throw new Error('還沒有雷達資料（等今晚全市場掃描跑完）');
  Radar.data = d;
  Radar.at = Date.now();
  return Radar.data;
}

// 「持續買進」：期間內淨買認購的天數夠多、賣的天數不到買的 1/3
function radarSteady(r, eff) {
  return eff >= 2 && r.bd >= Math.max(2, Math.ceil(eff * 0.4)) && r.sd * 3 <= r.bd;
}

function paintRadarBars() {
  $$('#rd-range .range-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.n) === Radar.n));
  $('#rd-steady').classList.toggle('active', Radar.steadyOnly);
  $('#rd-nohq').classList.toggle('active', Radar.noHq);
  $('#rd-noflip').classList.toggle('active', Radar.noFlip);
  $('#rd-turn').classList.toggle('active', Radar.turnOnly);
}

// 轉賣出清單：每列＝「股票 × 分點」，依這波淨賣出金額排序
function paintRadarTurn(d, box, sum, watched) {
  let rows = d.turn || [];
  if (Radar.noHq) rows = rows.filter(r => !r.hq);
  if (Radar.noFlip) rows = rows.filter(r => r.t !== '隔日沖');
  rows = rows.slice().sort((a, b) => (watched.has(b.id) ? 1 : 0) - (watched.has(a.id) ? 1 : 0) || b.sold - a.sold);
  rdSum(sum, d, rows.length, '最近轉賣', 80);
  if (!rows.length) { box.innerHTML = '<div class="empty-hint">最新一天沒有「先前買、現在賣」的分點</div>'; return; }
  const list = rows.slice(0, 80), mx = Math.max(...list.map(r => r.sold), 1);
  box.innerHTML = list.map((r, i) => rdRow(r, i, watched, `−${rdWan(r.sold)}`, 'down', r.sold / mx,
    `<span>${r.pct > 1 ? '賣超過先前買的' : `賣掉約 ${Math.round(r.pct * 100)}%`}${r.sdn > 1 ? `・連賣 ${r.sdn} 天` : ''}</span>`)).join('');
  box.querySelectorAll('.rd-row').forEach(el => el.addEventListener('click', () => {
    const r = rows[Number(el.dataset.i)];
    radarOpenStock(r.id, r.name);
  }));
}

// ---- 一列：股名 ★｜分點＋類型｜金額＋長條｜買賣天數點點（2026-12-31，v154）
const rdWan = v => v >= 1e8 ? `${numFmt(v / 1e8, 2)} 億` : `${numFmt(Math.round(v / 1e4))} 萬`;
const rdRow = (r, i, w, amt, cls, p, foot) => `<div class="rd-row" data-i="${i}">
    <div><b>${mkEsc(r.name || r.id)}</b>${w.has(r.id) ? '<i class="st">★</i>' : ''}<span>${mkEsc(r.b)}${r.hq ? '<small>總公司</small>' : ''}${branchTypeTag(r)}</span></div>
    <div><b class="${cls}">${amt}</b><span class="rd-bar"><i class="${cls}" style="width:${Math.max(2, p * 100).toFixed(1)}%"></i></span></div>
    <div class="f">${foot}</div></div>`;
const RD_INFO = `每天收盤後，掃描全市場成交 30 萬以上的權證，看「哪家分點在買哪檔股票的看漲權證（認購）」。金額＝買進減賣出。<br><br>
  <b>點點</b>：紅＝有買的天數、綠＝有賣的天數、灰＝沒有動作（不照日期排）。<br>
  <b>隔日沖</b>：這家分點以前大買後，兩天內常常就賣掉（六成以上）。<br><b>波段</b>：以前很少馬上賣掉（三成以下）。沒寫＝紀錄還不夠。<br>
  <b>持續買進</b>：這段期間有四成以上的日子在買，賣的天數不到買的三分之一。<br><b>轉賣出</b>：前面買超過 30 萬，最新一天變成賣的。<br>
  <b>總公司</b>：常常是券商自己的部位。發行權證的券商自己的席位已經拿掉。<br><br>只是整理公開資料，不是買賣建議。`;
// 資料日；比最新交易日舊就變黃字（2026-12-31：來源換網址，停了兩天，畫面卻完全看不出來）
function rdSum(el, d, n, txt, top = 60) {
  // 當天的要晚上 9 點左右才掃完，之前停在「上一個交易日」是正常的；更舊就是有問題
  const late = () => { const t = wlMk('inst'), a = t && t.days; if (!a || !a.length) return false; const k = a.length - 1, wait = a[k] === twDateStr() && new Date().getHours() < 21; return d.days[0] < a[wait ? k - 1 : k]; };
  const draw = () => { el.innerHTML = `<span>${n > top ? `前 ${top} 筆` : `${n} 筆`}・${txt}</span><span class="${late() ? 'late' : ''}">${late() ? '還停在 ' : '資料 '}${mdTxt(d.days[0])}</span>${infoBtn('權證分點雷達', RD_INFO)}`; };
  draw();
  if (!wlMk('inst')) Mk.load('inst').then(() => { if (el.isConnected) draw(); }).catch(() => {});
}

async function openRadar() {
  showScreen('screen-radar');
  paintRadarBars();
  const box = $('#rd-list');
  const sum = $('#rd-summary');
  if (!Radar.data) box.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const d = await radarFetch();
    const eff = Math.min(Radar.n, d.days.length);
    let rows = d.win[String(Radar.n)] || [];
    if (Radar.noHq) rows = rows.filter(r => !r.hq);
    if (Radar.noFlip) rows = rows.filter(r => r.t !== '隔日沖');
    if (Radar.steadyOnly) rows = rows.filter(r => radarSteady(r, eff));
    const watched = new Set(getWatchlist().map(s => s.stock_id));
    if (Radar.turnOnly) { paintRadarTurn(d, box, sum, watched); return; }
    const turned = {};
    (d.turn || []).forEach(r => { turned[r.id + '|' + r.b] = r; });
    rdSum(sum, d, rows.length, `近 ${eff} 個交易日${d.days.length < Radar.n ? '（資料還不夠多天）' : ''}`, 60);
    if (!rows.length) {
      box.innerHTML = `<div class="empty-hint">${Radar.steadyOnly ? '這段期間沒有一直在買的分點' : '沒有符合的分點'}</div>`;
      return;
    }
    const list = rows.slice(0, 60), mx = Math.max(...list.map(r => r.call), 1);
    box.innerHTML = list.map((r, i) => {
      const tn = turned[r.id + '|' + r.b];
      const tag = tn ? `<span class="down">最新一天轉賣 ${rdWan(tn.sold)}</span>` : radarSteady(r, eff) ? '<em>持續買進</em>' : r.put >= 5000 ? `<span class="down">也買看跌 ${rdWan(r.put)}</span>` : '';
      return rdRow(r, i, watched, `+${rdWan(r.call)}`, 'up', r.call / mx, `${eff > 1 ? vzDots(r.bd, r.sd, eff) : ''}${tag}`);
    }).join('');
    box.querySelectorAll('.rd-row').forEach(el => el.addEventListener('click', () => {
      const r = rows[Number(el.dataset.i)];
      radarOpenStock(r.id, r.name);
    }));
  } catch (e) {
    box.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

// 打開個股頁並直接切到「分點 › 權證分點」；記住是從雷達來的 → 個股頁按返回回到雷達（同一個捲動位置）
function radarOpenStock(id, name) {
  const sc = $('#screen-radar .pf-scroll');
  Radar.scroll = sc ? sc.scrollTop : 0;
  if (/^IX/.test(id)) { openIndex('tse'); Radar.fromIx = true; return; }  // 臺股指數權證：沒有個股頁，看大盤；返回要回雷達
  Radar.fromRadar = true;
  branchMode = 'warrant';
  localStorage.setItem('branch_mode', 'warrant');
  paintBranchMode();
  branchPeriod = { 1: 1, 5: 2, 10: 3, 20: 4 }[Radar.n] || 2;  // 個股頁期間跟雷達一致
  $$('#branch-range .range-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.period) === branchPeriod));
  openStock({ stock_id: id, stock_name: name || id });
  setTimeout(() => { const t = document.querySelector('.tab-btn[data-tab="branch"]'); if (t) t.click(); }, 50);
}

$('#btn-ix-back').addEventListener('click', async e => {
  if (!Radar.fromIx) return;
  e.stopImmediatePropagation();
  Radar.fromIx = false; clearInterval(Ix.timer);
  await openRadar();
  $('#screen-radar .pf-scroll').scrollTop = Radar.scroll || 0;
}, true);
{ const orig = showScreen; showScreen = id => { if (id !== 'screen-index') Radar.fromIx = false; orig(id); }; }  // eslint-disable-line no-global-assign
$('#btn-radar').addEventListener('click', () => { Radar.scroll = 0; openRadar(); });
$('#btn-rd-back').addEventListener('click', () => { Radar.fromRadar = false; goHome(); });
// 個股頁的返回鍵（app.js 綁 goHome）：從雷達來的就攔下來改回雷達。用 capture 階段，先於 app.js 的處理。
$('#btn-back').addEventListener('click', async e => {
  if (!Radar.fromRadar) return;
  e.stopImmediatePropagation();
  Radar.fromRadar = false;
  stopRtTimer();
  await openRadar();
  const sc = $('#screen-radar .pf-scroll');
  if (sc) sc.scrollTop = Radar.scroll || 0;
}, true);
$$('#rd-range .range-btn').forEach(b => b.addEventListener('click', () => {
  Radar.n = Number(b.dataset.n);
  localStorage.setItem('rd_n', Radar.n);
  openRadar();
}));
$('#rd-steady').addEventListener('click', () => {
  Radar.steadyOnly = !Radar.steadyOnly;
  localStorage.setItem('rd_steady', Radar.steadyOnly ? '1' : '0');
  openRadar();
});
$('#rd-noflip').addEventListener('click', () => {
  Radar.noFlip = !Radar.noFlip;
  localStorage.setItem('rd_noflip', Radar.noFlip ? '1' : '0');
  openRadar();
});
$('#rd-turn').addEventListener('click', () => {
  Radar.turnOnly = !Radar.turnOnly;
  localStorage.setItem('rd_turn', Radar.turnOnly ? '1' : '0');
  openRadar();
});
$('#rd-nohq').addEventListener('click', () => {
  Radar.noHq = !Radar.noHq;
  localStorage.setItem('rd_nohq', Radar.noHq ? '1' : '0');
  openRadar();
});
