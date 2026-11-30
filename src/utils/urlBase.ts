declare global {
  interface Window {
    __URL_BASE__?: string;
  }
}

export function normalizeUrlBase(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/' || trimmed === './' || trimmed === '.') return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleaned = withLeading.replace(/\/+$/, '');
  return cleaned === '/' ? '' : cleaned;
}

export function getUrlBase(): string {
  if (typeof window !== 'undefined' && typeof window.__URL_BASE__ === 'string') {
    return normalizeUrlBase(window.__URL_BASE__);
  }
  return normalizeUrlBase(import.meta.env.BASE_URL);
}

/**
 * Prefix an app-internal absolute path (e.g. "/api/orders", "/shop", "/promo/hero.jpg")
 * with the runtime URL_BASE without double-prefixing or touching external/data URLs.
 */
export function withUrlBase(targetPath: string): string {
  if (
    !targetPath ||
    /^(https?:|data:|blob:|mailto:|tel:|#)/i.test(targetPath)
  ) {
    return targetPath;
  }
  const base = getUrlBase();
  const normalizedPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  if (!base) return normalizedPath;
  if (normalizedPath === base || normalizedPath.startsWith(`${base}/`)) {
    return normalizedPath;
  }
  return `${base}${normalizedPath}`;
}

/**
 * Strip the runtime URL_BASE prefix from window.location.pathname
 * so client-side routing works identically at "/" or "/kaset-fair/".
 */
export function getAppPath(pathname?: string): string {
  const raw =
    pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/');
  const base = getUrlBase();
  if (!base) return raw || '/';
  if (raw === base) return '/';
  if (raw.startsWith(`${base}/`)) {
    return raw.slice(base.length) || '/';
  }
  return raw || '/';
}
