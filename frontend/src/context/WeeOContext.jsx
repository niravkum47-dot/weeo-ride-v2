import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, getSocket } from '../lib/api';
import { captureSilentFrontSnapshot } from '../lib/camera';
import { calculateOfflineFares, computeOfflineStreetRoute } from '../lib/offlineEngine';

const WeeOContext = createContext(null);

const DEFAULT_PICKUP = {
  name: 'Gandhi Maidan, Fraser Road, Patna, Bihar',
  shortName: 'Gandhi Maidan, Patna',
  lat: 25.6185,
  lng: 85.1447,
};

const FALLBACK_RATES = [
  { vehicle_type: 'Mini', display_name: 'WeeO Mini', tagline: 'Comfy hatchbacks • AC', capacity: 4, base_fare: 40, fuel_rate_per_km: 11.5, time_rate_per_min: 1.2, night_driver_bonus: 20, platform_fee_mode: 'percent_5', eta_min: 2 },
  { vehicle_type: 'Sedan', display_name: 'WeeO Sedan', tagline: 'Spacious sedans • Prime', capacity: 4, base_fare: 55, fuel_rate_per_km: 14.0, time_rate_per_min: 1.5, night_driver_bonus: 20, platform_fee_mode: 'percent_5', eta_min: 3 },
  { vehicle_type: 'SUV', display_name: 'WeeO SUV', tagline: '6-seater family • Extra luggage', capacity: 6, base_fare: 80, fuel_rate_per_km: 18.5, time_rate_per_min: 2.0, night_driver_bonus: 20, platform_fee_mode: 'percent_5', eta_min: 5 },
  { vehicle_type: 'Auto', display_name: 'WeeO Auto', tagline: 'Doorstep rickshaw • Zero haggling', capacity: 3, base_fare: 30, fuel_rate_per_km: 9.0, time_rate_per_min: 1.0, night_driver_bonus: 20, platform_fee_mode: 'flat_5', eta_min: 2 },
  { vehicle_type: 'Bike', display_name: 'WeeO Bike', tagline: 'Beat traffic • Female Pillions', capacity: 1, base_fare: 20, fuel_rate_per_km: 6.5, time_rate_per_min: 0.75, night_driver_bonus: 20, platform_fee_mode: 'flat_5', eta_min: 1 },
];

const FALLBACK_DRIVERS = [
  { id: 'drv_sunita', name: 'Sunita Devi', gender: 'female', verified_female: 1, vehicle_type: 'Mini', vehicle_model: 'Maruti Swift ZXi (White)', plate_number: 'BR 01 CW 4821', rating: 4.96, trips_count: 1284, avatar_color: '#000000', lat: 25.6198, lng: 85.1432, heading: 115, is_online: 1, badge_note: 'WeeO Gold Female Chauffeur' },
  { id: 'drv_ananya', name: 'AnanyaKumari Jha', gender: 'female', verified_female: 1, vehicle_type: 'Sedan', vehicle_model: 'Honda City ZX (Silver)', plate_number: 'BR 01 CAS 7790', rating: 4.94, trips_count: 942, avatar_color: '#111827', lat: 25.6142, lng: 85.1215, heading: 42, is_online: 1, badge_note: 'Verified Female Chauffeur' },
  { id: 'drv_kavita', name: 'Kavita Sinha', gender: 'female', verified_female: 1, vehicle_type: 'Auto', vehicle_model: 'Bajaj RE Electric Auto', plate_number: 'BR 01 ER 6104', rating: 4.91, trips_count: 1650, avatar_color: '#1F2937', lat: 25.6052, lng: 85.1388, heading: 210, is_online: 1, badge_note: 'Lime-Shield Verified EV Auto' },
];

const BOOTSTRAP_CACHE_KEY = 'weeo_offline_bootstrap_v2';

export function WeeOProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);

  // Offline Mode State (Toggleable manually + auto-detects navigator.onLine === false)
  const [offlineMode, setOfflineModeState] = useState(() => {
    const saved = localStorage.getItem('weeo_offline_mode');
    if (saved !== null) return saved === 'true';
    return typeof navigator !== 'undefined' ? !navigator.onLine : false;
  });

  // Core Rider & Platform State
  const [womenOnly, setWomenOnly] = useState(true);
  const [riderVerified, setRiderVerified] = useState(false);
  const [isNightMode, setIsNightMode] = useState(false);
  const [simulatedClock, setSimulatedClock] = useState('06:45 PM');
  const [nightSuggestionVisible, setNightSuggestionVisible] = useState(false);
  const [stealthCodePhrase, setStealthCodePhrase] = useState('can we stop at the medical store');

  // Location & Booking State
  const [pickup, setPickup] = useState(DEFAULT_PICKUP);
  const [dropoff, setDropoff] = useState(null);
  const [usingLiveGps, setUsingLiveGps] = useState(false);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState(null);
  const [gpsLocateSeq, setGpsLocateSeq] = useState(0);
  const [liveGpsStatus, setLiveGpsStatus] = useState('locating'); // 'locating' | 'live' | 'fallback'
  const [liveRiderLocation, setLiveRiderLocation] = useState({
    lat: DEFAULT_PICKUP.lat,
    lng: DEFAULT_PICKUP.lng,
    accuracy: null,
    speed_kmh: 0,
    heading: null,
    address: DEFAULT_PICKUP.name,
    updatedAt: null,
    source: 'default',
  });
  const [routeMetrics, setRouteMetrics] = useState({
    distance_km: 5.4,
    duration_min: 15,
    polyline: [],
  });
  const [selectedVehicle, setSelectedVehicle] = useState('Mini');

  // Server / Cached Data
  const [rates, setRates] = useState(FALLBACK_RATES);
  const [fares, setFares] = useState(() => calculateOfflineFares(FALLBACK_RATES, 5.4, 15, false));
  const [drivers, setDrivers] = useState(FALLBACK_DRIVERS);
  const [savedPlaces, setSavedPlaces] = useState([
    { id: 'place_home', label: 'Home', category: 'home', address: 'Boring Road Crossing, Patna, Bihar', lat: 25.6155, lng: 85.1197 },
    { id: 'place_work', label: 'Work', category: 'work', address: 'Patna Junction, Fraser Road, Patna, Bihar', lat: 25.6033, lng: 85.1376 },
    { id: 'place_fav1', label: 'Favorites', category: 'favorite', address: 'Jay Prakash Narayan Airport, Patna, Bihar', lat: 25.5913, lng: 85.0880 },
    { id: 'place_demo_aiims', label: 'AIIMS Patna', category: 'demo', address: 'AIIMS Phulwari Sharif, Patna, Bihar', lat: 25.5620, lng: 85.0419 },
    { id: 'place_demo_pm', label: 'P&M Mall', category: 'demo', address: 'P&M Mall, Patliputra Colony, Patna', lat: 25.6305, lng: 85.1072 },
    { id: 'place_demo_dan', label: 'Danapur', category: 'demo', address: 'Danapur Cantt, Patna, Bihar', lat: 25.5819, lng: 85.0450 },
  ]);
  const [recentRides, setRecentRides] = useState([]);
  const [activeRide, setActiveRide] = useState(null);
  const [enrolledFaces, setEnrolledFaces] = useState([]);
  const [driverDocuments, setDriverDocuments] = useState([]);
  const [otpSessions, setOtpSessions] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [autopilotDecisions, setAutopilotDecisions] = useState([]);
  const [payments, setPayments] = useState([]);
  const [simScenarios, setSimScenarios] = useState([]);
  const [demoAccounts, setDemoAccounts] = useState([]);
  const [autoWorldState, setAutoWorldState] = useState({
    running: false,
    interval_sec: 6.5,
    events_executed: 0,
    last_event: null,
    feed: [],
  });
  const [currentRiderUser, setCurrentRiderUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('weeo_rider_user') || 'null') || {
        id: 'usr_priya',
        username: 'priya',
        phone: '+91 98118 70241',
        full_name: 'Priya Sharma',
        role: 'rider',
        gender: 'female',
      };
    } catch {
      return { id: 'usr_priya', username: 'priya', phone: '+91 98118 70241', full_name: 'Priya Sharma', role: 'rider', gender: 'female' };
    }
  });
  const [currentDriverUser, setCurrentDriverUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('weeo_driver_user') || 'null') || {
        id: 'usr_drv_sunita',
        username: 'sunita',
        phone: '+91 98112 44019',
        full_name: 'Sunita Devi',
        role: 'driver',
        linked_driver_id: 'drv_sunita',
        gender: 'female',
      };
    } catch {
      return { id: 'usr_drv_sunita', username: 'sunita', phone: '+91 98112 44019', full_name: 'Sunita Devi', role: 'driver', linked_driver_id: 'drv_sunita', gender: 'female' };
    }
  });
  const [autopilotConfig, setAutopilotConfig] = useState({ enabled: true, mode: 'Full Auto' });
  const [envFlags, setEnvFlags] = useState({
    traffic: false,
    rain: false,
    poor_internet: false,
    demand_spike: false,
    sim_speed_multiplier: 1,
    rider_wallet_inr: 850,
  });
  const [sosAlerts, setSosAlerts] = useState([]);
  const [aiStatus, setAiStatus] = useState({
    started: false,
    starting: false,
    offline_mode: false,
    ollama_connected: false,
    active_model: 'Trained SafePulse Neural MLP (100% Offline)',
    vision_backend: 'OpenCV YuNet + SFace 128-D ONNX (Cached)',
    offline_vosk_ready: true,
    trained_models_ready: true,
    training_report: null,
    gpu: {
      gpu_name: 'NVIDIA GeForce RTX 3050 6GB Laptop GPU',
      vram_used_mib: 490,
      vram_total_mib: 6144,
      vram_cap_mib: 4608,
      within_cap: true,
    },
  });
  const [aiLogs, setAiLogs] = useState([]);
  const [simState, setSimState] = useState({ moving: false, deviating: false, progress_pct: 0 });

  const [safetyCheckin, setSafetyCheckin] = useState(null);
  const [stealthDispatchedQuietly, setStealthDispatchedQuietly] = useState(false);
  const [antiPoachingWatch, setAntiPoachingWatch] = useState(null);
  const [postRideWatch, setPostRideWatch] = useState(null);

  const womenOnlyRef = useRef(womenOnly);
  womenOnlyRef.current = womenOnly;

  // Toggle Offline Mode (syncs to backend if connected, always works locally too!)
  const toggleOfflineMode = useCallback(
    async (nextVal) => {
      const target = typeof nextVal === 'boolean' ? nextVal : !offlineMode;
      setOfflineModeState(target);
      localStorage.setItem('weeo_offline_mode', String(target));
      try {
        const res = await apiFetch('/api/settings/offline-mode', {
          method: 'POST',
          body: JSON.stringify({ offline_mode: target }),
        });
        if (res.ai_status) setAiStatus(res.ai_status);
      } catch {
        // Standalone device offline — local state already updated cleanly!
      }
    },
    [offlineMode]
  );

  // Auto-engage Offline Mode if browser detects total network loss
  useEffect(() => {
    const handleBrowserOffline = () => {
      setOfflineModeState(true);
      localStorage.setItem('weeo_offline_mode', 'true');
    };
    window.addEventListener('offline', handleBrowserOffline);
    return () => window.removeEventListener('offline', handleBrowserOffline);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch('/api/bootstrap');
      localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(data));
      setIsNightMode(Boolean(data.settings?.is_night_mode));
      if (typeof data.settings?.offline_mode === 'boolean') {
        const mergedOffline =
          data.settings.offline_mode || (typeof navigator !== 'undefined' && !navigator.onLine);
        setOfflineModeState(mergedOffline);
        localStorage.setItem('weeo_offline_mode', String(mergedOffline));
      }
      setSimulatedClock(data.settings?.simulated_clock || '06:45 PM');
      setStealthCodePhrase(data.settings?.stealth_code_phrase || 'can we stop at the medical store');
      if (data.rates?.length) setRates(data.rates);
      if (data.default_fares?.length) setFares(data.default_fares);
      if (data.drivers?.length) setDrivers(data.drivers);
      if (data.saved_places?.length) setSavedPlaces(data.saved_places);
      setRecentRides(data.recent_rides || []);
      setActiveRide(data.active_ride || null);
      setEnrolledFaces(data.enrolled_faces || []);
      setDriverDocuments(data.driver_documents || []);
      setOtpSessions(data.otp_sessions || []);
      setAuditLogs(data.audit_logs || []);
      setAutopilotDecisions(data.autopilot_decisions || []);
      setPayments(data.payments || []);
      setSimScenarios(data.sim_scenarios || []);
      if (Array.isArray(data.user_accounts)) setDemoAccounts(data.user_accounts);
      if (data.auto_world) setAutoWorldState(data.auto_world);
      setAutopilotConfig({
        enabled: data.settings?.autopilot_enabled !== false,
        mode: data.settings?.autopilot_mode || 'Full Auto',
      });
      setEnvFlags({
        traffic: Boolean(data.settings?.env_traffic),
        rain: Boolean(data.settings?.env_rain),
        poor_internet: Boolean(data.settings?.env_poor_internet),
        demand_spike: Boolean(data.settings?.env_demand_spike),
        sim_speed_multiplier: Number(data.settings?.sim_speed_multiplier || 1),
        rider_wallet_inr: Number(data.settings?.rider_wallet_inr ?? 850),
      });
      setSosAlerts(data.sos_alerts || []);
      if (data.ai_status) setAiStatus(data.ai_status);
      setAiLogs(data.ai_logs || []);
      if (data.sim_state) setSimState(data.sim_state);
    } catch {
      // Load cached bootstrap from localStorage if completely disconnected
      try {
        const cached = JSON.parse(localStorage.getItem(BOOTSTRAP_CACHE_KEY) || 'null');
        if (cached) {
          if (cached.rates?.length) setRates(cached.rates);
          if (cached.default_fares?.length) setFares(cached.default_fares);
          if (cached.drivers?.length) setDrivers(cached.drivers);
          if (cached.saved_places?.length) setSavedPlaces(cached.saved_places);
          if (cached.recent_rides) setRecentRides(cached.recent_rides);
        }
      } catch {
        // Built-in FALLBACK_RATES & FALLBACK_DRIVERS already loaded
      }
      setOfflineModeState(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const recalculateFares = useCallback(
    async (customPickup = pickup, customDrop = dropoff, metrics = routeMetrics, nightOverride = isNightMode) => {
      if (!customDrop) return;
      try {
        const res = await apiFetch('/api/pricing/calculate', {
          method: 'POST',
          body: JSON.stringify({
            pickup_lat: customPickup.lat,
            pickup_lng: customPickup.lng,
            drop_lat: customDrop.lat,
            drop_lng: customDrop.lng,
            distance_km: metrics?.distance_km || 0,
            duration_min: metrics?.duration_min || 0,
            is_night: nightOverride,
          }),
        });
        if (res.fares) {
          setFares(res.fares);
          return;
        }
      } catch {
        // Standalone local JS calculation fallback
      }
      const dist = metrics?.distance_km || computeOfflineStreetRoute(customPickup, customDrop).distance_km;
      const dur = metrics?.duration_min || Math.max(4, (dist / 24) * 60);
      setFares(calculateOfflineFares(rates, dist, dur, nightOverride));
    },
    [pickup, dropoff, routeMetrics, isNightMode, rates]
  );

  useEffect(() => {
    if (dropoff) {
      recalculateFares(pickup, dropoff, routeMetrics, isNightMode);
    }
  }, [pickup, dropoff, routeMetrics.distance_km, routeMetrics.duration_min, isNightMode, recalculateFares]);

  // Socket.IO Real-Time Sync
  useEffect(() => {
    refreshBootstrap();
    const socket = getSocket();

    const onConnect = () => {
      setSocketConnected(true);
      // Flush any SOS queued while standalone-offline
      const queued = JSON.parse(localStorage.getItem('weeo_queued_sos') || '[]');
      if (queued.length > 0) {
        localStorage.removeItem('weeo_queued_sos');
        queued.forEach((q) => {
          apiFetch('/api/safety/sos', { method: 'POST', body: JSON.stringify(q) }).catch(() => {});
        });
      }
    };
    const onDisconnect = () => setSocketConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (socket.connected) setSocketConnected(true);

    socket.on('ai:status', (status) => setAiStatus(status));
    socket.on('ai:log', (entry) => {
      setAiLogs((prev) => [entry, ...prev.filter((x) => x.id !== entry.id)].slice(0, 45));
    });
    socket.on('ai:logs_refresh', ({ logs }) => {
      if (Array.isArray(logs)) setAiLogs(logs);
    });
    socket.on('env:offline_mode', ({ offline_mode }) => {
      setOfflineModeState(Boolean(offline_mode));
      localStorage.setItem('weeo_offline_mode', String(Boolean(offline_mode)));
    });
    socket.on('fleet:update', ({ drivers: updatedDrivers }) => {
      if (Array.isArray(updatedDrivers)) setDrivers(updatedDrivers);
    });
    socket.on('auth:accounts_updated', ({ user_accounts }) => {
      if (Array.isArray(user_accounts)) setDemoAccounts(user_accounts);
    });
    socket.on('autoworld:state', (state) => {
      if (state) setAutoWorldState(state);
    });
    socket.on('autoworld:event', (ev) => {
      if (ev) {
        setAutoWorldState((prev) => ({
          ...prev,
          last_event: ev,
          events_executed: ev.id || (prev.events_executed + 1),
          feed: [ev, ...(prev.feed || []).filter((x) => x.id !== ev.id)].slice(0, 25),
        }));
      }
    });
    socket.on('ride:updated', ({ ride }) => {
      setActiveRide(ride);
      setStealthDispatchedQuietly(false);
    });
    socket.on('ride:telemetry', (tel) => {
      setActiveRide((prev) => {
        if (!prev || prev.id !== tel.ride_id) return prev;
        return {
          ...prev,
          status: tel.status,
          current_lat: tel.current_lat,
          current_lng: tel.current_lng,
          safety_score: tel.safety_score,
          deviation_meters: tel.deviation_meters,
          telemetry_json: {
            ...(prev.telemetry_json || {}),
            phase: tel.phase || prev.telemetry_json?.phase,
            pickup_eta_min: tel.pickup_eta_min ?? prev.telemetry_json?.pickup_eta_min,
            pickup_distance_m: tel.pickup_distance_m ?? prev.telemetry_json?.pickup_distance_m,
            speed_kmh: tel.speed_kmh,
            deviation_meters: tel.deviation_meters,
            stopped_seconds: tel.stopped_seconds,
            eta_remaining_min: tel.eta_remaining_min,
            progress_pct: tel.progress_pct,
            ai_reasoning: tel.ai_reasoning,
            trail: tel.trail,
            heading: tel.heading,
          },
        };
      });
      setSimState((prev) => ({
        ...prev,
        phase: tel.phase || prev.phase,
        moving: tel.moving_sim,
        deviating: tel.deviating_sim,
        progress_pct: tel.progress_pct,
      }));
    });
    socket.on('ride:completed', (payload) => {
      setActiveRide(null);
      setSafetyCheckin(null);
      if (payload?.post_ride_watch) {
        setPostRideWatch(payload.post_ride_watch);
      }
      refreshBootstrap();
    });
    socket.on('incar:post_ride_watch', (payload) => {
      setPostRideWatch(payload?.watch || null);
    });
    socket.on('ride:cancelled', (payload) => {
      setActiveRide(null);
      setSafetyCheckin(null);
      if (payload?.anti_poaching_watch) {
        setAntiPoachingWatch(payload.anti_poaching_watch);
      }
    });
    socket.on('incar:anti_poaching_watch', (payload) => {
      setAntiPoachingWatch(payload?.watch || null);
    });
    socket.on('sim:state', (st) => setSimState(st));
    socket.on('safety:checkin_required', (payload) => setSafetyCheckin(payload));
    socket.on('env:night_mode', (payload) => {
      setIsNightMode(Boolean(payload.is_night_mode));
      setSimulatedClock(payload.simulated_clock || '11:30 PM');
      if (payload.default_fares && !dropoff) setFares(payload.default_fares);
      setNightSuggestionVisible(Boolean(payload.is_night_mode && !womenOnlyRef.current));
    });
    socket.on('rates:updated', (payload) => {
      if (payload.rates) setRates(payload.rates);
      if (payload.default_fares && !dropoff) setFares(payload.default_fares);
    });
    socket.on('face:profiles_updated', ({ enrolled_faces }) => {
      if (Array.isArray(enrolled_faces)) setEnrolledFaces(enrolled_faces);
    });
    socket.on('docs:updated', ({ driver_documents }) => {
      if (Array.isArray(driver_documents)) setDriverDocuments(driver_documents);
    });
    socket.on('auth:otps_updated', ({ otp_sessions }) => {
      if (Array.isArray(otp_sessions)) setOtpSessions(otp_sessions);
    });
    socket.on('autopilot:decisions', ({ decisions }) => {
      if (Array.isArray(decisions)) setAutopilotDecisions(decisions);
    });
    socket.on('autopilot:config', (cfg) => {
      setAutopilotConfig((prev) => ({
        enabled: cfg.autopilot_enabled ?? prev.enabled,
        mode: cfg.autopilot_mode ?? prev.mode,
      }));
    });
    socket.on('payments:updated', ({ payments: pList, rider_wallet_inr }) => {
      if (Array.isArray(pList)) setPayments(pList);
      if (typeof rider_wallet_inr === 'number') {
        setEnvFlags((prev) => ({ ...prev, rider_wallet_inr }));
      }
    });
    socket.on('env:updated', ({ settings: s, default_fares }) => {
      if (s) {
        setIsNightMode(s.is_night_mode === 'true');
        setEnvFlags((prev) => ({
          ...prev,
          traffic: s.env_traffic === 'true',
          rain: s.env_rain === 'true',
          poor_internet: s.env_poor_internet === 'true',
          demand_spike: s.env_demand_spike === 'true',
        }));
      }
      if (default_fares && !dropoff) setFares(default_fares);
    });
    socket.on('audit:new', (entry) => {
      if (entry) setAuditLogs((prev) => [entry, ...prev].slice(0, 50));
    });
    socket.on('sim:timeline_event', (ev) => {
      if (ev) {
        setSimState((prev) => ({
          ...prev,
          timeline: [ev, ...(prev.timeline || [])].slice(0, 50),
        }));
      }
    });
    socket.on('sim:reset', () => {
      refreshBootstrap();
    });
    socket.on('sos:admin_alert', ({ alert }) => {
      if (alert) setSosAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)]);
    });
    socket.on('sos:list_updated', ({ sos_alerts }) => {
      if (Array.isArray(sos_alerts)) setSosAlerts(sos_alerts);
    });
    socket.on('settings:updated', (payload) => {
      if (payload.stealth_code_phrase) setStealthCodePhrase(payload.stealth_code_phrase);
    });
    socket.on('rider:gps', (loc) => {
      if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        setLiveRiderLocation((prev) => ({
          ...prev,
          lat: Number(loc.lat.toFixed(6)),
          lng: Number(loc.lng.toFixed(6)),
          accuracy: loc.accuracy ?? prev.accuracy,
          updatedAt: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          source: 'gps',
        }));
      }
    });

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.removeAllListeners();
    };
  }, [refreshBootstrap]);

  const applyDetectedRealLocation = useCallback(
    async (lat, lng, accuracyM = null, isIpFallback = false) => {
      const cleanLat = Number(Number(lat).toFixed(6));
      const cleanLng = Number(Number(lng).toFixed(6));
      if (!isIpFallback) {
        setUsingLiveGps(true);
        setLiveGpsStatus('live');
      }
      if (accuracyM) setGpsAccuracyMeters(Math.round(accuracyM));
      setLiveRiderLocation((prev) => ({
        ...prev,
        lat: cleanLat,
        lng: cleanLng,
        accuracy: accuracyM ? Math.round(accuracyM) : prev.accuracy,
        updatedAt: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        source: isIpFallback ? 'ip' : 'gps',
      }));

      // Immediately recenter map & update coordinates before reverse-geocode returns
      setPickup((prev) => ({
        ...prev,
        lat: cleanLat,
        lng: cleanLng,
        shortName: isIpFallback ? prev.shortName : 'Locating street...',
      }));
      setGpsLocateSeq((s) => s + 1);

      // Relocate nearby fleet vehicles around user's REAL live GPS coordinates!
      apiFetch('/api/location/sync-fleet', {
        method: 'POST',
        body: JSON.stringify({ lat: cleanLat, lng: cleanLng }),
      })
        .then((res) => {
          if (res?.drivers?.length) setDrivers(res.drivers);
        })
        .catch(() => {});

      // Reverse-geocode real street & neighborhood name
      try {
        const rev = await apiFetch(`/api/location/reverse?lat=${cleanLat}&lng=${cleanLng}`);
        if (rev?.ok) {
          const addr = rev.address || `Live GPS (${cleanLat.toFixed(4)}, ${cleanLng.toFixed(4)})`;
          setPickup({
            name: addr,
            shortName: rev.short_name || 'Live GPS Location',
            lat: cleanLat,
            lng: cleanLng,
          });
          setLiveRiderLocation((prev) => ({ ...prev, address: addr }));
        }
      } catch {
        setPickup({
          name: `Live GPS (${cleanLat.toFixed(5)}, ${cleanLng.toFixed(5)})`,
          shortName: 'Live GPS Location',
          lat: cleanLat,
          lng: cleanLng,
        });
      }

      getSocket().emit('rider_gps_ping', {
        lat: cleanLat,
        lng: cleanLng,
        accuracy: accuracyM,
        timestamp: Date.now(),
      });
    },
    []
  );

  const tryIpLocationFallback = useCallback(async () => {
    try {
      const ipLoc = await apiFetch('/api/location/ip-fallback');
      if (ipLoc?.ok && ipLoc.lat && ipLoc.lng) {
        setLiveGpsStatus('fallback');
        setLiveRiderLocation({
          lat: ipLoc.lat,
          lng: ipLoc.lng,
          accuracy: 250,
          speed_kmh: 0,
          heading: null,
          address: ipLoc.address,
          updatedAt: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
          source: 'ip',
        });
        setPickup({
          name: ipLoc.address,
          shortName: ipLoc.short_name,
          lat: ipLoc.lat,
          lng: ipLoc.lng,
        });
        setGpsLocateSeq((s) => s + 1);
        const res = await apiFetch('/api/location/sync-fleet', {
          method: 'POST',
          body: JSON.stringify({ lat: ipLoc.lat, lng: ipLoc.lng }),
        });
        if (res?.drivers?.length) setDrivers(res.drivers);
      }
    } catch {
      // keep default fallback
    }
  }, []);

  const detectLiveGps = useCallback(() => {
    if (!navigator.geolocation) {
      tryIpLocationFallback();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyDetectedRealLocation(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          false
        );
      },
      () => {
        tryIpLocationFallback();
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }, [applyDetectedRealLocation, tryIpLocationFallback]);

  // Automatically acquire REAL LIVE GPS on app startup + continuous real-time tracking
  useEffect(() => {
    detectLiveGps();
    if (!navigator.geolocation) return undefined;
    let lastSyncedLat = null;
    let lastSyncedLng = null;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        const cleanLat = Number(latitude.toFixed(6));
        const cleanLng = Number(longitude.toFixed(6));
        const nowStr = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        setUsingLiveGps(true);
        setLiveGpsStatus('live');
        if (accuracy != null) setGpsAccuracyMeters(Math.round(accuracy));
        setLiveRiderLocation((prev) => ({
          ...prev,
          lat: cleanLat,
          lng: cleanLng,
          accuracy: accuracy != null ? Math.round(accuracy) : prev.accuracy,
          speed_kmh: speed != null && speed >= 0 ? Math.round(speed * 3.6) : 0,
          heading: heading ?? prev.heading,
          updatedAt: nowStr,
          source: 'gps',
        }));

        getSocket().emit('rider_gps_ping', {
          lat: cleanLat,
          lng: cleanLng,
          accuracy: accuracy ? Math.round(accuracy) : null,
          timestamp: Date.now(),
        });

        if (
          lastSyncedLat === null ||
          Math.hypot(cleanLat - lastSyncedLat, cleanLng - lastSyncedLng) > 0.00025
        ) {
          lastSyncedLat = cleanLat;
          lastSyncedLng = cleanLng;
          applyDetectedRealLocation(cleanLat, cleanLng, accuracy, false);
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [detectLiveGps, applyDetectedRealLocation]);

  const triggerStealthSOS = useCallback(
    async (triggerSource = 'Stealth 3-Tap Shield Trigger', transcript = null) => {
      setStealthDispatchedQuietly(true);
      const snapshot = await captureSilentFrontSnapshot(1500);
      const payload = {
        ride_id: activeRide?.id || null,
        rider_name: 'Priya Sharma',
        alert_type: 'STEALTH_PANIC_SOS',
        trigger_source: triggerSource,
        stealth: true,
        lat: activeRide?.current_lat || pickup.lat,
        lng: activeRide?.current_lng || pickup.lng,
        transcript,
        snapshot_b64: snapshot,
      };
      try {
        await apiFetch('/api/safety/sos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch {
        // Queue locally if standalone-disconnected and flush automatically on reconnect!
        const queued = JSON.parse(localStorage.getItem('weeo_queued_sos') || '[]');
        queued.push(payload);
        localStorage.setItem('weeo_queued_sos', JSON.stringify(queued));
      }
    },
    [activeRide, pickup]
  );

  const triggerDirectSOS = useCallback(
    async (triggerSource = 'One-Tap Emergency SOS') => {
      const snapshot = await captureSilentFrontSnapshot(1500);
      const payload = {
        ride_id: activeRide?.id || null,
        rider_name: 'Priya Sharma',
        alert_type: 'EMERGENCY_SOS',
        trigger_source: triggerSource,
        stealth: false,
        lat: activeRide?.current_lat || pickup.lat,
        lng: activeRide?.current_lng || pickup.lng,
        snapshot_b64: snapshot,
      };
      try {
        return await apiFetch('/api/safety/sos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch {
        const queued = JSON.parse(localStorage.getItem('weeo_queued_sos') || '[]');
        queued.push(payload);
        localStorage.setItem('weeo_queued_sos', JSON.stringify(queued));
        return { ok: true, queued_offline: true };
      }
    },
    [activeRide, pickup]
  );

  const bookRide = useCallback(
    async (overrideDrop = null, overrideVehicle = null, pCount = 1, pFaces = [], pNames = []) => {
      const targetDrop = overrideDrop || dropoff;
      if (!targetDrop) throw new Error('Please choose a drop-off destination first.');
      const vType = overrideVehicle || selectedVehicle;
      const offlineRoute =
        routeMetrics.polyline?.length >= 2
          ? routeMetrics
          : computeOfflineStreetRoute(pickup, targetDrop);

      try {
        const res = await apiFetch('/api/rides/book', {
          method: 'POST',
          body: JSON.stringify({
            rider_name: currentRiderUser?.full_name || 'Priya Sharma',
            pickup_name: pickup.name,
            pickup_lat: pickup.lat,
            pickup_lng: pickup.lng,
            drop_name: targetDrop.name || targetDrop.address,
            drop_lat: targetDrop.lat,
            drop_lng: targetDrop.lng,
            vehicle_type: vType,
            women_only: womenOnly,
            distance_km: offlineRoute.distance_km || 0,
            duration_min: offlineRoute.duration_min || 0,
            route_polyline: offlineRoute.polyline,
            passenger_count: pCount,
            passenger_faces_b64: pFaces,
            passenger_names: pNames,
          }),
        });
        setActiveRide(res.ride);
        setAntiPoachingWatch(null);
        return res.ride;
      } catch (err) {
        // Surface real backend validation errors (e.g. passenger limit or face scan required)
        if (err?.message && !err.message.toLowerCase().includes('failed to fetch')) {
          throw err;
        }
        // Standalone Device-Offline Local Ride Booking Fallback
        const pool = drivers.filter((d) => !womenOnly || Boolean(d.verified_female));
        const drv = pool.find((d) => d.vehicle_type === vType) || pool[0] || FALLBACK_DRIVERS[0];
        const localFares = calculateOfflineFares(
          rates,
          offlineRoute.distance_km,
          offlineRoute.duration_min,
          isNightMode
        );
        const fareObj = localFares.find((f) => f.vehicle_type === vType) || localFares[0];
        const localRide = {
          id: `OFFLINE-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
          rider_name: currentRiderUser?.full_name || 'Priya Sharma',
          pickup_name: pickup.name,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          drop_name: targetDrop.name || targetDrop.address,
          drop_lat: targetDrop.lat,
          drop_lng: targetDrop.lng,
          vehicle_type: vType,
          women_only: womenOnly ? 1 : 0,
          driver_id: drv.id,
          driver: drv,
          status: 'driver_assigned',
          face_verified: 0,
          fare_inr: fareObj.total_fare,
          fare_breakdown: fareObj,
          distance_km: offlineRoute.distance_km,
          duration_min: offlineRoute.duration_min,
          safety_score: 99,
          deviation_meters: 0,
          current_lat: pickup.lat,
          current_lng: pickup.lng,
          route_polyline_json: offlineRoute.polyline,
          telemetry_json: {
            speed_kmh: 0,
            eta_remaining_min: Math.round(offlineRoute.duration_min),
            ai_reasoning: 'Standalone Offline Edge Protection active on device.',
          },
        };
        setActiveRide(localRide);
        return localRide;
      }
    },
    [dropoff, pickup, selectedVehicle, womenOnly, routeMetrics, drivers, rates, isNightMode]
  );

  const retrainLocalAI = useCallback(async () => {
    const res = await apiFetch('/api/ai/retrain', { method: 'POST' });
    if (res.ai_status) setAiStatus(res.ai_status);
    return res;
  }, []);

  const loginAccount = useCallback(async ({ identifier, password, role }) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password, role }),
    });
    if (res.user?.role === 'driver') {
      setCurrentDriverUser(res.user);
      localStorage.setItem('weeo_driver_user', JSON.stringify(res.user));
      localStorage.setItem('weeo_driver_jwt', res.token);
    } else if (res.user) {
      setCurrentRiderUser(res.user);
      localStorage.setItem('weeo_rider_user', JSON.stringify(res.user));
      localStorage.setItem('weeo_rider_jwt', res.token);
    }
    return res;
  }, []);

  const registerAccount = useCallback(async (payload) => {
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (Array.isArray(res.accounts)) setDemoAccounts(res.accounts);
    if (res.user?.role === 'driver') {
      setCurrentDriverUser(res.user);
      localStorage.setItem('weeo_driver_user', JSON.stringify(res.user));
      localStorage.setItem('weeo_driver_jwt', res.token);
    } else if (res.user) {
      setCurrentRiderUser(res.user);
      localStorage.setItem('weeo_rider_user', JSON.stringify(res.user));
      localStorage.setItem('weeo_rider_jwt', res.token);
    }
    return res;
  }, []);

  const generateRandomAccount = useCallback(async (role = 'rider', autoSignIn = false) => {
    const res = await apiFetch('/api/auth/random-account', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    if (Array.isArray(res.accounts)) setDemoAccounts(res.accounts);
    if (autoSignIn && res.user) {
      if (res.user.role === 'driver') {
        setCurrentDriverUser(res.user);
        localStorage.setItem('weeo_driver_user', JSON.stringify(res.user));
        localStorage.setItem('weeo_driver_jwt', res.token);
      } else {
        setCurrentRiderUser(res.user);
        localStorage.setItem('weeo_rider_user', JSON.stringify(res.user));
        localStorage.setItem('weeo_rider_jwt', res.token);
      }
    }
    return res;
  }, []);

  const logoutAccount = useCallback((role = 'rider') => {
    if (role === 'driver') {
      localStorage.removeItem('weeo_driver_jwt');
      localStorage.removeItem('weeo_driver_user');
      setCurrentDriverUser(null);
    } else {
      localStorage.removeItem('weeo_rider_jwt');
      localStorage.removeItem('weeo_rider_user');
      setCurrentRiderUser(null);
    }
  }, []);

  const toggleAutoWorld = useCallback(async (running, intervalSec = null) => {
    const res = await apiFetch('/api/auto-world/toggle', {
      method: 'POST',
      body: JSON.stringify({ running, interval_sec: intervalSec }),
    });
    setAutoWorldState(res);
    return res;
  }, []);

  const triggerRandomAutoEvent = useCallback(async () => {
    const res = await apiFetch('/api/auto-world/trigger-random', { method: 'POST' });
    if (res.state) setAutoWorldState(res.state);
    return res;
  }, []);

  const value = {
    loading,
    socketConnected,
    offlineMode,
    toggleOfflineMode,
    womenOnly,
    setWomenOnly,
    riderVerified,
    setRiderVerified,
    isNightMode,
    simulatedClock,
    nightSuggestionVisible,
    setNightSuggestionVisible,
    stealthCodePhrase,
    setStealthCodePhrase,
    pickup,
    setPickup,
    dropoff,
    setDropoff,
    usingLiveGps,
    liveGpsStatus,
    liveRiderLocation,
    gpsAccuracyMeters,
    gpsLocateSeq,
    detectLiveGps,
    applyDetectedRealLocation,
    routeMetrics,
    setRouteMetrics,
    selectedVehicle,
    setSelectedVehicle,
    rates,
    fares,
    drivers,
    savedPlaces,
    recentRides,
    activeRide,
    setActiveRide,
    enrolledFaces,
    driverDocuments,
    otpSessions,
    auditLogs,
    autopilotDecisions,
    autopilotConfig,
    setAutopilotConfig,
    payments,
    simScenarios,
    setSimScenarios,
    demoAccounts,
    autoWorldState,
    currentRiderUser,
    currentDriverUser,
    loginAccount,
    registerAccount,
    generateRandomAccount,
    logoutAccount,
    toggleAutoWorld,
    triggerRandomAutoEvent,
    envFlags,
    sosAlerts,
    aiStatus,
    setAiStatus,
    aiLogs,
    simState,
    safetyCheckin,
    setSafetyCheckin,
    antiPoachingWatch,
    setAntiPoachingWatch,
    postRideWatch,
    setPostRideWatch,
    stealthDispatchedQuietly,
    triggerStealthSOS,
    triggerDirectSOS,
    bookRide,
    retrainLocalAI,
    refreshBootstrap,
  };

  return <WeeOContext.Provider value={value}>{children}</WeeOContext.Provider>;
}

export function useWeeO() {
  const ctx = useContext(WeeOContext);
  if (!ctx) throw new Error('useWeeO must be used within WeeOProvider');
  return ctx;
}
