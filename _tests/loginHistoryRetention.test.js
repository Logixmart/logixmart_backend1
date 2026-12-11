'use strict';

require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { patchPrisma } = require('./helpers/common');

const calls = [];
const rows = [];
const fakePrisma = {
  loginEvent: {
    deleteMany: async (args) => {
      calls.push(args);
      const cutoff = args.where.loggedInAt.lt;
      const before = rows.length;
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index].loggedInAt < cutoff) rows.splice(index, 1);
      }
      return { count: before - rows.length };
    },
  },
};
patchPrisma(fakePrisma);
const {
  cleanupExpiredLoginHistory,
  LOGIN_HISTORY_CLEANUP_INTERVAL_MS,
  LOGIN_HISTORY_RETENTION_MS,
  loginHistoryRetentionCutoff,
  startLoginHistoryRetention,
} = require('../src/services/loginHistoryRetention');

test('cleanup deletes only events strictly older than the rolling 30-day cutoff', async () => {
  const now = new Date('2026-12-03T12:00:00.000Z');
  const cutoff = loginHistoryRetentionCutoff(now);
  rows.splice(0, rows.length,
    { loggedInAt: new Date(cutoff.getTime() - 1) },
    { loggedInAt: new Date(cutoff) },
    { loggedInAt: new Date(cutoff.getTime() + 1) }
  );

  const deleted = await cleanupExpiredLoginHistory(now);
  assert.equal(deleted, 1);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].loggedInAt.getTime(), cutoff.getTime());
  assert.equal(calls.at(-1).where.loggedInAt.lt.getTime(), cutoff.getTime());
  assert.deepEqual(Object.keys(fakePrisma), ['loginEvent']);
});

test('empty cleanup is safe and uses a rolling 30-day cutoff', async () => {
  rows.length = 0;
  const now = new Date('2026-12-03T12:00:00.000Z');
  assert.equal(await cleanupExpiredLoginHistory(now), 0);
  assert.equal(calls.at(-1).where.loggedInAt.lt.getTime(), now.getTime() - LOGIN_HISTORY_RETENTION_MS);
});

test('scheduler runs on startup and schedules recurring cleanup every 24 hours', async () => {
  let scheduled;
  let delay;
  let runs = 0;
  let cleared;
  const stop = startLoginHistoryRetention({
    cleanup: async () => { runs += 1; return 0; },
    setIntervalFn: (callback, ms) => {
      scheduled = callback;
      delay = ms;
      return { unref() {} };
    },
    logger: { info() {}, error() {} },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(runs, 1);
  assert.equal(delay, 24 * 60 * 60 * 1000);
  assert.equal(delay, LOGIN_HISTORY_CLEANUP_INTERVAL_MS);

  scheduled();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(runs, 2);
  stop();
});

test('cleanup failures are logged and do not escape the scheduler', async () => {
  const errors = [];
  let scheduled;
  startLoginHistoryRetention({
    cleanup: async () => { throw new Error('database unavailable'); },
    setIntervalFn: (callback) => { scheduled = callback; return { unref() {} }; },
    logger: { info() {}, error: (...args) => errors.push(args) },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /cleanup failed/);

  scheduled();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(errors.length, 2);
});
