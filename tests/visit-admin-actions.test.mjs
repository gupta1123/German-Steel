import test from 'node:test';
import assert from 'node:assert/strict';
import { visitsApi, isOpenVisit, adminVisitOutcomes } from '../lib/visits-api.ts';
import { hasAdminRemovalRole } from '../lib/admin-removals-api.ts';

test('admin controls are for ongoing visits only', () => {
  assert.equal(hasAdminRemovalRole('MANAGER', { authorities: [{ authority: 'ROLE_ADMIN' }] }), true);
  for (const role of ['FIELD_OFFICER', 'MANAGER', 'OWNER', null]) assert.equal(hasAdminRemovalRole(role), false);
  const row = { checkinTime: '09:00', checkoutTime: null };
  assert.equal(isOpenVisit(row), true);
  assert.equal(isOpenVisit({ ...row, active: false }), false);
  assert.equal(isOpenVisit({ ...row, checkinTime: '-' }), false);
  assert.equal(isOpenVisit({ ...row, checkoutTime: '11:15' }), false);
});

test('admin completion sends only reason by default and preserves server checkout time', async t => {
  const updated = { id: 322, actualCheckoutAt: '2026-12-17T10:01:00Z' };
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(updated));
  const result = await visitsApi.resolveOpenVisit('admin', 322, 'complete', ' Phone failed ', { outcome: '', discussionSummary: ' ' });
  assert.deepEqual(result, updated);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/api/admin/visits/322/check-out');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer admin');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { reason: 'Phone failed' });
});

test('optional visit fields are independent of the audit reason', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 322 }));
  for (const outcome of Object.keys(adminVisitOutcomes)) {
    const details = { outcome, discussionSummary: 'Next order', nextActionText: 'Call', nextActionDate: '2026-12-18', nextVisitDate: '2026-12-19' };
    await visitsApi.resolveOpenVisit('admin', 322, 'complete', 'Phone failed', details);
    assert.deepEqual(JSON.parse(mock.mock.calls.at(-1).arguments[1].body), { reason: 'Phone failed', ...details });
  }
});

test('permanent deletion uses DELETE with only a reason and accepts empty 204', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }));
  await visitsApi.resolveOpenVisit('admin', 322, 'delete', 'x'.repeat(500), { outcome: 'NO_PROGRESS' });
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/api/admin/visits/322');
  assert.equal(init.method, 'DELETE');
  assert.equal(init.headers.Authorization, 'Bearer admin');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { reason: 'x'.repeat(500) });
});

test('invalid requests never reach the API and failed mutations are never retried', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Visit missing' }, { status: 404 }));
  for (const action of ['complete', 'delete']) {
    for (const reason of ['   ', 'x'.repeat(501)]) await assert.rejects(visitsApi.resolveOpenVisit('admin', 322, action, reason));
    await assert.rejects(visitsApi.resolveOpenVisit('', 322, action, 'Duplicate'));
  }
  await assert.rejects(visitsApi.resolveOpenVisit('admin', 322, 'complete', 'Reason', { outcome: 'SUCCESS' }));
  assert.equal(mock.mock.callCount(), 0);
  await assert.rejects(visitsApi.resolveOpenVisit('admin', 322, 'delete', 'Duplicate'), { status: 404 });
  assert.equal(mock.mock.callCount(), 1);
});
