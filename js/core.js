/* =========================================================================
   Bus Transit — js/core.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L1374–L2630。
   載入順序 8/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：init() 定義、Step 1 路線輸入與虛擬鍵盤、清除狀態、Step 2 揀方向、Step 3 車站＋轉車模式、估搭緊邊班車
   ========================================================================= */
/* ========== INIT ========== */

async function init() {
  try {
    allRoutes = await loadAllBusData();
    const uMap = new Map();
    for (const r of allRoutes) {
      const key = `${r.company}-${r.route}-${r.service_type}`;
      if (!uMap.has(key)) uMap.set(key, r);
    }
    uniqueRoutes = Array.from(uMap.values());

    currentInput = "";
    updateRouteInputDisplay();
    candidateRoutes = uniqueRoutes.slice();
    renderRouteList();
    renderVirtualKeyboard();
    renderTransferVirtualKeyboard();

    const btnResetTransfer = document.getElementById("btnResetTransfer");
    if (btnResetTransfer) {
      btnResetTransfer.onclick = resetTransferOnly;
    }
  } catch (e) {
    console.error(e);
    const rl = document.getElementById("routeList");
    if (rl) rl.textContent = "載入路線失敗：" + e.message;
  }
  checkUrlForRoute();
}

/* ========== Step1: 路線輸入與虛擬鍵盤 ========== */

function updateRouteInputDisplay() {
  const el = document.getElementById("routeInputDisplay");
  if (!el) return;
  if (currentRoute) {
    el.textContent = `${currentRoute.route}（${currentRoute.orig_tc} ↔ ${currentRoute.dest_tc}）`;
  } else {
    el.textContent = currentInput || "(未輸入)";
  }
  // ★ 新增：只喺主頁（未揀巴士路線果陣）顯示點對點導航掣
  const p2pBtn = document.getElementById("btnOpenP2PNav");
  if (p2pBtn) p2pBtn.style.display = currentRoute ? "none" : "inline-flex";
}


function filterRoutesByInput() {
  if (!currentInput) {
    candidateRoutes = uniqueRoutes.slice();
    return;
  }
  const kw = currentInput.toLowerCase();
  candidateRoutes = uniqueRoutes.filter(r => r.route.toLowerCase().startsWith(kw));
}


function updateAfterInputChange() {
  updateRouteInputDisplay();
  filterRoutesByInput();
  renderRouteList();
  renderVirtualKeyboard();
}

function renderVirtualKeyboard() {
  const container = document.getElementById("vk-container");
  const layout = document.getElementById("step1-layout");
  if (!container) return;
  container.innerHTML = "";

  if (currentRoute && keyboardHidden) {
    if (layout) layout.classList.add("compact-mode");
    const clear = document.createElement("div");
    clear.className = "vk-key special";
    clear.textContent = "✕ 重設路線";
    clear.style.backgroundColor = "#fee2e2";
    clear.style.color = "#b91c1c";
    clear.onclick = () => { stopPersistentTrackingNotification(); resetAllState(); setBottomSheetState("half"); };
    container.appendChild(clear);
    return;
  }
  if (layout) layout.classList.remove("compact-mode");

  const baseRoutes = currentInput ? candidateRoutes : uniqueRoutes;
  const usage = computeNextCharUsage(baseRoutes, currentInput);

  const topRow = document.createElement("div");
  topRow.className = "vk-top-grid";

  const backspace = document.createElement("div");
  backspace.className = "vk-key special";
  backspace.textContent = "⌫ 刪除";
  backspace.onclick = () => {
    if (!currentRoute && currentInput.length > 0) {
      currentInput = currentInput.slice(0, -1);
      updateAfterInputChange();
    }
  };

  const clear = document.createElement("div");
  clear.className = "vk-key special";
  clear.textContent = "✕ 清除";
  clear.style.backgroundColor = "#fee2e2";
  clear.style.color = "#b91c1c";
  clear.onclick = () => { stopPersistentTrackingNotification(); resetAllState(); };

  topRow.appendChild(backspace);
  topRow.appendChild(clear);
  container.appendChild(topRow);

  const numpadGrid = document.createElement("div");
  numpadGrid.className = "vk-numpad-grid";
  [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, null].forEach(d => {
    const key = document.createElement("div");
    key.className = "vk-key";
    if (d === null) {
      key.style.visibility = "hidden";
      numpadGrid.appendChild(key);
      return;
    }
    const ch = String(d);
    key.textContent = ch;
    if (!usage.digits[ch]) {
      key.classList.add("disabled");
    } else {
      key.onclick = () => { if (!currentRoute) { currentInput += ch; updateAfterInputChange(); } };
    }
    numpadGrid.appendChild(key);
  });
  container.appendChild(numpadGrid);

  const lettersWrap = document.createElement("div");
  lettersWrap.className = "vk-letters-wrap";
  Object.keys(usage.letters).filter(ch => usage.letters[ch]).forEach(ch => {
    const key = document.createElement("div");
    key.className = "vk-key letter-key";
    key.textContent = ch;
    key.onclick = () => { if (!currentRoute) { currentInput += ch; updateAfterInputChange(); } };
    lettersWrap.appendChild(key);
  });
  container.appendChild(lettersWrap);
}

function renderTransferVirtualKeyboard() {
  const container = document.getElementById("transferVkContainer");
  const layout = document.getElementById("transfer-step1-layout");
  if (!container) return;
  container.innerHTML = "";

  if (transferKeyboardHidden) {
    if (layout) layout.classList.add("compact-mode");
    const clear = document.createElement("div");
    clear.className = "vk-key special";
    clear.textContent = "✕ 改選轉車線";
    clear.style.backgroundColor = "#fee2e2";
    clear.style.color = "#b91c1c";
    clear.onclick = () => resetTransferOnly();
    container.appendChild(clear);
    return;
  }
  if (layout) layout.classList.remove("compact-mode");

  const baseRoutes = transferCurrentInput ? transferCandidateRoutes : uniqueRoutes;
  const usage = computeNextCharUsage(baseRoutes, transferCurrentInput);

  const topRow = document.createElement("div");
  topRow.className = "vk-top-grid";

  const backspace = document.createElement("div");
  backspace.className = "vk-key special";
  backspace.textContent = "⌫ 刪除";
  backspace.onclick = () => {
    if (transferCurrentInput.length > 0) {
      transferCurrentInput = transferCurrentInput.slice(0, -1);
      updateAfterTransferInputChange();
    }
  };

  const clear = document.createElement("div");
  clear.className = "vk-key special";
  clear.textContent = "✕ 清除";
  clear.style.backgroundColor = "#fee2e2";
  clear.style.color = "#b91c1c";
  clear.onclick = () => {
    transferCurrentInput = "";
    transferCandidateRoutes = [];
    const d1 = document.getElementById("transferRouteInputDisplay");
    const d2 = document.getElementById("transferRouteList");
    if (d1) d1.textContent = "(未輸入)";
    if (d2) d2.textContent = "請輸入路線，會以同名站作為預設轉車站。";
    renderTransferVirtualKeyboard();
  };

  topRow.appendChild(backspace);
  topRow.appendChild(clear);
  container.appendChild(topRow);

  const numpadGrid = document.createElement("div");
  numpadGrid.className = "vk-numpad-grid";
  [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, null].forEach(d => {
    const key = document.createElement("div");
    key.className = "vk-key";
    if (d === null) {
      key.style.visibility = "hidden";
      numpadGrid.appendChild(key);
      return;
    }
    const ch = String(d);
    key.textContent = ch;
    if (!usage.digits[ch]) {
      key.classList.add("disabled");
    } else {
      key.onclick = () => { transferCurrentInput += ch; updateAfterTransferInputChange(); };
    }
    numpadGrid.appendChild(key);
  });
  container.appendChild(numpadGrid);

  const lettersWrap = document.createElement("div");
  lettersWrap.className = "vk-letters-wrap";
  Object.keys(usage.letters).filter(ch => usage.letters[ch]).forEach(ch => {
    const key = document.createElement("div");
    key.className = "vk-key letter-key";
    key.textContent = ch;
    key.onclick = () => { transferCurrentInput += ch; updateAfterTransferInputChange(); };
    lettersWrap.appendChild(key);
  });
  container.appendChild(lettersWrap);
}

/* ========== 清除狀態 ========== */

function clearTransferState() {
  if (transferEtaTimer) { clearInterval(transferEtaTimer); transferEtaTimer = null; }

  transferRoute = null;
  transferServiceType = "1";
  transferDirection = null;
  transferDirectionCode = null;
  transferRouteStops = [];
  transferCurrentStopId = null;
  transferEtaTimesByStop = {};
  transferCurrentInput = "";
  transferCandidateRoutes = [];
  transferKeyboardHidden = false;

  const d1 = document.getElementById("transferRouteInputDisplay");
  if (d1) d1.textContent = "(未輸入)";
  const d2 = document.getElementById("transferRouteList");
  if (d2) d2.textContent = "請輸入路線，會以同名站作為預設轉車站。";
  const d3 = document.getElementById("transferStopList");
  if (d3) d3.innerHTML = "";
  const d4 = document.getElementById("transferHeadwayInfo");
  if (d4) d4.textContent = "";
  const dSun = document.getElementById("transferSunAdviceInfo");
  if (dSun) dSun.textContent = "";

  const btnIn = document.getElementById("transferDirInbound");
  const btnOut = document.getElementById("transferDirOutbound");
  if (btnIn) { btnIn.disabled = true; btnIn.textContent = "往 ? 方向"; btnIn.style.display = ""; }
  if (btnOut) { btnOut.disabled = true; btnOut.textContent = "往 ? 方向"; btnOut.style.display = ""; }

  const t1 = document.getElementById("step4-title");
  if (t1) t1.style.display = "";
  const t2 = document.getElementById("transfer-step1-layout");
  if (t2) { t2.style.display = "flex"; t2.classList.remove("compact-mode"); }

  const dirBlock = document.getElementById("transfer-direction-block");
  if (dirBlock) {
    dirBlock.style.display = "";
    const dirButtons = dirBlock.querySelector(".direction-buttons");
    const dirLabel = dirBlock.querySelector("strong");
    if (dirButtons) dirButtons.style.display = "";
    if (dirLabel) dirLabel.style.display = "";
  }

  const stopBlock = document.getElementById("transfer-stop-block");
  if (stopBlock) stopBlock.style.display = "";

  const btnReset = document.getElementById("btnResetTransfer");
  if (btnReset) btnReset.style.display = "none";

  renderTransferVirtualKeyboard();
  saveAppState();
}

function resetTransferOnly() {
  clearSecondRouteVisual();
  clearTransferState();
  const tSec = document.getElementById("transfer-search-section");
  if (tSec) tSec.style.display = "block";
}

function resetAllState() {
  routeStops = [];
  transferRouteStops = [];
  mainRouteRenderToken++;
  secondRouteRenderToken++;

  clearSecondRouteVisual();

  originStopId = null;
  originSeq = null;
  transferStopId = null;
  transferSeq = null;
  transferStopName = null;
  mode = "normal";

  clearMainTimers();
  if (transferEtaTimer) { clearInterval(transferEtaTimer); transferEtaTimer = null; }

  currentRoute = null;
  currentInput = "";
  currentDirection = null;
  currentDirectionCode = null;
  inboundTerminalName = "?";
  outboundTerminalName = "?";
  currentStopId = null;
  keyboardHidden = false;
  etaTimesByStop = {};
  cumulativeTravelFromOrigin = null;

  selectedEtaId = null;
  selectedEtaTime = null;
  selectedEtaStatus = null;

  clearTransferState();
  const tSec = document.getElementById("transfer-search-section");
  if (tSec) tSec.style.display = "none";

  const hInfo = document.getElementById("headwayInfo");
  if (hInfo) hInfo.textContent = "";
  const sunInfo = document.getElementById("sunAdviceInfo");
  if (sunInfo) sunInfo.textContent = "";
  const walkInfo = document.getElementById("userWalkInfo");
  if (walkInfo) walkInfo.textContent = "";
  const icInfo = document.getElementById("interchangeInfo");
  if (icInfo) icInfo.textContent = "";
  const stopList = document.getElementById("stopList");
  if (stopList) stopList.innerHTML = "";
  const icCtrl = document.getElementById("interchangeControls");
  if (icCtrl) icCtrl.innerHTML = "";

  const btnIn = document.getElementById("dirInbound");
  const btnOut = document.getElementById("dirOutbound");
  if (btnIn) { btnIn.disabled = true; btnIn.textContent = "往 ? 方向"; btnIn.style.display = ""; }
  if (btnOut) { btnOut.disabled = true; btnOut.textContent = "往 ? 方向"; btnOut.style.display = ""; }

  updateRouteInputDisplay();
  renderRouteList();
  renderVirtualKeyboard();
  saveAppState();

  if (map) {
    if (window.mainRouteLine && map.hasLayer(window.mainRouteLine)) map.removeLayer(window.mainRouteLine);
    window.mainRouteLine = null;

    if (window.allStopMarkers) {
      window.allStopMarkers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
    }
    window.allStopMarkers = [];

    if (userToStopRouteLayer && map.hasLayer(userToStopRouteLayer)) map.removeLayer(userToStopRouteLayer);
    userToStopRouteLayer = null;

    renderUserLocationSpot();
    if (userLat != null && userLon != null) map.setView([userLat, userLon], 15);
    else map.setView([22.32, 114.17], 12);
  }
}

/* ========== Step2: 揀方向 ========== */

async function getStopDetail(company, stopId) {
  if (allStopsMap.has(stopId)) return allStopsMap.get(stopId);
  try {
    const res = await BusAPI.getStop(company, stopId);
    if (res && res.data) {
      const stopData = { ...res.data, company: company };
      allStopsMap.set(stopId, stopData);
      return stopData;
    }
  } catch (e) {}
  return null;
}

async function selectRoute(route) {
  clearMainTimers();
  if (route && isGmbCompany(route.company)) await ensureGmbRouteMeta(route);

  currentRoute = route;
  currentServiceType = route.service_type || "1";
  currentDirection = null;
  currentDirectionCode = null;
  inboundTerminalName = "?";
  outboundTerminalName = "?";
  routeStops = [];
  currentStopId = null;
  etaTimesByStop = {};
  cumulativeTravelFromOrigin = null;
  mode = "normal";
  originStopId = null;
  transferStopId = null;
  transferStopName = null;
  selectedEtaId = null;
  selectedEtaTime = null;
  selectedEtaStatus = null;

  const icInfo = document.getElementById("interchangeInfo");
  if (icInfo) icInfo.textContent = "";
  const icCtrl = document.getElementById("interchangeControls");
  if (icCtrl) icCtrl.innerHTML = "";
  const tSec = document.getElementById("transfer-search-section");
  if (tSec) tSec.style.display = "none";
  clearTransferState();

  updateRouteInputDisplay();
  const hInfo = document.getElementById("headwayInfo");
  if (hInfo) hInfo.textContent = "";
  const stopList = document.getElementById("stopList");
  if (stopList) stopList.innerHTML = "";

  const btnIn = document.getElementById("dirInbound");
  const btnOut = document.getElementById("dirOutbound");
  if (!btnIn || !btnOut) return;

  btnIn.style.display = "";
  btnOut.style.display = "";
  btnIn.disabled = true;
  btnOut.disabled = true;
  btnIn.textContent = "載入方向中...";
  btnOut.textContent = "載入方向中...";

  keyboardHidden = true;
  renderRouteList();
  renderVirtualKeyboard();

  try {
    const company = currentRoute.company;
    const routeId = currentRoute.route;
    const st = currentServiceType;

    const [inData, outData] = await Promise.allSettled([
      BusAPI.getRouteStops(company, routeId, "inbound", st),
      BusAPI.getRouteStops(company, routeId, "outbound", st)
    ]);

    let hasInbound = false;
    let hasOutbound = false;

    if (inData.status === "fulfilled") {
      const list = (inData.value.data || []).sort((a, b) => a.seq - b.seq);
      if (list.length > 0) {
        hasInbound = true;
        if (isGmbCompany(company) && currentRoute.gmbInTerm) {
          inboundTerminalName = stripBracketCode(currentRoute.gmbInTerm);
        } else {
          const last = list[list.length - 1];
          const stopInfo = await getStopDetail(company, last.stop);
          inboundTerminalName = stopInfo && stopInfo.name_tc ? stripBracketCode(stopInfo.name_tc) : stripBracketCode(currentRoute.dest_tc);
        }
      }
    }

    if (outData.status === "fulfilled") {
      const list = (outData.value.data || []).sort((a, b) => a.seq - b.seq);
      if (list.length > 0) {
        hasOutbound = true;
        if (isGmbCompany(company) && currentRoute.gmbOutTerm) {
          outboundTerminalName = stripBracketCode(currentRoute.gmbOutTerm);
        } else {
          const last = list[list.length - 1];
          const stopInfo = await getStopDetail(company, last.stop);
          outboundTerminalName = stopInfo && stopInfo.name_tc ? stripBracketCode(stopInfo.name_tc) : stripBracketCode(currentRoute.orig_tc);
        }
      }
    }

    const finalInName = inboundTerminalName !== "?" ? inboundTerminalName : stripBracketCode(currentRoute.dest_tc);
    const finalOutName = outboundTerminalName !== "?" ? outboundTerminalName : stripBracketCode(currentRoute.orig_tc);

    if (hasInbound && hasOutbound) {
      btnIn.textContent = `往 ${finalInName} 方向`;
      btnIn.disabled = false;
      btnOut.textContent = `往 ${finalOutName} 方向`;
      btnOut.disabled = false;
    } else if (hasInbound) {
      btnIn.textContent = `往 ${finalInName} 方向`;
      btnIn.disabled = false;
      btnOut.style.display = "none";
      setTimeout(() => btnIn.click(), 50);
    } else if (hasOutbound) {
      btnOut.textContent = `往 ${finalOutName} 方向`;
      btnOut.disabled = false;
      btnIn.style.display = "none";
      setTimeout(() => btnOut.click(), 50);
    } else {
      btnIn.textContent = "無此方向";
      btnOut.textContent = "無此方向";
    }
  } catch (e) {
    btnIn.textContent = "往 ? 方向";
    btnOut.textContent = "往 ? 方向";
  }
}

document.getElementById("dirInbound").addEventListener("click", () => {
  if (!currentRoute) return;
  currentDirection = "inbound";
  currentDirectionCode = "I";
  loadRouteStopsForCurrentDirection();
});

document.getElementById("dirOutbound").addEventListener("click", () => {
  if (!currentRoute) return;
  currentDirection = "outbound";
  currentDirectionCode = "O";
  loadRouteStopsForCurrentDirection();
});

async function loadRouteStopsForCurrentDirection() {
  if (!currentRoute || !currentDirection) return;
  clearMainTimers();
  const company = currentRoute.company;
  const routeId = currentRoute.route;
  const serviceType = currentServiceType;

  const stopList = document.getElementById("stopList");
  if (stopList) stopList.innerHTML = "載入路線站點中...";
  currentStopId = null;
  etaTimesByStop = {};
  cumulativeTravelFromOrigin = null;
  mode = "normal";
  originStopId = null;
  transferStopId = null;
  transferStopName = null;

  const hInfo = document.getElementById("headwayInfo");
  if (hInfo) hInfo.textContent = "計算班距中...";
  const icCtrl = document.getElementById("interchangeControls");
  if (icCtrl) icCtrl.innerHTML = "";
  const tSec = document.getElementById("transfer-search-section");
  if (tSec) tSec.style.display = "none";
  clearTransferState();

  try {
    const rsData = await BusAPI.getRouteStops(company, routeId, currentDirection, serviceType);
    const routeStopList = rsData.data || [];

    const stopsWithDetails = await Promise.all(
      routeStopList.map(async (rs) => {
        const stopInfo = await getStopDetail(company, rs.stop);
        return {
          stop_id: rs.stop,
          seq: rs.seq,
          name_tc: stopInfo && stopInfo.name_tc ? stopInfo.name_tc : (rs.name_tc || `(未知站名) ${rs.stop}`),
          name_en: stopInfo && stopInfo.name_en ? stopInfo.name_en : "",
          lat: stopInfo ? stopInfo.lat : null,
          long: stopInfo ? stopInfo.long : null
        };
      })
    );

    routeStops = stopsWithDetails.sort((a, b) => a.seq - b.seq);

    renderStopList();
    updateMainSunAdviceUI();
    await loadEtaSummaryForAllStops();
    await loadHeadwayInfo();

    showRouteStopsOnMap(routeStops);

    if (userLat != null && userLon != null) {
      let nearestStop = null, minDistance = Infinity;
      routeStops.forEach(stop => {
        if (stop.lat && stop.long) {
          const d = haversineDistanceMeters(userLat, userLon, parseFloat(stop.lat), parseFloat(stop.long));
          if (d < minDistance) { minDistance = d; nearestStop = stop; }
        }
      });

      if (nearestStop) {
        showToast(`📍 自動定位：${nearestStop.name_tc}`);
        setTimeout(() => {
          onStopClicked(nearestStop.stop_id, nearestStop.seq);
          const selectedEl = document.querySelector(`.stop-item[data-stop-id="${nearestStop.stop_id}"][data-seq="${nearestStop.seq}"]`);
          if (selectedEl) selectedEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 300);
      }
    }

    // ★ Task 2：由固定 30 秒 setInterval 轉做 setTimeout 鏈，間隔跟 etaPollDelayMs
    // （失敗時 30s → 60s → 120s 指數退避，成功即重置返 30s；見 js/eta.js）。
    // clearInterval / clearTimeout 共用同一個瀏覽器 timer 池，所以舊有
    // clearMainTimers() 用 clearInterval 一樣清得到呢個 timeout。
    if (mainSummaryTimer) { clearInterval(mainSummaryTimer); mainSummaryTimer = null; }
    const mainSummaryTick = async () => {
      mainSummaryTimer = null;
      if (currentRoute && currentDirection && routeStops.length && !etaPollingPaused()) {
        await loadEtaSummaryForAllStops();
        await loadHeadwayInfo();
        updateMainSunAdviceUI();
        if (mode === "interchange_pair") {
          if (originStopId) await loadEtaDetailForStop(originStopId, originSeq);
          if (transferStopId && (transferStopId !== originStopId || transferSeq != originSeq)) {
            await loadEtaDetailForStop(transferStopId, transferSeq);
          }
          await guessBoardingBusAtTransferStop();
        } else if (currentStopId && !selectedStopEtaTimer) {
          await loadEtaDetailForStop(currentStopId, originSeq);
        }
      }
      // 頁面隱藏時都繼續排下一輪（到時再檢查 hidden）；路線已換走就唔再排。
      if (currentRoute && currentDirection && routeStops.length) {
        mainSummaryTimer = setTimeout(mainSummaryTick, etaPollDelayMs);
      }
    };
    mainSummaryTimer = setTimeout(mainSummaryTick, etaPollDelayMs);

    saveAppState();
  } catch (e) {
    if (stopList) stopList.textContent = "載入路線站點失敗：" + e.message;
  }
}

/* ========== Step3: 巴士站 + 轉車模式 ========== */

function renderStopList() {
  const container = document.getElementById("stopList");
  if (!container) return;

  let actualOriginSeq = originSeq;
  if (originStopId && !actualOriginSeq) {
    const match = routeStops.find(s => s.stop_id === originStopId);
    if (match) actualOriginSeq = match.seq;
  }

  let actualTransferSeq = transferSeq;
  if (transferStopId && !actualTransferSeq) {
    const match = routeStops.find(s => s.stop_id === transferStopId);
    if (match) actualTransferSeq = match.seq;
  }

  const ctrlDiv = document.getElementById("interchangeControls");
  const tSec = document.getElementById("transfer-search-section");
  if (ctrlDiv) ctrlDiv.innerHTML = "";
  if (tSec) tSec.style.display = "none";

  // ★ UI 改善：轉車模式說明唔再隱藏，寫明而家係咩狀態、點樣揀轉車站
  const icInfoEl = document.getElementById("interchangeInfo");
  if (icInfoEl) {
    if (mode === "interchange_pick" && originStopId) {
      const _o = routeStops.find(s => s.stop_id === originStopId);
      icInfoEl.textContent = `🔄 轉車模式：已揀上車站「${_o ? _o.name_tc : originStopId}」，撳下面任何一個之後嘅車站旁邊嘅「轉車」掣，揀轉車站。`;
    } else if (mode === "interchange_pair" && originStopId && transferStopId) {
      const _o = routeStops.find(s => s.stop_id === originStopId);
      const _t = routeStops.find(s => s.stop_id === transferStopId);
      icInfoEl.textContent = `🔄 轉車模式：上車站「${_o ? _o.name_tc : ""}」→ 轉車站「${_t ? _t.name_tc : ""}」`;
    } else {
      icInfoEl.textContent = "";
    }
  }

  let originIndex = -1;

  if (mode === "interchange_pick" && originStopId) {
    const origin = routeStops.find(s => s.stop_id === originStopId && s.seq == actualOriginSeq) || routeStops.find(s => s.stop_id === originStopId);
    if (origin) originIndex = routeStops.indexOf(origin);
  } else if (mode === "interchange_pair" && originStopId && transferStopId) {
    const origin = routeStops.find(s => s.stop_id === originStopId && s.seq == actualOriginSeq) || routeStops.find(s => s.stop_id === originStopId);
    const trans = routeStops.find(s => s.stop_id === transferStopId && s.seq == actualTransferSeq) || routeStops.find(s => s.stop_id === transferStopId);
    if (origin) originIndex = routeStops.indexOf(origin);
    transferStopName = trans ? normalizeStopName(trans.name_tc) : null;

    if (ctrlDiv) {
      const btn = document.createElement("button");
      btn.textContent = "取消轉車";
      btn.onclick = exitInterchangeMode;
      ctrlDiv.appendChild(btn);
    }
    if (tSec) tSec.style.display = "block";
    clearTransferState();
  }

  container.innerHTML = "";

  routeStops.forEach((s, index) => {
    let isVisible = true;
    if (mode === "interchange_pair") {
      const isOrigin = (s.stop_id === originStopId && s.seq == actualOriginSeq);
      const isTransfer = (s.stop_id === transferStopId && s.seq == actualTransferSeq);
      if (!isOrigin && !isTransfer) isVisible = false;
    } else if (mode === "interchange_pick") {
      if (originStopId && s.stop_id === originStopId && s.seq != actualOriginSeq) isVisible = false;
    }

    const div = document.createElement("div");
    div.className = "stop-item";
    div.dataset.stopId = s.stop_id;
    div.dataset.seq = s.seq;
    if (!isVisible) div.style.display = "none";

    const header = document.createElement("div");
    header.className = "stop-header";

    const left = document.createElement("div");
    left.className = "stop-title";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `${s.seq}. ${s.name_tc}`;
    left.appendChild(titleSpan);

    // ★ UI 改善：每站加收藏星號（路線＋車站一齊收藏）
    if (currentRoute && typeof toggleBusFav === "function") {
      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "btn-star" + (isBusFav(currentRoute, s.stop_id) ? " is-fav" : "");
      starBtn.textContent = isBusFav(currentRoute, s.stop_id) ? "★" : "☆";
      starBtn.setAttribute("aria-label", `收藏 ${currentRoute.route} 號 ${s.name_tc} 站`);
      starBtn.onclick = (ev) => {
        ev.stopPropagation();
        toggleBusFav(currentRoute, s.stop_id, s.name_tc);
        renderStopList();
      };
      left.appendChild(starBtn);
    }

    if (mode === "interchange_pick" && originIndex >= 0 && index > originIndex) {
      const interBtn = document.createElement("button");
      interBtn.className = "btn-small";
      interBtn.textContent = "轉車";
      interBtn.onclick = (ev) => {
        ev.stopPropagation();
        onInterchangeButtonClick(s.stop_id, s.seq);
      };
      left.appendChild(interBtn);
    }

    const summaryWrapper = document.createElement("span");
    summaryWrapper.className = "summary-wrapper";
    const summarySpan = document.createElement("span");
    summarySpan.className = "stop-eta-summary";
    const boardingSpan = document.createElement("span");
    boardingSpan.className = "stop-boarding-info";

    summaryWrapper.appendChild(summarySpan);
    summaryWrapper.appendChild(boardingSpan);
    header.appendChild(left);
    header.appendChild(summaryWrapper);

    const etaBlock = document.createElement("div");
    etaBlock.className = "eta-block";
    div.appendChild(header);
    div.appendChild(etaBlock);

    // ★ UI 改善：已揀車站下面加一個大掣「喺呢個站轉車」，唔使再搵 11px 細掣
    const isSelectedStop = currentStopId === s.stop_id && (originSeq == null || parseInt(s.seq, 10) === parseInt(originSeq, 10));
    if (isSelectedStop && currentRoute && (mode === "normal" || mode === "interchange_pick")) {
      const bigBtn = document.createElement("button");
      bigBtn.type = "button";
      bigBtn.className = "btn-transfer-big";
      bigBtn.textContent = "🔄 喺呢個站轉車";
      bigBtn.setAttribute("aria-label", `喺 ${s.name_tc} 轉車`);
      bigBtn.onclick = (ev) => {
        ev.stopPropagation();
        if (mode === "normal") {
          onInterchangeButtonClick(s.stop_id, s.seq);
        } else {
          showToast("🔄 撳下面任何一個之後嘅車站旁邊嘅「轉車」掣，揀轉車站");
          const panel = document.getElementById("primary-panel");
          if (panel) panel.scrollTop += 220;
        }
      };
      div.appendChild(bigBtn);
    }

    div.onclick = () => {
      if (mode === "interchange_pair") return;
      onStopClicked(s.stop_id, s.seq);
    };

    container.appendChild(div);
  });
}

async function exitInterchangeMode() {
  resetTransferOnly();
  if (transferEtaTimer) { clearInterval(transferEtaTimer); transferEtaTimer = null; }

  const prevOrigin = originStopId, prevOriginSeq = originSeq;
  mode = "normal";
  originStopId = null;
  transferStopId = null;
  transferStopName = null;
  cumulativeTravelFromOrigin = null;

  const icCtrl = document.getElementById("interchangeControls");
  if (icCtrl) icCtrl.innerHTML = "";
  const tSec = document.getElementById("transfer-search-section");
  if (tSec) tSec.style.display = "none";

  renderStopList();
  await loadEtaSummaryForAllStops();
  await loadHeadwayInfo();
  if (prevOrigin) onStopClicked(prevOrigin, prevOriginSeq);
  saveAppState();
}

function onInterchangeButtonClick(stopId, seq) {
  let targetSeq = parseInt(seq);
  if (isNaN(targetSeq)) {
    const found = routeStops.find(s => s.stop_id === stopId);
    if (found) targetSeq = parseInt(found.seq);
  }

  if (mode === "normal") {
    originStopId = stopId;
    const allMatches = routeStops.filter(s => s.stop_id === stopId);
    if (allMatches.length > 1) targetSeq = Math.min(...allMatches.map(s => parseInt(s.seq)));
    originSeq = targetSeq;
    mode = "interchange_pick";
    recomputeCumulativeTravelFromOrigin(stopId);
    renderStopList();
    selectStop(stopId, targetSeq);
    return;
  }

  if (mode === "interchange_pick") {
    if (stopId === originStopId) targetSeq = originSeq;
    transferStopId = stopId;
    transferSeq = targetSeq;
    currentTransferStopId = stopId;
    currentTransferSeq = targetSeq;
    mode = "interchange_pair";
    if (selectedStopEtaTimer) { clearInterval(selectedStopEtaTimer); selectedStopEtaTimer = null; }

    renderStopList();
    updateMainSunAdviceUI();

    const walkInfoDiv = document.getElementById("transferWalkInfo");
    if (walkInfoDiv) walkInfoDiv.textContent = "";

    ensureDefaultTrackingAtOrigin().then(() => {
      if (originStopId) loadEtaDetailForStop(originStopId, originSeq);
      if (transferStopId && (transferStopId !== originStopId || transferSeq != originSeq)) {
        loadEtaDetailForStop(transferStopId, transferSeq);
      }
      guessBoardingBusAtTransferStop();
    });

    if (window.allStopMarkers && map) {
      const marker = window.allStopMarkers.find(m => m.stopId === stopId && m.seq == targetSeq)
                  || window.allStopMarkers.find(m => m.stopId === stopId);
      if (marker) {
        map.setView(marker.getLatLng(), 16);
        if (marker.openPopup) marker.openPopup();
      }
    }
  }

  autoTrackFirstEta(originStopId, originSeq);
  saveAppState();
}

function onStopClicked(stopId, seq) {
  originStopId = stopId;
  originSeq = seq;
  if (mode === "normal") mode = "interchange_pick";

  recomputeCumulativeTravelFromOrigin(stopId);
  renderStopList();
  updateMainSunAdviceUI(true);
  drawUserWalkRouteToStop(stopId);
  selectStop(stopId, seq);
  saveAppState();
}

async function selectStop(stopId, seq) {
  currentStopId = stopId;
  const targetSeq = parseInt(seq);
  if (!currentRoute) return;

  const company = currentRoute.company;
  const routeName = currentRoute.route;
  const allItems = document.querySelectorAll("#stopList .stop-item");

  let destKey = (currentRoute.dest_tc || "").substring(0, 2);
  if (routeStops.length > 0) {
    const lastStop = routeStops[routeStops.length - 1];
    const cleanName = (lastStop.name_tc || "").replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "");
    if (cleanName.length >= 2) destKey = cleanName.substring(0, 2);
  }

  allItems.forEach(el => {
    el.classList.toggle("selected", el.dataset.stopId === stopId && parseInt(el.dataset.seq) === targetSeq);
  });

  const el = document.querySelector(`#stopList .stop-item[data-stop-id="${stopId}"][data-seq="${targetSeq}"]`);
  if (!el) return;
  const etaBlock = el.querySelector(".eta-block");
  if (!etaBlock) return;
  etaBlock.textContent = "載入 ETA 中...";

  if (selectedStopEtaTimer) { clearInterval(selectedStopEtaTimer); selectedStopEtaTimer = null; }

  async function loadEta() {
    let _etaFailed = false;
    try {
      let combinedEtaList = [];
      const isCrossHarbour = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

      try {
        const mainData = await BusAPI.getEta(company, stopId, routeName, currentServiceType);
        let mainList = (mainData.data || []).filter(item => parseInt(item.seq) === targetSeq);
        if ((company === "KMB" || isGmbCompany(company)) && currentDirectionCode) {
          mainList = mainList.filter(item => item.dir === currentDirectionCode);
        }
        if (company === "CTB" && targetSeq === 1 && !mainList.length) {
          const nextStop = routeStops.find(s => parseInt(s.seq, 10) === 2);
          mainList = await fetchCtbTerminusEstimate(routeName, nextStop && nextStop.stop_id, currentDirectionCode, destKey);
        }
        mainList.forEach(item => { item._company = company; combinedEtaList.push(item); });
      } catch (e) { _etaFailed = true; }

      if (isCrossHarbour && destKey) {
        const oppCompany = company === "KMB" ? "CTB" : "KMB";
        try {
          const [oppIn, oppOut] = await Promise.all([
            BusAPI.getRouteStops(oppCompany, routeName, "inbound", currentServiceType).catch(() => ({ data: [] })),
            BusAPI.getRouteStops(oppCompany, routeName, "outbound", currentServiceType).catch(() => ({ data: [] }))
          ]);
          const oppStopIds = new Set();
          const s1 = (oppIn.data || []).find(s => parseInt(s.seq) === targetSeq);
          if (s1) oppStopIds.add(s1.stop);
          const s2 = (oppOut.data || []).find(s => parseInt(s.seq) === targetSeq);
          if (s2) oppStopIds.add(s2.stop);

          const etaResults = await Promise.all(
            Array.from(oppStopIds).map(sid => BusAPI.getEta(oppCompany, sid, routeName, currentServiceType).catch(() => ({ data: [] })))
          );
          etaResults.forEach(res => {
            (res.data || []).forEach(item => {
              if (parseInt(item.seq) === targetSeq && (item.dest_tc || "").includes(destKey)) {
                item._company = oppCompany;
                combinedEtaList.push(item);
              }
            });
          });
        } catch (e) {}
      }

      const seen = new Set();
      combinedEtaList = combinedEtaList.filter(item => {
        const etaStr = String(item.eta || "").trim().toUpperCase();
        const rmkStr = String(item.rmk_tc || "").trim();
        if (!etaStr || etaStr === "N/A" || etaStr === "NULL") return false;
        if (rmkStr.includes("時段") || rmkStr.includes("預定班次") || rmkStr === "離開") return false;
        const key = `${item._company}_${etaStr}_${item.dest_tc}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      combinedEtaList.sort((a, b) => new Date(a.eta) - new Date(b.eta));

      etaBlock.innerHTML = "";
      if (!combinedEtaList.length) {
        // ★ UI 改善：分開「API 載入失敗」（有重試掣）同「真係冇班次」（冇重試掣）
        if (_etaFailed) {
          etaBlock.appendChild(makeEtaRetryRow("⚠️ 載入 ETA 失敗，請檢查網絡", () => loadEta()));
        } else {
          etaBlock.textContent = "暫時冇班次資料";
        }
      } else {
        combinedEtaList.forEach(item => {
          const { text, minutes, isScheduled, status, etaTime } = formatDetailLine(item);
          const row = document.createElement("div");
          row.className = "eta-row";
          if (minutes <= 0) row.classList.add("eta-imminent");
          else row.style.color = grayColorByMinutes(minutes);

          const contentNode = document.createElement("span");
          const badge = isCrossHarbour ? (item._company === "KMB" ? "[九巴] " : "[城巴] ") : "";
          contentNode.textContent = badge + text;
          if (isScheduled) contentNode.style.fontStyle = "italic";
          row.appendChild(contentNode);

          const etaId = item.eta_seq || `${routeName}_${item.seq}_${item.eta}`;
          const btnTrack = document.createElement("button");
          btnTrack.className = "btn-track";
          btnTrack.textContent = "追蹤";
          if (selectedEtaTime && etaTime && stopId === originStopId && Math.abs(etaTime - selectedEtaTime) <= 90000) {
            row.classList.add("tracked");
            btnTrack.classList.add("active");
          }
          btnTrack.onclick = (e) => {
            e.stopPropagation();
            setTrackingEta({ id: etaId, etaTime, status }, row);
          };
          row.appendChild(btnTrack);
          etaBlock.appendChild(row);
        });
      }
    } catch (e) {
      etaBlock.innerHTML = "";
      etaBlock.appendChild(makeEtaRetryRow("⚠️ 載入 ETA 失敗，請檢查網絡", () => loadEta()));
    }
  }

  loadEta();
  // ★ Task 2：頁面隱藏時暫停選定站 ETA 輪詢（慳請求、慳電），返嚟下一輪先繼續。
  selectedStopEtaTimer = setInterval(() => { if (!document.hidden) loadEta(); }, 30000);
  setTimeout(() => focusMapToStop(stopId, 16, true), 300);
}

function focusMapToStop(stopId, zoomLevel = 16, openPopup = false) {
  if (!map || !stopId) return;
  const info = allStopsMap.get(stopId);
  if (!info) return;
  const lat = parseFloat(info.lat), lon = parseFloat(info.long);
  if (!isFinite(lat) || !isFinite(lon)) return;
  map.setView([lat, lon], zoomLevel);
  if (openPopup && window.allStopMarkers) {
    const m = window.allStopMarkers.find(mk => mk.stopId === stopId);
    if (m && m.openPopup) m.openPopup();
  }
}

/* ========== Step3：估用家喺轉車站搭緊邊班車 ========== */

function setBoardingInfoTextForTransferStop(text) {
  if (!transferStopId) return;
  const stopEl = document.querySelector(`.stop-item[data-stop-id="${transferStopId}"]`);
  if (!stopEl) return;
  const span = stopEl.querySelector(".stop-boarding-info");
  if (span) span.textContent = text || "";
}

async function ensureDefaultTrackingAtOrigin() {
  if (!originStopId || !currentRoute || !currentDirectionCode || selectedEtaTime) return;
  try {
    const company = currentRoute.company || "KMB";
    const data = await BusAPI.getEta(company, originStopId, currentRoute.route, currentServiceType);
    const list = (data.data || []).filter(item => (!currentDirectionCode || item.dir === currentDirectionCode) && item.eta && !String(item.rmk_tc || "").includes("時段"));
    if (!list.length) return;
    const detail = formatDetailLine(list[0]);
    if (!detail.etaTime) return;
    setTrackingEta({ id: `${originStopId}-0`, etaTime: detail.etaTime, status: detail.status }, null);
  } catch (e) {}
}

function findClosestMatchingBus(targetTime, targetStatus, candidates) {
  if (!candidates || !candidates.length || !targetTime) return { type: "untrackable", bus: null };
  const timesSorted = candidates.map(c => c.time).filter(t => t instanceof Date && !isNaN(t)).sort((a, b) => a - b);
  let limitMin = 10;
  if (timesSorted.length >= 2) {
    const diffs = [];
    for (let i = 1; i < timesSorted.length; i++) {
      const diff = Math.round((timesSorted[i] - timesSorted[i - 1]) / 60000);
      if (diff > 0) diffs.push(diff);
    }
    if (diffs.length) limitMin = (diffs.reduce((a, b) => a + b, 0) / diffs.length) / 2;
  }

  const sameStatus = candidates.filter(c => c.status === targetStatus);
  const otherStatus = candidates.filter(c => c.status !== targetStatus);

  function pickClosest(list) {
    let best = null, bestAbsMin = Infinity;
    list.forEach(c => {
      const diffMin = (c.time - targetTime) / 60000;
      const absMin = Math.abs(diffMin);
      if (absMin < bestAbsMin) { bestAbsMin = absMin; best = { bus: c, diffMin, absMin }; }
    });
    return best;
  }

  let result = pickClosest(sameStatus);
  if (!result && otherStatus.length) result = pickClosest(otherStatus);
  if (!result || result.absMin > limitMin) return { type: "untrackable", bus: null };
  return { type: "ok", bus: result.bus, diffMin: result.diffMin, limitMin };
}

async function guessBoardingBusAtTransferStop() {
  if (!selectedEtaTime || !originStopId || !transferStopId || !cumulativeTravelFromOrigin || !currentRoute || !currentDirectionCode) {
    trackedTransferArriveTime = null;
    setBoardingInfoTextForTransferStop("無法追蹤");
    return;
  }

  const targetSeq = transferSeq != null ? transferSeq : null;
  let stopElInit = targetSeq
    ? document.querySelector(`.stop-item[data-stop-id="${transferStopId}"][data-seq="${targetSeq}"]`)
    : document.querySelector(`.stop-item[data-stop-id="${transferStopId}"]`);
  if (!stopElInit) stopElInit = document.querySelector(`.stop-item[data-stop-id="${transferStopId}"]`);

  if (stopElInit) {
    stopElInit.querySelectorAll(".eta-row.transfer-tracked").forEach(row => row.classList.remove("transfer-tracked"));
  }

  const info = cumulativeTravelFromOrigin[transferStopId];
  if (!info) {
    trackedTransferArriveTime = null;
    setBoardingInfoTextForTransferStop("無法追蹤");
    return;
  }

  const arriveAtTransfer = new Date(selectedEtaTime.getTime() + (info.travelMinutes || 0) * 60000);
  const company = currentRoute.company || "KMB";
  const routeName = currentRoute.route;
  const isCrossHarbour = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

  let destKey = (currentRoute.dest_tc || "").substring(0, 2);
  if (routeStops.length > 0) {
    const lastStop = routeStops[routeStops.length - 1];
    const cleanName = (lastStop.name_tc || "").replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "");
    if (cleanName.length >= 2) destKey = cleanName.substring(0, 2);
  }

  try {
    let combinedEtaList = [];
    try {
      const mainData = await BusAPI.getEta(company, transferStopId, routeName, currentServiceType);
      let mainList = mainData.data || [];
      if (currentDirectionCode && (company === "KMB" || isGmbCompany(company))) {
        mainList = mainList.filter(item => item.dir === currentDirectionCode);
      }
      if (targetSeq !== null) mainList = mainList.filter(item => parseInt(item.seq) === parseInt(targetSeq));
      mainList.forEach(item => { item._company = company; combinedEtaList.push(item); });
    } catch (e) {}

    if (isCrossHarbour && destKey) {
      const oppCompany = company === "KMB" ? "CTB" : "KMB";
      try {
        const [oppIn, oppOut] = await Promise.all([
          BusAPI.getRouteStops(oppCompany, routeName, "inbound", currentServiceType).catch(() => ({ data: [] })),
          BusAPI.getRouteStops(oppCompany, routeName, "outbound", currentServiceType).catch(() => ({ data: [] }))
        ]);
        const oppStopIds = new Set();
        if (targetSeq !== null) {
          const s1 = (oppIn.data || []).find(s => parseInt(s.seq) === parseInt(targetSeq));
          if (s1) oppStopIds.add(s1.stop);
          const s2 = (oppOut.data || []).find(s => parseInt(s.seq) === parseInt(targetSeq));
          if (s2) oppStopIds.add(s2.stop);
        }
        const etaResults = await Promise.all(
          Array.from(oppStopIds).map(sid => BusAPI.getEta(oppCompany, sid, routeName, currentServiceType).catch(() => ({ data: [] })))
        );
        etaResults.forEach(res => {
          (res.data || []).forEach(item => {
            if ((item.dest_tc || "").includes(destKey)) {
              if (targetSeq !== null && parseInt(item.seq) !== parseInt(targetSeq)) return;
              item._company = oppCompany;
              combinedEtaList.push(item);
            }
          });
        });
      } catch (e) {}
    }

    const seen = new Set();
    combinedEtaList = combinedEtaList.filter(item => {
      const etaStr = String(item.eta || "").trim().toUpperCase();
      const rmkStr = String(item.rmk_tc || "").trim();
      if (!etaStr || etaStr === "N/A" || etaStr === "NULL") return false;
      if (rmkStr.includes("時段") || rmkStr.includes("預定班次") || rmkStr === "離開") return false;
      const key = `${item._company}_${etaStr}_${item.dest_tc}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const actualEtas = combinedEtaList.map((item, idx) => {
      const d = formatDetailLine(item);
      return d.etaTime ? { index: idx, time: d.etaTime, status: d.status, isScheduled: d.isScheduled } : null;
    }).filter(Boolean);

    const result = findClosestMatchingBus(arriveAtTransfer, selectedEtaStatus || "not_departed", actualEtas);
    if (result.type === "untrackable") {
      trackedTransferArriveTime = null;
      setBoardingInfoTextForTransferStop("無法追蹤");
      return;
    }

    trackedTransferArriveTime = result.bus.time;
    const tStr = formatTimeHHMM(result.bus.time);
    setBoardingInfoTextForTransferStop(`搭緊：${tStr}`);

    if (stopElInit) {
      stopElInit.querySelectorAll(".eta-row").forEach(row => {
        const span = row.querySelector("span");
        if (span) row.classList.toggle("transfer-tracked", (span.textContent || "").includes(tStr));
      });
    }
  } catch (e) {
    trackedTransferArriveTime = null;
    setBoardingInfoTextForTransferStop("無法追蹤");
  }
}

async function loadEtaDetailForStop(stopId, seq) {
  const targetSeq = parseInt(seq);
  let el = !isNaN(targetSeq) ? document.querySelector(`.stop-item[data-stop-id="${stopId}"][data-seq="${targetSeq}"]`) : null;
  if (!el) el = document.querySelector(`.stop-item[data-stop-id="${stopId}"]`);
  if (!el) return;

  const etaBlock = el.querySelector(".eta-block");
  if (!etaBlock) return;
  etaBlock.textContent = "載入 ETA 中...";

  let destKey = (currentRoute.dest_tc || "").substring(0, 2);
  if (routeStops.length > 0) {
    const lastStop = routeStops[routeStops.length - 1];
    const cleanName = (lastStop.name_tc || "").replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "");
    if (cleanName.length >= 2) destKey = cleanName.substring(0, 2);
  }

  let _etaDetailFailed = false;
  try {
    let combinedEtaList = [];
    const company = currentRoute.company || "KMB";
    const routeName = currentRoute.route;
    const isCrossHarbour = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

    try {
      const mainData = await BusAPI.getEta(company, stopId, routeName, currentServiceType);
      let mainList = mainData.data || [];
      if (!isNaN(targetSeq)) mainList = mainList.filter(item => parseInt(item.seq) === targetSeq);
      if (currentDirectionCode && (company === "KMB" || isGmbCompany(company))) {
        mainList = mainList.filter(item => item.dir === currentDirectionCode);
      }
      if (company === "CTB" && targetSeq === 1 && !mainList.length) {
        const nextStop = routeStops.find(s => parseInt(s.seq, 10) === 2);
        mainList = await fetchCtbTerminusEstimate(routeName, nextStop && nextStop.stop_id, currentDirectionCode, destKey);
      }
      mainList.forEach(item => { item._company = company; combinedEtaList.push(item); });
    } catch (e) { _etaDetailFailed = true; }

    if (isCrossHarbour && destKey) {
      const oppCompany = company === "KMB" ? "CTB" : "KMB";
      try {
        const [oppIn, oppOut] = await Promise.all([
          BusAPI.getRouteStops(oppCompany, routeName, "inbound", currentServiceType).catch(() => ({ data: [] })),
          BusAPI.getRouteStops(oppCompany, routeName, "outbound", currentServiceType).catch(() => ({ data: [] }))
        ]);
        const oppStopIds = new Set();
        const s1 = (oppIn.data || []).find(s => parseInt(s.seq) === targetSeq);
        if (s1) oppStopIds.add(s1.stop);
        const s2 = (oppOut.data || []).find(s => parseInt(s.seq) === targetSeq);
        if (s2) oppStopIds.add(s2.stop);

        const etaResults = await Promise.all(
          Array.from(oppStopIds).map(sid => BusAPI.getEta(oppCompany, sid, routeName, currentServiceType).catch(() => ({ data: [] })))
        );
        etaResults.forEach(res => {
          (res.data || []).forEach(item => {
            if (parseInt(item.seq) === targetSeq && (item.dest_tc || "").includes(destKey)) {
              item._company = oppCompany;
              combinedEtaList.push(item);
            }
          });
        });
      } catch (e) {}
    }

    const seen = new Set();
    combinedEtaList = combinedEtaList.filter(item => {
      const etaStr = String(item.eta || "").trim().toUpperCase();
      const rmkStr = String(item.rmk_tc || "").trim();
      if (!etaStr || etaStr === "N/A" || etaStr === "NULL") return false;
      if (rmkStr.includes("時段") || rmkStr.includes("預定班次") || rmkStr === "離開") return false;
      const key = `${item._company}_${etaStr}_${item.dest_tc}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    combinedEtaList.sort((a, b) => new Date(a.eta) - new Date(b.eta));

    etaBlock.innerHTML = "";
    if (!combinedEtaList.length) {
      // ★ UI 改善：API 失敗（_etaDetailFailed）有重試掣；真係冇班次就淨係顯示文字
      if (typeof _etaDetailFailed !== "undefined" && _etaDetailFailed) {
        etaBlock.appendChild(makeEtaRetryRow("⚠️ 載入 ETA 失敗，請檢查網絡", () => loadEtaDetailForStop(stopId, seq)));
      } else {
        etaBlock.textContent = "暫時冇班次資料";
      }
    } else {
      combinedEtaList.forEach(item => {
        const { text, minutes, isScheduled, status, etaTime } = formatDetailLine(item);
        const row = document.createElement("div");
        row.className = "eta-row";
        if (minutes <= 0) row.classList.add("eta-imminent");
        else row.style.color = grayColorByMinutes(minutes);

        const contentNode = document.createElement("span");
        const badge = isCrossHarbour ? (item._company === "KMB" ? "[九巴] " : "[城巴] ") : "";
        contentNode.textContent = badge + text;
        if (isScheduled) contentNode.style.fontStyle = "italic";
        row.appendChild(contentNode);

        let showTrackBtn = true;
        if (mode === "interchange_pair" || mode === "interchange_pick") {
          const isOrigin = (stopId === originStopId && (!originSeq || targetSeq === parseInt(originSeq)));
          if (!isOrigin) showTrackBtn = false;
        }

        if (showTrackBtn) {
          const btnTrack = document.createElement("button");
          btnTrack.className = "btn-track";
          btnTrack.textContent = "追蹤";
          btnTrack.onclick = (e) => {
            e.stopPropagation();
            setTrackingEta({ id: item.eta_seq || `${routeName}_${item.seq}_${item.eta}`, etaTime, status }, row);
          };
          row.appendChild(btnTrack);
        }
        etaBlock.appendChild(row);
      });
    }
  } catch (e) {
    etaBlock.innerHTML = "";
    etaBlock.appendChild(makeEtaRetryRow("⚠️ 載入 ETA 失敗：" + e.message, () => loadEtaDetailForStop(stopId, seq)));
  }
}

function autoTrackFirstEta(stopId, seq) {
  let attempts = 0;
  const interval = setInterval(() => {
    attempts++;
    const stopDiv = document.querySelector(`.stop-item[data-stop-id="${stopId}"][data-seq="${seq}"]`);
    if (stopDiv) {
      const firstEtaBtn = stopDiv.querySelector(".btn-track");
      if (firstEtaBtn) {
        firstEtaBtn.click();
        clearInterval(interval);
        return;
      }
    }
    if (attempts >= 20) clearInterval(interval);
  }, 500);
}

