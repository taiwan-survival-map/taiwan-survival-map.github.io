// 隱私說明。HOSTS 要和程式實際用到的外部主機一致，有測試檢查。
import { en, t } from './i18n.js';
import { support } from './support.js';

export const HOSTS = {
  auto: ['wmts.nlsc.gov.tw'], // 看線上底圖時自動連線
  tap: ['www.google.com'], // 按「導航」才開
  link: ['adr.npa.gov.tw', 'data.gov.tw', 'maps.nlsc.gov.tw'], // 一般連結，點了才開
  pay: ['vocus.cc', 'p.ecpay.com.tw', 'portaly.cc'], // 按「贊助作者」才開，只會用到填好網址的那一家
};
const pay = support();
export const PRIVACY = `<p>這個網站沒有帳號，也沒有流量統計。會合點、電話和備註只存在這支手機的瀏覽器，網站經營者看不到。</p>
<p>有${pay ? '四' : '三'}種情況，別人會收到資料：</p>
<ol><li>開網頁時，GitHub 會記錄你的 IP 位址。</li>
<li>看線上底圖時，國土測繪中心會收到你正在看的地圖範圍。</li>
<li>按「導航」時，目的地座標會交給 Google 地圖。</li>${pay ? `\n<li>按「贊助作者」時，會開啟${pay.name}的付款頁，你在那裡填的資料由${pay.name}處理。</li>` : ''}</ol>
<p>定位只用來算距離和產生座標，不會存下來。點手冊的來源連結，會開啟那個網站。</p>
<p>指南針只讀手機的方向來畫畫面，不會存下來，也不會送出去。雷雨計時只在這支手機記下最後一次雷聲的時間。</p>
<p>演練的進度要你同意才會存，也只存在這支手機。裡面是每座烽火台練到哪裡、下次日期、上次的題號和翻過的小卡，不含位置和你選的答案。這支手機也會記下你看過操作教學沒有。「只清約定」不會清掉這兩樣，「全部清除」會。</p>
<p>手機沒有上鎖時，拿到手機的人看得到你的約定。備份檔要用密碼才能打開，忘記密碼就打不開。</p>`;

const english = () => `<p>This site has no accounts and keeps no visitor statistics. Meeting points, phone numbers and notes stay in this phone's browser. The people who run the site can't see them.</p>
<p>Other parties receive data in ${pay ? 'four' : 'three'} cases:</p>
<ol><li>When you open the page, GitHub records your IP address.</li>
<li>When you use the online map, Taiwan's National Land Surveying and Mapping Center receives the area you are looking at.</li>
<li>When you press “Directions”, the coordinates of the place go to Google Maps.</li>${pay ? `\n<li>When you press “Support the author”, a payment page of ${t(pay.name)} opens. ${t(pay.name)} handles what you enter there.</li>` : ''}</ol>
<p>Your position is used only to work out distances and show coordinates. It isn't saved. A source link opens that website.</p>
<p>The compass reads your phone's direction only to draw the screen. It isn't saved or sent. The thunder timer saves only the time of the last thunder, on this phone.</p>
<p>Drill progress is saved only if you agree, and only on this phone. It holds how far you got, the next date, the last question numbers and the cards you turned over, not your position or answers. This phone also remembers whether you have seen the guide to using the map. “Clear only my plan” keeps both. “Clear everything” removes them.</p>
<p>If your phone isn't locked, anyone holding it can see your plan. A backup file opens only with its password. If you forget the password, it can't be opened.</p>`;
/** 目前語言的隱私說明。中文改了，英文也要一起改，有測試檢查兩邊的段落數。 */
export const privacyHtml = () => (en() ? english() : PRIVACY);
