/* =========================================================================
   Bus Transit — js/mtr.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L5168–L5863。
   載入順序 14/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：港鐵資料庫、路網圖、車費引擎、智能定位
   ========================================================================= */
/* ---------- Part B：港鐵 (MTR) 資料庫、路網圖、車費引擎 ---------- */

var MTR_SCHEDULE_API = "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php";
var MTR_FARE_OFFICIAL_URL = "https://opendata.mtr.com.hk/data/mtr_lines_fares.csv";

var MTR_LOGO_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#ffffff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><path d="M5.5 7.2C8.8 5.2 15.2 5.2 18.5 7.2"/><path d="M5.5 16.8C8.8 18.8 15.2 18.8 18.5 16.8"/><line x1="12" y1="6" x2="12" y2="18"/><line x1="6.8" y1="12" x2="17.2" y2="12"/></svg>`;

var MTR_LINES = {
  KTL: { name: "觀塘綫", shortName: "觀塘", color: "#00ab4e", stations: ["WHA","HOM","YMT","MOK","PRE","SKM","KOT","LOF","WTS","DIH","CHH","KOB","NTK","KWT","LAT","YAT","TIK"] },
  TWL: { name: "荃灣綫", shortName: "荃灣", color: "#e2231a", stations: ["CEN","ADM","TST","JOR","YMT","MOK","PRE","SSP","CSW","LCK","MEF","LAK","KWF","KWH","TWH","TSW"] },
  ISL: { name: "港島綫", shortName: "港島", color: "#0071ce", stations: ["KET","HKU","SYP","SHW","CEN","ADM","WAC","CAB","TIH","FOH","NOP","QUB","TAK","SWH","SKW","HFC","CHW"] },
  SIL: { name: "南港島綫", shortName: "南港島", color: "#9ea700", stations: ["ADM","OCP","WCH","LET","SOH"] },
  TKL: { name: "將軍澳綫", shortName: "將軍澳", color: "#a35eb5", stations: ["NOP","QUB","YAT","TIK","TKO","HAH","POA","LHP"] },
  TCL: { name: "東涌綫", shortName: "東涌", color: "#f38b00", stations: ["HOK","KOW","OLY","NAC","LAK","TSY","SUN","TUC"] },
  DRL: { name: "迪士尼綫", shortName: "迪士尼", color: "#e65c9c", stations: ["SUN","DIS"] },
  AEL: { name: "機場快綫", shortName: "機快", color: "#007078", stations: ["HOK","KOW","TSY","AIR","AWE"] },
  EAL: { name: "東鐵綫", shortName: "東鐵", color: "#0284c7", stations: ["ADM","EXC","HUH","MKK","KOT","TAW","SHT","FOT","RAC","UNI","TAP","TWO","FAN","SHS","LOW","LMC"] },
  TML: { name: "屯馬綫", shortName: "屯馬", color: "#9a3b26", stations: ["WKS","MOS","HEO","TSH","SHM","CIO","STW","CKT","TAW","HIK","DIH","KAT","SUW","TKW","HOM","HUH","ETS","AUS","NAC","MEF","TWW","KSR","YUL","LOP","TIS","SIH","TUM"] }
};

var MTR_STATIONS = {
  ADM: { tc: "金鐘", en: "Admiralty", lat: 22.2789, lon: 114.1646, zone: "HK" },
  AIR: { tc: "機場", en: "Airport", lat: 22.3161, lon: 113.9366, zone: "AIR" },
  AUS: { tc: "柯士甸", en: "Austin", lat: 22.3048, lon: 114.1664, zone: "KLN" },
  AWE: { tc: "博覽館", en: "AsiaWorld-Expo", lat: 22.3216, lon: 113.9414, zone: "AIR" },
  CAB: { tc: "銅鑼灣", en: "Causeway Bay", lat: 22.2804, lon: 114.1839, zone: "HK" },
  CEN: { tc: "中環", en: "Central", lat: 22.2819, lon: 114.1576, zone: "HK" },
  CHH: { tc: "彩虹", en: "Choi Hung", lat: 22.3349, lon: 114.2089, zone: "KLN" },
  CHW: { tc: "柴灣", en: "Chai Wan", lat: 22.2645, lon: 114.2371, zone: "HK" },
  CIO: { tc: "第一城", en: "City One", lat: 22.3824, lon: 114.2036, zone: "MOS" },
  CKT: { tc: "車公廟", en: "Che Kung Temple", lat: 22.3746, lon: 114.1862, zone: "MOS" },
  CSW: { tc: "長沙灣", en: "Cheung Sha Wan", lat: 22.3354, lon: 114.1564, zone: "KLN" },
  DIH: { tc: "鑽石山", en: "Diamond Hill", lat: 22.3401, lon: 114.2016, zone: "KLN" },
  DIS: { tc: "迪士尼", en: "Disneyland Resort", lat: 22.3155, lon: 114.0450, zone: "DIS" },
  ETS: { tc: "尖東", en: "East Tsim Sha Tsui", lat: 22.2956, lon: 114.1749, zone: "KLN" },
  EXC: { tc: "會展", en: "Exhibition Centre", lat: 22.2817, lon: 114.1753, zone: "HK" },
  FAN: { tc: "粉嶺", en: "Fanling", lat: 22.4921, lon: 114.1387, zone: "EAL_NT" },
  FOH: { tc: "炮台山", en: "Fortress Hill", lat: 22.2881, lon: 114.1937, zone: "HK" },
  FOT: { tc: "火炭", en: "Fo Tan", lat: 22.3953, lon: 114.1983, zone: "EAL_NT" },
  HAH: { tc: "坑口", en: "Hang Hau", lat: 22.3156, lon: 114.2644, zone: "TKO" },
  HEO: { tc: "恆安", en: "Heng On", lat: 22.4176, lon: 114.2259, zone: "MOS" },
  HFC: { tc: "杏花邨", en: "Heng Fa Chuen", lat: 22.2769, lon: 114.2398, zone: "HK" },
  HIK: { tc: "顯徑", en: "Hin Keng", lat: 22.3639, lon: 114.1709, zone: "MOS" },
  HKU: { tc: "香港大學", en: "HKU", lat: 22.2842, lon: 114.1355, zone: "HK" },
  HOK: { tc: "香港", en: "Hong Kong", lat: 22.2849, lon: 114.1581, zone: "HK" },
  HOM: { tc: "何文田", en: "Ho Man Tin", lat: 22.3094, lon: 114.1827, zone: "KLN" },
  HUH: { tc: "紅磡", en: "Hung Hom", lat: 22.3029, lon: 114.1816, zone: "KLN" },
  JOR: { tc: "佐敦", en: "Jordan", lat: 22.3049, lon: 114.1717, zone: "KLN" },
  KAT: { tc: "啟德", en: "Kai Tak", lat: 22.3304, lon: 114.1995, zone: "KLN" },
  KET: { tc: "堅尼地城", en: "Kennedy Town", lat: 22.2812, lon: 114.1287, zone: "HK" },
  KOB: { tc: "九龍灣", en: "Kowloon Bay", lat: 22.3236, lon: 114.2142, zone: "KLN" },
  KOT: { tc: "九龍塘", en: "Kowloon Tong", lat: 22.3369, lon: 114.1761, zone: "KLN" },
  KOW: { tc: "九龍", en: "Kowloon", lat: 22.3048, lon: 114.1615, zone: "KLN" },
  KSR: { tc: "錦上路", en: "Kam Sheung Road", lat: 22.4347, lon: 114.0634, zone: "NWNT" },
  KWF: { tc: "葵芳", en: "Kwai Fong", lat: 22.3569, lon: 114.1269, zone: "TW" },
  KWH: { tc: "葵興", en: "Kwai Hing", lat: 22.3632, lon: 114.1312, zone: "TW" },
  KWT: { tc: "觀塘", en: "Kwun Tong", lat: 22.3122, lon: 114.2265, zone: "KLN" },
  LAK: { tc: "荔景", en: "Lai King", lat: 22.3484, lon: 114.1261, zone: "TW" },
  LAT: { tc: "藍田", en: "Lam Tin", lat: 22.3067, lon: 114.2330, zone: "KLN" },
  LCK: { tc: "荔枝角", en: "Lai Chi Kok", lat: 22.3372, lon: 114.1483, zone: "KLN" },
  LET: { tc: "利東", en: "Lei Tung", lat: 22.2422, lon: 114.1561, zone: "HK" },
  LHP: { tc: "康城", en: "LOHAS Park", lat: 22.2957, lon: 114.2689, zone: "TKO" },
  LMC: { tc: "落馬洲", en: "Lok Ma Chau", lat: 22.5145, lon: 114.0657, zone: "BORDER" },
  LOF: { tc: "樂富", en: "Lok Fu", lat: 22.3380, lon: 114.1870, zone: "KLN" },
  LOP: { tc: "朗屏", en: "Long Ping", lat: 22.4477, lon: 114.0254, zone: "NWNT" },
  LOW: { tc: "羅湖", en: "Lo Wu", lat: 22.5283, lon: 114.1133, zone: "BORDER" },
  MEF: { tc: "美孚", en: "Mei Foo", lat: 22.3379, lon: 114.1396, zone: "KLN" },
  MKK: { tc: "旺角東", en: "Mong Kok East", lat: 22.3222, lon: 114.1726, zone: "KLN" },
  MOK: { tc: "旺角", en: "Mong Kok", lat: 22.3192, lon: 114.1694, zone: "KLN" },
  MOS: { tc: "馬鞍山", en: "Ma On Shan", lat: 22.4248, lon: 114.2317, zone: "MOS" },
  NAC: { tc: "南昌", en: "Nam Cheong", lat: 22.3267, lon: 114.1533, zone: "KLN" },
  NOP: { tc: "北角", en: "North Point", lat: 22.2912, lon: 114.2007, zone: "HK" },
  NTK: { tc: "牛頭角", en: "Ngau Tau Kok", lat: 22.3153, lon: 114.2191, zone: "KLN" },
  OCP: { tc: "海洋公園", en: "Ocean Park", lat: 22.2487, lon: 114.1743, zone: "HK" },
  OLY: { tc: "奧運", en: "Olympic", lat: 22.3179, lon: 114.1602, zone: "KLN" },
  POA: { tc: "寶琳", en: "Po Lam", lat: 22.3227, lon: 114.2580, zone: "TKO" },
  PRE: { tc: "太子", en: "Prince Edward", lat: 22.3245, lon: 114.1683, zone: "KLN" },
  QUB: { tc: "鰂魚涌", en: "Quarry Bay", lat: 22.2879, lon: 114.2097, zone: "HK" },
  RAC: { tc: "馬場", en: "Racecourse", lat: 22.4005, lon: 114.2027, zone: "RAC" },
  SHM: { tc: "石門", en: "Shek Mun", lat: 22.3881, lon: 114.2084, zone: "MOS" },
  SHS: { tc: "上水", en: "Sheung Shui", lat: 22.5012, lon: 114.1279, zone: "EAL_NT" },
  SHT: { tc: "沙田", en: "Sha Tin", lat: 22.3827, lon: 114.1875, zone: "EAL_NT" },
  SHW: { tc: "上環", en: "Sheung Wan", lat: 22.2865, lon: 114.1518, zone: "HK" },
  SIH: { tc: "兆康", en: "Siu Hong", lat: 22.4119, lon: 113.9788, zone: "NWNT" },
  SKM: { tc: "石硤尾", en: "Shek Kip Mei", lat: 22.3320, lon: 114.1687, zone: "KLN" },
  SKW: { tc: "筲箕灣", en: "Shau Kei Wan", lat: 22.2789, lon: 114.2289, zone: "HK" },
  SOH: { tc: "海怡半島", en: "South Horizons", lat: 22.2425, lon: 114.1492, zone: "HK" },
  SSP: { tc: "深水埗", en: "Sham Shui Po", lat: 22.3308, lon: 114.1622, zone: "KLN" },
  STW: { tc: "沙田圍", en: "Sha Tin Wai", lat: 22.3771, lon: 114.1950, zone: "MOS" },
  SUN: { tc: "欣澳", en: "Sunny Bay", lat: 22.3318, lon: 114.0289, zone: "TC" },
  SUW: { tc: "宋皇臺", en: "Sung Wong Toi", lat: 22.3258, lon: 114.1916, zone: "KLN" },
  SWH: { tc: "西灣河", en: "Sai Wan Ho", lat: 22.2821, lon: 114.2220, zone: "HK" },
  SYP: { tc: "西營盤", en: "Sai Ying Pun", lat: 22.2858, lon: 114.1427, zone: "HK" },
  TAK: { tc: "太古", en: "Tai Koo", lat: 22.2847, lon: 114.2165, zone: "HK" },
  TAP: { tc: "大埔墟", en: "Tai Po Market", lat: 22.4446, lon: 114.1705, zone: "EAL_NT" },
  TAW: { tc: "大圍", en: "Tai Wai", lat: 22.3729, lon: 114.1787, zone: "MOS" },
  TIH: { tc: "天后", en: "Tin Hau", lat: 22.2827, lon: 114.1918, zone: "HK" },
  TIK: { tc: "調景嶺", en: "Tiu Keng Leng", lat: 22.3042, lon: 114.2525, zone: "TKO" },
  TIS: { tc: "天水圍", en: "Tin Shui Wai", lat: 22.4481, lon: 114.0044, zone: "NWNT" },
  TKO: { tc: "將軍澳", en: "Tseung Kwan O", lat: 22.3075, lon: 114.2600, zone: "TKO" },
  TKW: { tc: "土瓜灣", en: "To Kwa Wan", lat: 22.3173, lon: 114.1875, zone: "KLN" },
  TST: { tc: "尖沙咀", en: "Tsim Sha Tsui", lat: 22.2975, lon: 114.1722, zone: "KLN" },
  TSH: { tc: "大水坑", en: "Tai Shui Hang", lat: 22.4089, lon: 114.2231, zone: "MOS" },
  TSW: { tc: "荃灣", en: "Tsuen Wan", lat: 22.3737, lon: 114.1177, zone: "TW" },
  TSY: { tc: "青衣", en: "Tsing Yi", lat: 22.3584, lon: 114.1070, zone: "TC" },
  TUC: { tc: "東涌", en: "Tung Chung", lat: 22.2891, lon: 113.9415, zone: "TC" },
  TUM: { tc: "屯門", en: "Tuen Mun", lat: 22.3952, lon: 113.9731, zone: "NWNT" },
  TWH: { tc: "大窩口", en: "Tai Wo Hau", lat: 22.3707, lon: 114.1250, zone: "TW" },
  TWO: { tc: "太和", en: "Tai Wo", lat: 22.4510, lon: 114.1611, zone: "EAL_NT" },
  TWW: { tc: "荃灣西", en: "Tsuen Wan West", lat: 22.3686, lon: 114.1098, zone: "TW" },
  UNI: { tc: "大學", en: "University", lat: 22.4132, lon: 114.2102, zone: "EAL_NT" },
  WAC: { tc: "灣仔", en: "Wan Chai", lat: 22.2776, lon: 114.1731, zone: "HK" },
  WCH: { tc: "黃竹坑", en: "Wong Chuk Hang", lat: 22.2481, lon: 114.1679, zone: "HK" },
  WHA: { tc: "黃埔", en: "Whampoa", lat: 22.3051, lon: 114.1897, zone: "KLN" },
  WKS: { tc: "烏溪沙", en: "Wu Kai Sha", lat: 22.4288, lon: 114.2439, zone: "MOS" },
  WTS: { tc: "黃大仙", en: "Wong Tai Sin", lat: 22.3418, lon: 114.1939, zone: "KLN" },
  YAT: { tc: "油塘", en: "Yau Tong", lat: 22.2978, lon: 114.2372, zone: "KLN" },
  YMT: { tc: "油麻地", en: "Yau Ma Tei", lat: 22.3130, lon: 114.1707, zone: "KLN" },
  YUL: { tc: "元朗", en: "Yuen Long", lat: 22.4461, lon: 114.0353, zone: "NWNT" }
};

var MTR_CODE_ALIASES = {
  LUW: "LOW", LOK: "LMC", MKE: "MKK", TWV: "TWW", HOKG: "HOK",
  HONGKONGUNIVERSITY: "HKU", ASIAWORLDEXPO: "AWE", DISNEYLANDRESORT: "DIS", LOHASPARK: "LHP"
};
Object.entries(MTR_STATIONS).forEach(([code, info]) => {
  MTR_CODE_ALIASES[code] = code;
  MTR_CODE_ALIASES[info.tc] = code;
  MTR_CODE_ALIASES[info.en.toUpperCase()] = code;
  MTR_CODE_ALIASES[info.en.toUpperCase().replace(/[^A-Z0-9]/g, "")] = code;
});

function resolveMtrCode(raw) {
  if (!raw) return "";
  const clean = String(raw).replace(/^\uFEFF/, "").trim().toUpperCase();
  if (MTR_CODE_ALIASES[clean]) return MTR_CODE_ALIASES[clean];
  const stripped = clean.replace(/[^A-Z0-9\u4E00-\u9FFF]/g, "");
  return MTR_CODE_ALIASES[stripped] || clean;
}

function getMtrStationName(rawCode) {
  const code = resolveMtrCode(rawCode);
  return (MTR_STATIONS[code] && MTR_STATIONS[code].tc) || String(rawCode || "");
}

var MTR_STATION_LINES = {};
Object.entries(MTR_LINES).forEach(([lineCode, lineObj]) => {
  lineObj.stations.forEach(sta => {
    if (!MTR_STATION_LINES[sta]) MTR_STATION_LINES[sta] = [];
    if (!MTR_STATION_LINES[sta].includes(lineCode)) MTR_STATION_LINES[sta].push(lineCode);
  });
});

function getStationLineBackgroundCSS(staCode) {
  const lines = MTR_STATION_LINES[staCode] || ["TWL"];
  const colors = lines.map(l => (MTR_LINES[l] && MTR_LINES[l].color) || "#334155");
  if (colors.length === 1) return colors[0];
  const step = 100 / colors.length;
  const stops = colors.map((c, idx) => `${c} ${(idx * step).toFixed(1)}%, ${c} ${((idx + 1) * step).toFixed(1)}%`);
  return `linear-gradient(135deg, ${stops.join(", ")})`;
}

var MTR_DIRECTION_META = {
  KTL: { UP: { label: "調景嶺", terms: ["TIK"] }, DOWN: { label: "黃埔 / 何文田", terms: ["WHA", "HOM"] } },
  TWL: { UP: { label: "荃灣", terms: ["TSW"] }, DOWN: { label: "中環", terms: ["CEN"] } },
  ISL: { UP: { label: "柴灣", terms: ["CHW"] }, DOWN: { label: "堅尼地城", terms: ["KET"] } },
  SIL: { UP: { label: "海怡半島", terms: ["SOH"] }, DOWN: { label: "金鐘", terms: ["ADM"] } },
  TKL: { UP: { label: "寶琳 / 康城", terms: ["POA", "LHP"] }, DOWN: { label: "北角 / 調景嶺", terms: ["NOP", "TIK"] } },
  TCL: { UP: { label: "東涌", terms: ["TUC"] }, DOWN: { label: "香港", terms: ["HOK"] } },
  DRL: { UP: { label: "欣澳", terms: ["SUN"] }, DOWN: { label: "迪士尼", terms: ["DIS"] } },
  AEL: { UP: { label: "機場 / 博覽館", terms: ["AWE", "AIR"] }, DOWN: { label: "香港", terms: ["HOK"] } },
  EAL: { UP: { label: "羅湖 / 落馬洲", terms: ["LOW", "LMC"] }, DOWN: { label: "金鐘", terms: ["ADM"] } },
  TML: { UP: { label: "屯門", terms: ["TUM"] }, DOWN: { label: "烏溪沙", terms: ["WKS"] } }
};

var mtrSheetState = "behind";
var mtrSelectedSta = null;
var mtrDropdownOpen = false;
var mtrCardsData = [];
var mtrActiveCardIdx = 0;
var mtrRefreshTimer = null;
var mtrStationMarker = null;
var mtrWalkRouteLayer = null;
var mtrWalkDistMeters = null;
var mtrWalkMinutes = null;
var mtrFareTableMap = null;
var mtrFareLoadingPromise = null;
var mtrPendingTrackTrain = null;
var mtrActiveTracking = null;
var mtrGeoDenied = false;

function requestSmartGeolocation(onSuccess, onFail) {
  if (!navigator.geolocation || mtrGeoDenied) {
    if (onFail) onFail({ code: 1 });
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      userLat = pos.coords.latitude;
      userLon = pos.coords.longitude;
      if (typeof renderUserLocationSpot === "function") renderUserLocationSpot();
      if (onSuccess) onSuccess(pos);
    },
    err => {
      if (err && err.code === 1) { mtrGeoDenied = true; if (onFail) onFail(err); return; }
      navigator.geolocation.getCurrentPosition(
        pos2 => {
          userLat = pos2.coords.latitude;
          userLon = pos2.coords.longitude;
          if (typeof renderUserLocationSpot === "function") renderUserLocationSpot();
          if (onSuccess) onSuccess(pos2);
        },
        err2 => {
          if (err2 && err2.code === 1) mtrGeoDenied = true;
          if (onFail) onFail(err2);
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
      );
    },
    { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
  );
}

var MTR_EXACT_SEG_MINS = {
  "WKS_MOS": 2, "MOS_HEO": 2, "HEO_TSH": 2, "TSH_SHM": 2, "SHM_CIO": 2, "CIO_STW": 2, "STW_CKT": 2, "CKT_TAW": 2,
  "TAW_HIK": 2, "HIK_DIH": 4, "DIH_KAT": 2, "KAT_SUW": 2, "SUW_TKW": 2, "TKW_HOM": 2, "HOM_HUH": 2, "HUH_ETS": 2,
  "ETS_AUS": 2, "AUS_NAC": 3, "NAC_MEF": 3, "MEF_TWW": 4, "TWW_KSR": 5, "KSR_YUL": 4, "YUL_LOP": 2, "LOP_TIS": 3, "TIS_SIH": 4, "SIH_TUM": 3,
  "ADM_EXC": 2, "EXC_HUH": 4, "HUH_MKK": 3, "MKK_KOT": 3, "KOT_TAW": 4, "TAW_SHT": 3, "SHT_FOT": 3, "FOT_UNI": 3,
  "SHT_RAC": 3, "RAC_UNI": 3, "UNI_TAP": 5, "TAP_TWO": 2, "TWO_FAN": 5, "FAN_SHS": 3, "SHS_LOW": 4, "SHS_LMC": 6,
  "WHA_HOM": 3, "HOM_YMT": 2, "YMT_MOK": 2, "MOK_PRE": 2, "PRE_SKM": 2, "SKM_KOT": 2, "KOT_LOF": 2, "LOF_WTS": 2,
  "WTS_DIH": 2, "DIH_CHH": 2, "CHH_KOB": 2, "KOB_NTK": 2, "KWT_LAT": 2, "NTK_KWT": 2, "LAT_YAT": 3, "YAT_TIK": 3,
  "CEN_ADM": 2, "ADM_TST": 3, "TST_JOR": 2, "JOR_YMT": 2, "MEF_LAK": 2, "LAK_KWF": 2, "LAK_TSY": 3, "KWF_KWH": 2, "KWH_TWH": 2, "TWH_TSW": 2,
  "PRE_SSP": 2, "SSP_CSW": 2, "CSW_LCK": 2, "LCK_MEF": 2,
  "KET_HKU": 2, "HKU_SYP": 2, "SYP_SHW": 2, "SHW_CEN": 2, "ADM_WAC": 2, "WAC_CAB": 2, "CAB_TIH": 2, "TIH_FOH": 2,
  "FOH_NOP": 2, "NOP_QUB": 2, "QUB_TAK": 2, "TAK_SWH": 2, "SWH_SKW": 2, "SKW_HFC": 3, "HFC_CHW": 2,
  "QUB_YAT": 4, "TIK_TKO": 2, "TKO_HAH": 2, "HAH_POA": 2, "TKO_LHP": 4,
  "HOK_KOW": 3, "KOW_OLY": 2, "OLY_NAC": 2, "NAC_LAK": 4, "TSY_SUN": 5, "SUN_TUC": 7,
  "SUN_DIS": 4, "KOW_TSY": 6, "TSY_AIR": 12, "AIR_AWE": 2,
  "ADM_OCP": 4, "OCP_WCH": 2, "WCH_LET": 2, "LET_SOH": 2
};

function getExactMtrSegMins(staA, staB) {
  return MTR_EXACT_SEG_MINS[`${staA}_${staB}`] || MTR_EXACT_SEG_MINS[`${staB}_${staA}`] || 2;
}

var MTR_GRAPH = {};
var MTR_ADJ_STATIONS = {};

function addMtrEdge(u, v, mins, type = "ride") {
  if (!MTR_GRAPH[u]) MTR_GRAPH[u] = [];
  if (!MTR_GRAPH[v]) MTR_GRAPH[v] = [];
  MTR_GRAPH[u].push({ to: v, mins, type });
  MTR_GRAPH[v].push({ to: u, mins, type });

  const s1 = u.split("|")[0], s2 = v.split("|")[0];
  if (s1 !== s2) {
    if (!MTR_ADJ_STATIONS[s1]) MTR_ADJ_STATIONS[s1] = new Set();
    if (!MTR_ADJ_STATIONS[s2]) MTR_ADJ_STATIONS[s2] = new Set();
    MTR_ADJ_STATIONS[s1].add(s2);
    MTR_ADJ_STATIONS[s2].add(s1);
  }
}

(function buildMtrNetworkGraph() {
  ["KTL", "TWL", "ISL", "SIL", "TCL", "DRL", "AEL", "TML"].forEach(line => {
    const list = MTR_LINES[line].stations;
    for (let i = 0; i < list.length - 1; i++) {
      const m = line === "AEL" && list[i] === "HOK" && list[i + 1] === "KOW" ? 3 : getExactMtrSegMins(list[i], list[i + 1]);
      addMtrEdge(`${list[i]}|${line}`, `${list[i + 1]}|${line}`, m, "ride");
    }
  });

  const tklMain = ["NOP", "QUB", "YAT", "TIK", "TKO", "HAH", "POA"];
  for (let i = 0; i < tklMain.length - 1; i++) {
    addMtrEdge(`${tklMain[i]}|TKL`, `${tklMain[i + 1]}|TKL`, getExactMtrSegMins(tklMain[i], tklMain[i + 1]), "ride");
  }
  addMtrEdge("TKO|TKL", "LHP|TKL", 4, "ride");

  const ealMain = ["ADM", "EXC", "HUH", "MKK", "KOT", "TAW", "SHT", "FOT", "UNI", "TAP", "TWO", "FAN", "SHS"];
  for (let i = 0; i < ealMain.length - 1; i++) {
    addMtrEdge(`${ealMain[i]}|EAL`, `${ealMain[i + 1]}|EAL`, getExactMtrSegMins(ealMain[i], ealMain[i + 1]), "ride");
  }
  addMtrEdge("SHT|EAL", "RAC|EAL", 3, "ride");
  addMtrEdge("RAC|EAL", "UNI|EAL", 3, "ride");
  addMtrEdge("SHS|EAL", "LOW|EAL", 4, "ride");
  addMtrEdge("SHS|EAL", "LMC|EAL", 6, "ride");

  const fastCrossPlatform = new Set(["MOK", "PRE", "YMT", "ADM", "NOP", "QUB", "YAT", "TIK", "LAK", "HUH", "TAW", "NAC"]);
  Object.entries(MTR_STATION_LINES).forEach(([sta, lines]) => {
    if (lines.length < 2) return;
    const waitWalkMins = fastCrossPlatform.has(sta) ? 3 : 5;
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[i] === "AEL" || lines[j] === "AEL") continue;
        addMtrEdge(`${sta}|${lines[i]}`, `${sta}|${lines[j]}`, waitWalkMins, "transfer");
      }
    }
  });

  ["ISL", "TWL"].forEach(l1 => addMtrEdge(`CEN|${l1}`, "HOK|TCL", 6, "walk_transfer"));
  addMtrEdge("TST|TWL", "ETS|TML", 6, "walk_transfer");
})();

function computeMtrMinHops(origCode, destCode) {
  if (origCode === destCode) return 0;
  const q = [[origCode, 0]];
  const seen = new Set([origCode]);
  while (q.length > 0) {
    const [cur, d] = q.shift();
    const nbrs = MTR_ADJ_STATIONS[cur];
    if (!nbrs) continue;
    for (const nxt of nbrs) {
      if (nxt === destCode) return d + 1;
      if (!seen.has(nxt)) {
        seen.add(nxt);
        q.push([nxt, d + 1]);
      }
    }
  }
  return 6;
}

function computeGeneralMtrShortestRoute(originSta, targetSta) {
  if (originSta === targetSta) return null;
  const staOf = key => key.split("|")[0];
  const dist = {};
  const prev = {};
  const pq = [];

  (MTR_STATION_LINES[originSta] || []).forEach(l => {
    if (l === "AEL" && originSta !== "AIR" && originSta !== "AWE" && targetSta !== "AIR" && targetSta !== "AWE") return;
    const k = `${originSta}|${l}`;
    dist[k] = 0;
    pq.push({ key: k, cost: 0 });
  });

  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const cur = pq.shift();
    if (cur.cost > (dist[cur.key] ?? Infinity)) continue;
    if (staOf(cur.key) === targetSta) break;

    const edges = MTR_GRAPH[cur.key] || [];
    for (const e of edges) {
      const nextLine = e.to.split("|")[1];
      if (nextLine === "AEL" && targetSta !== "AIR" && targetSta !== "AWE" && originSta !== "AIR" && originSta !== "AWE") continue;
      if (e.to === "RAC|EAL" && targetSta !== "RAC" && originSta !== "RAC") continue;
      const nextCost = cur.cost + e.mins;
      if (nextCost < (dist[e.to] ?? Infinity)) {
        dist[e.to] = nextCost;
        prev[e.to] = { key: cur.key, type: e.type };
        pq.push({ key: e.to, cost: nextCost });
      }
    }
  }

  let bestEndKey = null, bestCost = Infinity;
  (MTR_STATION_LINES[targetSta] || []).forEach(l => {
    const k = `${targetSta}|${l}`;
    if (dist[k] !== undefined && dist[k] < bestCost) { bestCost = dist[k]; bestEndKey = k; }
  });
  if (!bestEndKey) return null;

  const nodeChain = [];
  let ptr = bestEndKey;
  while (ptr) {
    const [sta, line] = ptr.split("|");
    nodeChain.unshift({ sta, line });
    ptr = prev[ptr] ? prev[ptr].key : null;
  }

  const legs = [];
  const transfers = [];
  for (let i = 0; i < nodeChain.length; i++) {
    const cur = nodeChain[i];
    if (!legs.length) {
      legs.push({ line: cur.line, from: cur.sta, to: cur.sta, secondSta: null, stopsCount: 0 });
    } else {
      const lastLeg = legs[legs.length - 1];
      if (cur.line === lastLeg.line) {
        if (!lastLeg.secondSta && cur.sta !== lastLeg.from) lastLeg.secondSta = cur.sta;
        lastLeg.to = cur.sta;
        lastLeg.stopsCount++;
      } else {
        transfers.push({ atSta: lastLeg.to, toSta: cur.sta, fromLine: lastLeg.line, toLine: cur.line, isWalk: lastLeg.to !== cur.sta });
        legs.push({ line: cur.line, from: cur.sta, to: cur.sta, secondSta: null, stopsCount: 0 });
      }
    }
  }

  return { totalRideMin: Math.max(2, Math.round(bestCost)), legs: legs.filter(l => l.from !== l.to), transfers };
}

function getTrainVisitedPathOnLine(line, startSta, destSta, viaRac = false) {
  if (!startSta || !destSta || startSta === destSta) return [{ sta: startSta, accMin: 0 }];
  const queue = [[{ sta: startSta, accMin: 0 }]];
  const visited = new Set([startSta]);

  while (queue.length > 0) {
    const path = queue.shift();
    const last = path[path.length - 1];
    if (last.sta === destSta) return path;

    const edges = MTR_GRAPH[`${last.sta}|${line}`] || [];
    for (const e of edges) {
      if (e.type !== "ride") continue;
      const [nextSta, nextLine] = e.to.split("|");
      if (nextLine !== line || visited.has(nextSta)) continue;
      if (line === "EAL" && !viaRac && nextSta === "RAC" && destSta !== "RAC") continue;
      if (line === "EAL" && viaRac && nextSta === "FOT" && destSta !== "FOT") continue;
      visited.add(nextSta);
      queue.push([...path, { sta: nextSta, accMin: last.accMin + e.mins }]);
    }
  }
  return [{ sta: startSta, accMin: 0 }];
}

function computeMtrRouteFromTrackedTrain(originSta, boardLine, trainDestSta, targetSta, viaRac = false) {
  if (originSta === targetSta) {
    return { totalRideMin: 0, transfers: [], legs: [{ line: boardLine, from: originSta, to: targetSta }], oppositeDirWarn: false };
  }

  const staOf = key => key.split("|")[0];
  const dist = {};
  const prev = {};
  const pq = [];

  const trainStops = getTrainVisitedPathOnLine(boardLine, originSta, trainDestSta, viaRac);
  const onTrainSet = new Set(trainStops.map(s => s.sta));

  trainStops.forEach((step, idx) => {
    const k = `${step.sta}|${boardLine}`;
    dist[k] = step.accMin;
    if (idx > 0) prev[k] = { key: `${trainStops[idx - 1].sta}|${boardLine}`, type: "ride" };
    pq.push({ key: k, cost: step.accMin });

    if (idx > 0) {
      const branchEdges = (MTR_GRAPH[k] || []).filter(e => e.type === "ride" && !onTrainSet.has(staOf(e.to)));
      branchEdges.forEach(be => {
        const branchCost = step.accMin + 4 + be.mins;
        if (dist[be.to] === undefined || branchCost < dist[be.to]) {
          dist[be.to] = branchCost;
          prev[be.to] = { key: k, type: "branch_transfer" };
          pq.push({ key: be.to, cost: branchCost });
        }
      });
    }
  });

  (MTR_STATION_LINES[originSta] || []).forEach(l => {
    const k = `${originSta}|${l}`;
    if (dist[k] === undefined) { dist[k] = 4; pq.push({ key: k, cost: 4 }); }
  });

  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const cur = pq.shift();
    if (cur.cost > (dist[cur.key] ?? Infinity)) continue;
    if (staOf(cur.key) === targetSta) break;

    const edges = MTR_GRAPH[cur.key] || [];
    for (const e of edges) {
      if (cur.key === `${originSta}|${boardLine}` && e.type === "ride") {
        const nSta = staOf(e.to);
        if (!onTrainSet.has(nSta) && trainStops.length > 1) {
          const altCost = cur.cost + 4 + e.mins;
          if (altCost < (dist[e.to] ?? Infinity)) {
            dist[e.to] = altCost;
            prev[e.to] = { key: cur.key, type: "opposite_dir" };
            pq.push({ key: e.to, cost: altCost });
          }
          continue;
        }
      }
      const nextCost = cur.cost + e.mins;
      if (nextCost < (dist[e.to] ?? Infinity)) {
        dist[e.to] = nextCost;
        prev[e.to] = { key: cur.key, type: e.type };
        pq.push({ key: e.to, cost: nextCost });
      }
    }
  }

  let bestEndKey = null, bestCost = Infinity;
  (MTR_STATION_LINES[targetSta] || []).forEach(l => {
    const k = `${targetSta}|${l}`;
    if (dist[k] !== undefined && dist[k] < bestCost) { bestCost = dist[k]; bestEndKey = k; }
  });
  if (!bestEndKey) return null;

  const nodeChain = [];
  let ptr = bestEndKey;
  let oppositeDirWarn = false;
  const branchTransferSet = new Set();

  while (ptr) {
    const [sta, line] = ptr.split("|");
    nodeChain.unshift({ sta, line });
    const p = prev[ptr];
    if (p && p.type === "opposite_dir") oppositeDirWarn = true;
    if (p && p.type === "branch_transfer") branchTransferSet.add(staOf(p.key));
    ptr = p ? p.key : null;
  }

  const legs = [];
  const transfers = [];
  for (let i = 0; i < nodeChain.length; i++) {
    const cur = nodeChain[i];
    if (!legs.length) {
      legs.push({ line: cur.line, from: cur.sta, to: cur.sta, stopsCount: 0 });
    } else {
      const lastLeg = legs[legs.length - 1];
      if (cur.line === lastLeg.line && !branchTransferSet.has(lastLeg.to)) {
        lastLeg.to = cur.sta;
        lastLeg.stopsCount++;
      } else {
        transfers.push({ atSta: lastLeg.to, toSta: cur.sta, fromLine: lastLeg.line, toLine: cur.line, isWalk: lastLeg.to !== cur.sta, isBranch: cur.line === lastLeg.line });
        legs.push({ line: cur.line, from: cur.sta, to: cur.sta, stopsCount: 0 });
      }
    }
  }

  return { totalRideMin: Math.max(2, Math.round(bestCost)), legs: legs.filter(l => l.from !== l.to), transfers, oppositeDirWarn };
}

function parseCsvRowSimple(line) {
  const res = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === "," && !inQuotes) { res.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  res.push(cur.trim());
  return res;
}

function loadMtrOfficialFares() {
  if (mtrFareTableMap) return Promise.resolve(mtrFareTableMap);
  if (mtrFareLoadingPromise) return mtrFareLoadingPromise;

  mtrFareLoadingPromise = (async () => {
    try {
      const cached = await new Promise(resolve => {
        const req = indexedDB.open("MtrFareCacheDB", 1);
        req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
        req.onsuccess = e => {
          const tx = e.target.result.transaction("fares", "readonly");
          const g = tx.objectStore("fares").get("mtr_oct_fares_v7");
          g.onsuccess = () => resolve(g.result || null);
          g.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
      });
      if (cached && Date.now() - cached.ts < 30 * 86400000 && cached.map && Object.keys(cached.map).length > 2000) {
        mtrFareTableMap = cached.map;
        return mtrFareTableMap;
      }
    } catch (e) {}

    let csvText = "";
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(MTR_FARE_OFFICIAL_URL)}`, { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const t = await r.text();
        if (t && t.includes("OCT_ADT_FARE")) csvText = t;
      }
    } catch (e) {}

    if (csvText) {
      const parsedMap = {};
      const lines = csvText.replace(/^\uFEFF/, "").split(/\r?\n/);
      const headers = parseCsvRowSimple(lines.shift() || "").map(h => h.replace(/^\uFEFF/, "").trim().toUpperCase());
      const srcIdx = headers.indexOf("SRC_STATION_NAME");
      const dstIdx = headers.indexOf("DEST_STATION_NAME");
      const octIdx = headers.indexOf("OCT_ADT_FARE");

      if (srcIdx >= 0 && dstIdx >= 0 && octIdx >= 0) {
        for (const rowStr of lines) {
          if (!rowStr || !rowStr.trim()) continue;
          const cols = parseCsvRowSimple(rowStr);
          const sCode = resolveMtrCode(cols[srcIdx]);
          const dCode = resolveMtrCode(cols[dstIdx]);
          const fare = parseFloat(cols[octIdx]);
          if (MTR_STATIONS[sCode] && MTR_STATIONS[dCode] && isFinite(fare) && fare > 0) {
            parsedMap[`${sCode}_${dCode}`] = fare;
          }
        }
        if (!parsedMap["ADM_EXC"]) {
          Object.keys(MTR_STATIONS).forEach(st => {
            if (st === "EXC") return;
            const ref = st === "ADM" ? "WAC" : "ADM";
            if (parsedMap[`${st}_${ref}`]) parsedMap[`${st}_EXC`] = parsedMap[`${st}_${ref}`];
            if (parsedMap[`${ref}_${st}`]) parsedMap[`EXC_${st}`] = parsedMap[`${ref}_${st}`];
          });
        }
        if (Object.keys(parsedMap).length > 2000) {
          mtrFareTableMap = parsedMap;
          try {
            const req = indexedDB.open("MtrFareCacheDB", 1);
            req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
            req.onsuccess = e => {
              const tx = e.target.result.transaction("fares", "readwrite");
              tx.objectStore("fares").put({ ts: Date.now(), map: parsedMap }, "mtr_oct_fares_v7");
            };
          } catch (e) {}
          if (mtrActiveTracking) {
            mtrActiveTracking.fare = getMtrAdultFare(mtrActiveTracking.originSta, mtrActiveTracking.destSta, mtrActiveTracking.boardLine);
            updateMtrTrackingBannerAndNotification(false);
          }
          return mtrFareTableMap;
        }
      }
    }
    return null;
  })();

  return mtrFareLoadingPromise;
}

function estimateOfficialMtrZoneFare(origCode, destCode, boardLine = "") {
  const sA = MTR_STATIONS[origCode], sB = MTR_STATIONS[destCode];
  if (!sA || !sB) return 8.9;

  const aelSet = new Set(["HOK", "KOW", "TSY", "AIR", "AWE"]);
  if (boardLine === "AEL" || origCode === "AIR" || origCode === "AWE" || destCode === "AIR" || destCode === "AWE") {
    if (aelSet.has(origCode) && aelSet.has(destCode)) {
      const p = [origCode, destCode].sort().join("_");
      const aelMap = { "AIR_AWE": 5.5, "AIR_HOK": 110, "AWE_HOK": 110, "AIR_KOW": 100, "AWE_KOW": 100, "AIR_TSY": 65, "AWE_TSY": 65 };
      if (aelMap[p]) return aelMap[p];
    }
  }

  if (sA.zone === "BORDER" || sB.zone === "BORDER") {
    const other = sA.zone === "BORDER" ? sB : sA;
    const otherCode = sA.zone === "BORDER" ? destCode : origCode;
    if (otherCode === "SHS" || otherCode === "FAN") return 26.5;
    if (otherCode === "TWO" || otherCode === "TAP") return 30.5;
    if (otherCode === "UNI" || otherCode === "FOT" || otherCode === "SHT" || otherCode === "TAW") return 34.5;
    if (other.zone === "MOS") return 39.2;
    if (other.zone === "KLN") return 44.8;
    if (other.zone === "HK") return 53.8;
    return 51.5;
  }

  if (origCode === "DIS" || destCode === "DIS") {
    const otherCode = origCode === "DIS" ? destCode : origCode;
    if (otherCode === "SUN") return 7.5;
    if (otherCode === "TSY" || otherCode === "TUC" || otherCode === "LAK") return 15.5;
    if (MTR_STATIONS[otherCode] && MTR_STATIONS[otherCode].zone === "HK") return 28.6;
    return 21.9;
  }

  const hops = computeMtrMinHops(origCode, destCode);
  if (sA.zone === "MOS" && sB.zone === "MOS") return hops <= 2 ? 4.1 : 5.9;
  if ((sA.zone === "EAL_NT" || origCode === "TAW") && (sB.zone === "EAL_NT" || destCode === "TAW")) {
    if (hops <= 1) return 4.1;
    if (hops <= 3) return 5.9;
    if (hops <= 5) return 8.3;
    return 9.9;
  }
  if (sA.zone === "NWNT" && sB.zone === "NWNT") return hops <= 1 ? 4.9 : 5.6;

  const isCrossHarbour = (sA.zone === "HK" && sB.zone !== "HK") || (sB.zone === "HK" && sA.zone !== "HK");
  if (isCrossHarbour) {
    if (hops <= 2) return 10.9;
    if (hops <= 4) return 12.9;
    if (hops <= 6) return 14.9;
    if (hops <= 9) return 16.5;
    if (hops <= 13) return 20.5;
    if (hops <= 17) return 23.1;
    return 26.8;
  }

  if (hops <= 1) return 4.9;
  if (hops === 2) return 5.9;
  if (hops <= 4) return 7.1;
  if (hops <= 6) return 8.9;
  if (hops <= 9) return 10.9;
  if (hops <= 12) return 12.9;
  if (hops <= 15) return 15.9;
  return 19.8;
}

// ★ UI 改善：轉線步行分鐘（同路網圖一致：同台 3 分鐘 / 一般 5 分鐘 / 行路轉線 6 分鐘）
var MTR_FAST_TRANSFER_STATIONS = new Set(["MOK", "PRE", "YMT", "ADM", "NOP", "QUB", "YAT", "TIK", "LAK", "HUH", "TAW", "NAC"]);
function getMtrTransferWalkMin(atSta, isWalk) {
  if (isWalk) return 6;
  return MTR_FAST_TRANSFER_STATIONS.has(atSta) ? 3 : 5;
}
function describeMtrTransfer(tf) {
  const atName = getMtrStationName(tf.atSta);
  const toLineName = (MTR_LINES[tf.toLine] && MTR_LINES[tf.toLine].shortName) || tf.toLine;
  const walkMin = getMtrTransferWalkMin(tf.atSta, tf.isWalk);
  if (tf.isWalk) return `${atName}行去${getMtrStationName(tf.toSta)}（約行 ${walkMin} 分鐘）`;
  return `${atName}轉${toLineName}（轉線約行 ${walkMin} 分鐘）`;
}

function getMtrAdultFare(origCode, destCode, boardLine = "") {
  if (!origCode || !destCode || origCode === destCode) return 0;
  const key = `${origCode}_${destCode}`;
  if (mtrFareTableMap && mtrFareTableMap[key] != null) return mtrFareTableMap[key];
  return estimateOfficialMtrZoneFare(origCode, destCode, boardLine);
}


