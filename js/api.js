/* =========================================================================
   Bus Transit — js/api.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L133–L455。
   載入順序 2/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：fetch / GMB 穿透請求、統一 BusAPI（KMB/CTB/GMB）、載入全港路線＋車站（Task 2：24 小時 IndexedDB 快取）
   ========================================================================= */
async function fetchJSON(url, retries = 3, delayMs = 250) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      if (i === retries - 1) throw e;
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

// 專線小巴 API 請求器（優先直連，若遇 CORS 自動切換 allorigins / codetabs 通道）
async function fetchGmbApi(url, useCache = true) {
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

  // 1) 嘗試直連（擺上網 http/https 時最快）
  if (window.location.protocol !== "file:") {
    try {
      const r1 = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
      if (r1.ok) data = await r1.json();
    } catch (e) {}
  }

  // 2) 若被 CORS 攔截，自動用 allorigins /get 穿透
  if (!data) {
    try {
      const r2 = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(url)}&_=${useCache ? 1 : Date.now()}`);
      if (r2.ok) {
        const wrap = await r2.json();
        if (wrap && wrap.contents) {
          data = typeof wrap.contents === "string" ? JSON.parse(wrap.contents) : wrap.contents;
        }
      }
    } catch (e) {}
  }

  // 3) 第三後備通道
  if (!data) {
    try {
      const r3 = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`);
      if (r3.ok) data = await r3.json();
    } catch (e) {}
  }

  if (!data) throw new Error("GMB API unreachable: " + url);

  if (useCache) {
    try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
  }
  return data;
}

// 按需拉取小巴路線嘅真實 route_id 與雙向總站名稱
async function ensureGmbRouteMeta(routeObj) {
  if (!routeObj || !isGmbCompany(routeObj.company)) return routeObj;
  if (routeObj.gmbRouteId && routeObj.gmbDirections) return routeObj;

  const region = routeObj.gmbRegion || routeObj.company.replace("GMB-", "");
  const cacheKey = `${region}-${routeObj.route}`;

  if (gmbRouteDetailCache.has(cacheKey)) {
    Object.assign(routeObj, gmbRouteDetailCache.get(cacheKey));
    return routeObj;
  }

  try {
    const res = await fetchGmbApi(`${GMB_BASE}/route/${region}/${routeObj.route}`, true);
    const variants = (res && Array.isArray(res.data)) ? res.data : [];
    if (variants.length > 0) {
      const mainVar = variants.find(v => v.directions && v.directions.length > 0) || variants[0];
      const dirs = mainVar.directions || [];
      const dir1 = dirs.find(d => d.route_seq === 1) || dirs[0];
      const dir2 = dirs.find(d => d.route_seq === 2) || dirs[1];

      const meta = {
        gmbRouteId: mainVar.route_id,
        gmbDirections: dirs,
        orig_tc: dir1 ? dir1.orig_tc : routeObj.orig_tc,
        dest_tc: dir1 ? dir1.dest_tc : (dir2 ? dir2.orig_tc : routeObj.dest_tc),
        gmbOutTerm: dir1 ? dir1.dest_tc : routeObj.dest_tc,
        gmbInTerm: dir2 ? dir2.dest_tc : (dir1 ? dir1.orig_tc : routeObj.orig_tc)
      };
      gmbRouteDetailCache.set(cacheKey, meta);
      Object.assign(routeObj, meta);
    }
  } catch (e) {
    console.warn("小巴路線詳情載入失敗:", cacheKey, e.message);
  }
  return routeObj;
}

function prefetchVisibleGmbOrigins(routesList, onDone) {
  const targets = (routesList || [])
    .filter(r => isGmbCompany(r.company) && !r.gmbRouteId && !gmbPrefetchLock.has(`${r.company}-${r.route}`))
    .slice(0, 8);

  if (!targets.length) return;
  targets.forEach(r => gmbPrefetchLock.add(`${r.company}-${r.route}`));

  Promise.all(targets.map(r => ensureGmbRouteMeta(r))).then(() => {
    if (typeof onDone === "function") onDone();
  });
}

/* ========== 統一 BusAPI (支援 KMB + CTB + GMB) ========== */

const BusAPI = {
  getRoute: async (company, route) => {
    const url = company === "KMB"
      ? `${API_BASE.KMB}/route/${route}`
      : `${API_BASE.CTB}/route/ctb/${route}`;
    return await fetchJSON(url);
  },

  getRouteStops: async (company, route, dir, serviceType = "1") => {
    if (!isGmbCompany(company)) {
      const url = company === "KMB"
        ? `${API_BASE.KMB}/route-stop/${route}/${dir}/${serviceType}`
        : `${API_BASE.CTB}/route-stop/ctb/${route}/${dir}`;
      return await fetchJSON(url);
    }

    let routeObj = (currentRoute && currentRoute.company === company && currentRoute.route === route)
      ? currentRoute
      : (transferRoute && transferRoute.company === company && transferRoute.route === route)
        ? transferRoute
        : uniqueRoutes.find(r => r.company === company && r.route === route);

    if (routeObj) await ensureGmbRouteMeta(routeObj);
    const gmbRouteId = routeObj ? routeObj.gmbRouteId : null;
    if (!gmbRouteId) return { data: [] };

    const routeSeq = dir === "outbound" ? 1 : 2;
    const hasDir = !routeObj.gmbDirections || routeObj.gmbDirections.some(d => d.route_seq === routeSeq);
    if (!hasDir) return { data: [] };

    const res = await fetchGmbApi(`${GMB_BASE}/route-stop/${gmbRouteId}/${routeSeq}`, true);
    const stops = (res && res.data && res.data.route_stops) ? res.data.route_stops : [];

    return {
      data: stops.map(s => {
        const sid = `GMB_${s.stop_id}`;
        gmbStopNameCache.set(sid, { name_tc: s.name_tc, name_en: s.name_en || "" });
        return {
          stop: sid,
          seq: s.stop_seq,
          name_tc: s.name_tc,
          name_en: s.name_en || ""
        };
      })
    };
  },

  getStop: async (company, stopId) => {
    if (!isGmbCompany(company) && !String(stopId).startsWith("GMB_")) {
      const url = company === "KMB"
        ? `${API_BASE.KMB}/stop/${stopId}`
        : `${API_BASE.CTB}/stop/${stopId}`;
      return await fetchJSON(url);
    }

    const rawStopId = String(stopId).replace(/^GMB_/, "");
    const cachedNames = gmbStopNameCache.get(String(stopId)) || {};

    try {
      const res = await fetchGmbApi(`${GMB_BASE}/stop/${rawStopId}`, true);
      const wgs = res && res.data && res.data.coordinates && res.data.coordinates.wgs84
        ? res.data.coordinates.wgs84
        : null;
      return {
        data: {
          stop: String(stopId),
          name_tc: cachedNames.name_tc || `(小巴站) ${rawStopId}`,
          name_en: cachedNames.name_en || "",
          lat: wgs ? String(wgs.latitude) : null,
          long: wgs ? String(wgs.longitude) : null
        }
      };
    } catch (e) {
      return {
        data: {
          stop: String(stopId),
          name_tc: cachedNames.name_tc || `(小巴站) ${rawStopId}`,
          name_en: cachedNames.name_en || "",
          lat: null,
          long: null
        }
      };
    }
  },

  getEta: async (company, stopId, route, serviceType = "1") => {
    if (!isGmbCompany(company) && !String(stopId).startsWith("GMB_")) {
      const url = company === "KMB"
        ? `${API_BASE.KMB}/eta/${stopId}/${route}/${serviceType}`
        : `${API_BASE.CTB}/eta/ctb/${stopId}/${route}`;
      return await fetchJSON(url);
    }

    let routeObj = (currentRoute && currentRoute.company === company && currentRoute.route === route)
      ? currentRoute
      : (transferRoute && transferRoute.company === company && transferRoute.route === route)
        ? transferRoute
        : uniqueRoutes.find(r => r.company === company && r.route === route);

    if (routeObj && !routeObj.gmbRouteId) await ensureGmbRouteMeta(routeObj);
    const gmbRouteId = routeObj ? routeObj.gmbRouteId : null;
    if (!gmbRouteId) return { data: [] };

    const rawStopId = String(stopId).replace(/^GMB_/, "");
    const res = await fetchGmbApi(`${GMB_BASE}/eta/route-stop/${gmbRouteId}/${rawStopId}`, false);
    const rawData = res ? res.data : null;
    const groups = Array.isArray(rawData) ? rawData : (rawData ? [rawData] : []);

    const flatEtas = [];
    groups.forEach(g => {
      const dirCode = g.route_seq === 2 ? "I" : "O";
      const etaArr = Array.isArray(g.eta) ? g.eta : [];
      etaArr.forEach(item => {
        if (item.timestamp) {
          flatEtas.push({
            eta: item.timestamp,
            rmk_tc: item.remarks_tc || "",
            seq: g.stop_seq,
            dir: dirCode,
            eta_seq: item.eta_seq
          });
        }
      });
    });

    return { data: flatEtas };
  }
};

/* ========== 載入全港九巴 + 城巴 + 專線小巴路線 ========== */

// ★ Task 2：路線＋車站清單 24 小時 IndexedDB 快取（照抄 js/fare.js 車費庫模式：
// BusFareCacheDB / hk_fares_v3）。九巴＋城巴路線清單同全港九巴車站清單每次開 App
// 都重新拉 4 個 API，宜家第一次拉完會存起，24 小時內再開 App 直接用快取。
// 快取失效 / 讀唔到 / 寫唔到（例如 quota）都會靜靜跌返去上網拉，唔阻啟動。
const BUS_DATA_CACHE_TTL_MS = 86400000; // 24 小時
function getBusDataFromIndexedDB() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("BusDataCacheDB", 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore("busdata");
      req.onsuccess = e => {
        const db = e.target.result;
        const tx = db.transaction("busdata", "readonly");
        const getReq = tx.objectStore("busdata").get("bus_data_v1");
        getReq.onsuccess = () => resolve(getReq.result || null);
        getReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
}
function saveBusDataToIndexedDB(data) {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open("BusDataCacheDB", 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore("busdata");
      req.onsuccess = e => {
        const db = e.target.result;
        const tx = db.transaction("busdata", "readwrite");
        tx.objectStore("busdata").put(data, "bus_data_v1");
        tx.oncomplete = () => resolve(true);
      };
      req.onerror = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}

async function loadAllBusData() {
  // ★ Task 2：先試快取，命中就唔使再拉九巴 / 城巴 / 小巴 4 個 API。
  try {
    const cached = await getBusDataFromIndexedDB();
    if (cached && Date.now() - cached.ts < BUS_DATA_CACHE_TTL_MS
        && Array.isArray(cached.routes) && Array.isArray(cached.stops)) {
      allStopsMap = new Map(cached.stops);
      routesByStopId = {};
      console.log(`✅ 路線由快取載入：共 ${cached.routes.length} 條（${Math.round((Date.now() - cached.ts) / 60000)} 分鐘前快取）`);
      return cached.routes;
    }
  } catch (e) { /* 快取讀唔到就照常上網拉，唔阻啟動 */ }

  const [kmbRouteRes, kmbStopRes, ctbRouteRes, gmbRouteRes] = await Promise.allSettled([
    fetchJSON(`${KMB_BASE}/route/`, 3, 400),
    fetchJSON(`${KMB_BASE}/stop/`, 3, 400),
    fetchJSON(`${CTB_BASE}/route/ctb`, 3, 400),
    fetchGmbApi(`${GMB_BASE}/route`, true)
  ]);

  const loadedRoutes = [];
  const routeMap = new Map();
  allStopsMap = new Map();
  routesByStopId = {};

  // 1. 九巴
  if (kmbRouteRes.status === "fulfilled" && kmbRouteRes.value) {
    for (const r of (kmbRouteRes.value.data || [])) {
      const key = `KMB-${r.route}-${r.service_type || "1"}`;
      if (!routeMap.has(key)) {
        const obj = { company: "KMB", route: r.route, bound: null, service_type: r.service_type || "1", orig_tc: r.orig_tc, dest_tc: r.dest_tc };
        routeMap.set(key, obj);
        loadedRoutes.push(obj);
      }
    }
  }
  if (kmbStopRes.status === "fulfilled" && kmbStopRes.value) {
    (kmbStopRes.value.data || []).forEach(s => allStopsMap.set(s.stop, { ...s, company: "KMB" }));
  }

  // 2. 城巴
  if (ctbRouteRes.status === "fulfilled" && ctbRouteRes.value) {
    for (const r of (ctbRouteRes.value.data || [])) {
      const key = `CTB-${r.route}`;
      if (!routeMap.has(key)) {
        const obj = { company: "CTB", route: r.route, bound: null, service_type: "", orig_tc: r.orig_tc, dest_tc: r.dest_tc };
        routeMap.set(key, obj);
        loadedRoutes.push(obj);
      }
    }
  }

  // 3. 專線小巴（優先用政府 API 動態結果；若失敗自動用 FALLBACK_GMB_ROUTES 保底）
  const gmbRegions = (gmbRouteRes.status === "fulfilled" && gmbRouteRes.value && gmbRouteRes.value.data && gmbRouteRes.value.data.routes)
    ? gmbRouteRes.value.data.routes
    : FALLBACK_GMB_ROUTES;

  let gmbCount = 0;
  ["HKI", "KLN", "NT"].forEach(reg => {
    const list = gmbRegions[reg] || [];
    const coCode = `GMB-${reg}`;
    list.forEach(rCode => {
      const cleanCode = String(rCode).toUpperCase();
      const key = `${coCode}-${cleanCode}`;
      if (!routeMap.has(key)) {
        const obj = {
          company: coCode,
          gmbRegion: reg,
          route: cleanCode,
          bound: null,
          service_type: "1",
          orig_tc: getGmbRegionName(coCode),
          dest_tc: "專線小巴"
        };
        routeMap.set(key, obj);
        loadedRoutes.push(obj);
        gmbCount++;
      }
    });
  });

  // ★ Task 2：背景儲存今次拉返嚟嘅路線＋車站清單落 IndexedDB，寫失敗唔阻主流程。
  // 注意：allStopsMap 呢一刻只有九巴車站（城巴 / 小巴站係按需再拉），同原版一致。
  saveBusDataToIndexedDB({ ts: Date.now(), routes: loadedRoutes, stops: [...allStopsMap.entries()] }).catch(() => {});
  console.log(`✅ 路線載入完成：共 ${loadedRoutes.length} 條（含 ${gmbCount} 條專線小巴）`);
  return loadedRoutes;
}

