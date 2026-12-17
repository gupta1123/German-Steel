import { isPosition, roadGeometry, roadLegs, type Position } from '@/lib/gujarat-routing';

const cache = new Map<string, Position[]>();

export async function POST(request: Request) {
  // Local pilot only. Never forward GPS data to a hosted routing service.
  if (process.env.NODE_ENV !== 'development' || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.get('host') ?? '')) {
    return new Response(null, { status: 404 });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null, { status: 415 });
  const points: unknown = await request.json().catch(() => null);
  if (!Array.isArray(points) || points.length < 2 || points.length > 200 || !points.every(isPosition)) {
    return new Response(null, { status: 400 });
  }

  try {
    const legs = await roadLegs(points, async (a, b) => {
      request.signal.throwIfAborted();
      const key = [a, b].map(([lat, lng]) => lng.toFixed(6) + ',' + lat.toFixed(6)).join('|');
      const saved = cache.get(key);
      if (saved) return saved;
      const params = new URLSearchParams({ lonlats: key, profile: 'car-fast', format: 'geojson', alternativeidx: '0' });
      const res = await fetch('http://127.0.0.1:17777/brouter?' + params, {
        redirect: 'error', cache: 'no-store', signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const geometry = data?.features?.[0]?.geometry;
      const path = geometry?.type === 'LineString' ? roadGeometry(geometry.coordinates, a, b) : null;
      if (path) {
        if (cache.size >= 512) cache.delete(cache.keys().next().value!);
        cache.set(key, path);
      }
      return path;
    });
    return Response.json(legs, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
