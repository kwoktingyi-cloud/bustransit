/* =========================================================================
   Bus Transit — js/sun.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L563–L1110。
   載入順序 5/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：距離 / 步速 / 太陽方位與防曬坐位建議
   ========================================================================= */
/* ========== 距離 / 速度(5km/h) / 時間 / ☀️ 太陽方位計算 ========== */

function haversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = d => d * Math.PI / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function walkingMinutesBetweenStops(stopIdA, stopIdB) {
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
  return distMeters / (5000 / 60); // 5km/h
}

function walkingTimeTextBetweenStops(stopIdA, stopIdB) {
  const mins = walkingMinutesBetweenStops(stopIdA, stopIdB);
  if (mins === null) return "";
  if (mins < 1) return "步行 <1 分鐘";
  if (mins > 60) return "步行 >1 小時";
  return `步行約 ${Math.round(mins)} 分鐘`;
}

function computeSegmentDistanceMeters(prevStop, thisStop) {
  if (!prevStop || !thisStop) return null;
  const prevInfo = allStopsMap.get(prevStop.stop_id);
  const thisInfo = allStopsMap.get(thisStop.stop_id);
  if (!prevInfo || !thisInfo) return null;
  const lat1 = parseFloat(prevInfo.lat), lon1 = parseFloat(prevInfo.long);
  const lat2 = parseFloat(thisInfo.lat), lon2 = parseFloat(thisInfo.long);
  if (!isFinite(lat1) || !isFinite(lon1) || !isFinite(lat2) || !isFinite(lon2)) return null;
  return haversineDistanceMeters(lat1, lon1, lat2, lon2);
}

function getSegmentBaseSpeedKmH(distanceMeters) {
  const dKm = distanceMeters / 1000;
  if (dKm <= 0.1) return 8;
  if (dKm <= 1) return 8 + (25 - 8) * ((dKm - 0.1) / 0.9);
  if (dKm <= 20) return 25 + (60 - 25) * ((dKm - 1) / 19);
  return 60;
}

function getTimeOfDayFactor(date) {
  const day = date.getDay();
  const t = date.getHours() * 60 + date.getMinutes();
  if (day === 0) return 1.0;
  if (day === 6) return 0.9;
  const basePeak = 0.8;
  const m1_start = 390, m1_peakS = 450, m1_peakE = 570, m1_end = 630;
  const e1_start = 960, e1_peakS = 1020, e1_peakE = 1170, e1_end = 1230;
  if (t < m1_start) return 1;
  if (t < m1_peakS) return 1 - (1 - basePeak) * ((t - m1_start) / (m1_peakS - m1_start));
  if (t < m1_peakE) return basePeak;
  if (t < m1_end) return basePeak + (1 - basePeak) * ((t - m1_peakE) / (m1_end - m1_peakE));
  if (t < e1_start) return 1;
  if (t < e1_peakS) return 1 - (1 - basePeak) * ((t - e1_start) / (e1_peakS - e1_start));
  if (t < e1_peakE) return basePeak;
  if (t < e1_end) return basePeak + (1 - basePeak) * ((t - e1_peakE) / (e1_end - e1_peakE));
  return 1;
}

function getSegmentEffectiveSpeedKmH(distanceMeters, now = new Date()) {
  return getSegmentBaseSpeedKmH(distanceMeters) * getTimeOfDayFactor(now);
}

function recomputeCumulativeTravelFromOrigin(originId) {
  cumulativeTravelFromOrigin = {};
  if (!routeStops || !routeStops.length) return;
  const startIndex = routeStops.findIndex(s => s.stop_id === originId);
  if (startIndex < 0) return;

  const baseTime = selectedEtaTime ? new Date(selectedEtaTime.getTime()) : new Date();
  let accDist = 0, accMinutes = 0, curTime = new Date(baseTime.getTime());
  cumulativeTravelFromOrigin[originId] = { distanceMeters: 0, travelMinutes: 0 };

  for (let i = startIndex + 1; i < routeStops.length; i++) {
    const prev = routeStops[i - 1], cur = routeStops[i];
    const seg = computeSegmentDistanceMeters(prev, cur);
    if (!seg || seg <= 0) {
      cumulativeTravelFromOrigin[cur.stop_id] = { distanceMeters: accDist, travelMinutes: Math.round(accMinutes) };
      continue;
    }
    accDist += seg;
    const vKmH = getSegmentEffectiveSpeedKmH(seg, curTime);
    const minutes = ((seg / 1000) / vKmH) * 60;
    accMinutes += minutes;
    curTime = new Date(curTime.getTime() + minutes * 60000);
    cumulativeTravelFromOrigin[cur.stop_id] = { distanceMeters: accDist, travelMinutes: Math.round(accMinutes) };
  }
}

function computeBearingDegrees(lat1, lon1, lat2, lon2) {
  const toRad = d => d * Math.PI / 180, toDeg = r => r * 180 / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function getSolarPositionHK(date = new Date(), lat = 22.3193, lon = 114.1694) {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const epsilon = (23.439 - 0.0000004 * n) * rad;
  const dec = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const ra = (Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda)) * deg + 360) % 360;
  const gmst = (280.46061837 + 360.98564736629 * n) % 360;
  const lst = (gmst + lon + 360) % 360;
  const haRad = (((lst - ra + 540) % 360) - 180) * rad;
  const latRad = lat * rad;
  const sinAlt = Math.sin(latRad) * Math.sin(dec) + Math.cos(latRad) * Math.cos(dec) * Math.cos(haRad);
  const altitudeDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * deg;
  const yAz = -Math.sin(haRad);
  const xAz = Math.tan(dec) * Math.cos(latRad) - Math.sin(latRad) * Math.cos(haRad);
  const azimuthDeg = (Math.atan2(yAz, xAz) * deg + 360) % 360;
  return { altitudeDeg, azimuthDeg };
}

function compassLabelFromDegree(deg) {
  const dirs = ["正北", "東北", "正東", "東南", "正南", "西南", "正西", "西北"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function getSunRouteColorTheme(routeObj) {
  if (!routeObj) return { type: "kmb", label: "巴士", bodyFill: "#e53935", bodyStroke: "#991b1b", isGmb: false, isJoint: false };
  const co = String(routeObj.company || "KMB").toUpperCase();
  const rCode = String(routeObj.route || "").toUpperCase();
  if (isGmbCompany(co)) {
    return { type: "gmb", label: "19座專線小巴", bodyFill: "#16a34a", bodyStroke: "#14532d", isGmb: true, isJoint: false };
  }
  const isJoint = (/^(N)?[1369]\d{2}[A-Z]?$/.test(rCode) || ["S1", "R8"].includes(rCode));
  if (isJoint) {
    return { type: "joint", label: "聯營巴士", bodyFill: "url(#sunJointGrad)", bodyStroke: "#9a3412", isGmb: false, isJoint: true };
  }
  if (co === "CTB") {
    return { type: "ctb", label: "城巴", bodyFill: "#eab308", bodyStroke: "#854d0e", isGmb: false, isJoint: false };
  }
  return { type: "kmb", label: "九巴", bodyFill: "#e53935", bodyStroke: "#991b1b", isGmb: false, isJoint: false };
}

function getSunSeatAdviceData(stopsList, startStopId, endStopId = null, routeObj = null) {
  if (!stopsList || stopsList.length < 2) return null;

  let startIdx = 0;
  if (startStopId) {
    const found = stopsList.findIndex(s => s.stop_id === startStopId);
    if (found >= 0) startIdx = found;
  }

  // 未揀落車站就一路計到總站
  let endIdx = stopsList.length - 1;
  if (endStopId) {
    const foundEnd = stopsList.findIndex((s, idx) => idx > startIdx && s.stop_id === endStopId);
    if (foundEnd > startIdx) endIdx = foundEnd;
  }
  if (endIdx <= startIdx) {
    startIdx = 0;
    endIdx = stopsList.length - 1;
  }

  const getCoord = (st) => {
    if (!st) return null;
    const info = allStopsMap.get(st.stop_id);
    const lat = parseFloat((st.lat != null ? st.lat : (info && info.lat)));
    const lon = parseFloat((st.long != null ? st.long : (info && info.long)));
    return (isFinite(lat) && isFinite(lon)) ? { lat, lon } : null;
  };

  const firstCoord = getCoord(stopsList[startIdx]) || getCoord(stopsList[0]);
  if (!firstCoord) return null;

  const { altitudeDeg, azimuthDeg } = getSolarPositionHK(new Date(), firstCoord.lat, firstCoord.lon);
  const sunDirName = compassLabelFromDegree(azimuthDeg);

  // 逐站距離加權計算左右受曬
  // 視角：香港右軚車 + 「車頭向下（▼ 車頭）」（乘客上車望向車尾第一身視角）
  //   行車右側（司機位側）＝ 畫面左邊
  //   行車左側（上車門側）＝ 畫面右邊
  // diff = ((azimuthDeg - segBearing + 540) % 360) - 180
  //   diff > 0：太陽喺行車右側（司機位側）→ 畫面左邊受曬 → 建議坐畫面右邊（車門側）
  //   diff < 0：太陽喺行車左側（上車門側）→ 畫面右邊受曬 → 建議坐畫面左邊（司機位側）
  let totalDist = 0;
  let screenLeftSunWeight = 0;  // 畫面左邊（司機位側）受曬加權距離
  let screenRightSunWeight = 0; // 畫面右邊（車門側）受曬加權距離
  let vecX = 0, vecY = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const c1 = getCoord(stopsList[i]);
    const c2 = getCoord(stopsList[i + 1]);
    if (!c1 || !c2) continue;
    const segDist = haversineDistanceMeters(c1.lat, c1.lon, c2.lat, c2.lon);
    if (!isFinite(segDist) || segDist < 5) continue;

    const segBearing = computeBearingDegrees(c1.lat, c1.lon, c2.lat, c2.lon);
    const radB = segBearing * Math.PI / 180;
    vecX += Math.sin(radB) * segDist;
    vecY += Math.cos(radB) * segDist;

    const diff = ((azimuthDeg - segBearing + 540) % 360) - 180;
    const absDiff = Math.abs(diff);

    totalDist += segDist;
    if (absDiff >= 15 && absDiff <= 165) {
      const lateralExposure = Math.sin(absDiff * Math.PI / 180);
      if (diff > 0) {
        // 太陽喺行車右側（司機位側）＝ 畫面左邊受曬
        screenLeftSunWeight += segDist * lateralExposure;
      } else {
        // 太陽喺行車左側（上車門側）＝ 畫面右邊受曬
        screenRightSunWeight += segDist * lateralExposure;
      }
    }
  }

  if (totalDist <= 0) return null;

  const avgBearing = (Math.atan2(vecX, vecY) * 180 / Math.PI + 360) % 360;
  const busDirName = compassLabelFromDegree(avgBearing);
  const stopRangeText = `${stopsList[startIdx].name_tc ? stripBracketCode(stopsList[startIdx].name_tc) : "起點"} ➔ ${stopsList[endIdx].name_tc ? stripBracketCode(stopsList[endIdx].name_tc) : "總站"}`;
  const theme = getSunRouteColorTheme(routeObj || currentRoute);

  const screenLeftPct = Math.min(100, Math.round((screenLeftSunWeight / totalDist) * 100));
  const screenRightPct = Math.min(100, Math.round((screenRightSunWeight / totalDist) * 100));

  if (altitudeDeg <= 2) {
    return {
      mode: "night",
      headline: "🌙 夜間／無猛烈日光",
      sub: `車向${busDirName} · 坐左或右邊都唔曬`,
      detail: `計算路段：${stopRangeText}`,
      screenLeftState: "neutral",
      screenRightState: "neutral",
      screenLeftPct: 0,
      screenRightPct: 0,
      recommendSide: "either",
      theme
    };
  }

  if (altitudeDeg >= 68) {
    return {
      mode: "noon",
      headline: "☀️ 正午太陽喺頭頂",
      sub: `仰角 ${Math.round(altitudeDeg)}° · 左右受光相若`,
      detail: `計算路段：${stopRangeText}`,
      screenLeftState: "neutral",
      screenRightState: "neutral",
      screenLeftPct,
      screenRightPct,
      recommendSide: "either",
      theme
    };
  }

  const intensity = altitudeDeg >= 25 ? "陽光猛烈" : "斜陽直射";
  const pctDiff = Math.abs(screenLeftPct - screenRightPct);

  if (screenLeftPct < 10 && screenRightPct < 10) {
    return {
      mode: "low",
      headline: "😎 兩邊都唔算曬",
      sub: `太陽喺${sunDirName}（${intensity}）· 司機側 ${screenLeftPct}% ｜ 車門側 ${screenRightPct}%`,
      detail: `計算路段：${stopRangeText}`,
      screenLeftState: "cool",
      screenRightState: "cool",
      screenLeftPct,
      screenRightPct,
      recommendSide: "either",
      theme
    };
  }

  if (pctDiff < 8) {
    return {
      mode: "balanced",
      headline: "🌤️ 兩邊受曬相若",
      sub: `太陽喺${sunDirName} · 司機側 ${screenLeftPct}% ｜ 車門側 ${screenRightPct}%`,
      detail: `計算路段：${stopRangeText}`,
      screenLeftState: "hot",
      screenRightState: "hot",
      screenLeftPct,
      screenRightPct,
      recommendSide: "either",
      theme
    };
  }

  // 畫面左邊（司機位側）較曬 → 建議坐畫面右邊（上車門側）
  // 畫面右邊（上車門側）較曬 → 建議坐畫面左邊（司機位側）
  const sitScreenRight = screenLeftPct > screenRightPct;

  return {
    mode: sitScreenRight ? "sit-right" : "sit-left",
    headline: sitScreenRight
      ? "😎 建議坐【上車望入去右邊】（車門側）"
      : "😎 建議坐【上車望入去左邊】（司機位側）",
    sub: `☀️ 太陽喺${sunDirName}（${intensity}）· 司機側(左) ${screenLeftPct}% ｜ 車門側(右) ${screenRightPct}%`,
    detail: `逐站距離加權：${stopRangeText}`,
    screenLeftState: sitScreenRight ? "hot" : "cool",
    screenRightState: sitScreenRight ? "cool" : "hot",
    screenLeftPct,
    screenRightPct,
    recommendSide: sitScreenRight ? "screen-right" : "screen-left",
    theme
  };
}

function computeSunSeatAdviceForStops(stopsList, startStopId, endStopId = null) {
  const data = getSunSeatAdviceData(stopsList, startStopId, endStopId);
  if (!data) return "";
  return `${data.headline}｜${data.sub}`;
}

function buildCabinTopViewSVG(data, compact = false) {
  const theme = data.theme || getSunRouteColorTheme(null);
  const leftState = data.screenLeftState || "neutral";
  const rightState = data.screenRightState || "neutral";

  const zoneColor = (st) => {
    if (st === "cool") return { bg: "#dcfce7", seat: "#16a34a", seatDark: "#14532d" };
    if (st === "hot") return { bg: "#ffedd5", seat: "#ea580c", seatDark: "#9a3412" };
    return { bg: "#f1f5f9", seat: "#2563eb", seatDark: "#1e3a8a" };
  };

  const L = zoneColor(leftState);
  const R = zoneColor(rightState);
  const gradId = `sunJointGrad_${compact ? "c" : "f"}`;
  const bodyFill = theme.isJoint ? `url(#${gradId})` : theme.bodyFill;
  const w = compact ? 76 : 148;
  const h = compact ? 132 : 254;

  const seatRect = (x, y, sw, sh, c) =>
    `<rect x="${x}" y="${y}" width="${sw}" height="${sh}" rx="2.5" fill="${c.seat}" stroke="${c.seatDark}" stroke-width="0.9"/>` +
    `<rect x="${x + 1.2}" y="${y + 0.8}" width="${sw - 2.4}" height="2.4" rx="1" fill="${c.seatDark}" opacity="0.65"/>`;

  let seatsSvg = "";

  if (theme.isGmb) {
    // 香港標準 19 座專線小巴（Toyota Coaster）車頭向下視角：
    // 頂部（車尾）：最後 1 排 4 座連排（左 2 + 右 2）
    // 中間 5 排（2+1 排列）：畫面左邊（司機位側）雙人座 × 5 排 = 10 座；畫面右邊（車門側）單人座 × 5 排 = 5 座
    // 總計：4 + 10 + 5 = 19 座
    // 車尾 4 座連排 (y = 14)
    seatsSvg += seatRect(14, 14, 20, 16, L);
    seatsSvg += seatRect(36, 14, 20, 16, L);
    seatsSvg += seatRect(64, 14, 20, 16, R);
    seatsSvg += seatRect(86, 14, 20, 16, R);

    // 中間 5 排（左邊司機側 2 座 + 走廊 + 右邊車門側 1 座）
    for (let row = 0; row < 5; row++) {
      const y = 37 + row * 24;
      seatsSvg += seatRect(14, y, 21, 17, L);
      seatsSvg += seatRect(37, y, 21, 17, L);
      seatsSvg += seatRect(84, y, 22, 17, R);
    }
  } else {
    // 標準巴士 2+2 座位排列（車頭向下視角：左半司機位側 2 座 + 走廊 + 右半車門側 2 座）
    for (let row = 0; row < 6; row++) {
      const y = 14 + row * 23;
      seatsSvg += seatRect(14, y, 18, 16, L);
      seatsSvg += seatRect(34, y, 18, 16, L);
      seatsSvg += seatRect(68, y, 18, 16, R);
      seatsSvg += seatRect(88, y, 18, 16, R);
    }
  }

  // 車頭（底部，y = 158..198）：
  // 香港右軚：行車右側＝司機位 → 喺「車頭向下」俯視圖中，司機位喺畫面左邊！
  // 行車左側＝上車門 → 喺「車頭向下」俯視圖中，上車門喺畫面右邊！
  const driverAndDoorSvg = `
    <!-- 擋板分隔線 -->
    <line x1="12" y1="158" x2="58" y2="158" stroke="#475569" stroke-width="2"/>
    <line x1="80" y1="158" x2="108" y2="158" stroke="#475569" stroke-width="2"/>
    <!-- 畫面左邊：司機位 + 軚盤 -->
    <rect x="17" y="162" width="24" height="19" rx="3" fill="#fde047" stroke="#854d0e" stroke-width="1.3"/>
    <circle cx="29" cy="189" r="7.5" fill="none" stroke="#475569" stroke-width="2.2"/>
    <circle cx="29" cy="189" r="2" fill="#475569"/>
    <line x1="29" y1="181.5" x2="29" y2="189" stroke="#475569" stroke-width="1.6"/>
    <line x1="22.5" y1="192.5" x2="29" y2="189" stroke="#475569" stroke-width="1.6"/>
    <line x1="35.5" y1="192.5" x2="29" y2="189" stroke="#475569" stroke-width="1.6"/>
    <text x="29" y="175" text-anchor="middle" font-size="8" font-weight="900" fill="#713f12">司機</text>

    <!-- 畫面右邊：上車門 + 箭嘴 -->
    <rect x="106" y="162" width="6" height="28" rx="1.5" fill="#10b981" stroke="#065f46" stroke-width="1"/>
    <path d="M98 176 L86 176 M91 171 L86 176 L91 181" fill="none" stroke="#047857" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="93" y="193" text-anchor="middle" font-size="8" font-weight="900" fill="#065f46">上車門</text>
  `;

  // 兩側倒後鏡（喺底部車頭兩邊）
  const mirrorsSvg = `
    <path d="M8 192 Q2 197 4 202 L10 202" fill="none" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M112 192 Q118 197 116 202 L110 202" fill="none" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"/>
  `;

  return `
    <svg viewBox="0 0 120 218" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;flex-shrink:0;">
      <defs>
        <linearGradient id="${gradId}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="50%" stop-color="#e53935"/>
          <stop offset="50%" stop-color="#eab308"/>
        </linearGradient>
      </defs>
      ${mirrorsSvg}
      <!-- 車身外殼 -->
      <rect x="7" y="4" width="106" height="198" rx="13" fill="${bodyFill}" stroke="${theme.bodyStroke}" stroke-width="2.5"/>
      <!-- 車廂內底色（左半司機側 / 右半車門側） -->
      <rect x="11" y="9" width="49" height="188" rx="8" fill="${L.bg}"/>
      <rect x="60" y="9" width="49" height="188" rx="8" fill="${R.bg}"/>
      <!-- 中央走廊 -->
      <rect x="${theme.isGmb ? 60 : 54}" y="${theme.isGmb ? 34 : 10}" width="${theme.isGmb ? 21 : 12}" height="${theme.isGmb ? 124 : 146}" fill="#e2e8f0" opacity="0.7"/>
      ${seatsSvg}
      ${driverAndDoorSvg}
      <!-- 底部車頭方向標籤 -->
      <rect x="18" y="203" width="84" height="14" rx="7" fill="#0f172a"/>
      <text x="60" y="213" text-anchor="middle" font-size="9" font-weight="900" fill="#ffffff">▼ 車頭方向</text>
    </svg>
  `;
}

let sunPopupAutoTimer = null;
let sunPopupTouchStartY = 0;
let sunPopupTouchStartX = 0;

function closeSunFloatingPopup() {
  const el = document.getElementById("sun-floating-popup");
  if (el) el.classList.remove("show");
  if (sunPopupAutoTimer) {
    clearTimeout(sunPopupAutoTimer);
    sunPopupAutoTimer = null;
  }
}

function showSunSeatFloatingPopup(data) {
  if (!data) return;
  let popup = document.getElementById("sun-floating-popup");
  if (!popup) {
    popup = document.createElement("div");
    popup.id = "sun-floating-popup";
    document.body.appendChild(popup);

    popup.addEventListener("touchstart", e => {
      if (!e.touches || !e.touches.length) return;
      sunPopupTouchStartX = e.touches[0].clientX;
      sunPopupTouchStartY = e.touches[0].clientY;
    }, { passive: true });
    popup.addEventListener("touchend", e => {
      if (!e.changedTouches || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sunPopupTouchStartX;
      const dy = e.changedTouches[0].clientY - sunPopupTouchStartY;
      if (dy < -25 || Math.abs(dx) > 45) closeSunFloatingPopup();
    }, { passive: true });
  }

  const leftBadgeCls = data.screenLeftState === "cool" ? "is-cool" : (data.screenLeftState === "hot" ? "is-hot" : "is-neutral");
  const rightBadgeCls = data.screenRightState === "cool" ? "is-cool" : (data.screenRightState === "hot" ? "is-hot" : "is-neutral");

  popup.innerHTML = `
    <div class="sun-fp-card">
      <button type="button" class="sun-fp-close" id="btnCloseSunFp" aria-label="關閉防曬提示">✕</button>
      <div class="sun-fp-body">
        <div class="sun-fp-svg-wrap">
          ${buildCabinTopViewSVG(data, false)}
        </div>
        <div class="sun-fp-text">
          <div class="sun-fp-tag">${data.theme ? data.theme.label : "巴士"} · 上車望向車尾視角</div>
          <div class="sun-fp-headline">${data.headline}</div>
          <div class="sun-fp-pct-row">
            <div class="sun-fp-pct-pill ${leftBadgeCls}">
              <span>⬅️ 畫面左邊（司機側）</span>
              <strong>受曬 ${data.screenLeftPct}%</strong>
            </div>
            <div class="sun-fp-pct-pill ${rightBadgeCls}">
              <span>➡️ 畫面右邊（車門側）</span>
              <strong>受曬 ${data.screenRightPct}%</strong>
            </div>
          </div>
          <div class="sun-fp-sub">${data.sub}</div>
          <div class="sun-fp-detail">${data.detail || ""}</div>
        </div>
      </div>
      <div class="sun-fp-progress-track"><div class="sun-fp-progress-bar" id="sunFpProgressBar"></div></div>
    </div>
  `;

  const closeBtn = document.getElementById("btnCloseSunFp");
  if (closeBtn) closeBtn.onclick = (e) => { e.stopPropagation(); closeSunFloatingPopup(); };

  popup.classList.remove("show");
  void popup.offsetWidth; // trigger reflow for progress bar animation
  popup.classList.add("show");

  if (sunPopupAutoTimer) clearTimeout(sunPopupAutoTimer);
  sunPopupAutoTimer = setTimeout(() => {
    closeSunFloatingPopup();
  }, 5000);
}

function renderMiniBusSunWidget(el, stopsList, startStopId, endStopId = null, routeObj = null, autoPopup = false) {
  if (!el) return;
  const data = getSunSeatAdviceData(stopsList, startStopId, endStopId, routeObj);
  if (!data) {
    el.innerHTML = "";
    return;
  }
  const cardExtra = (data.mode === "night" || data.mode === "noon") ? " is-calm" : "";
  el.innerHTML = `
    <div class="sun-bus-card${cardExtra}" title="撳一下查看車廂防曬座位圖" style="cursor:pointer;">
      <div class="sun-bus-info">
        <div class="sun-bus-headline">${data.headline}</div>
        <div class="sun-bus-sub">${data.sub}</div>
      </div>
      <span class="sun-bus-tap-btn">座位圖 ›</span>
    </div>
  `;
  const cardEl = el.querySelector(".sun-bus-card");
  if (cardEl) {
    cardEl.onclick = (e) => {
      e.stopPropagation();
      showSunSeatFloatingPopup(data);
    };
  }
  if (autoPopup) {
    showSunSeatFloatingPopup(data);
  }
}

function updateMainSunAdviceUI(autoPopup = false) {
  renderMiniBusSunWidget(document.getElementById("sunAdviceInfo"), routeStops, originStopId, transferStopId, currentRoute, autoPopup);
}

function updateTransferSunAdviceUI(autoPopup = false) {
  renderMiniBusSunWidget(document.getElementById("transferSunAdviceInfo"), transferRouteStops, transferCurrentStopId, null, transferRoute, autoPopup);
}


