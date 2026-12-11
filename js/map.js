/* =========================================================================
   Bus Transit — js/map.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L483–L562。
   載入順序 4/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：地圖初始化與 GPS 定位、用戶位置標記
   ========================================================================= */
/* ========== 地圖初始化與 GPS 定位 ========== */

function renderUserLocationSpot() {
  if (!map || userLat == null || userLon == null) return;
  if (userLocationMarker && map.hasLayer(userLocationMarker)) {
    map.removeLayer(userLocationMarker);
  }
  const gpsIcon = L.divIcon({
    className: "",
    html: `<div class="user-gps-dot" title="你的位置"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8]
  });
  userLocationMarker = L.marker([userLat, userLon], { icon: gpsIcon, zIndexOffset: 2000 })
    .addTo(map)
    .bindPopup("📍 <b>你的目前位置</b>");
}

/* ---------- 港鐵全綫站點＋直線連接（地圖層） ---------- */
/* 全部 98 個港鐵站都畫出嚟：每站一個圓點，顏色按所屬綫；
   轉車站用 conic-gradient 分色（兩綫一半一半，三綫各佔三分一）。
   同綫相鄰車站用直線連起（唔係導航路線，只係示意連接）。
   撳圓點 → 開嗰個站嘅港鐵實時到站。層可以喺地圖圖層控制開關，預設開。 */
function mtrStationDotHtml(code) {
  const lines = (typeof MTR_STATION_LINES !== "undefined" && MTR_STATION_LINES[code]) || ["TWL"];
  const colors = lines.map(l => (MTR_LINES[l] && MTR_LINES[l].color) || "#334155");
  const bg = colors.length === 1
    ? colors[0]
    : `conic-gradient(${colors.map((c, i) => `${c} ${(i * 360 / colors.length).toFixed(0)}deg ${( (i + 1) * 360 / colors.length).toFixed(0)}deg`).join(", ")})`;
  return `<div class="mtr-map-dot" style="background:${bg};" title="${(MTR_STATIONS[code] || {}).tc || code}站"></div>`;
}

function renderMtrNetworkOnMap() {
  if (!map || typeof MTR_STATIONS === "undefined" || typeof MTR_LINES === "undefined") return;
  if (mtrNetworkLayer && map.hasLayer(mtrNetworkLayer)) map.removeLayer(mtrNetworkLayer);
  mtrNetworkLayer = L.layerGroup();
  // 先畫綫（底層），再畫站點圓點（面層）
  Object.entries(MTR_LINES).forEach(([, lineObj]) => {
    const pts = (lineObj.stations || [])
      .map(code => MTR_STATIONS[code])
      .filter(s => s && isFinite(s.lat) && isFinite(s.lon))
      .map(s => [s.lat, s.lon]);
    if (pts.length >= 2) {
      L.polyline(pts, { color: lineObj.color, weight: 3, opacity: 0.65 }).addTo(mtrNetworkLayer);
    }
  });
  Object.entries(MTR_STATIONS).forEach(([code, info]) => {
    if (!isFinite(info.lat) || !isFinite(info.lon)) return;
    const icon = L.divIcon({
      className: "",
      html: mtrStationDotHtml(code),
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    const marker = L.marker([info.lat, info.lon], { icon, zIndexOffset: 800, keyboard: false });
    const linesText = ((MTR_STATION_LINES[code] || []).map(l => (MTR_LINES[l] || {}).name || l)).join("、");
    marker.bindPopup(`<b>🚇 港鐵${info.tc}站</b><br>${info.en}<br>${linesText}<br><span style="color:#64748b;font-size:12px;">撳入去睇實時到站時間</span>`);
    marker.on("click", () => openMtrStationFromMap(code));
    marker.addTo(mtrNetworkLayer);
  });
  mtrNetworkLayer.addTo(map);
}

/* 喺地圖撳港鐵站圓點：收起巴士抽屜、拉起港鐵抽屜、載入嗰個站嘅實時班次 */
function openMtrStationFromMap(code) {
  if (!MTR_STATIONS || !MTR_STATIONS[code]) return;
  if (typeof setBottomSheetState === "function") setBottomSheetState("collapsed");
  if (typeof setMtrSheetState === "function") setMtrSheetState("half");
  if (typeof selectMtrStation === "function") selectMtrStation(code, true);
}

function initMap() {
  if (map) return;

  map = L.map("map", { zoomControl: false }).setView([22.32, 114.17], 12);
  L.control.zoom({ position: "topright" }).addTo(map);

  const hkGovBase = L.tileLayer(
    "https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/basemap/WGS84/{z}/{x}/{y}.png",
    { maxZoom: 19, attribution: "&copy; 香港地政總署" }
  );
  const hkGovLabel = L.tileLayer(
    "https://mapapi.geodata.gov.hk/gs/api/v1.0.0/xyz/label/hk/tc/WGS84/{z}/{x}/{y}.png",
    { maxZoom: 19 }
  );
  const hkGovLayer = L.layerGroup([hkGovBase, hkGovLabel]);

  const cartoLayer = L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    { subdomains: "abcd", maxZoom: 19, attribution: "&copy; OpenStreetMap &copy; CARTO" }
  );

  const osmLayer = L.tileLayer(
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }
  );

  osmLayer.addTo(map);
  let fallbackTriggered = false;
  hkGovBase.on("tileerror", () => {
    if (!fallbackTriggered) {
      fallbackTriggered = true;
      if (map.hasLayer(hkGovLayer)) map.removeLayer(hkGovLayer);
      cartoLayer.addTo(map);
    }
  });

  const layerControl = L.control.layers(
    {
      "🇭🇰 香港官方中文地圖": hkGovLayer,
      "🗺️ 現代簡潔地圖 (Carto)": cartoLayer,
      "🌍 OpenStreetMap": osmLayer
    },
    null,
    { position: "topright", collapsed: true }
  ).addTo(map);

  stopsLayer = L.layerGroup().addTo(map);
  renderMtrNetworkOnMap();
  if (layerControl && mtrNetworkLayer) layerControl.addOverlay(mtrNetworkLayer, "🚇 港鐵站及路綫");

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        userLat = pos.coords.latitude;
        userLon = pos.coords.longitude;
        if (!currentRoute) map.setView([userLat, userLon], 15);
        renderUserLocationSpot();
      },
      (err) => console.warn("Geolocation error:", err.message),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }
}

