import type { NextFunction, Request, Response } from 'express';

export type PackageEdition = 'starter' | 'pro' | 'enterprise' | 'custom';

export interface FeatureFlags {
  aiLineArt: boolean;
  nfcAddon: boolean;
  backLogo: boolean;
  laserJig: boolean;
  googleSheetsSync: boolean;
  bannerStudio: boolean;
  customAddons: boolean;
  whiteLabel: boolean;
  s3Storage: boolean;
  shipping: boolean;
}

export const PACKAGE_PRESETS: Record<Exclude<PackageEdition, 'custom'>, FeatureFlags> = {
  starter: {
    aiLineArt: false,
    nfcAddon: false,
    backLogo: false,
    laserJig: false,
    googleSheetsSync: false,
    bannerStudio: true,
    customAddons: false,
    whiteLabel: false,
    s3Storage: false,
    shipping: true,
  },
  pro: {
    aiLineArt: true,
    nfcAddon: true,
    backLogo: true,
    laserJig: true,
    googleSheetsSync: true,
    bannerStudio: true,
    customAddons: true,
    whiteLabel: true,
    s3Storage: false,
    shipping: true,
  },
  enterprise: {
    aiLineArt: true,
    nfcAddon: true,
    backLogo: true,
    laserJig: true,
    googleSheetsSync: true,
    bannerStudio: true,
    customAddons: true,
    whiteLabel: true,
    s3Storage: true,
    shipping: true,
  },
};

export function normalizePackageEdition(raw?: string | null): PackageEdition | null {
  const clean = (raw ?? '').trim().toLowerCase();
  if (clean === 'starter' || clean === 'pro' || clean === 'enterprise' || clean === 'custom') {
    return clean;
  }
  return null;
}

let featureFlagsGetter: (() => FeatureFlags) | null = null;
let licenseOverrideGetter:
  | (() => { edition?: Exclude<PackageEdition, 'custom'>; features?: Partial<FeatureFlags> } | null)
  | null = null;

export function registerLicenseOverrideGetter(
  fn: () => { edition?: Exclude<PackageEdition, 'custom'>; features?: Partial<FeatureFlags> } | null,
): void {
  licenseOverrideGetter = fn;
}

export function registerFeatureFlagsGetter(fn: () => FeatureFlags): void {
  featureFlagsGetter = fn;
}

export function isPackageLockedByEnv(): boolean {
  return normalizePackageEdition(process.env.APP_PACKAGE) !== null;
}

export function resolvePackageEdition(savedEdition?: string | null): PackageEdition {
  const envEdition = normalizePackageEdition(process.env.APP_PACKAGE);
  if (envEdition) return envEdition;
  const lic = licenseOverrideGetter?.();
  if (lic?.edition) return lic.edition;
  return normalizePackageEdition(savedEdition) ?? 'enterprise';
}

export function resolveEffectiveFeatureFlags(
  edition: PackageEdition,
  overrides?: Partial<FeatureFlags> | null,
): FeatureFlags {
  const base: FeatureFlags =
    edition === 'custom' ? { ...PACKAGE_PRESETS.pro } : { ...PACKAGE_PRESETS[edition] };

  const lic = licenseOverrideGetter?.();
  if (lic?.features && typeof lic.features === 'object') {
    const keys = Object.keys(base) as Array<keyof FeatureFlags>;
    for (const key of keys) {
      const licVal = lic.features[key];
      if (typeof licVal === 'boolean') {
        base[key] = licVal;
      }
    }
  }

  if (!overrides || typeof overrides !== 'object') {
    return base;
  }

  const keys = Object.keys(base) as Array<keyof FeatureFlags>;
  for (const key of keys) {
    const val = overrides[key];
    if (typeof val !== 'boolean') continue;
    if (edition === 'custom') {
      base[key] = val;
    } else if (val === false) {
      // Non-custom tiers allow owners to turn features off, never escalate past tier limit
      base[key] = false;
    }
  }
  return base;
}

export function getActiveFeatureFlags(): FeatureFlags {
  if (featureFlagsGetter) return featureFlagsGetter();
  return resolveEffectiveFeatureFlags(resolvePackageEdition());
}

export function requireFeature(flag: keyof FeatureFlags) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const flags = getActiveFeatureFlags();
    if (!flags[flag]) {
      res.status(403).json({
        error: 'แพ็กเกจปัจจุบันไม่รองรับฟีเจอร์นี้ กรุณาอัปเกรดแพ็กเกจหรือเปิดใช้งานในหน้าตั้งค่า',
        code: 'FEATURE_DISABLED',
        feature: flag,
      });
      return;
    }
    next();
  };
}
