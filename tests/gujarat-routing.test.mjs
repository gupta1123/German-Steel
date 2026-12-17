import test from 'node:test';
import assert from 'node:assert/strict';
import { isPosition, roadGeometry, roadLegs } from '../lib/gujarat-routing.ts';

const a = [23.0225, 72.5714], b = [23.045, 72.587];
test('road geometry retains bends and converts GeoJSON to Leaflet order', () => {
  const road = [[72.5714,23.0225,55],[72.572,23.024,52],[72.587,23.045,51]];
  assert.deepEqual(roadGeometry(road,a,b),[a,[23.024,72.572],b]);
  assert.equal(roadGeometry(road,b,a),null);
  assert.equal(roadGeometry([road[0],null,road[2]],a,b),null);
  assert.equal(isPosition(['23',72]),false);
});
test('drift and uncovered legs do not create shortcuts or shift hover samples', async () => {
  const outside = [28.6,77.2];
  const legs = await roadLegs([a,a,b,outside,a,b], async (start,end) => [start,end]);
  assert.deepEqual(legs,[[],[a,b],null,null,[a,b]]);
});
