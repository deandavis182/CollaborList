'use strict';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Wrap an async handler: HttpErrors become JSON responses, anything else is a logged 500.
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    // 22P02 / 22007 / 22008 / 22003: value the client sent does not fit the column type.
    if (['22P02', '22007', '22008', '22003'].includes(e.code)) {
      return res.status(400).json({ error: 'Invalid value in request' });
    }
    console.error(`${req.method} ${req.originalUrl.split('?')[0]} failed:`, e);
    if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
};

// Route params that must be database ids. 404s rather than letting Postgres throw.
function idParam(value) {
  if (!/^\d{1,9}$/.test(String(value))) throw new HttpError(404, 'Not found');
  return Number(value);
}

module.exports = { HttpError, handle, idParam };
