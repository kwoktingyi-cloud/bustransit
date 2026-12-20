/* =========================================================================
   Bus Transit — js/eta.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L2631–L2808。
   載入順序 9/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：單線班距 / ETA 摘要（Task 2：可見站先取、併發上限 5、去重、指數退避、隱藏頁面暫停）
   ========================================================================= */
/* ========== 單線班距 / Summary ========== */

// ★ Task 2：ETA 輪詢節流共用工具 ————
// 舊版 loadEtaSummaryForAllStopsNormal 每 30 秒對路線每個站各打一次 ETA API
// （40 個站 ≈ 40 個請求 / 30 秒），無併發上限、無去重、失敗無退避、
// 頁面隱藏都繼續打。宜家改為：
//  1) 只取已揀站＋可見站（scroll 落去先再取，見 bindEtaScrollRefresh）；
//  2) 併發上限 5；3) 同一站去重（公司＋路線＋站＋班次）；
//  4) 全部失敗先指數退避 30s → 60s → 120s（上限）；
//  5) document.hidden 時暫停，返嚟即刻刷新一次。
const ETA_CONCURRENCY = 5;
const ETA_BASE_INTERVAL_MS = 30000;
const ETA_MAX_BACKOFF_MS = 120000;
let etaPollDelayMs = ETA_BASE_INTERVAL_MS; // 由 main / transfer summary timer 用，見 js/core.js、js/transfer.js
let etaSummaryInFlight = false;
function etaPollSucceeded() { etaPollDelayMs = ETA_BASE_INTERVAL_MS; }
function etaPollFailed() { etaPollDelayMs = Math.min(ETA_MAX_BACKOFF_MS, etaPollDelayMs * 2); }
function etaPollingPaused() { return typeof document !== "undefined" && document.hidden; }

// 最多 limit 個並行，結果按原次序返。
async function runWithConcurrency(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const idx = next++;
      try { results[idx] = await tasks[idx](); }
      catch (e) { results[idx] = { _failed: true }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, () => worker()));
  return results;
}

// 搵出車站列表真正嘅 scroll 容器：#stopList / #transferStopList 本身唔會 scroll，
// 真正 scroll 嘅係佢哋嘅父層 #primary-panel / #transfer-search-section
//（CSS 嗰度 overflow-y: auto）。可見範圍同 scroll 監聽都要用呢個容器，
// 唔係用列表本身 — 否則成個列表（成千像素高）都會被當成可見，節流失效。
function getEtaScrollContainer(containerId) {
  const c = document.getElementById(containerId);
  if (!c) return null;
  return c.closest("#primary-panel") || c.closest("#transfer-search-section") || c;
}

// 揀出要取 ETA 嘅站：已揀 / 起點 / 轉車站優先，再加喺 scroll 容器可見範圍
// （上下各加一個畫面緩衝）嘅站。列表未 render 就退返去頭 5 個站。
function getVisibleStopsForEta(containerId, stops, extraStopIds) {
  const picked = new Map();
  const add = (s) => { if (s && s.stop_id && !picked.has(s.stop_id)) picked.set(s.stop_id, s); };
  (extraStopIds || []).forEach(id => {
    if (!id) return;
    const s = (stops || []).find(x => x.stop_id === id);
    if (s) add(s);
  });
  const container = document.getElementById(containerId);
  if (!container) { (stops || []).slice(0, 5).forEach(add); return [...picked.values()]; }
  const scroller = getEtaScrollContainer(containerId) || container;
  const rect = scroller.getBoundingClientRect();
  (stops || []).forEach(s => {
    const el = container.querySelector(`.stop-item[data-stop-id="${s.stop_id}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom >= rect.top - rect.height && r.top <= rect.bottom + rect.height) add(s);
  });
  if (!picked.size) (stops || []).slice(0, 5).forEach(add);
  return [...picked.values()];
}

// 喺車站列表加一次過 scroll 監聽（debounce 250ms），scroll 落去可見範圍
// 變咗就補取嗰啲站嘅 ETA。dataset 旗標防止重複綁定（renderStopList 會重建 DOM，
// 但容器本身唔會重建，所以綁一次就夠）。
function bindEtaScrollRefresh(containerId, refreshFn) {
  const scroller = getEtaScrollContainer(containerId);
  if (!scroller || scroller.dataset.etaScrollBound) return;
  scroller.dataset.etaScrollBound = "1";
  let t = null;
  scroller.addEventListener("scroll", () => {
    clearTimeout(t);
    t = setTimeout(() => { if (!document.hidden) refreshFn(); }, 250);
  }, { passive: true });
}

// 頁面由隱藏變返可見，即刻刷新一次可見站 ETA（唔等下一個 30 秒 tick）。
// 注意：js/notify.js 已經有另一個 visibilitychange 監聽，兩個可以並存。
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (typeof loadEtaSummaryForAllStops === "function" && currentRoute && routeStops.length) {
    loadEtaSummaryForAllStops().catch(() => {});
  }
  if (typeof loadTransferEtaSummaryForAllStops === "function" && transferRoute && transferRouteStops.length) {
    loadTransferEtaSummaryForAllStops().catch(() => {});
  }
});

async function loadEtaSummaryForAllStopsNormal() {
  if (!currentRoute) return;
  if (etaSummaryInFlight) return; // 上一輪未完成，唔好重疊打多輪
  etaSummaryInFlight = true;
  try {
    bindEtaScrollRefresh("stopList", () => loadEtaSummaryForAllStops());
    const company = currentRoute.company || "KMB";
    // ★ Task 2：只取已揀站＋起點／轉車站＋可見站，唔再逐站全取。
    const targets = getVisibleStopsForEta("stopList", routeStops, [currentStopId, originStopId, transferStopId]);
    // 去重：同一站（多個 seq）只打一次
    const seen = new Map();
    for (const s of targets) {
      const k = [company, currentRoute.route, s.stop_id, currentServiceType].join("|");
      if (!seen.has(k)) seen.set(k, s);
    }
    const deduped = [...seen.values()];
    if (!deduped.length) return;
    const results = await runWithConcurrency(deduped.map(s => async () => {
      try {
        const data = await BusAPI.getEta(company, s.stop_id, currentRoute.route, currentServiceType);
        return {
          stop_id: s.stop_id,
          seq: s.seq,
          list: (data.data || []).filter(item => item.eta && !String(item.rmk_tc || "").includes("時段"))
        };
      } catch (e) { return { stop_id: s.stop_id, seq: s.seq, list: [], _failed: true }; }
    }), ETA_CONCURRENCY);
    // 全部失敗先退避；有任何一個成功就重置返 30 秒
    if (results.filter(r => r._failed).length === results.length) etaPollFailed();
    else etaPollSucceeded();
    etaTimesByStop = {};

    for (const result of results) {
      let { stop_id, list } = result;
      if (currentDirectionCode) list = list.filter(item => item.dir === currentDirectionCode);
      // 城巴總站 seq=1 查唔到開出 ETA：用第 2 站推算（見 js/utils.js）
      if (company === "CTB" && parseInt(result.seq, 10) === 1 && !list.length) {
        const nextStop = routeStops.find(s => parseInt(s.seq, 10) === 2);
        const destKey = routeStops.length
          ? String(routeStops[routeStops.length - 1].name_tc || "").replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "").substring(0, 2)
          : "";
        list = await fetchCtbTerminusEstimate(currentRoute.route, nextStop && nextStop.stop_id, currentDirectionCode, destKey);
      }
      const stopEl = document.querySelector(`.stop-item[data-stop-id="${stop_id}"]`);
      if (!stopEl) continue;
      const summarySpan = stopEl.querySelector(".stop-eta-summary");
      if (!summarySpan) continue;

      if (!list.length) {
        summarySpan.textContent = "";
        etaTimesByStop[stop_id] = [];
        continue;
      }

      const times = list.filter(item => item.eta).map(item => new Date(item.eta)).sort((a, b) => a - b);
      etaTimesByStop[stop_id] = times;

      const { minutes, label } = minutesAndLabel(list[0].eta);
      summarySpan.textContent = list[0]._estimated ? `${label}（推算）` : label;
      summarySpan.style.fontWeight = minutes <= 0 ? "bold" : "normal";
      summarySpan.style.color = minutes <= 0 ? "#d32f2f" : grayColorByMinutes(minutes);
    }
  } catch (e) {}
  finally { etaSummaryInFlight = false; }
}

async function loadEtaSummaryForAllStops() {
  if (!originStopId) {
    await loadEtaSummaryForAllStopsNormal();
    return;
  }
  if (!currentRoute || !cumulativeTravelFromOrigin) return;

  let originEta = null;
  try {
    const company = currentRoute.company || "KMB";
    const data = await BusAPI.getEta(company, originStopId, currentRoute.route, currentServiceType);
    let list = (data.data || []).filter(item => item.eta && !String(item.rmk_tc || "").includes("時段"));
    if (currentDirectionCode) list = list.filter(item => item.dir === currentDirectionCode);
    if (list.length > 0 && list[0].eta) originEta = new Date(list[0].eta);
  } catch (e) {}

  const baseDepart = selectedEtaTime || originEta;

  routeStops.forEach(s => {
    const stopEl = document.querySelector(`.stop-item[data-stop-id="${s.stop_id}"]`);
    if (!stopEl) return;
    const summarySpan = stopEl.querySelector(".stop-eta-summary");
    if (!summarySpan) return;

    const info = cumulativeTravelFromOrigin[s.stop_id];
    if (!info || !baseDepart) {
      summarySpan.textContent = "";
      return;
    }

    const travelMin = info.travelMinutes || 0;
    const arrive = new Date(baseDepart.getTime() + travelMin * 60000);
    summarySpan.textContent = `行駛 ${travelMin} 分鐘 (${formatTimeHHMM(arrive)} 到達)`;
    summarySpan.style.fontWeight = "normal";
    summarySpan.style.color = "#555555";
  });
}

async function loadHeadwayInfo() {
  const infoDiv = document.getElementById("headwayInfo");
  if (!infoDiv) return;
  infoDiv.textContent = "計算班距中...";

  if (!currentRoute || !currentDirection || !routeStops || !routeStops.length) {
    infoDiv.textContent = "";
    return;
  }

  try {
    const targetStopInfo = routeStops.find(s => s.stop_id === currentStopId) || routeStops[0];
    const targetStopId = targetStopInfo.stop_id;
    const targetSeq = parseInt(targetStopInfo.seq);

    let combinedEtaList = [];
    const company = currentRoute.company || "KMB";
    const routeName = currentRoute.route;
    const isJointRoute = !isGmbCompany(company) && (/^(N)?[1369]\d{2}[A-Z]?$/i.test(routeName) || ["S1", "R8"].includes(routeName));

    let destKey = (currentRoute.dest_tc || "").substring(0, 2);
    if (routeStops.length > 0) {
      const lastStop = routeStops[routeStops.length - 1];
      const cleanName = lastStop.name_tc.replace(/^[\d\s.\-、]+/, "").replace(/\s+/g, "");
      if (cleanName.length >= 2) destKey = cleanName.substring(0, 2);
    }

    try {
      const mainData = await BusAPI.getEta(company, targetStopId, routeName, currentServiceType);
      let mainList = mainData.data || [];
      if (currentDirectionCode) mainList = mainList.filter(item => item.dir === currentDirectionCode);
      mainList.forEach(item => combinedEtaList.push(item));
    } catch (e) {}

    if (isJointRoute && destKey) {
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
            if ((item.dest_tc || "").includes(destKey)) combinedEtaList.push(item);
          });
        });
      } catch (e) {}
    }

    const times = [];
    const seen = new Set();
    combinedEtaList.forEach(item => {
      const etaStr = String(item.eta || "").trim().toUpperCase();
      const rmkStr = String(item.rmk_tc || "").trim();
      if (!etaStr || etaStr === "N/A" || etaStr === "NULL") return;
      if (rmkStr.includes("時段") || rmkStr.includes("預定班次") || rmkStr === "離開") return;
      const t = new Date(item.eta);
      if (isNaN(t.getTime())) return;
      const key = `${t.getFullYear()}-${t.getMonth()}-${t.getDate()}-${t.getHours()}-${t.getMinutes()}`;
      if (seen.has(key)) return;
      seen.add(key);
      times.push(t);
    });

    times.sort((a, b) => a - b);
    if (times.length < 2) {
      infoDiv.textContent = "班距資料不足。";
      return;
    }

    const diffs = [];
    for (let i = 1; i < times.length; i++) {
      const diffMin = Math.round((times[i] - times[i - 1]) / 60000);
      if (diffMin >= 2 && diffMin <= 60) diffs.push(diffMin);
    }

    if (!diffs.length) {
      infoDiv.textContent = "班距資料不足。";
      return;
    }

    const avg = Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length);
    infoDiv.textContent = `${targetStopInfo ? targetStopInfo.name_tc : "此站"} 大約 ${avg} 分鐘一班車`;
  } catch (e) {
    infoDiv.textContent = "班距資料不足。";
  }
}

