import { t } from './i18n.js';
import { esc } from './util.js';

// 贊助連結。只開新分頁到收款平台，付款全在平台完成，這個網站不碰卡號，也不記錄誰按過。
// 把平台給的贊助網址貼在下一行的引號裡。留空就整塊不顯示。
export const SUPPORT_URL = 'https://vocus.cc/pay/donate/@victoryourself?donateSourceType=exclusiveLink';

// 只接受這些平台的贊助網址，貼錯就當作沒填，不會把人帶到別的地方。換平台時在這裡加一行，privacy.js 的 HOSTS 也要加
export const PLATFORMS = {
  'vocus.cc': { name: '方格子', path: /^\/pay\/donate\/@[A-Za-z0-9._-]+$/ },
  'p.ecpay.com.tw': { name: '綠界', path: /^\/[A-Za-z0-9]+$/ },
  'portaly.cc': { name: 'Portaly', path: /^\/[A-Za-z0-9._-]+\/support$/ },
};
export function support(text = SUPPORT_URL) {
  try {
    const url = new URL(text.trim()), site = Object.hasOwn(PLATFORMS, url.host) && PLATFORMS[url.host];
    return site && url.protocol === 'https:' && !url.username && site.path.test(url.pathname) ? { link: url.origin + url.pathname + url.search, name: site.name } : null;
  } catch { return null; }
}

export const supportHtml = ({ link, name }) => `<p>${t('全部功能都免費。覺得有幫助，可以贊助作者繼續維護這張地圖。')}</p>
    <div class="row"><a class="btn main" id="support" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${t('贊助作者')}</a></div>
    <p class="quiet">${t('會開啟{name}的付款頁，這個網站不經手卡號。這是給作者個人的贊助，不是公益捐款，不能抵稅。', { name: t(name) })}</p>`;
