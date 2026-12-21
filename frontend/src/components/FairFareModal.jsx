import React from 'react';
import { CheckCircle2, Moon, ShieldCheck, Sparkles, TrendingDown, X } from 'lucide-react';

export default function FairFareModal({ fare, onClose }) {
  if (!fare) return null;
  const comp = fare.comparison || {};

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-3">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-float">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              Zero-Surge Open-Formula Audit
            </span>
            <h3 className="mt-2 text-xl font-black tracking-tight text-black">
              Why {fare.display_name} is ₹{fare.total_fare}
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              100% auditable pricing • ₹0 late-night or rain surge
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-full bg-[#F3F3F3] p-2 text-black hover:bg-zinc-200 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-[#F3F3F3] p-4 space-y-2.5 text-sm">
          <div className="flex justify-between text-zinc-700">
            <span>Base Fare</span>
            <span className="font-bold text-black">₹{fare.base_fare}</span>
          </div>
          <div className="flex justify-between text-zinc-700">
            <span>
              Distance ({fare.distance_km} km × ₹{fare.fuel_rate_per_km}/km)
            </span>
            <span className="font-bold text-black">₹{fare.distance_cost}</span>
          </div>
          <div className="flex justify-between text-zinc-700">
            <span>
              Fair Time ({fare.duration_min} min × ₹{fare.time_rate_per_min}/min)
            </span>
            <span className="font-bold text-black">₹{fare.duration_cost}</span>
          </div>

          {fare.is_night && (
            <div className="flex justify-between text-black font-semibold pt-1 border-t border-zinc-300/70">
              <span className="flex items-center gap-1.5">
                <Moon className="w-3.5 h-3.5" />
                Fixed Night Chauffeur Bonus (100% to driver)
              </span>
              <span className="font-black">+₹{fare.night_driver_bonus}</span>
            </div>
          )}

          <div className="flex justify-between font-bold text-black">
            <span>Platform Surge Multiplier</span>
            <span className="rounded-md bg-lime px-2 py-0.5 text-xs font-black text-black">
              ₹0 (1.0×)
            </span>
          </div>

          <div className="pt-2.5 border-t border-zinc-300 flex items-center justify-between">
            <span className="font-black text-black">Total Fair Price</span>
            <span className="text-2xl font-black text-black">₹{fare.total_fare}</span>
          </div>
        </div>

        {/* Chauffeur 95% Payout Bar */}
        <div className="mt-4 rounded-2xl border border-zinc-200 bg-white p-3.5">
          <div className="flex items-center justify-between text-xs font-extrabold text-black mb-2">
            <span>Chauffeur Direct Payout ({fare.driver_share_pct}%)</span>
            <span>₹{fare.driver_payout} to Chauffeur</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#F3F3F3] overflow-hidden flex">
            <div
              className="bg-lime h-full"
              style={{ width: `${Math.min(97, fare.driver_share_pct)}%` }}
            />
            <div className="bg-black h-full flex-1" />
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-zinc-500">
            <span>{fare.platform_fee_label}: ₹{fare.platform_fee}</span>
            <span>0% Surge Cut</span>
          </div>
        </div>

        {/* Side-by-side comparison */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-lime/25 border-2 border-lime p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-black">
              <CheckCircle2 className="w-4 h-4" />
              WeeO Fair Fare
            </div>
            <div className="mt-1 text-2xl font-black text-black">₹{fare.total_fare}</div>
            <div className="mt-0.5 text-[11px] font-semibold text-zinc-700">
              ₹0 Surge Guarantee
            </div>
          </div>

          <div className="rounded-2xl bg-[#F3F3F3] border border-zinc-200 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-sos">
              <TrendingDown className="w-4 h-4" />
              Surge Aggregator
            </div>
            <div className="mt-1 text-2xl font-black text-zinc-400 line-through">
              ₹{comp.aggregator_estimated_fare}
            </div>
            <div className="mt-0.5 text-[11px] text-sos font-bold">
              {comp.aggregator_surge_multiplier}× Dynamic Surge
            </div>
          </div>
        </div>

        {comp.rider_saves_inr > 0 && (
          <div className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-lime py-2 px-3 text-xs font-extrabold text-black">
            <Sparkles className="w-3.5 h-3.5" />
            You save ₹{comp.rider_saves_inr} — and your chauffeur keeps 95%!
          </div>
        )}

        <button
          onClick={onClose}
          className="mt-4 w-full rounded-2xl bg-black py-3.5 text-sm font-extrabold text-white hover:bg-zinc-900 transition"
        >
          Done
        </button>
      </div>
    </div>
  );
}
