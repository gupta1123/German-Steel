"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Home, UserRound } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import type { Position, RoadLeg } from '@/lib/gujarat-routing';
import 'leaflet/dist/leaflet.css';
import './location-map.css';
import { clusterLocations, validCoordinates, type LocationMarker } from '@/lib/employee-locations';

interface LeafletMapProps {
  center: [number, number]; zoom: number;
  highlightedEmployee: Record<string, unknown> | null;
  markers?: LocationMarker[];
  route?: LocationMarker[];
  onMarkerClick?: (marker: LocationMarker) => void;
  fitMarkers?: boolean;
  viewKey?: string;
}
const homeSvg = renderToStaticMarkup(<Home size={16} aria-hidden />);
const employeeSvg = renderToStaticMarkup(<UserRound size={16} aria-hidden />);
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const markerLabel = (marker: LocationMarker) => marker.type === 'visit'
  ? `Visit ${marker.order ?? ''}: ${marker.name || 'Customer'}`
  : marker.type === 'tracking'
    ? `Tracking point ${marker.order ?? ''}`
    : marker.type === 'house'
      ? marker.name || 'Home location'
      : `${marker.name || 'Employee'}: last-known location`;

function pointIcon(marker: LocationMarker) {
  const type = marker.type || 'live';
  const content = type === 'house'
    ? homeSvg
    : type === 'visit' || type === 'tracking'
      ? escapeHtml(String(marker.order ?? ''))
      : employeeSvg;
  return L.divIcon({ className: 'location-marker',
    html: `<span class="location-marker-face location-marker-${type}" aria-label="${escapeHtml(markerLabel(marker))}">${content}</span>`,
    iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -20] });
}

function LocationDetails({ marker }: { marker: LocationMarker }) {
  return <div className="location-popup-content">
    <h3>{marker.name || 'Employee location'}</h3>
    <p className="location-popup-kind">{marker.type === 'house' ? 'Home location' : marker.type === 'visit' ? `Visit ${marker.order ?? ''} · ${marker.subtitle || ''}` : marker.type === 'tracking' ? `Recorded point ${marker.order ?? ''}` : 'Last-known location'}</p>
    {marker.type !== 'visit' && marker.type !== 'tracking' && marker.subtitle && <p>{marker.type === 'live' ? 'Updated: ' : ''}{marker.subtitle}</p>}
    {marker.tooltipLines?.map((line, index) => {
      const separator = line.indexOf(': ');
      return <div className="location-popup-row" key={index}><span>{separator < 0 ? '' : line.slice(0, separator)}</span><strong>{separator < 0 ? line : line.slice(separator + 2)}</strong></div>;
    })}
    <div className="location-popup-coordinate">Recorded coordinates: {marker.lat.toFixed(5)}, {marker.lng.toFixed(5)}{marker.coordinateSource ? ` · ${marker.coordinateSource}` : ''}</div>
    {marker.visitId != null && <a className="location-popup-link" href={`/dashboard/visits/${marker.visitId}`}>View visit details →</a>}
  </div>;
}

function MapViewport({ markers, center, zoom, fitMarkers, viewKey }: { markers: LocationMarker[]; center: [number, number]; zoom: number; fitMarkers: boolean; viewKey?: string }) {
  const map = useMap();
  // Timestamp-only refreshes preserve the user's pan and zoom.
  const geometry = markers.map(marker => `${marker.id}:${marker.lat}:${marker.lng}`).sort().join('|');
  useEffect(() => {
    const fit = () => {
      map.invalidateSize({ pan: false });
      if (fitMarkers && markers.length) {
        map.fitBounds(L.latLngBounds(markers.map(marker => [marker.lat, marker.lng] as [number, number])), { padding: [72, 72], maxZoom: 15, animate: false });
      } else map.setView(center, zoom, { animate: false });
    };
    fit();
    const observer = new ResizeObserver(() => { if (map.getContainer().clientWidth > 0) fit(); });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
    // geometry represents marker positions, not incoming array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, geometry, viewKey, fitMarkers, center[0], center[1], zoom]);
  return null;
}

function LocationLayers({ markers, focused, onMarkerClick }: { markers: LocationMarker[]; focused: boolean; onMarkerClick?: (marker: LocationMarker) => void }) {
  const map = useMap();
  // fitBounds may run before this layer subscribes on the first render.
  const subscribe = useCallback((notify: () => void) => {
    map.on('zoomend', notify);
    return () => { map.off('zoomend', notify); };
  }, [map]);
  const zoom = useSyncExternalStore(subscribe, () => map.getZoom());
  const project = (marker: LocationMarker) => map.project([marker.lat, marker.lng], zoom);
  const groups = clusterLocations(markers.map(marker => {
    const { x, y } = project(marker);
    return { marker, x, y };
  }));

  return <>
    {groups.map(group => {
      const { marker } = group[0];
      const position: [number, number] = [marker.lat, marker.lng];
      const key = `${marker.type}-${marker.id}`;
      if (group.length === 1) {
        const label = markerLabel(marker);
        return <Marker key={key} position={position} icon={pointIcon(marker)} title={label} alt={label}
          eventHandlers={!focused && onMarkerClick ? { click: () => onMarkerClick(marker) } : undefined}>
          <Popup minWidth={180} maxWidth={280} className="employee-location-popup"><LocationDetails marker={marker} /></Popup>
        </Marker>;
      }
      const members = group.map(p => p.marker).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const caption = members.every(m => m.type === 'visit') ? 'visits' : focused ? 'points' : 'people';
      const hasHome = members.some(m => m.type === 'house');
      const hasGps = members.some(m => m.type === 'live');
      const badges = focused ? [
        hasGps && `<span class="location-badge location-marker-live">${employeeSvg}</span>`,
        hasHome && `<span class="location-badge location-marker-house">${homeSvg}</span>`,
      ].filter(Boolean).join('') : '';
      const label = [`${members.length} nearby ${caption}`, focused && hasGps && 'Latest GPS', focused && hasHome && 'Home'].filter(Boolean).join(' · ');
      const bounds = L.latLngBounds(members.map(m => [m.lat, m.lng] as [number, number]));
      const canZoom = zoom < map.getMaxZoom() && !bounds.getNorthEast().equals(bounds.getSouthWest());
      const expand = () => {
        map.closePopup();
        map.fitBounds(bounds, { padding: [55, 55], maxZoom: 20, animate: false });
      };
      return <Marker key={`group-${key}-${zoom}`} position={position} title={label} alt={label}
        eventHandlers={!focused && canZoom ? { click: expand } : undefined}
        icon={L.divIcon({ className: 'location-marker', iconSize: [46, 46], iconAnchor: [23, 23],
          html: `<span class="location-cluster" data-visit="${caption === 'visits'}" data-home="${hasHome}">${members.length}<small>${caption}</small></span>${badges}` })}>
        {(focused || !canZoom) && <Popup minWidth={200} maxWidth={270} className="employee-location-popup">
          {canZoom && <button type="button" className="mb-2 font-medium underline" onClick={expand}>Zoom in</button>}
          <div className="max-h-48 divide-y overflow-y-auto overscroll-contain">
            {members.map(m => <div key={m.id} className="py-2" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 125px' }}>
              {!focused && onMarkerClick && <button type="button" className="underline" onClick={() => onMarkerClick(m)}>Show employee</button>}
              <LocationDetails marker={m} />
            </div>)}
          </div>
        </Popup>}
      </Marker>;
    })}
  </>;
}

function SampleDetails({ samples }: { samples: LocationMarker[] }) {
  return <div className="space-y-2 text-xs">
    {samples.map(point => <div key={point.id}>
      <strong>{point.subtitle}</strong>
      <div>{point.lat.toFixed(6)}, {point.lng.toFixed(6)}</div>
      {point.tooltipLines?.slice(1).map(line => <div key={line}>{line}</div>)}
    </div>)}
  </div>;
}

function useRoadJourney(route?: LocationMarker[]) {
  const [result, setResult] = useState<{ key: string; legs: RoadLeg[] | null }>();
  const [retry, setRetry] = useState(0);
  const points = route?.map(p => [p.lat, p.lng] as Position) ?? [];
  const moving = points.some(([lat, lng]) => lat !== points[0][0] || lng !== points[0][1]);
  const local = process.env.NODE_ENV === 'development' && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const body = moving && local ? JSON.stringify(points) : '';
  const key = body + ':' + retry;
  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    fetch('/api/journey', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error('Routing unavailable');
      const legs: RoadLeg[] = await response.json();
      if (!controller.signal.aborted) setResult({ key, legs });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, legs: null });
    });
    return () => controller.abort();
  }, [body, key]);

  const legs = result?.key === key ? result.legs : undefined;
  const paths = !body ? points.slice(1).map((p, i) => [points[i], p]) : legs ?? [];
  const label = !moving ? '' : !body ? 'Direct GPS connections'
    : legs === undefined ? 'Finding roads…' : legs === null ? 'Local router unavailable'
    : !legs.some(path => path?.length) ? (legs.includes(null) ? 'No road match · GPS only' : 'No significant movement')
    : legs.includes(null) ? 'Estimated road route · gaps shown' : 'Estimated road route';
  return { paths, label, retry: legs === null ? () => setRetry(n => n + 1) : null };
}

function JourneyLine({ route, paths }: { route: LocationMarker[]; paths: RoadLeg[] }) {
  const lines = paths.filter((line): line is Position[] => !!line?.length);
  const stationary = route.every(p => p.lat === route[0].lat && p.lng === route[0].lng);
  return <>
    {lines.length > 0 && <>
      <Polyline positions={lines} smoothFactor={0} interactive={false} pathOptions={{ color: 'white', opacity: 0.85, weight: 7 }} />
      <Polyline positions={lines} smoothFactor={0} interactive={false} pathOptions={{ color: '#2563eb', weight: 4 }} />
    </>}
    {route.map((point, index) => {
      const path = paths[index];
      if (stationary && index > 0) return null;
      if (!stationary && path?.length) {
        const samples = [point, route[index + 1]];
        return <Polyline key={point.id} positions={path} smoothFactor={0} pathOptions={{ weight: 18, opacity: 0 }}>
          <Tooltip sticky direction="auto" opacity={1}><SampleDetails samples={samples} /></Tooltip>
          <Popup><SampleDetails samples={samples} /></Popup>
        </Polyline>;
      }
      if (!stationary && paths[index - 1]?.length && path !== null) return null;
      const samples = stationary && route.length > 1 ? [point, route[route.length - 1]] : [point];
      return <CircleMarker key={point.id} center={[point.lat, point.lng]} radius={stationary ? 7 : 4}
        pathOptions={{ color: 'white', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }}>
        <Tooltip><SampleDetails samples={samples} /></Tooltip>
        <Popup><SampleDetails samples={samples} /></Popup>
      </CircleMarker>;
    })}
  </>;
}

export default function LeafletMap({ center, zoom, highlightedEmployee, markers = [], route, onMarkerClick, fitMarkers = false, viewKey }: LeafletMapProps) {
  const road = useRoadJourney(route);
  const [tileError, setTileError] = useState(false);
  const [tileRetry, setTileRetry] = useState(0);
  const validMarkers = useMemo(() => markers.filter(marker => !String(marker.id).startsWith('no-location-') && validCoordinates(marker.lat, marker.lng))
    .map(marker => ({ ...marker, lat: Number(marker.lat), lng: Number(marker.lng) })), [markers]);
  return <div className="employee-location-map relative h-full w-full">
    <MapContainer center={center} zoom={zoom} style={{ height: '100%', width: '100%' }} scrollWheelZoom={true}>
      <MapViewport markers={route ? [...validMarkers, ...route] : validMarkers} center={center} zoom={zoom} fitMarkers={fitMarkers} viewKey={viewKey} />
      <TileLayer key={tileRetry} url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        referrerPolicy="strict-origin-when-cross-origin" maxNativeZoom={19} maxZoom={20}
        eventHandlers={{ tileerror: () => setTileError(true) }} />
      {route && route.length > 0 && <JourneyLine route={route} paths={road.paths} />}
      <LocationLayers markers={validMarkers} focused={highlightedEmployee != null} onMarkerClick={onMarkerClick} />
    </MapContainer>
    {road.label && <div role="status" className="absolute right-3 top-3 z-[500] rounded-md border bg-card/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm">
      {road.label}
      {road.retry && <button type="button" className="ml-2 underline" onClick={road.retry}>Retry</button>}
    </div>}
    {tileError && <div role="alert" className="absolute bottom-8 left-2 right-2 z-[600] flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs text-foreground shadow-sm">Some map tiles could not load.<button type="button" className="font-medium underline" onClick={() => { setTileError(false); setTileRetry(value => value + 1); }}>Retry map</button></div>}
  </div>;
}
