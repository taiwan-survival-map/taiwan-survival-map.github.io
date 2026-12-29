# spec：台灣求生互動地圖
版本：v0.1｜日期：2026-12-29｜repo：taiwan-survival-map/taiwan-survival-map.github.io（2026-12-29 從 githubde1017/taiwan-survival-map 搬來）｜設定與隱私見 spec_settings.md

## 最終目標（為什麼做）
給自己和家人用，也能當作品集展示。登山、戲水出事或遇到空襲時，用手機打開就知道第一個動作、最近的避難點，以及要念給 119 的位置。成功的樣子是手機斷網時還開得起來。

## 本次任務
- 把「台灣野外求生手冊」做成手機優先的靜態網站，可放在 github.io，不用主機、不用金鑰。
- 四個情境（戰時、山區、溪谷、海岸），每個情境先列第一個動作，再放完整章節和來源連結。
- 點位：防空避難設施、避難收容所，列出最近的幾處、方向和直線距離。
- 報位置：經緯度、TWD97 二度分帶、鄉鎮、誤差，一鍵複製。
- 我的約定：三個會合點、1991 約定電話、外地聯絡人，只存在手機。
- 離線：手冊、收容處所、行政區界自動存好；防空避難點依縣市下載。
- 山區可通訊點：最近的幾點、步道名稱、里程和可用的電信業者。

不在範圍內：軍事設施或部隊位置、即時警報、帳號登入、後端伺服器、路線規劃、改寫手冊內容。

## 架構
```
官方開放資料 ──fetch_data.py──► snapshot.py（丟掉姓名電話、檢查座標）──► 02_data/snapshot/*.csv
手冊 Markdown ────────────────────────────────────────────┐            │
                                                          ▼            ▼
                                       build_handbook.py   build_data.py         
                                                          └────► site/data/*.json ──build_sw.py──► site/sw.js
手機瀏覽器 ◄── github.io（純靜態）                                        
   ├─ Leaflet 地圖：有網路用國土測繪中心圖磚，沒網路用內建行政區界
   ├─ Service Worker：離線快取
   └─ localStorage：會合點、電話（不上傳）
```

## 驗收標準（必須能自動驗證）
- [x] 回報過座標有誤的 37 筆收容處所都不在地圖上：`python -m pytest tests/test_data.py -k reported`
- [x] 每個點都落在它的行政區內（容許約 1 公里）：`python -m pytest tests/test_data.py -k every`，明細在 02_data/data_quality.json
- [x] 網站檔案沒有管理人、屋主姓名格式和手機號碼：`python -m pytest tests/test_data.py -k "personal or owner"`
- [x] 臺東縣、金門縣的防空避難點不在會進 repo 的檔案裡：`python -m pytest tests/test_data.py -k held`
- [x] 手冊文字和來源連結與原稿一致：`python -m pytest tests/test_data.py -k handbook`
- [x] TWD97 換算與 pyproj 相差不到 1 公尺：`node --test tests/util.test.mjs`
- [x] 360、390、768、1280 寬都不會左右捲動，按鈕高度至少 44 px：`npm run test:e2e`
- [x] 伺服器關掉後重新整理，手冊、附近清單、下載過的縣市都還在：`npm run test:e2e`
- [x] 設會合點時，正在打的電話不會被重畫弄丟：`npm run test:e2e`
- [x] 個人約定從來沒有出現在任何網路請求裡：`npm run test:e2e`
- [ ] 真機（iPhone、Android）開啟、定位、斷網各一次：上線後手動確認
- [x] 官方資料下載可用，可通訊點有名稱、業者，而且在標示的縣市內：`python -m pytest tests/test_data.py -k signals`
- [x] 官方圖磚在公開網址載得到：2026-12-29 用雲端瀏覽器開公開網址看過
- [x] 所有測試通過：`python -m pytest -q tests && npm run test:e2e`，結果寫入 02_data/test_results.json

## 可以自行決定
畫面排版、顏色、圖層合併方式、快取策略、測試工具、套件的小版本、錯誤訊息文字。

## 必須停下來問我
- 換 repo、換網址，或公開更多資料。
- 公開版要不要放臺東縣、金門縣的防空避難點（授權還沒查到）。
- 改變個人資料的存放方式，例如雲端同步。
- 新增付費服務、需要金鑰的服務，或流量統計。
- 改寫手冊的做法或數字。

## 已知限制與背景
- **防空避難點較舊：** 2025-06-19 由 [kiang/npa.gov.tw](https://github.com/kiang/npa.gov.tw)（MIT）整理自警政署公開地圖。警政署網站之後改版，沒有全國單一下載檔。20 個縣市在政府資料開放平臺各有自己的資料集，第二版可改接這些來源。
- **山區可通訊點：** 1,416 點，官方資料日期 2026-12-02，由每月更新程式下載。位置、業者照官方標示，沒有實地驗證。
- **離線底圖沒有道路和地形：** 國土測繪中心有可離線使用的 MBTiles（資料集 33384，開放授權），檔案大小還沒確認，第二版再評估。OpenStreetMap 官方圖磚禁止離線下載，所以沒有採用。
- **沒有收錄：** 醫院、山屋、危險水域、海岸危險區。沒有找到同時涵蓋全台、有座標、授權清楚的官方檔。
- **手冊數字沒有逐字核對官方原文：** 網頁每個情境都有標示。
- **手冊是 2026-12-29 的版本（含「被盤查或拘留」）：** 手冊之後改了，要重新匯出，用 `01_src/import_handbook.py` 匯入再產生一次。
- **iPhone：** Safari 可能清掉久未使用的離線資料，畫面有提醒加入主畫面。
