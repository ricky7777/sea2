# sea2 — 大航海時代 II（MD 中文版）× 地理學習

最後更新：2026-12-18

## 目標

- 讓 9 歲的兒子在**自家私人 Chromebook** 上玩 MD 版大航海時代 II（中文版 ROM，自有、僅家用，不散布）。
- 搭配「地理輔助工具」：滑鼠移過去或點擊港口，顯示**繁體中文＋右側直排注音**和簡單說明。

## 已確定的決策

| 項目 | 決定 |
|---|---|
| 執行方式 | **方案 C：網頁版模擬器**（EmulatorJS + Genesis Plus GX wasm）。C 不順才退回 **方案 A：Android RetroArch** |
| 不做 | 真正的 porting（改寫遊戲），工程量是好幾個月，而且等於重製原作 |
| ROM 處理 | 從不放進 repo 或網站。每次從 Chromebook 本機選檔，只在瀏覽器內讀取（之後會加 IndexedDB 快取） |
| 注音 | HTML `<ruby>` + 開源注音字型（如「源泉注音圓體」，OFL）；破音字逐詞人工標注，**完成後需家長抽查** |
| 文字難度 | 小三程度，地名和說明全部加注音，每張卡 1～2 句 |
| 地名 | 以**遊戲內中文譯名**為主，旁邊附現代名稱和國家 |

## 目前進度

- [x] 效能測試頁 `index.html`：選擇本機 ROM → 用 EmulatorJS 執行 → 顯示 fps（綠 ≥57、黃 50–56、紅 <50）
- [x] `.gitignore` 排除 `rom/`、`*.gen`、`*.smd`、`*.bin`（⚠️ `.md` 副檔名的 ROM 跟 Markdown 衝突，無法排除，**ROM 請放 `rom/` 或不要放進專案資料夾**）
- [x] 私人 repo：https://github.com/ricky7777/sea2
- [ ] **部署**：GitHub Pages 失敗，免費方案的私人 repo 不支援（HTTP 422）→ 見下方「待辦 1」
- [ ] **Chromebook 效能測試**：尚未進行，測試頁也還沒實際跑過

## 待辦（依順序）

### 1. 選一種部署方式（你來處理）

| 方法 | repo 私人？ | 費用 | 步驟 |
|---|---|---|---|
| **Cloudflare Pages**（推薦） | ✅ | 免費 | dash.cloudflare.com → Workers & Pages → Create → Pages → Connect to Git → 授權 GitHub、選 `sea2` → Framework: None、Build command 留空、Output directory `/` → Deploy。之後每次 push 都會自動部署 |
| repo 改公開 + GitHub Pages | ❌（裡面沒有 ROM） | 免費 | `gh repo edit ricky7777/sea2 --visibility public --accept-visibility-change-consequences`，再開 Pages（main / root） |
| 升級 GitHub Pro | ✅ | 約 US$4／月 | 升級後開 Pages |

想先快速測試的話：在 Mac 上 `cd ~/code/sea2 && python3 -m http.server 8000`，Chromebook 連同一個 Wi-Fi，開 `http://<Mac IP>:8000`，測完按 Ctrl+C 關掉。

### 2. Chromebook 效能測試

1. 開部署好的網址 → 「選擇 ROM 檔」
2. 玩 3～5 分鐘，**一定要包含航海畫面**
3. 記下：fps 顏色、最低 fps、聲音有沒有斷斷續續、Chromebook 型號
4. 結果：
   - 綠色、聲音順 → 繼續做 C
   - 黃色或紅色 → 回報型號，先調整設定（關著色器等），還是不行就改用方案 A

### 3. 準備資料（你來處理）

- 遊戲內港口的**中文名稱**：拍幾張港口或地圖畫面，或者讓 Claude 先列一份常見譯名，你再對照修正

### 4. 第一版正式頁面（約 1.5～2 天）

- 左邊：模擬器（ROM 用 IndexedDB 記住，不用每次重選）
- 右邊：真實世界地圖 + 港口標點，hover 或點擊後顯示小卡
  - 遊戲譯名（注音）／現代名稱／國家／洲／1～2 句說明／遊戲特產
- 「我去過了」蓋章收集

### 5. 之後

- 測驗模式（+0.5～1 天）
- 讀模擬器 RAM，進港時自動切換到該港口的小卡（3～5 天，需要先研究，不保證成功）

## 給下次接手的 Claude

- 從「待辦」裡第一個沒打勾的項目繼續。
- 測試頁的 fps 是從 `EJS_emulator.gameManager.getFrameNum()` 讀的（有 try 保護，讀不到會改顯示瀏覽器 rAF fps）。這個 API 還沒實測過，如果數字怪怪的先查這裡。
- 任何 commit 都不能包含 ROM。
