// Leaflet uses latitude first. BRouter and GeoJSON use longitude first.
export type Position = [number, number];
export type RoadLeg = Position[] | null;

export function isPosition(p: unknown): p is Position {
  return Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
}

// The local tiles cover Gujarat and parts of neighbouring states.
function inCoverage([lat, lng]: Position) {
  return lat >= 20 && lat <= 24.9 && lng >= 68 && lng <= 74.6;
}

function metres(a: Position, b: Position) {
  return Math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 103000);
}

export function roadGeometry(coords: unknown, start: Position, end: Position): RoadLeg {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const path: Position[] = [];
  for (const pair of coords) {
    if (!Array.isArray(pair)) return null;
    const point: Position = [pair[1], pair[0]];
    if (!isPosition(point)) return null;
    path.push(point);
  }
  // Avoid presenting a distant road as the captured location.
  if (metres(start, path[0]) > 350 || metres(end, path[path.length - 1]) > 350) return null;
  return path;
}

export async function roadLegs(points: Position[], lookup: (a: Position, b: Position) => Promise<RoadLeg>) {
  const legs: RoadLeg[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!inCoverage(a) || !inCoverage(b)) legs.push(null);
    else if (metres(a, b) < 20) legs.push([]); // Stationary GPS drift
    else legs.push(await lookup(a, b));
  }
  return legs;
}
