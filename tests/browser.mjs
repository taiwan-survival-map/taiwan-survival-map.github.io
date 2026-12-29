// 找得到就用環境變數 CHROME_PATH 指定的瀏覽器，否則用 Playwright 自己下載的
import { chromium } from 'playwright-core';
export const launch = () => chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--disable-gpu'] });
