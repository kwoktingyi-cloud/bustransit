/* =========================================================================
   Bus Transit — js/fare.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L4582–L5167。
   載入順序 13/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：全港分段車費庫（IndexedDB 快取）、車費掛鈎 monkey-patch、Part A 修正（GMB 直連、1.5x 步速）
   ========================================================================= */
/* =========================================================================
   ★ 全港九巴 + 城巴 + 專線小巴「每個站分段車費 (Fares)」自動掛載模組
   數據來源：運輸署 / hkbus 開源車費整合庫 (支援雙 CDN 自動備援 + 本地快取)
   ========================================================================= */

var hkFareRouteList = null; // 儲存 routeFareList 入面嘅 routeList
var hkFareStopList = null;  // ★ 新增：儲存全港九巴/城巴/小巴車站 { name, lat, lon }
var fareLoadingPromise = null;

async function loadHkFareDatabase() {
  if (hkFareRouteList && hkFareStopList) return hkFareRouteList;
  if (fareLoadingPromise) return fareLoadingPromise;

  fareLoadingPromise = (async () => {
    try {
      const cached = await getFareFromIndexedDB();
      if (cached && Date.now() - cached.ts < 86400000 && cached.routeList && cached.stopList) {
        hkFareRouteList = cached.routeList;
        hkFareStopList = cached.stopList;
        refreshAllVisibleStopFares();
        return hkFareRouteList;
      }
    } catch (e) {}

    const urls = [
      "https://data.hkbus.app/routeFareList.min.json",
      "https://cdn.jsdelivr.net/gh/hkbus/hk-bus-crawling@gh-pages/routeFareList.min.json"
    ];

    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const json = await res.json();
        if (json && json.routeList) {
          const slimList = {};
          for (const [k, v] of Object.entries(json.routeList)) {
            if (v && v.stops && Object.keys(v.stops).length > 0) {
              slimList[k] = {
                route: String(v.route || "").toUpperCase(),
                co: v.co || [],
                orig: v.orig ? v.orig.zh : "",
                dest: v.dest ? v.dest.zh : "",
                gtfsId: v.gtfsId || "",
                serviceType: v.serviceType || "1",
                bound: v.bound || {},
                stops: v.stops || {},
                fares: Array.isArray(v.fares) ? v.fares : []
              };
            }
          }
          const slimStops = {};
          if (json.stopList) {
            for (const [sid, s] of Object.entries(json.stopList)) {
              const loc = s && s.location;
              if (loc && isFinite(loc.lat) && isFinite(loc.lng)) {
                slimStops[sid] = {
                  name: (s.name && s.name.zh) ? s.name.zh : sid,
                  name_en: (s.name && s.name.en) ? s.name.en : "",
                  lat: Number(loc.lat),
                  lon: Number(loc.lng)
                };
              }
            }
          }
          hkFareRouteList = slimList;
          hkFareStopList = slimStops;
          saveFareToIndexedDB({ ts: Date.now(), routeList: slimList, stopList: slimStops }).catch(() => {});
          console.log("💰 成功載入全港巴士及小巴分段車費與車站座標庫！");
          refreshAllVisibleStopFares();
          return hkFareRouteList;
        }
      } catch (e) {
        console.warn("車費庫來源切換中:", url, e.message);
      }
    }
    return null;
  })();

  return fareLoadingPromise;
}

function getFareFromIndexedDB() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("BusFareCacheDB", 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
      req.onsuccess = e => {
        const db = e.target.result;
        const tx = db.transaction("fares", "readonly");
        const getReq = tx.objectStore("fares").get("hk_fares_v3");
        getReq.onsuccess = () => resolve(getReq.result || null);
        getReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
}

function saveFareToIndexedDB(data) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("BusFareCacheDB", 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
      req.onsuccess = e => {
        const db = e.target.result;
        const tx = db.transaction("fares", "readwrite");
        tx.objectStore("fares").put(data, "hk_fares_v3");
        tx.oncomplete = () => resolve(true);
      };
      req.onerror = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}


// 2. 根據路線、公司及當前站點序列，精準配對該方向嘅每個站分段車費陣列
function findFaresArrayForRouteStops(routeObj, stopsArray) {
  if (!hkFareRouteList || !routeObj || !stopsArray || !stopsArray.length) return null;

  const targetRouteCode = String(routeObj.route || "").toUpperCase();
  const isGmb = isGmbCompany(routeObj.company);
  const coKey = isGmb ? "gmb" : (routeObj.company === "CTB" ? "ctb" : "kmb");

  // 將當前方向嘅站點 ID 轉為純 ID 集合（小巴去掉 GMB_ 前綴）
  const currentStopIds = stopsArray.map(s => String(s.stop_id || "").replace(/^GMB_/, ""));
  const currentStopSet = new Set(currentStopIds);

  let bestEntry = null;
  let bestScore = -1;

  for (const entry of Object.values(hkFareRouteList)) {
    if (entry.route !== targetRouteCode) continue;
    if (!entry.co.includes(coKey) && !(coKey !== "gmb" && (entry.co.includes("kmb") || entry.co.includes("ctb")))) continue;

    let score = 0;

    // (A) 如果係小巴而且有 gmbRouteId，直接對比 gtfsId 最準
    if (isGmb && routeObj.gmbRouteId && String(entry.gtfsId) === String(routeObj.gmbRouteId)) {
      score += 50;
    }

    // (B) 對比站點 ID 重疊數量（同時區分往返方向與小巴分區）
    const entryStops = entry.stops[coKey] || entry.stops.kmb || entry.stops.ctb || entry.stops.gmb || [];
    let matchCount = 0;
    entryStops.forEach(sid => {
      if (currentStopSet.has(String(sid))) matchCount++;
    });
    score += matchCount * 10;

    // (C) 對比首尾站方向順序（確保循環線或雙向線無掉轉方向）
    if (entryStops.length >= 2 && currentStopIds.length >= 2) {
      if (String(entryStops[0]) === currentStopIds[0]) score += 25;
      if (String(entryStops[entryStops.length - 1]) === currentStopIds[currentStopIds.length - 1]) score += 25;
    }

    // (D) 終點站名稱關鍵字輔助對齊
    const lastStopName = stripBracketCode(stopsArray[stopsArray.length - 1].name_tc || "");
    if (lastStopName && entry.dest && lastStopName.includes(entry.dest.substring(0, 2))) {
      score += 15;
    }

    if (score > bestScore && score > 0) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestEntry ? bestEntry.fares : null;
}

// 查詢某條路線嘅最高（全程）車費，供 Step 1 搜尋列表顯示
function getMaxFareForRouteObj(routeObj) {
  if (!hkFareRouteList || !routeObj) return null;
  const targetRouteCode = String(routeObj.route || "").toUpperCase();
  const isGmb = isGmbCompany(routeObj.company);
  const coKey = isGmb ? "gmb" : (routeObj.company === "CTB" ? "ctb" : "kmb");

  for (const entry of Object.values(hkFareRouteList)) {
    if (entry.route !== targetRouteCode) continue;
    if (!entry.co.includes(coKey)) continue;
    if (isGmb && routeObj.gmbRouteId && String(entry.gtfsId) !== String(routeObj.gmbRouteId)) continue;
    if (entry.fares && entry.fares[0]) return entry.fares[0];
  }
  return null;
}

// 3. 將每個站嘅分段車費章 ($X.X) 掛上第一程同第二程嘅車站列表
function decorateStopListWithFares(containerSelector, routeObj, stopsArray) {
  if (!hkFareRouteList || !routeObj || !stopsArray || !stopsArray.length) return;
  const fares = findFaresArrayForRouteStops(routeObj, stopsArray);
  if (!fares || !fares.length) return;

  const stopEls = document.querySelectorAll(`${containerSelector} .stop-item`);
  stopEls.forEach((el, idx) => {
    const titleDiv = el.querySelector(".stop-title");
    if (!titleDiv) return;

    let badge = titleDiv.querySelector(".stop-fare-badge");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "stop-fare-badge";
      // 插喺站名後面、「轉車」掣前面
      const firstSpan = titleDiv.querySelector("span");
      if (firstSpan && firstSpan.nextSibling) {
        titleDiv.insertBefore(badge, firstSpan.nextSibling);
      } else {
        titleDiv.appendChild(badge);
      }
    }

    // 尾站係落車總站，唔收上車車費；其餘各站顯示對應分段車費
    if (idx >= stopsArray.length - 1) {
      badge.textContent = "總站";
      badge.classList.add("is-terminal");
      el.dataset.fare = "0";
    } else {
      const fareVal = fares[Math.min(idx, fares.length - 1)];
      if (fareVal) {
        badge.textContent = `$${fareVal}`;
        badge.classList.remove("is-terminal");
        el.dataset.fare = String(fareVal);
      }
    }
  });
}

// 喺 Step 4 轉車步行提示框自動加埋「兩程車費總和」
function updateCombinedTransferFareText() {
  const walkInfoDiv = document.getElementById("transferWalkInfo");
  if (!walkInfoDiv || !walkInfoDiv.textContent) return;
  if (walkInfoDiv.textContent.includes("💰")) return;

  const leg1El = originStopId
    ? document.querySelector(`#stopList .stop-item[data-stop-id="${originStopId}"]`)
    : null;
  const leg2El = transferCurrentStopId
    ? document.querySelector(`#transferStopList .stop-item[data-stop-id="${transferCurrentStopId}"]`)
    : null;

  const f1 = leg1El && leg1El.dataset.fare ? parseFloat(leg1El.dataset.fare) : NaN;
  const f2 = leg2El && leg2El.dataset.fare ? parseFloat(leg2El.dataset.fare) : NaN;

  if (isFinite(f1) && f1 > 0 && isFinite(f2) && f2 > 0) {
    const total = (f1 + f2).toFixed(1).replace(/\.0$/, "");
    walkInfoDiv.textContent += ` ｜ 💰 車費：$${f1} + $${f2} = $${total}`;
  }
}

function refreshAllVisibleStopFares() {
  if (currentRoute && routeStops && routeStops.length) {
    decorateStopListWithFares("#stopList", currentRoute, routeStops);
  }
  if (transferRoute && transferRouteStops && transferRouteStops.length) {
    decorateStopListWithFares("#transferStopList", transferRoute, transferRouteStops);
    updateCombinedTransferFareText();
  }
  if (!currentRoute && currentInput) {
    renderRouteList();
  }
}

// 4. 掛鈎現有嘅 renderStopList、renderTransferStopList、selectTransferStop 同 createTwoLineRouteItemDOM
const _origRenderStopListForFare = renderStopList;
renderStopList = function() {
  _origRenderStopListForFare();
  decorateStopListWithFares("#stopList", currentRoute, routeStops);
};

const _origRenderTransferStopListForFare = renderTransferStopList;
renderTransferStopList = function() {
  _origRenderTransferStopListForFare();
  decorateStopListWithFares("#transferStopList", transferRoute, transferRouteStops);
};

const _origSelectTransferStopForFare = selectTransferStop;
selectTransferStop = async function(stopId, seq) {
  await _origSelectTransferStopForFare(stopId, seq);
  decorateStopListWithFares("#transferStopList", transferRoute, transferRouteStops);
  updateCombinedTransferFareText();
};

if (typeof createTwoLineRouteItemDOM === "function") {
  const _origCreateTwoLine = createTwoLineRouteItemDOM;
  createTwoLineRouteItemDOM = function(routeCode, cosArray, origText, destText, sampleObj) {
    const res = _origCreateTwoLine(routeCode, cosArray, origText, destText);
    const sample = sampleObj || uniqueRoutes.find(r => r.route === routeCode && cosArray.includes(r.company));
    const maxFare = getMaxFareForRouteObj(sample);
    if (maxFare) {
      const topRow = res.div.querySelector(".route-row-top");
      if (topRow) {
        const fareTag = document.createElement("span");
        fareTag.className = "route-fare-tag";
        fareTag.textContent = `$${maxFare}`;
        topRow.appendChild(fareTag);
      }
    }
    return res;
  };
}

// 啟動時喺背景載入全港車費表
loadHkFareDatabase();


/* =========================================================================
   ★ 全合一升級模組 (v7.3 修正版)：
   1) 修復香港政府官方地址查詢新域名 (https://www.als.gov.hk/lookup)
   2) 強制清除 index.html 殘留舊導航視窗再重建，確保導航頁每粒 Button 都撳到
   3) 搜尋同時檢索全港巴士/小巴站 + 港鐵站並分開配額，唔再只出港鐵站
   4) 地圖港鐵站改為 24x24px 圓形（同巴士站一樣大細）＋ 白色港鐵 Logo SVG（走「鐵」字）
   5) 修復 entry.dest.substring 報錯 + 專線小巴直連 + 1.5 倍步速 + 通知顯示座標
   ========================================================================= */

/* ---------- Part A：修復 findFaresArrayForRouteStops 報錯、GMB 直連與 1.5x 步速 ---------- */

findFaresArrayForRouteStops = function (routeObj, stopsArray) {
  if (!hkFareRouteList || !routeObj || !stopsArray || !stopsArray.length) return null;

  const targetRouteCode = String(routeObj.route || "").toUpperCase();
  const isGmb = isGmbCompany(routeObj.company);
  const coKey = isGmb ? "gmb" : (routeObj.company === "CTB" ? "ctb" : "kmb");

  const currentStopIds = stopsArray.map(s => String(s.stop_id || "").replace(/^GMB_/, ""));
  const currentStopSet = new Set(currentStopIds);

  let bestEntry = null;
  let bestScore = -1;

  for (const entry of Object.values(hkFareRouteList)) {
    if (!entry) continue;
    if (String(entry.route || "").toUpperCase() !== targetRouteCode) continue;
    const cos = Array.isArray(entry.co) ? entry.co : [];
    if (!cos.includes(coKey) && !(coKey !== "gmb" && (cos.includes("kmb") || cos.includes("ctb")))) continue;

    let score = 0;
    if (isGmb && routeObj.gmbRouteId && String(entry.gtfsId || "") === String(routeObj.gmbRouteId)) {
      score += 50;
    }

    const stopsObj = entry.stops || {};
    const entryStops = stopsObj[coKey] || stopsObj.kmb || stopsObj.ctb || stopsObj.gmb || [];
    let matchCount = 0;
    entryStops.forEach(sid => {
      if (currentStopSet.has(String(sid))) matchCount++;
    });
    score += matchCount * 10;

    if (entryStops.length >= 2 && currentStopIds.length >= 2) {
      if (String(entryStops[0]) === currentStopIds[0]) score += 25;
      if (String(entryStops[entryStops.length - 1]) === currentStopIds[currentStopIds.length - 1]) score += 25;
    }

    const destStr = typeof entry.dest === "string"
      ? entry.dest
      : (entry.dest && typeof entry.dest.zh === "string" ? entry.dest.zh : "");
    const lastStopName = stripBracketCode(stopsArray[stopsArray.length - 1].name_tc || "");
    if (lastStopName && destStr && lastStopName.includes(destStr.substring(0, 2))) {
      score += 15;
    }

    if (score > bestScore && score > 0) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestEntry && Array.isArray(bestEntry.fares) ? bestEntry.fares : null;
};

fetchGmbApi = async function (url, useCache = true) {
  const cacheKey = "gmb_api_" + url;
  if (useCache) {
    try {
      const c = localStorage.getItem(cacheKey);
      if (c) {
        const parsed = JSON.parse(c);
        if (Date.now() - parsed.ts < 86400000 && parsed.data) return parsed.data;
      }
    } catch (e) {}
  }

  let data = null;

  try {
    const ctrl1 = new AbortController();
    const t1 = setTimeout(() => ctrl1.abort(), 4500);
    const r1 = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: ctrl1.signal });
    clearTimeout(t1);
    if (r1.ok) data = await r1.json();
  } catch (e) {}

  if (!data) {
    try {
      const ctrl2 = new AbortController();
      const t2 = setTimeout(() => ctrl2.abort(), 3500);
      const r2 = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`, { signal: ctrl2.signal });
      clearTimeout(t2);
      if (r2.ok) data = await r2.json();
    } catch (e) {}
  }

  if (!data) throw new Error("GMB API unreachable: " + url);

  if (useCache) {
    try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
  }
  return data;
};

var WALK_TIME_MULTIPLIER = 1.5;

function calcWalkMinutes15x(distMeters) {
  if (!isFinite(distMeters) || distMeters <= 0) return 0;
  return (distMeters / (5000 / 60)) * WALK_TIME_MULTIPLIER;
}

walkingMinutesBetweenStops = function (stopIdA, stopIdB) {
  if (!stopIdA || !stopIdB) return null;
  if (stopIdA === stopIdB) return 0;
  const infoA = allStopsMap.get(stopIdA);
  const infoB = allStopsMap.get(stopIdB);
  if (!infoA || !infoB) return null;
  const lat1 = parseFloat(infoA.lat), lon1 = parseFloat(infoA.long);
  const lat2 = parseFloat(infoB.lat), lon2 = parseFloat(infoB.long);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  const distMeters = haversineDistanceMeters(lat1, lon1, lat2, lon2);
  if (!isFinite(distMeters) || distMeters <= 0) return 0;
  return calcWalkMinutes15x(distMeters);
};

drawUserWalkRouteToStop = async function (stopId) {
  const walkBox = document.getElementById("userWalkInfo");
  if (userToStopRouteLayer && map && map.hasLayer(userToStopRouteLayer)) {
    map.removeLayer(userToStopRouteLayer);
    userToStopRouteLayer = null;
  }
  if (!stopId || userLat == null || userLon == null) {
    currentWalkDistMeters = null;
    currentWalkMinutes = null;
    if (walkBox) walkBox.textContent = "";
    return;
  }

  const stopInfo = allStopsMap.get(stopId);
  const stopObj = routeStops.find(s => s.stop_id === stopId);
  if (!stopInfo) return;

  const sLat = parseFloat(stopInfo.lat), sLon = parseFloat(stopInfo.long);
  if (!isFinite(sLat) || !isFinite(sLon)) return;

  const straightDist = haversineDistanceMeters(userLat, userLon, sLat, sLon);
  const stopName = stopObj ? stripBracketCode(stopObj.name_tc) : stripBracketCode(stopInfo.name_tc || "車站");

  currentWalkDistMeters = Math.round(straightDist * 1.2);
  currentWalkMinutes = currentWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(currentWalkDistMeters)));

  if (walkBox) walkBox.textContent = `🚶 由你位置行去「${stopName}」：計算實際步程中...`;

  if (straightDist < 15000) {
    try {
      const coordsStr = `${userLon.toFixed(6)},${userLat.toFixed(6)};${sLon.toFixed(6)},${sLat.toFixed(6)}`;
      const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&geometries=geojson`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.routes && data.routes[0]) {
          const r = data.routes[0];
          const coords = r.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
          userToStopRouteLayer = L.polyline(coords, {
            color: "#9333ea", weight: 5, dashArray: "6, 8", opacity: 0.9
          }).addTo(map);

          currentWalkDistMeters = Math.round(r.distance || straightDist);
          currentWalkMinutes = currentWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(currentWalkDistMeters)));
          if (walkBox) {
            walkBox.textContent = `🚶 由你位置行去「${stopName}」：約 ${currentWalkMinutes} 分鐘（實際步程 ${currentWalkDistMeters} 米）`;
          }
          return;
        }
      }
    } catch (e) {}
  }

  if (walkBox) {
    walkBox.textContent = `🚶 由你位置行去「${stopName}」：約 ${currentWalkMinutes} 分鐘（約 ${currentWalkDistMeters} 米）`;
  }
};

refreshWalkDistanceForOrigin = async function () {
  const stopCoords = getOriginStopLatLng();
  if (!stopCoords || userLat == null || userLon == null) return;

  const straightDist = haversineDistanceMeters(userLat, userLon, stopCoords.lat, stopCoords.lon);
  currentWalkDistMeters = Math.round(straightDist * 1.2);
  currentWalkMinutes = currentWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(currentWalkDistMeters)));

  if (straightDist >= 15 && straightDist < 15000) {
    try {
      const coordsStr = `${userLon.toFixed(6)},${userLat.toFixed(6)};${stopCoords.lon.toFixed(6)},${stopCoords.lat.toFixed(6)}`;
      const res = await fetch(
        `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&geometries=geojson`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const routeData = await res.json();
        if (routeData && routeData.routes && routeData.routes[0]) {
          const r = routeData.routes[0];
          currentWalkDistMeters = Math.round(r.distance || straightDist);
          currentWalkMinutes = currentWalkDistMeters < 20 ? 0 : Math.max(1, Math.round(calcWalkMinutes15x(currentWalkDistMeters)));

          const coords = r.geometry.coordinates.map(([lon, lat]) => [lat, lon]);
          if (userToStopRouteLayer && map && map.hasLayer(userToStopRouteLayer)) {
            userToStopRouteLayer.setLatLngs(coords);
          }
        }
      }
    } catch (e) {}
  }

  const walkBox = document.getElementById("userWalkInfo");
  if (walkBox) {
    walkBox.textContent = `🚶 由你位置行去「${stopCoords.name}」：約 ${currentWalkMinutes} 分鐘（實際步程 ${currentWalkDistMeters} 米）`;
  }
};

const _baseUpdateBusNoti = updatePersistentTrackingNotification;
updatePersistentTrackingNotification = async function () {
  if (!selectedEtaTime || !currentRoute || !originStopId) {
    const banner = document.getElementById("live-track-banner");
    if (banner && !mtrActiveTracking) banner.classList.remove("active");
    stopPersistentTrackingNotification();
    return;
  }

  await _baseUpdateBusNoti();

  const stopCoords = getOriginStopLatLng();
  const diffMin = Math.round((selectedEtaTime - new Date()) / 60000);
  if (diffMin < 0) return;

  const dirTerm = currentDirection === "inbound"
    ? (inboundTerminalName !== "?" ? inboundTerminalName : stripBracketCode(currentRoute.dest_tc))
    : (outboundTerminalName !== "?" ? outboundTerminalName : stripBracketCode(currentRoute.orig_tc));
  const hhmmStr = formatTimeHHMM(selectedEtaTime);

  const banner = document.getElementById("live-track-banner");
  if (banner) {
    banner.classList.add("active");
    const rEl = document.getElementById("ltbRoute");
    const sEl = document.getElementById("ltbStop");
    const eEl = document.getElementById("ltbEta");
    const dEl = document.getElementById("ltbWalkDist");
    const tEl = document.getElementById("ltbWalkTime");
    if (rEl) rEl.textContent = `🚌 ${currentRoute.route} (往${dirTerm})`;
    if (sEl) sEl.textContent = stopCoords ? stopCoords.name : "";
    if (eEl) eEl.textContent = diffMin <= 0 ? `即將到達 (${hhmmStr})` : `下班車：${diffMin} 分鐘 (${hhmmStr})`;
    if (dEl) dEl.textContent = currentWalkDistMeters != null ? `步程 ${currentWalkDistMeters} 米` : "定位計算中";
    if (tEl) tEl.textContent = currentWalkMinutes != null ? `步行約 ${currentWalkMinutes} 分鐘` : "--";
  }

  if (stopCoords && "Notification" in window && Notification.permission === "granted") {
    const titleText = `${currentRoute.route} (往${dirTerm})`;
    const etaLine = diffMin <= 0 ? `即將到達 (${hhmmStr})` : `${diffMin} 分鐘 (${hhmmStr})`;
    const bodyLines = [stopCoords.name, etaLine];
    if (currentWalkDistMeters != null && currentWalkMinutes != null) {
      bodyLines.push(
        currentWalkDistMeters < 20
          ? `已到達車站附近 (${currentWalkDistMeters}米)`
          : `距離${currentWalkDistMeters}米 (${currentWalkMinutes}分鐘)`
      );
    }
    bodyLines.push(`座標: ${stopCoords.lat.toFixed(6)}, ${stopCoords.lon.toFixed(6)}`);

    const badgeIconUrl = createCountdownBadgeIcon(diffMin, currentRoute.route, hhmmStr);
    const options = { body: bodyLines.join("\n"), icon: badgeIconUrl, tag: "bus-eta-tracker", renotify: false, requireInteraction: true };
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) { await reg.showNotification(titleText, options); return; }
      }
      activeBusNotification = new Notification(titleText, options);
    } catch (e) {}
  }
};


