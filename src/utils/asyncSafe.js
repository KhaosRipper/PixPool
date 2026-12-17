// Express 4 faengt Fehler in async-Handlern nicht ab (unbehandelte Rejection =>
// haengende Anfrage bzw. Prozessabsturz). Dieser Helfer leitet sie an next(err).

function wrap(fn) {
  if (typeof fn !== 'function' || fn.length === 4) return fn; // Fehler-Handler unveraendert
  return function wrapped(req, res, next) {
    try {
      const result = fn(req, res, next);
      if (result && typeof result.catch === 'function') result.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

function asyncSafe(router) {
  for (const method of ['get', 'post', 'put', 'delete', 'use']) {
    const original = router[method].bind(router);
    router[method] = (...args) =>
      original(...args.map((a) => (Array.isArray(a) ? a.map(wrap) : wrap(a))));
  }
  return router;
}

module.exports = { asyncSafe };
