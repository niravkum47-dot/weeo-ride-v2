import React, { useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Lock,
  MapPin,
  Mic,
  ShieldCheck,
  X,
} from 'lucide-react';

export default function PrivacySafetyModal({ isOpen, onClose }) {
  const [consents, setConsents] = useState(() => {
    try {
      return (
        JSON.parse(localStorage.getItem('weeo_privacy_consents')) || {
          camera: true,
          mic: true,
          location: true,
        }
      );
    } catch {
      return { camera: true, mic: true, location: true };
    }
  });

  if (!isOpen) return null;

  const toggleConsent = async (key) => {
    const next = { ...consents, [key]: !consents[key] };
    setConsents(next);
    localStorage.setItem('weeo_privacy_consents', JSON.stringify(next));

    if (next[key]) {
      try {
        if (key === 'camera' && navigator.mediaDevices?.getUserMedia) {
          const s = await navigator.mediaDevices.getUserMedia({ video: true });
          s.getTracks().forEach((t) => t.stop());
        } else if (key === 'mic' && navigator.mediaDevices?.getUserMedia) {
          const s = await navigator.mediaDevices.getUserMedia({ audio: true });
          s.getTracks().forEach((t) => t.stop());
        } else if (key === 'location' && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(() => {}, () => {});
        }
      } catch {
        // user can adjust in browser bar
      }
    }
  };

  const pillars = [
    {
      icon: Cpu,
      title: '100% Local Edge-Node AI (Zero Cloud Upload)',
      desc: 'All facial recognition (OpenCV SFace), document OCR (PaddleOCR-ONNX), voice recognition (Vosk), and route monitoring execute locally on the laptop RTX 3050 GPU (<4.5GB VRAM). No raw passenger video or audio is ever sent to third-party clouds.',
    },
    {
      icon: Camera,
      title: 'In-Car Safety Camera: Volatile RAM Only',
      desc: 'During normal rides, the dashboard camera never records or saves continuous video—frames are checked in volatile RAM and discarded immediately. A 3–5 frame burst is saved ONLY when SOS/Stealth SOS triggers or a wrong driver is detected.',
    },
    {
      icon: Lock,
      title: 'AES-256 Encryption & Immutable Audit Log',
      desc: 'Biometric embeddings and SOS snapshots are AES-256 encrypted at rest. Every single admin view or verification event is permanently recorded in a SHA-256 hash-chained audit trail.',
    },
    {
      icon: Clock,
      title: '7-Day Auto-Delete Retention Policy',
      desc: 'Encrypted SOS snapshots automatically purge after 7 days unless an incident is officially flagged for investigation.',
    },
  ];

  return (
    <div className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-3">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-float max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lime px-3 py-1 text-xs font-extrabold text-black">
              <ShieldCheck className="w-3.5 h-3.5" />
              Zero-Cloud Edge Privacy Guarantees
            </span>
            <h2 className="mt-2 text-xl font-black tracking-tight text-black">
              Privacy, Consent & Data Protection
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-full bg-[#F3F3F3] p-2 text-black hover:bg-zinc-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {pillars.map((p) => {
            const Icon = p.icon;
            return (
              <div key={p.title} className="rounded-2xl bg-[#F3F3F3] p-3.5 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black text-lime">
                  <Icon className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-extrabold text-black">{p.title}</h4>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-600">{p.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Permissions Consent Flow */}
        <div className="mt-4 rounded-2xl border border-zinc-200 p-4 space-y-2.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-zinc-500">
            Device Permissions & Explicit Consent
          </div>

          {[
            {
              key: 'location',
              icon: MapPin,
              label: 'Live GPS Location',
              note: 'Used for real-time pickup, route deviation check & Guardian Link',
            },
            {
              key: 'camera',
              icon: Camera,
              label: 'Camera (Biometrics & SOS Burst Only)',
              note: 'Never records continuously; active only on verification or SOS',
            },
            {
              key: 'mic',
              icon: Mic,
              label: 'Microphone (Offline Code-Phrase SOS)',
              note: 'Processed locally via Offline Vosk STT; zero cloud recording',
            },
          ].map((item) => {
            const Icon = item.icon;
            const enabled = consents[item.key];
            return (
              <div key={item.key} className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 text-black shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-black">{item.label}</div>
                    <div className="text-[10.5px] text-zinc-500">{item.note}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleConsent(item.key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-extrabold transition ${
                    enabled ? 'bg-lime text-black' : 'bg-[#F3F3F3] text-zinc-500'
                  }`}
                >
                  {enabled ? 'Allowed ✓' : 'Off'}
                </button>
              </div>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="mt-5 w-full rounded-2xl bg-black py-3.5 text-sm font-extrabold text-white hover:bg-zinc-900 transition flex items-center justify-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-lime" />
          Accept & Continue
        </button>
      </div>
    </div>
  );
}
