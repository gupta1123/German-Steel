/** Pure location rules shared by the map, roster and regression tests. */
export interface LocationMarker {
  id: number | string;
  employeeId?: number;
  name?: string;
  lat: number;
  lng: number;
  type?: 'live' | 'house' | 'visit' | 'tracking';
  subtitle?: string;
  tooltipLines?: string[];
  order?: number;
  updatedAt?: number | null;
  visitId?: number;
  coordinateSource?: string;
}

/** Most recently updated GPS first; unknown updates last, with A–Z ties. */
export function sortEmployeesByLocationUpdate<T extends {
  id: number; name: string; hasLocation?: boolean; locationTimestamp?: number | null;
}>(employees: readonly T[]): T[] {
  const timestamp = (employee: T) => employee.hasLocation &&
    employee.locationTimestamp != null && Number.isFinite(employee.locationTimestamp)
    ? employee.locationTimestamp : -Infinity;
  return [...employees].sort((left, right) => {
    const leftTime = timestamp(left), rightTime = timestamp(right);
    if (leftTime !== rightTime) return leftTime > rightTime ? -1 : 1;
    return left.name.trim().localeCompare(right.name.trim(), 'en', { sensitivity: 'base' }) || left.id - right.id;
  });
}

export function validCoordinates(lat: unknown, lng: unknown): boolean {
  if (lat == null || lng == null || lat === '' || lng === '') return false;
  const a = Number(lat), b = Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0);
}

export function employeeHomeMarker(employee: {
  id: number; name: string; houseLatitude?: number | null; houseLongitude?: number | null;
}): LocationMarker | null {
  if (!validCoordinates(employee.houseLatitude, employee.houseLongitude)) return null;
  return {
    id: `house-${employee.id}`, employeeId: employee.id, name: `${employee.name} · Home`,
    type: 'house', lat: Number(employee.houseLatitude), lng: Number(employee.houseLongitude),
    subtitle: 'Saved home location',
  };
}

// The API supplies Indian local date/time without an offset. Do not let the
// viewing device's timezone move a GPS update into another day.
export function locationTimestamp(date?: string | null, time?: string | null): number | null {
  if (!date) return null;
  const raw = date.includes('T') ? date : `${date}T${time || '00:00:00'}`;
  const zoned = /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw) ? raw : `${raw}+05:30`;
  const value = Date.parse(zoned);
  return Number.isFinite(value) ? value : null;
}

export function locationAge(timestamp: number | null | undefined, now = Date.now()) {
  if (timestamp == null || !Number.isFinite(timestamp) || timestamp > now + 60_000) {
    return { label: 'Update time unavailable', fresh: false };
  }
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  const age = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} hr ago` : `${Math.floor(minutes / 1440)} days ago`;
  return { label: `Updated ${age}`, fresh: minutes < 15 };
}

export function formatLocationTime(timestamp: number | null | undefined): string {
  return timestamp == null ? 'Time unavailable' : new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(timestamp) + ' IST';
}

export function latestLocationMarkers(rows: Array<{ empId: number; empName: string; latitude: number; longitude: number; updatedAt: string; updatedTime: string }>): LocationMarker[] {
  const latest = new Map<number, LocationMarker>();
  for (const row of rows) {
    if (!validCoordinates(row.latitude, row.longitude)) continue;
    const updatedAt = locationTimestamp(row.updatedAt, row.updatedTime);
    const previous = latest.get(row.empId);
    if (previous && (previous.updatedAt ?? -Infinity) >= (updatedAt ?? -Infinity)) continue;
    latest.set(row.empId, { id: row.empId, employeeId: row.empId, name: row.empName,
      lat: Number(row.latitude), lng: Number(row.longitude), type: 'live', updatedAt,
      subtitle: formatLocationTime(updatedAt) });
  }
  return [...latest.values()].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
}

interface JourneyPoint {
  id: number; employeeId: number; employeeName: string; storeName: string;
  lat: number; lng: number; coordinateSource: string; visitDate: string;
  checkinDate?: string | null; checkinTime?: string | null;
  checkoutDate?: string | null; checkoutTime?: string | null;
  purpose?: string | null; city?: string | null; state?: string | null; country?: string | null;
}

export function journeyLocationMarkers(visits: JourneyPoint[], start: string, end: string) {
  const unique = new Map<number, JourneyPoint>();
  for (const visit of visits) {
    const day = (visit.checkinDate || visit.visitDate || '').slice(0, 10);
    if (day >= start && day <= end) unique.set(visit.id, visit);
  }
  const ordered = [...unique.values()].sort((a, b) =>
    (locationTimestamp(a.checkinDate || a.visitDate, a.checkinTime) ?? Infinity) -
    (locationTimestamp(b.checkinDate || b.visitDate, b.checkinTime) ?? Infinity) || a.id - b.id);
  const markers: LocationMarker[] = [];
  ordered.forEach((visit, index) => {
    if (!validCoordinates(visit.lat, visit.lng)) return;
    const place = [visit.city, visit.state, visit.country].filter(Boolean).join(', ');
    markers.push({ id: `visit-${visit.id}`, visitId: visit.id, employeeId: visit.employeeId,
      name: visit.storeName || 'Visit', lat: Number(visit.lat), lng: Number(visit.lng), type: 'visit', order: index + 1,
      coordinateSource: visit.coordinateSource, subtitle: visit.purpose || 'Visit',
      tooltipLines: [
        `Check-in: ${formatLocationTime(locationTimestamp(visit.checkinDate || visit.visitDate, visit.checkinTime))}`,
        `Check-out: ${visit.checkoutDate ? formatLocationTime(locationTimestamp(visit.checkoutDate, visit.checkoutTime)) : 'Not recorded'}`,
        ...(place ? [`Customer address: ${place}`] : []),
      ] });
  });
  return { markers, total: ordered.length, unmapped: ordered.length - markers.length };
}

interface TrackingPoint {
  visitId?: number;
  customerName?: string;
  id: number | string;
  employeeId: number;
  latitude: number;
  longitude: number;
  capturedAt: string;
  provider?: string | null;
  accuracyMeters?: number | null;
  batteryPercent?: number | null;
}

/** Convert the new tracking-history response into a chronological map trail. */
export function trackingLocationMarkers(points: TrackingPoint[]) {
  const unique = new Map<string, TrackingPoint>();
  for (const point of points) {
    unique.set(String(point.id), point);
  }
  const ordered = [...unique.values()].sort((left, right) =>
    (locationTimestamp(left.capturedAt) ?? Infinity) -
    (locationTimestamp(right.capturedAt) ?? Infinity) ||
    String(left.id).localeCompare(String(right.id)));
  const markers: LocationMarker[] = [];
  ordered.forEach((point, index) => {
    if (!validCoordinates(point.latitude, point.longitude)) return;
    const capturedAt = locationTimestamp(point.capturedAt);
    const visit = point.provider === 'CHECKIN' || point.provider === 'CHECKOUT';
    const event = point.provider === 'CHECKIN' ? 'Check-in' : 'Check-out';
    const details = [
      `Recorded: ${formatLocationTime(capturedAt)}`,
      ...(point.accuracyMeters != null ? [`Accuracy: ${point.accuracyMeters} m`] : []),
      ...(point.batteryPercent != null ? [`Battery: ${point.batteryPercent}%`] : []),
    ];
    markers.push({
      id: `tracking-${point.id}`,
      employeeId: point.employeeId,
      name: visit ? point.customerName || 'Customer visit' : `Tracking point ${index + 1}`,
      visitId: point.visitId,
      lat: Number(point.latitude),
      lng: Number(point.longitude),
      type: visit ? 'visit' : 'tracking',
      order: index + 1,
      updatedAt: capturedAt,
      coordinateSource: point.provider || 'GPS',
      subtitle: visit ? event : formatLocationTime(capturedAt),
      tooltipLines: details,
    });
  });
  return { markers, total: ordered.length, unmapped: ordered.length - markers.length };
}

/** Group nearby screen points, without changing the underlying GPS coordinates. */
export function groupNearbyPoints<T extends { x: number; y: number }>(points: T[], distance = 44): T[][] {
  const groups: T[][] = [];
  for (const point of points) {
    const matches = groups.filter(group => group.some(other => Math.hypot(point.x - other.x, point.y - other.y) < distance));
    if (!matches.length) groups.push([point]);
    else {
      matches[0].push(point);
      for (const group of matches.slice(1)) { matches[0].push(...group); groups.splice(groups.indexOf(group), 1); }
    }
  }
  return groups;
}

/** IST has a fixed offset. Use the business day regardless of browser timezone. */
export function locationDay(timestamp?: number | null): string {
  return timestamp == null || !Number.isFinite(timestamp)
    ? '' : new Date(timestamp + 330 * 60000).toISOString().slice(0, 10);
}

// A trail contains periodic GPS samples and two possible events per visit.
export function visitLocationMarkers(points: TrackingPoint[], start: string, end: string) {
  const visits = new Map<number, TrackingPoint>();
  for (const point of points) {
    if (point.visitId == null || (point.provider !== 'CHECKIN' && point.provider !== 'CHECKOUT')) continue;
    const day = locationDay(locationTimestamp(point.capturedAt));
    if (day < start || day > end) continue;
    const previous = visits.get(point.visitId);
    if (!previous || !validCoordinates(previous.latitude, previous.longitude)
      || (previous.provider === 'CHECKOUT' && point.provider === 'CHECKIN' && validCoordinates(point.latitude, point.longitude))) {
      visits.set(point.visitId, point);
    }
  }
  return trackingLocationMarkers([...visits.values()]);
}

// Anchor each group at a real fix. A chain of nearby points must not swallow a whole route.
export function clusterLocations<T extends { x: number; y: number }>(points: T[], distance = 50) {
  const groups: T[][] = [];
  for (const point of points) {
    const match = groups.find(([anchor]) => Math.hypot(point.x - anchor.x, point.y - anchor.y) < distance);
    if (match) match.push(point);
    else groups.push([point]);
  }
  return groups;
}

// The visit day changes only the visits. Home and latest GPS are reference pins.
export function employeeMapPoints(employeeId: number | undefined, latest: LocationMarker | undefined,
  home: LocationMarker | undefined, visits: LocationMarker[], day: string) {
  const pins = [latest, home].filter((pin): pin is LocationMarker =>
    pin != null && employeeId != null && pin.employeeId === employeeId);
  const filtered = visits.filter(pin => pin.type === 'visit' && pin.employeeId === employeeId &&
    (day === 'all' || locationDay(pin.updatedAt) === day));
  return { pins: [...pins, ...filtered], visitCount: filtered.length };
}

// Use only captured GPS fixes. Visit check-ins, home and the latest-location
// reference pin must never add extra legs to a journey.
export function journeyDays(history: TrackingPoint[], employeeId: number, start: string, end: string) {
  const days = new Map<string, LocationMarker[]>();
  const fixes = history.filter(point => point.employeeId === employeeId && point.visitId == null
    && point.provider !== 'CHECKIN' && point.provider !== 'CHECKOUT');
  for (const marker of trackingLocationMarkers(fixes).markers) {
    const day = locationDay(marker.updatedAt);
    if (!day || day < start || day > end) continue;
    const points = days.get(day) ?? [];
    points.push(marker);
    days.set(day, points);
  }
  return days;
}
