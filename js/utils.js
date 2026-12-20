/* =========================================================================
   Bus Transit — js/utils.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L1111–L1176。
   載入順序 6/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：文字處理 / 顏色 / 格式化輔助
   ========================================================================= */
/* ========== 文字處理 / 顏色 / 格式化 ========== */

function normalizeStopName(nameTc) {
  if (!nameTc) return "";
  let s = nameTc.split("(")[0].split("（")[0].trim();
  return s.replace(/[A-Z]{1,3}\d{1,4}$/i, "").trim();
}

function stripBracketCode(name) {
  if (!name) return "";
  return name.replace(/\([^)]*\)$/g, "").replace(/（[^）]*）$/g, "").trim();
}

function computeNextCharUsage(baseRoutes, inputStr) {
  const usage = { digits: {}, letters: {} };
  for (let d = 0; d <= 9; d++) usage.digits[String(d)] = false;
  const ACode = "A".charCodeAt(0);
  for (let i = 0; i < 26; i++) usage.letters[String.fromCharCode(ACode + i)] = false;

  baseRoutes.forEach(r => {
    const code = r.route.toUpperCase();
    if (code.length > inputStr.length) {
      const ch = code[inputStr.length];
      if (!ch) return;
      if (ch >= "0" && ch <= "9") usage.digits[ch] = true;
      else if (usage.letters.hasOwnProperty(ch)) usage.letters[ch] = true;
    }
  });
  return usage;
}

function minutesAndLabel(etaISO) {
  if (!etaISO) return { minutes: 999, label: "" };
  const d = new Date(etaISO);
  const diffMin = Math.round((d - new Date()) / 60000);
  // ★ UI 改善：時鐘模式直接顯示到達時間（HH:MM），唔係倒數分鐘
  if (typeof etaDisplayMode !== "undefined" && etaDisplayMode === "clock") {
    return { minutes: diffMin, label: isNaN(d.getTime()) ? "" : `${formatTimeHHMM(d)} 到達` };
  }
  if (diffMin <= 0) return { minutes: diffMin, label: "即將到達" };
  return { minutes: diffMin, label: `約 ${diffMin} 分鐘` };
}

function grayColorByMinutes(min) {
  if (min <= 1) return "#000000";
  if (min >= 30) return "#b0b0b0";
  const v = Math.round(((min - 1) / 29) * 176);
  const hex = v.toString(16).padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

function formatDetailLine(item) {
  const etaTime = item.eta ? new Date(item.eta) : null;
  const timeStr = etaTime ? etaTime.toLocaleTimeString("zh-HK", { hour12: false }) : "N/A";
  const { minutes, label } = minutesAndLabel(item.eta);
  const remark = item.rmk_tc || "";
  const isScheduled = remark.includes("原定") || remark.includes("預定");
  const isNotDeparted = remark.includes("未開出");

  let text = `${timeStr} ${label}`;
  // ★ UI 改善：時鐘模式唔重複顯示兩次時間，淨係顯示「HH:MM 到達」
  if (typeof etaDisplayMode !== "undefined" && etaDisplayMode === "clock" && etaTime) {
    text = `${formatTimeHHMM(etaTime)} 到達`;
  }
  if (isNotDeparted || isScheduled) text += " 未開出";
  else if (remark) text += " " + remark;

  const status = (isNotDeparted || isScheduled) ? "not_departed" : "departed";
  return { text, minutes, isScheduled, status, etaTime };
}

function formatTimeHHMM(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

// ★ UI 改善：ETA 載入失敗嗰行（文字 + 重試掣），同「真係冇班次」分開
function makeEtaRetryRow(message, onRetry) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px;font-size:12.5px;color:#b91c1c;font-weight:700;";
  const span = document.createElement("span");
  span.textContent = message;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-retry";
  btn.textContent = "↻ 重試";
  btn.setAttribute("aria-label", "重新載入班次時間");
  btn.onclick = (e) => { e.stopPropagation(); if (typeof onRetry === "function") onRetry(); };
  wrap.appendChild(span);
  wrap.appendChild(btn);
  return wrap;
}


/* 城巴總站（seq=1）ETA 後備：城巴 API 喺總站往往只回傳對面方向到站車，
   冇開出班次（例如 33X 數碼港／筲箕灣總站），令 app 誤報「暫時冇班次」。
   後備做法：查第 2 站 ETA，減 2 分鐘行車時間推算總站開出時間，
   並標明「總站開出推算」，唔當真實 ETA。 */
const CTB_TERMINUS_ESTIMATE_MIN = 2;
function estimateCtbTerminusItems(items, dirCode, destKey) {
  return (items || [])
    .filter(it => it && it.eta && [1, 2].includes(parseInt(it.seq, 10)))
    .filter(it => !dirCode || String(it.dir || "").toUpperCase() === String(dirCode).toUpperCase())
    .filter(it => !destKey || String(it.dest_tc || "").includes(destKey))
    .filter(it => {
      const rmk = String(it.rmk_tc || "");
      return !rmk.includes("時段") && !rmk.includes("預定班次") && rmk !== "離開";
    })
    .map(it => {
      const t = new Date(it.eta);
      if (isNaN(t.getTime())) return null;
      return {
        ...it,
        seq: 1,
        // seq=2 係第 2 站到站時間，要減行車時間；seq=1 掛喺第 2 站回傳嘅
        // 已經係總站開出時間（例如 720 入西灣河方向），唔使再減。
        eta: new Date(t.getTime() - (parseInt(it.seq, 10) === 2 ? CTB_TERMINUS_ESTIMATE_MIN * 60000 : 0)).toISOString(),
        rmk_tc: "總站開出推算",
        _estimated: true
      };
    })
    .filter(Boolean);
}
async function fetchCtbTerminusEstimate(routeName, nextStopId, dirCode, destKey) {
  if (!routeName || !nextStopId) return [];
  try {
    const data = await BusAPI.getEta("CTB", String(nextStopId).padStart(6, "0"), routeName, "1");
    return estimateCtbTerminusItems(data.data || [], dirCode, destKey);
  } catch (e) { return []; }
}
