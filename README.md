# 台灣求生地圖

網址：https://taiwan-survival-map.github.io/

登山、戲水出事或遇到空襲時，用手機看第一個動作、最近的避難點，和要念給 119 的位置。開過一次後，沒有網路也能開。

```mermaid
flowchart LR
  A[官方開放資料] --> B[fetch_data.py] --> C[snapshot.py 清理和檢查座標] --> D[build_data.py]
  H[手冊 Markdown] --> I[build_handbook.py]
  D --> S[site 靜態網站]
  I --> S
  S --> P[手機瀏覽器，離線快取]
```

## 快速啟動
- **Windows：** 雙擊 `start.bat`（需要 Python）。
- **Docker：** `docker compose up -d`，開 http://localhost:8123 。

手機的定位和離線功能只在 https 或 localhost 有作用，用區域網路 IP 開會少這兩項。

## 重新產生資料
```
pip install -r requirements.txt
python 01_src/fetch_data.py          # 下載官方最新的收容處所、可通訊點，和臺北、彰化、嘉義市的防空避難點；失敗就沿用舊資料
python 01_src/build_data.py          # 公開版。加 --all 會放進臺東、金門，只能自己用
python 01_src/import_handbook.py 匯出檔.md  # 手冊改版時才需要
python 01_src/build_handbook.py
python 01_src/build_english.py       # 英文做法對照手冊，手冊改過的條目自動改顯示中文，結果在 02_data/english_check.json
python 01_src/build_drills.py        # 演練題目對照手冊，對不上的自動下架，結果在 02_data/drill_check.json
python 01_src/build_sw.py            # 一定要最後執行，離線版本號才會更新
```

## 測試
```
npm install && npx playwright-core install chromium
python -m pytest -q tests && npm run test:e2e
```

## 資料來源
| 資料 | 來源 | 授權 | 日期 |
| --- | --- | --- | --- |
| 避難收容處所 | [內政部消防署](https://data.gov.tw/dataset/73242) | 政府資料開放授權條款-第1版 | 2025-12-16 |
| 防空避難設施 | [內政部警政署](https://adr.npa.gov.tw/)，由 [kiang/npa.gov.tw](https://github.com/kiang/npa.gov.tw) 整理 | 20 個縣市在開放平臺有同類資料集；整理程式為 MIT | 2025-06-19；臺北市、彰化縣、嘉義市每月下載官方檔 |
| 山區可通訊點 | [農業部林業及自然保育署](https://data.gov.tw/dataset/106640) | 政府資料開放授權條款-第1版 | 2026-12-02 |
| 行政區界和中英文地名 | [內政部國土測繪中心](https://data.gov.tw/dataset/7441)，經 [taiwan-atlas](https://github.com/dkaoster/taiwan-atlas) 簡化，只留鄉鎮界線和名稱 | 政府資料開放授權條款-第1版；taiwan-atlas 為 MIT | 2021-09-20 |
| 線上底圖 | [國土測繪圖資服務雲](https://maps.nlsc.gov.tw/) EMAP5_OPENDATA，免申請 | 政府資料開放授權條款-第1版 | 即時 |

臺東縣和金門縣的防空避難點還沒查到授權，放在 `02_data/held/`，`.gitignore` 擋著不進 repo，有測試檢查。

座標檢查結果和不顯示的原因在 `02_data/data_quality.json`。

## 隱私
會合點、電話和備註只存在使用者的瀏覽器，沒有後端，也沒有流量統計。網頁裡的隱私說明在 `site/js/privacy.js`，外部服務有增減時要一起改，有測試檢查。

備份檔用密碼加密（AES-GCM、PBKDF2-SHA256 60 萬次），忘記密碼就打不開。設定功能的規格在 `03_docs/spec_settings.md`。

## 英文版
- **介面文字：** 程式裡寫中文，英文對照在 `site/js/en.js`。新增或改中文時要一起改，有測試檢查缺漏。
- **急救和避難做法：** 寫在 `02_data/english/advice.json`，每句都要有來源網址和原句，英文是我們寫的，不是官方翻譯。查不到依據的句子保留中文並標明。
- **手冊改過以後：** 對應的英文會自動收起來，改顯示中文。看過新的中文、確認英文還成立，再跑 `python 01_src/build_english.py --reviewed`。
- **還沒翻：** 完整手冊、演練題目、家庭卡內容和資料集說明。

## 演練
題目在 `02_data/drills.json`，格式在 `01_src/drill_models.py`，規格在 `03_docs/spec_drill.md`。正確答案只能引用手冊原句；手冊「來源互相矛盾」多一個主題時，演練會先關閉，看過後把主題加進 `known_conflicts` 才會再開。

## 版本
- v0.13（還沒上線）：英文版第一版。右上角「中文 / EN」切換，翻了按鈕、第一個動作、急救做法、避難點和報位置；報位置另外列出可以給人看或照念的中文。
- 2026-12-30 v0.12：搜尋修正。手冊沒有的說法按送出停在「手冊沒有」和 119，不打開也不列會誤導的做法；一個字不自動打開。
- 2026-12-30 v0.11：指南針的刻度不再壓到「東南西北」的字，測試會量兩者的距離。
- 2026-12-29 v0.10：手機小工具。求救信號燈和指南針在「報位置」，雷雨計時在手冊「打雷」一節；工具一開始就能用，翻過的小卡只換指南針盤面。程式在 `site/kit/`，測試在 `tests/kit.test.mjs`。
- 2026-12-29 v0.9：「我的」最後加「支持這張地圖」，連到方格子的贊助頁。網址在 `site/js/support.js`，留空就不顯示。
- 2026-12-29 v0.8：第一個畫面加上 119 按鈕，按了叫出手機撥號畫面並切到「報位置」；矮螢幕的定位鍵不再被情境按鈕蓋住。
- 2026-12-29 v0.7：演練加入 8 座烽火台、24 題、12 張小卡和間隔複習，畫面重做；答應才在手機存進度。
- 2026-12-29 v0.6：介面優化。搜尋得到做法和避難點名稱，手冊沒有的先給 119；誤觸地圖不換座標；最近的點編號；返回鍵一層一層退；手冊黏在一起的清單分行。
- 2026-12-29 v0.5：演練模式第 1 期，8 題計分、2 題討論，從「做法」分頁進入。
- 2026-12-29 v0.4：手冊逐條對照官方原句（`python 01_src/ledger.py`，結果在 `02_data/verify/手冊逐條核對.csv`）；每筆避難點看得到來源和日期；更新失敗或筆數大幅變動會顯示；舊檔有、新清冊沒有的大型地點用空心圓標示；收容處所地址不再重複行政區。
- 2026-12-29 v0.3.1：嘉義市的防空避難點改接官方新檔。
- 2026-12-29 v0.3：紙本家庭卡、字體大小、無障礙檢查；臺北市和彰化縣的防空避難點改接警察局的新檔，當天已換。
- 2026-12-29 v0.2：搬到獨立網址；加密備份、三位聯絡人一鍵撥打、隱私說明、分項清除；修正存檔壞掉和開兩個分頁時會弄丟約定。
- 2026-12-29 v0.1：第一版。
