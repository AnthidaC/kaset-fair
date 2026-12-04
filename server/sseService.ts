import type { Request, Response } from 'express';

const uploadSubscribers = new Map<string, Set<Response>>();
const catalogSubscribers = new Set<Response>();
const orderSubscribers = new Set<Response>();
const publicQueueSubscribers = new Set<Response>();

function initSseResponse(res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function writeSseEvent(res: Response, event: string, data: unknown): void {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // ignore broken socket; close handler removes subscriber
  }
}

setInterval(() => {
  const ping = ': keepalive\n\n';
  for (const set of uploadSubscribers.values()) {
    for (const res of set) {
      try {
        res.write(ping);
      } catch {
        set.delete(res);
      }
    }
  }
  for (const res of catalogSubscribers) {
    try {
      res.write(ping);
    } catch {
      catalogSubscribers.delete(res);
    }
  }
  for (const res of orderSubscribers) {
    try {
      res.write(ping);
    } catch {
      orderSubscribers.delete(res);
    }
  }
  for (const res of publicQueueSubscribers) {
    try {
      res.write(ping);
    } catch {
      publicQueueSubscribers.delete(res);
    }
  }
}, 25_000).unref();

export function subscribeUploadEvents(
  sessionId: string,
  req: Request,
  res: Response,
  initialReady?: { uploadId: string; kind: string; imageDataUrl: string } | null,
): void {
  initSseResponse(res);
  let set = uploadSubscribers.get(sessionId);
  if (!set) {
    set = new Set();
    uploadSubscribers.set(sessionId, set);
  }
  set.add(res);
  writeSseEvent(res, 'connected', { sessionId, at: Date.now() });

  if (initialReady) {
    writeSseEvent(res, 'upload', initialReady);
  }

  req.on('close', () => {
    const group = uploadSubscribers.get(sessionId);
    if (!group) return;
    group.delete(res);
    if (group.size === 0) {
      uploadSubscribers.delete(sessionId);
    }
  });
}

export function publishUploadReady(
  sessionId: string,
  payload: { uploadId: string; kind: string; imageDataUrl: string },
): void {
  const group = uploadSubscribers.get(sessionId);
  if (!group || group.size === 0) return;
  for (const res of group) {
    writeSseEvent(res, 'upload', payload);
  }
}

export function subscribeCatalogEvents(req: Request, res: Response): void {
  initSseResponse(res);
  catalogSubscribers.add(res);
  writeSseEvent(res, 'connected', { at: Date.now() });
  req.on('close', () => {
    catalogSubscribers.delete(res);
  });
}

export function publishCatalogUpdated(reason: string): void {
  if (catalogSubscribers.size === 0) return;
  const payload = { reason, at: Date.now() };
  for (const res of catalogSubscribers) {
    writeSseEvent(res, 'stock-updated', payload);
  }
}

export function subscribeOrderEvents(req: Request, res: Response): void {
  initSseResponse(res);
  orderSubscribers.add(res);
  writeSseEvent(res, 'connected', { at: Date.now() });
  req.on('close', () => {
    orderSubscribers.delete(res);
  });
}

export function subscribePublicQueueEvents(req: Request, res: Response): void {
  initSseResponse(res);
  publicQueueSubscribers.add(res);
  writeSseEvent(res, 'connected', { at: Date.now() });
  req.on('close', () => {
    publicQueueSubscribers.delete(res);
  });
}

export function publishPublicQueueChanged(payload: {
  reason: string;
  orderId?: string;
  queueNo?: string;
}): void {
  if (publicQueueSubscribers.size === 0) return;
  const msg = { ...payload, at: Date.now() };
  for (const res of publicQueueSubscribers) {
    writeSseEvent(res, 'queue-updated', msg);
  }
}

export function publishOrdersChanged(payload: {
  reason: string;
  orderId?: string;
  queueNo?: string;
  customerName?: string;
}): void {
  publishPublicQueueChanged({
    reason: payload.reason,
    orderId: payload.orderId,
    queueNo: payload.queueNo,
  });
  if (orderSubscribers.size === 0) return;
  const msg = { ...payload, at: Date.now() };
  for (const res of orderSubscribers) {
    writeSseEvent(res, 'orders-changed', msg);
  }
}
