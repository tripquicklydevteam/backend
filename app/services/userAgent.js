/**
 * Small, dependency-free User-Agent parser for the audit log.
 *
 * parseUserAgent(ua, hints?) → {
 *   browser, browserVersion, engine,
 *   os, osVersion,
 *   deviceType: 'desktop' | 'mobile' | 'tablet' | 'bot' | 'api-client' | 'unknown',
 *   deviceVendor, deviceModel,
 *   clientType: 'browser' | 'app' | 'api-client' | 'bot' | 'unknown',
 *   isBot
 * }
 * `hints` = browser Client Hints (sec-ch-ua-platform, sec-ch-ua-mobile, sec-ch-ua-model, sec-ch-ua-platform-version).
 */

const first = (re, s) => { const m = re.exec(s); return m ? m[1] : null; };
const ver = (v) => (v ? String(v).replace(/_/g, '.').replace(/^(\d+(?:\.\d+)?(?:\.\d+)?).*$/, '$1') : null);

const BOTS = [
  [/googlebot/i, 'Googlebot'], [/bingbot/i, 'Bingbot'], [/yandex(bot)?/i, 'YandexBot'], [/duckduckbot/i, 'DuckDuckBot'], [/baiduspider/i, 'Baiduspider'],
  [/facebookexternalhit|facebot/i, 'Facebook'], [/twitterbot/i, 'Twitterbot'], [/linkedinbot/i, 'LinkedInBot'], [/slackbot/i, 'Slackbot'], [/whatsapp/i, 'WhatsApp'],
  [/telegrambot/i, 'TelegramBot'], [/discordbot/i, 'Discordbot'], [/applebot/i, 'Applebot'], [/ahrefsbot/i, 'AhrefsBot'], [/semrushbot/i, 'SemrushBot'],
  [/gptbot/i, 'GPTBot'], [/claudebot|claude-web/i, 'ClaudeBot'], [/uptimerobot/i, 'UptimeRobot'], [/pingdom/i, 'Pingdom'], [/headlesschrome/i, 'Headless Chrome'],
  [/lighthouse/i, 'Lighthouse'], [/\b(bot|crawler|spider|crawling)\b/i, 'Bot'],
];

const API_CLIENTS = [
  [/^Dart\/([\d.]+)/i, 'Dart / Flutter', 'app'],
  [/^okhttp\/([\d.]+)/i, 'OkHttp (Android)', 'app'],
  [/CFNetwork\/([\d.]+)/i, 'CFNetwork (iOS app)', 'app'],
  [/^Expo\/([\d.]+)|ReactNative|react-native/i, 'React Native', 'app'],
  [/PostmanRuntime\/([\d.]+)/i, 'Postman', 'api-client'],
  [/insomnia\/([\d.]+)/i, 'Insomnia', 'api-client'],
  [/^curl\/([\d.]+)/i, 'curl', 'api-client'],
  [/^Wget\/([\d.]+)/i, 'Wget', 'api-client'],
  [/^axios\/([\d.]+)/i, 'axios', 'api-client'],
  [/node-fetch\/([\d.]+)|^node\b|undici/i, 'Node.js', 'api-client'],
  [/python-requests\/([\d.]+)/i, 'Python requests', 'api-client'],
  [/^python-urllib\/([\d.]+)|aiohttp\/([\d.]+)|httpx\/([\d.]+)/i, 'Python', 'api-client'],
  [/^Go-http-client\/([\d.]+)/i, 'Go', 'api-client'],
  [/^Java\/([\d.]+)|Apache-HttpClient\/([\d.]+)/i, 'Java', 'api-client'],
  [/^GuzzleHttp\/([\d.]+)/i, 'PHP Guzzle', 'api-client'],
  [/^Thunder Client/i, 'Thunder Client', 'api-client'],
];

function detectBrowser(ua) {
  const tests = [
    [/EdgA?\/([\d.]+)|Edg(?:iOS)?\/([\d.]+)/, 'Edge'],
    [/OPR\/([\d.]+)|Opera\/([\d.]+)|OPiOS\/([\d.]+)/, 'Opera'],
    [/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
    [/UCBrowser\/([\d.]+)/, 'UC Browser'],
    [/YaBrowser\/([\d.]+)/, 'Yandex Browser'],
    [/Vivaldi\/([\d.]+)/, 'Vivaldi'],
    [/Brave\/([\d.]+)/, 'Brave'],
    [/DuckDuckGo\/([\d.]+)/, 'DuckDuckGo'],
    [/FBAN|FBAV\/([\d.]+)/, 'Facebook in-app'],
    [/Instagram ([\d.]+)/, 'Instagram in-app'],
    [/MiuiBrowser\/([\d.]+)/, 'MIUI Browser'],
    [/FxiOS\/([\d.]+)|Firefox\/([\d.]+)/, 'Firefox'],
    [/CriOS\/([\d.]+)/, 'Chrome'],
    [/Chrome\/([\d.]+)/, 'Chrome'],
    [/Trident\/.*rv:([\d.]+)|MSIE ([\d.]+)/, 'Internet Explorer'],
    [/Version\/([\d.]+).*Safari\//, 'Safari'],
    [/Safari\//, 'Safari'],
  ];
  for (const [re, name] of tests) {
    const m = re.exec(ua);
    if (m) {
      let v = m.slice(1).find(Boolean) || null;
      if (name === 'Chrome' && /; wv\)/.test(ua)) return { browser: 'Android WebView', browserVersion: ver(v) };
      return { browser: name, browserVersion: ver(v) };
    }
  }
  return { browser: null, browserVersion: null };
}

function detectEngine(ua) {
  if (/Trident\//.test(ua)) return 'Trident';
  if (/EdgeHTML|Edge\/\d/.test(ua)) return 'EdgeHTML';
  if (/(iPhone|iPad|iPod).*AppleWebKit/.test(ua)) return 'WebKit';
  if (/Chrome\/|Chromium\/|CriOS\//.test(ua)) return 'Blink';
  if (/Gecko\/\d/.test(ua) && /Firefox\//.test(ua)) return 'Gecko';
  if (/AppleWebKit\//.test(ua)) return 'WebKit';
  return null;
}

function detectOs(ua) {
  let m;
  if ((m = /Windows NT ([\d.]+)/.exec(ua))) {
    const map = { '10.0': '10/11', '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.1': 'XP' };
    return { os: 'Windows', osVersion: map[m[1]] || m[1] };
  }
  if ((m = /(?:iPhone|iPad|iPod).*? OS ([\d_]+)/.exec(ua))) return { os: 'iOS', osVersion: ver(m[1]) };
  if (/iPad|iPhone|iPod/.test(ua)) return { os: 'iOS', osVersion: null };
  if ((m = /Mac OS X ([\d_.]+)/.exec(ua))) return { os: 'macOS', osVersion: ver(m[1]) };
  if (/Macintosh/.test(ua)) return { os: 'macOS', osVersion: null };
  if ((m = /Android ([\d.]+)/.exec(ua))) return { os: 'Android', osVersion: ver(m[1]) };
  if (/Android/.test(ua)) return { os: 'Android', osVersion: null };
  if ((m = /CrOS \S+ ([\d.]+)/.exec(ua))) return { os: 'ChromeOS', osVersion: ver(m[1]) };
  if (/HarmonyOS/.test(ua)) return { os: 'HarmonyOS', osVersion: first(/HarmonyOS ([\d.]+)/, ua) };
  if (/KaiOS/.test(ua)) return { os: 'KaiOS', osVersion: first(/KaiOS\/([\d.]+)/, ua) };
  if (/Ubuntu/.test(ua)) return { os: 'Ubuntu', osVersion: null };
  if (/Fedora/.test(ua)) return { os: 'Fedora', osVersion: null };
  if (/Linux/.test(ua)) return { os: 'Linux', osVersion: null };
  if (/FreeBSD/.test(ua)) return { os: 'FreeBSD', osVersion: null };
  return { os: null, osVersion: null };
}

const VENDORS = [
  [/SM-[A-Z0-9]+|Galaxy|SAMSUNG/i, 'Samsung'], [/Pixel/i, 'Google'], [/Redmi|Mi \d|MIX|POCO|Xiaomi|M2\d{3}/i, 'Xiaomi'], [/OnePlus|\bCPH\d{4}|GM19|HD19|IN20|KB20|LE21/i, 'OnePlus'],
  [/\bRMX\d{4}|realme/i, 'realme'], [/vivo|\bV2\d{3}/i, 'vivo'], [/OPPO|\bPD[A-Z]M\d+/i, 'OPPO'], [/moto|Motorola|XT\d{4}/i, 'Motorola'], [/Nokia/i, 'Nokia'],
  [/HUAWEI|Honor|\bELE-|\bVOG-/i, 'Huawei'], [/LG-|LM-/i, 'LG'], [/Lenovo/i, 'Lenovo'], [/ASUS|ZenFone/i, 'ASUS'], [/Nexus/i, 'Google'], [/Kindle|KF[A-Z]{2,}|Silk\//, 'Amazon'],
];

function detectDevice(ua, os) {
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))) return { deviceType: 'tablet', deviceVendor: 'Apple', deviceModel: 'iPad' };
  if (/iPhone/.test(ua)) return { deviceType: 'mobile', deviceVendor: 'Apple', deviceModel: 'iPhone' };
  if (/iPod/.test(ua)) return { deviceType: 'mobile', deviceVendor: 'Apple', deviceModel: 'iPod touch' };
  if (os === 'Android') {
    const model = first(/Android [\d.]+;(?: [a-z]{2}[-_][a-z]{2};)? ([^;)]+?)(?: Build\/[^;)]*)?[;)]/i, ua);
    const cleanModel = model && !/^(K|wv|Linux|U|Mobile)$/i.test(model.trim()) ? model.trim().replace(/^SAMSUNG\s+/i, '').slice(0, 60) : null;
    const tablet = !/Mobile/.test(ua) || /Tablet|Tab\b|SM-T\d|SM-X\d|KF[A-Z]{2,}/i.test(ua);
    const vendor = VENDORS.find(([re]) => re.test(ua))?.[1] || null;
    return { deviceType: tablet ? 'tablet' : 'mobile', deviceVendor: vendor, deviceModel: cleanModel };
  }
  if (/Mobile|Windows Phone|Opera Mini|IEMobile|BlackBerry|KaiOS/i.test(ua)) return { deviceType: 'mobile', deviceVendor: null, deviceModel: null };
  if (/Tablet|PlayBook|Silk\//i.test(ua)) return { deviceType: 'tablet', deviceVendor: VENDORS.find(([re]) => re.test(ua))?.[1] || null, deviceModel: null };
  if (/SmartTV|SMART-TV|HbbTV|Tizen.*TV|Web0S|AppleTV|CrKey|AFT[A-Z]/i.test(ua)) return { deviceType: 'tv', deviceVendor: VENDORS.find(([re]) => re.test(ua))?.[1] || null, deviceModel: null };
  if (/Windows NT|Macintosh|X11|CrOS|Linux/.test(ua)) return { deviceType: 'desktop', deviceVendor: /Macintosh/.test(ua) ? 'Apple' : null, deviceModel: /Macintosh/.test(ua) ? 'Mac' : null };
  return { deviceType: 'unknown', deviceVendor: null, deviceModel: null };
}

const unq = (v) => (v ? String(v).replace(/^"|"$/g, '').trim() : null);

export function parseUserAgent(raw, hints = {}) {
  const ua = String(raw || '').trim();
  const empty = { browser: null, browserVersion: null, engine: null, os: null, osVersion: null, deviceType: 'unknown', deviceVendor: null, deviceModel: null, clientType: 'unknown', isBot: false };
  if (!ua && !hints?.platform) return empty;

  // Bots & crawlers
  for (const [re, name] of BOTS) {
    const m = re.exec(ua);
    if (m) return { ...empty, browser: name, browserVersion: ver(first(/^[^/\s;]*\/([\d.]+)/, ua.slice(m.index))), ...detectOs(ua), deviceType: 'bot', clientType: 'bot', isBot: true };
  }

  // Apps & API clients (Flutter, Postman, curl…)
  for (const [re, name, kind] of API_CLIENTS) {
    const m = re.exec(ua);
    if (m) {
      const os = detectOs(ua);
      const dev = /Android|iPhone|iPad/.test(ua) ? detectDevice(ua, os.os) : { deviceType: kind === 'app' ? 'mobile' : 'api-client', deviceVendor: null, deviceModel: null };
      return { ...empty, browser: name, browserVersion: ver(m.slice(1).find(Boolean)), ...os, ...dev, clientType: kind };
    }
  }

  const os = detectOs(ua);
  const out = { ...empty, ...detectBrowser(ua), engine: detectEngine(ua), ...os, ...detectDevice(ua, os.os), clientType: 'browser' };

  // Client Hints refine what the (frozen) UA string hides.
  const platform = unq(hints?.platform);
  if (platform) {
    const map = { Windows: 'Windows', macOS: 'macOS', Android: 'Android', iOS: 'iOS', 'Chrome OS': 'ChromeOS', ChromeOS: 'ChromeOS', Linux: 'Linux' };
    if (map[platform]) out.os = map[platform];
    const pv = unq(hints?.platformVersion);
    if (pv && out.os === 'Windows') out.osVersion = Number(pv.split('.')[0]) >= 13 ? '11' : '10';
    else if (pv) out.osVersion = ver(pv);
  }
  if (hints?.mobile === '?1' && out.deviceType === 'desktop') out.deviceType = 'mobile';
  const model = unq(hints?.model);
  if (model) {
    out.deviceModel = model.slice(0, 60);
    out.deviceVendor = out.deviceVendor || VENDORS.find(([re]) => re.test(model))?.[1] || null;
  }
  if (!out.browser && !ua) out.clientType = 'unknown';
  return out;
}

export default parseUserAgent;
