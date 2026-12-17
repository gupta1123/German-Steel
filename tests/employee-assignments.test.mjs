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

test('sales segment checkboxes round-trip all combinations, independent of click order', async () => {
  const { roleForSegments, segmentsForRole } = await import('../lib/employee-access-roles.ts');
  const cases = {
    RETAIL_FE: ['Retail'], EMPANELMENT_FE: ['Institutional'], PROJECT_FE: ['Project'],
    RETAIL_EMPANELMENT_FE: ['Retail', 'Institutional'], RETAIL_PROJECT_FE: ['Retail', 'Project'],
    INSTITUTION_PROJECT_FE: ['Institutional', 'Project'], DUAL_FE: ['Retail', 'Institutional', 'Project'],
  };
  for (const [role, selected] of Object.entries(cases)) {
    assert.deepEqual(segmentsForRole(role), selected);
    assert.equal(roleForSegments([...selected].reverse()), role);
  }
  assert.equal(roleForSegments([]), '');
  assert.deepEqual(segmentsForRole('MANAGER'), []);
});

test('profile updates, sales roles and district replacements use separate employee calls', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer token');
    if (init.body) assert.equal(init.headers['Content-Type'], 'application/json');
    calls.push([init.method ?? 'GET', new URL(url).pathname, init.body && JSON.parse(init.body)]);
    return Response.json(url.endsWith('/districts') ? [{ id: 1, name: 'Ahmedabad' }] : { id: 66 });
  });
  const path = '/api/common/employees/66';
  await teamsApi.updateEmployeeProfile('token', 66, { city: 'Ahmedabad' });
  await teamsApi.updateEmployeeProfile('token', 66, { role: 'DUAL_FE' });
  const assigned = await teamsApi.getEmployeeDistricts('token', 66);
  await teamsApi.updateEmployeeDistricts('token', 66, [...assigned, 2]);
  await teamsApi.updateEmployeeDistricts('token', 66, []);
  assert.deepEqual(calls, [
    ['PUT', path, { city: 'Ahmedabad' }], ['PUT', path, { role: 'DUAL_FE' }],
    ['GET', path + '/districts', undefined], ['PUT', path + '/districts', { districtIds: [1, 2] }],
    ['PUT', path + '/districts', { districtIds: [] }],
  ]);
});

test('unreadable district assignments cannot be mistaken for an empty selection', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ name: 'Incomplete data' }]));
  await assert.rejects(teamsApi.getEmployeeDistricts('token', 66), /Invalid assigned district/);
});
