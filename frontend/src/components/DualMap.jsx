import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleMap, MarkerF, PolylineF, useJsApiLoader } from '@react-google-maps/api';
import { Layers, LocateFixed } from 'lucide-react';
import L from 'leaflet';
import { computeOfflineStreetRoute } from '../lib/offlineEngine';

const GOOGLE_LIBRARIES = ['places', 'geometry'];

// Clean Uber-Style Monochrome Light Grey/White Map Styling
const UBER_MONO_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#f3f3f3' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#52525b' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#eaeaea' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e6eedf' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e4e4e7' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#d4d4d8' }] },
];

const OFFLINE_HUBS = [
  { name: 'Gandhi Maidan Patna', lat: 25.6185, lng: 85.1447, major: true },
  { name: 'Patna Junction', lat: 25.6033, lng: 85.1376, major: true },
  { name: 'Boring Road', lat: 25.6155, lng: 85.1197, major: false },
  { name: 'Eco Park Patna', lat: 25.6030, lng: 85.1159, park: true, rDeg: 0.008 },
  { name: 'Patna Airport', lat: 25.5913, lng: 85.0880, major: true },
  { name: 'AIIMS Patna', lat: 25.5620, lng: 85.0419, major: true },
  { name: 'Hajipur', lat: 25.6892, lng: 85.2100, major: true },
  { name: 'Muzaffarpur', lat: 26.1226, lng: 85.3906, major: true },
  { name: 'Gaya', lat: 24.8058, lng: 84.9994, major: true },
  { name: 'Bodh Gaya', lat: 24.6959, lng: 84.9914, park: true, rDeg: 0.01, major: true },
  { name: 'Rajgir', lat: 25.0028, lng: 85.4184, park: true, rDeg: 0.012, major: true },
  { name: 'Darbhanga', lat: 26.1542, lng: 85.8918, major: true },
  { name: 'Bhagalpur', lat: 25.2425, lng: 86.9718, major: true },
  { name: 'Purnia', lat: 25.7771, lng: 87.4753, major: true },
];

const OFFLINE_ARTERIALS = [
  [[25.6185, 85.1447], [25.6033, 85.1376], [25.6090, 85.0956], [25.5913, 85.0880], [25.5620, 85.0419]],
  [[25.6185, 85.1447], [25.6892, 85.2100], [26.1226, 85.3906], [26.1542, 85.8918], [25.7771, 87.4753]],
  [[25.6033, 85.1376], [25.2133, 84.9877], [24.8058, 84.9994], [24.6959, 84.9914]],
  [[25.6033, 85.1376], [25.1982, 85.5149], [25.0028, 85.4184]],
  [[25.6892, 85.2100], [25.4182, 86.1272], [25.2425, 86.9718]],
];

function latLngToPixelInTile(lat, lng, coords, tileSize = 256) {
  const n = 2 ** coords.z;
  const xGlobal = ((lng + 180) / 360) * n * tileSize;
  const latRad = (lat * Math.PI) / 180;
  const yGlobal =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * tileSize;
  return [xGlobal - coords.x * tileSize, yGlobal - coords.y * tileSize];
}

function tileToLatLngBounds(coords) {
  const n = 2 ** coords.z;
  const lngWest = (coords.x / n) * 360 - 180;
  const lngEast = ((coords.x + 1) / n) * 360 - 180;
  const latNorth = (Math.atan(Math.sinh(Math.PI * (1 - (2 * coords.y) / n))) * 180) / Math.PI;
  const latSouth =
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * (coords.y + 1)) / n))) * 180) / Math.PI;
  return { latNorth, latSouth, lngWest, lngEast };
}

function createOfflineVectorLayer() {
  const LayerClass = L.GridLayer.extend({
    createTile(coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      tile.width = size.x * dpr;
      tile.height = size.y * dpr;
      tile.style.width = `${size.x}px`;
      tile.style.height = `${size.y}px`;

      const ctx = tile.getContext('2d');
      ctx.scale(dpr, dpr);

      // Uber monochrome light grey land
      ctx.fillStyle = '#EFEFEF';
      ctx.fillRect(0, 0, size.x, size.y);

      const b = tileToLatLngBounds(coords);
      const z = coords.z;

      const parkStep = 0.025;
      const startLatP = Math.floor(b.latSouth / parkStep) * parkStep;
      const startLngP = Math.floor(b.lngWest / parkStep) * parkStep;
      ctx.fillStyle = '#E5EDDC';
      for (let lt = startLatP; lt <= b.latNorth + parkStep; lt += parkStep) {
        for (let ln = startLngP; ln <= b.lngEast + parkStep; ln += parkStep) {
          const hash = Math.abs(Math.sin(lt * 127.1 + ln * 311.7));
          if (hash > 0.78) {
            const [px, py] = latLngToPixelInTile(lt + 0.008, ln + 0.008, coords, size.x);
            const r = z >= 14 ? 26 : z >= 12 ? 12 : 5;
            ctx.beginPath();
            ctx.rect(px - r, py - r * 0.7, r * 2, r * 1.4);
            ctx.fill();
          }
        }
      }

      const drawGeoGrid = (stepDeg, casingWidth, fillWidth, casingColor, fillColor) => {
        const lat0 = Math.floor(b.latSouth / stepDeg) * stepDeg;
        const lng0 = Math.floor(b.lngWest / stepDeg) * stepDeg;
        const drawPass = (width, color) => {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          for (let lt = lat0; lt <= b.latNorth + stepDeg; lt += stepDeg) {
            const [, py] = latLngToPixelInTile(lt, b.lngWest, coords, size.x);
            const wave = Math.sin(lt * 90) * 5;
            ctx.moveTo(0, py);
            ctx.quadraticCurveTo(size.x * 0.5, py + wave, size.x, py);
          }
          for (let ln = lng0; ln <= b.lngEast + stepDeg; ln += stepDeg) {
            const [px] = latLngToPixelInTile(b.latNorth, ln, coords, size.x);
            const wave = Math.cos(ln * 90) * 5;
            ctx.moveTo(px, 0);
            ctx.quadraticCurveTo(px + wave, size.y * 0.5, px, size.y);
          }
          ctx.stroke();
        };
        if (casingWidth > 0) drawPass(casingWidth, casingColor);
        drawPass(fillWidth, fillColor);
      };

      if (z >= 14) drawGeoGrid(0.0045, 0, z >= 16 ? 3.2 : 1.8, '#DFDFDF', '#FFFFFF');
      if (z >= 12) drawGeoGrid(0.018, z >= 14 ? 6 : 3.5, z >= 14 ? 4.4 : 2.4, '#DCDCDC', '#FFFFFF');
      drawGeoGrid(0.06, z >= 13 ? 8 : 4.5, z >= 13 ? 6 : 3, '#D4D4D8', '#FFFFFF');

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = z >= 14 ? 6 : 3.4;
      ctx.lineCap = 'round';
      OFFLINE_ARTERIALS.forEach((chain) => {
        ctx.beginPath();
        chain.forEach(([lt, ln], idx) => {
          const [px, py] = latLngToPixelInTile(lt, ln, coords, size.x);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      });

      if (z >= 11) {
        ctx.font = '700 10.5px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        OFFLINE_HUBS.forEach((h) => {
          if (!h.major && z < 13) return;
          const [px, py] = latLngToPixelInTile(h.lat, h.lng, coords, size.x);
          if (px > 24 && px < size.x - 24 && py > 16 && py < size.y - 16) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(255,255,255,0.95)';
            ctx.strokeText(h.name, px, py);
            ctx.fillStyle = '#18181B';
            ctx.fillText(h.name, px, py);
          }
        });
      }

      return tile;
    },
  });
  return new LayerClass({ tileSize: 256, maxZoom: 19 });
}

async function fetchBestRoute(pickup, dropoff, preferOffline = false) {
  if (preferOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return computeOfflineStreetRoute(pickup, dropoff);
  }
  const url = `https://router.project-osrm.org/route/v1/driving/${pickup.lng},${pickup.lat};${dropoff.lng},${dropoff.lat}?overview=full&geometries=geojson`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const route = data?.routes?.[0];
      if (route?.geometry?.coordinates?.length) {
        const polyline = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        return {
          polyline,
          distance_km: Number((route.distance / 1000).toFixed(2)),
          duration_min: Number(Math.max(4, route.duration / 60).toFixed(1)),
          offline_generated: false,
        };
      }
    }
  } catch {
    // offline fallback
  }
  return computeOfflineStreetRoute(pickup, dropoff);
}

// ---------------------------------------------------------------------------
// 1. GOOGLE MAPS RENDERER (Uber Black Route + Ola Lime Live Progress Overlay)
// ---------------------------------------------------------------------------
function GoogleMapRenderer({
  apiKey,
  pickup,
  dropoff,
  onPickupDrag,
  drivers,
  womenOnly,
  activeRide,
  onRouteComputed,
  onGoogleReady,
  onAuthFallback,
  mapStyle = 'street',
  liveRiderLocation = null,
  liveRiderLabel = 'YOU • LIVE',
  className,
}) {
  const { isLoaded, loadError } = useJsApiLoader({
    id: 'weeo-google-map-script',
    googleMapsApiKey: apiKey,
    libraries: GOOGLE_LIBRARIES,
  });

  const mapRef = useRef(null);
  const [routePath, setRoutePath] = useState([]);

  useEffect(() => {
    window.gm_authFailure = () => onAuthFallback && onAuthFallback();
    return () => {
      delete window.gm_authFailure;
    };
  }, [onAuthFallback]);

  useEffect(() => {
    if (loadError && onAuthFallback) onAuthFallback();
  }, [loadError, onAuthFallback]);

  useEffect(() => {
    if (isLoaded && window.google && onGoogleReady) onGoogleReady(window.google);
  }, [isLoaded, onGoogleReady]);

  useEffect(() => {
    if (!isLoaded || !window.google) return;
    if (activeRide?.route_polyline_json?.length >= 2) {
      setRoutePath(activeRide.route_polyline_json.map(([lat, lng]) => ({ lat, lng })));
      return;
    }
    if (!dropoff) {
      setRoutePath([]);
      return;
    }

    const svc = new window.google.maps.DirectionsService();
    svc.route(
      {
        origin: { lat: pickup.lat, lng: pickup.lng },
        destination: { lat: dropoff.lat, lng: dropoff.lng },
        travelMode: window.google.maps.TravelMode.DRIVING,
      },
      (result, status) => {
        if (status === 'OK' && result?.routes?.[0]) {
          const r = result.routes[0];
          const leg = r.legs?.[0];
          const pts = r.overview_path.map((p) => [p.lat(), p.lng()]);
          setRoutePath(pts.map(([lat, lng]) => ({ lat, lng })));
          if (onRouteComputed) {
            onRouteComputed({
              distance_km: leg?.distance?.value ? Number((leg.distance.value / 1000).toFixed(2)) : 5.2,
              duration_min: leg?.duration?.value ? Number(Math.max(3, leg.duration.value / 60).toFixed(1)) : 14,
              polyline: pts,
            });
          }
          if (mapRef.current && r.bounds) mapRef.current.fitBounds(r.bounds, 48);
        } else {
          const fallback = computeOfflineStreetRoute(pickup, dropoff);
          setRoutePath(fallback.polyline.map(([lat, lng]) => ({ lat, lng })));
          if (onRouteComputed) onRouteComputed(fallback);
        }
      }
    );
  }, [isLoaded, pickup.lat, pickup.lng, dropoff?.lat, dropoff?.lng, activeRide?.id]);

  const visibleDrivers = useMemo(
    () => (drivers || []).filter((d) => d.is_online && (!womenOnly || Boolean(d.verified_female))),
    [drivers, womenOnly]
  );

  if (!isLoaded) {
    return (
      <div className={`flex items-center justify-center bg-[#F3F3F3] text-black text-sm font-semibold ${className}`}>
        Loading Map...
      </div>
    );
  }

  const center = activeRide
    ? { lat: activeRide.current_lat, lng: activeRide.current_lng }
    : { lat: pickup.lat, lng: pickup.lng };

  const progressPct = activeRide?.telemetry_json?.progress_pct || 0;
  const splitIdx = Math.max(2, Math.round((progressPct / 100) * routePath.length));
  const limeProgressPath = activeRide ? routePath.slice(0, splitIdx) : [];
  const trail = activeRide?.telemetry_json?.trail || [];

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        center={center}
        zoom={14}
        onLoad={(m) => {
          mapRef.current = m;
        }}
        options={{
          mapTypeId: mapStyle === 'satellite' ? 'hybrid' : 'roadmap',
          styles: mapStyle === 'satellite' ? [] : UBER_MONO_MAP_STYLE,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'greedy',
        }}
      >
        <MarkerF
          position={{ lat: pickup.lat, lng: pickup.lng }}
          draggable={!activeRide && Boolean(onPickupDrag)}
          onDragEnd={(e) => {
            if (onPickupDrag && e.latLng) {
              onPickupDrag({ lat: Number(e.latLng.lat().toFixed(6)), lng: Number(e.latLng.lng().toFixed(6)) });
            }
          }}
          icon={{
            path: window.google.maps.SymbolPath.CIRCLE,
            scale: 8.5,
            fillColor: '#000000',
            fillOpacity: 1,
            strokeColor: '#C6E000',
            strokeWeight: 3.5,
          }}
        />

        {liveRiderLocation?.lat && liveRiderLocation?.lng && (
          <MarkerF
            position={{
              lat: liveRiderLocation.lat,
              lng: liveRiderLocation.lng,
            }}
            title={liveRiderLabel || 'Your Real-Time Location'}
            icon={{
              path: window.google.maps.SymbolPath.CIRCLE,
              scale: 9,
              fillColor: '#2563EB',
              fillOpacity: 1,
              strokeColor: '#FFFFFF',
              strokeWeight: 3.5,
            }}
          />
        )}

        {(dropoff || activeRide) && (
          <MarkerF
            position={{
              lat: activeRide ? activeRide.drop_lat : dropoff.lat,
              lng: activeRide ? activeRide.drop_lng : dropoff.lng,
            }}
            icon={{
              path: window.google.maps.SymbolPath.CIRCLE,
              scale: 9,
              fillColor: '#C6E000',
              fillOpacity: 1,
              strokeColor: '#000000',
              strokeWeight: 3.5,
            }}
          />
        )}

        {!activeRide &&
          visibleDrivers.map((drv) => (
            <MarkerF
              key={drv.id}
              position={{ lat: drv.lat, lng: drv.lng }}
              title={`${drv.name} (${drv.vehicle_type})`}
              icon={{
                path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                scale: 5.2,
                rotation: drv.heading || 0,
                fillColor: drv.verified_female ? '#000000' : '#71717A',
                fillOpacity: 1,
                strokeColor: drv.verified_female ? '#C6E000' : '#FFFFFF',
                strokeWeight: 2,
              }}
            />
          ))}

        {activeRide && (
          <MarkerF
            position={{ lat: activeRide.current_lat, lng: activeRide.current_lng }}
            icon={{
              path: window.google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
              scale: 7,
              rotation: activeRide.telemetry_json?.heading || 90,
              fillColor: activeRide.deviation_meters > 150 ? '#E11D48' : '#000000',
              fillOpacity: 1,
              strokeColor: '#C6E000',
              strokeWeight: 2.5,
            }}
          />
        )}

        {/* Uber-Style Pure Black Primary Route Line */}
        {routePath.length >= 2 && (
          <PolylineF
            path={routePath}
            options={{ strokeColor: '#000000', strokeOpacity: 0.96, strokeWeight: 5.5 }}
          />
        )}

        {/* Ola-Style Lime Live-Progress Overlay */}
        {limeProgressPath.length >= 2 && (
          <PolylineF
            path={limeProgressPath}
            options={{ strokeColor: '#C6E000', strokeOpacity: 1, strokeWeight: 4 }}
          />
        )}

        {/* Red SOS Deviation Trail */}
        {activeRide?.deviation_meters > 80 && trail.length >= 2 && (
          <PolylineF
            path={trail.map(([lat, lng]) => ({ lat, lng }))}
            options={{ strokeColor: '#E11D48', strokeOpacity: 0.95, strokeWeight: 4 }}
          />
        )}
      </GoogleMap>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. LEAFLET UBER × OLA RENDERER (Black Route + Lime Progress Overlay)
// ---------------------------------------------------------------------------
function LeafletHybridRenderer({
  pickup,
  dropoff,
  onPickupDrag,
  drivers,
  womenOnly,
  activeRide,
  onRouteComputed,
  showAllFleetOnAdmin = false,
  offlineMode = false,
  mapStyle = 'street',
  gpsLocateSeq = 0,
  gpsAccuracyMeters = null,
  liveRiderLocation = null,
  liveRiderLabel = 'YOU • LIVE',
  liveDriverLocation = null,
  liveDriverLabel = 'DRIVER • LIVE',
  followLiveRider = false,
  onTileAutoOffline,
  className,
}) {
  const containerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const baseLayerRef = useRef(null);
  const fullPolyRef = useRef([]);
  const layersRef = useRef({
    pickupMarker: null,
    accuracyCircle: null,
    dropMarker: null,
    cabMarker: null,
    fleetMarkers: new Map(),
    routeBlack: null,
    routeLime: null,
    deviationLine: null,
    liveRiderMarker: null,
    liveRiderHalo: null,
    liveRiderTrail: null,
    liveDriverMarker: null,
    liveDriverHalo: null,
  });
  const liveTrailPtsRef = useRef([]);

  useEffect(() => {
    if (!containerRef.current || mapInstanceRef.current) return;
    const map = L.map(containerRef.current, {
      center: [pickup.lat, pickup.lng],
      zoom: 14,
      zoomControl: false,
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    mapInstanceRef.current = map;
    setTimeout(() => map.invalidateSize(), 180);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      baseLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      baseLayerRef.current.remove();
      baseLayerRef.current = null;
    }

    const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
    const cartoKey = (import.meta.env.VITE_CARTO_API_KEY || 'cb1_5t3g_1_0de8b0d8661d77cc927a0365').trim();
    const isSat = mapStyle === 'satellite';

    // Choose Online Authenticated CARTO API / Esri Satellite OR Local Whole-Patna Offline SQLite Pack
    const onlineUrl = isSat
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoKey)}`;

    const offlineUrl = isSat
      ? `${apiBase}/api/offline-tiles/satellite/{z}/{x}/{y}.jpg`
      : `${apiBase}/api/offline-tiles/street/{z}/{x}/{y}.png`;

    const tileUrl = offlineMode ? offlineUrl : onlineUrl;
    let errCount = 0;

    const primaryLayer = L.tileLayer(tileUrl, {
      subdomains: 'abcd',
      attribution: offlineMode
        ? `Whole Patna Offline (${isSat ? 'Satellite' : 'Street'})`
        : isSat
        ? 'Esri World Imagery Satellite'
        : '&copy; OpenStreetMap & CARTO',
      maxZoom: 19,
    });

    primaryLayer.on('tileerror', () => {
      errCount += 1;
      if (!offlineMode && errCount >= 3 && mapInstanceRef.current) {
        // Automatic fallback from online CARTO/Esri to local Patna SQLite Offline Pack!
        primaryLayer.remove();
        const localFallback = L.tileLayer(offlineUrl, {
          attribution: `Whole Patna Offline (${isSat ? 'Satellite' : 'Street'})`,
          maxZoom: 19,
        });
        localFallback.on('tileerror', () => {
          if (mapInstanceRef.current && baseLayerRef.current === localFallback) {
            localFallback.remove();
            const vec = createOfflineVectorLayer();
            vec.addTo(mapInstanceRef.current);
            baseLayerRef.current = vec;
          }
        });
        localFallback.addTo(mapInstanceRef.current);
        baseLayerRef.current = localFallback;
        if (onTileAutoOffline) onTileAutoOffline();
      } else if (offlineMode && errCount >= 4 && mapInstanceRef.current) {
        primaryLayer.remove();
        const vec = createOfflineVectorLayer();
        vec.addTo(mapInstanceRef.current);
        baseLayerRef.current = vec;
      }
    });

    primaryLayer.addTo(map);
    baseLayerRef.current = primaryLayer;
  }, [offlineMode, mapStyle, onTileAutoOffline]);

  // Uber-Style Black + Lime GPS Pulse Pickup Pin
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const icon = L.divIcon({
      className: 'weeo-pickup-pin',
      html: `
        <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
          <span class="gps-pulse-ring" style="position:absolute;width:32px;height:32px;border-radius:9999px;background:rgba(198,224,0,0.55);"></span>
          <span style="position:relative;width:16px;height:16px;border-radius:4px;background:#000000;border:3px solid #C6E000;box-shadow:0 3px 10px rgba(0,0,0,0.35);"></span>
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    });

    if (!layersRef.current.pickupMarker) {
      const m = L.marker([pickup.lat, pickup.lng], {
        icon,
        draggable: Boolean(onPickupDrag) && !activeRide,
      }).addTo(map);
      m.bindTooltip('Pickup (Drag to adjust)', { direction: 'top', offset: [0, -10] });
      m.on('dragend', (ev) => {
        const ll = ev.target.getLatLng();
        if (onPickupDrag) {
          onPickupDrag({ lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)) });
        }
      });
      layersRef.current.pickupMarker = m;
    } else {
      layersRef.current.pickupMarker.setLatLng([pickup.lat, pickup.lng]);
      if (layersRef.current.pickupMarker.dragging) {
        if (Boolean(onPickupDrag) && !activeRide) {
          layersRef.current.pickupMarker.dragging.enable();
        } else {
          layersRef.current.pickupMarker.dragging.disable();
        }
      }
    }

    const radiusM = Math.min(220, Math.max(25, gpsAccuracyMeters || 45));
    if (!layersRef.current.accuracyCircle) {
      layersRef.current.accuracyCircle = L.circle([pickup.lat, pickup.lng], {
        radius: radiusM,
        color: '#000000',
        weight: 1,
        opacity: 0.2,
        fillColor: '#C6E000',
        fillOpacity: 0.12,
      }).addTo(map);
    } else {
      layersRef.current.accuracyCircle.setLatLng([pickup.lat, pickup.lng]);
      layersRef.current.accuracyCircle.setRadius(radiusM);
    }
  }, [pickup.lat, pickup.lng, activeRide, onPickupDrag, gpsAccuracyMeters]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (!dropoff && !activeRide) {
      map.flyTo([pickup.lat, pickup.lng], Math.max(map.getZoom(), 15), {
        animate: true,
        duration: 0.85,
      });
    }
  }, [pickup.lat, pickup.lng, gpsLocateSeq, dropoff, activeRide]);

  // Dropoff Marker & Uber Black Route + Lime Progress Overlay
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const targetDrop = activeRide
      ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng, name: activeRide.drop_name }
      : dropoff;

    if (!targetDrop) {
      fullPolyRef.current = [];
      ['dropMarker', 'routeBlack', 'routeLime'].forEach((k) => {
        if (layersRef.current[k]) {
          layersRef.current[k].remove();
          layersRef.current[k] = null;
        }
      });
      return;
    }

    const dropIcon = L.divIcon({
      className: 'weeo-drop-pin',
      html: `
        <div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
          <span style="width:18px;height:18px;border-radius:9999px;background:#C6E000;border:4px solid #000000;box-shadow:0 4px 12px rgba(0,0,0,0.35);"></span>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    if (!layersRef.current.dropMarker) {
      layersRef.current.dropMarker = L.marker([targetDrop.lat, targetDrop.lng], { icon: dropIcon }).addTo(map);
    } else {
      layersRef.current.dropMarker.setLatLng([targetDrop.lat, targetDrop.lng]);
    }

    const drawPoly = (polyCoords) => {
      if (!mapInstanceRef.current || !polyCoords?.length) return;
      fullPolyRef.current = polyCoords;
      if (layersRef.current.routeBlack) layersRef.current.routeBlack.remove();
      if (layersRef.current.routeLime) layersRef.current.routeLime.remove();

      // Solid Black Uber Route Line (white halo in satellite view for crisp visibility!)
      if (mapStyle === 'satellite') {
        layersRef.current.routeBlack = L.polyline(polyCoords, {
          color: '#FFFFFF',
          weight: 7,
          opacity: 0.92,
          lineCap: 'round',
        }).addTo(mapInstanceRef.current);
      } else {
        layersRef.current.routeBlack = L.polyline(polyCoords, {
          color: '#000000',
          weight: 6,
          opacity: 0.96,
          lineCap: 'round',
        }).addTo(mapInstanceRef.current);
      }

      // Lime Live-Progress Accent Overlay (first 15% preview before trip moves, then live progress!)
      const initSlice = polyCoords.slice(0, Math.max(2, Math.round(polyCoords.length * 0.14)));
      layersRef.current.routeLime = L.polyline(initSlice, {
        color: '#C6E000',
        weight: 3.6,
        opacity: 1,
        lineCap: 'round',
      }).addTo(mapInstanceRef.current);

      const bounds = L.latLngBounds(polyCoords);
      mapInstanceRef.current.fitBounds(bounds, { padding: [44, 44], maxZoom: 15 });
    };

    if (activeRide?.route_polyline_json?.length >= 2) {
      drawPoly(activeRide.route_polyline_json);
    } else {
      let cancelled = false;
      const origin = activeRide
        ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng }
        : pickup;
      fetchBestRoute(origin, targetDrop, offlineMode).then((res) => {
        if (cancelled) return;
        drawPoly(res.polyline);
        if (onRouteComputed) onRouteComputed(res);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [pickup.lat, pickup.lng, dropoff?.lat, dropoff?.lng, activeRide?.id, offlineMode]);

  // Nearby Fleet Markers (Black + Lime Ring for Verified Female Chauffeurs)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const visible = (drivers || []).filter((d) => {
      if (!d.is_online) return false;
      if (activeRide && d.id === activeRide.driver_id && !showAllFleetOnAdmin) return false;
      if (!showAllFleetOnAdmin && activeRide) return false;
      return !womenOnly || Boolean(d.verified_female);
    });

    const keepIds = new Set(visible.map((d) => d.id));
    for (const [id, marker] of layersRef.current.fleetMarkers.entries()) {
      if (!keepIds.has(id)) {
        marker.remove();
        layersRef.current.fleetMarkers.delete(id);
      }
    }

    const vehicleEmoji = { Mini: '🚗', Sedan: '🚘', SUV: '🚙', Auto: '🛺', Bike: '🛵' };

    visible.forEach((drv) => {
      const bg = drv.verified_female ? '#000000' : '#FFFFFF';
      const ring = drv.verified_female ? '#C6E000' : '#A1A1AA';
      const shieldDot = drv.verified_female
        ? `<span style="position:absolute;top:-3px;right:-3px;width:11px;height:11px;border-radius:9999px;background:#C6E000;border:2px solid #000;"></span>`
        : '';
      const html = `
        <div style="position:relative;width:33px;height:33px;border-radius:9999px;background:${bg};border:2.5px solid ${ring};box-shadow:0 4px 12px rgba(0,0,0,0.18);display:flex;align-items:center;justify-content:center;font-size:15px;">
          ${vehicleEmoji[drv.vehicle_type] || '🚗'}
          ${shieldDot}
        </div>
      `;
      const icon = L.divIcon({
        className: 'weeo-fleet-icon',
        html,
        iconSize: [33, 33],
        iconAnchor: [16, 16],
      });

      if (layersRef.current.fleetMarkers.has(drv.id)) {
        const existing = layersRef.current.fleetMarkers.get(drv.id);
        existing.setLatLng([drv.lat, drv.lng]);
        existing.setIcon(icon);
      } else {
        const m = L.marker([drv.lat, drv.lng], { icon }).addTo(map);
        m.bindTooltip(
          `${drv.name} • ${drv.vehicle_type} • Trust ${drv.trust_score || 95}/100`,
          { direction: 'top', offset: [0, -12] }
        );
        layersRef.current.fleetMarkers.set(drv.id, m);
      }
    });
  }, [drivers, womenOnly, activeRide?.id, showAllFleetOnAdmin]);

  // Active Booked Cab + Live Lime Route Progress Overlay + Red SOS Deviation Trail
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!activeRide) {
      if (layersRef.current.cabMarker) {
        layersRef.current.cabMarker.remove();
        layersRef.current.cabMarker = null;
      }
      if (layersRef.current.deviationLine) {
        layersRef.current.deviationLine.remove();
        layersRef.current.deviationLine = null;
      }
      if (layersRef.current.pickupApproachLine) {
        layersRef.current.pickupApproachLine.remove();
        layersRef.current.pickupApproachLine = null;
      }
      return;
    }

    const isDeviating = (activeRide.deviation_meters || 0) > 150;
    const bgColor = isDeviating ? '#E11D48' : '#000000';
    const ringColor = isDeviating ? '#FFFFFF' : '#C6E000';
    const cabHtml = `
      <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
        <span class="gps-pulse-ring" style="position:absolute;width:42px;height:42px;border-radius:9999px;background:${
          isDeviating ? 'rgba(225,29,72,0.42)' : 'rgba(198,224,0,0.55)'
        };"></span>
        <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:${bgColor};border:3px solid ${ringColor};box-shadow:0 6px 16px rgba(0,0,0,0.32);display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px;">
          🚕
        </div>
      </div>
    `;
    const cabIcon = L.divIcon({
      className: 'weeo-active-cab',
      html: cabHtml,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });

    if (!layersRef.current.cabMarker) {
      layersRef.current.cabMarker = L.marker(
        [activeRide.current_lat, activeRide.current_lng],
        { icon: cabIcon, zIndexOffset: 900 }
      ).addTo(map);
    } else {
      layersRef.current.cabMarker.setLatLng([activeRide.current_lat, activeRide.current_lng]);
      layersRef.current.cabMarker.setIcon(cabIcon);
    }

    // Update Ola-Style Lime Live-Progress Overlay along the Black Route
    const poly = fullPolyRef.current;
    const pct = activeRide.telemetry_json?.progress_pct || 0;
    if (poly.length >= 2 && layersRef.current.routeLime) {
      const cut = Math.max(2, Math.round((Math.max(8, pct) / 100) * poly.length));
      layersRef.current.routeLime.setLatLngs(poly.slice(0, cut));
    }

    const trail = activeRide.telemetry_json?.trail || [];
    if (layersRef.current.deviationLine) {
      layersRef.current.deviationLine.remove();
      layersRef.current.deviationLine = null;
    }
    if ((activeRide.deviation_meters || 0) > 60 && trail.length >= 2) {
      layersRef.current.deviationLine = L.polyline(trail, {
        color: '#E11D48',
        weight: 4,
        dashArray: '7, 7',
        opacity: 0.95,
      }).addTo(map);
    }

    // Draw dashed Lime cab-approaching-pickup line when driver is coming to pick up passenger
    if (layersRef.current.pickupApproachLine) {
      layersRef.current.pickupApproachLine.remove();
      layersRef.current.pickupApproachLine = null;
    }
    const isApproaching =
      activeRide.status === 'driver_arriving' ||
      activeRide.telemetry_json?.phase === 'approaching_pickup';
    if (isApproaching && activeRide.pickup_lat && activeRide.pickup_lng) {
      const approachPts =
        activeRide.telemetry_json?.pickup_polyline?.length >= 2
          ? activeRide.telemetry_json.pickup_polyline
          : [
              [activeRide.current_lat, activeRide.current_lng],
              [activeRide.pickup_lat, activeRide.pickup_lng],
            ];
      layersRef.current.pickupApproachLine = L.polyline(approachPts, {
        color: '#C6E000',
        weight: 5,
        dashArray: '8, 8',
        opacity: 0.95,
      }).addTo(map);
    }
  }, [
    activeRide?.id,
    activeRide?.current_lat,
    activeRide?.current_lng,
    activeRide?.deviation_meters,
    activeRide?.telemetry_json?.progress_pct,
  ]);

  // Real-Time Passenger "YOU • LIVE" Pulsing Blue GPS Dot + Accuracy Halo + Live Trail (Always Live!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !liveRiderLocation?.lat || !liveRiderLocation?.lng) return;

    const { lat, lng, accuracy } = liveRiderLocation;
    const badgeText = liveRiderLabel || 'YOU • LIVE';
    const youIcon = L.divIcon({
      className: 'weeo-live-you-pin',
      html: `
        <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
          <span class="gps-pulse-ring" style="position:absolute;width:42px;height:42px;border-radius:9999px;background:rgba(37,99,235,0.42);"></span>
          <span style="position:relative;width:18px;height:18px;border-radius:9999px;background:#2563EB;border:3.5px solid #FFFFFF;box-shadow:0 3px 12px rgba(37,99,235,0.75);"></span>
          <span style="position:absolute;top:-20px;left:50%;transform:translateX(-50%);background:#000000;color:#C6E000;font-size:9.5px;font-weight:900;padding:2px 7px;border-radius:999px;white-space:nowrap;border:1.5px solid #C6E000;box-shadow:0 2px 8px rgba(0,0,0,0.35);">${badgeText}</span>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });

    if (!layersRef.current.liveRiderMarker) {
      layersRef.current.liveRiderMarker = L.marker([lat, lng], {
        icon: youIcon,
        zIndexOffset: 1000,
        interactive: false,
      }).addTo(map);
    } else {
      layersRef.current.liveRiderMarker.setLatLng([lat, lng]);
      layersRef.current.liveRiderMarker.setIcon(youIcon);
    }

    const haloRadius = Math.max(20, Math.min(accuracy || 35, 160));
    if (!layersRef.current.liveRiderHalo) {
      layersRef.current.liveRiderHalo = L.circle([lat, lng], {
        radius: haloRadius,
        color: '#2563EB',
        weight: 1.8,
        opacity: 0.55,
        fillColor: '#2563EB',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(map);
    } else {
      layersRef.current.liveRiderHalo.setLatLng([lat, lng]);
      layersRef.current.liveRiderHalo.setRadius(haloRadius);
    }

    // Append to real-time passenger movement breadcrumb trail on the map
    const pts = liveTrailPtsRef.current;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(lat - last[0], lng - last[1]) > 0.00004) {
      pts.push([lat, lng]);
      if (pts.length > 60) pts.shift();
      if (pts.length >= 2) {
        if (!layersRef.current.liveRiderTrail) {
          layersRef.current.liveRiderTrail = L.polyline(pts, {
            color: '#2563EB',
            weight: 3.5,
            dashArray: '5, 6',
            opacity: 0.8,
          }).addTo(map);
        } else {
          layersRef.current.liveRiderTrail.setLatLngs(pts);
        }
      }
    }

    if (followLiveRider) {
      map.panTo([lat, lng], { animate: true, duration: 0.5 });
    }
  }, [
    liveRiderLocation?.lat,
    liveRiderLocation?.lng,
    liveRiderLocation?.accuracy,
    liveRiderLabel,
    followLiveRider,
  ]);

  // Real-Time Driver's Own Live GPS Marker (Black & Lime pulsing pin, independent from Passenger!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !liveDriverLocation?.lat || !liveDriverLocation?.lng) return;

    const { lat, lng, accuracy } = liveDriverLocation;
    const badgeText = liveDriverLabel || 'DRIVER • LIVE';
    const drvIcon = L.divIcon({
      className: 'weeo-live-driver-pin',
      html: `
        <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
          <span class="gps-pulse-ring" style="position:absolute;width:42px;height:42px;border-radius:9999px;background:rgba(198,224,0,0.48);"></span>
          <span style="position:relative;width:20px;height:20px;border-radius:9999px;background:#000000;border:3.5px solid #C6E000;box-shadow:0 3px 12px rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;color:#C6E000;font-size:10px;font-weight:900;">D</span>
          <span style="position:absolute;top:-20px;left:50%;transform:translateX(-50%);background:#C6E000;color:#000000;font-size:9.5px;font-weight:900;padding:2px 7px;border-radius:999px;white-space:nowrap;border:1.5px solid #000000;box-shadow:0 2px 8px rgba(0,0,0,0.35);">${badgeText}</span>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });

    if (!layersRef.current.liveDriverMarker) {
      layersRef.current.liveDriverMarker = L.marker([lat, lng], {
        icon: drvIcon,
        zIndexOffset: 1020,
        interactive: false,
      }).addTo(map);
    } else {
      layersRef.current.liveDriverMarker.setLatLng([lat, lng]);
      layersRef.current.liveDriverMarker.setIcon(drvIcon);
    }

    const haloRadius = Math.max(18, Math.min(accuracy || 30, 150));
    if (!layersRef.current.liveDriverHalo) {
      layersRef.current.liveDriverHalo = L.circle([lat, lng], {
        radius: haloRadius,
        color: '#000000',
        weight: 1.5,
        opacity: 0.45,
        fillColor: '#C6E000',
        fillOpacity: 0.16,
        interactive: false,
      }).addTo(map);
    } else {
      layersRef.current.liveDriverHalo.setLatLng([lat, lng]);
      layersRef.current.liveDriverHalo.setRadius(haloRadius);
    }
  }, [
    liveDriverLocation?.lat,
    liveDriverLocation?.lng,
    liveDriverLocation?.accuracy,
    liveDriverLabel,
  ]);

  return <div ref={containerRef} className={`w-full h-full ${className}`} />;
}

export default function DualMap(props) {
  const envKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [forceFallback, setForceFallback] = useState(false);
  const [autoDetectedOfflineTiles, setAutoDetectedOfflineTiles] = useState(false);
  const [internalMapStyle, setInternalMapStyle] = useState('street'); // 'street' | 'satellite'
  const [followLiveRider, setFollowLiveRider] = useState(false);

  const mapStyle = props.mapStyle || internalMapStyle;
  const setMapStyle = (next) => {
    const val = typeof next === 'function' ? next(mapStyle) : next;
    setInternalMapStyle(val);
    if (props.onMapStyleChange) props.onMapStyleChange(val);
  };

  const effectiveOffline = Boolean(props.offlineMode) || autoDetectedOfflineTiles;
  const useGoogle = Boolean(envKey) && !forceFallback && !effectiveOffline;
  const handleFallback = useCallback(() => setForceFallback(true), []);
  const handleAutoTileOffline = useCallback(() => setAutoDetectedOfflineTiles(true), []);

  useEffect(() => {
    if (!props.offlineMode) setAutoDetectedOfflineTiles(false);
  }, [props.offlineMode]);

  return (
    <div className={`relative w-full h-full ${props.wrapperClassName || ''}`}>
      {useGoogle ? (
        <GoogleMapRenderer
          {...props}
          apiKey={envKey}
          mapStyle={mapStyle}
          onAuthFallback={handleFallback}
          className="w-full h-full"
        />
      ) : (
        <LeafletHybridRenderer
          {...props}
          mapStyle={mapStyle}
          followLiveRider={followLiveRider}
          offlineMode={effectiveOffline}
          onTileAutoOffline={handleAutoTileOffline}
          className="w-full h-full"
        />
      )}

      {/* Installed Patna Offline Map Badge */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-[5] inline-flex items-center gap-1.5 rounded-full bg-black/85 px-2.5 py-1 text-[10px] font-extrabold text-lime shadow-sm">
        <span className="h-1.5 w-1.5 rounded-full bg-lime animate-pulse" />
        {effectiveOffline
          ? `Patna Offline (${mapStyle === 'satellite' ? 'Satellite' : 'Street'} • 0 Wi-Fi)`
          : `Patna Live (${mapStyle === 'satellite' ? 'Satellite' : 'CARTO API'})`}
      </div>

      {/* Crisp Street / Satellite Toggle Button */}
      {!useGoogle && (
        <button
          type="button"
          onClick={() => setMapStyle((s) => (s === 'street' ? 'satellite' : 'street'))}
          className="absolute bottom-3 right-3 z-[5] inline-flex items-center gap-1.5 rounded-full bg-white/95 border border-black/15 px-3 py-1.5 text-[11px] font-black text-black shadow-md hover:bg-lime transition"
          title="Switch between Street Map and Satellite Imagery"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{mapStyle === 'street' ? 'Satellite' : 'Street'}</span>
        </button>
      )}

      {props.onLocateMe && (
        <div className="absolute top-14 right-3 z-[5] flex flex-col items-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFollowLiveRider(true);
              props.onLocateMe();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black text-lime shadow-md hover:bg-zinc-900 transition"
            title="Snap Map to My Real Live GPS Location"
          >
            <LocateFixed className="w-4 h-4" />
          </button>
          {props.liveRiderLocation && (
            <button
              type="button"
              onClick={() => setFollowLiveRider((f) => !f)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-black shadow-md transition ${
                followLiveRider
                  ? 'bg-blue-600 text-white'
                  : 'bg-white/95 text-black border border-black/15'
              }`}
              title="Auto-follow Passenger Real-Time GPS on Map"
            >
              {followLiveRider ? '● Following' : 'Follow Live'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
