# spec：求生地圖設定、隱私與持續優化

版本：v0.1｜日期：2026-12-29｜對象：taiwan-survival-map/taiwan-survival-map.github.io

**結論：** 不加登入，資料留在手機，用「加密備份檔」解決換手機和給家人的需求。第 1 期之前，建議先把地圖搬到獨立的免費網址。

## 最終目標（為什麼做）

- **給誰用：** 你、家人，以及公開網址的一般使用者。
- **場合：** 平時花幾分鐘設好約定；出事時可能斷網、沒電、手很抖。
- **成功樣貌：** 換手機不會弄丟約定，沒有人（包括網站經營者）拿得到使用者的個資，斷網時所有設定照常可用。

## 架構

```
[GitHub Pages：純靜態檔]        [國土測繪中心：線上底圖]
        |  網頁、手冊、點位             |  圖磚
        v                              v
+-- 使用者的手機瀏覽器 ---------------------------
|  設定畫面 --> store.js --> localStorage（明文，靠手機鎖保護）
|                  |
|                  +--> 匯出：密碼 + AES-GCM --> 備份檔 .txt
|                  +<-- 匯入：驗證通過才寫入 <--+
|                  +--> 列印：紙本家庭卡
|  Service Worker --> 離線快取（手冊、點位、看過的圖磚）
+-------------------------------------------------
        |  使用者自己決定傳給誰
        v
   家人的手機、隨身碟、紙本

沒有：帳號、後端、資料庫、流量統計
```

## 決策紀錄：不加 OAuth 登入

**決定（2026-12-29，David）：** 不加入。

原本的想法是「有個資，所以用 OAuth 比較好」。查證後方向相反：OAuth 只確認使用者是誰，不會保護資料；一旦要同步，就得有地方保管資料。

| 比較 | 只存手機＋備份檔（採用） | OAuth 登入＋雲端 |
| --- | --- | --- |
| 誰保管個資 | 使用者自己 | 你，或你選的雲端 |
| 斷網、災時 | 照常可用 | 登入和同步都要網路 |
| 要加的東西 | 沒有 | 後端、資料庫、刪除和外洩通知流程 |
| 換手機 | 匯出、匯入一次 | 自動同步 |

- **安全做法需要後端：** [RFC 10017](https://datatracker.ietf.org/doc/html/rfc10017) 對處理個資的瀏覽器應用，強烈建議由後端保管權杖。github.io 只有靜態檔，單靠它做不到。
- **GitHub 登入也一樣：** [GitHub 文件](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)的網頁流程換權杖時要 client\_secret，不能放在公開網頁裡。
- **什麼情況才重新考慮：** 有人實際需要兩支以上手機經常同步，而且備份檔不夠用，你也願意負責保管個資。屆時只做選用登入，資料先在手機加密再上傳，不登入的人功能不變。

## 查證結果：現在的做法有五個缺口

| 缺口 | 影響 | 處理 |
| --- | --- | --- |
| 同帳號的 github.io 網站共用儲存空間 | 空品網站和求生地圖[只差路徑，屬於同一個來源](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy?lang=en)，程式上讀得到、也刪得掉彼此的資料 | 第 0 期 |
| 設定檔壞掉時，重開一次就被空白覆蓋 | 約定全部消失，沒有提示 | 第 1 期 |
| 開兩個分頁會互相蓋掉 | 後存的分頁會清掉前一個分頁填的電話 | 第 1 期 |
| 沒有備份 | 換手機或清除瀏覽資料就不見 | 第 1 期 |
| 「位置只留在這支手機」說得太滿 | 看線上底圖時，國土測繪中心收得到圖磚請求，知道你在看哪一帶 | 第 1 期改文字 |

- **共用儲存空間目前沒有看到外洩：** 空品網站的程式沒有讀寫 localStorage，外部套件也鎖了版本和雜湊值。這是結構風險，以後同帳號每多一個網站就多一個。沒有在兩個公開網站上實測。
- **第二、三項已重現：** 用 Node 執行現有的 store.js 確認，沒有在實體手機上試。

## 本次任務

### 設定項目

| 項目 | 現在 | 要做的 | 期 |
| --- | --- | --- | --- |
| 會合點（3 個） | 有 | 加上改名 | 1 |
| 1991 約定電話 | 有 | 維持 | － |
| 外地聯絡人 | 1 位，不能直接撥 | 最多 3 位，各有「撥打」按鈕 | 1 |
| 備註 | 有 | 提醒不要寫身分證字號 | 1 |
| 匯出、匯入備份 | 沒有 | 加密檔，匯入前先預覽 | 1 |
| 保存狀態 | 只有一句提醒 | 顯示是否受瀏覽器保護、上次備份日期 | 1 |
| 清除 | 一個按鈕全刪 | 分成：只清約定、只清離線資料、全部清除 | 1 |
| 隱私說明 | 沒有獨立一段 | 放在「我的」裡，斷網也看得到 | 1 |
| 紙本家庭卡 | 沒有 | 一頁 A4，可列印 | 2 |
| 字體大小 | 沒有 | 標準、大 | 2 |
| 情境、離線縣市 | 有 | 維持 | － |

「我的」改成五個可收合區塊：家人約定、備份、離線資料、顯示、隱私與清除。資料來源移到最後。

### 備份檔規則

- **加密：** 用瀏覽器內建的 Web Crypto，不加套件。AES-GCM 加密，密碼用 PBKDF2-SHA256 跑 60 萬次（[OWASP 建議值](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)）。
- **忘記密碼救不回來：** 匯出畫面要直接寫明，並建議同時印紙本。
- **副檔名用 .txt：** Chrome 的分享功能[不接受 .json](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/webshare/share_service_impl.cc)。不能分享時改用下載。
- **手機裡的資料不加密：** 多一道密碼會拖慢緊急使用，所以靠手機螢幕鎖。這是取捨，隱私說明會寫出來。

```python
class Place(BaseModel):
    lat: float = Field(gt=19, lt=29)
    lng: float = Field(gt=115, lt=126)
    name: str = Field(max_length=60)

class Contact(BaseModel):
    name: str = Field(max_length=30)
    phone: str = Field(max_length=20)

class Settings(BaseModel):              # localStorage: survival-map.v2
    schema_version: Literal[2]
    scenario: Literal["war", "mountain", "river", "coast"]
    places: list[Place | None] = Field(min_length=3, max_length=3)
    phone: str = Field(max_length=20)   # 1991 約定電話
    contacts: list[Contact] = Field(max_length=3)
    note: str                           # 新打的上限 500 字，舊資料不截斷
    text_size: Literal["standard", "large"]
    last_backup_at: datetime | None

class BackupFile(BaseModel):            # 匯出的 .txt，內容是 JSON
    format: Literal["survival-map-backup"]
    version: Literal[1]
    iterations: Literal[600_000]
    salt: Base64Str
    iv: Base64Str
    data: Base64Str                     # 加密後的 Settings
```

### 隱私說明草稿（放進網頁）

> 這個網站沒有帳號，也沒有流量統計。會合點、電話和備註只存在這支手機的瀏覽器，網站經營者看不到。
>
> 有三種情況，別人會收到資料：
>
> 1. 開網頁時，GitHub 會記錄你的 IP 位址。
> 2. 看線上底圖時，國土測繪中心會收到你正在看的地圖範圍。
> 3. 按「導航」時，目的地座標會交給 Google 地圖。
>
> 這支手機沒有上鎖時，拿到手機的人看得到你的約定。備份檔要用密碼才能打開，忘記密碼就打不開。

GitHub 記錄 IP 的依據是 [GitHub Pages 說明](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。國土測繪中心保留多久紀錄沒有查到。

## 分期優化目標

| 期 | 目標 | 指標 | 現在 | 目標值 |
| --- | --- | --- | --- | --- |
| 0 | 隔離 | 同一個來源的其他網站數 | 至少 1 | 0 |
| 1 | 不弄丟 | 匯出、清除、匯入後欄位一致 | 沒有此功能 | 100% |
| 1 | 不外洩 | 個資出現在網路請求的次數 | 0 | 0 |
| 1 | 不外洩 | 自動連線的第三方主機 | 1（底圖） | 不超過 1 |
| 1 | 叫得到人 | 打開「我的」後，撥給聯絡人要按幾下 | 不能撥 | 1 |
| 2 | 看得懂 | 三位家人各自設好會合點和聯絡人 | 沒有測 | 3 人都在 3 分鐘內 |
| 2 | 無障礙 | axe 嚴重問題數 | 沒有測 | 0 |
| 2 | 開得快 | 首次下載量（gzip 估算，不含底圖） | 437 KB | 不超過 500 KB |
| 3 | 資料新 | 防空避難點資料年齡 | 約 18 個月（2025-06） | 不超過 6 個月 |

- **第 0 期：** 開一個免費的 GitHub organization，網址變成「組織名.github.io」。[免費組織可以用 Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)。舊網址留一頁說明和連結。
- **第 3 期：** 2026-12-29 查過後修正：不是 20 個縣市都有較新的檔，所以「6 個月內」只有部分縣市做得到。日期是平臺上的詮釋資料更新時間，內容有沒有跟著更新要看檔案。
  - **先換：** 臺北市（2026-12-07）、彰化縣（2026-12-18）。讀過官方檔的標題列和前幾筆，抽看的容量或座標和現有資料不同。
  - **試讀，不換：** 嘉義市（2026-12-01，讀得到，2,101 筆，通過門檻，下一版可以換）、屏東縣（2026-10-21，連不上）。
  - **有較新日期，還沒接：** 桃園市（2026-12-16，門牌欄有被試算表改成日期的內容，換了可能更差）、基隆市（2026-12-02，只有 ODS）、新竹縣（2026-09-28）、臺南市（2026-08-20，網站不讓程式讀）、雲林縣（2026-08-04）、苗栗縣（2026-03-20）。
  - **沒有較新的檔：** 宜蘭縣（檔案路徑是 2025-05）、高雄市（111 年）、花蓮縣（2024-07）、臺中市和嘉義縣（已下架）。
  - **沒查到或讀不到：** 新北市、新竹市、南投縣、澎湖縣、連江縣。
- **持續做法：** 不裝流量統計，所以靠三件事：每次推送自動測試、每月資料更新後重跑一次、每次改版用一支 iPhone 和一支 Android 走檢查表。

## 驗收標準（必須能自動驗證）

第 0、1 期。2026-12-29 在模擬手機的瀏覽器全部通過，並已上線。實體手機還沒測。

- [x] 匯出、清除、匯入後，所有欄位相同；結果寫到 02\_data/backup\_roundtrip.json：`npm run test:e2e`
- [x] 密碼錯，或檔案被改過一個位元組，匯入會失敗，原本的設定不變：`npm run test:e2e`
- [x] 備份檔裡搜尋不到測試用的姓名、電話和備註：`npm run test:e2e`
- [x] 從 v1 升級到 v2，欄位沒有遺失：`node --test tests/store.test.mjs`
- [x] 設定檔壞掉時保留原始內容並提示，不會被空白覆蓋：`node --test tests/store.test.mjs`
- [x] 兩個分頁各改一個欄位，兩個都留下：`npm run test:e2e`
- [x] 操作全部設定後，網路請求只到本站和 wmts.nlsc.gov.tw，而且沒有個資；結果寫到 02\_data/privacy\_audit.json：`npm run test:e2e`
- [x] 網頁設了內容安全政策（CSP），程式向其他主機連線會被擋下：`npm run test:e2e`
- [x] 隱私說明列出的外部服務，和程式裡實際的外部主機一致：`python -m pytest tests -k privacy`
- [x] 三種清除各自只刪該刪的；全部清除後，本站的 localStorage 和快取都是空的：`npm run test:e2e`
- [x] 伺服器關掉後，設定、匯出、匯入和隱私說明都能用：`npm run test:e2e`
- [x] 每位聯絡人都有正確的撥打連結，360 寬不會左右捲動，按鈕至少 44 px：`npm run test:e2e`
- [x] 所有測試通過：`python -m pytest -q tests && node --test tests/store.test.mjs && npm run test:e2e`，結果寫到 02\_data/test\_results.json

第 2 期。2026-12-29 在模擬手機的瀏覽器通過，當天已上線。

- [x] 家庭卡有全部約定，沒填的留底線，欄位填到最長也是一張 A4：`node --test tests/phase2.test.mjs`
- [x] 關掉家庭卡後，列印區不留個資；斷網也能印：`node --test tests/phase2.test.mjs`
- [x] 大字在 360、390、1280 寬都不會左右捲動或切字：`node --test tests/phase2.test.mjs`
- [x] axe 嚴重問題 0（21 個畫面）；結果寫到 02\_data/a11y.json：`node --test tests/phase2.test.mjs`
- [x] 首次下載量不超過 500 KB；結果寫到 02\_data/download\_size.json：`node --test tests/phase2.test.mjs`
- [ ] 三位家人各自在 3 分鐘內設好會合點和聯絡人（要真人測，不能自動驗證）

第 3 期。2026-12-29 已上線。

- [x] 筆數少於現有的七成，或可用座標不到 95%，就不換；屋主姓名和電話不會留下：`python -m pytest tests -k county`
- [x] 上線後第一次更新，臺北市（22,094 筆）和彰化縣（3,028 筆）換成新檔，並抽查地圖

## 可以自行決定

- 畫面排版、文字細節、區塊順序。
- 測試寫法和測試用套件，例如 axe-core。
- 內容安全政策的細部設定、錯誤訊息。
- 備份檔檔名、列印版面。

## 必須停下來問我

- 換網址、開新的 GitHub organization，或停用舊網址。
- 任何一版放上公開網站之前。
- 把個資送出手機的任何功能，包括登入、同步、短網址分享。
- 加流量統計、錯誤回報服務、付費服務或自訂網域。
- 新增會蒐集的欄位，或改變現有欄位的意思。

## 已知限制與背景

### 個資法（不是法律意見）

條文看的是[全國法規資料庫](https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=I0050021)，2025-11-11 修正版。該次修正的條文，施行日期還是「由行政院定之」。

- **只存手機：** 使用者記自己家人的電話，屬於第 51 條「單純個人或家庭活動」，不適用個資法。網站沒有取得資料，所以我判讀你沒有蒐集行為。
- **如果改成雲端：** 自然人也算「非公務機關」，要有合法事由（第 19 條）、告知（第 8 條）、刪除（第 11 條）和外洩通知（第 12 條）。
- **聯絡人是第三人：** 資料不是本人提供的，還要看第 9 條的告知義務。
- **備註可能有藥名、過敏：** 病歷、醫療、健康檢查資料原則上不得蒐集（第 6 條）。這是不上雲端最重的理由。
- **不能靠家庭活動免責：** [國發會 2019 年函釋](https://laws.gov.taipei/Law/Interpretation/Content/FE367127)認為，可供不特定人瀏覽的族譜網站不算單純家庭活動。那個案例是公開個資，和私人同步不完全相同。

### 手機瀏覽器

- **iPhone 會自動清資料：** Safari 連續使用 7 天都沒有碰這個網站，就可能刪除資料；[加到主畫面的另外計算，正常情況不會被刪](https://webkit.org/?p=10218)。
- **iPhone 主畫面版和 Safari 不共用資料：** WebKit 工程師 2022 年說這是[刻意的設計](https://bugs.webkit.org/show_bug.cgi?id=181849)。所以畫面要提示「先加入主畫面，再填資料」。
- **從 LINE 點開可能存到另一個地方：** 這是推論，還沒實測。LINE 支援在網址加上 [openExternalBrowser=1](https://developers.line.biz/en/docs/line-login/using-line-url-scheme/)，改用外部瀏覽器開，傳給家人時建議用這種連結。
- **要求保護資料不一定會成功：** 瀏覽器可能拒絕 [persist()](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) 要求，所以保存狀態只能如實顯示。

### 程式

- **隱私說明不能做成另一個網頁：** 現在的離線程式會把站內所有網址都導回地圖首頁，所以放在「我的」分頁裡。
- **換網址不會帶走設定：** 新網址是另一個來源，已經填過的人要重填，或先匯出再匯入。地圖今天才上線，現在搬影響最小。
- **實作時：** 把這份存成 03\_docs/spec\_settings.md，不要覆蓋原本的 spec.md。

### 還沒驗證

- 實體 iPhone、Android 的定位、斷網、匯出和匯入。
- PBKDF2 跑 60 萬次在舊手機要多久。
- 組織名稱是否可用，以及舊網址能不能自動轉址。
