# sea2 — 大航海時代 II（MD 中文版）× 注音 × 地理學習

最後更新：2026-12-19

## 目標

- 讓 9 歲的兒子在**自家私人 Chromebook** 上玩 MD 版大航海時代 II（中文版 ROM，自有、僅家用，不散布）。
- **遊戲劇情加注音**（優先）：滑鼠指到遊戲畫面上的字，跳出注音、詞的解釋，可以念出來。
- 地理輔助工具（之後）：真實地圖 + 港口小卡。

## 已確定的決策

| 項目 | 決定 |
|---|---|
| 執行方式 | 網頁版模擬器（EmulatorJS + Genesis Plus GX），部署在 GitHub Pages（公開 repo） |
| ROM | 2007 年 KEN 漢化版 V1.9c（`~/Downloads/Sea2.bin`，2 MB）。**從不放進 repo 或網站**；Chromebook 上存在 IndexedDB |
| 認字 | **不用 API**。在瀏覽器裡跑 PaddleOCR PP-OCRv5 mobile（onnxruntime-web，Web Worker）。直接從 ROM 讀字型／文字的路走不通（看起來有壓縮），暫不研究 |
| 注音 | 自己排版（`js/zhuyin.js`），字的右側直排、聲調右上、輕聲在上。讀音：繁轉簡 → pinyin-pro（不變調）→ `data/tw.json` 台灣讀音修正 |
| 詞的解釋 | 萌典 API（教育部《重編國語辭典修訂本》，CC BY-ND，原文照登、標出處）。需要網路 |
| 修正錯字 | 小卡「這個字不對？」→ **點候選字**（辨識模型的前幾名，Chromebook 沒有注音輸入法也能修）／**「都不是，先回報」**（log 記 `wrong: true` + 整句 + 字形點陣，匯出後由 Claude 從上下文推）／自己打字。修正記成「字形指紋 → 字」（localStorage），整理後放進 `data/glyphs.json`（只有指紋，不放字形圖） |

## 目前進度

- [x] 部署：https://ricky7777.github.io/sea2/ （`test.html` 是舊的 fps 測試頁）
- [x] Chromebook 效能：綠色（≥57 fps），手把可用
- [x] **第一版注音小幫手**（`index.html`，2026-12-19，在 Mac 上用無頭 Chrome + 真 ROM 測過）
  - ROM 選一次就記住；存檔每 30 秒自動存（`EJS_gameName` 固定為 `daikoukai2`）
  - 畫面停住、而且字換了 → 自動辨識；也有「🔍 看這一頁」按鈕
  - 右邊面板：整段加注音
  - 滑鼠指到遊戲裡的字 → 黃框 + 小卡（字、注音、所在的詞、解釋、修正）。念出來的語音功能 2026-12-19 依家長要求移除（不實用）
  - 實測：角色介紹畫面 7 行約 1.1 秒（Mac）
  - **字底下有圖**（例如角色介紹頁白字壓在帆船圖上）會認錯（「長子，」→「長子一」、「萊昂·法雷爾」掉了「·」）。2026-12-19 修正：遊戲的字是單一純色、沒陰影，沒把握的行會把框裡「跟底色差最多的那個顏色」以外的點抹成底色再認一次，取分數高的（`ocr-worker.js` 的 `textOnly`）；切字格／字形指紋也只算那個顏色（`app.js` 的 `inkMask`）。代價：有圖的頁面辨識慢約 0.4 秒
- [ ] **Chromebook 實測第一版**：速度、會不會讓遊戲卡、注音字大小

## 待辦

1. Chromebook 實測，依結果調整（辨識太慢就降低頻率，或改成只在滑鼠指字時辨識）
2. 收集修正資料 → Claude 整理成 `data/glyphs.json`
3. 地圖 + 港口小卡（歐洲、非洲、美洲先做）；港口譯名要跟遊戲對照
4. 之後：測驗模式、讀 RAM 自動切港口小卡

## 給下次接手的 Claude

- 從「待辦」第一項繼續。
- 檔案：`js/app.js`（主程式）、`js/ocr-worker.js`（辨識）、`js/reading.js`（讀音）、`js/zhuyin.js`（注音排版）、`data/`、`models/`（PP-OCRv5，Apache-2.0）。
- 取畫面用 `EJS_emulator.gameManager.screenshot()`（原生解析度 PNG，例如 256×224）。WebGL canvas 直接讀會是空白。
- 本機測試：`/usr/bin/python3 -m http.server`（pyenv 的 python3 壞了），puppeteer-core 接系統 Chrome；EmulatorJS 鍵盤：Enter=Start，Z 可以在遊戲裡確認（其他鍵沒測）。
- 任何 commit 都不能包含 ROM 或模擬器存檔。
- `sw.js`（Service Worker）把 `models/` 和固定版本的 CDN 檔（EmulatorJS 4.2.3、onnxruntime-web、pinyin-pro）存在本機，先用存好的；網站自己的檔案先上網拿最新的。**換模型檔但檔名不變時，要把 `sw.js` 的 `MODELS` 版本號加一**，否則會繼續用舊的。
- 辨識紀錄（`sea2.log`）和萌典快取（`sea2.dict`）存在 IndexedDB（`sea2` → `kv`），不在 localStorage。
