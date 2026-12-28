'use strict';

// Trim, drop control characters and cap length. Deliberately does NOT strip quotes or
// brackets: SQL is parameterised and React escapes on render, so "Mom's (big) list" is safe.
function cleanText(input, max = 1000) {
  if (typeof input !== 'string') return input;
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().substring(0, max);
}

// Express calls sanitizers as (value); keep a one-argument form for the route factories.
const sanitizeInput = (input) => cleanText(input, 1000);

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;
// 'YYYY-MM-DD…' → 'YYYY-MM-DD'; null/'' → null; anything else → undefined (invalid).
function cleanDate(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !DATE_RE.test(value)) return undefined;
  const day = value.slice(0, 10);
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return undefined;
  return day;
}

module.exports = { cleanText, sanitizeInput, cleanDate };
