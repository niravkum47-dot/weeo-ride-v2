import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileCheck2,
  FileWarning,
  IndianRupee,
  KeyRound,
  LocateFixed,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Star,
  Upload,
  UserCheck,
  Users,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
} from 'lucide-react';
import DualMap from '../components/DualMap';
import FaceScanModal from '../components/FaceScanModal';
import PassengerFaceCaptureModal from '../components/PassengerFaceCaptureModal';
import PrivacySafetyModal from '../components/PrivacySafetyModal';
import AuthLoginModal from '../components/AuthLoginModal';
import { apiFetch, getSocket } from '../lib/api';
import { useWeeO } from '../context/WeeOContext';

/**
 * WeeO RIDE V2 — Chauffeur / Driver Partner App (/driver & /rider)
 * - Uber x Ola Black/White/Lime Visual System (ZERO Admin buttons!)
 * - Local PaddleOCR-ONNX Document Onboarding (DL, RC, Insurance, Gov ID) + Number-Plate ANPR
 * - Strict 1:1 Pre-Shift & Pre-Ride Face Re-Check + 4-Digit Ride PIN Handshake
 * - Live In-Car Driver Safety Camera Module (Volatile RAM check + SOS burst buffer)
 */
export default function DriverPartnerApp() {
  const {
    offlineMode,
    toggleOfflineMode,
    pickup,
    liveRiderLocation,
    gpsAccuracyMeters,
    gpsLocateSeq,
    detectLiveGps,
    drivers,
    activeRide,
    antiPoachingWatch,
    postRideWatch,
    enrolledFaces,
    driverDocuments,
    currentDriverUser,
    logoutAccount,
    refreshBootstrap,
  } = useWeeO();

  const [tab, setTab] = useState('drive'); // 'drive' | 'docs'
  const [selectedDriverId, setSelectedDriverId] = useState(
    () => currentDriverUser?.linked_driver_id || 'drv_sunita'
  );
  const [faceModal, setFaceModal] = useState({ open: false, mode: 'verify_driver' });
  const [passengerVerifyOpen, setPassengerVerifyOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [driverLoginOpen, setDriverLoginOpen] = useState(false);
  const [cameraPolicyAccepted, setCameraPolicyAccepted] = useState(true);

  // Ride PIN input
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  // Live GPS + Mandatory Women-Shield In-Car Camera Module
  const [streamingGps, setStreamingGps] = useState(true);
  const [driverLocation, setDriverLocation] = useState(() => ({
    lat: pickup?.lat || 25.6093,
    lng: pickup?.lng || 85.1376,
    accuracy: null,
    speed_kmh: 0,
    heading: 0,
    address: 'Locating your driver GPS...',
    updatedAt: null,
    status: 'locating', // 'locating' | 'live' | 'error'
  }));
  const [driverLocateSeq, setDriverLocateSeq] = useState(0);
  const lastDriverRevRef = useRef({ lat: null, lng: null });
  const [incarCamOn, setIncarCamOn] = useState(false);
  const [incarFacingMode, setIncarFacingMode] = useState('user');
  const [incarStatusNote, setIncarStatusNote] = useState('Standby (RAM-only, 0 disk recording)');
  const [incarBoxes, setIncarBoxes] = useState([]);
  const [incarPersonCount, setIncarPersonCount] = useState(0);
  const [incarExpectedCount, setIncarExpectedCount] = useState(2);
  const [faceGraceSeconds, setFaceGraceSeconds] = useState(0);
  const [occupancyCountdown, setOccupancyCountdown] = useState(120);
  const [occupancyAlertBanner, setOccupancyAlertBanner] = useState('');
  const incarVideoRef = useRef(null);
  const incarOverlayRef = useRef(null);
  const incarStreamRef = useRef(null);
  const incarReqInFlightRef = useRef(false);

  // Document OCR state
  const [docType, setDocType] = useState('driving_licence');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [lastOcrDoc, setLastOcrDoc] = useState(null);

  const [actionError, setActionError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const femaleDrivers = useMemo(
    () => drivers.filter((d) => Boolean(d.verified_female)),
    [drivers]
  );

  useEffect(() => {
    if (currentDriverUser?.linked_driver_id) {
      setSelectedDriverId(currentDriverUser.linked_driver_id);
    } else if (activeRide?.driver_id) {
      setSelectedDriverId(activeRide.driver_id);
    } else if (femaleDrivers.length > 0 && !femaleDrivers.some((d) => d.id === selectedDriverId)) {
      setSelectedDriverId(femaleDrivers[0].id);
    }
  }, [currentDriverUser?.linked_driver_id, activeRide?.driver_id, femaleDrivers, selectedDriverId]);

  const currentDriver = useMemo(
    () =>
      drivers.find((d) => d.id === selectedDriverId) ||
      femaleDrivers[0] ||
      drivers[0] || {
        id: 'drv_sunita',
        name: 'Sunita Devi',
        vehicle_type: 'Mini',
        vehicle_model: 'Maruti Swift ZXi',
        plate_number: 'DL 01 CW 4821',
        rating: 4.96,
        trust_score: 98,
        verified_female: 1,
      },
    [drivers, femaleDrivers, selectedDriverId]
  );

  const isTwoWheeler =
    (activeRide?.vehicle_type || currentDriver?.vehicle_type || '').toLowerCase() === 'bike';

  const isMandatoryWomenShieldCam =
    !isTwoWheeler &&
    Boolean(activeRide?.women_only || antiPoachingWatch?.active || postRideWatch?.active);

  // Automatically enforce Mandatory In-Car Camera for enclosed Women-Shield vehicles (N/A for Bikes/2-wheelers)
  useEffect(() => {
    if (isTwoWheeler && incarCamOn) {
      setIncarCamOn(false);
    } else if (isMandatoryWomenShieldCam && !incarCamOn) {
      setCameraPolicyAccepted(true);
      setIncarCamOn(true);
    }
  }, [isTwoWheeler, isMandatoryWomenShieldCam, incarCamOn]);

  // Real 2-Minute (120s) In-Car Occupancy & Anti-Poaching Monitor
  const runOccupancyCheckNow = async (overrideCount = null, forcePostCancel = null) => {
    const isPostCancel =
      forcePostCancel !== null ? forcePostCancel : Boolean(antiPoachingWatch?.active && !activeRide);
    const targetRideId = activeRide?.id || antiPoachingWatch?.ride_id || null;
    let frameB64 = null;
    if (incarVideoRef.current && incarCamOn && overrideCount === null) {
      const canvas = document.createElement('canvas');
      canvas.width = incarVideoRef.current.videoWidth || 420;
      canvas.height = incarVideoRef.current.videoHeight || 280;
      canvas.getContext('2d').drawImage(incarVideoRef.current, 0, 0, canvas.width, canvas.height);
      frameB64 = canvas.toDataURL('image/jpeg', 0.72);
    }
    try {
      const res = await apiFetch('/api/incar/occupancy', {
        method: 'POST',
        body: JSON.stringify({
          ride_id: targetRideId,
          driver_id: currentDriver.id,
          post_cancel: isPostCancel,
          occupancy_count: overrideCount,
          frame_b64: frameB64,
        }),
      });
      if (res.alert_triggered) {
        setOccupancyAlertBanner(
          res.message || 'CRITICAL: Occupancy/Anti-Poaching Alert dispatched to Admin & Authorities!'
        );
        setIncarStatusNote(`ALERT SENT (${res.alert_id}): ${res.alert_type}`);
      } else {
        setOccupancyAlertBanner('');
        setIncarStatusNote(res.message || '2-Min Cabin Occupancy Check OK');
      }
      setOccupancyCountdown(120);
    } catch (err) {
      setIncarStatusNote(err.message || '2-Min Check pending');
    }
  };

  useEffect(() => {
    if (!isMandatoryWomenShieldCam) {
      setOccupancyCountdown(120);
      return undefined;
    }
    const tick = setInterval(() => {
      setOccupancyCountdown((prev) => {
        if (prev <= 1) {
          runOccupancyCheckNow(null, null);
          return 120;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [isMandatoryWomenShieldCam, activeRide?.id, antiPoachingWatch?.ride_id, incarCamOn]);

  const enrolledForThisDriver = useMemo(
    () =>
      enrolledFaces.find(
        (f) => f.role === 'driver' && f.linked_driver_id === currentDriver.id
      ) || null,
    [enrolledFaces, currentDriver.id]
  );

  const myDocuments = useMemo(
    () => driverDocuments.filter((d) => d.driver_id === currentDriver.id),
    [driverDocuments, currentDriver.id]
  );

  const applyDriverGps = (lat, lng, accuracy = null, heading = 0, speedMs = null) => {
    const cleanLat = Number(Number(lat).toFixed(6));
    const cleanLng = Number(Number(lng).toFixed(6));
    const speedKmh = speedMs != null && speedMs >= 0 ? Math.round(speedMs * 3.6) : 0;
    const nowStr = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setDriverLocation((prev) => ({
      ...prev,
      lat: cleanLat,
      lng: cleanLng,
      accuracy: accuracy != null ? Math.round(accuracy) : prev.accuracy,
      speed_kmh: speedKmh,
      heading: heading || prev.heading || 0,
      updatedAt: nowStr,
      status: 'live',
    }));

    // Reverse-geocode driver street address when moved meaningfully
    const prevRev = lastDriverRevRef.current;
    if (
      prevRev.lat === null ||
      Math.hypot(cleanLat - prevRev.lat, cleanLng - prevRev.lng) > 0.0003
    ) {
      lastDriverRevRef.current = { lat: cleanLat, lng: cleanLng };
      apiFetch(`/api/location/reverse?lat=${cleanLat}&lng=${cleanLng}`)
        .then((rev) => {
          if (rev?.ok && rev.address) {
            setDriverLocation((prev) => ({ ...prev, address: rev.address }));
          }
        })
        .catch(() => {});
    }

    if (streamingGps) {
      apiFetch('/api/driver/gps', {
        method: 'POST',
        body: JSON.stringify({
          driver_id: currentDriver.id,
          ride_id: activeRide?.id || null,
          lat: cleanLat,
          lng: cleanLng,
          heading: heading || 90,
          speed_kmh: speedKmh || 0,
        }),
      }).catch(() => {});
    }
  };

  const detectDriverLiveGps = () => {
    if (!navigator.geolocation) {
      setDriverLocation((prev) => ({ ...prev, status: 'error', address: 'GPS not supported on this browser' }));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyDriverGps(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          pos.coords.heading || 0,
          pos.coords.speed
        );
        setDriverLocateSeq((s) => s + 1);
      },
      () => {
        setDriverLocation((prev) => ({
          ...prev,
          status: prev.status === 'live' ? 'live' : 'error',
          address: prev.status === 'live' ? prev.address : 'Allow location permission for Driver GPS',
        }));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Continuous Real-Time Driver Smartphone GPS (Always tracks Driver's OWN position!)
  useEffect(() => {
    detectDriverLiveGps();
    if (!navigator.geolocation) return undefined;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        applyDriverGps(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          pos.coords.heading || 0,
          pos.coords.speed
        );
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [streamingGps, currentDriver.id, activeRide?.id]);

  // Draw live bounding boxes around every detected person on the In-Car Camera overlay canvas
  useEffect(() => {
    const canvas = incarOverlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const cw = canvas.clientWidth || 420;
    const ch = canvas.clientHeight || 220;
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    ctx.clearRect(0, 0, cw, ch);

    const mirrored = incarFacingMode === 'user';
    const videoEl = incarVideoRef.current;
    const vw = videoEl?.videoWidth || cw;
    const vh = videoEl?.videoHeight || ch;
    // Match exact CSS object-cover crop so passenger boxes stay aligned to every face
    const coverScale = Math.max(cw / vw, ch / vh);
    const drawW = vw * coverScale;
    const drawH = vh * coverScale;
    const offX = (cw - drawW) / 2;
    const offY = (ch - drawH) / 2;

    incarBoxes.forEach((box) => {
      const bw = Math.max(24, box.w_pct * drawW);
      const bh = Math.max(24, box.h_pct * drawH);
      const rawX = offX + box.x_pct * drawW;
      const bx = mirrored ? cw - rawX - bw : rawX;
      const by = offY + box.y_pct * drawH;
      const col = box.color || '#C6E000';

      // Main glowing bounding box
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.shadowColor = col;
      ctx.shadowBlur = 8;
      ctx.strokeRect(bx, by, bw, bh);

      // Bold corner brackets
      const corner = Math.min(14, bw * 0.28, bh * 0.28);
      ctx.lineWidth = 4;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
      // Top-right
      ctx.moveTo(bx + bw - corner, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + corner);
      // Bottom-left
      ctx.moveTo(bx, by + bh - corner); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + corner, by + bh);
      // Bottom-right
      ctx.moveTo(bx + bw - corner, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - corner);
      ctx.stroke();

      // Label pill above box
      const label = box.label || `Person #${box.id}`;
      ctx.font = 'bold 11px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const pillW = tw + 12;
      const pillH = 18;
      const pillX = Math.max(2, Math.min(cw - pillW - 2, bx));
      const pillY = by > pillH + 4 ? by - pillH - 3 : by + 4;

      ctx.shadowBlur = 0;
      ctx.fillStyle = col;
      ctx.fillRect(pillX, pillY, pillW, pillH);
      ctx.fillStyle = col === '#E11D48' ? '#FFFFFF' : '#000000';
      ctx.fillText(label, pillX + 6, pillY + 13);
      ctx.restore();
    });
  }, [incarBoxes, incarFacingMode, incarCamOn]);

  // In-Car Driver Safety Camera Module (Live Person Boxes + Count + RAM-Only Guard)
  useEffect(() => {
    if (!incarCamOn) {
      if (incarStreamRef.current) {
        incarStreamRef.current.getTracks().forEach((t) => t.stop());
        incarStreamRef.current = null;
      }
      setIncarBoxes([]);
      setIncarPersonCount(0);
      setIncarStatusNote('Camera off • No video stored');
      return undefined;
    }

    let cancelled = false;
    let timer = null;

    async function bootInCarCam() {
      if (!navigator?.mediaDevices?.getUserMedia) {
        setIncarStatusNote('Camera requires HTTPS or localhost');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: incarFacingMode, width: { ideal: 480 }, height: { ideal: 320 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        incarStreamRef.current = stream;
        if (incarVideoRef.current) {
          incarVideoRef.current.srcObject = stream;
          await incarVideoRef.current.play().catch(() => {});
        }
        setIncarStatusNote('RAM-Only Live Box & Person Counter Active');

        // Fast 1.2s in-memory detection loop for live bounding boxes & person counting
        timer = setInterval(async () => {
          if (!incarVideoRef.current || incarReqInFlightRef.current) return;
          if (!incarVideoRef.current.videoWidth) return;
          incarReqInFlightRef.current = true;
          try {
            const canvas = document.createElement('canvas');
            canvas.width = 640;
            canvas.height = Math.round(
              (incarVideoRef.current.videoHeight / incarVideoRef.current.videoWidth) * 640
            ) || 480;
            canvas.getContext('2d').drawImage(incarVideoRef.current, 0, 0, canvas.width, canvas.height);
            const frameB64 = canvas.toDataURL('image/jpeg', 0.72);

            if (activeRide?.id) {
              getSocket().emit('incar_frame_buffer', {
                ride_id: activeRide.id,
                frame_b64: frameB64,
              });
            }

            const res = await apiFetch('/api/incar/heartbeat', {
              method: 'POST',
              body: JSON.stringify({
                ride_id: activeRide?.id || null,
                driver_id: currentDriver.id,
                frame_b64: frameB64,
              }),
            });
            if (Array.isArray(res.boxes)) setIncarBoxes(res.boxes);
            if (typeof res.person_count === 'number') setIncarPersonCount(res.person_count);
            if (typeof res.expected_occupants === 'number') setIncarExpectedCount(res.expected_occupants);
            setFaceGraceSeconds(
              res.pending_verification ? Number(res.pending_seconds_remaining || 0) : 0
            );
            if (res.note) setIncarStatusNote(res.note);
            if (res.poaching_detected || res.occupancy_mismatch || res.wrong_driver_confirmed) {
              setOccupancyAlertBanner(res.note || 'ALERT: Unauthorized person count in cabin!');
            } else if (!res.pending_verification) {
              setOccupancyAlertBanner('');
            }
          } catch {
            // ignore offline transient
          } finally {
            incarReqInFlightRef.current = false;
          }
        }, 1200);
      } catch (err) {
        setIncarStatusNote(`Camera blocked: ${err.message || 'allow permission'}`);
      }
    }

    bootInCarCam();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (incarStreamRef.current) {
        incarStreamRef.current.getTracks().forEach((t) => t.stop());
        incarStreamRef.current = null;
      }
    };
  }, [incarCamOn, incarFacingMode, activeRide?.id, currentDriver.id]);

  const handleVerifyPin = async (e) => {
    e.preventDefault();
    if (!activeRide || !pinInput.trim()) return;
    setActionError('');
    setPinBusy(true);
    try {
      await apiFetch(`/api/rides/${activeRide.id}/verify-pin`, {
        method: 'POST',
        body: JSON.stringify({ pin: pinInput.trim() }),
      });
      setPinInput('');
      refreshBootstrap();
    } catch (err) {
      setActionError(err.message || 'Invalid 4-digit Ride PIN');
    } finally {
      setPinBusy(false);
    }
  };

  const handleStartVerifiedTrip = async () => {
    if (!activeRide) return;
    setActionError('');
    setActionBusy(true);
    try {
      await apiFetch(`/api/rides/${activeRide.id}/start-trip`, { method: 'POST' });
      refreshBootstrap();
    } catch (err) {
      setActionError(err.message || 'Complete Ride PIN + Strict Face Re-Check first.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCompleteTrip = async () => {
    if (!activeRide) return;
    setActionBusy(true);
    try {
      await apiFetch(`/api/rides/${activeRide.id}/complete`, { method: 'POST' });
      refreshBootstrap();
    } finally {
      setActionBusy(false);
    }
  };

  const runDocumentOcrScan = async ({
    customDocType = docType,
    imageB64 = null,
    generateSample = false,
    sampleExpired = false,
    sampleMismatch = false,
  }) => {
    setOcrBusy(true);
    setActionError('');
    try {
      const res = await apiFetch('/api/docs/scan', {
        method: 'POST',
        body: JSON.stringify({
          driver_id: currentDriver.id,
          doc_type: customDocType,
          image_b64: imageB64,
          generate_sample: generateSample,
          sample_expired: sampleExpired,
          sample_mismatch: sampleMismatch,
        }),
      });
      setLastOcrDoc(res.document);
      refreshBootstrap();
    } catch (err) {
      setActionError(err.message || 'OCR scan failed');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleFileUploadOcr = (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        runDocumentOcrScan({ imageB64: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen bg-white text-black pb-12">
      <div className="mx-auto w-full max-w-md px-4 pt-4 space-y-3.5">
        {/* TOP UBER × OLA DRIVER HEADER (ZERO Admin buttons!) */}
        <header className="flex items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lime px-2.5 py-0.5 text-[11px] font-black text-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              WeeO Driver Partner
            </span>
            <h1 className="mt-1 text-lg font-black tracking-tight text-black">
              {currentDriver.name}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDriverLoginOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-lime px-2.5 py-1.5 text-[11px] font-black text-black hover:brightness-95"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{currentDriverUser ? `@${currentDriverUser.username}` : 'Login'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleOfflineMode(!offlineMode)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                offlineMode ? 'bg-black text-lime' : 'bg-[#F3F3F3] text-black'
              }`}
            >
              {offlineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span>{offlineMode ? 'Offline' : 'Online'}</span>
            </button>

            <Link
              to="/"
              className="rounded-full bg-black px-3 py-1.5 text-[11px] font-extrabold text-white"
            >
              Rider App
            </Link>
          </div>
        </header>

        {/* Sub-Tabs: Drive & Camera vs Document OCR & ANPR */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F3F3F3] p-1">
          <button
            type="button"
            onClick={() => setTab('drive')}
            className={`rounded-xl py-2 text-xs font-black transition ${
              tab === 'drive' ? 'bg-black text-lime' : 'text-zinc-600'
            }`}
          >
            Drive & In-Car Cam
          </button>
          <button
            type="button"
            onClick={() => setTab('docs')}
            className={`rounded-xl py-2 text-xs font-black transition ${
              tab === 'docs' ? 'bg-black text-lime' : 'text-zinc-600'
            }`}
          >
            Docs OCR & ANPR
          </button>
        </div>

        {/* Driver Selector + Trust Score Card */}
        <section className="rounded-2xl bg-[#F3F3F3] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-black text-lime font-black">
                {currentDriver.name[0]}
              </div>
              <div className="min-w-0">
                <select
                  value={currentDriver.id}
                  disabled={Boolean(activeRide)}
                  onChange={(e) => setSelectedDriverId(e.target.value)}
                  className="bg-transparent text-xs font-black text-black focus:outline-none truncate max-w-full"
                >
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.vehicle_type} • {d.plate_number})
                    </option>
                  ))}
                </select>
                <div className="text-[11px] text-zinc-600 flex items-center gap-1.5 mt-0.5">
                  <Star className="w-3 h-3 fill-black text-black" />
                  <span className="font-bold">{currentDriver.rating}</span>
                  <span>•</span>
                  <span className="rounded bg-lime px-1.5 py-0.5 text-[10px] font-black text-black">
                    Trust {currentDriver.trust_score || 96}/100
                  </span>
                  <span>•</span>
                  <span>ANPR {currentDriver.anpr_verified ? '✓' : '!'}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setStreamingGps((s) => !s)}
              className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                streamingGps ? 'bg-lime text-black' : 'bg-white text-black'
              }`}
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {streamingGps ? 'GPS ON' : 'Share GPS'}
            </button>
          </div>

          {/* 1:1 Face Enrollment Bar */}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white p-2.5 text-xs">
            <div className="flex items-center gap-2">
              {enrolledForThisDriver ? (
                <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-sos shrink-0" />
              )}
              <span className="font-bold text-black">
                {enrolledForThisDriver
                  ? `AES-256 Face Enrolled (${enrolledForThisDriver.person_name})`
                  : 'Enroll 1:1 Biometric Selfie'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFaceModal({ open: true, mode: 'register_judge' })}
              className="rounded-lg bg-black px-2.5 py-1.5 text-[11px] font-extrabold text-lime"
            >
              {enrolledForThisDriver ? 'Re-Enroll' : 'Enroll Now'}
            </button>
          </div>
        </section>

        {/* ================================================================
            TAB 1: DRIVE, RIDE PIN, FACE RE-CHECK & IN-CAR SAFETY CAMERA
           ================================================================ */}
        {tab === 'drive' && (
          <>
            {/* IN-CAR DRIVER SAFETY CAMERA MODULE (ENCLOSED VEHICLES ONLY — N/A FOR BIKES / 2-WHEELERS) */}
            {isTwoWheeler ? (
              <section className="rounded-2xl border border-zinc-200 bg-[#F3F3F3] p-3.5 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-black shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-xs font-black text-black">
                    Two-Wheeler / Bike Safety Mode
                  </h3>
                  <p className="text-[11px] text-zinc-600 mt-0.5">
                    In-car cabin camera is disabled for bikes/2-wheelers. Protected by Live GPS SafePulse, Two-Way Phone Face Verification & 4-Digit Ride PIN.
                  </p>
                </div>
              </section>
            ) : (
            <section className={`rounded-2xl border-2 p-3.5 space-y-2.5 ${isMandatoryWomenShieldCam ? 'border-black bg-lime/10' : 'border-black'}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="w-4 h-4 text-black shrink-0" />
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-xs font-black text-black">
                        In-Car Safety Camera
                      </h3>
                      {isMandatoryWomenShieldCam && (
                        <span className="rounded bg-black px-1.5 py-0.5 text-[9.5px] font-black text-lime">
                          MANDATORY • WOMEN SHIELD
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-zinc-600">{incarStatusNote}</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!cameraPolicyAccepted || (isMandatoryWomenShieldCam && incarCamOn)}
                  onClick={() => setIncarCamOn((c) => !c)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-black transition disabled:opacity-80 ${
                    incarCamOn ? 'bg-lime text-black' : 'bg-black text-white'
                  }`}
                  title={isMandatoryWomenShieldCam ? 'Mandatory during Women-Shield rides & post-cancel watch' : 'Toggle In-Car Camera'}
                >
                  {incarCamOn ? (
                    <>
                      <Video className="w-3.5 h-3.5" />
                      {isMandatoryWomenShieldCam ? 'Locked ON' : 'Active'}
                    </>
                  ) : (
                    <>
                      <VideoOff className="w-3.5 h-3.5" />
                      Start Cam
                    </>
                  )}
                </button>
              </div>

              {/* 2-Minute Anti-Poaching & Occupancy Monitor Strip */}
              {isMandatoryWomenShieldCam && (
                <div className="rounded-xl bg-black text-white px-3 py-2 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-lime">
                      {antiPoachingWatch?.active && !activeRide
                        ? '🚨 Post-Cancel Anti-Poaching Watch Active'
                        : '🛡️ 2-Min Cabin Occupancy & Face Guard'}
                    </span>
                    <span className="font-mono font-black text-white">
                      {Math.floor(occupancyCountdown / 60)}:
                      {String(occupancyCountdown % 60).padStart(2, '0')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runOccupancyCheckNow(null, null)}
                      className="flex-1 rounded-lg bg-lime px-2.5 py-1.5 text-[10.5px] font-black text-black"
                    >
                      Run 2-Min Check Now
                    </button>
                    <button
                      type="button"
                      onClick={() => runOccupancyCheckNow(2, true)}
                      className="flex-1 rounded-lg bg-sos px-2.5 py-1.5 text-[10.5px] font-black text-white"
                      title="Simulate driver convincing rider to cancel & driving off-app with 2 people inside"
                    >
                      Test Off-App Poaching (2 ppl)
                    </button>
                  </div>
                </div>
              )}

              {faceGraceSeconds > 0 && (
                <div className="rounded-xl bg-amber-100 border border-amber-400 p-2.5 text-[11px] font-extrabold text-amber-900">
                  ⏳ Head moved? Re-checking face for {faceGraceSeconds}s — turns GREEN if confirmed (prevents false alarms).
                </div>
              )}

              {postRideWatch?.active && (
                <div
                  className={`rounded-xl px-3 py-2.5 text-[11px] space-y-1.5 border ${
                    postRideWatch.alerted
                      ? 'bg-sos text-white border-sos'
                      : 'bg-zinc-900 text-white border-lime/50'
                  }`}
                >
                  <div className="flex items-center justify-between font-black">
                    <span>
                      {postRideWatch.alerted
                        ? '🚨 POST-RIDE ALERT SENT (Passenger Still In Car >100m!)'
                        : '🛡️ Post-Ride >100m Watch Active'}
                    </span>
                    <span className={postRideWatch.alerted ? 'text-white' : 'text-lime'}>
                      {Math.round(postRideWatch.distance_moved_m || 0)}m / 100m
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] opacity-90">
                    <span>
                      Cabin: {postRideWatch.last_person_count ?? incarPersonCount} person(s) • Alerts if ≥2 people & car moves &gt;100m
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch('/api/incar/post-ride-watch/simulate-move', {
                          method: 'POST',
                          body: JSON.stringify({
                            driver_id: currentDriver.id,
                            ride_id: postRideWatch.ride_id,
                            distance_m: 140,
                            person_count: Math.max(2, incarPersonCount || 2),
                          }),
                        }).catch(() => {})
                      }
                      className="shrink-0 rounded-lg bg-lime px-2 py-1 text-[9.5px] font-black text-black"
                    >
                      Test &gt;100m Move
                    </button>
                  </div>
                </div>
              )}

              {occupancyAlertBanner && (
                <div className="rounded-xl bg-sos/15 border border-sos p-2.5 text-[11px] font-extrabold text-sos">
                  {occupancyAlertBanner}
                </div>
              )}

              {incarCamOn && (
                <div className="relative h-56 w-full overflow-hidden rounded-xl bg-black">
                  <video
                    ref={incarVideoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`h-full w-full object-cover ${incarFacingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                  />
                  {/* Real-Time OpenCV YuNet Person Bounding Boxes Overlay */}
                  <canvas
                    ref={incarOverlayRef}
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  />

                  {/* Top-Left RAM-Only Tag */}
                  <div className="absolute top-2 left-2 rounded-md bg-black/80 px-2 py-0.5 text-[9.5px] font-bold text-lime">
                    RAM-ONLY • LIVE PERSON BOXES
                  </div>

                  {/* Top-Right LIVE PERSON COUNTER HUD */}
                  <div
                    className={`absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-black shadow-md ${
                      incarPersonCount > incarExpectedCount ||
                      (antiPoachingWatch?.active && !activeRide && incarPersonCount >= 2)
                        ? 'bg-sos text-white animate-pulse'
                        : 'bg-lime text-black'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      COUNT: {incarPersonCount} / {incarExpectedCount}
                    </span>
                  </div>

                  {/* Bottom-Right Flip Camera Button */}
                  <button
                    type="button"
                    onClick={() =>
                      setIncarFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                    }
                    className="absolute bottom-2 right-2 rounded-full bg-black/80 p-1.5 text-lime hover:bg-black"
                    title="Flip In-Car Camera (Front / Rear)"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between text-[10.5px] text-zinc-600 pt-0.5">
                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <input
                    type="checkbox"
                    checked={cameraPolicyAccepted}
                    onChange={(e) => setCameraPolicyAccepted(e.target.checked)}
                    className="accent-black"
                  />
                  <span>Accept In-Car Safety Camera Policy</span>
                </label>
                <button
                  type="button"
                  onClick={() => setPrivacyOpen(true)}
                  className="font-extrabold text-black underline"
                >
                  Policy
                </button>
              </div>
            </section>
            )}

            {/* DRIVER'S OWN REAL-TIME GPS LOCATION HUD */}
            <div className="rounded-2xl bg-black text-white px-3.5 py-2.5 flex items-center justify-between gap-2.5 border border-lime/40">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime opacity-75" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-lime" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-black">
                    <span className="text-lime">
                      {driverLocation.status === 'live'
                        ? 'YOUR DRIVER GPS • LIVE'
                        : driverLocation.status === 'error'
                        ? 'DRIVER GPS BLOCKED'
                        : 'LOCATING DRIVER...'}
                    </span>
                    <span className="font-mono text-zinc-300">
                      {driverLocation.lat.toFixed(5)}, {driverLocation.lng.toFixed(5)}
                    </span>
                    {driverLocation.accuracy != null && (
                      <span className="rounded bg-lime px-1.5 py-0.2 text-[9px] font-black text-black">
                        ±{driverLocation.accuracy}m
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate">
                    {driverLocation.address}
                    {driverLocation.updatedAt ? ` • ${driverLocation.updatedAt}` : ''}
                    {` • ${driverLocation.speed_kmh} km/h`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={detectDriverLiveGps}
                className="shrink-0 rounded-xl bg-lime px-2.5 py-1.5 text-[10px] font-black text-black hover:brightness-95"
              >
                My GPS
              </button>
            </div>

            {/* Live Route Map */}
            <div className="h-[255px] w-full overflow-hidden rounded-2xl bg-[#F3F3F3] border border-zinc-200">
              <DualMap
                pickup={
                  activeRide
                    ? {
                        lat: activeRide.pickup_lat,
                        lng: activeRide.pickup_lng,
                        name: activeRide.pickup_name,
                      }
                    : {
                        lat: driverLocation.lat,
                        lng: driverLocation.lng,
                        name: driverLocation.address,
                      }
                }
                dropoff={
                  activeRide
                    ? {
                        lat: activeRide.drop_lat,
                        lng: activeRide.drop_lng,
                        name: activeRide.drop_name,
                      }
                    : null
                }
                drivers={drivers}
                womenOnly={false}
                offlineMode={offlineMode}
                gpsLocateSeq={driverLocateSeq}
                gpsAccuracyMeters={driverLocation.accuracy}
                liveDriverLocation={driverLocation}
                liveDriverLabel="YOU • DRIVER"
                liveRiderLocation={liveRiderLocation}
                liveRiderLabel="PASSENGER • LIVE"
                onLocateMe={detectDriverLiveGps}
                activeRide={activeRide}
              />
            </div>

            {/* Active Dispatch + Two-Way Verification + PIN + Face Gate */}
            {activeRide ? (
              <section className="rounded-3xl bg-[#F3F3F3] p-4 space-y-3 border-2 border-black">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="rounded bg-lime px-2 py-0.5 text-[10px] font-black text-black">
                      {activeRide.women_only ? 'WOMEN-ONLY DISPATCH' : 'ACTIVE TRIP'}
                    </span>
                    <div className="mt-1 text-xs font-extrabold text-black flex items-center gap-1.5">
                      <span>Rider: {activeRide.rider_name}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-black text-emerald-700">
                        ✓ Verified Rider
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-black text-black flex items-center justify-end">
                      <IndianRupee className="w-4 h-4" />
                      {activeRide.fare_breakdown?.driver_payout || activeRide.fare_inr}
                    </div>
                    <div className="text-[10px] font-bold text-zinc-500">95% Net Payout</div>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-3 space-y-1.5 text-xs">
                  <div className="truncate">
                    <span className="font-bold text-zinc-400">PICKUP: </span>
                    <strong className="text-black">{activeRide.pickup_name}</strong>
                  </div>
                  <div className="truncate">
                    <span className="font-bold text-zinc-400">DROP: </span>
                    <strong className="text-black">{activeRide.drop_name}</strong>
                  </div>
                </div>

                {actionError && (
                  <div className="rounded-xl bg-sos/10 border border-sos p-2.5 text-xs font-bold text-sos flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{actionError}</span>
                  </div>
                )}

                {/* PASSENGER PHONE VERIFICATION STATUS (Mandatory before trip start) */}
                {activeRide.rider_verified_driver ? (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-lime/40 py-2 text-xs font-black text-black">
                    <CheckCircle2 className="w-4 h-4" />
                    Passenger Verified Your Face on Their Phone ✓
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-sos/10 border border-sos/40 py-2 px-3 text-[11px] font-extrabold text-sos text-center">
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    Waiting: Ask Passenger to Scan & Verify Your Face on Their Phone
                  </div>
                )}

                {/* STEP 1: STRICT DRIVER FACE RE-CHECK */}
                {!activeRide.face_verified ? (
                  <button
                    type="button"
                    onClick={() => setFaceModal({ open: true, mode: 'verify_driver' })}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl bg-black py-3.5 text-xs font-black text-lime"
                  >
                    <Camera className="w-4 h-4" />
                    Step 1: Pass Pre-Ride Driver Face Re-Check
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-lime/40 py-2 text-xs font-black text-black">
                    <CheckCircle2 className="w-4 h-4" />
                    Step 1 Complete: Driver Face Match {activeRide.face_confidence}%
                  </div>
                )}

                {/* STEP 2: DRIVER CAMERA VERIFICATION OF PASSENGER(S) */}
                {Number(activeRide.passengers_verified || 0) < 1 ? (
                  <button
                    type="button"
                    onClick={() => setPassengerVerifyOpen(true)}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl bg-black py-3.5 text-xs font-black text-white border border-lime"
                  >
                    <Users className="w-4 h-4 text-lime" />
                    Step 2: Verify {activeRide.passenger_count || 1} Passenger(s) via Camera
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-lime/40 py-2 text-xs font-black text-black">
                    <CheckCircle2 className="w-4 h-4" />
                    Step 2 Complete: {activeRide.passenger_count || 1} Passenger(s) Verified by Camera
                  </div>
                )}

                {/* STEP 3: 4-DIGIT RIDE PIN ENTRY */}
                {!activeRide.pin_verified ? (
                  <form onSubmit={handleVerifyPin} className="flex gap-2">
                    <div className="flex-1 flex items-center gap-2 rounded-xl bg-white px-3 py-2 border border-zinc-300">
                      <KeyRound className="w-4 h-4 text-black shrink-0" />
                      <input
                        type="text"
                        maxLength={4}
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder="Step 3: Enter Rider's 4-Digit PIN"
                        className="w-full bg-transparent text-xs font-mono font-black text-black focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={pinBusy || pinInput.length < 4}
                      className="rounded-xl bg-lime px-4 py-2 text-xs font-black text-black disabled:opacity-50"
                    >
                      Verify PIN
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center justify-center gap-1.5 rounded-xl bg-lime py-2 text-xs font-black text-black">
                    <CheckCircle2 className="w-4 h-4" />
                    Step 3 Complete: 4-Digit Ride PIN Verified
                  </div>
                )}

                {/* STEP 3: START / COMPLETE TRIP */}
                {activeRide.status !== 'in_progress' ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleStartVerifiedTrip}
                    className="w-full flex items-center justify-center gap-2 rounded-2xl bg-black py-3.5 text-sm font-black text-white hover:bg-zinc-900 transition"
                  >
                    <Play className="w-4 h-4 text-lime" />
                    Start Verified Trip
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleCompleteTrip}
                    className="w-full rounded-2xl bg-lime py-3.5 text-sm font-black text-black"
                  >
                    Complete Trip & Collect ₹{activeRide.fare_inr}
                  </button>
                )}
              </section>
            ) : (
              <div className="rounded-2xl bg-[#F3F3F3] p-4 text-center text-xs text-zinc-600">
                Waiting for Rider request • Keep Face Enrolled & Documents Verified.
              </div>
            )}
          </>
        )}

        {/* ================================================================
            TAB 2: DOCUMENT OCR (DL, RC, INSURANCE, GOV ID) & NUMBER-PLATE ANPR
           ================================================================ */}
        {tab === 'docs' && (
          <section className="space-y-3.5">
            <div className="rounded-2xl bg-[#F3F3F3] p-4 space-y-3">
              <h3 className="text-sm font-black text-black">
                Local PaddleOCR Document & ANPR Plate Scanner
              </h3>
              <p className="text-xs text-zinc-600">
                Extracts Name, Number, Plate & Expiry Date 100% locally on edge ONNX. Automatically flags expired or mismatched credentials.
              </p>

              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="w-full rounded-xl bg-white px-3 py-2.5 text-xs font-extrabold text-black border border-zinc-200 focus:outline-none"
              >
                <option value="driving_licence">Driving Licence (DL)</option>
                <option value="number_plate">Vehicle Number Plate (ANPR Check)</option>
                <option value="vehicle_rc">Vehicle Registration Certificate (RC)</option>
                <option value="insurance">Commercial Vehicle Insurance</option>
                <option value="govt_id">Government ID (Aadhaar / PAN)</option>
              </select>

              <label className="w-full flex items-center justify-center gap-2 rounded-2xl bg-black py-3.5 text-xs font-black text-lime cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>{ocrBusy ? 'Running Local PaddleOCR...' : 'Photograph / Upload Document'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileUploadOcr}
                  className="hidden"
                />
              </label>

              {/* Quick Exhibition Demo OCR Proof Triggers */}
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={ocrBusy}
                  onClick={() =>
                    runDocumentOcrScan({
                      customDocType: 'number_plate',
                      generateSample: true,
                    })
                  }
                  className="rounded-xl bg-white py-2 px-2 text-[10.5px] font-extrabold text-black border border-zinc-200"
                >
                  Scan HSRP Plate
                </button>
                <button
                  type="button"
                  disabled={ocrBusy}
                  onClick={() =>
                    runDocumentOcrScan({
                      customDocType: 'driving_licence',
                      generateSample: true,
                    })
                  }
                  className="rounded-xl bg-lime py-2 px-2 text-[10.5px] font-black text-black"
                >
                  Scan Valid DL
                </button>
                <button
                  type="button"
                  disabled={ocrBusy}
                  onClick={() =>
                    runDocumentOcrScan({
                      customDocType: 'driving_licence',
                      generateSample: true,
                      sampleExpired: true,
                    })
                  }
                  className="rounded-xl bg-sos/10 py-2 px-2 text-[10.5px] font-extrabold text-sos border border-sos/30"
                >
                  Test Expired DL
                </button>
              </div>
            </div>

            {lastOcrDoc && (
              <div
                className={`rounded-2xl p-4 border-2 space-y-2 text-xs ${
                  lastOcrDoc.status === 'auto_approved'
                    ? 'bg-lime/20 border-lime'
                    : 'bg-sos/10 border-sos'
                }`}
              >
                <div className="flex items-center justify-between font-black">
                  <span>OCR Result: {lastOcrDoc.status.toUpperCase()}</span>
                  <span>{lastOcrDoc.ocr_confidence}% Conf</span>
                </div>
                {lastOcrDoc.doc_image_b64 && (
                  <img
                    src={lastOcrDoc.doc_image_b64}
                    alt="Scanned Document"
                    className="w-full rounded-xl border border-zinc-300"
                  />
                )}
                <div>
                  <strong>Extracted:</strong> {lastOcrDoc.extracted_name} •{' '}
                  <span className="font-mono">{lastOcrDoc.extracted_number}</span>
                  {lastOcrDoc.expiry_date ? ` • Exp: ${lastOcrDoc.expiry_date}` : ''}
                </div>
                {lastOcrDoc.flag_reason && (
                  <div className="font-extrabold text-sos">Flag: {lastOcrDoc.flag_reason}</div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-black uppercase text-zinc-500">
                Submitted Credentials ({myDocuments.length})
              </div>
              {myDocuments.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded-2xl bg-[#F3F3F3] p-3 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    {d.status === 'auto_approved' ? (
                      <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <FileWarning className="w-4 h-4 text-sos shrink-0" />
                    )}
                    <div>
                      <div className="font-black text-black uppercase">{d.doc_type}</div>
                      <div className="text-[11px] text-zinc-600">
                        {d.extracted_number} {d.expiry_date ? `• Exp ${d.expiry_date}` : ''}
                      </div>
                      {d.flag_reason && (
                        <div className="text-[10.5px] font-bold text-sos">{d.flag_reason}</div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-black ${
                      d.status === 'auto_approved'
                        ? 'bg-lime text-black'
                        : 'bg-sos text-white'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <FaceScanModal
        isOpen={faceModal.open}
        mode={faceModal.mode}
        ride={activeRide}
        driver={currentDriver}
        driversList={drivers}
        defaultName={currentDriver.name}
        onClose={() => setFaceModal({ open: false, mode: 'verify_driver' })}
        onSuccess={() => refreshBootstrap()}
      />

      <PassengerFaceCaptureModal
        isOpen={passengerVerifyOpen}
        onClose={() => setPassengerVerifyOpen(false)}
        mode="driver_verify_passengers"
        ride={activeRide}
        onComplete={() => refreshBootstrap()}
      />

      <PrivacySafetyModal isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <AuthLoginModal
        open={driverLoginOpen}
        onClose={() => setDriverLoginOpen(false)}
        role="driver"
        onSuccess={(u) => {
          if (u?.linked_driver_id) setSelectedDriverId(u.linked_driver_id);
          refreshBootstrap();
        }}
      />
    </div>
  );
}
