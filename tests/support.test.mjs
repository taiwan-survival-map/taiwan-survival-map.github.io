import assert from 'node:assert/strict';
import test from 'node:test';
import { HOSTS, PRIVACY } from '../site/js/privacy.js';
import { PLATFORMS, SUPPORT_URL, support, supportHtml } from '../site/js/support.js';

test('贊助網址：留空或貼錯都不產生連結', () => {
  assert.ok(SUPPORT_URL === '' || support(), '網址有填，但不是認得的贊助網址');
  for (const bad of ['', '   ', 'abc', 'http://p.ecpay.com.tw/ABC1234', 'https://p.ecpay.com.tw/', 'https://p.ecpay.com.tw.example.com/ABC1234', 'https://example.com/ABC1234', 'https://a@p.ecpay.com.tw/ABC1234', 'https://p.ecpay.com.tw:8443/ABC1234', 'https://portaly.cc/someone', 'https://constructor/ABC', 'javascript:alert(1)', 'https://p.ecpay.com.tw/A"onclick="x']) assert.equal(support(bad), null, bad);
  assert.deepEqual(support('https://vocus.cc/pay/donate/@victoryourself?donateSourceType=exclusiveLink'), { link: 'https://vocus.cc/pay/donate/@victoryourself?donateSourceType=exclusiveLink', name: '方格子' });
  assert.equal(support('https://vocus.cc/@victoryourself'), null);
  assert.deepEqual(support(' https://p.ecpay.com.tw/ABC1234 '), { link: 'https://p.ecpay.com.tw/ABC1234', name: '綠界' });
  assert.deepEqual(support('https://portaly.cc/some-one/support?x=1'), { link: 'https://portaly.cc/some-one/support?x=1', name: 'Portaly' });
  assert.match(supportHtml(support('https://portaly.cc/some-one/support')), /target="_blank" rel="noopener noreferrer"[\s\S]*會開啟Portaly的付款頁/);
});
test('隱私說明列出的贊助平台和程式一致，文字沒有漏填的變數', () => {
  assert.deepEqual([...HOSTS.pay].sort(), Object.keys(PLATFORMS).sort());
  assert.ok(!PRIVACY.includes('${'));
});
