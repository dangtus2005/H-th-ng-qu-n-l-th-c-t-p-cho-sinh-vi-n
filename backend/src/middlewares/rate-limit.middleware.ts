import type { RequestHandler } from 'express';
import { createHash } from 'node:crypto';

type Counter = { count: number; until: number };

// Fixed windows per process. Expiry order follows insertion order.
function windowLimit(limit: number, duration: number) {
  const entries = new Map<string, Counter>();
  return (key: string, now: number) => {
    for (const [id, entry] of entries) {
      if (entry.until > now) break;
      entries.delete(id);
    }
    const current = entries.get(key);
    if (!current && entries.size >= 10000) return { retryAt: now + duration };
    const counter = current ?? { count: 0, until: now + duration };
    if (counter.count >= limit) return { retryAt: counter.until };
    entries.set(key, counter);
    counter.count++;
    return {
      refund() {
        if (--counter.count === 0 && entries.get(key) === counter) entries.delete(key);
      },
    };
  };
}

const minute = 60_000;
const requestsByIp = windowLimit(1200, minute);
const loginByIp = windowLimit(50, 15 * minute);
const loginByAccount = windowLimit(10, 15 * minute);

export const apiLimit: RequestHandler = (req, res, next) => {
  const now = Date.now();
  const result = requestsByIp(req.ip || 'unknown', now);
  if (result.retryAt) {
    res.setHeader('Retry-After', Math.ceil((result.retryAt - now) / 1000));
    res.status(429).json({ message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.' });
    return;
  }
  next();
};

export const loginLimit: RequestHandler = (req, res, next) => {
  const now = Date.now();
  const ip = loginByIp(req.ip || 'unknown', now);
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const account =
    !ip.retryAt && email
      ? loginByAccount(createHash('sha256').update(email).digest('hex'), now)
      : undefined;
  const retryAt = ip.retryAt ?? account?.retryAt;
  if (retryAt) {
    res.setHeader('Retry-After', Math.ceil((retryAt - now) / 1000));
    res.status(429).json({ message: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.' });
    return;
  }
  // Count in-flight attempts too, so a burst cannot bypass the limit.
  res.once('finish', () => {
    if (res.statusCode < 400 || res.statusCode >= 500) {
      ip.refund?.();
      account?.refund?.();
    }
  });
  next();
};
