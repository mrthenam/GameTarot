// Who is calling: the visitor's own address, also behind the host's proxy (Railway, or TRUST_PROXY=1).
export const trustProxy = process.env.TRUST_PROXY === '1' || !!process.env.RAILWAY_ENVIRONMENT;
export const clientIp = (req) => (trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
