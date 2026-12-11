/* =========================================================================
   Bus Transit — js/state.js
   由 script_bus.js（原 8,085 行）按原檔 section 拆出，原行數 L456–L482。
   載入順序 3/17（見 index.html），classic <script>，共用全域變數，
   唔用 ES modules — 原因見 README.md「點解唔用 ES modules」。
   內容：狀態儲存（localStorage）與 Toast
   ========================================================================= */
/* ========== 狀態儲存與 Toast ========== */

function saveAppState() {
  const state = {
    firstRoute: currentRoute || null,
    firstDirection: currentDirection || null,
    firstDirectionCode: currentDirectionCode || null,
    firststopID: originStopId || null,
    firstseq: originSeq || null,
    transferStopId: transferStopId || null,
    transferSeq: transferSeq || null,
    transferRoute: transferRoute || null,
    transferDirection: transferDirection || null,
    transferDirectionCode: transferDirectionCode || null,
    timestamp: Date.now()
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function showToast(message) {
  const x = document.getElementById("toast-msg");
  if (!x) return;
  x.textContent = message;
  x.className = "show";
  setTimeout(() => { x.className = x.className.replace("show", ""); }, 3000);
}

