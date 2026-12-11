/* =========================================================================
   Bus Transit — js/app.js
   最後載入（17/17）。Part G：統一綁定所有手勢與按鈕事件（IIFE）。
   ★ 啟動流程（原 script_bus.js L4154–L4191）搬到呢度：
   原檔喺中段就呼叫 initMap() / init()，靠同一檔案內 function hoisting
   先至用到後面先定義嘅 renderRouteList 等函數。拆檔之後，後面檔案嘅
   function 喺前面檔案執行時並未載入，所以啟動呼叫必須等全部檔案載入
   完成先執行 — 即係呢個檔案，bindAllV7Events 之前。
   另外原 L4579 setBottomSheetState("half") 亦搬到呢度，喺 init() 之後執行，
   保持原檔「init() 先、開半抽屜後」嘅次序。注意：呢一刻 setBottomSheetState
   已經係 js/mtr-ui.js 嘅包裝版（會同步港鐵抽屜偏移），原檔當時仲係原版；
   mtrSheetState 初始值係 "behind"，包裝版喺呢個情況下唔會有額外動作，
   bindAllV7Events 尾段亦會再呼叫 syncMtrBehindOffset()，行為等同。
   ========================================================================= */

// 單一乾淨啟動入口（原 L4155–L4157）
initMap();
initBottomSheetAndGestures();
init();

// 狀態還原（原 L4159–L4191 window.onload）
window.onload = async function () {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return;
  try {
    const state = JSON.parse(saved);
    if (Date.now() - state.timestamp < EXPIRY_TIME && state.firstRoute) {
      await selectRoute(state.firstRoute);
      if (state.firstDirection && state.firstDirectionCode) {
        currentDirection = state.firstDirection;
        currentDirectionCode = state.firstDirectionCode;
        await loadRouteStopsForCurrentDirection();
        if (state.firststopID && state.firstseq) {
          await onStopClicked(state.firststopID, state.firstseq);
          if (state.transferStopId) {
            await onInterchangeButtonClick(state.transferStopId, state.transferSeq);
            if (state.transferRoute) {
              await selectTransferRoute(state.transferRoute);
              if (state.transferDirection && state.transferDirectionCode) {
                transferDirection = state.transferDirection;
                transferDirectionCode = state.transferDirectionCode;
                await loadTransferRouteStopsForCurrentDirection();
              }
            }
          }
        }
      }
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (e) {
    localStorage.removeItem(STORAGE_KEY);
  }
};

// 一開網頁預設自動彈開抽屜 ("half")（原 L4579）
setBottomSheetState("half");

/* ---------- Part G：統一綁定所有手勢與按鈕事件 ---------- */

(function bindAllV7Events() {
  bindPlaceInputAutocomplete("p2pOriginInput", "p2pOriginSuggest", true);
  bindPlaceInputAutocomplete("p2pDestInput", "p2pDestSuggest", false);

  const btnCloseP2P = document.getElementById("btnCloseP2P");
  if (btnCloseP2P) btnCloseP2P.onclick = (e) => { e.stopPropagation(); closeP2PModal(); };

  const btnP2PMapToggle = document.getElementById("btnP2PMapToggle");
  if (btnP2PMapToggle) {
    btnP2PMapToggle.onclick = (e) => {
      e.stopPropagation();
      setP2PModalSheetState(p2pModalSheetState === "full" ? "peek" : "full");
    };
  }

  const p2pDragHeader = document.getElementById("p2pDragHeader");
  if (p2pDragHeader) {
    let sy = 0, dy = 0, drag = false;
    p2pDragHeader.addEventListener("touchstart", e => { sy = e.touches[0].clientY; dy = 0; drag = true; }, { passive: true });
    p2pDragHeader.addEventListener("touchmove", e => { if (drag) dy = e.touches[0].clientY - sy; }, { passive: true });
    p2pDragHeader.addEventListener("touchend", () => {
      if (!drag) return;
      drag = false;
      if (dy > 35) setP2PModalSheetState(p2pModalSheetState === "full" ? "peek" : "min");
      else if (dy < -35) setP2PModalSheetState(p2pModalSheetState === "min" ? "peek" : "full");
    });
  }

  const btnUseGps = document.getElementById("btnP2PUseGps");
  if (btnUseGps) {
    btnUseGps.onclick = () => {
      if (userLat != null && userLon != null) {
        p2pOrigin = { lat: userLat, lon: userLon, name: "現時位置" };
        document.getElementById("p2pOriginInput").value = "📍 現時位置";
        updateP2PMarkersOnMap();
      } else {
        requestSmartGeolocation(pos => {
          p2pOrigin = { lat: pos.coords.latitude, lon: pos.coords.longitude, name: "現時位置" };
          document.getElementById("p2pOriginInput").value = "📍 現時位置";
          updateP2PMarkersOnMap();
        }, () => showToast("⚠️ 無法取得定位，請打字搜尋或撳「篤點」"));
      }
    };
  }

  const btnSwap = document.getElementById("btnP2PSwap");
  if (btnSwap) {
    btnSwap.onclick = () => {
      const tmp = p2pOrigin; p2pOrigin = p2pDest; p2pDest = tmp;
      const oInp = document.getElementById("p2pOriginInput"), dInp = document.getElementById("p2pDestInput");
      const tv = oInp.value; oInp.value = dInp.value; dInp.value = tv;
      updateP2PMarkersOnMap();
    };
  }

  const startMapPick = (target) => {
    p2pMapPickTarget = target;
    document.getElementById("p2p-nav-modal").classList.remove("active");
    const banner = document.getElementById("p2pMapPickBanner");
    document.getElementById("p2pMapPickText").textContent = target === "origin" ? "🟢 請喺地圖撳一下揀選出發地" : "🔴 請喺地圖撳一下揀選終點";
    banner.classList.add("active");
  };

  const btnPickOrig = document.getElementById("btnP2PPickOrig");
  if (btnPickOrig) btnPickOrig.onclick = () => startMapPick("origin");
  const btnPickDest = document.getElementById("btnP2PPickDest");
  if (btnPickDest) btnPickDest.onclick = () => startMapPick("dest");

  const btnCancelPick = document.getElementById("btnCancelMapPick");
  if (btnCancelPick) {
    btnCancelPick.onclick = () => {
      p2pMapPickTarget = null;
      document.getElementById("p2pMapPickBanner").classList.remove("active");
      document.getElementById("p2p-nav-modal").classList.add("active");
    };
  }

  if (map) {
    map.on("click", e => {
      if (!p2pMapPickTarget) return;
      const { lat, lng } = e.latlng;
      const label = `🗺️ 地圖選點 (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      if (p2pMapPickTarget === "origin") {
        p2pOrigin = { lat, lon: lng, name: "地圖起點" };
        document.getElementById("p2pOriginInput").value = label;
      } else {
        p2pDest = { lat, lon: lng, name: "地圖終點" };
        document.getElementById("p2pDestInput").value = label;
      }
      p2pMapPickTarget = null;
      document.getElementById("p2pMapPickBanner").classList.remove("active");
      document.getElementById("p2p-nav-modal").classList.add("active");
      updateP2PMarkersOnMap();
    });
  }

  const btnGo = document.getElementById("btnP2PSearchGo");
  if (btnGo) btnGo.onclick = () => runP2P800mSearch();

  document.querySelectorAll(".p2p-sort-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".p2p-sort-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      p2pSortBy = btn.dataset.sort;
      renderP2PResultsTable();
    };
  });

  const mtrToggle = document.getElementById("p2pMtrToggleBtn");
  if (mtrToggle) {
    mtrToggle.onclick = () => {
      p2pIncludeMtr = !p2pIncludeMtr;
      mtrToggle.textContent = p2pIncludeMtr ? "🚇 港鐵：開" : "🚇 港鐵：關";
      mtrToggle.classList.toggle("mtr-off", !p2pIncludeMtr);
      renderP2PResultsTable();
    };
  }

  const mtrSheet = document.getElementById("mtr-sheet");
  const mtrHeader = document.getElementById("mtr-sheet-header");
  const btnStep = document.getElementById("btnMtrSheetStep");
  const btnBack = document.getElementById("btnMtrHideToBack");
  const busHeader = document.getElementById("sheet-header");

  if (busHeader) {
    busHeader.addEventListener("click", () => {
      if (window.innerWidth < 768 && mtrSheetState !== "behind") setMtrSheetState("behind");
    });
  }
  if (btnStep) {
    btnStep.onclick = e => {
      e.stopPropagation();
      if (mtrSheetState === "behind" || mtrSheetState === "peek") setMtrSheetState("half");
      else if (mtrSheetState === "half") setMtrSheetState("full");
      else setMtrSheetState("half");
    };
  }
  if (btnBack) btnBack.onclick = e => { e.stopPropagation(); setMtrSheetState("behind"); };

  if (mtrSheet && mtrHeader) {
    let startY = 0, deltaY = 0, dragging = false;
    const onStart = y => { startY = y; deltaY = 0; dragging = true; mtrSheet.classList.add("mtr-dragging"); };
    const onMove = y => { if (dragging) deltaY = y - startY; };
    const onEnd = () => {
      if (!dragging) return;
      dragging = false;
      mtrSheet.classList.remove("mtr-dragging");
      if (deltaY < -28) {
        if (mtrSheetState === "behind" || mtrSheetState === "peek") setMtrSheetState("half");
        else setMtrSheetState("full");
      } else if (deltaY > 28) {
        if (mtrSheetState === "full") setMtrSheetState("half");
        else if (mtrSheetState === "half") setMtrSheetState("peek");
        else setMtrSheetState("behind");
      } else if (Math.abs(deltaY) < 8 && mtrSheetState === "behind") {
        setMtrSheetState("half");
      }
    };
    mtrHeader.addEventListener("touchstart", e => onStart(e.touches[0].clientY), { passive: true });
    mtrHeader.addEventListener("touchmove", e => onMove(e.touches[0].clientY), { passive: true });
    mtrHeader.addEventListener("touchend", onEnd);
    mtrHeader.addEventListener("mousedown", e => onStart(e.clientY));
    window.addEventListener("mousemove", e => onMove(e.clientY));
    window.addEventListener("mouseup", onEnd);
  }

  const colorBtn = document.getElementById("mtrStationColorBtn");
  const dropPanel = document.getElementById("mtrColorDropdownPanel");
  const filterInp = document.getElementById("mtrStaFilterInput");
  if (colorBtn && dropPanel) {
    colorBtn.onclick = () => {
      mtrDropdownOpen = !mtrDropdownOpen;
      dropPanel.classList.toggle("open", mtrDropdownOpen);
      if (mtrDropdownOpen) { if (filterInp) filterInp.value = ""; renderMtrColorStationPicker(""); }
    };
  }
  if (filterInp) filterInp.addEventListener("input", () => renderMtrColorStationPicker(filterInp.value));

  const btnNearest = document.getElementById("btnMtrNearest");
  if (btnNearest) {
    btnNearest.onclick = () => {
      if (userLat != null && userLon != null) {
        const near = findNearestMtrStaCode(userLat, userLon);
        selectMtrStation(near, true);
        showToast(`📍 最近港鐵站：${getMtrStationName(near)}站`);
      } else {
        requestSmartGeolocation(pos => {
          const near = findNearestMtrStaCode(pos.coords.latitude, pos.coords.longitude);
          selectMtrStation(near, true);
          showToast(`📍 最近港鐵站：${getMtrStationName(near)}站`);
        }, () => showToast("⚠️ 無法取得定位，請直接撳站名揀站"));
      }
    };
  }

  const cardsWrap = document.getElementById("mtrCardsContainer");
  if (cardsWrap) {
    let sx = 0, sy = 0;
    cardsWrap.addEventListener("touchstart", e => {
      if (e.touches && e.touches.length) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }
    }, { passive: true });
    cardsWrap.addEventListener("touchend", e => {
      if (window.innerWidth >= 768 || mtrCardsData.length <= 1 || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        mtrActiveCardIdx = dx < 0 ? (mtrActiveCardIdx + 1) % mtrCardsData.length : (mtrActiveCardIdx - 1 + mtrCardsData.length) % mtrCardsData.length;
        renderMtrDirectionCards();
      }
    }, { passive: true });
  }

  const btnCloseDest = document.getElementById("btnCloseMtrDestModal");
  if (btnCloseDest) btnCloseDest.onclick = () => document.getElementById("mtr-dest-modal").classList.remove("active");
  const destInp = document.getElementById("mtrDestSearchInput");
  if (destInp) destInp.addEventListener("input", () => renderMtrDestModalList(destInp.value));

  const ltbClose = document.getElementById("ltbCloseBtn");
  if (ltbClose) {
    ltbClose.onclick = () => {
      if (mtrActiveTracking) stopMtrTrackingAll();
      selectedEtaTime = null;
      stopPersistentTrackingNotification();
      document.getElementById("live-track-banner").classList.remove("active");
    };
  }

  syncMtrBehindOffset();
  updateMtrColorBtnUI();
  ensureP2PFullRouteStopDatabase();
  loadMtrOfficialFares();
})();
