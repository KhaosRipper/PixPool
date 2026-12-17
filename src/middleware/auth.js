const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// router.param-Handler: Event- und Foto-IDs sind UUIDs. Alles andere (z.B. "..")
// wird abgewiesen, bevor es in einen Dateipfad gelangen kann.
function validateId(req, res, next, value) {
  if (!UUID_RE.test(value)) {
    return res.status(404).render('error', { title: 'Nicht gefunden', message: 'Diese Seite existiert nicht.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.session.isAdmin) return next();
  return res.redirect('/admin/login');
}

function requireGuestAuth(req, res, next) {
  const { eventId } = req.params;
  const guestSession = req.session.events && req.session.events[eventId];
  if (!guestSession || !guestSession.authenticated) {
    return res.redirect(`/e/${eventId}`);
  }
  next();
}

function requireGuestName(req, res, next) {
  const { eventId } = req.params;
  const guestSession = req.session.events && req.session.events[eventId];
  if (!guestSession || !guestSession.authenticated) {
    return res.redirect(`/e/${eventId}`);
  }
  if (!guestSession.guestName) {
    return res.redirect(`/e/${eventId}`);
  }
  next();
}

module.exports = { validateId, requireAdmin, requireGuestAuth, requireGuestName };
