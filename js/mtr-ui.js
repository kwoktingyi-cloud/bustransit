/* =========================================================================
   Bus Transit — js/mtr-ui.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L7323–L7852。
   載入順序 16/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：Part F 港鐵獨立抽屜控制、全彩揀站、實時班次、港鐵 Logo 地圖標記
   ========================================================================= */
/* ---------- Part F：港鐵獨立抽屜控制、全彩揀站、實時班次與 24x24px 港鐵 Logo 地圖標記 ---------- */

// ★ UI 改善：港鐵揀站器線路篩選（"" = 全部線）
var mtrPickerLineFilter = "";

// ★ Bug 1 修正（2026-12-11）：撳站要即刻見到班次
// mtrScheduleLoadToken：防舊載入覆蓋新選擇（自動揀最近站嗰次拉得慢過用戶手撳嗰次）
// mtrScrollToCardsAfterRender：揀站嗰次載入完成後自動捲去班次卡（唔係每 20 秒輪詢都捲）
// mtrSuppressSheetScheduleLoad：揀站嗰陣由 selectMtrStation 主導載入，setMtrSheetState 唔好重複拉多次
var mtrScheduleLoadToken = 0;
var mtrScrollToCardsAfterRender = false;
var mtrSuppressSheetScheduleLoad = false;

function scrollMtrCardsIntoViewIfRequested() {
  if (!mtrScrollToCardsAfterRender) return;
  mtrScrollToCardsAfterRender = false;
  const body = document.getElementById("mtr-sheet-body");
  const cont = document.getElementById("mtrCardsContainer");
  if (!body || !cont) return;
  try { cont.scrollIntoView({ behavior: "smooth", block: "start" }); }
  catch (e) { try { body.scrollTop = cont.offsetTop; } catch (e2) {} }
}

function syncMtrBehindOffset() {
  const mtrSheet = document.getElementById("mtr-sheet");
  if (!mtrSheet || window.innerWidth >= 768) return;
  let behindFormula = "calc(100% - 122px)";
  if (currentSheetState === "collapsed") behindFormula = "calc(100% - 122px)";
  else if (currentSheetState === "peek") behindFormula = "calc(var(--peek-offset, calc(100% - 210px)) - 4px)";
  else if (currentSheetState === "half") behindFormula = "calc(28% - 4px)";
  else if (currentSheetState === "full") behindFormula = "calc(100% - 122px)";
  mtrSheet.style.setProperty("--mtr-behind-y", behindFormula);
}

const _origSetBottomSheetForMtr = setBottomSheetState;
setBottomSheetState = function (state) {
  _origSetBottomSheetForMtr(state);
  syncMtrBehindOffset();
  if (window.innerWidth < 768 && (state === "half" || state === "full") && mtrSheetState !== "behind") {
    setMtrSheetState("behind");
  }
};

function setMtrSheetState(state) {
  const mtrSheet = document.getElementById("mtr-sheet");
  const btnStep = document.getElementById("btnMtrSheetStep");
  const hint = document.getElementById("mtrSheetHint");
  if (!mtrSheet) return;

  mtrSheetState = state;
  mtrSheet.classList.remove("mtr-state-behind", "mtr-state-peek", "mtr-state-half", "mtr-state-full");
  mtrSheet.classList.add(`mtr-state-${state}`);

  if (state === "behind") {
    mtrSheet.classList.remove("mtr-active");
    clearMtrMapGraphics();
    if (mtrRefreshTimer) { clearInterval(mtrRefreshTimer); mtrRefreshTimer = null; }
    if (btnStep) btnStep.textContent = "拉起 ▲";
    if (hint) hint.textContent = mtrSelectedSta ? `${getMtrStationName(mtrSelectedSta)}站` : "向上拉查看港鐵";
    syncMtrBehindOffset();
  } else {
    mtrSheet.classList.add("mtr-active");
    if (btnStep) btnStep.textContent = state === "full" ? "半開 ▼" : "全開 ▲";
    if (hint) hint.textContent = mtrSelectedSta ? `${getMtrStationName(mtrSelectedSta)}站 · 實時班次` : "請揀選港鐵站";

    if (!mtrSelectedSta) {
      if (userLat != null && userLon != null) {
        selectMtrStation(findNearestMtrStaCode(userLat, userLon), true);
      } else {
        selectMtrStation("TAW", false);
        requestSmartGeolocation(pos => selectMtrStation(findNearestMtrStaCode(pos.coords.latitude, pos.coords.longitude), true));
      }
    } else if (mtrSuppressSheetScheduleLoad) {
      // ★ Bug 1 修正：揀站嗰陣由 selectMtrStation 主導載入，呢度唔重複拉多次
      mtrSuppressSheetScheduleLoad = false;
    } else {
      loadMtrStationSchedule(mtrSelectedSta);
      plotMtrStationAndWalkOnMap(mtrSelectedSta, false);
    }

    if (mtrRefreshTimer) clearInterval(mtrRefreshTimer);
    mtrRefreshTimer = setInterval(() => {
      if (mtrSheetState !== "behind" && mtrSelectedSta) loadMtrStationSchedule(mtrSelectedSta);
    }, 20000);
  }
}

function findNearestMtrStaCode(lat, lon) {
  let best = "TAW", minD = Infinity;
  Object.entries(MTR_STATIONS).forEach(([code, info]) => {
    const d = haversineDistanceMeters(lat, lon, info.lat, info.lon);
    if (d < minD) { minD = d; best = code; }
  });
  return best;
}

function updateMtrColorBtnUI() {
  const btn = document.getElementById("mtrStationColorBtn");
  const lbl = document.getElementById("mtrStationBtnLabel");
  const distSpan = document.getElementById("mtrStationBtnDist");
  if (!btn || !lbl || !distSpan) return;
  const code = mtrSelectedSta || "TAW";
  const info = MTR_STATIONS[code];
  btn.style.background = getStationLineBackgroundCSS(code);
  lbl.textContent = info ? `🚇 ${info.tc}站 · ${info.en}` : `🚇 ${code}站`;
  if (userLat != null && userLon != null && info) {
    const d = Math.round(haversineDistanceMeters(userLat, userLon, info.lat, info.lon));
    distSpan.textContent = `${d >= 1000 ? (d / 1000).toFixed(1) + "km" : d + "m"} ▼`;
  } else {
    distSpan.textContent = "揀站 ▼";
  }
}

function renderMtrColorStationPicker(filterKw = "") {
  const inner = document.getElementById("mtrColorStaListInner");
  if (!inner) return;
  const kw = filterKw.trim().toLowerCase();
  inner.innerHTML = "";

  // ★ UI 改善：線路篩選 chips（撳一條線就淨係睇嗰條線嘅站）
  const chipsWrap = document.createElement("div");
  chipsWrap.className = "mtr-line-filter-chips";
  chipsWrap.setAttribute("role", "group");
  chipsWrap.setAttribute("aria-label", "按港鐵線路篩選車站");
  const allChip = document.createElement("button");
  allChip.type = "button";
  allChip.className = "mtr-line-filter-chip" + (mtrPickerLineFilter === "" ? " active" : "");
  allChip.textContent = "全部線";
  allChip.onclick = () => { mtrPickerLineFilter = ""; renderMtrColorStationPicker(filterKw); };
  chipsWrap.appendChild(allChip);
  Object.entries(MTR_LINES).forEach(([lineCode, lineObj]) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "mtr-line-filter-chip" + (mtrPickerLineFilter === lineCode ? " active" : "");
    chip.style.borderColor = lineObj.color;
    chip.style.color = mtrPickerLineFilter === lineCode ? "#fff" : lineObj.color;
    if (mtrPickerLineFilter === lineCode) chip.style.background = lineObj.color;
    chip.textContent = lineObj.shortName;
    chip.setAttribute("aria-pressed", String(mtrPickerLineFilter === lineCode));
    chip.onclick = () => { mtrPickerLineFilter = lineCode; renderMtrColorStationPicker(filterKw); };
    chipsWrap.appendChild(chip);
  });
  inner.appendChild(chipsWrap);

  const makeStaBtn = (code, subLabel) => {
    const info = MTR_STATIONS[code];
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mtr-color-sta-item" + (code === mtrSelectedSta ? " selected-sta" : "");
    b.style.background = getStationLineBackgroundCSS(code);
    // ★ UI 改善：轉車站加 ⇄ 標記（唔單靠顏色分辨），英文名一齊顯示
    const interchangeMark = (MTR_STATION_LINES[code] || []).length > 1 ? " ⇄" : "";
    const enSub = subLabel ? `${info.en} · ${subLabel}` : info.en;
    b.innerHTML = `<span>${info.tc}${interchangeMark}</span>${`<span class="mtr-color-sta-sub">${enSub}</span>`}`;
    b.onclick = () => {
      mtrDropdownOpen = false;
      document.getElementById("mtrColorDropdownPanel").classList.remove("open");
      selectMtrStation(code, true);
    };
    return b;
  };

  // ★ UI 改善：轉車站只顯示一次（之前每條線重複出現一次）
  const seenSta = new Set();
  const dedupBtn = (code, subLabel) => {
    if (seenSta.has(code)) return null;
    seenSta.add(code);
    return makeStaBtn(code, subLabel);
  };
  if (userLat != null && userLon != null && !kw && !mtrPickerLineFilter) {
    const grid = document.createElement("div");
    grid.className = "mtr-color-sta-grid";
    Object.entries(MTR_STATIONS)
      .map(([code, info]) => ({ code, dist: Math.round(haversineDistanceMeters(userLat, userLon, info.lat, info.lon)) }))
      .sort((a, b) => a.dist - b.dist)
      .forEach(({ code, dist }) => {
        const b = dedupBtn(code, dist >= 1000 ? `${(dist / 1000).toFixed(1)}km` : `${dist}m`);
        if (b) grid.appendChild(b);
      });
    inner.appendChild(grid);
  } else if (userLat != null && userLon != null && !kw && mtrPickerLineFilter) {
    // 有線路篩選時按距離排嗰條線嘅站
    const grid = document.createElement("div");
    grid.className = "mtr-color-sta-grid";
    (MTR_LINES[mtrPickerLineFilter].stations || [])
      .map(code => ({ code, dist: Math.round(haversineDistanceMeters(userLat, userLon, MTR_STATIONS[code].lat, MTR_STATIONS[code].lon)) }))
      .sort((a, b) => a.dist - b.dist)
      .forEach(({ code, dist }) => {
        const b = dedupBtn(code, dist >= 1000 ? `${(dist / 1000).toFixed(1)}km` : `${dist}m`);
        if (b) grid.appendChild(b);
      });
    inner.appendChild(grid);
  } else {
    const linesToShow = mtrPickerLineFilter ? [[mtrPickerLineFilter, MTR_LINES[mtrPickerLineFilter]]] : Object.entries(MTR_LINES);
    linesToShow.forEach(([, lineObj]) => {
      if (!lineObj) return;
      const matched = lineObj.stations.filter(code => {
        if (!kw) return true;
        const st = MTR_STATIONS[code];
        return st && (st.tc.includes(kw) || st.en.toLowerCase().includes(kw) || code.toLowerCase().includes(kw));
      });
      if (!matched.length) return;
      const bar = document.createElement("div");
      bar.className = "mtr-line-color-divider";
      bar.style.background = lineObj.color;
      inner.appendChild(bar);
      const grid = document.createElement("div");
      grid.className = "mtr-color-sta-grid";
      matched.forEach(code => {
        const b = dedupBtn(code, "");
        if (b) grid.appendChild(b);
      });
      inner.appendChild(grid);
    });
  }
}

async function selectMtrStation(staCode, focusMap = true) {
  if (!MTR_STATIONS[staCode]) return;
  // ★ Bug 1 修正：一撳站就要即刻見到班次，唔使再撳多幾下
  // 收起揀站下拉、收起手機鍵盤（鍵盤開住會遮住班次卡），港鐵抽屜唔可以留喺後面，
  // 載入完成後自動捲去班次卡（經 mtrScrollToCardsAfterRender）。
  mtrDropdownOpen = false;
  const _panel = document.getElementById("mtrColorDropdownPanel");
  if (_panel) _panel.classList.remove("open");
  const _filter = document.getElementById("mtrStaFilterInput");
  if (_filter && document.activeElement === _filter) { try { _filter.blur(); } catch (e) {} }
  mtrSelectedSta = staCode;
  mtrActiveCardIdx = 0;
  updateMtrColorBtnUI();
  const hint = document.getElementById("mtrSheetHint");
  if (hint) hint.textContent = `${getMtrStationName(staCode)}站 · 實時班次`;
  if (mtrSheetState === "behind" || mtrSheetState === "peek") {
    // 用 setMtrSheetState 拉起抽屜，但佢本身會再拉一次班次（重複），用旗標壓住，
    // 等下面呢次載入做主導（連埋防舊載入覆蓋嘅 token）。
    mtrSuppressSheetScheduleLoad = true;
    setMtrSheetState("half");
  }
  mtrScrollToCardsAfterRender = true;
  await loadMtrStationSchedule(staCode);
  if (mtrSheetState !== "behind") plotMtrStationAndWalkOnMap(staCode, focusMap);
  // 載入提早返轉（例如嗰個站冇綫）嗰陣 render 未必行過捲動，呢度補返一次
  scrollMtrCardsIntoViewIfRequested();
}

function clearMtrMapGraphics() {
  if (mtrStationMarker && map && map.hasLayer(mtrStationMarker)) { map.removeLayer(mtrStationMarker); mtrStationMarker = null; }
  if (mtrWalkRouteLayer && map && map.hasLayer(mtrWalkRouteLayer)) { map.removeLayer(mtrWalkRouteLayer); mtrWalkRouteLayer = null; }
}

async function plotMtrStationAndWalkOnMap(staCode, centerMap = false) {
  clearMtrMapGraphics();
  const walkBox = document.getElementById("mtrWalkInfoBox");
  const st = MTR_STATIONS[staCode];
  if (!map || !st) return;

  // 鎖死 24x24px 圓形（同巴士站 .stop-label 一樣大細）＋ 白色港鐵 Logo SVG（走「鐵」字）
  const pinIcon = L.divIcon({
    className: "",
    html: `<div style="width:24px;height:24px;border-radius:50%;background:${getStationLineBackgroundCSS(staCode)};border:2px solid #ffffff;box-shadow:0 2px 5px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">${MTR_LOGO_SVG}</div>`,
    iconSize: L.point(24, 24), iconAnchor: L.point(12, 12)
  });
  mtrStationMarker = L.marker([st.lat, st.lon], { icon: pinIcon, zIndexOffset: 2500 })
    .addTo(map)
    .bindPopup(`<b>🚇 港鐵${st.tc}站</b>`);
  if (centerMap) map.setView([st.lat, st.lon], 15);

  if (userLat == null || userLon == null) {
    mtrWalkDistMeters = null; mtrWalkMinutes = null;
    if (walkBox) walkBox.textContent = `📍 港鐵${st.tc}站已標示於地圖`;
    return;
  }

  const straightDist = haversineDistanceMeters(userLat, userLon, st.lat, st.lon);
  mtrWalkDistMeters = Math.round(straightDist * 1.2);
  mtrWalkMinutes = mtrWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(mtrWalkDistMeters)));
  if (walkBox) walkBox.textContent = `🚶 步行去「${st.tc}站」：仲有約 ${mtrWalkDistMeters} 米（約 ${mtrWalkMinutes} 分鐘到）`;

  if (straightDist >= 15 && straightDist < 15000) {
    try {
      const coordsStr = `${userLon.toFixed(6)},${userLat.toFixed(6)};${st.lon.toFixed(6)},${st.lat.toFixed(6)}`;
      const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&geometries=geojson`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.routes && data.routes[0] && mtrSelectedSta === staCode && mtrSheetState !== "behind") {
          const r = data.routes[0];
          const coords = r.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
          mtrWalkRouteLayer = L.polyline(coords, { color: "#be123c", weight: 5, dashArray: "6, 8", opacity: 0.9 }).addTo(map);
          mtrWalkDistMeters = Math.round(r.distance || straightDist);
          mtrWalkMinutes = mtrWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(mtrWalkDistMeters)));
          if (walkBox) walkBox.textContent = `🚶 步行去「${st.tc}站」：仲有 ${mtrWalkDistMeters} 米（約 ${mtrWalkMinutes} 分鐘到）`;
        }
      }
    } catch (e) {}
  }
}

async function loadMtrStationSchedule(staCode) {
  const container = document.getElementById("mtrCardsContainer");
  const lines = MTR_STATION_LINES[staCode] || [];
  if (!container || !lines.length) return;
  // ★ Bug 1 修正：防舊載入覆蓋新選擇（例如自動揀最近站嗰次拉得慢過用戶手撳嗰次）
  const myToken = ++mtrScheduleLoadToken;
  if (!mtrCardsData.length) container.innerHTML = `<div style="padding:18px;text-align:center;color:#64748b;font-weight:700;">⏳ 正在載入港鐵實時到站時間...</div>`;

  const results = await Promise.all(lines.map(async lineCode => {
    try {
      const res = await fetch(`${MTR_SCHEDULE_API}?line=${lineCode}&sta=${staCode}&_=${Date.now()}`);
      if (!res.ok) return { lineCode, data: null, _failed: true };
      const json = await res.json();
      const key = `${lineCode}-${staCode}`;
      return { lineCode, data: (json && json.data && json.data[key]) ? json.data[key] : null };
    } catch (e) {
      return { lineCode, data: null, _failed: true };
    }
  }));
  // ★ Bug 1 修正：已有更新嘅選擇開始咗載入，呢次舊結果作廢，唔好覆蓋新選擇嘅班次
  if (myToken !== mtrScheduleLoadToken) return;
  // ★ UI 改善：全部線都 API 失敗 = 載入失敗（同「真係冇車」分開顯示）
  mtrScheduleLoadFailed = results.length > 0 && results.every(r => r._failed);

  const cards = [];
  const nowMs = Date.now();

  results.forEach(({ lineCode, data }) => {
    const lineMeta = MTR_LINES[lineCode];
    const dirMeta = MTR_DIRECTION_META[lineCode] || {};

    ["UP", "DOWN"].forEach(dirKey => {
      const dInfo = dirMeta[dirKey];
      if (!dInfo) return;
      const rawTrains = (data && Array.isArray(data[dirKey])) ? data[dirKey] : [];
      if (dInfo.terms.length === 1 && dInfo.terms[0] === staCode && rawTrains.length === 0) return;

      const validTrains = rawTrains
        .filter(t => t && t.dest)
        .map(t => {
          const etaDate = t.time && t.time !== "-" ? new Date(String(t.time).trim().replace(" ", "T") + "+08:00") : null;
          const destCode = resolveMtrCode(t.dest);
          const viaRac = t.route === "RAC";
          const etaMs = etaDate && !isNaN(etaDate.getTime()) ? etaDate.getTime() : (nowMs + (parseInt(t.ttnt || "0", 10) * 60000));
          const calcMin = Math.max(0, Math.round((etaMs - nowMs) / 60000));
          const ttnt = (t.ttnt != null && t.ttnt !== "" && !isNaN(parseInt(t.ttnt, 10))) ? Math.max(0, parseInt(t.ttnt, 10)) : calcMin;
          return { destCode, destName: getMtrStationName(destCode) + (viaRac ? " (經馬場)" : ""), viaRac, plat: t.plat || "1", ttnt, etaDate, etaMs };
        })
        .filter(t => t.destCode !== staCode && t.etaMs >= nowMs - 45000)
        .sort((a, b) => a.etaMs - b.etaMs);

      if (dInfo.terms.includes(staCode) && validTrains.length === 0) return;
      const uniqueDests = Array.from(new Set(validTrains.map(t => t.destName).filter(Boolean)));

      cards.push({
        lineCode, lineName: lineMeta.name, color: lineMeta.color, dirKey,
        headerDestText: uniqueDests.length > 0 ? uniqueDests.join(" / ") : dInfo.label,
        defaultTerms: dInfo.terms, hasMultiDest: uniqueDests.length > 1, trains: validTrains
      });
    });
  });

  mtrCardsData = cards;
  if (mtrActiveCardIdx >= mtrCardsData.length) mtrActiveCardIdx = 0;
  renderMtrDirectionCards();
}

function renderMtrDirectionCards() {
  const container = document.getElementById("mtrCardsContainer");
  const chipsWrap = document.getElementById("mtrSwipeChips");
  const swipeHint = document.getElementById("mtrSwipeHint");
  if (!container || !chipsWrap) return;

  container.innerHTML = "";
  chipsWrap.innerHTML = "";
  // ★ UI 改善：手機唔再「一次一張卡 + 左右掃」，改做垂直堆疊晒所有方向，
  // 每張卡可以摺疊；chip 變成錨點（撳落去捲去嗰張卡），唔係淨係切換。
  if (swipeHint) swipeHint.textContent = mtrCardsData.length > 1 ? "撳上面方向掣跳去嗰張卡 · 撳卡頂可以摺起 / 展開" : "";
  if (swipeHint) swipeHint.style.display = mtrCardsData.length > 1 ? "" : "none";

  // ★ UI 改善：API 全部失敗（同「真係冇車」分開）— 顯示重試掣
  if (!mtrCardsData.length && mtrScheduleLoadFailed) {
    const retryWrap = document.createElement("div");
    retryWrap.style.cssText = "padding:16px;text-align:center;";
    retryWrap.appendChild(makeEtaRetryRow("⚠️ 載入港鐵班次失敗，請檢查網絡", () => loadMtrStationSchedule(mtrSelectedSta)));
    container.appendChild(retryWrap);
    // ★ Bug 1 修正：就算載入失敗都要捲去班次區，等用戶即刻見到重試掣
    scrollMtrCardsIntoViewIfRequested();
    return;
  }

  mtrCardsData.forEach((card, idx) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "mtr-dir-chip" + (idx === mtrActiveCardIdx ? " active" : "");
    if (idx === mtrActiveCardIdx) chip.style.backgroundColor = card.color;
    chip.textContent = `${card.lineName} · 往${card.headerDestText}`;
    chip.setAttribute("aria-label", `跳去 ${card.lineName} 往 ${card.headerDestText} 班次`);
    chip.onclick = () => {
      mtrActiveCardIdx = idx;
      renderMtrDirectionCards();
      const el = document.getElementById(`mtr-card-${idx}`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    chipsWrap.appendChild(chip);

    const cardEl = document.createElement("div");
    cardEl.className = "mtr-dir-card";
    cardEl.id = `mtr-card-${idx}`;
    // ★ UI 改善：車費提示 — 已追蹤目的地就顯示車費，否則話明撳「追蹤」揀目的地先睇到
    const fareHint = (mtrActiveTracking && mtrActiveTracking.originSta === mtrSelectedSta)
      ? `💰 八達通 $${Number(mtrActiveTracking.fare.toFixed(1))} · 往 ${getMtrStationName(mtrActiveTracking.destSta)}`
      : "💰 車費：撳班次旁邊「追蹤」揀目的地即睇";
    cardEl.innerHTML = `
      <button type="button" class="mtr-card-header-btn" style="background:${card.color};" aria-expanded="true" aria-label="${card.lineName} 往 ${card.headerDestText}，撳嚟摺起或展開">
        <div class="mtr-card-line-row">
          <span class="mtr-line-pill">${card.lineName}</span>
          <span>${getMtrStationName(mtrSelectedSta)}站</span>
        </div>
        <div class="mtr-card-big-dest">往 ${card.headerDestText}</div>
        <div class="mtr-card-fare-hint">${fareHint}</div>
      </button>
    `;

    const listEl = document.createElement("div");
    listEl.className = "mtr-train-list";

    if (!card.trains.length) {
      // ★ UI 改善：API 失敗有重試掣；真係冇車就淨係顯示文字
      if (mtrScheduleLoadFailed) {
        listEl.appendChild(makeEtaRetryRow("⚠️ 載入班次失敗", () => loadMtrStationSchedule(mtrSelectedSta)));
      } else {
        listEl.innerHTML = `<div style="padding:14px 6px;color:#64748b;font-size:13px;">暫無實時班次資料</div>`;
      }
    } else {
      card.trains.forEach((t, tIdx) => {
        const row = document.createElement("div");
        row.className = "mtr-train-row";
        if (mtrActiveTracking && mtrActiveTracking.originSta === mtrSelectedSta && mtrActiveTracking.boardLine === card.lineCode &&
            mtrActiveTracking.boardEtaDate && t.etaDate && Math.abs(t.etaDate - mtrActiveTracking.boardEtaDate) <= 90000) {
          row.classList.add("tracked");
        }

        let badgeClass = "";
        if (card.hasMultiDest || !card.defaultTerms.includes(t.destCode)) {
          if (t.destCode === "LMC" || t.destCode === "LHP") badgeClass = "branch-b";
          else if (card.defaultTerms.includes(t.destCode)) badgeClass = "branch-a";
          else badgeClass = "branch-short";
        }

        const etaLabel = t.ttnt <= 0 ? "即將到達" : `${t.ttnt} 分鐘`;
        const hhmm = t.etaDate ? formatTimeHHMM(t.etaDate) : "";

        row.innerHTML = `
          <div class="mtr-train-left">
            <span class="mtr-seq-circle">${tIdx + 1}</span>
            <span class="mtr-train-dest-tag ${badgeClass}">往 ${t.destName}</span>
            <span class="mtr-plat-badge">${t.plat}號月台</span>
          </div>
          <div class="mtr-train-right">
            <div class="mtr-eta-text ${t.ttnt <= 1 ? "imminent" : ""}">
              ${etaLabel}
              ${hhmm ? `<span class="mtr-eta-hhmm">${hhmm}</span>` : ""}
            </div>
          </div>
        `;

        const btnTrack = document.createElement("button");
        btnTrack.type = "button";
        btnTrack.className = "btn-track" + (row.classList.contains("tracked") ? " active" : "");
        btnTrack.textContent = "追蹤";
        btnTrack.onclick = e => {
          e.stopPropagation();
          openMtrDestinationModal({
            originSta: mtrSelectedSta,
            boardLine: card.lineCode,
            dirKey: card.dirKey,
            trainDestCode: t.destCode,
            trainDestName: t.destName,
            plat: t.plat,
            viaRac: t.viaRac,
            etaDate: t.etaDate || new Date(Date.now() + t.ttnt * 60000)
          });
        };
        row.querySelector(".mtr-train-right").appendChild(btnTrack);
        listEl.appendChild(row);
      });
    }

    cardEl.appendChild(listEl);
    // 撳卡頂摺起 / 展開班次列表
    const headerBtn = cardEl.querySelector(".mtr-card-header-btn");
    if (headerBtn) {
      headerBtn.onclick = () => {
        const collapsed = listEl.style.display === "none";
        listEl.style.display = collapsed ? "" : "none";
        headerBtn.setAttribute("aria-expanded", String(collapsed));
      };
    }
    container.appendChild(cardEl);
  });
  // ★ Bug 1 修正：揀站嗰次先捲去班次卡（每 20 秒輪詢唔捲，免得搶走用戶捲動位置）
  scrollMtrCardsIntoViewIfRequested();
}

function openMtrDestinationModal(trainInfo) {
  mtrPendingTrackTrain = trainInfo;
  const modal = document.getElementById("mtr-dest-modal");
  const title = document.getElementById("mtrDestModalTitle");
  const searchInp = document.getElementById("mtrDestSearchInput");
  if (!modal) return;
  if (title) title.textContent = `🚇 由「${getMtrStationName(trainInfo.originSta)}」去邊個站？`;
  if (searchInp) searchInp.value = "";
  renderMtrDestModalList("");
  modal.classList.add("active");
}

function renderMtrDestModalList(keyword = "") {
  const listWrap = document.getElementById("mtrDestStationList");
  if (!listWrap || !mtrPendingTrackTrain) return;
  listWrap.innerHTML = "";
  const kw = keyword.trim().toLowerCase();
  const orig = mtrPendingTrackTrain.originSta;
  const boardLine = mtrPendingTrackTrain.boardLine;
  const orderedLines = [boardLine, ...Object.keys(MTR_LINES).filter(l => l !== boardLine)];

  orderedLines.forEach(lCode => {
    const lObj = MTR_LINES[lCode];
    const matched = lObj.stations.filter(s => {
      if (s === orig) return false;
      if (!kw) return true;
      const st = MTR_STATIONS[s];
      return st && (st.tc.includes(kw) || st.en.toLowerCase().includes(kw) || s.toLowerCase().includes(kw));
    });
    if (!matched.length) return;
    const bar = document.createElement("div");
    bar.className = "mtr-line-color-divider";
    bar.style.background = lObj.color;
    listWrap.appendChild(bar);

    const grid = document.createElement("div");
    grid.className = "mtr-dest-color-grid";
    matched.forEach(staCode => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mtr-dest-sta-btn";
      b.style.background = getStationLineBackgroundCSS(staCode);
      // ★ UI 改善：目的地未撳已經見到車費 + 車程 + 站數（用現有車費引擎同路網計算）
      let fareSub = "";
      try {
        const fare = getMtrAdultFare(orig, staCode, boardLine);
        const plan = computeGeneralMtrShortestRoute(orig, staCode);
        const stops = plan ? plan.legs.reduce((a, l) => a + (l.stopsCount || 0), 0) : 0;
        const mins = plan ? plan.totalRideMin : 0;
        fareSub = fare > 0 ? `$${Number(fare.toFixed(1))} · 約${mins}分 · ${stops}站` : "";
      } catch (e) {}
      const enName = MTR_STATIONS[staCode] ? MTR_STATIONS[staCode].en : "";
      b.innerHTML = `<span style="display:block;">${getMtrStationName(staCode)}</span>` +
        (enName ? `<span class="mtr-dest-en-sub">${enName}</span>` : "") +
        (fareSub ? `<span class="mtr-dest-fare-sub">${fareSub}</span>` : "");
      b.setAttribute("aria-label", `${getMtrStationName(staCode)}${fareSub ? "，" + fareSub : ""}`);
      b.onclick = () => startMtrTripTrackingToDest(staCode);
      grid.appendChild(b);
    });
    listWrap.appendChild(grid);
  });
}

function startMtrTripTrackingToDest(destStaCode) {
  const modal = document.getElementById("mtr-dest-modal");
  if (modal) modal.classList.remove("active");
  if (!mtrPendingTrackTrain) return;

  selectedEtaTime = null;
  stopPersistentTrackingNotification();

  const p = mtrPendingTrackTrain;
  const routePlan = computeMtrRouteFromTrackedTrain(p.originSta, p.boardLine, p.trainDestCode, destStaCode, p.viaRac);
  const adultFare = getMtrAdultFare(p.originSta, destStaCode, p.boardLine);

  mtrActiveTracking = {
    originSta: p.originSta, destSta: destStaCode, boardLine: p.boardLine, dirKey: p.dirKey,
    trainDestCode: p.trainDestCode, trainDestName: p.trainDestName, plat: p.plat, viaRac: p.viaRac,
    boardEtaDate: p.etaDate, routePlan, fare: adultFare
  };

  renderMtrDirectionCards();
  showToast(`🔔 已啟動港鐵追蹤：往 ${getMtrStationName(destStaCode)}`);
  updateMtrTrackingBannerAndNotification(true);
  loadMtrOfficialFares();
}

async function updateMtrTrackingBannerAndNotification(requestPerm = false) {
  const banner = document.getElementById("live-track-banner");
  if (!mtrActiveTracking) {
    if (banner && !selectedEtaTime) banner.classList.remove("active");
    return;
  }

  if (requestPerm && "Notification" in window && Notification.permission !== "granted") {
    try { await Notification.requestPermission(); } catch (e) {}
    startSilentAudioKeepAlive();
    startWorkerInterval(() => { if (mtrActiveTracking) updateMtrTrackingBannerAndNotification(false); }, 30000);
  }

  const trk = mtrActiveTracking;
  const origInfo = MTR_STATIONS[trk.originSta];
  const destName = getMtrStationName(trk.destSta);
  const lineMeta = MTR_LINES[trk.boardLine] || { name: trk.boardLine };

  try {
    const res = await fetch(`${MTR_SCHEDULE_API}?line=${trk.boardLine}&sta=${trk.originSta}&_=${Date.now()}`);
    if (res.ok) {
      const json = await res.json();
      const key = `${trk.boardLine}-${trk.originSta}`;
      const list = (json && json.data && json.data[key] && json.data[key][trk.dirKey]) ? json.data[key][trk.dirKey] : [];
      let bestMatch = null, bestDiff = Infinity;
      list.forEach(item => {
        if (resolveMtrCode(item.dest) !== trk.trainDestCode) return;
        const d = item.time && item.time !== "-" ? new Date(String(item.time).trim().replace(" ", "T") + "+08:00") : null;
        if (!d || isNaN(d.getTime())) return;
        const diff = Math.abs(d.getTime() - trk.boardEtaDate.getTime());
        if (diff < bestDiff && diff <= 180000) { bestDiff = diff; bestMatch = d; }
      });
      if (bestMatch) trk.boardEtaDate = bestMatch;
    }
  } catch (e) {}

  trk.fare = getMtrAdultFare(trk.originSta, trk.destSta, trk.boardLine);
  const now = new Date();
  const waitMin = Math.round((trk.boardEtaDate - now) / 60000);
  if (waitMin < -1) { stopMtrTrackingAll(); return; }

  const rideMin = trk.routePlan ? trk.routePlan.totalRideMin : 10;
  const arriveDate = new Date(trk.boardEtaDate.getTime() + rideMin * 60000);
  const arriveHHMM = formatTimeHHMM(arriveDate);
  const boardHHMM = formatTimeHHMM(trk.boardEtaDate);

  let transferShort = "直達";
  if (trk.routePlan && trk.routePlan.oppositeDirWarn) {
    transferShort = "⚠️ 反方向列車";
  } else if (trk.routePlan && trk.routePlan.transfers && trk.routePlan.transfers.length > 0) {
    // ★ UI 改善：轉線嗰陣顯示步行分鐘（同台 3 分鐘 / 一般 5 分鐘 / 行路轉線 6 分鐘）
    transferShort = trk.routePlan.transfers.map(tf => describeMtrTransfer(tf)).join(" ➔ ");
  }

  const fareText = `$${Number(trk.fare.toFixed(1))}`;
  const etaCountdown = waitMin <= 0 ? `下班車：即將到達 (${boardHHMM})` : `下班車：${waitMin} 分鐘 (${boardHHMM})`;

  if (banner) {
    banner.classList.add("active");
    document.getElementById("ltbRoute").textContent = `🚇 ${lineMeta.name} (往${trk.trainDestName})`;
    document.getElementById("ltbStop").textContent = `${origInfo.tc} ➔ ${destName}（${transferShort}）`;
    document.getElementById("ltbEta").textContent = etaCountdown;
    document.getElementById("ltbWalkDist").textContent = `💰 ${fareText} ｜ 車程 ${rideMin} 分`;
    document.getElementById("ltbWalkTime").textContent = `預計 ${arriveHHMM} 到達`;
  }

  if ("Notification" in window && Notification.permission === "granted") {
    const titleText = `🚇 ${lineMeta.name} (往${trk.trainDestName})`;
    const bodyLines = [
      `${origInfo.tc}站 (${trk.plat}號月台) ➔ ${destName}站`,
      `${etaCountdown} ｜ 預計 ${arriveHHMM} 到 (車程${rideMin}分)`,
      `八達通車費: ${fareText} ｜ ${transferShort}`,
      `座標: ${origInfo.lat.toFixed(6)}, ${origInfo.lon.toFixed(6)}`
    ];
    const badgeUrl = createCountdownBadgeIcon(Math.max(0, waitMin), lineMeta.shortName || "MTR", boardHHMM);
    const options = { body: bodyLines.join("\n"), icon: badgeUrl, tag: "bus-eta-tracker", renotify: false, requireInteraction: true };
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) { await reg.showNotification(titleText, options); return; }
      }
      activeBusNotification = new Notification(titleText, options);
    } catch (e) {}
  }
}

function stopMtrTrackingAll() {
  mtrActiveTracking = null;
  const banner = document.getElementById("live-track-banner");
  if (banner && !selectedEtaTime) banner.classList.remove("active");
  stopPersistentTrackingNotification();
  if (mtrSheetState !== "behind") renderMtrDirectionCards();
}


