import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Navigation, ShieldCheck, Video } from 'lucide-react';
import DualMap from '../components/DualMap';
import { apiFetch, getSocket } from '../lib/api';
import { useWeeO } from '../context/WeeOContext';

export default function GuardianTrackPage() {
  const { offlineMode } = useWeeO();
  const { rideId } = useParams();
  const [ride, setRide] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    apiFetch(`/api/rides/${rideId}`)
      .then((res) => {
        if (mounted) setRide(res.ride);
      })
      .catch((err) => {
        if (mounted) setError(err.message || 'Ride not found');
      });

    const socket = getSocket();
    const onTelemetry = (tel) => {
      if (tel.ride_id !== rideId) return;
      setRide((prev) =>
        prev
          ? {
              ...prev,
              status: tel.status,
              current_lat: tel.current_lat,
              current_lng: tel.current_lng,
              safety_score: tel.safety_score,
              deviation_meters: tel.deviation_meters,
              telemetry_json: { ...(prev.telemetry_json || {}), ...tel },
            }
          : prev
      );
    };
    const onUpdated = ({ ride: updated }) => {
      if (updated?.id === rideId) setRide(updated);
    };

    socket.on('ride:telemetry', onTelemetry);
    socket.on('ride:updated', onUpdated);
    return () => {
      mounted = false;
      socket.off('ride:telemetry', onTelemetry);
      socket.off('ride:updated', onUpdated);
    };
  }, [rideId]);

  if (error) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6 text-center">
        <h2 className="text-lg font-black text-black">Guardian Link Ended</h2>
        <p className="mt-1 text-xs text-zinc-500">{error}</p>
        <Link to="/" className="mt-4 rounded-2xl bg-black px-5 py-3 text-xs font-black text-lime">
          Open WeeO RIDE
        </Link>
      </div>
    );
  }

  if (!ride) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-sm font-bold text-zinc-500">
        Connecting to SafePulse Guardian Stream...
      </div>
    );
  }

  const drv = ride.driver || {};
  const tel = ride.telemetry_json || {};

  return (
    <div className="min-h-screen bg-[#F3F3F3] p-4">
      <div className="mx-auto max-w-lg space-y-3">
        <div className="flex items-center justify-between rounded-2xl bg-black text-white px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-lime text-black font-black">
              W
            </span>
            <div>
              <h1 className="text-sm font-black">WeeO Live Guardian Watch</h1>
              <p className="text-[11px] text-zinc-400">
                {ride.rider_name} • {ride.id}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-black ${
              (ride.safety_score ?? 99) >= 80
                ? 'bg-lime text-black'
                : 'bg-sos text-white'
            }`}
          >
            SafePulse {ride.safety_score ?? 99}%
          </span>
        </div>

        <div className="h-[360px] w-full overflow-hidden rounded-3xl bg-white shadow-soft">
          <DualMap
            pickup={{ lat: ride.pickup_lat, lng: ride.pickup_lng, name: ride.pickup_name }}
            dropoff={{ lat: ride.drop_lat, lng: ride.drop_lng, name: ride.drop_name }}
            drivers={[]}
            womenOnly={Boolean(ride.women_only)}
            offlineMode={offlineMode}
            activeRide={ride}
          />
        </div>

        <div className="rounded-3xl bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-black text-black">{drv.name}</h3>
                {Boolean(drv.verified_female) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-lime px-2 py-0.5 text-[10px] font-black text-black">
                    <ShieldCheck className="w-3 h-3" />
                    Women-Only
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-600 mt-0.5">
                {drv.vehicle_model} • <strong className="font-mono text-black">{drv.plate_number}</strong> • Trust {drv.trust_score || 96}/100
              </p>
            </div>

            <div className="text-right space-y-1">
              {ride.face_verified ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-lime px-2 py-1 text-[10.5px] font-black text-black">
                  <CheckCircle2 className="w-3 h-3" />
                  Face {ride.face_confidence}%
                </span>
              ) : (
                <span className="inline-block rounded-lg bg-[#F3F3F3] px-2 py-1 text-[10.5px] font-bold text-zinc-600">
                  Face Pending
                </span>
              )}
              <div className="text-[10.5px] font-bold text-zinc-600 flex items-center justify-end gap-1">
                <KeyRound className="w-3 h-3" />
                PIN {ride.pin_verified ? 'Verified ✓' : 'Pending'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#F3F3F3] p-3 text-center text-xs">
            <div>
              <div className="text-[10px] font-bold text-zinc-500">ETA</div>
              <div className="font-black text-black">
                {tel.eta_remaining_min ?? Math.round(ride.duration_min)} min
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-zinc-500">Speed</div>
              <div className="font-black text-black">{tel.speed_kmh || 0} km/h</div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-zinc-500">Offset</div>
              <div
                className={`font-black ${
                  (ride.deviation_meters || 0) > 150 ? 'text-sos' : 'text-black'
                }`}
              >
                {Math.round(ride.deviation_meters || 0)}m
              </div>
            </div>
          </div>

          <div className="text-[11px] text-zinc-500 flex items-center justify-between pt-1">
            <span className="flex items-center gap-1 truncate">
              <Navigation className="w-3.5 h-3.5 text-black shrink-0" />
              Drop: <strong className="text-black truncate">{ride.drop_name}</strong>
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-emerald-700 shrink-0 ml-2">
              <Video className="w-3.5 h-3.5" />
              In-Car Cam RAM Guard
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
