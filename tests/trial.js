// 只有試用頁有這個檔案：假的定位、不會真的撥號、最上面標明是試用
{
  const spot = { latitude: 25.0418, longitude: 121.5436, accuracy: 18 };
  const english = () => document.documentElement.lang === 'en';
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: (ok) => setTimeout(() => ok({ coords: spot }), 400) } });
  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div');
    const write = () => { bar.textContent = english() ? 'Trial: fixed location in Taipei, no calls are made' : '試用版：定位固定在臺北忠孝復興，不會撥出電話'; };
    bar.style.cssText = 'position:fixed;inset:0 0 auto;z-index:1500;height:26px;font:13px/26px system-ui,sans-serif;text-align:center;background:#141614;color:#fff';
    write(); new MutationObserver(write).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    document.body.append(bar);
    document.documentElement.style.setProperty('--top', '26px');
  });
  addEventListener('click', (e) => {
    // claude.ai 的頁面要先問過，才讀得到手機方向
    if (e.target.closest?.('[data-kit=compass], [data-act=compass]')) window.claude?.use?.('permissions').then((p) => p?.request(['motion'])).catch(() => {});
    const a = e.target.closest?.('a[href^="tel:"]');
    if (!a) return;
    e.preventDefault();
    const n = document.querySelector('#notice'), to = a.getAttribute('href').slice(4);
    n.textContent = english() ? `This trial makes no calls. The real site calls ${to}.` : `試用版不會撥出。正式網站會打 ${to}。`; n.hidden = false;
    setTimeout(() => { n.hidden = true; }, 5000);
  }, true);
}
