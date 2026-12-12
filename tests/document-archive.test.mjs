import test from 'node:test';
import assert from 'node:assert/strict';
import { removeRecord } from '../lib/removal-api.ts';
import { ProjectsAPI } from '../lib/projects-api.ts';
import { InstitutionsAPI } from '../lib/institutions-api.ts';

test('archiving uses only the document endpoint and active parent lists omit archived files', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    calls.push([init.method ?? 'GET', pathname]);
    assert.equal(init.headers.Authorization, 'Bearer token');
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json({ content: [{ id: 1, active: false }, { id: 2, active: true }, { id: 3 }] });
  });
  await removeRecord('token', '/api/common/documents/1');
  for (const source of [ProjectsAPI, InstitutionsAPI]) {
    const documents = await source.getDocuments(8, 'token');
    assert.deepEqual(documents.map(doc => doc.id), [2, 3]);
  }
  assert.deepEqual(calls, [
    ['DELETE', '/api/common/documents/1'],
    ['GET', '/api/common/projects/8/documents'],
    ['GET', '/api/common/institutions/8/documents'],
  ]);
});
