/** Cookie-based one-shot flash messages (no server session needed). */
const COOKIE = 'tq_flash';

export function flash(req, res, next) {
  let messages = [];
  const raw = req.cookies?.[COOKIE];
  if (raw) {
    try {
      messages = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    } catch {
      messages = [];
    }
    res.clearCookie(COOKIE, { path: '/admin' });
  }
  res.locals.flash = Array.isArray(messages) ? messages : [];

  /**
   * req.flash('success' | 'error' | 'info' | 'warning', message, extra?)
   * extra.undo = admin URL to POST to for an "Undo" button on the toast.
   */
  req.flash = (type, message, extra = {}) => {
    const pending = res.locals._pendingFlash || [];
    const item = { type, message: String(message).slice(0, 500) };
    if (extra.undo && String(extra.undo).startsWith('/admin/')) item.undo = String(extra.undo).slice(0, 300);
    pending.push(item);
    res.locals._pendingFlash = pending;
    res.cookie(COOKIE, Buffer.from(JSON.stringify(pending)).toString('base64url'), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/admin',
      maxAge: 60_000,
    });
  };
  next();
}
