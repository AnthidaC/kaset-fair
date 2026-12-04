import { purgeExpiredOrderAssets } from './storageAdapter.js';
import { logStructured } from './observabilityService.js';

export interface PdpaConfig {
  retentionDays: number;
  enforceConsentApi: boolean;
  consentVersion: string;
}

export interface PdpaPurgeResult {
  at: string;
  retentionDays: number;
  anonymizedOrders: number;
  deletedAssetFiles: number;
  freedBytes: number;
}

export class PdpaError extends Error {
  status: number;
  code: 'PDPA_CONSENT_REQUIRED';

  constructor(message: string) {
    super(message);
    this.name = 'PdpaError';
    this.status = 400;
    this.code = 'PDPA_CONSENT_REQUIRED';
  }
}

export function getPdpaConfig(): PdpaConfig {
  const parsed = Number(process.env.PDPA_RETENTION_DAYS);
  const retentionDays = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 30;
  return {
    retentionDays,
    enforceConsentApi: process.env.PDPA_ENFORCE_CONSENT_API === 'true',
    consentVersion: '2026-v1',
  };
}

export function assertPdpaConsentIfRequired(accepted?: boolean): void {
  const cfg = getPdpaConfig();
  if (cfg.enforceConsentApi && !accepted) {
    throw new PdpaError(
      'กรุณายืนยันความยินยอมตามนโยบายความเป็นส่วนตัว (PDPA) ก่อนส่งข้อมูลและรูปภาพ',
    );
  }
}

type AnonymizeFn = (opts: {
  retentionDays: number;
  forceAllCompleted?: boolean;
}) => Promise<{ anonymizedOrders: number; deletedAssetFiles: number; freedBytes: number }>;

type CountFn = (retentionDays: number) => {
  eligibleOrderCount: number;
  anonymizedOrderCount: number;
};

let anonymizeHandler: AnonymizeFn | null = null;
let countHandler: CountFn | null = null;
let lastPurgeResult: PdpaPurgeResult | null = null;
let pdpaTimerStarted = false;

export function registerPdpaHandlers(handlers: {
  anonymizeOrders: AnonymizeFn;
  countOrders: CountFn;
}): void {
  anonymizeHandler = handlers.anonymizeOrders;
  countHandler = handlers.countOrders;
}

export async function runPdpaRetentionPurge(options?: {
  retentionDays?: number;
  forceAllCompleted?: boolean;
}): Promise<PdpaPurgeResult> {
  const cfg = getPdpaConfig();
  const retentionDays =
    typeof options?.retentionDays === 'number' && Number.isFinite(options.retentionDays)
      ? Math.max(0, Math.floor(options.retentionDays))
      : cfg.retentionDays;

  const assetRes = await purgeExpiredOrderAssets().catch(() => ({ purgedCount: 0, freedBytes: 0 }));
  const orderRes = anonymizeHandler
    ? await anonymizeHandler({ retentionDays, forceAllCompleted: options?.forceAllCompleted })
    : { anonymizedOrders: 0, deletedAssetFiles: 0, freedBytes: 0 };

  const result: PdpaPurgeResult = {
    at: new Date().toISOString(),
    retentionDays,
    anonymizedOrders: orderRes.anonymizedOrders,
    deletedAssetFiles: assetRes.purgedCount + orderRes.deletedAssetFiles,
    freedBytes: assetRes.freedBytes + orderRes.freedBytes,
  };
  lastPurgeResult = result;

  if (result.anonymizedOrders > 0 || result.deletedAssetFiles > 0) {
    logStructured('info', 'pdpa_retention_purged', result as unknown as Record<string, unknown>);
  }
  return result;
}

export function getPdpaStatus() {
  const cfg = getPdpaConfig();
  const counts = countHandler
    ? countHandler(cfg.retentionDays)
    : { eligibleOrderCount: 0, anonymizedOrderCount: 0 };
  return {
    retentionDays: cfg.retentionDays,
    enforceConsentApi: cfg.enforceConsentApi,
    consentVersion: cfg.consentVersion,
    eligibleOrderCount: counts.eligibleOrderCount,
    anonymizedOrderCount: counts.anonymizedOrderCount,
    lastPurge: lastPurgeResult,
  };
}

export function startPdpaScheduler(): void {
  if (pdpaTimerStarted) return;
  pdpaTimerStarted = true;
  const interval = setInterval(() => {
    void runPdpaRetentionPurge().catch((err) => {
      logStructured('error', 'pdpa_purge_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, 6 * 3600 * 1000);
  if (typeof interval.unref === 'function') interval.unref();
}
