import { createHash } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';

const cookieName = 'qlth_session';

function cookieOptions(req: Request) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname);
  return {
    path: '/api/v1',
    httpOnly: true,
    sameSite: 'strict' as const,
    secure:
      req.secure ||
      !local ||
      process.env.NODE_ENV === 'production' ||
      process.env.APP_URL?.startsWith('https:') === true,
  };
}

export function sessionCookie(req: Request) {
  return req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
}

function csrfToken(token: string) {
  return createHash('sha256').update(token).digest('base64url');
}

export const protectWebSession: RequestHandler = (req, res, next) => {
  const web = req.headers['x-qlth-web'] === '1';
  const cookie = req.headers.authorization === undefined ? sessionCookie(req) : undefined;
  const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  if (!safe && (web || cookie)) {
    const origin = req.headers.origin;
    const expected = process.env.APP_URL
      ? new URL(process.env.APP_URL).origin
      : req.protocol + '://' + req.headers.host;
    const local =
      process.env.NODE_ENV !== 'production' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) &&
      origin === req.protocol + '://' + req.headers.host;
    if (!web || !origin || (origin !== expected && !local)) {
      res.status(403).json({ message: 'Nguồn yêu cầu không hợp lệ' });
      return;
    }
  }
  next();
};

export function validSessionWrite(req: Request, token: string) {
  return (
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
    req.headers['x-csrf-token'] === csrfToken(token)
  );
}

export function webSessionInfo(token: string, expiresAt: Date) {
  return { csrf_token: csrfToken(token), expires_at: expiresAt.toISOString() };
}

export function sendSession(
  req: Request,
  res: Response,
  session: {
    access_token: string;
    expires_at: Date;
    user: unknown;
    active_role: unknown;
    available_roles: unknown;
  },
) {
  const { access_token, expires_at, ...profile } = session;
  if (req.headers['x-qlth-web'] === '1') {
    res.cookie(cookieName, access_token, { ...cookieOptions(req), expires: expires_at });
    res.json({ ...profile, ...webSessionInfo(access_token, expires_at) });
    return;
  }
  res.json({ ...profile, access_token });
}

export function clearWebSession(req: Request, res: Response) {
  if (!req.headers.authorization && sessionCookie(req)) {
    res.clearCookie(cookieName, cookieOptions(req));
  }
}
