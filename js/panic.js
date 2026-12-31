// 極端行情選股（2026-11-22）：研究結果＋今天全市場符合「恐慌組合」的股票。
// 研究：Agent backtest/panic_study.py → mk/panic_study.json（2018 起盤勢溫度 <20 的恐慌日，24 個因子交叉比較）。
// 今天的清單：用手機上已有的全市場檔即時算（day.json 20 日漲跌、scores.json 營收創新高／轉折、inst.json 投信 20 日、temp.json）。
// 組合＝跌深 20 日、營收創新高、營收轉折、投信 20 日「沒有大買」四項，在成交金額前 350 大裡的排名百分位平均（同研究）。
const Panic = { sort: 'combo' };

async function openPanic() {
  showScreen('screen-panic');
  const box = $('#panic-body');
  box.innerHTML = '<div class="loading">載入中…</div>';
  try {
    const [st, sc, inst, tp, day] = await Promise.all([Mk.load('panic_study'), Mk.load('scores'), Mk.load('inst'), Mk.load('temp').catch(() => null), Mk.dayMap()]);
    const L = inst.days.length;
    // 股票池＝評分檔（成交金額前 350 大普通股）
    const pool = Object.entries(sc.items).filter(([id]) => day.has(id)).map(([id, it]) => {
      const d = day.get(id);
      const t = inst.s[id] ? inst.s[id][1] : null;
      let t20 = null;
      if (t && d.money20 && d.close) { let s = 0; for (let i = Math.max(0, L - 20); i < L; i++) s += t[i] || 0; t20 = s / (d.money20 * 1e3 / d.close * 20); }  // 投信 20 日淨買 ÷ 20 日成交張數
      return { id, name: d.name, d, drop: d.pct20 == null ? null : -d.pct20, revHi: it[2], revTurn: it[3], t20, score: it[0] };
    });
    const rank = key => { const v = pool.filter(x => x[key] != null).sort((a, b) => a[key] - b[key]); for (let i = 0; i < v.length;) { let j = i; while (j < v.length && v[j][key] === v[i][key]) j++; const q = (i + 1 + j) / 2 / v.length; for (; i < j; i++) v[i]['r_' + key] = q; } };   // 同分給平均名次，跟研究那邊的 rank(pct=True) 一致（2026-12-31 修：原本同分會照代號先後排出高低）
    ['drop', 'revHi', 'revTurn', 't20'].forEach(rank);
    pool.forEach(x => {
      const parts = [x.r_drop, x.r_revHi, x.r_revTurn, x.r_t20 != null ? 1 - x.r_t20 : null].filter(v => v != null);
      x.combo = parts.length >= 3 ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length * 100) : null;
    });
    const rows = pool.filter(x => x.combo != null).sort((a, b) => b.combo - a.combo);
    const top = rows.slice(0, 30), bottom = rows.slice(-10).reverse();
    const m = tp && tp.mkt;
    const combo = st.factors.find(f => f.name === '恐慌組合') || {};
    const pct = v => v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;
    const fRows = st.factors.filter(f => f.name !== '恐慌組合').slice(0, 24);
    const hot = m && m.temp < 20, mxE = 5;   // 刻度固定 0～5%，1.8% 不要畫成滿條
    const item = x => `<div class="rk-row pn-r" data-id="${x.id}">
        <div class="pn-s"><b>${x.combo}</b>${vzTrack(x.combo / 100, { fill: true })}</div>
        <div class="pn-n"><b>${mkEsc(x.name)}</b><small>${x.id}</small><span>一個月${x.d.pct20 == null ? ' —' : x.d.pct20 < 0 ? `跌 ${Math.abs(x.d.pct20).toFixed(0)}%` : `漲 ${x.d.pct20.toFixed(0)}%`}${x.revHi >= 80 ? '・營收近高點' : x.revTurn >= 80 ? '・營收轉好' : ''}</span></div>
        <div class="pn-v"><b>${pxFmt(x.d.close)}</b><span class="${signClass(x.d.pct)}">${pctFmt(x.d.pct)}</span></div></div>`;
    const bar = (k, v) => `<p><span>${k}</span><u><i class="g" style="width:0"></i><i style="width:${Math.max(2, (v || 0) / mxE * 100).toFixed(0)}%"></i></u><b>多 ${v == null ? '—' : v.toFixed(1)}%</b></p>`;
    const info = `${st.from.slice(0, 4)}～${st.to.slice(0, 4)} 年，盤勢溫度低於 20 的恐慌日裡，每 10 個交易日取一天，共 ${st.panicN} 天。<br><br>
      <b>分數</b>＝四件事在成交最大的 350 檔裡排名的平均：這一個月跌得深、營收創新高、營收由壞轉好、投信沒有大買。<br><br>
      分數最高的前 20% 當一組，之後 20 天平均比全部多 ${pct(combo.ex20)}（t ${combo.t20 ?? '—'}），60 天多 ${pct(combo.ex60)}（t ${combo.t60 ?? '—'}）；t 大於 2 才算有統計意義。<br><br>
      但這一組裡，贏過平均的只有 ${combo.hit20 ?? '—'}%，好成績來自少數大漲的股票，<b>單一檔不一定會漲</b>。大約只有 30 次恐慌，樣本不多；這四件事也是看過同一段歷史才挑出來的，數字會偏好看。這是歷史統計，不是買賣建議。`;
    box.innerHTML = `
      <div class="vz-card pn-top">${vzGauge(m && m.temp, { tick: 20, label: '盤勢溫度' })}<div><b>${!m ? '沒有溫度資料' : hot ? '現在是恐慌期' : '現在不是恐慌期'}</b><span>溫度低於 20 才算（白色刻度）${hot ? '' : '，名單先參考就好'}</span></div></div>
      <div class="section-label"><span>大跌時，什麼股票後來比較好${infoBtn('這個研究怎麼做的', info)}</span></div>
      <div class="vz-card"><p class="pn-say">跌得深、但營收還在成長的</p><div class="pn-b">${bar('20 天後', combo.ex20)}${bar('60 天後', combo.ex60)}</div>
        <p class="pn-w">跟全部股票的平均比，${st.panicN} 個恐慌日。單看一檔，只有 ${combo.hit20 ?? '—'}% 贏過平均，不是買賣建議。</p></div>
      <details class="ix-more"><summary>${fRows.length} 個條件的比較</summary>
        ${[['有幫助', f => f.t20 >= 2], ['看不出來', f => !(f.t20 >= 2) && !(f.t20 <= -2)], ['反而比較差', f => f.t20 <= -2]].map(([h, ok]) => `<h4 class="pn-h">${h}</h4>${fRows.filter(ok).map(f => `<p class="pn-f"><span>${f.name}</span><u><i class="${f.t20 < 0 ? 'n' : ''} ${Math.abs(f.t20) >= 2 ? 'on' : ''}" style="width:${Math.min(50, Math.abs(f.t20 || 0) * 10).toFixed(0)}%"></i></u><b>${f.t20 ?? '—'}</b></p>`).join('')}`).join('')}
        <p class="hint pad">條越長越可靠${infoBtn('數字是什麼', '每個條件各挑最好的前 20%，看恐慌日之後 20 天有沒有贏過平均。<br><br>數字是 t 值：大於 2＝有幫助、小於 −2＝反而比較差，中間＝可能只是運氣。<br><br>一次測很多條件，難免有幾個剛好過關，所以只能參考。')}</p>
      </details>
      <div class="section-label"><span>今天分數最高</span><small>${mdTxt((await Mk.load('day')).date)}</small></div>
      <div class="pn-list">${top.slice(0, 10).map(item).join('')}</div>
      <details class="ix-more pn-m"><summary>第 11～30 名</summary><div class="pn-list">${top.slice(10).map(item).join('')}</div></details>
      <details class="ix-more pn-m"><summary>分數最低 10 檔</summary><div class="pn-list">${bottom.map(item).join('')}</div></details>`;
    box.querySelectorAll('.rk-row[data-id]').forEach(el => el.addEventListener('click', () => {
      navStocks = rows.map(x => ({ stock_id: x.id, stock_name: x.name }));
      openStock({ stock_id: el.dataset.id, stock_name: (day.get(el.dataset.id) || {}).name });
    }));
  } catch (e) {
    box.innerHTML = `<div class="error-msg can-retry">載入失敗：${errText(e)}</div>`;
  }
}

$('#btn-panic-back').addEventListener('click', () => goHome());
