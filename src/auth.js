const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'ph_admin_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function createSession(db, adminId) {
  const token = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;

  // Clean expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token, admin_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    adminId,
    csrfToken,
    expiresAt
  );

  return { token, csrfToken, expiresAt };
}

function getValidSession(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const row = db
    .prepare(
      `SELECT s.token, s.admin_id, s.csrf_token, s.expires_at, a.username
       FROM sessions s
       JOIN admins a ON a.id = s.admin_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

function requireAdmin(db) {
  return (req, res, next) => {
    const session = getValidSession(db, req);
    if (!session) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }
    req.adminSession = session;

    // Enforce CSRF token on all mutating admin requests
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const providedCsrf = req.headers['x-csrf-token'];
      if (!providedCsrf || providedCsrf !== session.csrf_token) {
        return res.status(403).json({ error: 'Invalid or missing CSRF token. Refresh and try again.' });
      }
    }

    return next();
  };
}

function setSessionCookie(res, token, expiresAt, isSecure = false) {
  const maxAgeSec = Math.floor((expiresAt - Date.now()) / 1000);
  const secureFlag = isSecure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${secureFlag}`
  );
}

function clearSessionCookie(res, isSecure = false) {
  const secureFlag = isSecure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`);
}

module.exports = {
  SESSION_COOKIE_NAME,
  hashPassword,
  verifyPassword,
  createSession,
  getValidSession,
  requireAdmin,
  setSessionCookie,
  clearSessionCookie
};
