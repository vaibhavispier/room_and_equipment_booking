import crypto from 'node:crypto';

export function requestIdMiddleware(req, res, next) {
  const incoming = req.get('X-Request-Id');
  const requestId =
    incoming && incoming.trim().length > 0 && incoming.trim().length <= 128
      ? incoming.trim()
      : crypto.randomUUID();

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
