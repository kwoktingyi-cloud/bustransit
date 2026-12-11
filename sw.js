// Bus Transit — sw.js
// 注意：呢個 service worker 暫時唔係一個真正嘅 PWA — 佢只有 install（skipWaiting）、
// activate（claim）同 notificationclick（關閉通知），冇 fetch handler、冇快取、
// 冇離線、冇 push。所以離線係用唔到嘅，唔好當佢有離線功能。
// 之前版本嘅 code 原封不動，只係加咗呢段說明（refactor/split-and-eta-fix）。
// 真正嘅離線快取係下一階段先做（見 README.md「未做嘅嘢」）。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", e => e.notification.close());
