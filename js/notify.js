/* =========================================================================
   Bus Transit — js/notify.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L1177–L1373。
   載入順序 7/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：背景不休眠通知列、動態進度環、持續追蹤通知
   ========================================================================= */
/* ========== 🔔 背景不休眠通知列 + 動態進度環 Logo ========== */

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", e => {
    if (e.data && e.data.type === "STOP_BUS_TRACK") stopPersistentTrackingNotification();
  });
}

function startSilentAudioKeepAlive() {
  try {
    if (!keepAliveAudio) {
      keepAliveAudio = new Audio("data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA");
      keepAliveAudio.loop = true;
      keepAliveAudio.volume = 0.01;
    }
    keepAliveAudio.play().catch(() => {});
  } catch (e) {}
}

function stopSilentAudioKeepAlive() {
  try {
    if (keepAliveAudio) {
      keepAliveAudio.pause();
      keepAliveAudio.currentTime = 0;
    }
  } catch (e) {}
}

function startWorkerInterval(callback, ms = 60000) {
  stopWorkerInterval();
  try {
    const blob = new Blob([
      `let t = setInterval(() => postMessage("tick"), ${ms});
       onmessage = e => { if (e.data === "stop") clearInterval(t); };`
    ], { type: "application/javascript" });
    bgTimerWorker = new Worker(URL.createObjectURL(blob));
    bgTimerWorker.onmessage = () => callback();
  } catch (e) {
    busNotificationTimer = setInterval(callback, ms);
  }
}

function stopWorkerInterval() {
  if (bgTimerWorker) {
    try { bgTimerWorker.postMessage("stop"); bgTimerWorker.terminate(); } catch (e) {}
    bgTimerWorker = null;
  }
  if (busNotificationTimer) {
    clearInterval(busNotificationTimer);
    busNotificationTimer = null;
  }
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function createCountdownBadgeIcon(minutesLeft, routeCode, hhmmStr) {
  try {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    const isUrgent = minutesLeft <= 2;
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    if (isUrgent) {
      grad.addColorStop(0, "#ef4444");
      grad.addColorStop(1, "#991b1b");
    } else {
      grad.addColorStop(0, "#1d4ed8");
      grad.addColorStop(1, "#0f172a");
    }
    drawRoundRect(ctx, 4, 4, size - 8, size - 8, 24);
    ctx.fillStyle = grad;
    ctx.fill();

    drawRoundRect(ctx, 16, 10, size - 32, 22, 11);
    ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(routeCode || "BUS", size / 2, 21);

    const cx = size / 2, cy = 67, radius = 26;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
    ctx.stroke();

    const progress = Math.max(0.05, Math.min(1, (20 - Math.max(0, minutesLeft)) / 20));
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.strokeStyle = isUrgent ? "#fde047" : "#38bdf8";
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    if (minutesLeft <= 0) {
      ctx.font = "bold 17px sans-serif";
      ctx.fillText("即將", cx, cy - 4);
      ctx.font = "bold 11px sans-serif";
      ctx.fillStyle = "#fde047";
      ctx.fillText("到站", cx, cy + 11);
    } else {
      ctx.font = "bold 29px sans-serif";
      ctx.fillText(String(minutesLeft), cx, cy - 3);
      ctx.font = "bold 11px sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.fillText("分鐘", cx, cy + 15);
    }

    if (hhmmStr) {
      drawRoundRect(ctx, 22, 101, size - 44, 18, 9);
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.font = "bold 12px monospace, sans-serif";
      ctx.fillText(hhmmStr, size / 2, 110);
    }

    return canvas.toDataURL("image/png");
  } catch (e) {
    return undefined;
  }
}

function stopPersistentTrackingNotification() {
  stopWorkerInterval();
  stopSilentAudioKeepAlive();

  if (gpsWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }
  if (activeBusNotification && typeof activeBusNotification.close === "function") {
    try { activeBusNotification.close(); } catch (e) {}
    activeBusNotification = null;
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (reg && reg.getNotifications) {
        reg.getNotifications({ tag: "bus-eta-tracker" }).then(list => list.forEach(n => n.close()));
      }
    }).catch(() => {});
  }
}


document.addEventListener("visibilitychange", () => {
  if (!document.hidden && bgTimerWorker && selectedEtaTime) {
    updatePersistentTrackingNotification();
  }
});

function setTrackingEta(etaObj, rowElement) {
  selectedEtaId = etaObj.id;
  selectedEtaTime = etaObj.etaTime;
  selectedEtaStatus = etaObj.status;

  if (originStopId && routeStops.length) {
    recomputeCumulativeTravelFromOrigin(originStopId);
  }
  loadEtaSummaryForAllStops();

  if (rowElement) {
    const rows = document.querySelectorAll(`.stop-item[data-stop-id="${originStopId}"] .eta-row`);
    rows.forEach(row => {
      row.classList.remove("tracked");
      const btn = row.querySelector(".btn-track");
      if (btn) btn.classList.remove("active");
    });
    rowElement.classList.add("tracked");
    const btn = rowElement.querySelector(".btn-track");
    if (btn) btn.classList.add("active");

    showToast("🔔 已啟動實時到站通知");
    startPersistentTrackingNotification();
  }

  if (transferStopId) guessBoardingBusAtTransferStop();
  if (transferStopId && transferCurrentStopId) selectTransferStop(transferCurrentStopId, window.transferCurrentSeq);
}

