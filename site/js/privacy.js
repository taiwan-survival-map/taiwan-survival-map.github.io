// 隱私說明。HOSTS 要和程式實際用到的外部主機一致，有測試檢查。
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
<p>演練的進度要你同意才會存，也只存在這支手機。裡面是每座烽火台練到哪裡、下次日期、上次的題號和翻過的小卡，不含位置和你選的答案。「只清約定」不會清掉它，「全部清除」會。</p>
<p>手機沒有上鎖時，拿到手機的人看得到你的約定。備份檔要用密碼才能打開，忘記密碼就打不開。</p>`;
