import test from 'node:test';
import assert from 'node:assert/strict';
import { canManageEmployeeAssignments } from '../lib/auth.ts';
import { FIELD_EXECUTIVE_ROLE_LABELS } from '../lib/employee-access-roles.ts';
import { getEmployeeFullRoleLabel, getEmployeeRoleFormValue } from '../lib/employee-role.ts';
import { teamsApi } from '../lib/teams-api.ts';

test('assignment permissions require a login role or all-zones scope', () => {
  const user = authority => ({ authorities: [{ authority }] });
  assert.equal(canManageEmployeeAssignments('ADMIN'), true);
  assert.equal(canManageEmployeeAssignments('role_manager'), true);
  assert.equal(canManageEmployeeAssignments('EMPLOYEE', user('SCOPE_ALL_ZONES_ALL_MODULES')), true);
  for (const job of ['EMPLOYEE_ROLE_MANAGER', 'HO_ADMIN', 'ZONAL_SUPERVISOR', 'DUAL_FE']) {
    assert.equal(canManageEmployeeAssignments('EMPLOYEE', user(job)), false);
  }
});

test('all seven combinations map to the field officer editor and matching employee labels', () => {
  assert.equal(Object.keys(FIELD_EXECUTIVE_ROLE_LABELS).length, 7);
  for (const [role, label] of Object.entries(FIELD_EXECUTIVE_ROLE_LABELS)) {
    assert.equal(getEmployeeRoleFormValue(role), 'Field Officer');
    assert.equal(getEmployeeFullRoleLabel(role), label);
  }
});

test('sales regions use paged IDs, retain existing regions, and support clearing all', async t => {
  const updates = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(init.headers.Authorization, 'Bearer token');
    if (pathname === '/api/common/regions') {
      assert.equal(searchParams.get('size'), '50');
      const page = Number(searchParams.get('page'));
      const content = page === 0
        ? [{ id: 12, name: 'South', active: true }, { id: 17, name: 'Former', active: false }]
        : [{ id: 20, name: 'South', active: true }];
      return Response.json({ content, number: page, totalPages: 2 });
    }
    if (pathname === '/api/common/employees/66') {
      return Response.json({ id: 66, role: 'EMPANELMENT_FE', regionIds: [12] });
    }
    assert.equal(pathname, '/api/common/employees/66/regions');
    assert.equal(init.method, 'PUT');
    updates.push(JSON.parse(init.body));
    return Response.json({ id: 66, ...updates.at(-1) });
  });
  const employee = await teamsApi.getEmployeeById('token', 66);
  assert.equal(employee.role, 'EMPANELMENT_FE');
  const regions = await teamsApi.getRegions('token');
  assert.deepEqual(regions.filter(item => item.active).map(item => item.id), [12, 20]);
  await teamsApi.updateEmployeeRegions('token', employee.id, [...employee.regionIds, 20]);
  await teamsApi.updateEmployeeRegions('token', employee.id, []);
  assert.deepEqual(updates, [{ regionIds: [12, 20] }, { regionIds: [] }]);
});
