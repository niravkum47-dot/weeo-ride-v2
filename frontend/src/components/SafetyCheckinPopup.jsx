import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useWeeO } from '../context/WeeOContext';

export default function SafetyCheckinPopup() {
  const { safetyCheckin, setSafetyCheckin, triggerDirectSOS } = useWeeO();
  const [countdown, setCountdown] = useState(10);
  const [escalated, setEscalated] = useState(false);

  useEffect(() => {
    if (!safetyCheckin) {
      setCountdown(10);
      setEscalated(false);
      return undefined;
    }
    setCountdown(safetyCheckin.countdown_seconds || 10);
    setEscalated(false);

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [safetyCheckin]);

  // Auto-escalate to Admin Command Center SOS when 10-second countdown reaches 0!
  useEffect(() => {
    if (safetyCheckin && countdown === 0 && !escalated) {
      setEscalated(true);
      triggerDirectSOS(
        `AI Route Deviation Auto-Escalation (${Math.round(safetyCheckin.deviation_meters || 180)}m off-route, 10s no response)`
      ).catch(() => {});
    }
  }, [countdown, safetyCheckin, escalated, triggerDirectSOS]);

  if (!safetyCheckin) return null;

  const handleConfirmSafe = async () => {
    try {
      await apiFetch('/api/safety/checkin-ack', {
        method: 'POST',
        body: JSON.stringify({ ride_id: safetyCheckin.ride_id, safe: true }),
      });
    } catch {
      // ignore
    }
    setSafetyCheckin(null);
  };

  const handleEscalateNow = async () => {
    setEscalated(true);
    await triggerDirectSOS(
      `Rider Escalated from Route Deviation Check-in (${Math.round(safetyCheckin.deviation_meters || 180)}m off-route)`
    ).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-float border-2 border-coral">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-coral-soft px-3 py-1 text-xs font-bold text-coral">
            <AlertTriangle className="w-4 h-4" />
            SafePulse Local AI Alert
          </span>
          <span className="text-xs font-bold text-slate-500">
            Score: {safetyCheckin.safety_score}%
          </span>
        </div>

        <h3 className="mt-3 text-xl font-extrabold text-slate-900">
          Are you safe, Priya?
        </h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
          {safetyCheckin.reasoning ||
            `Your cab deviated ${Math.round(safetyCheckin.deviation_meters)}m off the verified Electric Blue corridor.`}
        </p>

        {!escalated ? (
          <>
            <div className="my-4 flex items-center justify-center">
              <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full bg-coral-soft border-4 border-coral text-coral">
                <span className="text-2xl font-extrabold">{countdown}s</span>
                <span className="text-[9px] font-semibold uppercase">Auto-SOS</span>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                onClick={handleConfirmSafe}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                I’m Safe — Dismiss Alert
              </button>
              <button
                onClick={handleEscalateNow}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-coral py-3 text-sm font-bold text-white hover:bg-coral-hover transition"
              >
                <ShieldAlert className="w-4 h-4" />
                Send Priority SOS Now
              </button>
            </div>
          </>
        ) : (
          <div className="mt-4 rounded-2xl bg-coral-soft p-4 text-center">
            <p className="text-sm font-bold text-coral">
              Priority SOS + Live GPS + Snapshot Dispatched!
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Admin Command Center & Emergency Guardians are tracking your vehicle in real time.
            </p>
            <button
              onClick={() => setSafetyCheckin(null)}
              className="mt-3 rounded-xl bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-xs"
            >
              Close Popup
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
