import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const pricingPath = path.join(process.cwd(), 'app/dashboard/pricing/page.tsx');
const content = fs.readFileSync(pricingPath, 'utf8');
const withoutComments = content.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

const legacyPatterns = [
  '/brand/getByTeamAndDate',
  '/brand/getByDateRange',
  '/brand/create',
  '/brand/',
  'brand/getBy',
  '/store/filteredValues',
  '/store/*',
  '/report/getAvgValues',
  'getAvgValues',
  'API.getTeamByEmployee',
  '/employee/team/getbyEmployee',
  '/user/manage/current-user',
];

test('Pricing does not invoke legacy brand/store/report routes (actual fetch)', () => {
  for (const pattern of legacyPatterns) {
    // Check for actual fetch/API call, not just gap message
    const hasFetch = withoutComments.includes('fetch(') && withoutComments.includes(pattern);
    // For brand/store/report, ensure no fetch to those paths
    if (pattern.startsWith('/brand') || pattern.startsWith('/store') || pattern.startsWith('/report')) {
      assert.equal(hasFetch, false, `Should not fetch legacy ${pattern}`);
    }
    if (pattern === 'API.getTeamByEmployee' || pattern === '/employee/team/getbyEmployee') {
      assert.equal(withoutComments.includes('API.getTeamByEmployee'), false, 'Should not call API.getTeamByEmployee');
      assert.equal(withoutComments.includes('/employee/team/getbyEmployee'), false);
    }
    if (pattern === '/user/manage/current-user') {
      assert.equal(withoutComments.includes('/user/manage/current-user'), false);
    }
  }
  // Ensure no axios or direct brand fetch (gap message may mention the path, but not as fetch)
  assert.equal(withoutComments.includes('axios.get'), false, 'Should not use axios.get for brand');
  const hasBrandFetch = withoutComments.includes('fetch(') && withoutComments.includes('brand/getBy');
  assert.equal(hasBrandFetch, false, 'Should not fetch brand/getBy*');
});

test('Pricing uses competitor observations independently of brand usage', () => {
  assert.ok(withoutComments.includes('RetailAPI.getCompetitorBrands(token)'));
  assert.ok(withoutComments.includes('loadPricing(token, range, controller.signal)'));
  assert.ok(withoutComments.includes('priceReport(filtered)'));
  assert.equal(withoutComments.includes('/api/retail/brands'), false);
  assert.equal(withoutComments.includes('getBrandUsage'), false);
});

test('Pricing preserves permissions, loading, error recovery, empty states and cancellation', () => {
  assert.ok(content.includes('useAuth') && content.includes('getCorrectedRoleFlags'));
  assert.ok(content.includes('getPermittedRegionIds') && content.includes('isOutOfScope'));
  assert.ok(content.includes('adminRemovalPaths.pricing(row.id)'));
  assert.ok(content.includes('controller.abort()'));
  assert.ok(content.includes('Loading pricing report'));
  assert.ok(content.includes('No prices recorded for these dates'));
  assert.ok(content.includes('Could not load the full pricing report'));
  assert.ok(content.includes('if (savingRef.current) return'));
});
