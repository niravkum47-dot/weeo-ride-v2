import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

/**
 * VERY STRICT Local OpenCV YuNet + SFace 128-D + 6-Frame 3D Head-Turn Liveness Modal
 * - Rejects unenrolled chauffeurs (zero auto-pass fallback)
 * - Rejects static smartphone photos & printed IDs (requires 3D head yaw/pitch parallax)
 * - Rejects multiple faces in frame, small/distant faces, glare, blur, and < 0.54 SFace cosine
 */
export default function FaceScanModal({
  isOpen,
  onClose,
  mode = 'verify_driver',
  ride = null,
  driver = null,
  driversList = [],
  defaultName = 'Sunita Devi (Verified Chauffeur)',
  onSuccess,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [facingMode, setFacingMode] = useState(
    mode === 'rider_verify_driver' ? 'environment' : 'user'
  );
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanPhaseText, setScanPhaseText] = useState('');
  const [scanProgress, setScanProgress] = useState(0);

  const targetDriverId = driver?.id || ride?.driver_id || 'drv_sunita';
  const [selectedDriverId, setSelectedDriverId] = useState(targetDriverId);
  const [personName, setPersonName] = useState(defaultName);
  const [gender, setGender] = useState('female');
  const [result, setResult] = useState(null);

  useEffect(() => {
    setSelectedDriverId(driver?.id || ride?.driver_id || 'drv_sunita');
  }, [driver?.id, ride?.driver_id]);

  useEffect(() => {
    setPersonName(defaultName);
  }, [defaultName]);

  useEffect(() => {
    if (isOpen) {
      setFacingMode(mode === 'rider_verify_driver' ? 'environment' : 'user');
    }
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    setResult(null);
    setCameraError('');
    setCameraReady(false);
    setScanProgress(0);
    setScanPhaseText('');

    async function startCamera() {
      if (!navigator?.mediaDevices?.getUserMedia) {
        setCameraError(
          'Camera access requires HTTPS or localhost. Use start_offline_https.bat (:8443) or cloudflared HTTPS tunnel.'
        );
        return;
      }
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch (err) {
        setCameraError(
          `Camera permission blocked (${err.message || 'denied'}). Allow camera access in browser settings.`
        );
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const capture6Frame3DChallenge = async (videoEl) => {
    const frames = [];
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth || 520;
    canvas.height = videoEl.videoHeight || 390;
    const ctx = canvas.getContext('2d');
    const totalFrames = 6;

    for (let i = 0; i < totalFrames; i += 1) {
      if (i < 2) {
        setScanPhaseText('Step 1/2: Look straight at camera...');
      } else if (i < 4) {
        setScanPhaseText('Step 2/2: Turn head slightly LEFT...');
      } else {
        setScanPhaseText('Step 2/2: Turn head slightly RIGHT...');
      }
      setScanProgress(Math.round(((i + 1) / totalFrames) * 100));
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.85));
      if (i < totalFrames - 1) {
        await new Promise((r) => setTimeout(r, 270));
      }
    }
    return frames;
  };

  const handleScan = async () => {
    if (!videoRef.current || scanning) return;
    setScanning(true);
    setResult(null);
    setScanProgress(5);

    try {
      const frames = await capture6Frame3DChallenge(videoRef.current);
      setScanPhaseText('Running Strict 1:1 SFace + 3D Anti-Spoof Check...');

      if (mode === 'register_judge') {
        const res = await apiFetch('/api/face/register', {
          method: 'POST',
          body: JSON.stringify({
            person_name: personName || 'Verified Chauffeur',
            role: 'driver',
            gender,
            linked_driver_id: selectedDriverId,
            frames_b64: frames,
          }),
        });
        setResult({
          verified: true,
          title: `Strict 1:1 Template Locked — ${res.person_name}`,
          subtitle: `6-frame 3D Liveness ${res.liveness_score}% • Bound strictly to chauffeur (${res.latency_ms} ms). Only this exact face can unlock rides now!`,
          raw: res,
        });
        if (onSuccess) onSuccess(res);
      } else if (mode === 'verify_rider') {
        const res = await apiFetch('/api/face/verify-rider', {
          method: 'POST',
          body: JSON.stringify({
            rider_name: 'Priya Sharma',
            frames_b64: frames,
          }),
        });
        if (res.verified) {
          setResult({
            verified: true,
            title: res.enrolled_new
              ? `Rider 1:1 Biometric Pass Enrolled (${res.liveness_score}% Liveness)`
              : `${res.confidence_pct}% Strict Rider Match — ${res.matched_name}`,
            subtitle: `3D Head-Turn Liveness Passed (${res.latency_ms} ms offline) • Locked strictly to your face.`,
            raw: res,
          });
          if (onSuccess) onSuccess(res);
        } else {
          setResult({
            verified: false,
            title: 'Strict Rider Verification Blocked',
            subtitle: res.reason || 'Biometric or 3D liveness mismatch.',
            raw: res,
          });
        }
      } else {
        // VERY STRICT 1:1 Driver Identity + 3D Liveness + Gender Lock
        const isRiderPhone = mode === 'rider_verify_driver';
        const endpoint =
          isRiderPhone && ride?.id
            ? `/api/rides/${ride.id}/rider-verify-driver`
            : '/api/face/verify';
        const res = await apiFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            ride_id: ride?.id || null,
            driver_id: driver?.id || ride?.driver_id || 'drv_sunita',
            frames_b64: frames,
            women_only_required: Boolean(ride ? ride.women_only : true),
            verified_by: isRiderPhone ? 'rider_phone' : 'driver',
          }),
        });
        if (res.verified) {
          setResult({
            verified: true,
            title: isRiderPhone
              ? `Driver Verified on Your Phone (${res.confidence_pct}%) — ${res.matched_name}`
              : `${res.confidence_pct}% Strict 1:1 Match — ${res.matched_name}`,
            subtitle: `Cosine ${res.raw_cosine} (≥0.54 required) • L2 ${res.l2_distance} • 3D Liveness ${res.liveness_score}% (${res.latency_ms} ms)`,
            raw: res,
          });
          if (onSuccess) onSuccess(res);
        } else {
          setResult({
            verified: false,
            title: 'STRICT BIOMETRIC GATE BLOCKED',
            subtitle: res.reason || 'Unauthorized face or static photo spoof blocked.',
            raw: res,
          });
        }
      }
    } catch (err) {
      setResult({
        verified: false,
        title: 'Strict Biometric Check Rejected',
        subtitle: err.message || 'Failed 3D head-turn liveness or face clarity threshold.',
      });
    } finally {
      setScanning(false);
      setScanPhaseText('');
      setScanProgress(0);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-float">
        <div className="flex items-start justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-coral-soft px-2.5 py-1 text-[11px] font-bold text-coral">
              <Lock className="w-3.5 h-3.5" />
              Strict 1:1 SFace + 3D Anti-Spoof Lock
            </span>
            <h3 className="mt-2 text-lg font-extrabold text-slate-900">
              {mode === 'register_judge'
                ? 'Enroll Strict 1:1 Chauffeur Face'
                : mode === 'verify_rider'
                ? 'Strict 1:1 Rider Biometric Pass'
                : mode === 'rider_verify_driver'
                ? `Point Phone at Driver: ${driver?.name || ride?.driver?.name || 'Sunita Devi'}`
                : `Strict Chauffeur Verification: ${driver?.name || ride?.driver?.name || 'Sunita Devi'}`}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === 'register_judge' && (
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="Chauffeur Name"
                className="col-span-2 rounded-xl border border-slate-200 bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-slate-900 focus:border-electric focus:outline-none"
              />
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="rounded-xl border border-slate-200 bg-[#FAF7F2] px-2 py-2 text-xs font-bold text-slate-700 focus:border-electric focus:outline-none"
              >
                <option value="female">Female Verified</option>
                <option value="male">Male (Test Block)</option>
              </select>
            </div>
            {driversList.length > 0 && (
              <select
                value={selectedDriverId}
                onChange={(e) => setSelectedDriverId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-slate-700 focus:border-electric focus:outline-none"
              >
                {driversList.map((d) => (
                  <option key={d.id} value={d.id}>
                    Bind 1:1 to: {d.name} ({d.vehicle_type} • {d.plate_number})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {/* Live Camera Viewport with Strict Single-Face Oval Guide */}
        <div className="relative mt-3.5 aspect-[4/3] w-full overflow-hidden rounded-2xl bg-slate-900">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div
              className={`h-48 w-36 rounded-full border-[2.5px] transition-all duration-300 ${
                result?.verified
                  ? 'border-emerald-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]'
                  : result && !result.verified
                  ? 'border-coral shadow-[0_0_0_9999px_rgba(15,23,42,0.48)]'
                  : scanning
                  ? 'border-electric animate-pulse shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]'
                  : 'border-white/90 border-dashed shadow-[0_0_0_9999px_rgba(15,23,42,0.42)]'
              }`}
            />
            <span className="mt-2.5 rounded-full bg-slate-950/85 px-3.5 py-1 text-[11px] font-bold text-white text-center max-w-[90%]">
              {scanning
                ? scanPhaseText
                : '1 face only • Look straight, then gently turn head left/right'}
            </span>
          </div>

          {/* Progress Bar during 6-Frame 3D Challenge */}
          {scanning && (
            <div className="absolute bottom-0 inset-x-0 h-1.5 bg-slate-800">
              <div
                className="h-full bg-electric transition-all duration-200"
                style={{ width: `${scanProgress}%` }}
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
            className="absolute top-3 right-3 rounded-full bg-white/90 p-2 text-slate-700 shadow-sm hover:bg-white"
            title="Switch Front/Rear Camera"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          {cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/92 p-5 text-center text-xs text-coral">
              {cameraError}
            </div>
          )}
        </div>

        {/* Strict Rules Hint */}
        <div className="mt-2.5 rounded-xl bg-[#FAF7F2] px-3 py-2 text-[11px] text-slate-600 flex items-center justify-between">
          <span>• Blocks static photos/screens</span>
          <span>• Cosine ≥ 0.54 (1:1 Match)</span>
          <span>• Single face only</span>
        </div>

        {result && (
          <div
            className={`mt-3 rounded-2xl p-3.5 flex items-start gap-2.5 text-xs ${
              result.verified
                ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                : 'bg-coral-soft text-slate-900 border border-coral/40'
            }`}
          >
            {result.verified ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-coral shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-extrabold text-sm">{result.title}</div>
              <div className="mt-0.5 leading-relaxed opacity-90">{result.subtitle}</div>
            </div>
          </div>
        )}

        <div className="mt-3.5 flex gap-2.5">
          <button
            type="button"
            disabled={!cameraReady || scanning}
            onClick={handleScan}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-coral py-3.5 text-sm font-extrabold text-white shadow-sm hover:bg-coral-hover disabled:opacity-50 transition"
          >
            <Camera className="w-4 h-4" />
            {scanning
              ? '3D Liveness Scan in Progress...'
              : mode === 'register_judge'
              ? 'Start 3D Face Enrollment'
              : 'Start Strict 3D Face Scan'}
          </button>
          {result?.verified && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl bg-electric px-4 py-3.5 text-sm font-bold text-white hover:bg-electric-hover transition"
            >
              Done
            </button>
          )}
        </div>

        <p className="mt-2 text-center text-[10.5px] text-slate-400 flex items-center justify-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-electric" />
          100% Local YuNet + SFace 128-D ONNX • Zero Cloud Upload
        </p>
      </div>
    </div>
  );
}
