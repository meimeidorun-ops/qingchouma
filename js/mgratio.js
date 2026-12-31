// 融資維持率（2026-12-16，許願池「我想要看到融資維持率等等的資訊」）
// 資料：mk/mgr.json ← 台股AI盯盤Agent/margin_ratio.py（market_export 每次呼叫，內容沒變不重寫）
//   {d:融資資料日, ver, rule, k:{tse,otc}校正係數, mkt:{days, tse:[%], otc:[%]}, s:{代號:[維持率%, 推估成本, 追繳價低, 追繳價高, 融資張, 5日%, 20日%, 上櫃1]}}
// 個股：資券頁籤最上面收合卡 #mgr-box（只給區間，不給精確數字；不用紅綠，<140% 用橘色）。
// 大盤：大盤頁「融資融券」圖上方收合 #ix-mgr（數字＋近半年小走勢圖，130%／160% 參考線）。
// 只描述，不是買賣訊號；量化、籌碼專家定的規則寫死在 Agent RULE（要改就升 ver）。
const MGR_BANDS = [[130, '低於追繳線', '<130%', 'mgr-hot'], [140, '接近追繳線', '130～140%', 'mgr-warm'], [167, '普通', '140～167%', ''], [Infinity, '寬鬆', '≥167%', '']];
function mgrBand(v) { for (const b of MGR_BANDS) if (v < b[0]) return b; return MGR_BANDS[3]; }
const mgrMD = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '';
const mgrPct = v => v == null ? '—' : (v > 0 ? '+' : '') + v + '%';
function mgrBindToggle(el, key) { el.addEventListener('toggle', () => localStorage.setItem(key, el.open ? '1' : '0')); }
function mgrStale(d) { return d && (Date.now() - new Date(d + 'T21:00:00+08:00').getTime()) > 5 * 864e5; }

async function mgrPaintStock(stock, tk) {
  const pane = $('#pane-margin');
  if (!pane) return;
  let box = $('#mgr-box');
  if (!box) {
    box = document.createElement('details'); box.id = 'mgr-box'; $('#margin-ans').after(box); mgrBindToggle(box, 'mgr_open');
    if (localStorage.getItem('mgr_open') === '1') box.open = true;
  }
  // 先占一行，資料到了才換字（原本晚出現，會把下面的圖往下推）；ETF 沒有估算 → 不顯示
  box.hidden = !/^[1-9]\d{3}$/.test(stock.stock_id);
  box.innerHTML = '<summary>融資維持率 <span class="mgr-dim">載入中…</span></summary>';
  let m;
  try { m = await Mk.load('mgr'); } catch (e) {
    if (!tabLive('margin', tk, stock)) return;
    box.innerHTML = '<summary>融資維持率 <span class="mgr-dim">這次沒抓到　點這裡重試</span></summary>';
    box.firstChild.onclick = ev => { ev.preventDefault(); mgrPaintStock(stock, tk); };
    return;
  }
  if (!tabLive('margin', tk, stock) || !m || !m.s) return;
  const r = m.s[stock.stock_id];
  if (!r) { box.hidden = true; return; } // 沒有融資（ETF、不能信用交易、或資料沒有這檔）→ 不顯示
  let [mr, cost, lo, hi, lots, c5, c20, isOtc] = r;
  const mk = isOtc ? 'otc' : 'tse', ser = (m.mkt && m.mkt[mk]) || [];
  const mkt = ser.length ? ser[ser.length - 1] : null;
  const ratio = (m.rule && m.rule.ratio && m.rule.ratio[mk]) || (isOtc ? 0.5 : 0.6);
  const stale = mgrStale(m.d) ? '<span class="mgr-stale">（舊資料）</span>' : '';
  let sum, body;
  if (mr == null) {
    sum = `融資維持率 <span class="mgr-dim">無法估</span>・融資 ${numFmt(lots)} 張`;
    body = `<div>融資餘額 <b>${numFmt(lots)}</b> 張（5 日 ${mgrPct(c5)}、20 日 ${mgrPct(c20)}）</div>
      <div class="mgr-dim">融資少於 ${m.rule ? m.rule.minLots : 500} 張，或大部分是一年多前買的（成本不明），不推估。</div>`;
  } else {
    // 融資資料常比股價晚一天：等級用最新收盤重算，不然會寫「普通」但現價已經在追繳區（2026-12-31 修）
    const dm = await Mk.dayMap().catch(() => null), px = dm && dm.get(stock.stock_id) && dm.get(stock.stock_id).close;
    if (!tabLive('margin', tk, stock)) return;
    const live = px && cost ? px / (cost * ratio) * 100 : null;
    if (live && Math.abs(live / mr - 1) < 0.25) mr = live;
    const b = mgrBand(mr);
    sum = `融資維持率 <b class="${b[3]}">${b[1]}</b>・追繳約 ${numFmt(lo)}～${numFmt(hi)}`;
    const V = [lo, hi, cost, px].filter(v => v > 0), a = Math.min(...V) * 0.94, z = Math.max(...V) * 1.06, at = v => ((v - a) / (z - a) * 100).toFixed(1);
    const lab = v => Math.max(9, Math.min(91, at(v)));
    body = `<div class="mgx" role="img" aria-label="現價 ${px || '—'}、融資平均成本約 ${cost}、追繳區 ${lo} 到 ${hi}">
        ${px ? `<p style="left:${lab(px)}%">現價 <b>${pxFmt(px)}</b></p>` : ''}
        <div><u style="left:${at(lo)}%;width:${(at(hi) - at(lo)).toFixed(1)}%"></u><s style="left:${at(cost)}%"></s>${px ? `<i style="left:${at(px)}%"></i>` : ''}</div>
        <p class="lo z" style="left:${Math.max(17, (+at(lo) + +at(hi)) / 2)}%">追繳區 ${numFmt(lo)}～${numFmt(hi)}</p><p class="lo" style="left:${lab(cost)}%">成本 ${numFmt(cost)}</p></div>
      <div class="mgr-3"><span>融資<b>${numFmt(lots)} 張</b></span><span>5 日<b>${mgrPct(c5)}</b></span><span>20 日<b>${mgrPct(c20)}</b></span>${mkt != null ? `<span>大盤維持率<b>${mkt}%</b></span>` : ''}</div>`;
  }
  box.innerHTML = `<summary>${sum}</summary><div class="mgr-body">${body}
    <div class="mgr-note">估算，不是買賣訊號・${mgrMD(m.d)}${stale}${infoBtn('融資維持率怎麼估的', `推估維持率在 <b>${mr == null ? '—' : mgrBand(mr)[2]}</b>（${mr == null ? '無法估' : mgrBand(mr)[1]}），融資 ${ratio * 10} 成。<br><br>用近一年每天的融資增減 × 收盤價，推出平均成本；看不到個人成本，一定有人比平均高或低。<br><br>低於 130% 會被追繳，約 2 個營業日沒補足才會斷頭；券商是整個帳戶合併計算。<br><br>處置股、除權息、減資時可能不準。資料每天約 21 點公布。`)}</div></div>`;
  box.hidden = false;
}

function mgrSpark(days, vals) {
  const pts = vals.map((v, i) => [i, v]).filter(p => p[1] != null);
  if (pts.length < 2) return '';
  const W = 320, H = 70, n = vals.length - 1 || 1;
  const lo = Math.min(125, ...pts.map(p => p[1])), hi = Math.max(175, ...pts.map(p => p[1]));
  const x = i => (i / n * (W - 4) + 2).toFixed(1), y = v => (H - 4 - (v - lo) / (hi - lo) * (H - 8)).toFixed(1);
  const ref = v => `<line x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 130 ? '#e8913a' : '#6e7681'}" stroke-dasharray="3 3" stroke-width="1"/><text x="2" y="${y(v) - 2}" text-anchor="start" font-size="11" fill="${v === 130 ? '#e8913a' : '#8b949e'}">${v}%</text>`;
  return `<svg class="mgr-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${ref(130)}${ref(160)}
    <polyline fill="none" stroke="#e6c35c" stroke-width="1.6" points="${pts.map(p => x(p[0]) + ',' + y(p[1])).join(' ')}"/></svg>
    <div class="mgr-axis"><span>${mgrMD(days[0])}</span><span>${mgrMD(days[days.length - 1])}</span></div>`;
}

async function mgrPaintIndex(tk) {
  const chart = $('#ix-margin-chart');
  if (!chart) return;
  let box = $('#ix-mgr');
  if (!box) {
    box = document.createElement('details'); box.id = 'ix-mgr'; box.className = 'mgr-ix';
    const legend = chart.previousElementSibling && chart.previousElementSibling.classList.contains('legend-row') ? chart.previousElementSibling : chart;
    legend.parentNode.insertBefore(box, legend); mgrBindToggle(box, 'ixmgr_open');
    if (localStorage.getItem('ixmgr_open') === '1') box.open = true;
  }
  box.hidden = true;
  let m;
  try { m = await Mk.load('mgr'); } catch (e) { return; }
  if (!tabLive('ix-chips', tk) || !m || !m.mkt) return;
  const mk = Ix.mkt === 'otc' ? 'otc' : 'tse', vals = m.mkt[mk] || [], days = m.mkt.days || [];
  let i = vals.length - 1; while (i >= 0 && vals[i] == null) i--;
  if (i < 0) return;
  const v = vals[i], ok = vals.filter(x => x != null), mn = Math.min(...ok), mx = Math.max(...ok);
  const st = Object.values(m.s || {}).filter(r => r[0] != null && (r[7] === 1) === (mk === 'otc'));
  const under = st.filter(r => r[0] < 130).length;
  box.innerHTML = `<summary>大盤融資維持率 <b class="${v < 140 ? 'mgr-warm' : ''}">${v}%</b>（${mgrMD(days[i])}）${mgrStale(days[i]) ? '<span class="mgr-stale">舊資料</span>' : ''}</summary>
    <div class="mgr-body">${mgrSpark(days, vals)}
      <div>近 ${ok.length} 個交易日：最低 ${mn}%、最高 ${mx}%</div>
      ${st.length ? `<div>${mk === 'otc' ? '上櫃' : '上市'}個股推估低於 130% 的有 ${under} 檔（可推估 ${st.length} 檔）</div>` : ''}
      <div class="mgr-note">${mk === 'otc' ? '上櫃' : '上市'}全部融資股票（含 ETF）的「融資餘額市值 ÷ 官方融資金額」。大盤是平均，會掩蓋個股差異：大盤 150% 時仍可能有很多股票低於 130%。只描述，不是買賣訊號。</div></div>`;
  box.hidden = false;
}

(function () {
  if (typeof loadMargin === 'function') {
    const orig = loadMargin;
    loadMargin = function () {
      const stock = currentStock;
      const p = orig.apply(this, arguments);  // 同步部分已經拿了號碼牌
      mgrPaintStock(stock, tabSeq.margin).catch(() => {});
      return p;
    };
  }
  if (typeof ixDrawChips === 'function') {
    const orig2 = ixDrawChips;
    ixDrawChips = function () {
      const p = orig2.apply(this, arguments);
      mgrPaintIndex(tabSeq['ix-chips']).catch(() => {});
      return p;
    };
  }
})();
