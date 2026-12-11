/* =========================================================================
   Bus Transit — js/sheet.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L3866–L4152。
   載入順序 11/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：抽屜四段控制、平板轉車站對齊、手機左右掃、URL 預填 checkUrlForRoute（定義；啟動呼叫已搬去 js/app.js）
   ========================================================================= */
/* ========== 抽屜四段控制 + 平板轉車站水平對齊 + 手機左右掃 ========== */

function getActiveTargetStopElement() {
  if (transferCurrentStopId) {
    let el = document.querySelector(`#transferStopList .stop-item[data-stop-id="${transferCurrentStopId}"][data-seq="${window.transferCurrentSeq}"]`);
    if (!el) el = document.querySelector(`#transferStopList .stop-item.selected`);
    if (el) return { el, panel: document.getElementById("transfer-search-section"), leg: 2 };
  }
  if (mode === "interchange_pair" && transferStopId) {
    let el = document.querySelector(`#stopList .stop-item[data-stop-id="${transferStopId}"][data-seq="${transferSeq}"]`);
    if (!el) el = document.querySelector(`#stopList .stop-item[data-stop-id="${transferStopId}"]`);
    if (el) return { el, panel: document.getElementById("primary-panel"), leg: 1 };
  }
  if (currentStopId || originStopId) {
    const sid = currentStopId || originStopId;
    let el = document.querySelector(`#stopList .stop-item.selected`);
    if (!el) el = document.querySelector(`#stopList .stop-item[data-stop-id="${sid}"]`);
    if (el) return { el, panel: document.getElementById("primary-panel"), leg: 1 };
  }
  return null;
}

function alignTabletTransferStops(scrollIntoHalfView = false) {
  const stopListEl = document.getElementById("stopList");
  const transferStopBlock = document.getElementById("transfer-stop-block");
  if (!stopListEl || !transferStopBlock) return;

  stopListEl.style.marginTop = "6px";
  transferStopBlock.style.marginTop = "6px";

  if (window.innerWidth < 768 || mode !== "interchange_pair" || !transferStopId || !transferCurrentStopId) return;

  const primaryPanel = document.getElementById("primary-panel");
  const transferPanel = document.getElementById("transfer-search-section");
  if (!primaryPanel || !transferPanel) return;

  let leftTransferEl = document.querySelector(`#stopList .stop-item[data-stop-id="${transferStopId}"][data-seq="${transferSeq}"]`)
                    || document.querySelector(`#stopList .stop-item[data-stop-id="${transferStopId}"]`);
  let rightTransferEl = document.querySelector(`#transferStopList .stop-item[data-stop-id="${transferCurrentStopId}"][data-seq="${window.transferCurrentSeq}"]`)
                     || document.querySelector(`#transferStopList .stop-item.selected`);
  if (!leftTransferEl || !rightTransferEl) return;

  const leftOffset = (leftTransferEl.getBoundingClientRect().top - primaryPanel.getBoundingClientRect().top) + primaryPanel.scrollTop;
  const rightOffset = (rightTransferEl.getBoundingClientRect().top - transferPanel.getBoundingClientRect().top) + transferPanel.scrollTop;
  const diff = leftOffset - rightOffset;

  if (diff > 4) transferStopBlock.style.marginTop = `${6 + Math.round(diff)}px`;
  else if (diff < -4) stopListEl.style.marginTop = `${6 + Math.round(-diff)}px`;

  if (scrollIntoHalfView || currentSheetState === "half" || currentSheetState === "peek") {
    const targetScroll = Math.max(0, Math.max(leftOffset, rightOffset) - 70);
    primaryPanel.scrollTo({ top: targetScroll, behavior: "smooth" });
    transferPanel.scrollTo({ top: targetScroll, behavior: "smooth" });
  }
}

function setBottomSheetState(state) {
  const sheet = document.getElementById("bottom-sheet");
  const header = document.getElementById("sheet-header");
  const tabs = document.getElementById("mobile-leg-tabs");
  const btn = document.getElementById("btnSheetToggle");
  const hint = document.getElementById("sheetStatusHint");
  if (!sheet) return;

  currentSheetState = state;
  sheet.classList.remove("sheet-collapsed", "sheet-peek", "sheet-half", "sheet-full");
  sheet.classList.add(`sheet-${state}`);

  if (state === "peek") {
    const target = getActiveTargetStopElement();
    const isInterchangePair = (mode === "interchange_pair" && originStopId && transferStopId);

    if (target && target.el && target.panel) {
      setTimeout(() => {
        const headerH = header ? header.offsetHeight : 64;
        const tabsH = (tabs && window.getComputedStyle(tabs).display !== "none") ? tabs.offsetHeight : 0;

        if (isInterchangePair) {
          const primaryPanel = document.getElementById("primary-panel");
          const stopListEl = document.getElementById("stopList");
          const transferPanel = document.getElementById("transfer-search-section");

          const firstVisibleStop = stopListEl ? stopListEl.querySelector('.stop-item:not([style*="display: none"])') : null;
          if (primaryPanel && firstVisibleStop) {
            primaryPanel.scrollTop += (firstVisibleStop.getBoundingClientRect().top - primaryPanel.getBoundingClientRect().top) - 6;
          }

          const walkEl = document.getElementById("transferWalkInfo");
          const secondAnchor = (walkEl && walkEl.textContent) ? walkEl : target.el;
          if (transferPanel && secondAnchor) {
            transferPanel.scrollTop += (secondAnchor.getBoundingClientRect().top - transferPanel.getBoundingClientRect().top) - 6;
          }

          const leg1StopsH = stopListEl ? stopListEl.offsetHeight + 24 : 320;
          const leg2StopH = target.el.offsetHeight + (walkEl ? walkEl.offsetHeight + 24 : 24);
          const neededContentH = Math.min(window.innerHeight * 0.58, Math.max(leg1StopsH, leg2StopH, 320));
          sheet.style.setProperty("--peek-offset", `calc(100% - ${headerH + tabsH + neededContentH}px)`);
        } else {
          target.panel.scrollTop += (target.el.getBoundingClientRect().top - target.panel.getBoundingClientRect().top) - 6;
          const stopH = Math.min(260, Math.max(130, target.el.offsetHeight + 18));
          sheet.style.setProperty("--peek-offset", `calc(100% - ${headerH + tabsH + stopH}px)`);
        }
      }, 40);
    } else {
      currentSheetState = "collapsed";
      sheet.classList.remove("sheet-peek");
      sheet.classList.add("sheet-collapsed");
    }
  }

  if (btn) {
    if (currentSheetState === "collapsed") btn.textContent = "展開 ▲";
    else if (currentSheetState === "peek") btn.textContent = "半開 ▲";
    else if (currentSheetState === "half") btn.textContent = "全開 ▲";
    else btn.textContent = "收起 ▼";
  }

  if (hint) {
    hint.textContent = currentRoute
      ? (transferRoute ? `${currentRoute.route} ➔ ${transferRoute.route}` : `路線 ${currentRoute.route}`)
      : (currentSheetState === "collapsed" ? "向上拉輸入路線" : "請輸入路線");
  }

  if (window.innerWidth >= 768 && mode === "interchange_pair") {
    setTimeout(() => alignTabletTransferStops(state === "half" || state === "peek"), 100);
  }
}

function switchMobileLegTab(legNum) {
  const sheet = document.getElementById("bottom-sheet");
  const tab1 = document.getElementById("tabLeg1");
  const tab2 = document.getElementById("tabLeg2");
  if (!sheet || !tab1 || !tab2) return;

  if (legNum === 2) {
    sheet.classList.remove("mobile-show-leg1");
    sheet.classList.add("mobile-show-leg2");
    tab1.classList.remove("active-leg1");
    tab2.classList.add("active-leg2");
  } else {
    sheet.classList.remove("mobile-show-leg2");
    sheet.classList.add("mobile-show-leg1");
    tab2.classList.remove("active-leg2");
    tab1.classList.add("active-leg1");
  }
}

function initBottomSheetAndGestures() {
  const sheet = document.getElementById("bottom-sheet");
  const header = document.getElementById("sheet-header");
  const sheetBody = document.getElementById("sheet-body");
  const btnToggle = document.getElementById("btnSheetToggle");
  const tab1 = document.getElementById("tabLeg1");
  const tab2 = document.getElementById("tabLeg2");

  if (tab1) tab1.onclick = () => switchMobileLegTab(1);
  if (tab2) tab2.onclick = () => switchMobileLegTab(2);

  const hasSelectedStop = () => Boolean(getActiveTargetStopElement());

  const stepDownSheet = () => {
    if (currentSheetState === "full") setBottomSheetState(hasSelectedStop() ? "peek" : "half");
    else if (currentSheetState === "half") setBottomSheetState(hasSelectedStop() ? "peek" : "collapsed");
    else setBottomSheetState("collapsed");
  };

  const stepUpSheet = () => {
    if (currentSheetState === "collapsed" || currentSheetState === "peek") setBottomSheetState("half");
    else setBottomSheetState("full");
  };

  if (btnToggle) {
    btnToggle.onclick = (e) => {
      e.stopPropagation();
      if (currentSheetState === "full") stepDownSheet();
      else stepUpSheet();
    };
  }

  if (sheet && header) {
    let startY = 0, deltaY = 0, isDragging = false;
    const onStart = y => { startY = y; deltaY = 0; isDragging = true; sheet.classList.add("dragging"); };
    const onMove = y => { if (isDragging) deltaY = y - startY; };
    const onEnd = () => {
      if (!isDragging) return;
      isDragging = false;
      sheet.classList.remove("dragging");
      if (deltaY < -30) stepUpSheet();
      else if (deltaY > 30) stepDownSheet();
      else if (currentSheetState === "collapsed") setBottomSheetState("half");
    };

    header.addEventListener("touchstart", e => onStart(e.touches[0].clientY), { passive: true });
    header.addEventListener("touchmove", e => onMove(e.touches[0].clientY), { passive: true });
    header.addEventListener("touchend", onEnd);
    header.addEventListener("mousedown", e => onStart(e.clientY));
    window.addEventListener("mousemove", e => onMove(e.clientY));
    window.addEventListener("mouseup", onEnd);
  }

  if (sheet && sheetBody) {
    let touchStartX = 0, touchStartY = 0;
    sheetBody.addEventListener("touchstart", e => {
      if (!e.touches || !e.touches.length) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });

    sheetBody.addEventListener("touchend", e => {
      if (window.innerWidth >= 768 || !sheet.classList.contains("has-transfer")) return;
      if (!e.changedTouches || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx < 0) switchMobileLegTab(2);
        else switchMobileLegTab(1);
      }
    }, { passive: true });
  }

  const tSec = document.getElementById("transfer-search-section");
  if (tSec && sheet) {
    const observer = new MutationObserver(() => {
      const isTransferVisible = tSec.style.display !== "none";
      if (isTransferVisible) {
        sheet.classList.add("has-transfer");
        switchMobileLegTab(2);
      } else {
        sheet.classList.remove("has-transfer", "mobile-show-leg2");
        sheet.classList.add("mobile-show-leg1");
      }
    });
    observer.observe(tSec, { attributes: true, attributeFilter: ["style"] });
  }
}

window.addEventListener("resize", () => {
  if (window.innerWidth >= 768 && mode === "interchange_pair") alignTabletTransferStops(false);
});

/* ========== URL 預填與啟動 ========== */

function checkUrlForRoute() {
  const urlParams = new URLSearchParams(window.location.search);
  const routeParam = urlParams.get("route");
  const dirParam = urlParams.get("dir");
  const staParam = urlParams.get("sta");
  if (!routeParam) return;

  const targetRoute = routeParam.toUpperCase();
  const foundRouteObj = uniqueRoutes.find(r => (typeof r === "string" ? r : r.route) === targetRoute);
  if (!foundRouteObj) return;

  setBottomSheetState("half");
  selectRoute(foundRouteObj);

  let dirWaitCount = 0;
  const waitForDirection = setInterval(() => {
    dirWaitCount++;
    if (dirWaitCount > 50) { clearInterval(waitForDirection); return; }
    const btnIn = document.getElementById("dirInbound");
    const btnOut = document.getElementById("dirOutbound");
    if (btnIn && btnOut && (!btnIn.disabled || !btnOut.disabled)) {
      clearInterval(waitForDirection);
      if (dirParam !== null) {
        const targetBtn = dirParam === "0" ? btnIn : btnOut;
        if (targetBtn && !targetBtn.disabled) {
          targetBtn.click();
          if (staParam) {
            let stopWait = 0;
            const wf = setInterval(() => {
              stopWait++;
              if (stopWait > 80) { clearInterval(wf); return; }
              const stopListDiv = document.getElementById("stopList");
              if (stopListDiv && stopListDiv.innerText.includes(staParam)) {
                clearInterval(wf);
                for (const div of stopListDiv.querySelectorAll(".stop-item")) {
                  if (div.innerText.includes(staParam) && div.onclick) { div.click(); break; }
                }
              }
            }, 100);
          }
        }
      }
    }
  }, 100);
}
