# Bus Transit — KMB & CTB 實時轉車與防曬坐位導航

香港巴士（九巴、城巴、專線小巴）＋港鐵實時導航網頁 App，純前端，開網頁就用得，唔使安裝。

## 做咩用

- **實時 ETA**：輸入路線號碼（虛擬鍵盤），揀方向、揀車站，睇九巴、城巴、專線小巴班次
- **轉車模式**：揀上車站＋轉車站，第二程路線預設用同名站做轉車站，仲會估你搭緊邊班車
- **點對點直達導航**：輸入起點／終點，或者喺地圖篤點，搵兩端 1km 內最近上落車站嘅直達路線，可以按到達時間、價錢、下班車、步行時間排序
- **港鐵**：98 個站、10 條線、最短路徑、實時班次、官方車費
- **防曬坐位**：按太陽方位同行車方向，建議坐左定右，仲有車廂頂視圖
- **長期追蹤**：頂部常駐橫額（左邊車到倒數、右邊步程倒數）＋系統通知
- **車費**：分段車費顯示

## 點樣跑

呢個係靜態網頁，唔需要 build。因為會用 `fetch` 拉 API 同註冊 service worker，唔好直接用 `file://` 開——用一個本地靜態伺服器：

```bash
# 喺 repo 根目錄
python3 -m http.server 8000
# 然後開瀏覽器去 http://localhost:8000/
```

或者用任何靜態 hosting（例如 GitHub Pages）擺上去就得。

## 檔案結構

```
index.html          # 地圖＋底部抽屜＋點對點面板，inline CSS，載入 js/ 下面嘅檔案
sw.js               # service worker（注意：暫時唔係真正 PWA，見下面）
js/
  config.js         # API 基底網址、全域狀態變數、OSRM 快取上限
  api.js            # fetch / GMB 穿透請求、統一 BusAPI、載入全港路線＋車站
  state.js          # 狀態儲存（localStorage）與 Toast
  map.js            # 地圖初始化與 GPS 定位
  sun.js            # 距離 / 步速 / 太陽方位與防曬坐位建議
  utils.js          # 文字處理 / 顏色 / 格式化輔助
  notify.js         # 背景不休眠通知列、持續追蹤通知
  core.js           # init()、Step 1 路線輸入與虛擬鍵盤、Step 2 揀方向、Step 3 車站
  eta.js            # 單線班距 / ETA 摘要、ETA 輪詢節流（併發、去重、退避）
  transfer.js       # Step 4 轉車、OSRM 實際道路導航與地圖繪製
  sheet.js          # 抽屜四段控制、URL 預填（?route=…&dir=…&sta=…）
  routelist.js      # 兩行路線列表 DOM、起點步行距離、追蹤通知本體
  fare.js           # 全港分段車費庫（IndexedDB 快取）、車費掛鈎
  mtr.js            # 港鐵資料庫、路網圖、車費引擎
  p2p.js            # 注入統一 P2P＋港鐵介面、香港地點搜尋、800m 點對點搜尋
  mtr-ui.js         # 港鐵獨立抽屜、全彩揀站、實時班次
  app.js            # 啟動流程（initMap / init / 狀態還原 / 開半抽屜）＋綁定所有手勢與按鈕
```

`index.html` 入面嘅載入順序唔可以亂調：後面檔案嘅 monkey-patch（例如 `js/fare.js` 掛鈎 `renderStopList`、`js/mtr-ui.js` 包裝 `setBottomSheetState`）同即時執行嘅 IIFE（`js/p2p.js` 注入介面、`js/app.js` 綁定事件）都依賴前面檔案已經載入；啟動呼叫 `init()` 喺最後嘅 `js/app.js` 先執行。

### 點解唔用 ES modules

原版係一個 8,085 行嘅單一檔案，成個 App 靠 function hoisting 同全域變數互相呼叫，仲有幾處喺載入時就即刻執行嘅 IIFE 同 monkey-patch（後面檔案重新指派前面檔案定義嘅 function）。轉做 ES modules 要將幾十個全域狀態同 ~180 個 function 逐個改做 import/export，風險大過收益。今次重構用最保守嘅做法：classic `<script>`、按原檔次序載入、共用全域變數，行為不變，只係將檔案拆細。將來如果要再重構，先至值得轉 modules。

## 數據來源（全部官方開放數據，唔使 key）

| 數據 | 來源 |
| --- | --- |
| 九巴路線／車站／ETA | `data.etabus.gov.hk` |
| 城巴路線／車站／ETA | `rt.data.gov.hk` |
| 專線小巴路線／車站／ETA | `data.etagmb.gov.hk`（直連失敗時經 `api.allorigins.win`／`api.codetabs.com` 穿透） |
| 港鐵實時班次、車費 CSV | `rt.data.gov.hk`、`opendata.mtr.com.hk` |
| 巴士／小巴分段車費 | `data.hkbus.app`（後備 jsDelivr GitHub 鏡像） |
| 步行／行車路線幾何 | OSRM（`routing.openstreetmap.de`、`router.project-osrm.org`） |
| 地圖底圖 | Leaflet（unpkg CDN，有 SRI）＋ 地政總署 `mapapi.geodata.gov.hk` |
| 地址搜尋 | 政府 `www.als.gov.hk/lookup` |

港鐵站、路線、站距分鐘數係手寫硬編碼喺 `js/mtr.js`，港鐵改線／加站要人手改。

## ETA 輪詢行為（2026-12-11 重構後）

- **只取可見站**：路線 ETA 摘要每輪只取已揀站＋起點／轉車站＋喺車站列表可見範圍（上下各加一個畫面緩衝）嘅站；scroll 落去會 debounce 250ms 後補取。舊版每 30 秒對路線每個站各打一次（40 個站 ≈ 40 個請求／30 秒）。
- **併發上限 5**：同一輪最多 5 個 ETA 請求並行；同一站（多個 seq）去重，只打一次。
- **指數退避**：一輪全部失敗，先至將輪詢間隔由 30 秒倍增到 60 秒、上限 120 秒；有任何一個成功即重置返 30 秒。主線同轉車共用同一個退避值。
- **隱藏暫停**：頁面隱藏（`document.hidden`）時暫停 ETA 輪詢，返嚟即刻刷新一次。
- **選定站唔受影響**：已揀車站嘅詳細 ETA 仍然每 30 秒更新一次；轉車 ETA 同理。
- **預期效果**：一條 40 個站嘅路線，正常情況由約 40 個請求／30 秒減到約 1–3 個請求／30 秒（已揀站＋可見嘅幾個站）；scroll 落去先至逐批補取。

## 快取

| 內容 | 快取 | 有效期 |
| --- | --- | --- |
| 九巴＋城巴＋小巴路線清單、全港九巴車站清單 | IndexedDB `BusDataCacheDB`／`bus_data_v1` | 24 小時 |
| 專線小巴 API | localStorage（`gmb_api_…`） | 24 小時 |
| 分段車費庫 | IndexedDB `BusFareCacheDB`／`hk_fares_v3` | 24 小時 |
| OSRM 路線幾何 | 記憶體 Map，上限 200 項，LRU 淘汰 | 直到關頁 |
| App 狀態（上次揀嘅路線／方向／車站） | localStorage `bus_app_state` | 1 小時 |

快取讀唔到、過期、寫唔到都會靜靜跌返去上網拉，唔阻啟動。

## 私隱注意

- GPS 座標會送去 OSRM（計路線幾何）同政府地址搜尋（`als.gov.hk`）。
- 專線小巴 API 經 CORS 代理（allorigins／codetabs）時，請求網址會經第三方。
- 以上唔係個人身份資料，但用之前值得知。App 本身唔會將你嘅位置傳去其他地方，亦唔會收集個人資料。

## 未做嘅嘢（已知限制）

- `sw.js` 唔係真正嘅 PWA：只有 install／activate／notificationclick，冇 fetch handler、冇快取、冇離線、冇 push；`index.html` 亦冇 manifest。離線用唔到。
- 虛擬鍵盤第一程／轉車版重複邏輯未拆（`renderVirtualKeyboard`／`renderTransferVirtualKeyboard`），因為兩者喺清除按鈕同輸入守則上有細微差別，貿然合併有改錯行為嘅風險。
- 無障礙：`index.html` 嘅 viewport 鎖死 `user-scalable=no`（禁 pinch zoom），`aria-*` 幾乎係 0，抽屜靠拖拉操作。
- 太陽方位公式係手寫簡化版，左右邊建議未經實地驗證；P2P 半徑 code 係 800 米但 UI 文案寫 1km，兩者未統一。
- 冇測試、冇 CI、冇 build 步驟。
