import path from 'node:path';

/**
 * Normalize a subpath base such as "kaset-fair/" or "/kaset-fair/" into "/kaset-fair",
 * or "" when mounted at the domain root.
 */
export function normalizeUrlBase(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/') return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleaned = withLeading.replace(/\/+$/, '');
  return cleaned === '/' ? '' : cleaned;
}

export function getUrlBase(): string {
  return normalizeUrlBase(process.env.URL_BASE ?? process.env.BASE_PATH ?? '');
}

export function getDataDir(): string | null {
  const raw = process.env.DATA_DIR?.trim();
  return raw ? raw : null;
}

/**
 * Resolve persistent/runtime file paths.
 * When DATA_DIR is set (e.g. Docker volume /app/data), store under DATA_DIR;
 * otherwise preserve legacy workspace paths.
 */
export function resolveDataPath(legacySegments: string[], dataDirSegments: string[]): string {
  const dataDir = getDataDir();
  if (dataDir) {
    return path.resolve(dataDir, ...dataDirSegments);
  }
  return path.resolve(process.cwd(), ...legacySegments);
}

/**
 * Build a full public URL for a subpath (e.g. "/upload/abc") while respecting URL_BASE
 * without duplicating the base prefix if baseOriginOrUrl already includes a subpath.
 */
export function buildPublicAppUrl(baseOriginOrUrl: string, urlBase: string, subPath: string): string {
  const base = baseOriginOrUrl.trim().replace(/\/+$/, '');
  const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
  if (!urlBase) {
    return `${base}${cleanSub}`;
  }
  try {
    const parsed = new URL(base);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${base}${urlBase}${cleanSub}`;
    }
    return `${base}${cleanSub}`;
  } catch {
    return `${base}${urlBase}${cleanSub}`;
  }
}
