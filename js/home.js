/* =========================================================================
   Bus Transit — js/home.js
   ★ UI 改善（2026-12-11），載入順序 17/18（mtr-ui.js 之後、app.js 之前，
   等 init() 執行時以下包裝已經生效）。
   內容：主頁 ETA 儀表板（附近 / 收藏）、收藏＋最近記錄、
   附近路線、ETA 分鐘 ⇄ 時間切換、地圖切換掣、無障礙屬性。
   （2026-12-11 更新：屋企 / 公司分頁已移除；儀表板放大，佔滿抽屜；
   加入 地圖 / 搜尋 檢視切換。）
   （2026-12-11 更新：主頁檢視改做 附近 / 巴士／小巴 / 港鐵搜尋，
   撳港鐵會自動打開揀站器並聚焦搜尋框。）
   防曬（js/sun.js）同落車提示一律唔掂，呢個檔案完全唔改嗰兩樣嘢。
   ========================================================================= */

/* ---------- 相容墊片：萬一瀏覽器仲用緊舊版 config.js 快取 ---------- */
/* 舊版 config.js 冇以下全域變數（PR #2 先加），新版 home.js 一引用就會
   ReferenceError，成個主頁載入失敗。呢度先探測，缺失就補返預設值。
   同時 index.html 已將全部 JS 嘅 ?v= 改做 ui3，迫瀏覽器重新下載新版。 */
try { void FAV_STORAGE_KEY; } catch (e) { FAV_STORAGE_KEY = "bus_fav_v1"; }
try { void RECENT_STORAGE_KEY; } catch (e) { RECENT_STORAGE_KEY = "bus_recent_v1"; }
try { void etaDisplayMode; } catch (e) { etaDisplayMode = "minutes"; }
try { void homeRadiusM; } catch (e) { homeRadiusM = 400; }
try { void mtrScheduleLoadFailed; } catch (e) { mtrScheduleLoadFailed = false; }

/* ---------- 收藏 / 最近 / 地點儲存（localStorage，唔使帳戶） ---------- */
function _loadJson(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
function _saveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
}
function loadFavs() {
  const f = _loadJson(FAV_STORAGE_KEY, null);
  return f && typeof f === "object" ? { bus: Array.isArray(f.bus) ? f.bus : [], mtr: Array.isArray(f.mtr) ? f.mtr : [] } : { bus: [], mtr: [] };
}
function saveFavs(f) { _saveJson(FAV_STORAGE_KEY, f); }
function loadRecents() { const r = _loadJson(RECENT_STORAGE_KEY, []); return Array.isArray(r) ? r : []; }
function saveRecents(r) { _saveJson(RECENT_STORAGE_KEY, r.slice(0, 8)); }

function busFavKey(route, stopId) {
  return `${route.company || ""}|${route.route}|${route.service_type || "1"}|${stopId || ""}`;
}
function isBusFav(route, stopId) {
  if (!route) return false;
  const k = busFavKey(route, stopId);
  return loadFavs().bus.some(f => busFavKey(f, f.stop_id) === k);
}
function toggleBusFav(route, stopId, stopName) {
  if (!route) return;
  const favs = loadFavs();
  const k = busFavKey(route, stopId);
  const idx = favs.bus.findIndex(f => busFavKey(f, f.stop_id) === k);
  if (idx >= 0) {
    favs.bus.splice(idx, 1);
    showToast("☆ 已取消收藏");
  } else {
    favs.bus.unshift({
      route: route.route, company: route.company, service_type: route.service_type || "1",
      stop_id: stopId || null, stop_name: stopName || "",
      orig_tc: route.orig_tc || "", dest_tc: route.dest_tc || "", ts: Date.now()
    });
    showToast("★ 已收藏");
  }
  saveFavs(favs);
  refreshHomeDashboardIfShown();
}
function isMtrFav(code) { return loadFavs().mtr.some(f => f.code === code); }
function toggleMtrFav(code) {
  const favs = loadFavs();
  const idx = favs.mtr.findIndex(f => f.code === code);
  if (idx >= 0) { favs.mtr.splice(idx, 1); showToast("☆ 已取消收藏港鐵站"); }
  else { favs.mtr.unshift({ code, ts: Date.now() }); showToast("★ 已收藏港鐵站"); }
  saveFavs(favs);
  refreshHomeDashboardIfShown();
}
function recordRecentBus(route) {
  if (!route) return;
  const recents = loadRecents().filter(r => !(r.type === "bus" && r.route === route.route && r.company === route.company));
  recents.unshift({ type: "bus", route: route.route, company: route.company, service_type: route.service_type || "1", orig_tc: route.orig_tc || "", dest_tc: route.dest_tc || "", ts: Date.now() });
  saveRecents(recents);
}
function recordRecentMtr(code) {
  if (!code || !MTR_STATIONS[code]) return;
  const recents = loadRecents().filter(r => !(r.type === "mtr" && r.code === code));
  recents.unshift({ type: "mtr", code, ts: Date.now() });
  saveRecents(recents);
}

/* ---------- 包裝現有函數：記錄最近、ETA 切換後重畫 ---------- */
var _origSelectRouteForHome = selectRoute;
selectRoute = async function (route) {
  recordRecentBus(route);
  return _origSelectRouteForHome(route);
};
var _origSelectMtrStationForHome = selectMtrStation;
selectMtrStation = async function (staCode, focusMap) {
  recordRecentMtr(staCode);
  return _origSelectMtrStationForHome(staCode, focusMap);
};

/* ---------- ETA 分鐘 ⇄ 時間切換 ---------- */
function etaToggleLabel() {
  return etaDisplayMode === "clock" ? "🕐 ETA：到達時間" : "⏱ ETA：分鐘倒數";
}
function initEtaToggleButton() {
  const headway = document.getElementById("headwayInfo");
  if (!headway || document.getElementById("btnEtaFormatToggle")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "btnEtaFormatToggle";
  btn.className = "btn-eta-toggle";
  btn.textContent = etaToggleLabel();
  btn.setAttribute("aria-pressed", String(etaDisplayMode === "clock"));
  btn.setAttribute("aria-label", "切換班次時間顯示：分鐘倒數或到達時間");
  btn.onclick = () => {
    etaDisplayMode = etaDisplayMode === "clock" ? "minutes" : "clock";
    try { localStorage.setItem("bus_eta_display_mode", etaDisplayMode); } catch (e) {}
    btn.textContent = etaToggleLabel();
    btn.setAttribute("aria-pressed", String(etaDisplayMode === "clock"));
    // 即刻重畫現有 ETA（唔等下一個 30 秒輪詢）
    if (currentRoute && routeStops.length) loadEtaSummaryForAllStops().catch(() => {});
    if (currentStopId) loadEtaDetailForStop(currentStopId, originSeq).catch(() => {});
    if (mtrCardsData.length) renderMtrDirectionCards();
    refreshHomeDashboardIfShown();
  };
  headway.parentNode.insertBefore(btn, headway);
}

/* ---------- 地圖 / 列表切換掣 ---------- */
(function initHomeMapToggle() {
  const btn = document.getElementById("btnHomeMapToggle");
  if (!btn) return;
  btn.onclick = (e) => {
    e.stopPropagation();
    if (currentSheetState === "collapsed") {
      setBottomSheetState("half");
      btn.textContent = "🗺️ 地圖";
    } else {
      setBottomSheetState("collapsed");
      btn.textContent = "📋 路線";
    }
  };
})();

/* ---------- 無障礙屬性（動態注入嘅港鐵 / P2P 介面） ---------- */
(function initHomeAria() {
  const mtrSheet = document.getElementById("mtr-sheet");
  if (mtrSheet) { mtrSheet.setAttribute("role", "dialog"); mtrSheet.setAttribute("aria-label", "港鐵實時到站"); }
  const p2pModal = document.getElementById("p2p-nav-modal");
  if (p2pModal) { p2pModal.setAttribute("role", "dialog"); p2pModal.setAttribute("aria-label", "點對點直達導航"); }
  const destModal = document.getElementById("mtr-dest-modal");
  if (destModal) { destModal.setAttribute("role", "dialog"); destModal.setAttribute("aria-label", "選擇港鐵目的地"); }
  const toggle = document.getElementById("btnSheetToggle");
  if (toggle) toggle.setAttribute("aria-expanded", "true");
})();

/* ---------- 主頁 ETA 儀表板 ---------- */
var homeActiveTab = "nearby"; // nearby | saved（屋企 / 公司已移除）
var homeView = "nearby"; // nearby | bus | mtr — 主頁檢視：附近 / 巴士／小巴 / 港鐵
var homeRenderToken = 0;
var homeSearchMode = false; // true = 搜尋檢視（顯示虛擬鍵盤＋路線列表，唔係儀表板）
var homeDashboardExpandedOnce = false;

function refreshHomeDashboardIfShown() {
  const container = document.getElementById("routeList");
  if (container && container.dataset.homeDashboard === "1") renderHomeDashboard();
}

/* ---------- Bug 2：主頁列表按有冇班次排序，冇班次灰色放最底 ---------- */
/* 狀態：has = 有實時班次｜mtr = 港鐵收藏（站本身成日有車，當有班次計）｜
   unknown = 載入緊／載入失敗／小巴未有 ETA 資料（唔灰，保持原位附近）｜
   none = API 成功返轉但真係冇班次（灰色、放最底） */
function homeEtaGroup(row) {
  const s = row.dataset.etaStatus || "unknown";
  if (s === "has" || s === "mtr") return 0;
  return s === "none" ? 2 : 1;
}
function sortHomeRows(listEl) {
  if (!listEl) return;
  const rows = Array.from(listEl.children).filter(el => el.classList && el.classList.contains("home-row"));
  rows.sort((a, b) => {
    const ga = homeEtaGroup(a), gb = homeEtaGroup(b);
    if (ga !== gb) return ga - gb;
    const ma = parseFloat(a.dataset.etaMinutes || "Infinity");
    const mb = parseFloat(b.dataset.etaMinutes || "Infinity");
    if (ma !== mb) return ma - mb;
    return (parseInt(a.dataset.homeOrder || "0", 10) - parseInt(b.dataset.homeOrder || "0", 10));
  });
  rows.forEach(r => listEl.appendChild(r));
}
function setHomeRowEta(row, status, minutes, label) {
  row.dataset.etaStatus = status;
  row.dataset.etaMinutes = (minutes == null || !isFinite(minutes)) ? "Infinity" : String(minutes);
  row.classList.toggle("home-row-no-eta", status === "none");
  const etaEl = row.querySelector(".home-row-eta");
  if (etaEl && label != null) etaEl.textContent = label;
}

/* 主頁檢視切換：附近 / 巴士／小巴 / 港鐵
   - 附近：主頁儀表板（入面再分 附近 / 收藏兩個分頁）
   - 巴士／小巴：原有路線搜尋（虛擬鍵盤＋路線列表）
   - 港鐵：收起巴士抽屜、拉起港鐵抽屜，自動打開揀站器並聚焦搜尋框 */
function setHomeView(view) {
  const sheet = document.getElementById("bottom-sheet");
  if (view === "bus") {
    homeView = "bus";
    homeSearchMode = true;
    if (sheet) sheet.classList.remove("home-dashboard");
    // 顯示原有搜尋列表（虛擬鍵盤＋「請先輸入」提示），唔再顯示儀表板
    _origRenderRouteListForHome();
    const container = document.getElementById("routeList");
    if (container) {
      delete container.dataset.homeDashboard;
      const back = document.createElement("button");
      back.type = "button";
      back.className = "btn-eta-toggle home-back-btn";
      back.textContent = "← 返回主頁";
      back.onclick = () => { homeSearchMode = false; homeView = "nearby"; renderHomeDashboard(); };
      container.appendChild(back);
    }
    return;
  }
  if (view === "mtr") {
    homeView = "mtr";
    homeSearchMode = false;
    if (sheet) sheet.classList.remove("home-dashboard");
    // 收起巴士抽屜（半開／全開會將港鐵抽屜壓返後面），再拉起港鐵抽屜
    if (typeof setBottomSheetState === "function") setBottomSheetState("collapsed");
    if (typeof setMtrSheetState === "function") setMtrSheetState("half");
    // 自動打開揀站器並聚焦搜尋框，等用戶即刻打站名
    setTimeout(() => {
      const panel = document.getElementById("mtrColorDropdownPanel");
      const filterInp = document.getElementById("mtrStaFilterInput");
      if (panel) {
        mtrDropdownOpen = true;
        panel.classList.add("open");
        if (filterInp) filterInp.value = "";
        if (typeof renderMtrColorStationPicker === "function") renderMtrColorStationPicker("");
      }
      if (filterInp) {
        try { filterInp.focus({ preventScroll: false }); } catch (e) { filterInp.focus(); }
        if (filterInp.scrollIntoView) { try { filterInp.scrollIntoView({ block: "nearest" }); } catch (e) {} }
      }
    }, 200);
    return;
  }
  homeSearchMode = false;
  homeView = "nearby";
  homeActiveTab = view === "saved" ? "saved" : "nearby";
  renderHomeDashboard();
}

function homeRowEl(title, sub, etaText, onClick, starInfo) {
  const row = document.createElement("div");
  row.className = "home-row";
  row.setAttribute("role", "button");
  row.tabIndex = 0;
  const main = document.createElement("div");
  main.className = "home-row-main";
  const t = document.createElement("div");
  t.className = "home-row-title";
  t.textContent = title;
  const s = document.createElement("div");
  s.className = "home-row-sub";
  s.textContent = sub;
  main.appendChild(t);
  main.appendChild(s);
  row.appendChild(main);
  if (etaText != null) {
    const eta = document.createElement("div");
    eta.className = "home-row-eta";
    eta.textContent = etaText;
    row.appendChild(eta);
  }
  if (starInfo) {
    const star = document.createElement("button");
    star.type = "button";
    star.className = "btn-star" + (starInfo.isFav ? " is-fav" : "");
    star.textContent = starInfo.isFav ? "★" : "☆";
    star.setAttribute("aria-label", starInfo.label || "收藏");
    star.onclick = (ev) => { ev.stopPropagation(); starInfo.onToggle(); };
    row.appendChild(star);
  }
  const go = () => { if (typeof onClick === "function") onClick(); };
  row.onclick = go;
  row.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
  return row;
}

function renderHomeDashboard() {
  const container = document.getElementById("routeList");
  if (!container || currentRoute || currentInput) return;
  homeSearchMode = false;
  const myToken = ++homeRenderToken;
  container.dataset.homeDashboard = "1";
  container.innerHTML = "";

  // 儀表板放大：抽屜加 class，CSS 會收起虛擬鍵盤、隱藏方向掣／車站區，
  // 令 #routeList 佔滿成個抽屜；第一次顯示時將抽屜拉到全開。
  const sheet = document.getElementById("bottom-sheet");
  if (sheet) {
    sheet.classList.add("home-dashboard");
    if (!homeDashboardExpandedOnce && typeof setBottomSheetState === "function") {
      homeDashboardExpandedOnce = true;
      try { setBottomSheetState("full"); } catch (e) {}
    }
  }

  // 主頁檢視切換：附近 / 巴士／小巴 / 港鐵（地圖改做港鐵搜尋）
  const tabs = document.createElement("div");
  tabs.className = "home-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "主頁檢視");
  [["nearby", "📍 附近"], ["bus", "🔍 巴士／小巴"], ["mtr", "🚇 港鐵搜尋"]].forEach(([key, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-tab" + (homeView === key ? " active" : "");
    b.textContent = label;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(homeView === key));
    b.setAttribute("aria-label", key === "nearby" ? "附近路線同收藏" : key === "bus" ? "搜尋巴士或專線小巴路線" : "搜尋港鐵站");
    b.onclick = () => setHomeView(key);
    tabs.appendChild(b);
  });
  container.appendChild(tabs);

  // 附近檢視入面再分 附近 / 收藏兩個分頁
  const subTabs = document.createElement("div");
  subTabs.className = "home-tabs home-sub-tabs";
  subTabs.setAttribute("role", "tablist");
  subTabs.setAttribute("aria-label", "附近或收藏");
  [["nearby", "📍 附近路線"], ["saved", "⭐ 收藏"]].forEach(([key, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "home-tab" + (homeActiveTab === key ? " active" : "");
    b.textContent = label;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(homeActiveTab === key));
    b.onclick = () => setHomeView(key);
    subTabs.appendChild(b);
  });
  container.appendChild(subTabs);

  const body = document.createElement("div");
  body.className = "home-dashboard-body";
  container.appendChild(body);

  if (homeActiveTab === "nearby") renderHomeNearby(body, myToken);
  else renderHomeSaved(body, myToken);
}

function renderHomeNearby(body, myToken) {
  const radiusRow = document.createElement("div");
  radiusRow.className = "home-radius";
  radiusRow.textContent = "附近範圍：";
  [100, 200, 400].forEach(r => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = homeRadiusM === r ? "active" : "";
    b.textContent = `${r}m`;
    b.setAttribute("aria-pressed", String(homeRadiusM === r));
    b.onclick = () => {
      homeRadiusM = r;
      try { localStorage.setItem("bus_home_radius", String(r)); } catch (e) {}
      renderHomeDashboard();
    };
    radiusRow.appendChild(b);
  });
  body.appendChild(radiusRow);

  const title = document.createElement("div");
  title.className = "home-section-title";
  title.textContent = `📍 ${homeRadiusM}m 內路線（最近上車站）`;
  body.appendChild(title);

  const listEl = document.createElement("div");
  body.appendChild(listEl);

  const recentsTitle = document.createElement("div");
  recentsTitle.className = "home-section-title";
  recentsTitle.textContent = "🕐 最近用過";
  body.appendChild(recentsTitle);
  const recentsEl = document.createElement("div");
  body.appendChild(recentsEl);
  renderRecentList(recentsEl);

  if (userLat == null || userLon == null) {
    listEl.innerHTML = `<div class="home-empty">未有定位，撳下面攞你嘅位置，先睇到附近路線。<br><br></div>`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-eta-toggle";
    btn.textContent = "📍 用現時位置";
    btn.onclick = () => requestSmartGeolocation(() => renderHomeDashboard(), () => showToast("⚠️ 無法取得定位"));
    listEl.appendChild(btn);
    return;
  }
  listEl.innerHTML = `<div class="home-empty">載入附近路線中...</div>`;
  loadNearbyRoutes(listEl, myToken);
}

async function loadNearbyRoutes(listEl, myToken) {
  try {
    const db = await ensureP2PFullRouteStopDatabase();
    if (myToken !== homeRenderToken) return;
    if (!db || !db.routeList || !db.stopList) {
      listEl.innerHTML = `<div class="home-empty">載入站點資料庫失敗，請檢查網絡後再試。</div>`;
      return;
    }
    const nearOrig = new Map();
    for (const [sid, sInfo] of Object.entries(db.stopList)) {
      const coord = getP2PStopCoord(sInfo);
      if (!coord) continue;
      const d = haversineDistanceMeters(userLat, userLon, coord.lat, coord.lon);
      if (d <= homeRadiusM) nearOrig.set(sid, { sid, name: stripBracketCode(getP2PStopNameZh(sInfo, sid)), dist: Math.round(d), lat: coord.lat, lon: coord.lon });
    }
    if (!nearOrig.size) {
      listEl.innerHTML = `<div class="home-empty">${homeRadiusM}m 內冇巴士站，試下加大範圍去 400m。</div>`;
      return;
    }
    // 每條路線取最近一個上車站
    const byRoute = new Map();
    for (const rEntry of Object.values(db.routeList)) {
      if (!rEntry || !rEntry.stops) continue;
      const rCode = String(rEntry.route || "").toUpperCase();
      const cos = rEntry.co || [];
      const coMain = cos.includes("kmb") ? "kmb" : cos.includes("ctb") ? "ctb" : cos.includes("gmb") ? "gmb" : null;
      if (!coMain) continue;
      const stopArr = rEntry.stops[coMain] || [];
      let best = null;
      stopArr.forEach((sid, idx) => {
        const m = nearOrig.get(sid);
        if (m && (!best || m.dist < best.dist)) best = { ...m, idx };
      });
      if (!best) continue;
      const key = `${coMain}_${rCode}`;
      if (!byRoute.has(key) || best.dist < byRoute.get(key).dist) {
        byRoute.set(key, {
          key, routeCode: rCode, coMain, coLabel: coMain === "kmb" ? "九巴" : coMain === "ctb" ? "城巴" : "專線小巴",
          serviceType: String(rEntry.serviceType || "1"), gtfsId: rEntry.gtfsId || "",
          destText: stripBracketCode(getP2PRouteTextZh(rEntry.dest)),
          boardStopId: best.sid, boardStopName: best.name, dist: best.dist,
          walkMin: Math.max(1, Math.round(calcWalkMinutes15x(best.dist)))
        });
      }
    }
    const cands = [...byRoute.values()].sort((a, b) => a.dist - b.dist).slice(0, 12);
    if (!cands.length) {
      listEl.innerHTML = `<div class="home-empty">${homeRadiusM}m 內冇巴士站。</div>`;
      return;
    }
    listEl.innerHTML = "";
    // 先出路線（原次序：最近上車站行先），ETA 逐個補上之後即刻重新排序：
    // 有班次行先（按最快一班排），冇班次灰色放最底，載入緊／失敗留喺中間唔灰。
    cands.forEach((c, idx) => {
      const row = homeRowEl(
        `${c.routeCode} · ${c.coLabel}`,
        `往 ${c.destText} ｜ ${c.boardStopName}（${c.dist}m，步行約 ${c.walkMin} 分鐘）`,
        "…",
        () => {
          const matched = uniqueRoutes.find(r => r.route.toUpperCase() === c.routeCode && (
            c.coMain === "gmb" ? isGmbCompany(r.company) : c.coMain === "ctb" ? r.company === "CTB" : r.company === "KMB"
          ));
          if (matched) selectRoute(matched);
          else showToast("⚠️ 找不到對應路線資料");
        }
      );
      row.dataset.nearbyKey = c.key;
      row.dataset.homeOrder = String(idx);
      row.dataset.etaStatus = "unknown";
      row.dataset.etaMinutes = "Infinity";
      listEl.appendChild(row);
    });
    await Promise.all(cands.map(async c => {
      if (myToken !== homeRenderToken) return;
      let status = "unknown", minutes = null, etaText = "—";
      try {
        if (c.coMain === "gmb") {
          // 小巴用 P2P 同款直接 ETA（gtfsId + 站 id）；冇 gtfsId 就當未知，唔灰
          if (!c.gtfsId) { etaText = "—"; }
          else {
            const j = await fetchGmbApi(`${GMB_BASE}/eta/route-stop/${c.gtfsId}/${c.boardStopId}`, false);
            const groups = j && j.data ? (Array.isArray(j.data) ? j.data : [j.data]) : [];
            const times = [];
            groups.forEach(g => (g.eta || []).forEach(it => { if (it.timestamp) times.push(new Date(it.timestamp)); }));
            const valid = times.filter(d => !isNaN(d.getTime()) && d.getTime() >= Date.now() - 30000).sort((a, b) => a - b);
            if (valid.length) {
              const first = valid[0];
              minutes = Math.max(0, Math.round((first - Date.now()) / 60000));
              etaText = minutesAndLabel(first.toISOString()).label;
              status = "has";
            } else { etaText = "暫無班次"; status = "none"; }
          }
        } else {
          const company = c.coMain === "kmb" ? "KMB" : "CTB";
          const data = await BusAPI.getEta(company, c.boardStopId, c.routeCode, c.serviceType);
          const list = (data.data || []).filter(it => it.eta && !String(it.rmk_tc || "").includes("時段"));
          if (list.length) {
            const first = list.map(it => new Date(it.eta)).sort((a, b) => a - b)[0];
            minutes = Math.max(0, Math.round((first - Date.now()) / 60000));
            etaText = minutesAndLabel(first.toISOString()).label;
            status = "has";
          } else {
            etaText = "暫無班次";
            status = "none";
          }
        }
      } catch (e) { etaText = "載入失敗"; status = "unknown"; }
      if (myToken !== homeRenderToken) return;
      const row = listEl.querySelector(`[data-nearby-key="${c.key}"]`);
      if (!row) return;
      setHomeRowEta(row, status, minutes, etaText);
      sortHomeRows(listEl);
    }));
  } catch (e) {
    if (myToken === homeRenderToken) listEl.innerHTML = `<div class="home-empty">載入附近路線失敗：${e.message}</div>`;
  }
}

function renderRecentList(el) {
  const recents = loadRecents();
  if (!recents.length) {
    el.innerHTML = `<div class="home-empty">未有最近記錄，揀過路線或港鐵站之後就會出現喺度。</div>`;
    return;
  }
  recents.forEach(r => {
    if (r.type === "bus") {
      el.appendChild(homeRowEl(
        `${r.route} · ${r.company === "KMB" ? "九巴" : r.company === "CTB" ? "城巴" : "專線小巴"}`,
        `${r.orig_tc || ""} ↔ ${r.dest_tc || ""}`,
        null,
        () => {
          const matched = uniqueRoutes.find(x => x.route.toUpperCase() === r.route && x.company === r.company);
          if (matched) selectRoute(matched);
        }
      ));
    } else if (r.type === "mtr" && MTR_STATIONS[r.code]) {
      const info = MTR_STATIONS[r.code];
      el.appendChild(homeRowEl(
        `🚇 ${info.tc}站`,
        `${info.en} ｜ ${(MTR_STATION_LINES[r.code] || []).map(l => MTR_LINES[l].shortName).join(" / ")}`,
        null,
        () => { setMtrSheetState("half"); selectMtrStation(r.code, true); }
      ));
    }
  });
}

function renderHomeSaved(body, myToken) {
  const favs = loadFavs();
  const title = document.createElement("div");
  title.className = "home-section-title";
  title.textContent = "⭐ 收藏嘅路線＋車站（撳星號收藏，撳入去即刻睇 ETA）";
  body.appendChild(title);
  const listEl = document.createElement("div");
  body.appendChild(listEl);

  if (!favs.bus.length && !favs.mtr.length) {
    listEl.innerHTML = `<div class="home-empty">未有收藏。喺路線列表撳 ☆，或者喺車站旁邊撳 ☆，就可以收藏嗰條路線＋車站。</div>`;
  }
  favs.bus.forEach((f, busIdx) => {
    const row = homeRowEl(
      `${f.route} · ${f.company === "KMB" ? "九巴" : f.company === "CTB" ? "城巴" : "專線小巴"}`,
      f.stop_id ? `${f.stop_name || f.stop_id} ｜ 往 ${f.dest_tc || ""}` : `往 ${f.dest_tc || ""}（全線）`,
      "…",
      () => {
        const matched = uniqueRoutes.find(x => x.route.toUpperCase() === f.route && x.company === f.company);
        if (!matched) { showToast("⚠️ 找不到對應路線資料"); return; }
        selectRoute(matched);
      },
      { isFav: true, label: "取消收藏", onToggle: () => toggleBusFav({ route: f.route, company: f.company, service_type: f.service_type, orig_tc: f.orig_tc, dest_tc: f.dest_tc }, f.stop_id, f.stop_name) }
    );
    row.dataset.homeOrder = String(busIdx);
    row.dataset.etaStatus = "unknown";
    row.dataset.etaMinutes = "Infinity";
    listEl.appendChild(row);
    // 收藏即時 ETA（有班次行先、冇班次灰色放最底；小巴都試下拉 ETA，拉唔到就留未知唔灰）
    (async () => {
      let status = "unknown", minutes = null, etaText = "—";
      try {
        if (f.stop_id && !String(f.company).startsWith("GMB") && f.company !== "GMB") {
          const data = await BusAPI.getEta(f.company, f.stop_id, f.route, f.service_type || "1");
          const list = (data.data || []).filter(it => it.eta && !String(it.rmk_tc || "").includes("時段"));
          if (list.length) {
            const times = list.map(it => new Date(it.eta)).sort((a, b) => a - b).slice(0, 2);
            minutes = Math.max(0, Math.round((times[0] - Date.now()) / 60000));
            etaText = times.map(d => minutesAndLabel(d.toISOString()).label).join(" / ");
            status = "has";
          } else { etaText = "暫無班次"; status = "none"; }
        } else if (f.stop_id && String(f.company).startsWith("GMB")) {
          const matched = (uniqueRoutes || []).find(x => x.route.toUpperCase() === f.route && x.company === f.company);
          if (matched) {
            await ensureGmbRouteMeta(matched);
            if (matched.gmbRouteId) {
              const data = await BusAPI.getEta(f.company, f.stop_id, f.route, f.service_type || "1");
              const list = (data.data || []).filter(it => it.eta);
              if (list.length) {
                const times = list.map(it => new Date(it.eta)).sort((a, b) => a - b).slice(0, 2);
                minutes = Math.max(0, Math.round((times[0] - Date.now()) / 60000));
                etaText = times.map(d => minutesAndLabel(d.toISOString()).label).join(" / ");
                status = "has";
              } else { etaText = "暫無班次"; status = "none"; }
            }
          }
        }
      } catch (e) { etaText = "載入失敗"; status = "unknown"; }
      if (myToken !== homeRenderToken) return;
      setHomeRowEta(row, status, minutes, etaText);
      sortHomeRows(listEl);
    })();
  });
  favs.mtr.forEach((f, mtrIdx) => {
    const info = MTR_STATIONS[f.code];
    if (!info) return;
    const row = homeRowEl(
      `🚇 ${info.tc}站`,
      `${info.en} ｜ ${(MTR_STATION_LINES[f.code] || []).map(l => MTR_LINES[l].shortName).join(" / ")}`,
      null,
      () => { setMtrSheetState("half"); selectMtrStation(f.code, true); },
      { isFav: true, label: "取消收藏港鐵站", onToggle: () => toggleMtrFav(f.code) }
    );
    // 港鐵站本身成日有車：當有班次計（唔灰），排喺有班次嘅巴士之後、未知／冇班次之前
    row.dataset.homeOrder = String(favs.bus.length + mtrIdx);
    row.dataset.etaStatus = "mtr";
    row.dataset.etaMinutes = "Infinity";
    listEl.appendChild(row);
  });
  sortHomeRows(listEl);

  const recentsTitle = document.createElement("div");
  recentsTitle.className = "home-section-title";
  recentsTitle.textContent = "🕐 最近用過";
  body.appendChild(recentsTitle);
  const recentsEl = document.createElement("div");
  body.appendChild(recentsEl);
  renderRecentList(recentsEl);
}


/* ---------- 包裝 renderRouteList：未輸入時顯示主頁儀表板 ---------- */
var _origRenderRouteListForHome = renderRouteList;
renderRouteList = function () {
  const container = document.getElementById("routeList");
  const sheet = document.getElementById("bottom-sheet");
  if (container) delete container.dataset.homeDashboard;
  if (!currentRoute && !currentInput) {
    // 搜尋檢視只喺輸入期間維持；清返空就返去主頁儀表板
    if (homeSearchMode) homeSearchMode = false;
    homeView = "nearby";
    renderHomeDashboard();
    return;
  }
  if (sheet) sheet.classList.remove("home-dashboard");
  _origRenderRouteListForHome();
  // ★ UI 改善：路線列表每條加收藏星號（收藏成條路線，唔使入去先收藏）
  if (container) {
    container.querySelectorAll(".route-item").forEach(item => {
      const codeEl = item.querySelector(".route-code-text");
      if (!codeEl || item.querySelector(".btn-star")) return;
      const code = codeEl.textContent.trim().toUpperCase();
      const sample = (candidateRoutes || []).find(r => String(r.route).toUpperCase() === code)
        || (uniqueRoutes || []).find(r => String(r.route).toUpperCase() === code);
      if (!sample) return;
      const star = document.createElement("button");
      star.type = "button";
      star.className = "btn-star" + (isBusFav(sample, null) ? " is-fav" : "");
      star.textContent = isBusFav(sample, null) ? "★" : "☆";
      star.setAttribute("aria-label", `收藏 ${code} 號路線`);
      star.onclick = (ev) => {
        ev.stopPropagation();
        toggleBusFav(sample, null, "");
        star.classList.toggle("is-fav", isBusFav(sample, null));
        star.textContent = isBusFav(sample, null) ? "★" : "☆";
      };
      item.appendChild(star);
    });
  }
};

/* ---------- 港鐵站收藏星號（加喺揀站掣旁邊） ---------- */
(function initMtrFavStar() {
  const wrap = document.querySelector(".mtr-station-picker-wrap");
  if (!wrap || document.getElementById("btnMtrFavStar")) return;
  const star = document.createElement("button");
  star.type = "button";
  star.id = "btnMtrFavStar";
  star.className = "btn-star";
  star.textContent = "☆";
  star.setAttribute("aria-label", "收藏呢個港鐵站");
  const refresh = () => {
    if (!mtrSelectedSta) return;
    star.textContent = isMtrFav(mtrSelectedSta) ? "★" : "☆";
    star.classList.toggle("is-fav", isMtrFav(mtrSelectedSta));
  };
  star.onclick = () => {
    if (!mtrSelectedSta) return;
    toggleMtrFav(mtrSelectedSta);
    refresh();
  };
  wrap.appendChild(star);
  // 每次揀站都更新星號狀態
  const _origUpdateMtrBtn = updateMtrColorBtnUI;
  updateMtrColorBtnUI = function () { _origUpdateMtrBtn(); refresh(); };
  refresh();
})();

initEtaToggleButton();
