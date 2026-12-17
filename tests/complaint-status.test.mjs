import test from 'node:test';
import assert from 'node:assert/strict';
import { cancellationBlock } from '../lib/complaint-status.ts';

test('open and in-progress complaints allow cancellation', () => {
  for (const status of ['OPEN', 'IN_PROGRESS']) assert.equal(cancellationBlock(status), null);
});

test('closed complaints explain their disabled cancellation action', () => {
  assert.match(cancellationBlock('COMPLETED'), /Completed complaints cannot be cancelled/);
  assert.match(cancellationBlock('CANCELLED'), /already cancelled/);
  assert.ok(cancellationBlock('UNKNOWN'));
});

test('cancelled complaints are excluded before pagination and detail requests', async t => {
  const { tasksApi } = await import('../lib/tasks-api.ts');
  const tasks = ['CANCELLED', 'OPEN', 'COMPLETED', 'CANCELLED', 'IN_PROGRESS'].map((status, i) =>
    ({ id: i + 1, taskTitle: 'Complaint', taskType: 'COMPLAINT', status }));
  tasks.push({ id: 6, taskTitle: 'Requirement', taskType: 'REQUIREMENT', status: 'CANCELLED' });
  const requested = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === '/api/tasks/visible') return Response.json({ content: tasks, totalPages: 1 });
    const id = Number(searchParams.get('id'));
    requested.push(id);
    return Response.json(tasks[id - 1]);
  });
  const first = await tasksApi.getComplaintsPage('token', { size: 2 });
  const last = await tasksApi.getComplaintsPage('token', { size: 2, page: 1 });
  assert.equal(first.totalElements, 3);
  assert.equal(first.totalPages, 2);
  assert.deepEqual(first.content.map(task => task.id), [2, 3]);
  assert.deepEqual(last.content.map(task => task.id), [5]);
  assert.deepEqual(requested, [2, 3, 5]);
  assert.equal((await tasksApi.getRequirementsPage('token')).content[0].id, 6);
});
