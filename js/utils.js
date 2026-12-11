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

