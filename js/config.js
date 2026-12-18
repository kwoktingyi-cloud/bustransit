/* =========================================================================
   Bus Transit — js/config.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L1–L132。
   載入順序 1/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：全域設定、API 基底網址、全域狀態變數、OSRM 快取上限（Task 2）
   ========================================================================= */
/* =========================================================================
   KMB (九巴) + CTB (城巴) + GMB (專線小巴) 實時到站與轉車導航系統
   （100% 清理重複 Function 完整版）
   ========================================================================= */

const KMB_BASE = "https://data.etabus.gov.hk/v1/transport/kmb";
const CTB_BASE = "https://rt.data.gov.hk/v2/transport/citybus";
const GMB_BASE = "https://data.etagmb.gov.hk";

const API_BASE = {
  KMB: KMB_BASE,
  CTB: CTB_BASE,
  GMB: GMB_BASE
};

// 全域狀態變數
let allRoutes = [];
let uniqueRoutes = [];
let allStopsMap = new Map();
let currentRoute = null;
let currentServiceType = "1";
let currentDirection = null;
let currentDirectionCode = null;
let routeStops = [];
let inboundTerminalName = "?";
let outboundTerminalName = "?";
let currentInput = "";
let candidateRoutes = [];
let currentStopId = null;
let keyboardHidden = false;
let mainSummaryTimer = null;
let selectedStopEtaTimer = null;
let transferEtaTimer = null;

// 注意：mainSummaryTimer 宜家係 setTimeout 鏈（見 js/core.js Task 2），
// 但 clearInterval / clearTimeout 共用同一個瀏覽器 timer 池，
// 所以呢度用 clearInterval 一樣清得到，唔使改。
function clearMainTimers() {
  if (mainSummaryTimer) { clearInterval(mainSummaryTimer); mainSummaryTimer = null; }
  if (selectedStopEtaTimer) { clearInterval(selectedStopEtaTimer); selectedStopEtaTimer = null; }
}

let mode = "normal"; // normal | interchange_pick | interchange_pair
let originStopId = null;
let originSeq = null;
let transferStopId = null;
let transferSeq = null;
let transferStopName = null;
let currentTransferStopId = null;
let currentTransferSeq = null;

let transferRoute = null;
let transferServiceType = "1";
let transferDirection = null;
let transferDirectionCode = null;
let transferRouteStops = [];
let transferCurrentStopId = null;
let transferEtaTimesByStop = {};
let transferCurrentInput = "";
let transferCandidateRoutes = [];
let transferKeyboardHidden = false;

let routesByStopId = {};
let etaTimesByStop = {};
let cumulativeTravelFromOrigin = null;
let trackedTransferArriveTime = null;

let selectedEtaId = null;
let selectedEtaTime = null;
let selectedEtaStatus = null;

let map = null;
let stopsLayer = null;
let mtrNetworkLayer = null; // 港鐵全綫站點＋直線連接（js/map.js renderMtrNetworkOnMap）
let userLat = null;
let userLon = null;
let userLocationMarker = null;
let userToStopRouteLayer = null;

let allStopMarkers = [];
let secondRouteMarkers = [];
let transferLine = null;
let secondTransferStopId = null;

let osrmGeometryCache = new Map();
// ★ Task 2：OSRM 幾何快取上限 200 項，LRU 淘汰（舊版無上限，長時間用會一路大）。
// 用法：osrmCacheGet(key) / osrmCacheSet(key, value)，見 js/transfer.js fetchActualRoadGeometry。
const OSRM_CACHE_MAX = 200;
function osrmCacheGet(key) {
  const v = osrmGeometryCache.get(key);
  if (v !== undefined) { osrmGeometryCache.delete(key); osrmGeometryCache.set(key, v); }
  return v;
}
function osrmCacheSet(key, value) {
  if (osrmGeometryCache.has(key)) osrmGeometryCache.delete(key);
  osrmGeometryCache.set(key, value);
  while (osrmGeometryCache.size > OSRM_CACHE_MAX) {
    osrmGeometryCache.delete(osrmGeometryCache.keys().next().value);
  }
}
let mainRouteRenderToken = 0;
let secondRouteRenderToken = 0;
let currentSheetState = "collapsed";

let currentWalkDistMeters = null;
let currentWalkMinutes = null;
let busNotificationTimer = null;
let activeBusNotification = null;
let keepAliveAudio = null;
let bgTimerWorker = null;
let gpsWatchId = null;

// 專線小巴快取與輔助狀態
let gmbRouteDetailCache = new Map();
let gmbStopNameCache = new Map();
let gmbPrefetchLock = new Set();

const STORAGE_KEY = "bus_app_state";
const EXPIRY_TIME = 3600000;

// ★ UI 改善（2026-12-11）：ETA 顯示模式、收藏 / 最近、附近半徑
// etaDisplayMode: "minutes"（約 X 分鐘，預設）| "clock"（HH:MM 到達時間）
let etaDisplayMode = "minutes";
try { const _m = localStorage.getItem("bus_eta_display_mode"); if (_m === "clock" || _m === "minutes") etaDisplayMode = _m; } catch (e) {}
const FAV_STORAGE_KEY = "bus_fav_v1";
const RECENT_STORAGE_KEY = "bus_recent_v1";
let homeRadiusM = 400;
try { const _r = parseInt(localStorage.getItem("bus_home_radius") || "400", 10); if ([200, 400, 600, 800].includes(_r)) homeRadiusM = _r; } catch (e) {}
let mtrScheduleLoadFailed = false; // 港鐵班次 API 全部失敗（同「真係冇車」分開顯示）

// 後備小巴路線表（當動態拉取被防火牆或 CORS 攔截時自動頂上，確保永不空白）
const FALLBACK_GMB_ROUTES = {
  HKI: ["1","1A","2","3","3A","4A","4B","4C","4M","4S","5","5M","8","8X","9","10","10P","10S","11","12","13","14M","16A","16M","16X","18M","20","20M","21A","21M","22","22S","22X","23","23M","24A","24M","25","26","27","27A","28","28M","28S","29","29A","30","31","31X","32","32A","33","33M","35M","36X","37","37A","38","39C","39M","40","40X","43M","44M","45A","45S","47E","47M","47S","48M","49M","50","51","51A","51S","52","54","54M","54S","55","56","56A","56B","58","58A","58M","59","59A","59B","59S","59X","62","62A","63","63A","65","65A","65X","66","66A","68","69","69A","69X"],
  KLN: ["2","2A","3","5M","6","6A","6C","6X","8","8P","8S","9M","12","12A","12B","12S","13","13A","13B","15","16","16A","16B","16S","17M","18M","19","19A","19M","19S","20","20M","22A","22M","23","23B","23C","23M","24","24M","25A","25B","25M","26","26A","26H","26M","26W","26X","27M","27MS","28M","28MS","29A","29B","30A","30B","32M","33A","33M","34M","34S","35","36A","37A","37M","38M","39M","41A","41M","42","43M","44","44A","44M","44S","45B","45M","46","47","48","49","49M","50","51M","52","53M","54","54M","54S","56","57M","59","59M","60","62S","63","65","66S","68","69","69A","70","70A","71","72","73","74","74S","75","75A","75B","76A","76B","77M","78","78A","79K","79M","79S","79W","80M","81K","82","83A","83M","85","86","87","88","89A","89B","89C","90A","90B"],
  NT: ["1","1A","1S","2","3","3A","4","4A","5","6","7","9","9A","10","11","11A","11B","11M","11S","12","12A","13","15","15A","15M","16","17","17A","17K","17M","18","19S","20A","20B","20C","20E","20K","20M","20P","20R","20S","20T","20X","21A","21K","22K","23K","23S","25A","25B","25K","26","26A","27","27A","27B","28K","28S","29","31","31A","32","33","34","34A","35","36","37","38","39","39A","40","41","42","43","43A","43B","43C","43S","44","44A","44A1","44B","44B1","45","46","46A","46M","46X","47M","48A","48S","49S","50A","50K","51","51K","52B","52K","54A","54K","55K","56A","56B","56C","56K","57K","58K","59A","59K","59S","60K","60P","60R","61M","61S","62K","63A","63B","63K","63S","64A","64K","65A","65K","65M","65S","66K","67A","67B","67C","67K","68","68A","68E","68F","68K","68R","68S","69","69K","71","71A","72","73","74","74A","75","76","79S","80","81","81B","82","82B","82M","83A","84","85","86","86A","86M","87","87A","87B","87K","87M","88","88A","88B","88C","88D","88F","88G","88M","89","89A","89B","89M","89P","89S","90M","90P","91","91A","92M","93","93A","94","94A","94S","95","95A","95K","95M","96","96A","96B","96C","96M","96S","97A","98","99","101M","102","102B","102S","103","103M","104","105","105S","106","107","108A","109M","110","110A","111","112M","112S","113","114A","114B","115","140M","301","301M","302","308A","308M","310M","312","313","401","402S","403","403A","403P","403X","404M","405","406","407","407A","407B","409","409K","409S","410","411","412","413","481","481A","481B","482","501A","501C","501K","501S","502","503","503K","504","505","601","601B","601C","602","602C","603","604","605","606S","608","609","609B","610S","611","611A","611B","611P","616S","618","620","621","622","623","801","803","803K","804","804A","805S","806A","806B","807A","807B","807C","807K","807P","807S","807X","808","808P","809K","810","810A","811","811A","811B","811P","811S","812","812A","813","813A","814","901"]
};

function isGmbCompany(company) {
  return String(company || "").startsWith("GMB");
}

function getGmbRegionName(company) {
  if (company === "GMB-HKI") return "港島小巴";
  if (company === "GMB-KLN") return "九龍小巴";
  if (company === "GMB-NT")  return "新界小巴";
  return "專線小巴";
}

function getCompanyLabel(cosArray) {
  if (cosArray.length === 1) {
    const c = cosArray[0];
    if (c === "KMB") return "（九巴）";
    if (c === "CTB") return "（城巴）";
    if (isGmbCompany(c)) return ` 🚐（${getGmbRegionName(c)}）`;
    return `（${c}）`;
  }
  return "（九巴 / 城巴）";
}

/* ========== FETCH 與 GMB 穿透請求 ========== */

