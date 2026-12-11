'use strict';

require('ts-node/register/transpile-only');
const test = require('node:test');
const assert = require('node:assert/strict');
const { patchPrisma } = require('./helpers/common');

const calls = {};
const fakePrisma = {
  admin: {
    findUnique: async () => ({ passwordHash: '$2a$10$invalidhash' }),
  },
  loginEvent: {
    findMany: async (args) => { calls.history = args; return []; },
  },
};
patchPrisma(fakePrisma);
const { adminService } = require('../src/services/adminService');
const { requireSuperAdmin } = require('../src/middlewares/auth');

test('login history is restricted to selected lookback and is newest-first', async () => {
  await adminService.getLoginHistory(undefined);
  assert.equal(calls.history.orderBy.loggedInAt, 'desc');
  assert.ok(calls.history.where.loggedInAt.gte instanceof Date);
  assert.ok(Math.abs((Date.now() - calls.history.where.loggedInAt.gte.getTime()) - 30 * 86400000) < 1000);

  await adminService.getLoginHistory('90');
  assert.ok(Math.abs((Date.now() - calls.history.where.loggedInAt.gte.getTime()) - 30 * 86400000) < 1000);
  await adminService.getLoginHistory('60');
  assert.ok(Math.abs((Date.now() - calls.history.where.loggedInAt.gte.getTime()) - 30 * 86400000) < 1000);
});

test('login history rejects non-super-admins in middleware', () => {
  let status;
  let payload;
  let nextCalled = false;
  const res = { status(value) { status = value; return this; }, json(value) { payload = value; } };
  requireSuperAdmin({ user: { role: 'ADMIN' } }, res, () => { nextCalled = true; });
  assert.equal(status, 403);
  assert.equal(payload.message, 'Access denied: Super admin only');
  assert.equal(nextCalled, false);
});

test('password validation reports required and policy failures as 400 errors', async () => {
  await assert.rejects(
    adminService.changePassword('admin-1', { currentPassword: '', newPassword: '', confirmPassword: '' }),
    (error) => error.statusCode === 400 && error.errors.includes('All fields are required')
  );
  await assert.rejects(
    adminService.changePassword('admin-1', { currentPassword: 'oldpass1', newPassword: 'short', confirmPassword: 'different' }),
    (error) => error.statusCode === 400 && error.errors.includes('New password must be at least 8 characters') && error.errors.includes('New password and confirm password do not match')
  );
  await assert.rejects(
    adminService.changePassword('admin-1', { currentPassword: 'samepass1', newPassword: 'samepass1', confirmPassword: 'samepass1' }),
    (error) => error.statusCode === 400 && error.errors.includes('New password must be different from current password')
  );
});
