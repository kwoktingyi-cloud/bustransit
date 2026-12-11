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

  L.control.layers(
    {
      "🇭🇰 香港官方中文地圖": hkGovLayer,
      "🗺️ 現代簡潔地圖 (Carto)": cartoLayer,
      "🌍 OpenStreetMap": osmLayer
    },
    null,
    { position: "topright", collapsed: true }
  ).addTo(map);

  stopsLayer = L.layerGroup().addTo(map);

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

