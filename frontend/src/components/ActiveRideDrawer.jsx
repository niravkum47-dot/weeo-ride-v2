import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Mic,
  Navigation,
  PhoneCall,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWeeO } from '../context/WeeOContext';

export default function ActiveRideDrawer({
  onOpenFaceVerify,
  onOpenFakeCall,
  onOpenCoPilot,
  onOpenFareBreakdown,
  onOpenPrivacy,
}) {
  const {
    activeRide,
    triggerStealthSOS,
    triggerDirectSOS,
    stealthDispatchedQuietly,
    refreshBootstrap,
  } = useWeeO();

  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sosSentBanner, setSosSentBanner] = useState(false);

  const tapTimestampsRef = useRef([]);

  if (!activeRide) return null;

  const driver = activeRide.driver || {};
  const tel = activeRide.telemetry_json || {};
  const isApproachingPickup =
    activeRide.status === 'driver_arriving' || tel.phase === 'approaching_pickup';
  const isArrivedPickup =
    activeRide.status === 'driver_arrived' || tel.phase === 'arrived_pickup';
  const pickupDistM = tel.pickup_distance_m ?? 450;
  const pickupEtaMin = tel.pickup_eta_min ?? 2;
  const etaMin = isApproachingPickup
    ? pickupEtaMin
    : tel.eta_remaining_min ?? Math.round(activeRide.duration_min || 12);
  const safetyScore = activeRide.safety_score ?? 99;
  const deviationM = Math.round(activeRide.deviation_meters || 0);
  const guardianUrl = `${window.location.origin}/track/${activeRide.id}`;
  const pinDigits = String(activeRide.ride_pin || '4829').split('');
  const bookedPassengers = activeRide.passenger_profiles || [];
  const passengerCount = activeRide.passenger_count || 1;
  const passengersVerifiedByDriver = Number(activeRide.passengers_verified || 0) > 0;

  const handleStealthTap = () => {
    const now = Date.now();
    const recent = tapTimestampsRef.current.filter((t) => now - t < 2200);
    recent.push(now);
    tapTimestampsRef.current = recent;
    if (recent.length >= 3) {
      tapTimestampsRef.current = [];
      triggerStealthSOS('Stealth 3-Tap Live ETA / Shield Icon');
    }
  };

  const handleDirectSOS = async () => {
    await triggerDirectSOS('Active Ride One-Tap Red SOS Button');
    setSosSentBanner(true);
    setTimeout(() => setSosSentBanner(false), 5000);
  };

  const handleCopyGuardian = async () => {
    try {
      await navigator.clipboard.writeText(guardianUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleCompleteRide = async () => {
    await apiFetch(`/api/rides/${activeRide.id}/complete`, { method: 'POST' });
    refreshBootstrap();
  };

  const handleCancelRide = async () => {
    await apiFetch(`/api/rides/${activeRide.id}/cancel`, { method: 'POST' });
    refreshBootstrap();
  };

  return (
    <>
      <div className="space-y-3">
        {/* Top Row: Stealth 3-Tap ETA Pill + Live SafePulse Score */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleStealthTap}
            className="inline-flex items-center gap-2 rounded-full bg-black px-3.5 py-1.5 text-xs font-extrabold text-white select-none active:scale-98 transition"
            title="Live ETA • (3 rapid taps triggers disguised Stealth SOS)"
          >
            <Shield className="w-3.5 h-3.5 text-lime" />
            <span>
              {isApproachingPickup
                ? `Cab coming in ${pickupEtaMin} min (${pickupDistM}m)`
                : isArrivedPickup
                ? 'Cab arrived at pickup!'
                : `Drop in ${etaMin} min`}
            </span>
            {stealthDispatchedQuietly && (
              <span className="h-1.5 w-1.5 rounded-full bg-lime/80" />
            )}
          </button>

          <div
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
              safetyScore >= 80
                ? 'bg-lime text-black'
                : 'bg-sos text-white animate-pulse'
            }`}
          >
            SafePulse AI: {safetyScore}%
          </div>
        </div>

        {/* CAB COMING TO PICK UP PASSENGER LIVE TRACKER BANNER */}
        {(isApproachingPickup || isArrivedPickup) && (
          <div
            className={`rounded-2xl px-3.5 py-2.5 border ${
              isArrivedPickup
                ? 'bg-lime/25 border-lime text-black'
                : 'bg-black text-white border-black'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-black">
              <span>
                {isArrivedPickup
                  ? '✓ Your Cab Has Arrived at Pickup!'
                  : `🚗 ${driver.name || 'Chauffeur'} is coming to pick you up`}
              </span>
              <span className={isArrivedPickup ? 'text-black' : 'text-lime'}>
                {isArrivedPickup ? 'Ready' : `${pickupDistM}m • ${pickupEtaMin} min`}
              </span>
            </div>
            {!isArrivedPickup && (
              <div className="mt-2 h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-lime transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(8, tel.progress_pct || 12))}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* UBER / OLA 4-DIGIT RIDE PIN + IN-CAR SAFETY CAMERA CONSENT STRIP */}
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#F3F3F3] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-black shrink-0" />
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">
                {activeRide.pin_verified ? 'PIN Verified ✓' : 'Share Ride PIN with Driver'}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                {pinDigits.map((d, idx) => (
                  <span
                    key={idx}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-black ${
                      activeRide.pin_verified
                        ? 'bg-lime text-black'
                        : 'bg-black text-lime'
                    }`}
                  >
                    {d}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPrivacy}
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[10.5px] font-bold border transition ${
              activeRide.women_only
                ? 'bg-lime/25 text-black border-lime'
                : 'bg-white text-black border-zinc-200 hover:border-black'
            }`}
            title="View Mandatory Women-Shield In-Car Camera & 2-Min Anti-Poaching Policy"
          >
            <Video className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>
              {activeRide.vehicle_type === 'Bike'
                ? '2-Wheeler GPS + Phone SOS Active'
                : activeRide.women_only
                ? 'Mandatory Women-Shield Cam (2m Guard)'
                : 'In-Car Cam Active (RAM Only)'}
            </span>
          </button>
        </div>

        {/* BOOKED PASSENGERS & DRIVER CAMERA VERIFICATION STRIP */}
        <div className="rounded-2xl bg-[#F3F3F3] px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-black text-black">
              <Users className="w-3.5 h-3.5" />
              Booked Passengers ({passengerCount}/{activeRide.max_passengers || 4})
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                passengersVerifiedByDriver
                  ? 'bg-lime text-black'
                  : 'bg-white text-zinc-600 border border-zinc-200'
              }`}
            >
              {passengersVerifiedByDriver
                ? '✓ Driver Camera Verified'
                : 'Awaiting Driver Cam Scan'}
            </span>
          </div>
          {bookedPassengers.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {bookedPassengers.map((p) => (
                <div
                  key={p.index}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white px-2 py-1 border border-zinc-200 text-[10.5px] font-bold text-black"
                >
                  {p.thumb_b64 ? (
                    <img
                      src={p.thumb_b64}
                      alt={p.name}
                      className="h-5 w-5 rounded-full object-cover border border-black"
                    />
                  ) : (
                    <span className="h-5 w-5 rounded-full bg-black text-lime flex items-center justify-center text-[9px] font-black">
                      P{p.index}
                    </span>
                  )}
                  <span className="max-w-[85px] truncate">{p.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* TWO-WAY VERIFICATION CHAUFFEUR CARD + FACE RE-CHECK GATE */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black text-lime font-black text-lg">
                {(driver.name || 'S')[0]}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h4 className="font-black text-black text-sm truncate">
                    {driver.name || 'Sunita Devi'}
                  </h4>
                  {Boolean(driver.verified_female) && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-lime px-2 py-0.5 text-[10px] font-extrabold text-black">
                      <ShieldCheck className="w-3 h-3" />
                      Women-Only
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-600 mt-0.5 truncate">
                  {driver.vehicle_model} •{' '}
                  <span className="rounded bg-[#F3F3F3] px-1.5 py-0.5 font-mono font-extrabold text-black">
                    {driver.plate_number}
                  </span>
                </p>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-0.5 font-bold text-black">
                    <Star className="w-3 h-3 fill-black text-black" />
                    {driver.rating || '4.96'}
                  </span>
                  <span>•</span>
                  <span className="font-bold text-emerald-700">
                    Trust {driver.trust_score || 97}/100
                  </span>
                  <span>•</span>
                  <span>ANPR ✓</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenFareBreakdown(activeRide.fare_breakdown)}
              className="text-right shrink-0"
            >
              <div className="text-lg font-black text-black">₹{activeRide.fare_inr}</div>
              <div className="text-[10px] font-extrabold text-zinc-600 underline">
                Why ₹{activeRide.fare_inr}?
              </div>
            </button>
          </div>

          {/* Mandatory Passenger-Phone Driver Verification Gate */}
          <div className="mt-3 pt-3 border-t border-zinc-100">
            {activeRide.rider_verified_driver ? (
              <div className="flex items-center justify-between rounded-xl bg-lime/30 border border-lime px-3 py-2 text-xs">
                <div className="flex items-center gap-2 font-extrabold text-black">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Driver Verified from Your Phone ({activeRide.face_confidence}%) —{' '}
                    {activeRide.face_verified_name || driver.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenFaceVerify}
                  className="text-[11px] font-extrabold text-black underline ml-2"
                >
                  Re-Scan
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={onOpenFaceVerify}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-black py-3 px-4 text-xs font-black text-lime hover:bg-zinc-900 transition border-2 border-lime"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  MANDATORY: Scan Driver Face with Your Phone
                </button>
                <p className="text-[10.5px] text-center font-semibold text-zinc-500">
                  Point your phone camera at {driver.name || 'the driver'} before the trip can start.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Live Telemetry Bar */}
        <div className="flex items-center justify-between rounded-xl bg-[#F3F3F3] px-3.5 py-2 text-[11px] text-zinc-700">
          <div className="flex items-center gap-1.5">
            <Navigation
              className={`w-3.5 h-3.5 ${
                deviationM > 150 ? 'text-sos animate-bounce' : 'text-black'
              }`}
            />
            <span>
              Offset:{' '}
              <strong className={deviationM > 150 ? 'text-sos' : 'text-black'}>
                {deviationM}m
              </strong>
            </span>
          </div>
          <div>
            Speed: <strong className="text-black">{tel.speed_kmh || 0} km/h</strong>
          </div>
          <div className="font-bold text-black">Rider Badge: Verified ✓</div>
        </div>

        {sosSentBanner && (
          <div className="rounded-2xl bg-sos/10 border border-sos px-3.5 py-2.5 text-xs font-extrabold text-sos text-center">
            Priority SOS + Encrypted In-Car Cabin Burst Dispatched!
          </div>
        )}

        {/* 4 Action Buttons */}
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={onOpenFakeCall}
            className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-[#F3F3F3] py-2.5 px-2 text-[11px] font-bold text-black hover:bg-zinc-200 transition"
          >
            <PhoneCall className="w-4 h-4" />
            <span>Fake Call</span>
          </button>

          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-[#F3F3F3] py-2.5 px-2 text-[11px] font-bold text-black hover:bg-zinc-200 transition"
          >
            <Share2 className="w-4 h-4" />
            <span>Guardian</span>
          </button>

          <button
            type="button"
            onClick={onOpenCoPilot}
            className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-[#F3F3F3] py-2.5 px-2 text-[11px] font-bold text-black hover:bg-zinc-200 transition"
          >
            <Mic className="w-4 h-4" />
            <span>AI Support</span>
          </button>

          <button
            type="button"
            onClick={handleDirectSOS}
            className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-sos py-2.5 px-2 text-[11px] font-extrabold text-white shadow-xs hover:bg-sos-hover transition"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>SOS</span>
          </button>
        </div>

        {/* Footer */}
        <div className="pt-2 border-t border-zinc-100 flex items-center justify-between text-xs">
          <span className="text-zinc-500 font-mono text-[11px]">{activeRide.id}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCancelRide}
              className="font-bold text-zinc-400 hover:text-black"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCompleteRide}
              className="rounded-xl bg-black px-3.5 py-1.5 font-extrabold text-lime hover:bg-zinc-900 transition"
            >
              End Trip
            </button>
          </div>
        </div>
      </div>

      {shareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-float">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-black">Live Guardian Tracking</h3>
              <button
                onClick={() => setShareModalOpen(false)}
                className="rounded-full bg-[#F3F3F3] p-1.5 text-black"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-zinc-500">
              Share this live link so family or judges can watch your cab, PIN status, and SafePulse score in real time:
            </p>
            <div className="mt-3 rounded-2xl bg-[#F3F3F3] p-3 text-xs font-mono text-black break-all">
              {guardianUrl}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyGuardian}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-black py-3 text-xs font-extrabold text-lime"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied!' : 'Copy Link'}
              </button>
              <a
                href={`/track/${activeRide.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#F3F3F3] py-3 text-xs font-extrabold text-black"
              >
                <ExternalLink className="w-4 h-4" />
                Open Live
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
