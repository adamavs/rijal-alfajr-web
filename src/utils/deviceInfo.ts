const DEVICE_ID_STORAGE_KEY = 'rijal_fajr_device_id';
const FRESH_LOGIN_FLAG_KEY = 'rijal_fajr_fresh_login';
const FORCED_LOGOUT_MSG_KEY = 'rijal_fajr_forced_logout_msg';
const FIRST_LOGIN_PREFIX = 'rijal_fajr_first_login_';

interface NavigatorUAData {
  model?: string;
  platform?: string;
  mobile?: boolean;
  getHighEntropyValues?: (
    hints: string[]
  ) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
  }>;
}

export interface CollectedDeviceInfo {
  deviceId: string;
  deviceName: string;
  os: string;
  browser: string;
  isPwa: boolean;
  screen: string;
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
  } catch {
    // ignore storage errors
  }

  let newId = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      newId = crypto.randomUUID();
    }
  } catch {
    // fallback below
  }

  if (!newId) {
    newId = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, newId);
  } catch {
    // ignore
  }

  return newId;
}

export function markFreshLoginFlag(): void {
  try {
    sessionStorage.setItem(FRESH_LOGIN_FLAG_KEY, '1');
  } catch {
    // ignore
  }
}

export function consumeFreshLoginFlag(): boolean {
  try {
    const has = sessionStorage.getItem(FRESH_LOGIN_FLAG_KEY) === '1';
    if (has) sessionStorage.removeItem(FRESH_LOGIN_FLAG_KEY);
    return has;
  } catch {
    return false;
  }
}

export function saveForcedLogoutMessage(msg: string | null): void {
  try {
    if (!msg) {
      sessionStorage.removeItem(FORCED_LOGOUT_MSG_KEY);
    } else {
      sessionStorage.setItem(FORCED_LOGOUT_MSG_KEY, msg);
    }
  } catch {
    // ignore
  }
}

export function loadForcedLogoutMessage(): string | null {
  try {
    return sessionStorage.getItem(FORCED_LOGOUT_MSG_KEY);
  } catch {
    return null;
  }
}

export function getLocalFirstLoginAt(mosqueId: string): number {
  const key = `${FIRST_LOGIN_PREFIX}${mosqueId}`;
  try {
    const saved = localStorage.getItem(key);
    const num = saved ? Number(saved) : NaN;
    if (Number.isFinite(num) && num > 0) return num;
    const now = Date.now();
    localStorage.setItem(key, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

function detectBrowser(ua: string): string {
  if (/EdgA?|Edge/i.test(ua)) return 'Edge';
  if (/OPR|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/Chrome|CriOS/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  return 'متصفح';
}

function detectFallbackOsAndName(ua: string): { os: string; deviceName: string } {
  // iPhone
  if (/iPhone/i.test(ua)) {
    const verMatch = ua.match(/OS (\d+[_\d]*)/i);
    const ver = verMatch ? verMatch[1].replace(/_/g, '.') : '';
    return {
      os: ver ? `iOS ${ver}` : 'iOS',
      deviceName: 'iPhone',
    };
  }

  // iPad
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    const verMatch = ua.match(/OS (\d+[_\d]*)/i);
    const ver = verMatch ? verMatch[1].replace(/_/g, '.') : '';
    return {
      os: ver ? `iPadOS ${ver}` : 'iPadOS',
      deviceName: 'iPad',
    };
  }

  // Android
  if (/Android/i.test(ua)) {
    const verMatch = ua.match(/Android\s+([0-9.]+)/i);
    const os = verMatch ? `Android ${verMatch[1]}` : 'Android';
    const modelMatch = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build\/|\))/i);
    const parsedModel = modelMatch?.[1]?.trim();
    const cleanModel =
      parsedModel && parsedModel !== 'K' && !/^wv$/i.test(parsedModel)
        ? parsedModel
        : 'هاتف أندرويد';
    return { os, deviceName: cleanModel };
  }

  // Windows
  if (/Windows NT/i.test(ua)) {
    const ntMatch = ua.match(/Windows NT\s+([0-9.]+)/i);
    const nt = ntMatch?.[1] ?? '';
    const winLabel = nt === '10.0' ? 'Windows 10/11' : nt ? `Windows (${nt})` : 'Windows';
    return { os: winLabel, deviceName: 'كمبيوتر Windows' };
  }

  // macOS
  if (/Mac OS X/i.test(ua)) {
    const verMatch = ua.match(/Mac OS X\s+([0-9_]+)/i);
    const ver = verMatch ? verMatch[1].replace(/_/g, '.') : '';
    return { os: ver ? `macOS ${ver}` : 'macOS', deviceName: 'جهاز Mac' };
  }

  // Linux
  if (/Linux/i.test(ua)) {
    return { os: 'Linux', deviceName: 'كمبيوتر Linux' };
  }

  return { os: 'غير محدد', deviceName: 'جهاز غير معروف' };
}

export function isDeviceMobile(deviceName: string, os: string): boolean {
  const combined = `${deviceName} ${os}`.toLowerCase();
  return /android|ios|ipados|iphone|ipad|هاتف|أندرويد|galaxy|sm-|pixel|redmi|xiaomi|huawei|oppo|vivo|realme|oneplus/.test(
    combined
  );
}

export async function collectDeviceInfo(): Promise<CollectedDeviceInfo> {
  const deviceId = getOrCreateDeviceId();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = detectBrowser(ua);
  const fallback = detectFallbackOsAndName(ua);

  let deviceName = fallback.deviceName;
  let os = fallback.os;

  try {
    const navWithUA = navigator as Navigator & { userAgentData?: NavigatorUAData };
    if (navWithUA.userAgentData?.getHighEntropyValues) {
      const high = await navWithUA.userAgentData.getHighEntropyValues([
        'model',
        'platform',
        'platformVersion',
      ]);

      const model = high.model?.trim();
      const platform = high.platform?.trim();
      const platformVersion = high.platformVersion?.trim();

      if (model && model.length > 0) {
        deviceName = model;
      }

      if (platform) {
        if (platform.toLowerCase() === 'windows' && platformVersion) {
          const major = Number.parseInt(platformVersion.split('.')[0] ?? '0', 10);
          os = major >= 13 ? 'Windows 11' : 'Windows 10';
        } else if (platformVersion) {
          const shortVer = platformVersion.split('.').slice(0, 2).join('.');
          os = `${platform} ${shortVer}`;
        } else {
          os = platform;
        }
      }
    }
  } catch {
    // Fallback already computed
  }

  const isPwa =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

  const screen =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : '—';

  return {
    deviceId,
    deviceName,
    os,
    browser,
    isPwa,
    screen,
  };
}
