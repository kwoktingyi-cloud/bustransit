/* =========================================================================
   Bus Transit — js/transfer.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L2809–L3865。
   載入順序 10/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：Step 4 轉車路線 / 方向 / 站、OSRM 實際道路導航與地圖繪製
   ========================================================================= */
/* ========== Step4：轉車路線 / 方向 / 站 ========== */

function getTransferDestKey() {
  if (!transferRoute) return "";
  let destKey = (transferRoute.dest_tc || "").substring(0, 2);
  if (transferRouteStops && transferRouteStops.length > 0) {
    const lastStop = transferRouteStops[transferRouteStops.length - 1];
    let cleanName = (lastStop.name_tc || "").replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "");
    cleanName = stripBracketCode(cleanName);
    if (cleanName.length >= 2) destKey = cleanName.substring(0, 2);
  }
  return destKey;
}

async function fetchCombinedTransferEtaForStop(stopId, seq) {
  if (!transferRoute) return [];
  const company = transferRoute.company || "KMB";
  const routeName = transferRoute.route;
  const st = transferServiceType || "1";
  const targetSeq = parseInt(seq);
  const isJointRoute = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));
  const destKey = getTransferDestKey();

  let combinedEtaList = [];

  try {
    const mainData = await BusAPI.getEta(company, stopId, routeName, st);
    let mainList = mainData.data || [];
    if (!isNaN(targetSeq)) mainList = mainList.filter(item => parseInt(item.seq) === targetSeq);
    if (transferDirectionCode) mainList = mainList.filter(item => item.dir === transferDirectionCode);
    mainList.forEach(item => { item._company = company; combinedEtaList.push(item); });
  } catch (e) {}

  if (isJointRoute && destKey) {
    const oppCompany = company === "KMB" ? "CTB" : "KMB";
    try {
      const [oppIn, oppOut] = await Promise.all([
        BusAPI.getRouteStops(oppCompany, routeName, "inbound", st).catch(() => ({ data: [] })),
        BusAPI.getRouteStops(oppCompany, routeName, "outbound", st).catch(() => ({ data: [] }))
      ]);
      const oppStopIds = new Set();
      if (!isNaN(targetSeq)) {
        const s1 = (oppIn.data || []).find(s => parseInt(s.seq) === targetSeq);
        if (s1) oppStopIds.add(s1.stop);
        const s2 = (oppOut.data || []).find(s => parseInt(s.seq) === targetSeq);
        if (s2) oppStopIds.add(s2.stop);
      }

      const etaResults = await Promise.all(
        Array.from(oppStopIds).map(sid => BusAPI.getEta(oppCompany, sid, routeName, st).catch(() => ({ data: [] })))
      );
      etaResults.forEach(res => {
        (res.data || []).forEach(item => {
          if ((!isNaN(targetSeq) ? parseInt(item.seq) === targetSeq : true) && (item.dest_tc || "").includes(destKey)) {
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
  return combinedEtaList;
}

async function selectTransferRoute(route) {
  if (transferEtaTimer) { clearInterval(transferEtaTimer); transferEtaTimer = null; }
  if (route && isGmbCompany(route.company)) await ensureGmbRouteMeta(route);

  transferRoute = route;
  transferServiceType = route.service_type || "1";
  transferDirection = null;
  transferDirectionCode = null;
  transferRouteStops = [];
  transferCurrentStopId = null;
  transferEtaTimesByStop = {};

  const d1 = document.getElementById("transferRouteInputDisplay");
  if (d1) d1.textContent = `${route.route}（${route.orig_tc} ↔ ${route.dest_tc}）`;
  const d2 = document.getElementById("transferStopList");
  if (d2) d2.innerHTML = "";
  const d3 = document.getElementById("transferHeadwayInfo");
  if (d3) d3.textContent = "";
  const routeListContainer = document.getElementById("transferRouteList");
  if (routeListContainer) routeListContainer.innerHTML = "";

  const btnIn = document.getElementById("transferDirInbound");
  const btnOut = document.getElementById("transferDirOutbound");
  if (!btnIn || !btnOut) return;

  btnIn.style.display = "";
  btnOut.style.display = "";
  btnIn.disabled = true;
  btnOut.disabled = true;
  btnIn.textContent = "載入方向中...";
  btnOut.textContent = "載入方向中...";

  transferKeyboardHidden = true;
  renderTransferVirtualKeyboard();

  try {
    const routeId = transferRoute.route;
    const st = transferServiceType;
    const company = transferRoute.company || "KMB";

    const [inData, outData] = await Promise.allSettled([
      BusAPI.getRouteStops(company, routeId, "inbound", st),
      BusAPI.getRouteStops(company, routeId, "outbound", st)
    ]);

    let inName = "?", outName = "?", hasInbound = false, hasOutbound = false;

    if (inData.status === "fulfilled" && inData.value.data) {
      const list = inData.value.data.sort((a, b) => a.seq - b.seq);
      if (list.length > 0) {
        hasInbound = true;
        if (isGmbCompany(company) && transferRoute.gmbInTerm) {
          inName = stripBracketCode(transferRoute.gmbInTerm);
        } else {
          const last = list[list.length - 1];
          const stopInfo = await getStopDetail(company, last.stop);
          inName = stopInfo && stopInfo.name_tc ? stripBracketCode(stopInfo.name_tc) : stripBracketCode(transferRoute.dest_tc);
        }
      }
    }

    if (outData.status === "fulfilled" && outData.value.data) {
      const list = outData.value.data.sort((a, b) => a.seq - b.seq);
      if (list.length > 0) {
        hasOutbound = true;
        if (isGmbCompany(company) && transferRoute.gmbOutTerm) {
          outName = stripBracketCode(transferRoute.gmbOutTerm);
        } else {
          const last = list[list.length - 1];
          const stopInfo = await getStopDetail(company, last.stop);
          outName = stopInfo && stopInfo.name_tc ? stripBracketCode(stopInfo.name_tc) : stripBracketCode(transferRoute.orig_tc);
        }
      }
    }

    if (hasInbound && hasOutbound) {
      btnIn.textContent = `往 ${inName !== "?" ? inName : stripBracketCode(transferRoute.dest_tc)} 方向`;
      btnIn.disabled = false;
      btnOut.textContent = `往 ${outName !== "?" ? outName : stripBracketCode(transferRoute.orig_tc)} 方向`;
      btnOut.disabled = false;
    } else if (hasInbound) {
      btnIn.textContent = `往 ${inName !== "?" ? inName : stripBracketCode(transferRoute.dest_tc)} 方向`;
      btnIn.disabled = false;
      btnOut.style.display = "none";
      setTimeout(() => btnIn.click(), 50);
    } else if (hasOutbound) {
      btnOut.textContent = `往 ${outName !== "?" ? outName : stripBracketCode(transferRoute.orig_tc)} 方向`;
      btnOut.disabled = false;
      btnIn.style.display = "none";
      setTimeout(() => btnOut.click(), 50);
    } else {
      btnIn.textContent = "無此方向";
      btnOut.textContent = "無此方向";
    }

    const btnReset = document.getElementById("btnResetTransfer");
    if (btnReset) btnReset.style.display = "inline-block";
    saveAppState();
  } catch (e) {
    btnIn.textContent = "往 ? 方向";
    btnOut.textContent = "往 ? 方向";
  }
}

document.getElementById("transferDirInbound").addEventListener("click", () => {
  if (!transferRoute) return;
  transferDirection = "inbound";
  transferDirectionCode = "I";
  loadTransferRouteStopsForCurrentDirection();
});

document.getElementById("transferDirOutbound").addEventListener("click", () => {
  if (!transferRoute) return;
  transferDirection = "outbound";
  transferDirectionCode = "O";
  loadTransferRouteStopsForCurrentDirection();
});

async function loadTransferRouteStopsForCurrentDirection() {
  if (!transferRoute || !transferDirection) return;
  const routeId = transferRoute.route;
  const serviceType = transferServiceType;
  const company = transferRoute.company || "KMB";

  const d1 = document.getElementById("transferStopList");
  if (d1) d1.innerHTML = "載入路線站點中...";
  transferCurrentStopId = null;
  transferEtaTimesByStop = {};

  try {
    const rsData = await BusAPI.getRouteStops(company, routeId, transferDirection, serviceType);
    const routeStopList = rsData.data || [];

    const stopPromises = routeStopList.map(async (rs) => {
      const stopInfo = await getStopDetail(company, rs.stop);
      return {
        stop_id: rs.stop,
        seq: rs.seq,
        name_tc: stopInfo && stopInfo.name_tc ? stopInfo.name_tc : (rs.name_tc || `(未知站名) ${rs.stop}`),
        name_en: stopInfo && stopInfo.name_en ? stopInfo.name_en : (rs.name_en || ""),
        lat: stopInfo ? stopInfo.lat : null,
        long: stopInfo ? stopInfo.long : null
      };
    });

    transferRouteStops = (await Promise.all(stopPromises)).sort((a, b) => a.seq - b.seq);

    shrinkTransferLayoutAfterDirectionChosen();
    renderTransferStopList();
    updateTransferSunAdviceUI();
    await loadTransferEtaSummaryForAllStops();
    await loadTransferHeadwayInfo();

    // ★ Task 2：同主線一樣，由固定 30 秒 setInterval 轉做 setTimeout 鏈，
    // 間隔跟共用嘅 etaPollDelayMs（失敗退避 30s → 60s → 120s；見 js/eta.js）。
    // 舊有各處用 clearInterval(transferEtaTimer) 一樣清得到呢個 timeout。
    if (transferEtaTimer) { clearInterval(transferEtaTimer); transferEtaTimer = null; }
    const transferSummaryTick = async () => {
      transferEtaTimer = null;
      if (transferRoute && transferDirection && transferRouteStops.length && !etaPollingPaused()) {
        await loadTransferEtaSummaryForAllStops();
        await loadTransferHeadwayInfo();
        updateTransferSunAdviceUI();
        if (transferCurrentStopId) await selectTransferStop(transferCurrentStopId, window.transferCurrentSeq);
      }
      if (transferRoute && transferDirection && transferRouteStops.length) {
        transferEtaTimer = setTimeout(transferSummaryTick, etaPollDelayMs);
      }
    };
    transferEtaTimer = setTimeout(transferSummaryTick, etaPollDelayMs);

    if (transferStopName) {
      let targetStop = null;
      const nameMatch = transferRouteStops.find(s => normalizeStopName(s.name_tc) === transferStopName);
      if (nameMatch) {
        targetStop = nameMatch;
      } else if (transferStopId) {
        const originInfo = allStopsMap.get(transferStopId);
        if (originInfo) {
          const oLat = parseFloat(originInfo.lat), oLon = parseFloat(originInfo.long);
          if (isFinite(oLat) && isFinite(oLon)) {
            let best = null, bestMinutes = Infinity;
            transferRouteStops.forEach(s => {
              const info = allStopsMap.get(s.stop_id);
              if (!info) return;
              const lat = parseFloat(info.lat), lon = parseFloat(info.long);
              if (!isFinite(lat) || !isFinite(lon)) return;
              const mins = haversineDistanceMeters(oLat, oLon, lat, lon) / (5000 / 60);
              if (mins < bestMinutes) { bestMinutes = mins; best = s; }
            });
            if (best && bestMinutes <= 60) targetStop = best;
          }
        }
      }
      if (targetStop) await selectTransferStop(targetStop.stop_id, targetStop.seq);
      saveAppState();
    }
  } catch (e) {
    if (d1) d1.textContent = "載入路線站點失敗：" + e.message;
    transferHeadNotOk();
  }
}

function transferHeadNotOk() {
  const d2b = document.getElementById("transferHeadwayInfo");
  const btn = document.querySelector(".btn-show-all-stops");
  if (d2b) {
    d2b.textContent = "班距資料不足。";
    if (btn) d2b.appendChild(btn);
  }
}

function shrinkTransferLayoutAfterDirectionChosen() {
  const routeText = transferRoute ? `${transferRoute.route}（${transferRoute.orig_tc} ↔ ${transferRoute.dest_tc}）` : "(未輸入)";
  let dirName = "";
  if (transferDirection === "inbound") {
    dirName = (document.getElementById("transferDirInbound").textContent || "").replace(/^往\s*|\s*方向$/g, "");
  } else if (transferDirection === "outbound") {
    dirName = (document.getElementById("transferDirOutbound").textContent || "").replace(/^往\s*|\s*方向$/g, "");
  }

  const inputDisplay = document.getElementById("transferRouteInputDisplay");
  if (inputDisplay) inputDisplay.textContent = `${routeText}${dirName ? ` 往 ${dirName}` : ""}`;

  const t2 = document.getElementById("transfer-step1-layout");
  if (t2) t2.style.display = "none";

  const dirBlock = document.getElementById("transfer-direction-block");
  if (dirBlock) {
    const dirButtons = dirBlock.querySelector(".direction-buttons");
    const dirLabel = dirBlock.querySelector("strong");
    if (dirButtons) dirButtons.style.display = "none";
    if (dirLabel) dirLabel.style.display = "none";
  }

  const stopBlock = document.getElementById("transfer-stop-block");
  if (stopBlock) stopBlock.style.display = "";
}

// ★ Task 2：轉車版同主線一樣 — 只取已揀站＋可見站、併發上限 5、去重、
// 全部失敗指數退避。共用 js/eta.js 嘅 runWithConcurrency /
// getVisibleStopsForEta / bindEtaScrollRefresh / etaPollDelayMs。
// 注意：主線同轉車共用同一個 etaPollDelayMs 退避值；任何一邊全部失敗
// 都會令兩邊一齊慢落嚟，有任何一邊成功就會重置返 30 秒。
let transferEtaSummaryInFlight = false;
async function loadTransferEtaSummaryForAllStops() {
  if (!transferRoute) return;
  if (transferEtaSummaryInFlight) return; // 上一輪未完成，唔好重疊打多輪
  transferEtaSummaryInFlight = true;
  try {
    bindEtaScrollRefresh("transferStopList", () => loadTransferEtaSummaryForAllStops());
    const company = transferRoute.company || "KMB";
    // ★ Task 2：只取已揀站＋轉車站＋可見站，唔再逐站全取。
    const targets = getVisibleStopsForEta("transferStopList", transferRouteStops, [transferCurrentStopId, transferStopId]);
    // 去重：同一站（多個 seq）只打一次
    const seen = new Map();
    for (const s of targets) {
      const k = [company, transferRoute.route, s.stop_id, transferServiceType].join("|");
      if (!seen.has(k)) seen.set(k, s);
    }
    const deduped = [...seen.values()];
    if (!deduped.length) return;
    const results = await runWithConcurrency(deduped.map(s => async () => {
      try {
        const data = await BusAPI.getEta(company, s.stop_id, transferRoute.route, transferServiceType);
        return {
          stop_id: s.stop_id,
          seq: s.seq,
          list: (data.data || []).filter(item => item.eta && !String(item.rmk_tc || "").includes("時段"))
        };
      } catch (e) { return { stop_id: s.stop_id, seq: s.seq, list: [], _failed: true }; }
    }), ETA_CONCURRENCY);
    if (results.filter(r => r._failed).length === results.length) etaPollFailed();
    else etaPollSucceeded();
    transferEtaTimesByStop = {};

    results.forEach(({ stop_id, seq, list }) => {
      if (transferDirectionCode) list = list.filter(item => item.dir === transferDirectionCode);
      if (seq != null) list = list.filter(item => parseInt(item.seq) === parseInt(seq));
      let stopEl = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stop_id}"][data-seq="${seq}"]`);
      if (!stopEl) stopEl = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stop_id}"]`);
      if (!stopEl) return;
      const summarySpan = stopEl.querySelector(".stop-eta-summary");
      if (!summarySpan) return;

      if (!list.length) {
        summarySpan.textContent = "";
        transferEtaTimesByStop[stop_id] = [];
        return;
      }

      const times = list.filter(item => item.eta).map(item => new Date(item.eta)).sort((a, b) => a - b);
      transferEtaTimesByStop[stop_id] = times;

      const { minutes, label } = minutesAndLabel(list[0].eta);
      summarySpan.textContent = label;
      summarySpan.style.fontWeight = minutes <= 0 ? "bold" : "normal";
      summarySpan.style.color = minutes <= 0 ? "#d32f2f" : grayColorByMinutes(minutes);
    });
  } catch (e) {}
  finally { transferEtaSummaryInFlight = false; }
}

async function loadTransferHeadwayInfo() {
  const infoDiv = document.getElementById("transferHeadwayInfo");
  if (!infoDiv) return;
  if (!transferRoute || !transferDirection || !transferRouteStops || !transferRouteStops.length) {
    infoDiv.textContent = "";
    return;
  }

  const createShowAllBtn = () => {
    const btnShowAll = document.createElement("button");
    btnShowAll.className = "btn-show-all-stops";
    btnShowAll.textContent = "顯示全部站";
    btnShowAll.onclick = () => {
      transferCurrentStopId = null;
      document.querySelectorAll("#transferStopList .stop-item").forEach(item => {
        item.style.display = "";
        item.classList.remove("selected", "eta-showing", "transfer-tracked");
        const etaBlock = item.querySelector(".eta-block");
        if (etaBlock) etaBlock.innerHTML = "";
        const sid = item.getAttribute("data-stop-id");
        const sseq = item.getAttribute("data-seq");
        item.onclick = async () => {
          if (!transferCurrentStopId) await selectTransferStop(sid, sseq);
          else if (sid !== transferCurrentStopId || sseq != window.transferCurrentSeq) await checkTransferStopEta(sid, sseq);
        };
      });
      const walkInfoDiv = document.getElementById("transferWalkInfo");
      if (walkInfoDiv) walkInfoDiv.textContent = "";
      showFullSecondRoute();
      btnShowAll.remove();
    };
    return btnShowAll;
  };

  try {
    const targetStopObj = transferRouteStops.find(s => s.stop_id === transferCurrentStopId) || transferRouteStops[0];
    const combinedList = await fetchCombinedTransferEtaForStop(targetStopObj.stop_id, targetStopObj.seq);
    const times = [];
    const seen = new Set();

    combinedList.forEach(item => {
      const t = new Date(item.eta);
      if (isNaN(t.getTime())) return;
      const key = `${t.getFullYear()}-${t.getMonth()}-${t.getDate()}-${t.getHours()}-${t.getMinutes()}`;
      if (seen.has(key)) return;
      seen.add(key);
      times.push(t);
    });

    times.sort((a, b) => a - b);
    infoDiv.innerHTML = "";
    const textSpan = document.createElement("span");

    if (times.length < 2) {
      textSpan.textContent = "班距資料不足。";
    } else {
      const diffs = [];
      for (let i = 1; i < times.length; i++) {
        const diffMin = Math.round((times[i] - times[i - 1]) / 60000);
        if (diffMin >= 2 && diffMin <= 60) diffs.push(diffMin);
      }
      if (!diffs.length) {
        textSpan.textContent = "班距資料不足。";
      } else {
        const avg = Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length);
        textSpan.textContent = `${targetStopObj ? targetStopObj.name_tc : "此站"} 大約 ${avg} 分鐘一班車`;
      }
    }

    infoDiv.appendChild(textSpan);
    if (transferCurrentStopId) infoDiv.appendChild(createShowAllBtn());
  } catch (e) {
    transferHeadNotOk();
  }
}

function clearTransferStopSelectionUI() {
  document.querySelectorAll("#transferStopList .stop-item.selected").forEach(el => el.classList.remove("selected"));
  document.querySelectorAll("#transferStopList .eta-block").forEach(el => { el.innerHTML = ""; });
}

async function selectTransferStop(stopId, seq) {
  transferCurrentStopId = stopId;
  let actualSeq = seq;
  if (!actualSeq) {
    const match = transferRouteStops.find(s => s.stop_id === stopId);
    if (match) actualSeq = match.seq;
  }
  window.transferCurrentSeq = actualSeq;

  clearTransferStopSelectionUI();

  let el = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stopId}"][data-seq="${actualSeq}"]`);
  if (!el) el = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stopId}"]`);
  if (!el) return;
  el.classList.add("selected");

  updateTransferSunAdviceUI(true);

  const etaBlock = el.querySelector(".eta-block");
  etaBlock.textContent = "載入 ETA 中...";

  const company = transferRoute ? transferRoute.company : "KMB";
  const routeName = transferRoute ? transferRoute.route : "";
  const isJointRoute = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

  let etaList = [];
  try {
    etaList = await fetchCombinedTransferEtaForStop(stopId, actualSeq);

    etaBlock.innerHTML = "";
    if (!etaList.length) {
      etaBlock.textContent = "暫時冇班次資料";
    } else {
      etaList.forEach(item => {
        const { text, minutes, isScheduled } = formatDetailLine(item);
        const row = document.createElement("div");
        row.className = "eta-row";
        if (minutes <= 0) row.classList.add("eta-imminent");
        else row.style.color = grayColorByMinutes(minutes);

        const contentNode = document.createElement("span");
        const badge = isJointRoute ? (item._company === "KMB" ? "[九巴] " : "[城巴] ") : "";
        contentNode.textContent = badge + text;
        if (isScheduled) contentNode.style.fontStyle = "italic";
        row.appendChild(contentNode);
        etaBlock.appendChild(row);
      });
    }
  } catch (e) {
    etaBlock.innerHTML = "";
    etaBlock.appendChild(makeEtaRetryRow("⚠️ 載入 ETA 失敗：" + e.message, () => selectTransferStop(stopId, actualSeq)));
  }

  await loadTransferHeadwayInfo();

  const walkInfoDiv = document.getElementById("transferWalkInfo");
  let summaryText = "";

  if (transferStopId && selectedEtaTime && cumulativeTravelFromOrigin) {
    const originInfo = cumulativeTravelFromOrigin[transferStopId];
    if (originInfo) {
      const travelMin = originInfo.travelMinutes || 0;
      const walkMinRaw = walkingMinutesBetweenStops(transferStopId, stopId);
      const walkMin = walkMinRaw == null ? 0 : walkMinRaw;

      const arriveAtC = trackedTransferArriveTime
        ? new Date(trackedTransferArriveTime.getTime() + walkMin * 60000)
        : new Date(selectedEtaTime.getTime() + (travelMin + walkMin) * 60000);

      let bestBus = null, bestWaitMin = Infinity;
      etaList.forEach(item => {
        if (!item.eta) return;
        const etaTime = new Date(item.eta);
        const diffMin = (etaTime - arriveAtC) / 60000;
        if (diffMin >= 0 && diffMin < bestWaitMin) {
          bestWaitMin = diffMin;
          bestBus = { etaTime, raw: item };
          window.transferBestBus = bestBus;
        }
      });

      const walkText = walkMin < 1 ? "<1分鐘" : walkMin > 60 ? ">1小時" : `${Math.round(walkMin)}分鐘`;
      const rows = el.querySelectorAll(".eta-row");
      rows.forEach(row => row.classList.remove("transfer-tracked"));

      if (!bestBus || !isFinite(bestWaitMin)) {
        summaryText = `🚶 步行：約 ${walkText} ｜ ⚠️ 未有可接駁班次（約 ${formatTimeHHMM(arriveAtC)} 到達轉車站）`;
      } else {
        const waitText = bestWaitMin < 1 ? "<1分鐘" : bestWaitMin > 60 ? ">1小時" : `${Math.round(bestWaitMin)}分鐘`;
        summaryText = `🚶 步行：約 ${walkText} ｜ ⏱️ 轉車等候：約 ${waitText}`;
        const hhmm = formatTimeHHMM(bestBus.etaTime);
        rows.forEach(row => {
          const span = row.querySelector("span");
          if (span && (span.textContent || "").includes(hhmm)) row.classList.add("transfer-tracked");
        });
      }
    }
  }

  if (walkInfoDiv) {
    walkInfoDiv.style.fontWeight = "600";
    walkInfoDiv.textContent = summaryText || "";
  }

  const allItems = Array.from(document.querySelectorAll("#transferStopList .stop-item"));
  let selectedIndex = allItems.findIndex(node => node.dataset.stopId === stopId && node.dataset.seq == actualSeq);
  if (selectedIndex === -1) selectedIndex = allItems.findIndex(node => node.dataset.stopId === stopId);

  allItems.forEach((node, index) => {
    node.style.display = index < selectedIndex ? "none" : "";
  });

  selectSecondRoute(stopId);
  setTimeout(() => alignTabletTransferStops(true), 80);
  saveAppState();
}

function renderTransferStopList() {
  const container = document.getElementById("transferStopList");
  if (!container) return;
  container.innerHTML = "";
  transferRouteStops.forEach((s) => {
    const div = document.createElement("div");
    div.className = "stop-item";
    div.dataset.stopId = s.stop_id;
    div.dataset.seq = s.seq;

    const header = document.createElement("div");
    header.className = "stop-header";

    const left = document.createElement("div");
    left.className = "stop-title";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = `${s.seq}. ${s.name_tc}`;
    left.appendChild(titleSpan);

    const summaryWrapper = document.createElement("span");
    summaryWrapper.className = "summary-wrapper";
    const summarySpan = document.createElement("span");
    summarySpan.className = "stop-eta-summary";
    summaryWrapper.appendChild(summarySpan);

    header.appendChild(left);
    header.appendChild(summaryWrapper);

    const etaBlock = document.createElement("div");
    etaBlock.className = "eta-block";
    div.appendChild(header);
    div.appendChild(etaBlock);

    div.onclick = async () => {
      if (!transferCurrentStopId) await selectTransferStop(s.stop_id, s.seq);
      else if (s.stop_id !== transferCurrentStopId || s.seq != window.transferCurrentSeq) await checkTransferStopEta(s.stop_id, s.seq);
    };

    container.appendChild(div);
  });
}

async function checkTransferStopEta(stopId, seq) {
  let actualSeq = seq;
  if (!actualSeq) {
    const match = transferRouteStops.find(s => s.stop_id === stopId);
    if (match) actualSeq = match.seq;
  }

  document.querySelectorAll("#transferStopList .stop-item").forEach(item => {
    const isTransferStation = (item.dataset.stopId === transferCurrentStopId && item.dataset.seq == window.transferCurrentSeq);
    const isCurrentStation = (item.dataset.stopId === stopId && item.dataset.seq == actualSeq);
    if (!isTransferStation && !isCurrentStation) {
      item.classList.remove("eta-showing");
      const block = item.querySelector(".eta-block");
      if (block) block.innerHTML = "";
      const sSpan = item.querySelector(".stop-eta-summary");
      if (sSpan) sSpan.textContent = "";
    }
  });

  let el = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stopId}"][data-seq="${actualSeq}"]`);
  if (!el) el = document.querySelector(`#transferStopList .stop-item[data-stop-id="${stopId}"]`);
  if (!el) return;

  const etaBlock = el.querySelector(".eta-block");
  const summarySpan = el.querySelector(".stop-eta-summary");

  if (el.classList.contains("eta-showing")) {
    el.classList.remove("eta-showing");
    etaBlock.innerHTML = "";
    if (summarySpan) summarySpan.textContent = "";
    return;
  }

  el.classList.add("eta-showing");
  etaBlock.textContent = "載入 ETA 中...";
  if (summarySpan) {
    summarySpan.textContent = "計算中...";
    summarySpan.style.color = "#999999";
  }

  const company = transferRoute ? transferRoute.company : "KMB";
  const routeName = transferRoute ? transferRoute.route : "";
  const isJointRoute = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

  try {
    const list = await fetchCombinedTransferEtaForStop(stopId, actualSeq);
    etaBlock.innerHTML = "";
    if (!list.length) etaBlock.textContent = "暫時冇班次資料";

    const actualEtas = [];
    const rowElementsMap = new Map();

    list.forEach((item, idx) => {
      const d = formatDetailLine(item);
      if (!d.etaTime) return;
      actualEtas.push({ index: idx, time: d.etaTime, status: d.status, isScheduled: d.isScheduled });

      const row = document.createElement("div");
      row.className = "eta-row";
      if (d.minutes <= 0) row.classList.add("eta-imminent");
      else row.style.color = grayColorByMinutes(d.minutes);

      const contentNode = document.createElement("span");
      const badge = isJointRoute ? (item._company === "KMB" ? "[九巴] " : "[城巴] ") : "";
      contentNode.textContent = badge + d.text;
      if (d.isScheduled) contentNode.style.fontStyle = "italic";

      row.appendChild(contentNode);
      etaBlock.appendChild(row);
      rowElementsMap.set(d.etaTime.getTime(), row);
    });

    let isTracked = false, estimatedTravelMin = 0, estimatedArriveTime = null;
    if (window.transferBestBus && window.transferBestBus.etaTime instanceof Date && transferCurrentStopId) {
      const tStop = transferRouteStops.find(s => s.stop_id === transferCurrentStopId && s.seq == window.transferCurrentSeq)
                 || transferRouteStops.find(s => s.stop_id === transferCurrentStopId);
      const cStop = transferRouteStops.find(s => s.stop_id === stopId && s.seq == actualSeq)
                 || transferRouteStops.find(s => s.stop_id === stopId);
      if (tStop && cStop) {
        const seqDiff = parseInt(cStop.seq) - parseInt(tStop.seq);
        if (seqDiff > 0) estimatedTravelMin = seqDiff * 2;
      }
      estimatedArriveTime = new Date(window.transferBestBus.etaTime.getTime() + estimatedTravelMin * 60000);
    }

    if (estimatedArriveTime && actualEtas.length > 0) {
      let targetStatus = "not_departed";
      if (window.transferBestBus) {
        const detail = formatDetailLine(window.transferBestBus.raw);
        if (detail && detail.status) targetStatus = detail.status;
      }
      const trackResult = findClosestMatchingBus(estimatedArriveTime, targetStatus, actualEtas);
      if (trackResult && trackResult.type === "ok") {
        const targetRow = rowElementsMap.get(trackResult.bus.time.getTime());
        if (targetRow) targetRow.classList.add("transfer-tracked");
        if (summarySpan) {
          summarySpan.textContent = `搭緊: 預計 ${formatTimeHHMM(trackResult.bus.time)} 到達`;
          summarySpan.style.color = "#007bff";
          summarySpan.style.fontWeight = "bold";
        }
        isTracked = true;
      }
    }

    if (!isTracked && summarySpan) {
      if (estimatedArriveTime !== null) {
        summarySpan.textContent = `無法追蹤: 預計行駛 ${estimatedTravelMin} 分鐘 (${formatTimeHHMM(estimatedArriveTime)} 到達)`;
        summarySpan.style.fontWeight = "normal";
        summarySpan.style.color = "#555555";
      } else {
        summarySpan.textContent = "";
      }
    }
  } catch (e) {
    etaBlock.textContent = "載入 ETA 失敗：" + e.message;
  }
}

/* ========== 實際道路導航路線 (OSRM) 與地圖繪製（無直線墊底） ========== */

async function drawUserWalkRouteToStop(stopId) {
  const walkBox = document.getElementById("userWalkInfo");
  if (userToStopRouteLayer && map && map.hasLayer(userToStopRouteLayer)) {
    map.removeLayer(userToStopRouteLayer);
    userToStopRouteLayer = null;
  }
  if (!stopId || userLat == null || userLon == null) {
    currentWalkDistMeters = null;
    currentWalkMinutes = null;
    if (walkBox) walkBox.textContent = "";
    return;
  }

  const stopInfo = allStopsMap.get(stopId);
  const stopObj = routeStops.find(s => s.stop_id === stopId);
  if (!stopInfo) return;

  const sLat = parseFloat(stopInfo.lat), sLon = parseFloat(stopInfo.long);
  if (!isFinite(sLat) || !isFinite(sLon)) return;

  const straightDist = haversineDistanceMeters(userLat, userLon, sLat, sLon);
  const stopName = stopObj ? stripBracketCode(stopObj.name_tc) : stripBracketCode(stopInfo.name_tc || "車站");

  currentWalkDistMeters = Math.round(straightDist * 1.2);
  currentWalkMinutes = Math.max(1, Math.round(currentWalkDistMeters / (5000 / 60)));

  if (walkBox) walkBox.textContent = `🚶 由你位置行去「${stopName}」：計算實際步程中...`;

  if (straightDist < 15000) {
    try {
      const coordsStr = `${userLon.toFixed(6)},${userLat.toFixed(6)};${sLon.toFixed(6)},${sLat.toFixed(6)}`;
      const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&geometries=geojson`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.routes && data.routes[0]) {
          const r = data.routes[0];
          const coords = r.geometry.coordinates.map(c => [c[1], c[0]]);
          userToStopRouteLayer = L.polyline(coords, {
            color: "#9333ea", weight: 5, dashArray: "6, 8", opacity: 0.9
          }).addTo(map);

          currentWalkDistMeters = Math.round(r.distance || straightDist);
          currentWalkMinutes = Math.max(1, Math.round(currentWalkDistMeters / (5000 / 60)));
          if (walkBox) {
            walkBox.textContent = `🚶 由你位置行去「${stopName}」：約 ${currentWalkMinutes} 分鐘（實際步程 ${currentWalkDistMeters} 米）`;
          }
          return;
        }
      }
    } catch (e) {}
  }

  if (walkBox) {
    walkBox.textContent = `🚶 由你位置行去「${stopName}」：約 ${currentWalkMinutes} 分鐘（約 ${currentWalkDistMeters} 米）`;
  }
}

async function fetchActualRoadGeometry(latlngs, profile = "driving") {
  if (!latlngs || latlngs.length < 2) return [];
  const cacheKey = `${profile}_${latlngs.map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(";")}`;
  const cachedPath = osrmCacheGet(cacheKey);
  if (cachedPath) return cachedPath;

  const CHUNK_SIZE = 24;
  const fullPath = [];
  try {
    for (let i = 0; i < latlngs.length - 1; i += CHUNK_SIZE - 1) {
      const chunk = latlngs.slice(i, i + CHUNK_SIZE);
      if (chunk.length < 2) break;
      const coordsStr = chunk.map(pt => `${pt[1].toFixed(6)},${pt[0].toFixed(6)}`).join(";");
      const baseUrl = profile === "foot"
        ? `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coordsStr}?overview=full&geometries=geojson`
        : `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson`;
      const res = await fetch(baseUrl);
      if (!res.ok) throw new Error("OSRM HTTP " + res.status);
      const data = await res.json();
      if (data && data.routes && data.routes[0] && data.routes[0].geometry) {
        const segCoords = data.routes[0].geometry.coordinates.map(c => [c[1], c[0]]);
        if (fullPath.length > 0) segCoords.shift();
        fullPath.push(...segCoords);
      }
    }
    if (fullPath.length >= 2) {
      osrmCacheSet(cacheKey, fullPath);
      return fullPath;
    }
  } catch (e) {}
  return [];
}

async function showRouteStopsOnMap(stops) {
  const token = ++mainRouteRenderToken;
  if (window.mainRouteLine && map.hasLayer(window.mainRouteLine)) {
    map.removeLayer(window.mainRouteLine);
    window.mainRouteLine = null;
  }
  if (window.allStopMarkers) {
    window.allStopMarkers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
  }
  window.allStopMarkers = [];

  updateMainSunAdviceUI();

  const latlngs = [];
  stops.forEach(s => {
    const info = allStopsMap.get(s.stop_id);
    if (!info) return;
    const lat = parseFloat(info.lat), lon = parseFloat(info.long);
    if (!isFinite(lat) || !isFinite(lon)) return;

    const icon = L.divIcon({
      className: "stop-label",
      html: `<div>${s.seq}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    const marker = L.marker([lat, lon], { icon }).addTo(map);
    marker.stopId = s.stop_id;
    marker.seq = parseInt(s.seq);
    marker.bindPopup(`<b>${s.seq}. ${info.name_tc || s.stop_id}</b>`);

    marker.on("click", () => {
      if (currentSheetState === "collapsed") setBottomSheetState("half");
      switchMobileLegTab(1);
      if (mode !== "interchange_pair") onStopClicked(s.stop_id, s.seq);
      else loadEtaDetailForStop(s.stop_id, s.seq);
      setTimeout(() => {
        const targetEl = document.querySelector(`#stopList .stop-item[data-stop-id="${s.stop_id}"][data-seq="${s.seq}"]`);
        if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 220);
    });

    window.allStopMarkers.push(marker);
    latlngs.push([lat, lon]);
  });

  if (latlngs.length > 0) {
    map.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30] });
  }

  if (latlngs.length >= 2) {
    const roadCoords = await fetchActualRoadGeometry(latlngs, "driving");
    if (token === mainRouteRenderToken && roadCoords.length >= 2) {
      if (window.mainRouteLine && map.hasLayer(window.mainRouteLine)) map.removeLayer(window.mainRouteLine);
      window.mainRouteLine = L.polyline(roadCoords, {
        color: "#1565c0", weight: 5, opacity: 0.85, lineJoin: "round"
      }).addTo(map);
    }
  }
}

async function updateFirstRouteFocus(targetStopId) {
  if (!routeStops || routeStops.length === 0) return;
  const token = ++mainRouteRenderToken;
  const stopIndex = routeStops.findIndex(s => s.stop_id === targetStopId);
  if (stopIndex === -1) return;
  const targetSeq = parseInt(routeStops[stopIndex].seq);

  if (window.allStopMarkers) {
    window.allStopMarkers.forEach(m => {
      if (m.seq > targetSeq) { if (map.hasLayer(m)) map.removeLayer(m); }
      else { if (!map.hasLayer(m)) map.addLayer(m); }
    });
  }

  if (window.mainRouteLine && map.hasLayer(window.mainRouteLine)) {
    map.removeLayer(window.mainRouteLine);
    window.mainRouteLine = null;
  }

  const partialLatLngs = routeStops.slice(0, stopIndex + 1).map(s => {
    const info = allStopsMap.get(s.stop_id);
    if (!info) return null;
    const lat = parseFloat(info.lat), lon = parseFloat(info.long);
    return (isFinite(lat) && isFinite(lon)) ? [lat, lon] : null;
  }).filter(Boolean);

  if (partialLatLngs.length >= 2) {
    const roadCoords = await fetchActualRoadGeometry(partialLatLngs, "driving");
    if (token === mainRouteRenderToken && roadCoords.length >= 2) {
      window.mainRouteLine = L.polyline(roadCoords, {
        color: "#1565c0", weight: 5, opacity: 0.85, lineJoin: "round"
      }).addTo(map);
    }
  }
}

async function resetFirstRouteFull() {
  if (!routeStops || routeStops.length === 0) return;
  const token = ++mainRouteRenderToken;

  if (window.allStopMarkers) {
    window.allStopMarkers.forEach(m => { if (!map.hasLayer(m)) map.addLayer(m); });
  }

  if (window.mainRouteLine && map.hasLayer(window.mainRouteLine)) {
    map.removeLayer(window.mainRouteLine);
    window.mainRouteLine = null;
  }

  const fullLatLngs = routeStops.map(s => {
    const info = allStopsMap.get(s.stop_id);
    if (!info) return null;
    const lat = parseFloat(info.lat), lon = parseFloat(info.long);
    return (isFinite(lat) && isFinite(lon)) ? [lat, lon] : null;
  }).filter(Boolean);

  if (fullLatLngs.length >= 2) {
    const roadCoords = await fetchActualRoadGeometry(fullLatLngs, "driving");
    if (token === mainRouteRenderToken && roadCoords.length >= 2) {
      window.mainRouteLine = L.polyline(roadCoords, {
        color: "#1565c0", weight: 5, opacity: 0.85, lineJoin: "round"
      }).addTo(map);
    }
  }
}

async function selectSecondRoute(targetStopId) {
  if (!map || !transferRouteStops || !transferRouteStops.length) return;
  clearSecondRouteVisual();
  const token = ++secondRouteRenderToken;
  updateFirstRouteFocus(transferStopId);
  updateTransferSunAdviceUI();

  const latlngsForSecond = [];
  let foundTransferPoint = false;

  transferRouteStops.forEach(rs => {
    if (rs.stop_id === targetStopId) foundTransferPoint = true;
    if (foundTransferPoint) {
      const info = allStopsMap.get(rs.stop_id);
      if (!info) return;
      const lat = parseFloat(info.lat), lon = parseFloat(info.long);
      if (!isFinite(lat) || !isFinite(lon)) return;

      const icon = L.divIcon({
        className: "stop-label second-route",
        html: `<div>${rs.seq}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });

      const marker = L.marker([lat, lon], { icon }).addTo(map);
      marker.stopId = rs.stop_id;
      marker.seq = rs.seq;
      marker.bindPopup(`<b>${rs.seq}. ${rs.name_tc || rs.stop_id}</b>`);

      marker.on("click", async () => {
        if (currentSheetState === "collapsed") setBottomSheetState("half");
        switchMobileLegTab(2);
        if (!transferCurrentStopId) await selectTransferStop(rs.stop_id, rs.seq);
        else if (rs.stop_id !== transferCurrentStopId || rs.seq != window.transferCurrentSeq) await checkTransferStopEta(rs.stop_id, rs.seq);
        setTimeout(() => {
          const targetEl = document.querySelector(`#transferStopList .stop-item[data-stop-id="${rs.stop_id}"][data-seq="${rs.seq}"]`);
          if (targetEl) targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 220);
      });

      secondRouteMarkers.push(marker);
      latlngsForSecond.push([lat, lon]);
    }
  });

  const firstMarker = window.allStopMarkers.find(m => m.stopId === transferStopId);
  const secondMarker = secondRouteMarkers.find(m => m.stopId === targetStopId);
  if (firstMarker && secondMarker) {
    const walkStart = [firstMarker.getLatLng().lat, firstMarker.getLatLng().lng];
    const walkEnd = [secondMarker.getLatLng().lat, secondMarker.getLatLng().lng];
    fetchActualRoadGeometry([walkStart, walkEnd], "foot").then(footCoords => {
      if (token === secondRouteRenderToken && footCoords.length >= 2) {
        if (transferLine && map.hasLayer(transferLine)) map.removeLayer(transferLine);
        transferLine = L.polyline(footCoords, { color: "#2e7d32", weight: 5, dashArray: "6, 8" }).addTo(map);
      }
    });
  }

  if (latlngsForSecond.length >= 2) {
    const roadCoords = await fetchActualRoadGeometry(latlngsForSecond, "driving");
    if (token === secondRouteRenderToken && roadCoords.length >= 2) {
      const redLine = L.polyline(roadCoords, { color: "#e53935", weight: 5, opacity: 0.9, lineJoin: "round" }).addTo(map);
      secondRouteMarkers.push(redLine);
    }
  }
}

async function showFullSecondRoute() {
  const token = ++secondRouteRenderToken;
  resetFirstRouteFull();
  if (transferLine && map.hasLayer(transferLine)) {
    map.removeLayer(transferLine);
    transferLine = null;
  }
  secondRouteMarkers.forEach(m => { if (map.hasLayer(m)) map.removeLayer(m); });
  secondRouteMarkers = [];

  const latlngsForFullRed = [];
  transferRouteStops.forEach(rs => {
    const info = allStopsMap.get(rs.stop_id);
    if (!info) return;
    const lat = parseFloat(info.lat), lon = parseFloat(info.long);
    if (!isFinite(lat) || !isFinite(lon)) return;

    const icon = L.divIcon({
      className: "stop-label second-route",
      html: `<div>${rs.seq}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });
    const marker = L.marker([lat, lon], { icon }).addTo(map);
    marker.bindPopup(`<b>${rs.seq}. ${rs.name_tc || rs.stop_id}</b>`);
    secondRouteMarkers.push(marker);
    latlngsForFullRed.push([lat, lon]);
  });

  if (latlngsForFullRed.length >= 2) {
    const roadCoords = await fetchActualRoadGeometry(latlngsForFullRed, "driving");
    if (token === secondRouteRenderToken && roadCoords.length >= 2) {
      const redLine = L.polyline(roadCoords, { color: "#e53935", weight: 5, opacity: 0.9, lineJoin: "round" }).addTo(map);
      secondRouteMarkers.push(redLine);
    }
  }
}

function clearSecondRouteVisual() {
  secondRouteRenderToken++;
  secondRouteMarkers.forEach(m => { if (map && map.hasLayer(m)) map.removeLayer(m); });
  secondRouteMarkers = [];
  if (transferLine && map && map.hasLayer(transferLine)) map.removeLayer(transferLine);
  transferLine = null;
  secondTransferStopId = null;
  resetFirstRouteFull();
}

function toggleMapFullscreen() {
  const mapDiv = document.getElementById("map");
  if (!mapDiv) return;
  const isFullscreen = document.fullscreenElement === mapDiv || document.webkitFullscreenElement === mapDiv;
  if (!isFullscreen) {
    if (mapDiv.requestFullscreen) mapDiv.requestFullscreen();
    else if (mapDiv.webkitRequestFullscreen) mapDiv.webkitRequestFullscreen();
  } else {
    if (document.exitFullscreen) document.exitFullscreen();
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  }
}

