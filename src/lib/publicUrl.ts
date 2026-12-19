export interface UrlValidationResult {
  url: string;
  origin: string;
  isPubliclyAccessible: boolean;
  isLocalhost: boolean;
  isPrivateNetworkIp: boolean;
  isDevPreview: boolean;
  reason?: string;
}

const PLACEHOLDER_VALUES = new Set(['MY_APP_URL', 'YOUR_PRODUCTION_DOMAIN', 'https://YOUR-PRODUCTION-DOMAIN.com']);

/**
 * Safely normalizes a configured base URL into a clean http/https origin
 * without trailing slash, query params, or hash fragments.
 */
export function normalizeBaseUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || PLACEHOLDER_VALUES.has(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function isIpv4Private(hostname: string): boolean {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/**
 * Classifies whether a URL can actually be opened from an external customer's
 * phone over mobile data or another Wi-Fi network.
 */
export function inspectPublicUrl(rawUrl: string): UrlValidationResult {
  const origin = normalizeBaseUrl(rawUrl) || '';
  if (!origin) {
    return {
      url: rawUrl,
      origin: '',
      isPubliclyAccessible: false,
      isLocalhost: false,
      isPrivateNetworkIp: false,
      isDevPreview: false,
      reason: 'No valid http(s) base URL is configured.',
    };
  }

  let hostname = '';
  let protocol = '';
  try {
    const parsed = new URL(origin);
    hostname = parsed.hostname.toLowerCase();
    protocol = parsed.protocol;
  } catch {
    return {
      url: rawUrl,
      origin,
      isPubliclyAccessible: false,
      isLocalhost: false,
      isPrivateNetworkIp: false,
      isDevPreview: false,
      reason: 'Invalid URL format.',
    };
  }

  const isLocalhost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.local');

  if (isLocalhost) {
    return {
      url: rawUrl,
      origin,
      isPubliclyAccessible: false,
      isLocalhost: true,
      isPrivateNetworkIp: false,
      isDevPreview: false,
      reason:
        'This points to localhost, which only works on the same computer and cannot open when scanned from a phone.',
    };
  }

  const isPrivateNetworkIp = isIpv4Private(hostname);
  if (isPrivateNetworkIp) {
    return {
      url: rawUrl,
      origin,
      isPubliclyAccessible: false,
      isLocalhost: false,
      isPrivateNetworkIp: true,
      isDevPreview: false,
      reason:
        'This points to a private local-network IP address, which will not open from mobile data or external networks.',
    };
  }

  // Private AI Studio development preview URLs require developer sign-in
  const isDevPreview = /^ais-dev-.*\.run\.app$/i.test(hostname);
  if (isDevPreview) {
    return {
      url: rawUrl,
      origin,
      isPubliclyAccessible: false,
      isLocalhost: false,
      isPrivateNetworkIp: false,
      isDevPreview: true,
      reason:
        'This is a private development preview URL. Publish the app publicly and use your production domain so customers can open it on any phone.',
    };
  }

  if (protocol !== 'https:') {
    return {
      url: rawUrl,
      origin,
      isPubliclyAccessible: true,
      isLocalhost: false,
      isPrivateNetworkIp: false,
      isDevPreview: false,
      reason: 'Using HTTP instead of HTTPS. HTTPS is strongly recommended for mobile QR uploads.',
    };
  }

  return {
    url: rawUrl,
    origin,
    isPubliclyAccessible: true,
    isLocalhost: false,
    isPrivateNetworkIp: false,
    isDevPreview: false,
  };
}

export interface ResolvedBaseUrl {
  baseUrl: string;
  source: 'custom' | 'env' | 'server' | 'window';
  validation: UrlValidationResult;
}

/**
 * Resolves the shop QR base URL in priority order, preferring genuinely
 * publicly accessible URLs over localhost or private dev preview URLs.
 */
export function resolveShopBaseUrl(params: {
  customBaseUrl?: string | null;
  vitePublicAppUrl?: string | null;
  serverPublicAppUrl?: string | null;
  windowOrigin?: string | null;
}): ResolvedBaseUrl {
  const custom = normalizeBaseUrl(params.customBaseUrl);
  if (custom) {
    return {
      baseUrl: custom,
      source: 'custom',
      validation: inspectPublicUrl(custom),
    };
  }

  const viteEnv = normalizeBaseUrl(params.vitePublicAppUrl);
  if (viteEnv) {
    const validation = inspectPublicUrl(viteEnv);
    if (validation.isPubliclyAccessible) {
      return { baseUrl: viteEnv, source: 'env', validation };
    }
  }

  const serverEnv = normalizeBaseUrl(params.serverPublicAppUrl);
  if (serverEnv) {
    const validation = inspectPublicUrl(serverEnv);
    if (validation.isPubliclyAccessible) {
      return { baseUrl: serverEnv, source: 'server', validation };
    }
  }

  const winOrigin = normalizeBaseUrl(params.windowOrigin);
  if (winOrigin) {
    const validation = inspectPublicUrl(winOrigin);
    if (validation.isPubliclyAccessible) {
      return { baseUrl: winOrigin, source: 'window', validation };
    }
  }

  // Fallback to best available URL so UI still renders a QR preview with an honest warning
  const fallback = viteEnv || serverEnv || winOrigin || '';
  const source: ResolvedBaseUrl['source'] = viteEnv
    ? 'env'
    : serverEnv
      ? 'server'
      : 'window';

  return {
    baseUrl: fallback,
    source,
    validation: inspectPublicUrl(fallback),
  };
}

export function buildShopUploadUrl(baseUrl: string, slug: string): string {
  const cleanBase = normalizeBaseUrl(baseUrl) || '';
  const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
  return cleanBase ? `${cleanBase}/shop/${cleanSlug}` : `/shop/${cleanSlug}`;
}
