import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDateBound } from '../src/dateBounds.js';

const utc = (ms) => new Date(ms).toISOString();

test('a date-only range covers whole WIB days and nothing around them', () => {
  assert.equal(utc(parseDateBound('2026-11-16')), '2026-11-15T17:00:00.000Z');
  assert.equal(utc(parseDateBound('2026-11-30', { endOfDay: true })), '2026-11-30T16:59:59.999Z');
});

test('a datetime without an offset is WIB time', () => {
  assert.equal(utc(parseDateBound('2026-11-16T07:30')), '2026-11-16T00:30:00.000Z');
  assert.equal(utc(parseDateBound('2026-11-16 07:30:00')), '2026-11-16T00:30:00.000Z');
});

test('an explicit offset or Z is honored as given', () => {
  assert.equal(utc(parseDateBound('2026-11-16T00:00:00Z')), '2026-11-16T00:00:00.000Z');
  assert.equal(utc(parseDateBound('2026-11-16T00:00:00+09:00')), '2026-11-15T15:00:00.000Z');
});

test('empty is no bound and garbage is rejected', () => {
  assert.equal(parseDateBound(''), null);
  assert.equal(parseDateBound(undefined), null);
  assert.throws(() => parseDateBound('next week'), /Invalid date/);
  assert.throws(() => parseDateBound('2026-13-01'), /Invalid date/);
});
