/* =========================================================================
   Bus Transit — js/p2p.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L5864–L7322。
   載入順序 15/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：Part C 注入統一 P2P＋港鐵介面（IIFE）、Part D 香港地點搜尋、Part E 800m 點對點路線搜尋與套用
   ========================================================================= */
/* ---------- Part C：強制重建最新介面樣式與 HTML（解決舊版殘留視窗導致按鈕撳唔到） ---------- */

var P2P_RADIUS_METERS = 800;
var p2pOrigin = null;
var p2pDest = null;
var p2pMapPickTarget = null;
var p2pMarkers = { origin: null, dest: null };
var p2pResults = [];
var p2pSortBy = "best";
var p2pFullRouteDb = null;
var p2pApplyingLock = false;
var p2pModalSheetState = "full";
var p2pIncludeMtr = true;
var p2pPlaceSearchCache = new Map();

function getP2PStopCoord(sInfo) {
  if (!sInfo) return null;
  const lat = sInfo.location ? parseFloat(sInfo.location.lat) : parseFloat(sInfo.lat);
  const lon = sInfo.location ? parseFloat(sInfo.location.lng) : parseFloat(sInfo.lon != null ? sInfo.lon : sInfo.lng);
  if (!isFinite(lat) || !isFinite(lon)) return null;
  return { lat, lon };
}

function getP2PStopNameZh(sInfo, fallback = "") {
  if (!sInfo) return fallback;
  if (typeof sInfo.name === "string" && sInfo.name) return sInfo.name;
  if (sInfo.name && typeof sInfo.name.zh === "string" && sInfo.name.zh) return sInfo.name.zh;
  return fallback;
}

function getP2PStopNameEn(sInfo) {
  if (!sInfo) return "";
  if (typeof sInfo.name_en === "string") return sInfo.name_en;
  if (sInfo.name && typeof sInfo.name.en === "string") return sInfo.name.en;
  return "";
}

function getP2PRouteTextZh(val) {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val.zh === "string") return val.zh;
  return "";
}

async function ensureP2PFullRouteStopDatabase() {
  if (p2pFullRouteDb) return p2pFullRouteDb;
  try {
    const cached = await new Promise(resolve => {
      const req = indexedDB.open("BusFareCacheDB", 1);
      req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
      req.onsuccess = e => {
        const tx = e.target.result.transaction("fares", "readonly");
        const getReq = tx.objectStore("fares").get("hk_fares_v3");
        getReq.onsuccess = () => resolve(getReq.result || null);
        getReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    });
    if (cached && Date.now() - cached.ts < 86400000 && cached.stopList && cached.routeList) {
      p2pFullRouteDb = cached;
      return p2pFullRouteDb;
    }
  } catch (e) {}

  const urls = [
    "https://data.hkbus.app/routeFareList.min.json",
    "https://cdn.jsdelivr.net/gh/hkbus/hk-bus-crawling@gh-pages/routeFareList.min.json"
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      if (json && json.routeList && json.stopList) {
        const dbObj = { ts: Date.now(), routeList: json.routeList, stopList: json.stopList };
        p2pFullRouteDb = dbObj;
        try {
          const req = indexedDB.open("BusFareCacheDB", 1);
          req.onupgradeneeded = e => e.target.result.createObjectStore("fares");
          req.onsuccess = e => {
            const tx = e.target.result.transaction("fares", "readwrite");
            tx.objectStore("fares").put(dbObj, "hk_fares_v3");
          };
        } catch (e) {}
        return p2pFullRouteDb;
      }
    } catch (e) {}
  }
  return null;
}

(function injectUnifiedP2PAndMtrUI() {
  // 先清除任何由舊版 index.html 殘留嘅同名元素，避免舊按鈕 ID 同新版衝突
  ["unified-v7-styles", "p2p-nav-modal", "p2pMapPickBanner", "mtr-sheet", "mtr-dest-modal"].forEach(id => {
    const oldEl = document.getElementById(id);
    if (oldEl) oldEl.remove();
  });

  const style = document.createElement("style");
  style.id = "unified-v7-styles";
  style.textContent = `
    .sun-advice-box {
      padding: 0 !important;
      background: transparent !important;
      border-left: none !important;
    }
    .sun-bus-card {
      display: flex; align-items: center; gap: 10px;
      padding: 7px 10px; border-radius: 10px;
      background: #ffffff; border: 1.5px solid #cbd5e1;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
    }
    .sun-bus-diagram {
      width: 78px; flex-shrink: 0;
      border: 2px solid #334155; border-radius: 10px 10px 6px 6px;
      overflow: hidden; background: #fff;
    }
    .sun-bus-front {
      background: #1e293b; color: #f8fafc;
      font-size: 9.5px; font-weight: 800; text-align: center;
      padding: 2px 0; letter-spacing: 0.5px;
    }
    .sun-bus-body { display: flex; height: 30px; }
    .sun-bus-half {
      flex: 1; display: flex; align-items: center; justify-content: center;
      font-size: 11px; font-weight: 900;
    }
    .sun-bus-half:first-child { border-right: 1px dashed #94a3b8; }
    .sun-bus-half.is-cool { background: #dcfce7; color: #15803d; }
    .sun-bus-half.is-hot { background: #ffedd5; color: #c2410c; }
    .sun-bus-half.is-neutral { background: #f1f5f9; color: #475569; }
    .sun-bus-card.is-calm { background: #f8fafc; border-color: #e2e8f0; box-shadow: none; }
    .sun-bus-info { flex: 1; min-width: 0; }
    .sun-bus-headline { font-size: 14px; font-weight: 900; color: #0f172a; line-height: 1.25; }
    .sun-bus-sub { font-size: 11px; font-weight: 600; color: #64748b; margin-top: 2px; line-height: 1.35; }
    .sun-bus-svg-mini { flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .sun-bus-tap-btn { flex-shrink: 0; font-size: 11.5px; font-weight: 800; color: #0369a1; background: #e0f2fe; border: 1px solid #bae6fd; padding: 4px 9px; border-radius: 999px; white-space: nowrap; }

    /* 非阻塞防曬浮動彈窗（5 秒自動消失 + 進度條 + 可掃走） */
    #sun-floating-popup {
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translate(-50%, -130%);
      width: calc(100vw - 24px);
      max-width: 440px;
      z-index: 9400;
      pointer-events: none;
      opacity: 0;
      transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease;
    }
    #sun-floating-popup.show {
      transform: translate(-50%, 0);
      opacity: 1;
    }
    .sun-fp-card {
      pointer-events: auto;
      position: relative;
      background: rgba(255, 255, 255, 0.98);
      backdrop-filter: blur(12px);
      border: 1.5px solid #cbd5e1;
      border-radius: 16px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.28);
      overflow: hidden;
    }
    .sun-fp-close {
      position: absolute;
      top: 8px;
      right: 8px;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      border: none;
      background: #f1f5f9;
      color: #475569;
      font-size: 13px;
      font-weight: 900;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      margin: 0;
      z-index: 2;
    }
    .sun-fp-body {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 14px 10px;
    }
    .sun-fp-svg-wrap {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sun-fp-text {
      flex: 1;
      min-width: 0;
      padding-right: 18px;
    }
    .sun-fp-tag {
      display: inline-block;
      font-size: 10.5px;
      font-weight: 800;
      color: #0369a1;
      background: #e0f2fe;
      padding: 2px 8px;
      border-radius: 999px;
      margin-bottom: 5px;
    }
    .sun-fp-headline {
      font-size: 15px;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.3;
    }
    .sun-fp-pct-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 7px 0;
    }
    .sun-fp-pct-pill {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
      font-weight: 700;
      padding: 4px 8px;
      border-radius: 7px;
    }
    .sun-fp-pct-pill.is-cool { background: #dcfce7; color: #166534; }
    .sun-fp-pct-pill.is-hot { background: #ffedd5; color: #c2410c; }
    .sun-fp-pct-pill.is-neutral { background: #f1f5f9; color: #475569; }
    .sun-fp-sub {
      font-size: 11px;
      font-weight: 600;
      color: #475569;
      line-height: 1.35;
    }
    .sun-fp-detail {
      font-size: 10.5px;
      color: #64748b;
      margin-top: 3px;
    }
    .sun-fp-progress-track {
      width: 100%;
      height: 4px;
      background: #e2e8f0;
    }
    .sun-fp-progress-bar {
      width: 100%;
      height: 100%;
      background: linear-gradient(90deg, #0ea5e9, #16a34a);
      transform-origin: left center;
      animation: sunFpShrink 5s linear forwards;
    }
    @keyframes sunFpShrink {
      from { transform: scaleX(1); }
      to { transform: scaleX(0); }
    }

    #p2p-nav-modal {
      display: none; position: fixed; left: 0; right: 0; top: 10vh; bottom: 0; height: 90vh;
      z-index: 9200; background: #f8fafc; flex-direction: column; overflow: hidden;
      border-radius: 20px 20px 0 0; box-shadow: 0 -8px 32px rgba(15, 23, 42, 0.35);
      border-top: 1px solid rgba(255,255,255,0.25);
      transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #p2p-nav-modal.active { display: flex; }
    #p2p-nav-modal.p2p-sheet-peek { transform: translateY(48vh); }
    #p2p-nav-modal.p2p-sheet-min { transform: translateY(calc(90vh - 64px)); }
    #p2p-nav-modal.p2p-sheet-peek .p2p-search-panel,
    #p2p-nav-modal.p2p-sheet-min .p2p-search-panel { display: none; }

    .p2p-top-bar {
      background: #0f172a; color: #fff; padding: 8px 14px 10px;
      border-radius: 20px 20px 0 0; cursor: grab; user-select: none; touch-action: none; flex-shrink: 0;
    }
    .p2p-drag-pill { width: 42px; height: 5px; background: #64748b; border-radius: 999px; margin: 0 auto 7px; }
    .p2p-top-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .p2p-top-btns { display: flex; gap: 6px; align-items: center; }
    .btn-p2p-top { padding: 4px 10px; font-size: 12px; font-weight: 700; border-radius: 999px; border: none; margin: 0; cursor: pointer; }
    #btnP2PMapToggle { background: #1e293b; color: #93c5fd; border: 1px solid #334155; }
    #btnCloseP2P { background: #ef4444; color: #fff; }

    .p2p-search-panel { padding: 10px 12px; background: #fff; border-bottom: 1px solid #e2e8f0; flex-shrink: 0; }
    .p2p-input-row { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; position: relative; }
    .p2p-label { font-size: 12.5px; font-weight: 800; width: 42px; flex-shrink: 0; }
    .p2p-input-wrap { flex: 1; position: relative; min-width: 0; }
    .p2p-input { width: 100%; padding: 7px 10px; font-size: 13.5px; border: 1px solid #cbd5e1; border-radius: 8px; outline: none; }
    .p2p-suggest-box {
      display: none; position: absolute; left: 0; right: 0; top: 100%; margin-top: 3px;
      background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; max-height: 240px;
      overflow-y: auto; z-index: 9500; box-shadow: 0 8px 22px rgba(0,0,0,0.18);
    }
    .p2p-suggest-box.open { display: block; }
    .p2p-suggest-item { padding: 8px 10px; font-size: 13px; border-bottom: 1px solid #f1f5f9; cursor: pointer; }
    .p2p-suggest-item:hover { background: #eff6ff; }
    .p2p-mini-btn { padding: 6px 8px; font-size: 11.5px; font-weight: 700; border-radius: 8px; margin: 0; flex-shrink: 0; }
    .p2p-go-btn {
      width: 100%; padding: 9px; font-size: 14px; font-weight: 800; border-radius: 10px;
      background: #1565c0; color: #fff; border: none; margin: 2px 0 0; cursor: pointer;
    }

    .p2p-sort-bar {
      display: flex; align-items: center; gap: 5px; padding: 7px 10px;
      background: #f1f5f9; border-bottom: 1px solid #e2e8f0; overflow-x: auto; flex-shrink: 0;
    }
    .p2p-sort-btn {
      padding: 4px 10px; font-size: 12px; font-weight: 700; border-radius: 999px;
      border: 1px solid #cbd5e1; background: #fff; color: #475569; margin: 0; flex-shrink: 0;
    }
    .p2p-sort-btn.active { background: #1565c0; color: #fff; border-color: #1565c0; }
    #p2pMtrToggleBtn {
      padding: 4px 10px; font-size: 12px; border-radius: 999px; margin: 0 0 0 auto;
      font-weight: 800; border: 1px solid #fda4af; background: #be123c; color: #ffffff; cursor: pointer; flex-shrink: 0;
    }
    #p2pMtrToggleBtn.mtr-off { background: #f1f5f9; color: #64748b; border-color: #cbd5e1; }

    #p2pStatusBar { padding: 6px 12px; font-size: 12px; font-weight: 700; color: #475569; background: #fffbeb; border-bottom: 1px solid #fde68a; flex-shrink: 0; }
    .p2p-table-wrap { flex: 1; min-height: 0; overflow: auto; background: #fff; padding-bottom: 40px; }
    .p2p-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .p2p-table th {
      position: sticky; top: 0; background: #f8fafc; color: #334155; font-weight: 800;
      padding: 8px 6px; border-bottom: 2px solid #cbd5e1; text-align: left; z-index: 10; font-size: 11.5px;
    }
    .p2p-table td { padding: 9px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .p2p-row { cursor: pointer; transition: background 0.12s; }
    .p2p-row:hover { background: #eff6ff; }
    .p2p-row.p2p-row-no-eta { opacity: 0.45; filter: grayscale(0.9); background: #f8fafc; }
    .p2p-here-tag {
      display: inline-block; font-size: 10px; font-weight: 800; color: #15803d;
      background: #dcfce7; border: 1px solid #86efac; border-radius: 4px; padding: 0 4px; margin-left: 3px;
    }
    /* ★ P2P 時間線卡片：分段橫條（闊度按分鐘比例）＋逐段時間線 */
    .p2p-results-wrap { flex: 1; min-height: 0; overflow: auto; background: #f8fafc; padding: 10px 10px 40px; }
    .p2p-result-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 12px; margin-bottom: 12px; cursor: pointer; box-shadow: 0 1px 4px rgba(15,23,42,0.06); }
    .p2p-result-card:hover { background: #eff6ff; border-color: #93c5fd; }
    .p2p-result-card.p2p-row-no-eta { opacity: 0.6; }
    .p2p-card-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .p2p-card-total { font-size: 18px; font-weight: 900; color: #0f172a; }
    .p2p-card-fare { font-size: 14px; font-weight: 900; color: #0f766e; margin-left: auto; }
    .p2p-card-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
    /* ★ 時間線列：橫條佔滿闊度，右端係預計到達時間（卡頭右上角係價錢） */
    .p2p-timeline-row { display: flex; align-items: center; gap: 8px; margin: 10px 0 4px; }
    .p2p-timeline-bar { flex: 1; min-width: 0; display: flex; height: 24px; border-radius: 999px; overflow: hidden; background: #e2e8f0; }
    .p2p-timeline-arrive { flex-shrink: 0; font-size: 13px; font-weight: 900; color: #1565c0; white-space: nowrap; text-align: right; line-height: 1.15; }
    .p2p-timeline-arrive .arrive-sub { display: block; font-size: 10.5px; font-weight: 700; color: #64748b; }
    /* ★ 段標籤列：每段永遠顯示（唔理橫條入面夠唔夠位寫字），步行段唔會再空白 */
    .p2p-leg-strip { display: flex; flex-wrap: wrap; gap: 3px 6px; align-items: center; font-size: 11.5px; font-weight: 700; color: #475569; margin-top: 6px; }
    .p2p-leg-chip { background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
    .p2p-leg-chip.is-walk { background: #f8fafc; }
    .p2p-leg-sep { color: #94a3b8; font-weight: 900; }
    .p2p-timeline-seg { display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 800; color: #fff; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding: 0 4px; }
    .p2p-timeline-seg.is-walk { color: #475569; }
    .p2p-leg-list { list-style: none; margin: 8px 0 0; padding: 0; }
    /* ★ P2P 卡片預設收起詳情：淨係留卡頭＋分段橫條，撳「詳情」／橫條先展開 */
    .p2p-details-toggle { display: block; width: 100%; min-height: 36px; margin-top: 6px; padding: 6px 10px; font-size: 12.5px; font-weight: 800; color: #1565c0; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 999px; cursor: pointer; }
    .p2p-leg-details[hidden] { display: none; }
    .p2p-leg { display: flex; gap: 8px; padding: 6px 0; border-bottom: 1px dashed #f1f5f9; font-size: 12.5px; }
    .p2p-leg:last-child { border-bottom: none; }
    .p2p-leg-dot { flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 900; color: #fff; margin-top: 1px; }
    .p2p-leg-main { flex: 1; min-width: 0; }
    .p2p-leg-title { font-weight: 800; color: #0f172a; }
    .p2p-leg-sub { color: #64748b; margin-top: 1px; }
    .p2p-leg-min { flex-shrink: 0; font-weight: 800; color: #0f172a; white-space: nowrap; }
    @media (max-width: 767px) { .p2p-desktop-only { display: none !important; } }

    #p2pMapPickBanner {
      display: none; position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
      z-index: 9600; background: #0f172a; color: #fff; padding: 9px 16px; border-radius: 999px;
      font-size: 13px; font-weight: 700; box-shadow: 0 6px 20px rgba(0,0,0,0.35); align-items: center; gap: 10px;
    }
    #p2pMapPickBanner.active { display: flex; }

    #mtr-sheet {
      position: fixed; left: 0; right: 0; bottom: 0; height: 90vh; max-height: 90vh;
      background: rgba(255, 255, 255, 0.98); backdrop-filter: blur(12px);
      border-radius: 20px 20px 0 0; box-shadow: 0 -8px 30px rgba(15, 23, 42, 0.22);
      border: 1px solid rgba(190, 18, 60, 0.25); display: flex; flex-direction: column; z-index: 998;
      transform: translateY(var(--mtr-behind-y, calc(100% - 122px)));
      transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.25s ease; will-change: transform;
    }
    #mtr-sheet.mtr-dragging { transition: none !important; }
    #mtr-sheet.mtr-active { z-index: 1005; border-color: #cbd5e1; box-shadow: 0 -10px 36px rgba(15, 23, 42, 0.28); }
    #mtr-sheet.mtr-state-behind { transform: translateY(var(--mtr-behind-y, calc(100% - 122px))); }
    #mtr-sheet.mtr-state-peek { transform: translateY(54%); }
    #mtr-sheet.mtr-state-half { transform: translateY(22%); }
    #mtr-sheet.mtr-state-full { transform: translateY(0%); }

    #mtr-sheet-header {
      padding: 7px 16px 10px; cursor: grab; user-select: none; touch-action: none;
      border-radius: 20px 20px 0 0; flex-shrink: 0;
      background: linear-gradient(90deg, #881337, #be123c); color: #ffffff;
      border-bottom: 1px solid rgba(255,255,255,0.15);
    }
    #mtr-sheet.mtr-active #mtr-sheet-header { background: #ffffff; color: #0f172a; border-bottom: 1px solid #e2e8f0; }
    #mtr-sheet .mtr-pill { width: 44px; height: 5px; background: rgba(255,255,255,0.55); border-radius: 999px; margin: 0 auto 6px; }
    #mtr-sheet.mtr-active .mtr-pill { background: #cbd5e1; }
    .mtr-header-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .mtr-header-brand { display: flex; align-items: center; gap: 8px; font-size: 14.5px; font-weight: 800; min-width: 0; }
    #mtr-sheet.mtr-active .mtr-header-brand { color: #9f1239; }
    .mtr-header-hint {
      font-size: 11.5px; font-weight: 700; padding: 2px 9px; border-radius: 999px;
      background: rgba(255,255,255,0.2); color: #fff1f2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    #mtr-sheet.mtr-active .mtr-header-hint { background: #ffe4e6; color: #be123c; }
    .mtr-header-btns { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .btn-mtr-sheet-ctrl {
      padding: 4px 10px; font-size: 12px; font-weight: 800; border-radius: 999px;
      border: none; margin: 0; cursor: pointer; background: rgba(255,255,255,0.22); color: #ffffff;
    }
    #mtr-sheet.mtr-active .btn-mtr-sheet-ctrl { background: #ffe4e6; color: #be123c; }
    #btnMtrHideToBack { display: none; background: #f1f5f9; color: #475569; }
    #mtr-sheet.mtr-active #btnMtrHideToBack { display: inline-block; }

    @media (min-width: 768px) {
      #mtr-sheet {
        left: auto; right: 556px; width: calc(100vw - 572px); min-width: 400px; max-width: 820px; z-index: 1001;
      }
      #mtr-sheet.mtr-state-behind { transform: translateY(calc(100% - 76px)) !important; }
      #mtr-sheet.mtr-active { z-index: 1005; width: min(820px, calc(100vw - 572px)); }
    }

    #mtr-sheet-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 14px 55vh; background: #f8fafc; }
    .mtr-station-picker-wrap { position: relative; display: flex; align-items: stretch; gap: 8px; }
    #mtrStationColorBtn {
      flex: 1; min-width: 0; padding: 9px 14px; border-radius: 12px; border: 2px solid rgba(255,255,255,0.85);
      color: #ffffff; font-size: 16px; font-weight: 900; display: flex; align-items: center; justify-content: space-between;
      gap: 8px; cursor: pointer; margin: 0; box-shadow: 0 3px 10px rgba(15, 23, 42, 0.16); text-shadow: 0 1px 3px rgba(0,0,0,0.45);
    }
    .mtr-sta-btn-dist { font-size: 12px; font-weight: 800; background: rgba(0,0,0,0.28); padding: 2px 8px; border-radius: 999px; }
    .btn-mtr-nearest {
      flex-shrink: 0; padding: 0 12px; font-size: 12.5px; font-weight: 800; border-radius: 12px;
      background: #ffffff; color: #be123c; border: 1px solid #fda4af; margin: 0;
    }
    #mtrColorDropdownPanel {
      display: none; margin-top: 8px; background: #ffffff; border: 1px solid #cbd5e1;
      border-radius: 14px; padding: 10px; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18); max-height: 48vh; overflow-y: auto;
    }
    #mtrColorDropdownPanel.open { display: block; }
    #mtrStaFilterInput { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 13.5px; margin-bottom: 8px; outline: none; }
    .mtr-color-sta-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(108px, 1fr)); gap: 6px; }
    .mtr-color-sta-item {
      padding: 8px 8px; border-radius: 9px; border: none; color: #ffffff; font-size: 13.5px; font-weight: 900;
      text-align: center; cursor: pointer; margin: 0; text-shadow: 0 1px 3px rgba(0,0,0,0.5);
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    }
    .mtr-color-sta-item.selected-sta { outline: 3px solid #0f172a; outline-offset: 1px; }
    .mtr-color-sta-sub { font-size: 10.5px; font-weight: 700; background: rgba(0,0,0,0.28); padding: 1px 6px; border-radius: 999px; }
    .mtr-line-color-divider { height: 4px; border-radius: 999px; margin: 10px 0 6px; }

    #mtrWalkInfoBox { margin-top: 8px; padding: 7px 12px; background: #f3e8ff; color: #6b21a8; border-left: 3px solid #9333ea; border-radius: 8px; font-size: 12px; font-weight: 700; }
    #mtrWalkInfoBox:empty { display: none; }
    #mtrSwipeChips { display: flex; align-items: center; gap: 6px; overflow-x: auto; padding: 8px 2px 4px; scrollbar-width: none; }
    #mtrSwipeChips::-webkit-scrollbar { display: none; }
    .mtr-dir-chip { flex-shrink: 0; padding: 4px 11px; border-radius: 999px; font-size: 12px; font-weight: 800; border: none; background: #e2e8f0; color: #475569; cursor: pointer; margin: 0; }
    .mtr-dir-chip.active { color: #ffffff; box-shadow: 0 2px 6px rgba(0,0,0,0.2); }
    .mtr-swipe-hint { font-size: 11px; color: #64748b; text-align: center; margin: 2px 0 6px; font-weight: 600; }
    @media (min-width: 768px) {
      #mtrSwipeChips, .mtr-swipe-hint { display: none !important; }
      #mtrCardsContainer { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; margin-top: 10px; }
    }
    #mtrCardsContainer { margin-top: 4px; touch-action: pan-y; }
    .mtr-dir-card { background: #ffffff; border-radius: 14px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 3px 10px rgba(15, 23, 42, 0.06); }
    /* ★ UI 改善：手機版港鐵卡全部垂直堆疊，唔再一次一張（mobile-hidden 已停用） */
    .mtr-dir-card { margin-bottom: 10px; }
    .mtr-card-header-btn { display: block; width: 100%; text-align: left; border: none; padding: 12px 14px; color: #ffffff; cursor: pointer; margin: 0; border-radius: 0; }
    .mtr-card-fare-hint { font-size: 12px; font-weight: 700; opacity: 0.95; margin-top: 2px; }
    .mtr-line-filter-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
    .mtr-line-filter-chip { min-height: 36px; padding: 6px 12px; font-size: 12px; font-weight: 800; border-radius: 999px; border: 2px solid #cbd5e1; background: #fff; color: #475569; margin: 0; cursor: pointer; }
    .mtr-line-filter-chip.active { background: #0f172a; color: #fff; border-color: #0f172a; }
    .mtr-dest-en-sub { display: block; font-size: 11px; font-weight: 600; opacity: 0.9; }
    .mtr-dest-fare-sub { display: block; font-size: 11.5px; font-weight: 800; background: rgba(0,0,0,0.28); border-radius: 6px; padding: 1px 6px; margin-top: 3px; }
    .mtr-color-sta-item, .mtr-dest-sta-btn { min-height: 44px; }
    .mtr-dir-chip { min-height: 36px; }
    .btn-mtr-sheet-ctrl, .btn-mtr-nearest { min-height: 36px; }
    /* ★ UI 改善：P2P 確認框 */
    #p2pConfirmBox { margin: 10px 12px 0; padding: 12px; background: #eff6ff; border: 2px solid #1565c0; border-radius: 12px; font-size: 13px; }
    #p2pConfirmBox .p2p-confirm-title { font-size: 14px; font-weight: 900; color: #0f172a; margin-bottom: 6px; }
    #p2pConfirmBox .p2p-confirm-line { font-size: 12.5px; color: #334155; margin: 2px 0; }
    #p2pConfirmBox .p2p-confirm-btns { display: flex; gap: 8px; margin-top: 10px; }
    #p2pConfirmBox .p2p-confirm-apply { flex: 1; min-height: 44px; font-size: 14px; font-weight: 800; background: #1565c0; color: #fff; border: none; border-radius: 10px; margin: 0; }
    #p2pConfirmBox .p2p-confirm-cancel { min-height: 44px; font-size: 13px; font-weight: 700; border-radius: 10px; margin: 0; }
    .mtr-card-header { padding: 12px 14px; color: #ffffff; display: flex; flex-direction: column; gap: 3px; }
    .mtr-card-line-row { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 800; }
    .mtr-line-pill { background: rgba(0,0,0,0.22); padding: 2px 8px; border-radius: 999px; }
    .mtr-card-big-dest { font-size: 21px; font-weight: 900; line-height: 1.25; }
    .mtr-train-list { padding: 6px 10px; }
    .mtr-train-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 4px; border-bottom: 1px dashed #e2e8f0; }
    .mtr-train-row:last-child { border-bottom: none; }
    .mtr-train-row.tracked { background: #dbeafe; border-radius: 8px; padding: 9px 8px; }
    .mtr-train-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .mtr-seq-circle { width: 22px; height: 22px; border-radius: 50%; background: #f1f5f9; color: #334155; font-size: 11.5px; font-weight: 800; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .mtr-train-dest-tag { font-size: 14.5px; font-weight: 800; color: #0f172a; }
    .mtr-train-dest-tag.branch-a { padding: 2px 8px; border-radius: 6px; background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
    .mtr-train-dest-tag.branch-b { padding: 2px 8px; border-radius: 6px; background: #dcfce7; color: #15803d; border: 1px solid #86efac; }
    .mtr-train-dest-tag.branch-short { padding: 2px 8px; border-radius: 6px; background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
    .mtr-plat-badge { font-size: 11px; font-weight: 700; color: #475569; background: #f1f5f9; border: 1px solid #cbd5e1; padding: 1px 6px; border-radius: 5px; flex-shrink: 0; }
    .mtr-train-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .mtr-eta-text { text-align: right; font-size: 14px; font-weight: 800; color: #1565c0; }
    .mtr-eta-text.imminent { color: #d32f2f; }
    .mtr-eta-hhmm { display: block; font-size: 11px; font-weight: 600; color: #64748b; }

    #mtr-dest-modal {
      display: none; position: fixed; inset: 0; z-index: 9800; background: rgba(15, 23, 42, 0.6);
      backdrop-filter: blur(4px); align-items: center; justify-content: center; padding: 16px;
    }
    #mtr-dest-modal.active { display: flex; }
    .mtr-dest-dialog { width: 100%; max-width: 480px; max-height: 82vh; background: #ffffff; border-radius: 16px; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 12px 36px rgba(0,0,0,0.35); }
    .mtr-dest-header { padding: 12px 14px; background: #0f172a; color: #ffffff; display: flex; justify-content: space-between; align-items: center; }
    .mtr-dest-search { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; }
    #mtrDestSearchInput { width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-size: 14px; outline: none; }
    #mtrDestStationList { flex: 1; overflow-y: auto; padding: 10px 12px; }
    .mtr-dest-color-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 6px; margin-bottom: 10px; }
    .mtr-dest-sta-btn { padding: 8px 6px; font-size: 13px; font-weight: 900; border-radius: 8px; border: none; color: #ffffff; text-shadow: 0 1px 2px rgba(0,0,0,0.45); margin: 0; cursor: pointer; text-align: center; }
  `;
  document.head.appendChild(style);

  const headerBar = document.querySelector("#step1-section .route-header-bar");
  let btnOpen = document.getElementById("btnOpenP2PNav");
  if (!btnOpen && headerBar) {
    btnOpen = document.createElement("button");
    btnOpen.type = "button";
    btnOpen.id = "btnOpenP2PNav";
    btnOpen.style.cssText = "padding:5px 11px;font-size:12.5px;font-weight:800;border-radius:999px;background:#1565c0;color:#fff;border:none;margin:0;cursor:pointer;flex-shrink:0;";
    btnOpen.textContent = "🧭 點對點導航";
    headerBar.appendChild(btnOpen);
  }

  document.querySelectorAll("button").forEach(b => {
    if (b.id === "btnOpenP2PNav" || (b.textContent && b.textContent.includes("導航") && !b.id.startsWith("btnP2P"))) {
      b.onclick = (e) => { e.stopPropagation(); openP2PModal(); };
    }
  });

  const p2pModal = document.createElement("div");
  p2pModal.id = "p2p-nav-modal";
  p2pModal.innerHTML = `
    <div class="p2p-top-bar" id="p2pDragHeader">
      <div class="p2p-drag-pill"></div>
      <div class="p2p-top-row">
        <strong style="font-size:15px;">🧭 800m 點對點直達導航（巴士/小巴/港鐵）</strong>
        <div class="p2p-top-btns">
          <button type="button" class="btn-p2p-top" id="btnP2PMapToggle">🗺️ 睇地圖 ▼</button>
          <button type="button" class="btn-p2p-top" id="btnCloseP2P">✕ 關閉</button>
        </div>
      </div>
    </div>
    <div class="p2p-search-panel">
      <div class="p2p-input-row">
        <span class="p2p-label" style="color:#15803d;">🟢 出發</span>
        <div class="p2p-input-wrap">
          <input type="text" class="p2p-input" id="p2pOriginInput" placeholder="輸入屋苑、巴士站、地標或港鐵站..." autocomplete="off" />
          <div class="p2p-suggest-box" id="p2pOriginSuggest"></div>
        </div>
        <button type="button" class="p2p-mini-btn" id="btnP2PUseGps">📍 現時</button>
        <button type="button" class="p2p-mini-btn" id="btnP2PPickOrig">🗺️ 篤點</button>
      </div>
      <div class="p2p-input-row">
        <span class="p2p-label" style="color:#b91c1c;">🔴 終點</span>
        <div class="p2p-input-wrap">
          <input type="text" class="p2p-input" id="p2pDestInput" placeholder="輸入目的地（如：愉田苑、第一城、旺角）..." autocomplete="off" />
          <div class="p2p-suggest-box" id="p2pDestSuggest"></div>
        </div>
        <button type="button" class="p2p-mini-btn" id="btnP2PSwap">⇅ 對調</button>
        <button type="button" class="p2p-mini-btn" id="btnP2PPickDest">🗺️ 篤點</button>
      </div>
      <button type="button" class="p2p-go-btn" id="btnP2PSearchGo">🔍 搜尋 800m 內直達巴士 / 小巴 / 港鐵</button>
    </div>
    <div class="p2p-sort-bar">
      <button type="button" class="p2p-sort-btn active" data-sort="best">🌟 最佳選擇</button>
      <button type="button" class="p2p-sort-btn" data-sort="arrive">🏁 到達時間</button>
      <button type="button" class="p2p-sort-btn" data-sort="fare">💰 價錢</button>
      <button type="button" class="p2p-sort-btn" data-sort="board">🚌 上車時間</button>
      <button type="button" class="p2p-sort-btn" data-sort="walk">🚶 步行</button>
      <button type="button" id="p2pMtrToggleBtn">🚇 港鐵：開</button>
    </div>
    <div id="p2pStatusBar">請設定出發地及目的地，然後撳「搜尋」。</div>
    <!-- 結果：每條結果一張卡，卡頭＋分段時間線橫條；逐段詳情預設收起，撳「詳情」／橫條先展開 -->
    <div class="p2p-results-wrap" id="p2pResultsBody">
      <div style="padding:24px;text-align:center;color:#64748b;">請選擇目的地後撳「搜尋路線」。</div>
    </div>
  `;
  document.body.appendChild(p2pModal);

  const pickBanner = document.createElement("div");
  pickBanner.id = "p2pMapPickBanner";
  pickBanner.innerHTML = `<span id="p2pMapPickText">請喺地圖撳一下揀選位置</span><button type="button" id="btnCancelMapPick" style="padding:3px 9px;font-size:12px;border-radius:999px;background:#ef4444;color:#fff;border:none;margin:0;">取消</button>`;
  document.body.appendChild(pickBanner);

  const mtrSheet = document.createElement("div");
  mtrSheet.id = "mtr-sheet";
  mtrSheet.className = "mtr-state-behind";
  mtrSheet.innerHTML = `
    <div id="mtr-sheet-header">
      <div class="mtr-pill"></div>
      <div class="mtr-header-row">
        <div class="mtr-header-brand">
          <span>🚇 港鐵實時到站</span>
          <span class="mtr-header-hint" id="mtrSheetHint">向上拉查看港鐵</span>
        </div>
        <div class="mtr-header-btns">
          <button type="button" class="btn-mtr-sheet-ctrl" id="btnMtrSheetStep">拉起 ▲</button>
          <button type="button" class="btn-mtr-sheet-ctrl" id="btnMtrHideToBack">收返後面 ▼</button>
        </div>
      </div>
    </div>
    <div id="mtr-sheet-body">
      <div class="mtr-station-picker-wrap">
        <button type="button" id="mtrStationColorBtn">
          <span id="mtrStationBtnLabel">揀選港鐵站</span>
          <span class="mtr-sta-btn-dist" id="mtrStationBtnDist">▼</span>
        </button>
        <button type="button" class="btn-mtr-nearest" id="btnMtrNearest">📍 最近站</button>
      </div>
      <div id="mtrColorDropdownPanel">
        <input type="text" id="mtrStaFilterInput" placeholder="輸入港鐵站名快速搜尋..." />
        <div id="mtrColorStaListInner"></div>
      </div>
      <div id="mtrWalkInfoBox"></div>
      <div id="mtrSwipeChips"></div>
      <div class="mtr-swipe-hint" id="mtrSwipeHint">👈 左右滑動更換方向及線路 👉</div>
      <div id="mtrCardsContainer"></div>
    </div>
  `;
  document.body.appendChild(mtrSheet);

  const destModal = document.createElement("div");
  destModal.id = "mtr-dest-modal";
  destModal.innerHTML = `
    <div class="mtr-dest-dialog">
      <div class="mtr-dest-header">
        <strong id="mtrDestModalTitle" style="font-size:15px;">🚇 你想去邊個港鐵站？</strong>
        <button type="button" id="btnCloseMtrDestModal" style="background:transparent;border:none;color:#cbd5e1;font-size:18px;padding:0 4px;margin:0;">✕</button>
      </div>
      <div class="mtr-dest-search">
        <input type="text" id="mtrDestSearchInput" placeholder="輸入港鐵站名篩選（例如：第一城、金鐘、羅湖）..." />
      </div>
      <div id="mtrDestStationList"></div>
    </div>
  `;
  document.body.appendChild(destModal);
})();


/* ---------- Part D：香港地點搜尋（0ms 本地巴士/小巴/港鐵分開配額 + 政府新域名 www.als.gov.hk） ---------- */

function setP2PModalSheetState(st) {
  const modal = document.getElementById("p2p-nav-modal");
  const btn = document.getElementById("btnP2PMapToggle");
  if (!modal) return;
  p2pModalSheetState = st;
  modal.classList.remove("p2p-sheet-peek", "p2p-sheet-min");
  if (st === "peek") modal.classList.add("p2p-sheet-peek");
  else if (st === "min") modal.classList.add("p2p-sheet-min");
  if (btn) btn.textContent = st === "full" ? "🗺️ 睇地圖 ▼" : "🔼 展開列表";
  focusP2PPinsInExposedMap();
}

function focusP2PPinsInExposedMap() {
  if (!map) return;
  const pts = [];
  if (p2pOrigin) pts.push([p2pOrigin.lat, p2pOrigin.lon]);
  if (p2pDest) pts.push([p2pDest.lat, p2pDest.lon]);
  if (!pts.length) return;
  const bottomPad = p2pModalSheetState === "full"
    ? Math.round(window.innerHeight * 0.88)
    : p2pModalSheetState === "peek"
      ? Math.round(window.innerHeight * 0.44)
      : 90;
  if (pts.length === 1) map.setView(pts[0], 15);
  else map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: L.point(30, 20), paddingBottomRight: L.point(30, bottomPad), maxZoom: 15 });
}

function updateP2PMarkersOnMap() {
  if (!map) return;
  ["origin", "dest"].forEach(k => {
    if (p2pMarkers[k] && map.hasLayer(p2pMarkers[k])) { map.removeLayer(p2pMarkers[k]); p2pMarkers[k] = null; }
  });
  if (p2pOrigin) {
    const ic = L.divIcon({
      className: "",
      html: `<div style="background:#16a34a;color:#fff;font-weight:900;font-size:12px;padding:3px 8px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);white-space:nowrap;">🟢 起：${p2pOrigin.name}</div>`,
      iconSize: L.point(90, 26), iconAnchor: L.point(45, 13)
    });
    p2pMarkers.origin = L.marker([p2pOrigin.lat, p2pOrigin.lon], { icon: ic, zIndexOffset: 2600 }).addTo(map);
  }
  if (p2pDest) {
    const ic = L.divIcon({
      className: "",
      html: `<div style="background:#dc2626;color:#fff;font-weight:900;font-size:12px;padding:3px 8px;border-radius:999px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.4);white-space:nowrap;">🔴 終：${p2pDest.name}</div>`,
      iconSize: L.point(90, 26), iconAnchor: L.point(45, 13)
    });
    p2pMarkers.dest = L.marker([p2pDest.lat, p2pDest.lon], { icon: ic, zIndexOffset: 2600 }).addTo(map);
  }
  focusP2PPinsInExposedMap();
}

function openP2PModal() {
  const modal = document.getElementById("p2p-nav-modal");
  if (!modal) return;
  modal.classList.add("active");
  setP2PModalSheetState("full");
  ensureP2PFullRouteStopDatabase();

  const origInp = document.getElementById("p2pOriginInput");
  if (!p2pOrigin && userLat != null && userLon != null) {
    p2pOrigin = { lat: userLat, lon: userLon, name: "現時位置" };
    if (origInp) origInp.value = "📍 現時位置";
    updateP2PMarkersOnMap();
  } else if (!p2pOrigin) {
    requestSmartGeolocation(pos => {
      if (!p2pOrigin) {
        p2pOrigin = { lat: pos.coords.latitude, lon: pos.coords.longitude, name: "現時位置" };
        if (origInp) origInp.value = "📍 現時位置";
        updateP2PMarkersOnMap();
      }
    });
  } else {
    updateP2PMarkersOnMap();
  }
}

function closeP2PModal() {
  const modal = document.getElementById("p2p-nav-modal");
  if (modal) modal.classList.remove("active");
  p2pMapPickTarget = null;
  const banner = document.getElementById("p2pMapPickBanner");
  if (banner) banner.classList.remove("active");
  ["origin", "dest"].forEach(k => {
    if (p2pMarkers[k] && map && map.hasLayer(p2pMarkers[k])) { map.removeLayer(p2pMarkers[k]); p2pMarkers[k] = null; }
  });
}

// 同時檢索港鐵站（最多 3 個）＋ 全港巴士/小巴站（最多 7 個），確保巴士站一定會顯示
function searchLocalHkStopsAndMtr(kw) {
  const kwLower = kw.toLowerCase();
  const mtrHits = [];
  const busHits = [];
  const seenMtr = new Set();
  const seenBus = new Set();

  Object.values(MTR_STATIONS).forEach(st => {
    if (st.tc.includes(kw) || st.en.toLowerCase().includes(kwLower)) {
      if (!seenMtr.has(st.tc)) {
        seenMtr.add(st.tc);
        const rank = st.tc === kw ? 0 : st.tc.startsWith(kw) ? 1 : 2;
        mtrHits.push({ name: `港鐵${st.tc}站`, address: "🚇 港鐵站", lat: st.lat, lon: st.lon, rank });
      }
    }
  });

  const addStopCandidate = (zhRaw, enRaw, lat, lon) => {
    const zh = stripBracketCode(zhRaw || "");
    const en = enRaw || "";
    if (!zh || !isFinite(lat) || !isFinite(lon)) return;
    if (zh.includes(kw) || en.toLowerCase().includes(kwLower)) {
      const key = `${zh}_${lat.toFixed(2)}_${lon.toFixed(2)}`;
      if (seenBus.has(key)) return;
      seenBus.add(key);
      const rank = zh === kw ? 0 : zh.startsWith(kw) ? 1 : 2;
      busHits.push({ name: zh, address: "🚏 巴士 / 小巴站", lat, lon, rank });
    }
  };

  if (p2pFullRouteDb && p2pFullRouteDb.stopList) {
    for (const sInfo of Object.values(p2pFullRouteDb.stopList)) {
      const coord = getP2PStopCoord(sInfo);
      if (coord) {
        addStopCandidate(getP2PStopNameZh(sInfo), getP2PStopNameEn(sInfo), coord.lat, coord.lon);
      }
    }
  }
  if (allStopsMap && allStopsMap.size > 0) {
    allStopsMap.forEach(s => addStopCandidate(s.name_tc, s.name_en, parseFloat(s.lat), parseFloat(s.long)));
  }

  mtrHits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length);
  busHits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length);

  return [...mtrHits.slice(0, 3), ...busHits.slice(0, 7)];
}

// 香港政府數字辦官方地址查詢 API 新域名（www.als.gov.hk）
async function searchHkGovOfficialAddress(kw, abortSignal) {
  if (p2pPlaceSearchCache.has(kw)) return p2pPlaceSearchCache.get(kw);
  const out = [];
  try {
    const res = await fetch(
      `https://www.als.gov.hk/lookup?q=${encodeURIComponent(kw)}&n=8`,
      { headers: { "Accept": "application/json", "Accept-Language": "zh-Hant,en" }, signal: abortSignal }
    );
    if (res.ok) {
      const data = await res.json();
      const suggested = (data && data.SuggestedAddress) ? data.SuggestedAddress : [];
      const arr = Array.isArray(suggested) ? suggested : [suggested];
      const seen = new Set();

      arr.forEach(item => {
        const prem = item && item.Address && item.Address.PremisesAddress;
        if (!prem) return;
        const geoRaw = prem.GeospatialInformation;
        const geo = Array.isArray(geoRaw) ? geoRaw[0] : geoRaw;
        const lat = geo ? parseFloat(geo.Latitude) : NaN;
        const lon = geo ? parseFloat(geo.Longitude) : NaN;
        if (!isFinite(lat) || !isFinite(lon)) return;

        const chi = prem.ChiPremisesAddress || {};
        const eng = prem.EngPremisesAddress || {};
        const estateName = (chi.ChiEstate && chi.ChiEstate.EstateName) || "";
        const bldgName = chi.BuildingName || "";
        const streetObj = chi.ChiStreet || {};
        const streetStr = `${streetObj.StreetName || ""}${streetObj.BuildingNoFrom ? streetObj.BuildingNoFrom + "號" : ""}`;
        const engName = eng.BuildingName || (eng.EngEstate && eng.EngEstate.EstateName) || "";

        const title = (estateName && bldgName ? `${estateName} ${bldgName}` : (bldgName || estateName || streetStr || engName || kw)).trim();
        const sub = [chi.Region || "", estateName && streetStr ? streetStr : (engName || "")].filter(Boolean).join(" · ");
        const dedup = `${title}_${lat.toFixed(4)}_${lon.toFixed(4)}`;
        if (!seen.has(dedup)) {
          seen.add(dedup);
          out.push({ name: title, address: sub || "📍 香港政府地址庫", lat, lon });
        }
      });
      p2pPlaceSearchCache.set(kw, out);
    }
  } catch (e) {}
  return out;
}

function renderPlaceSuggestDropdown(suggestEl, items, onPicked) {
  suggestEl.innerHTML = "";
  if (!items.length) {
    suggestEl.classList.remove("open");
    return;
  }
  items.slice(0, 10).forEach(p => {
    const row = document.createElement("div");
    row.className = "p2p-suggest-item";
    row.innerHTML = `<div style="font-weight:800;color:#0f172a;">${p.name}</div>${p.address ? `<div style="font-size:11px;color:#64748b;">${p.address}</div>` : ""}`;
    row.onclick = () => {
      suggestEl.classList.remove("open");
      onPicked(p);
    };
    suggestEl.appendChild(row);
  });
  suggestEl.classList.add("open");
}

function bindPlaceInputAutocomplete(inputId, suggestId, isOrigin) {
  const inputEl = document.getElementById(inputId);
  const suggestEl = document.getElementById(suggestId);
  if (!inputEl || !suggestEl) return;

  let composing = false;
  let timer = null;
  let activeCtrl = null;

  const pickItem = (p) => {
    inputEl.value = p.name;
    if (isOrigin) p2pOrigin = { lat: p.lat, lon: p.lon, name: p.name };
    else p2pDest = { lat: p.lat, lon: p.lon, name: p.name };
    updateP2PMarkersOnMap();
  };

  const triggerLookup = () => {
    if (composing) return;
    if (timer) clearTimeout(timer);
    if (activeCtrl) { try { activeCtrl.abort(); } catch (e) {} activeCtrl = null; }

    const val = inputEl.value.trim();
    if (!val || val.startsWith("📍") || val.startsWith("🗺️")) {
      suggestEl.classList.remove("open");
      return;
    }

    const localHits = searchLocalHkStopsAndMtr(val);
    if (localHits.length > 0) {
      renderPlaceSuggestDropdown(suggestEl, localHits, pickItem);
    }

    if (val.length < 2) return;
    timer = setTimeout(async () => {
      if (composing) return;
      const ctrl = new AbortController();
      activeCtrl = ctrl;
      const remoteHits = await searchHkGovOfficialAddress(val, ctrl.signal);
      if (ctrl.signal.aborted) return;

      const merged = [...localHits];
      const seenKeys = new Set(localHits.map(x => `${x.name}_${x.lat.toFixed(3)}`));
      remoteHits.forEach(r => {
        const k = `${r.name}_${r.lat.toFixed(3)}`;
        if (!seenKeys.has(k)) { seenKeys.add(k); merged.push(r); }
      });
      renderPlaceSuggestDropdown(suggestEl, merged, pickItem);
    }, 450);
  };

  inputEl.addEventListener("compositionstart", () => {
    composing = true;
    if (timer) clearTimeout(timer);
  });
  inputEl.addEventListener("compositionend", () => {
    composing = false;
    triggerLookup();
  });
  inputEl.addEventListener("input", (e) => {
    if (e.isComposing || composing) return;
    triggerLookup();
  });

  document.addEventListener("click", e => {
    if (!inputEl.contains(e.target) && !suggestEl.contains(e.target)) suggestEl.classList.remove("open");
  });
}


/* ---------- Part E：800m 點對點路線搜尋（巴士 + 小巴 + 港鐵）與套用 ---------- */

async function buildMtrP2POptions(origPt, destPt) {
  if (!origPt || !destPt) return [];
  const nearOrig = [];
  const nearDest = [];

  Object.entries(MTR_STATIONS).forEach(([code, info]) => {
    const dO = haversineDistanceMeters(origPt.lat, origPt.lon, info.lat, info.lon);
    const dD = haversineDistanceMeters(destPt.lat, destPt.lon, info.lat, info.lon);
    if (dO <= 1000) nearOrig.push({ code, info, dist: Math.round(dO) });
    if (dD <= 1000) nearDest.push({ code, info, dist: Math.round(dD) });
  });

  if (!nearOrig.length || !nearDest.length) return [];
  nearOrig.sort((a, b) => a.dist - b.dist);
  nearDest.sort((a, b) => a.dist - b.dist);

  const oSta = nearOrig[0];
  const dSta = nearDest[0];
  if (oSta.code === dSta.code) return [];

  const plan = computeGeneralMtrShortestRoute(oSta.code, dSta.code);
  if (!plan || !plan.legs || !plan.legs.length) return [];

  const firstLeg = plan.legs[0];
  const lineCode = firstLeg.line;
  const lineMeta = MTR_LINES[lineCode] || { name: "港鐵", shortName: "港鐵", color: "#be123c", stations: [] };

  let needDir = "UP";
  const stArr = lineMeta.stations || [];
  const idxFrom = stArr.indexOf(firstLeg.from);
  const idxNext = stArr.indexOf(firstLeg.secondSta || firstLeg.to);
  if (idxFrom >= 0 && idxNext >= 0) {
    if (lineCode === "DRL") needDir = firstLeg.to === "SUN" ? "UP" : "DOWN";
    else needDir = idxNext > idxFrom ? "UP" : "DOWN";
  }

  const walkOrigMin = Math.max(1, Math.round(calcWalkMinutes15x(oSta.dist)));
  const walkDestMin = Math.max(1, Math.round(calcWalkMinutes15x(dSta.dist)));
  const fareVal = getMtrAdultFare(oSta.code, dSta.code, lineCode);

  let boardEtaDate = null;
  let waitDisplayMin = null;
  let trainDestCode = firstLeg.to;
  let trainPlat = "1";
  let viaRac = false;

  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${MTR_SCHEDULE_API}?line=${lineCode}&sta=${oSta.code}&_=${Date.now()}`, { signal: ctrl.signal });
    clearTimeout(tid);
    if (res.ok) {
      const json = await res.json();
      const key = `${lineCode}-${oSta.code}`;
      const rawTrains = (json && json.data && json.data[key] && json.data[key][needDir]) ? json.data[key][needDir] : [];
      const nowMs = Date.now();
      const onReachChain = new Set(getTrainVisitedPathOnLine(lineCode, firstLeg.from, firstLeg.to, false).map(x => x.sta));

      const validTrains = rawTrains
        .filter(t => t && t.dest && resolveMtrCode(t.dest) !== oSta.code)
        .map(t => {
          const d = t.time && t.time !== "-" ? new Date(String(t.time).trim().replace(" ", "T") + "+08:00") : null;
          const dc = resolveMtrCode(t.dest);
          const minLeft = d && !isNaN(d.getTime()) ? Math.max(0, Math.round((d.getTime() - nowMs) / 60000)) : parseInt(t.ttnt || "0", 10);
          return { d: d || new Date(nowMs + minLeft * 60000), minLeft, destCode: dc, plat: t.plat || "1", viaRac: t.route === "RAC" };
        })
        .filter(t => {
          const pathSet = new Set(getTrainVisitedPathOnLine(lineCode, oSta.code, t.destCode, t.viaRac).map(x => x.sta));
          return pathSet.has(firstLeg.to) || (firstLeg.secondSta && onReachChain.size > 1 && pathSet.has(firstLeg.secondSta));
        })
        .sort((a, b) => a.d - b.d);

      if (validTrains.length > 0) {
        const catchable = validTrains.find(t => t.minLeft >= Math.max(0, walkOrigMin - 1)) || validTrains[validTrains.length - 1];
        boardEtaDate = catchable.d;
        waitDisplayMin = catchable.minLeft;
        trainDestCode = catchable.destCode;
        trainPlat = catchable.plat;
        viaRac = catchable.viaRac;
      }
    }
  } catch (e) {}

  if (!boardEtaDate) {
    waitDisplayMin = Math.max(3, walkOrigMin + 2);
    boardEtaDate = new Date(Date.now() + waitDisplayMin * 60000);
  }

  const rideMin = plan.totalRideMin;
  const totalArriveDate = new Date(boardEtaDate.getTime() + (rideMin + walkDestMin) * 60000);
  const lineChainStr = plan.legs.map(l => (MTR_LINES[l.line] ? MTR_LINES[l.line].shortName : l.line)).join("➔");
  const transferNote = plan.transfers.length > 0 ? `轉${getMtrStationName(plan.transfers[0].atSta)}` : "港鐵直達";

  return [{
    isMtr: true,
    routeCode: plan.legs.length > 1 ? lineChainStr : lineMeta.name,
    coKey: "mtr",
    coLabel: transferNote,
    mtrColor: lineMeta.color,
    destText: `${dSta.info.tc}站`,
    boardStopId: `MTR_${oSta.code}`,
    boardStopName: `港鐵${oSta.info.tc}站`,
    boardSeq: 1,
    alightStopId: `MTR_${dSta.code}`,
    alightStopName: `港鐵${dSta.info.tc}站`,
    origDistM: oSta.dist,
    destDistM: dSta.dist,
    walkOrigMin,
    walkDestMin,
    totalWalkMin: walkOrigMin + walkDestMin,
    rideMin,
    fare: fareVal,
    nextEtaDate: boardEtaDate,
    nextWaitMin: waitDisplayMin,
    estArriveDate: totalArriveDate,
    hasLiveEta: true,
    isHereStop: oSta.dist <= 120,
    // ★ 時間線用：港鐵每段（線、由邊站去邊站、站數）＋轉綫資料（已計好總車程）
    mtrLegs: plan.legs.map(l => ({ line: l.line, from: l.from, to: l.to, stopsCount: l.stopsCount || 0 })),
    mtrTransfers: plan.transfers.map(t => ({ atSta: t.atSta, toSta: t.toSta, fromLine: t.fromLine, toLine: t.toLine, isWalk: !!t.isWalk })),
    mtrPayload: {
      originSta: oSta.code, destSta: dSta.code, boardLine: lineCode, dirKey: needDir,
      trainDestCode, trainDestName: getMtrStationName(trainDestCode), plat: trainPlat, viaRac, boardEtaDate
    }
  }];
}

async function runP2P800mSearch() {
  const statusEl = document.getElementById("p2pStatusBar");
  const tbody = document.getElementById("p2pResultsBody");
  if (!p2pOrigin || !p2pDest) {
    showToast("⚠️ 請先揀選出發地同終點（打字揀建議或喺地圖篤點）");
    return;
  }

  if (statusEl) statusEl.textContent = "⏳ 正在掃描 800m 內直達巴士、小巴及港鐵...";
  if (tbody) tbody.innerHTML = "";

  const db = await ensureP2PFullRouteStopDatabase();
  if (!db || !db.routeList || !db.stopList) {
    if (statusEl) statusEl.textContent = "❌ 無法載入全港站點資料庫，請檢查網絡。";
    return;
  }

  const nearOrigStops = new Map();
  const nearDestStops = new Map();
  for (const [sid, sInfo] of Object.entries(db.stopList)) {
    const coord = getP2PStopCoord(sInfo);
    if (!coord) continue;
    const { lat, lon } = coord;
    const dO = haversineDistanceMeters(p2pOrigin.lat, p2pOrigin.lon, lat, lon);
    const dD = haversineDistanceMeters(p2pDest.lat, p2pDest.lon, lat, lon);
    const nameZh = stripBracketCode(getP2PStopNameZh(sInfo, sid));
    if (dO <= P2P_RADIUS_METERS) nearOrigStops.set(sid, { sid, name: nameZh, dist: Math.round(dO), lat, lon });
    if (dD <= P2P_RADIUS_METERS) nearDestStops.set(sid, { sid, name: nameZh, dist: Math.round(dD), lat, lon });
  }

  let minOrigStopDist = Infinity;
  nearOrigStops.forEach(v => { if (v.dist < minOrigStopDist) minOrigStopDist = v.dist; });
  const activeBoardName = originStopId && allStopsMap.get(originStopId)
    ? normalizeStopName(allStopsMap.get(originStopId).name_tc)
    : "";

  const variantGroups = new Map();

  for (const rEntry of Object.values(db.routeList)) {
    if (!rEntry || !rEntry.stops) continue;
    const rCode = String(rEntry.route || "").toUpperCase();
    const cos = rEntry.co || [];
    const coMain = cos.includes("kmb") ? "kmb" : cos.includes("ctb") ? "ctb" : cos.includes("gmb") ? "gmb" : null;
    if (!coMain) continue;

    const stopArr = rEntry.stops[coMain] || [];
    if (stopArr.length < 2) continue;

    let bestBoardIdx = -1, bestBoardDist = Infinity;
    for (let i = 0; i < stopArr.length - 1; i++) {
      const oMatch = nearOrigStops.get(stopArr[i]);
      if (oMatch && oMatch.dist < bestBoardDist) { bestBoardDist = oMatch.dist; bestBoardIdx = i; }
    }
    if (bestBoardIdx < 0) continue;

    let bestAlightIdx = -1, bestAlightDist = Infinity;
    for (let j = bestBoardIdx + 1; j < stopArr.length; j++) {
      const dMatch = nearDestStops.get(stopArr[j]);
      if (dMatch && dMatch.dist < bestAlightDist) { bestAlightDist = dMatch.dist; bestAlightIdx = j; }
    }
    if (bestAlightIdx <= bestBoardIdx) continue;

    const bStop = nearOrigStops.get(stopArr[bestBoardIdx]);
    const aStop = nearDestStops.get(stopArr[bestAlightIdx]);
    const origToDestBoard = haversineDistanceMeters(bStop.lat, bStop.lon, p2pDest.lat, p2pDest.lon);
    if (aStop.dist >= origToDestBoard - 60) continue;

    let accDist = 0, accRideMin = 0;
    for (let k = bestBoardIdx + 1; k <= bestAlightIdx; k++) {
      const s1 = db.stopList[stopArr[k - 1]], s2 = db.stopList[stopArr[k]];
      const c1 = getP2PStopCoord(s1), c2 = getP2PStopCoord(s2);
      if (c1 && c2) {
        const seg = haversineDistanceMeters(c1.lat, c1.lon, c2.lat, c2.lon);
        accDist += seg;
        const vKmH = getSegmentEffectiveSpeedKmH(seg, new Date());
        accRideMin += (((seg * 1.25) / 1000) / Math.max(8, vKmH)) * 60 + 0.55;
      } else {
        accRideMin += 2.2;
      }
    }

    const faresArr = rEntry.fares || [];
    const fareVal = faresArr.length > 0 ? parseFloat(faresArr[Math.min(bestBoardIdx, faresArr.length - 1)]) : NaN;
    const walkOrigMin = Math.max(1, Math.round(calcWalkMinutes15x(bStop.dist)));
    const walkDestMin = Math.max(1, Math.round(calcWalkMinutes15x(aStop.dist)));
    const destZh = stripBracketCode(getP2PRouteTextZh(rEntry.dest));
    const origZh = stripBracketCode(getP2PRouteTextZh(rEntry.orig));

    const isJoint = cos.includes("kmb") && cos.includes("ctb");
    const coLabel = isJoint ? "九巴/城巴" : coMain === "kmb" ? "九巴" : coMain === "ctb" ? "城巴" : "專線小巴";
    const groupKey = coMain === "gmb" ? `GMB_${rCode}_${rEntry.gtfsId || destZh}` : `BUS_${rCode}`;

    const isHereStop = (activeBoardName && normalizeStopName(bStop.name) === activeBoardName) || (bStop.dist <= Math.max(95, minOrigStopDist + 35));

    const ctbStopArr = (rEntry.stops && rEntry.stops.ctb) || [];
    const ctbBoardStopId = ctbStopArr[bestBoardIdx] || (coMain === "ctb" ? bStop.sid : "");
    const boundDir = (rEntry.bound && rEntry.bound[coMain]) ? String(rEntry.bound[coMain]).toUpperCase() : "";
    const ctbBoundDir = (rEntry.bound && rEntry.bound.ctb) ? String(rEntry.bound.ctb).toUpperCase() : "";

    const cand = {
      isMtr: false,
      groupKey,
      routeCode: rCode,
      coKey: isJoint ? "joint" : coMain,
      coMain,
      isJoint,
      coLabel,
      serviceType: String(rEntry.serviceType || "1"),
      gtfsId: rEntry.gtfsId || "",
      boundDir,
      ctbBoundDir,
      ctbBoardStopId,
      origText: origZh,
      destText: destZh,
      boardStopId: bStop.sid,
      boardStopName: bStop.name,
      boardSeq: bestBoardIdx + 1,
      alightStopId: aStop.sid,
      alightStopName: aStop.name,
      alightSeq: bestAlightIdx + 1,
      origDistM: bStop.dist,
      destDistM: aStop.dist,
      walkOrigMin,
      walkDestMin,
      totalWalkMin: walkOrigMin + walkDestMin,
      rideMin: Math.max(2, Math.round(accRideMin)),
      fare: isFinite(fareVal) ? fareVal : 0,
      nextEtaDate: null,
      nextWaitMin: Infinity,
      estArriveDate: null,
      hasLiveEta: false,
      isHereStop
    };

    if (!variantGroups.has(groupKey)) variantGroups.set(groupKey, []);
    variantGroups.get(groupKey).push(cand);
  }

  const allCandidates = [];
  variantGroups.forEach(arr => allCandidates.push(...arr));

  const mtrCandidates = await buildMtrP2POptions(p2pOrigin, p2pDest);

  p2pResults = [
    ...Array.from(variantGroups.values()).map(arr => arr[0]),
    ...mtrCandidates
  ];
  renderP2PResultsTable();

  const kmbStopIds = Array.from(new Set(allCandidates.filter(c => c.coMain === "kmb").map(c => c.boardStopId)));
  const kmbStopEtaCache = new Map();

  await Promise.all(kmbStopIds.map(async sid => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 3000);
      const r = await fetch(`${KMB_BASE}/stop-eta/${sid}`, { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const j = await r.json();
        kmbStopEtaCache.set(sid, j.data || []);
      }
    } catch (e) {}
  }));

  const ctbCands = allCandidates.filter(c => c.coMain === "ctb" || (c.isJoint && c.ctbBoardStopId));
  const ctbTimesByCand = new Map();
  await Promise.all(ctbCands.map(async c => {
    try {
      const sid = c.coMain === "ctb" ? c.boardStopId : c.ctbBoardStopId;
      if (!sid) return;
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 6500);
      const r = await fetch(`${CTB_BASE}/eta/ctb/${sid}/${c.routeCode}`, { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const j = await r.json();
        const rawList = (j.data || []).filter(it => it.eta && !String(it.rmk_tc || "").includes("時段"));
        const targetDir = c.ctbBoundDir || c.boundDir;
        let list = targetDir ? rawList.filter(it => String(it.dir || "").toUpperCase() === targetDir) : rawList;
        if (!list.length && c.boardSeq) {
          list = rawList.filter(it => parseInt(it.seq) === c.boardSeq);
        }
        if (!list.length && c.destText) {
          const dest2 = c.destText.substring(0, 2);
          list = rawList.filter(it => String(it.dest_tc || "").includes(dest2));
        }
        if (!list.length) list = rawList;
        const times = list.map(x => new Date(x.eta));
        ctbTimesByCand.set(c, times);
        if (c.coMain === "ctb") applyLiveEtasToP2PCand(c, times);
      }
    } catch (e) {}
  }));

  const gmbCands = allCandidates.filter(c => c.coMain === "gmb" && c.gtfsId);
  await Promise.all(gmbCands.map(async c => {
    try {
      const j = await fetchGmbApi(`${GMB_BASE}/eta/route-stop/${c.gtfsId}/${c.boardStopId}`, false);
      if (j && j.data) {
        const groups = Array.isArray(j.data) ? j.data : [j.data];
        const times = [];
        groups.forEach(g => (g.eta || []).forEach(it => { if (it.timestamp) times.push(new Date(it.timestamp)); }));
        applyLiveEtasToP2PCand(c, times);
      }
    } catch (e) {}
  }));

  allCandidates.filter(c => c.coMain === "kmb").forEach(c => {
    const raw = kmbStopEtaCache.get(c.boardStopId) || [];
    const matched = raw.filter(it =>
      String(it.route || "").toUpperCase() === c.routeCode &&
      it.eta &&
      !String(it.rmk_tc || "").includes("時段") &&
      (!c.boundDir || String(it.dir || "").toUpperCase() === c.boundDir)
    );
    const kmbTimes = matched.map(x => new Date(x.eta));
    const ctbTimes = ctbTimesByCand.get(c) || [];
    applyLiveEtasToP2PCand(c, [...kmbTimes, ...ctbTimes]);
  });

  const mergedBusResults = [];
  variantGroups.forEach(arr => {
    arr.sort((a, b) => {
      if (a.hasLiveEta !== b.hasLiveEta) return a.hasLiveEta ? -1 : 1;
      if (a.hasLiveEta && b.hasLiveEta) return a.estArriveDate - b.estArriveDate;
      if ((a.serviceType === "1") !== (b.serviceType === "1")) return a.serviceType === "1" ? -1 : 1;
      return a.totalWalkMin - b.totalWalkMin;
    });
    mergedBusResults.push(arr[0]);
  });

  p2pResults = [...mergedBusResults, ...mtrCandidates];
  renderP2PResultsTable();
  if (statusEl) {
    const activeCount = p2pResults.filter(r => p2pIncludeMtr || !r.isMtr).length;
    statusEl.textContent = `✅ 共搵到 ${activeCount} 個 800m 直達方案（撳路線睇詳情，確認後先套用）`;
  }
}

function applyLiveEtasToP2PCand(c, dateList) {
  const now = Date.now();
  const valid = (dateList || []).filter(d => d instanceof Date && !isNaN(d.getTime()) && (d.getTime() - now) >= -30000).sort((a, b) => a - b);
  if (!valid.length) return;
  const catchable = valid.find(d => Math.round((d.getTime() - now) / 60000) >= Math.max(0, c.walkOrigMin - 1)) || valid[valid.length - 1];
  c.nextEtaDate = catchable;
  c.nextWaitMin = Math.max(0, Math.round((catchable.getTime() - now) / 60000));
  c.estArriveDate = new Date(catchable.getTime() + (c.rideMin + c.walkDestMin) * 60000);
  c.hasLiveEta = true;
}

function calcNonLinearPenalty(diff, threshold, gentleWeight, steepWeight, quadWeight) {
  if (!isFinite(diff) || diff <= 0) return 0;
  if (diff <= threshold) return diff * gentleWeight;
  const excess = diff - threshold;
  return threshold * gentleWeight + excess * steepWeight + (excess * excess) * quadWeight;
}

function sortP2PResultsList(list) {
  const nowMs = Date.now();
  const liveList = list.filter(item => item.hasLiveEta && item.estArriveDate);

  let minArrMin = Infinity, minTotalWalk = Infinity, minNetWait = Infinity, minFare = Infinity;
  liveList.forEach(item => {
    const arrMin = (item.estArriveDate.getTime() - nowMs) / 60000;
    const netWait = Math.max(0, (item.nextWaitMin || 0) - (item.walkOrigMin || 0));
    if (arrMin < minArrMin) minArrMin = arrMin;
    if ((item.totalWalkMin || 0) < minTotalWalk) minTotalWalk = item.totalWalkMin || 0;
    if (netWait < minNetWait) minNetWait = netWait;
    if (item.fare > 0 && item.fare < minFare) minFare = item.fare;
  });

  const calcBestScore = (item) => {
    const arrMin = (item.estArriveDate.getTime() - nowMs) / 60000;
    const netWait = Math.max(0, (item.nextWaitMin || 0) - (item.walkOrigMin || 0));

    // 1. 總到達時間：差 5 分鐘內輕微影響，超過 5 分鐘二次方加重扣分
    const arrPenalty = calcNonLinearPenalty(arrMin - minArrMin, 5, 0.25, 1.4, 0.08);
    // 2. 總步行時間：差 5 分鐘內唔顯著，超過 5 分鐘大幅扣分
    const walkPenalty = calcNonLinearPenalty((item.totalWalkMin || 0) - minTotalWalk, 5, 0.15, 1.8, 0.18);
    // 3. 去到車站後嘅淨等候時間（已先扣減行去上車站時間）：差 5 分鐘內唔顯著，超過 5 分鐘加重扣分
    const waitPenalty = calcNonLinearPenalty(netWait - minNetWait, 5, 0.15, 1.5, 0.14);
    // 4. 車費：同最平路線相差 20% 內唔顯著，超過 20% 二次方加重扣分
    const farePctDiff = (isFinite(minFare) && minFare > 0 && item.fare > 0)
      ? Math.max(0, ((item.fare - minFare) / minFare) * 100)
      : 0;
    const farePenalty = calcNonLinearPenalty(farePctDiff, 20, 0.02, 0.22, 0.006);

    // 現時站只給輕微加分（-1.5），唔會盲目蓋過快好多／平好多嘅路線
    const hereBonus = item.isHereStop ? -1.5 : 0;
    return arrPenalty + walkPenalty + waitPenalty + farePenalty + hereBonus;
  };

  return list.slice().sort((a, b) => {
    if (a.hasLiveEta !== b.hasLiveEta) return a.hasLiveEta ? -1 : 1;
    if (!a.hasLiveEta && !b.hasLiveEta) return a.totalWalkMin - b.totalWalkMin;

    if (p2pSortBy === "best") {
      return calcBestScore(a) - calcBestScore(b);
    }
    if (p2pSortBy === "arrive") return a.estArriveDate - b.estArriveDate;
    if (p2pSortBy === "fare") return (a.fare || 999) - (b.fare || 999) || (a.estArriveDate - b.estArriveDate);
    if (p2pSortBy === "board") return a.nextWaitMin - b.nextWaitMin || (a.estArriveDate - b.estArriveDate);
    if (p2pSortBy === "walk") return a.totalWalkMin - b.totalWalkMin || (a.estArriveDate - b.estArriveDate);
    return 0;
  });
}

/* ---------- P2P 時間線：每條結果 = 分段橫條 + 逐段時間線 ---------- */
/* 步行段永遠唔可以留白：之前橫條入面嘅段標籤只喺段闊 ≥14% 先顯示，
   短步行段（例如 211A 全程 34 分鐘，頭尾步行各只佔幾 %）就會變成一截
   無字嘅灰色，詳情又預設收起，用戶就見到步行時間「完全 show 唔到」。
   修正：(1) 步行分鐘有後備計算，(2) 橫條下面加一列永遠顯示嘅段標籤，
   每段都寫明係咩車／行路＋幾多分鐘，唔理段闊。 */
function p2pSafeWalkMin(distM, existingMin) {
  if (isFinite(existingMin) && existingMin > 0) return Math.round(existingMin);
  // 後備：用直線距離估算（calcWalkMinutes15x：5 km/h 再 ×1.5，約 3.3 km/h 有效步速）
  if (isFinite(distM) && distM > 0 && typeof calcWalkMinutes15x === "function") return Math.max(1, Math.round(calcWalkMinutes15x(distM)));
  return 1; // 連距離都冇，至少顯示 1 分鐘，唔好留白
}
function p2pFmtDistM(distM) {
  return (distM != null && isFinite(distM)) ? `${Math.round(distM)} m` : "—";
}
function p2pLegsForItem(item) {
  const legs = [];
  const walkColor = "#94a3b8";
  const walkOrigMin = p2pSafeWalkMin(item.origDistM, item.walkOrigMin);
  const walkDestMin = p2pSafeWalkMin(item.destDistM, item.walkDestMin);
  legs.push({ kind: "walk", icon: "🚶", color: walkColor, short: "步行", title: "步行去上車站", sub: `出發地 → ${item.boardStopName}`, detail: `${p2pFmtDistM(item.origDistM)}`, min: walkOrigMin });
  if (item.isMtr) {
    const mtrLegs = Array.isArray(item.mtrLegs) && item.mtrLegs.length ? item.mtrLegs : [{ line: (item.mtrPayload && item.mtrPayload.boardLine) || "", from: (item.mtrPayload && item.mtrPayload.originSta) || "", to: (item.mtrPayload && item.mtrPayload.destSta) || "", stopsCount: 0 }];
    const totalStops = mtrLegs.reduce((a, l) => a + Math.max(1, l.stopsCount || 0), 0) || mtrLegs.length;
    const rideTotal = Math.max(1, item.rideMin || 0);
    mtrLegs.forEach((l, idx) => {
      const meta = MTR_LINES[l.line] || { name: "港鐵", shortName: "港鐵", color: "#be123c" };
      const share = Math.max(1, l.stopsCount || 0) / totalStops;
      // 最後一段攞埋餘數，令每段加埋 = 總車程
      const min = idx === mtrLegs.length - 1
        ? Math.max(1, rideTotal - mtrLegs.slice(0, -1).reduce((a, x) => a + Math.max(1, Math.round(rideTotal * Math.max(1, x.stopsCount || 0) / totalStops)), 0))
        : Math.max(1, Math.round(rideTotal * share));
      legs.push({ kind: "mtr", icon: "🚇", color: meta.color, short: meta.shortName, title: `${meta.name}`, sub: `${getMtrStationName(l.from)}站 → ${getMtrStationName(l.to)}站`, detail: l.stopsCount ? `乘 ${l.stopsCount} 站` : "", min, approx: mtrLegs.length > 1, fare: idx === 0 ? item.fare : null });
      const tf = (item.mtrTransfers || []).find(t => t.atSta === l.to);
      if (tf) {
        const wMin = (typeof getMtrTransferWalkMin === "function") ? Math.max(1, getMtrTransferWalkMin(tf.atSta, tf.isWalk) || 0) : 5;
        legs.push({ kind: "transfer", icon: "🔄", color: "#f59e0b", short: "轉綫", title: `轉綫：${getMtrStationName(tf.atSta)}轉${(MTR_LINES[tf.toLine] || {}).name || "港鐵"}`, sub: `${getMtrStationName(tf.atSta)}站內轉綫`, detail: `約行 ${wMin} 分鐘`, min: wMin });
      }
    });
  } else {
    const tagColor = item.coKey === "kmb" ? "#e53935" : item.coKey === "ctb" ? "#eab308" : item.coKey === "gmb" ? "#16a34a" : "#f97316";
    const stops = (item.alightSeq && item.boardSeq) ? Math.max(0, item.alightSeq - item.boardSeq) : null;
    legs.push({ kind: "bus", icon: "🚌", color: tagColor, short: item.routeCode, title: `${item.routeCode} · ${item.coLabel}（往${item.destText}）`, sub: `${item.boardStopName} → ${item.alightStopName}`, detail: stops != null ? `乘 ${stops} 站` : "", min: Math.max(1, item.rideMin || 0), fare: item.fare });
  }
  legs.push({ kind: "walk", icon: "🚶", color: walkColor, short: "步行", title: "步行去目的地", sub: `${item.alightStopName} → 目的地`, detail: `${p2pFmtDistM(item.destDistM)}`, min: walkDestMin });
  return legs;
}

function escHtml(v) {
  return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function renderP2PResultsTable() {
  const container = document.getElementById("p2pResultsBody");
  if (!container) return;
  container.innerHTML = "";

  const filtered = p2pResults.filter(r => p2pIncludeMtr || !r.isMtr);
  const sorted = sortP2PResultsList(filtered);
  if (!sorted.length) {
    container.innerHTML = `<div style="padding:24px;text-align:center;color:#64748b;">搵唔到 800m 內直達路線，試下改目的地或開返港鐵。</div>`;
    return;
  }

  sorted.forEach(item => {
    const legs = p2pLegsForItem(item);
    // 橫條唔計等車時間：只計步行＋車程＋轉綫步行（等車另外顯示）
    const barTotal = legs.reduce((a, l) => a + Math.max(1, l.min || 0), 0) || 1;
    const totalTripMin = item.hasLiveEta ? Math.max(1, Math.round((item.estArriveDate.getTime() - Date.now()) / 60000)) : (item.walkOrigMin + item.rideMin + item.walkDestMin);
    const arriveHtml = item.hasLiveEta ? formatTimeHHMM(item.estArriveDate) : "--:--";
    const fareStr = item.fare > 0 ? `$${Number(item.fare.toFixed(1))}` : "--";
    const waitStr = item.hasLiveEta
      ? (item.nextWaitMin <= 0 ? "下班車即將到達" : `下班車約 ${item.nextWaitMin} 分鐘`)
      : "暫無班次資料";
    const hereBadge = item.isHereStop ? `<span class="p2p-here-tag">現時站</span>` : "";

    const barHtml = legs.map(l => {
      const pct = Math.max(6, (Math.max(1, l.min || 0) / barTotal) * 100);
      // 橫條本身要一眼睇到每段係咩車／行路＋幾多分鐘：夠闊就直接標，太窄就靠 title 提示
      const label = pct >= 14 ? `${l.short || ""} ${l.min}分` : "";
      const style = l.kind === "walk" ? `background:#e2e8f0;` : `background:${l.color};`;
      return `<div class="p2p-timeline-seg${l.kind === "walk" ? " is-walk" : ""}" style="width:${pct.toFixed(1)}%;${style}" title="${escHtml(l.title)} 約 ${l.min} 分鐘">${escHtml(label)}</div>`;
    }).join("");

    const legsHtml = legs.map(l => {
      const fareBit = (l.fare != null && l.fare > 0) ? ` · 車費 $${Number(l.fare.toFixed(1))}` : "";
      const detailBit = l.detail ? ` · ${escHtml(l.detail)}` : "";
      return `<li class="p2p-leg">
        <span class="p2p-leg-dot" style="background:${l.color};">${l.icon}</span>
        <span class="p2p-leg-main">
          <span class="p2p-leg-title">${escHtml(l.title)}</span>
          <span class="p2p-leg-sub" style="display:block;">${escHtml(l.sub)}${detailBit}${fareBit}</span>
        </span>
        <span class="p2p-leg-min">${l.approx ? "約 " : ""}${l.min} 分</span>
      </li>`;
    }).join("");

    const arriveChip = item.hasLiveEta
      ? `<div class="p2p-timeline-arrive">到 ${arriveHtml}<span class="arrive-sub">預計到達</span></div>`
      : `<div class="p2p-timeline-arrive">約 ${totalTripMin} 分鐘後<span class="arrive-sub">預計到達</span></div>`;
    // 段標籤列：每段永遠顯示，唔理橫條夠唔夠位（短步行段之前就係喺呢度留白）
    const stripHtml = legs.map(l => `<span class="p2p-leg-chip${l.kind === "walk" ? " is-walk" : ""}">${l.icon} ${escHtml(l.short || "")} ${l.approx ? "約 " : ""}${l.min}分</span>`).join(`<span class="p2p-leg-sep">›</span>`);

    const card = document.createElement("div");
    card.className = "p2p-result-card" + (!item.hasLiveEta ? " p2p-row-no-eta" : "");
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    card.innerHTML = `
      <div class="p2p-card-head">
        <span class="p2p-card-total">${item.hasLiveEta ? `全程約 ${totalTripMin} 分鐘` : `車程約 ${item.rideMin} 分鐘`}</span>
        <span class="p2p-card-fare">${fareStr}</span>
      </div>
      <div class="p2p-card-sub">${item.isMtr ? "🚇 " : "🚌 "}${escHtml(item.routeCode)} · 往${escHtml(item.destText)} · ${escHtml(item.coLabel)}${hereBadge} · ${escHtml(waitStr)}</div>
      <div class="p2p-timeline-row">
        <div class="p2p-timeline-bar" role="img" aria-label="行程分段：${legs.map(l => `${l.title}約${l.min}分鐘`).join("、")}">${barHtml}</div>
        ${arriveChip}
      </div>
      <div class="p2p-leg-strip" aria-label="每段時間：${legs.map(l => `${l.title}約${l.min}分鐘`).join("、")}">${stripHtml}</div>
      <button type="button" class="p2p-details-toggle" aria-expanded="false">📋 詳情 ▾</button>
      <div class="p2p-leg-details" hidden><ul class="p2p-leg-list">${legsHtml}</ul></div>
    `;
    const go = () => showP2PConfirm(item);
    card.onclick = go;
    card.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
    // 詳情預設收起：撳「詳情」掣或撳橫條展開／收起，唔會彈確認框；撳卡其他地方先彈確認框
    const toggleDetails = () => {
      const details = card.querySelector(".p2p-leg-details");
      const btn = card.querySelector(".p2p-details-toggle");
      if (!details || !btn) return;
      const open = details.hidden;
      details.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "📋 收起詳情 ▴" : "📋 詳情 ▾";
    };
    const toggleBtn = card.querySelector(".p2p-details-toggle");
    if (toggleBtn) toggleBtn.onclick = (ev) => { ev.stopPropagation(); toggleDetails(); };
    const barEl = card.querySelector(".p2p-timeline-bar");
    if (barEl) barEl.onclick = (ev) => { ev.stopPropagation(); toggleDetails(); };
    container.appendChild(card);
  });
}

// ★ UI 改善：P2P 確認步驟 — 顯示完整詳情，撳「套用」先至執行
function showP2PConfirm(item) {
  let box = document.getElementById("p2pConfirmBox");
  if (box) box.remove();
  box = document.createElement("div");
  box.id = "p2pConfirmBox";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "確認套用呢條路線");
  const fareStr = item.fare > 0 ? `$${Number(item.fare.toFixed(1))}` : "--";
  const etaStr = item.hasLiveEta
    ? (item.nextWaitMin <= 0 ? "即將到達" : `${item.nextWaitMin} 分鐘後開出`)
    : "暫無班次資料";
  const arriveStr = item.hasLiveEta ? formatTimeHHMM(item.estArriveDate) : "--:--";
  box.innerHTML = `
    <div class="p2p-confirm-title">${item.isMtr ? "🚇 " : "🚌 "}${item.routeCode} · 往${item.destText}</div>
    <div class="p2p-confirm-line">上車：${item.boardStopName}（${item.origDistM} m，步行約 ${item.walkOrigMin} 分鐘）</div>
    <div class="p2p-confirm-line">落車：${item.alightStopName}（${item.destDistM} m，步行約 ${item.walkDestMin} 分鐘）</div>
    <div class="p2p-confirm-line">車費 ${fareStr} ｜ 車程約 ${item.rideMin} 分鐘 ｜ 下班車 ${etaStr} ｜ 預計 ${arriveStr} 到達</div>
    <div class="p2p-confirm-line" style="color:#64748b;">${item.coLabel}</div>
    <div class="p2p-confirm-btns">
      <button type="button" class="p2p-confirm-apply" id="btnP2PConfirmApply">✅ 套用呢條路線</button>
      <button type="button" class="p2p-confirm-cancel" id="btnP2PConfirmCancel">✕ 取消</button>
    </div>`;
  const wrap = document.querySelector(".p2p-results-wrap");
  if (wrap && wrap.parentNode) wrap.parentNode.insertBefore(box, wrap);
  else document.getElementById("p2p-nav-modal").appendChild(box);
  document.getElementById("btnP2PConfirmApply").onclick = () => { box.remove(); applyP2PSelectedRoute(item); };
  document.getElementById("btnP2PConfirmCancel").onclick = () => box.remove();
  box.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

const _origOnStopClickedGuard = onStopClicked;
onStopClicked = function (stopId, seq) {
  if (p2pApplyingLock) return;
  return _origOnStopClickedGuard(stopId, seq);
};

async function applyP2PSelectedRoute(item) {
  closeP2PModal();

  if (item.isMtr && item.mtrPayload) {
    const mp = item.mtrPayload;
    mtrSelectedSta = mp.originSta;
    setMtrSheetState("half");
    await selectMtrStation(mp.originSta, true);
    mtrPendingTrackTrain = {
      originSta: mp.originSta,
      boardLine: mp.boardLine,
      dirKey: mp.dirKey,
      trainDestCode: mp.trainDestCode,
      trainDestName: mp.trainDestName,
      plat: mp.plat,
      viaRac: mp.viaRac,
      etaDate: mp.boardEtaDate
    };
    startMtrTripTrackingToDest(mp.destSta);
    return;
  }

  if (mtrSheetState !== "behind") setMtrSheetState("behind");
  setBottomSheetState("half");

  let matchedRoute = uniqueRoutes.find(r => {
    if (r.route.toUpperCase() !== item.routeCode) return false;
    if (item.coMain === "gmb") return isGmbCompany(r.company);
    if (item.coMain === "ctb") return r.company === "CTB";
    return r.company === "KMB" && String(r.service_type || "1") === item.serviceType;
  }) || uniqueRoutes.find(r => r.route.toUpperCase() === item.routeCode);

  if (!matchedRoute) {
    showToast("⚠️ 找不到對應路線資料");
    return;
  }

  p2pApplyingLock = true;
  try {
    await selectRoute(matchedRoute);

    const btnIn = document.getElementById("dirInbound");
    const btnOut = document.getElementById("dirOutbound");
    const destPrefix = (item.destText || "").substring(0, 2);

    let chosenDir = "outbound", chosenCode = "O";
    if (btnIn && !btnIn.disabled && btnIn.style.display !== "none" && destPrefix && btnIn.textContent.includes(destPrefix)) {
      chosenDir = "inbound"; chosenCode = "I";
    } else if (btnOut && !btnOut.disabled && btnOut.style.display !== "none" && destPrefix && btnOut.textContent.includes(destPrefix)) {
      chosenDir = "outbound"; chosenCode = "O";
    } else if (btnIn && !btnIn.disabled && (!btnOut || btnOut.disabled || btnOut.style.display === "none")) {
      chosenDir = "inbound"; chosenCode = "I";
    }

    currentDirection = chosenDir;
    currentDirectionCode = chosenCode;
    await loadRouteStopsForCurrentDirection();

    let targetStop = routeStops.find(s => String(s.stop_id).replace(/^GMB_/, "") === String(item.boardStopId).replace(/^GMB_/, ""))
                  || routeStops.find(s => normalizeStopName(s.name_tc) === normalizeStopName(item.boardStopName));

    if (!targetStop && routeStops.length === 0) {
      currentDirection = chosenDir === "inbound" ? "outbound" : "inbound";
      currentDirectionCode = chosenCode === "I" ? "O" : "I";
      await loadRouteStopsForCurrentDirection();
      targetStop = routeStops.find(s => normalizeStopName(s.name_tc) === normalizeStopName(item.boardStopName));
    }

    setTimeout(() => {
      p2pApplyingLock = false;
      if (targetStop) {
        _origOnStopClickedGuard(targetStop.stop_id, targetStop.seq);
        setTimeout(() => {
          const el = document.querySelector(`#stopList .stop-item[data-stop-id="${targetStop.stop_id}"][data-seq="${targetStop.seq}"]`);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 180);
      }
    }, 360);
  } catch (e) {
    p2pApplyingLock = false;
  }
}


