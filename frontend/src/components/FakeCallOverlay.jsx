import React, { useEffect, useState } from 'react';
import { Phone, PhoneOff, Volume2 } from 'lucide-react';
import {
  speakFakeMomVoice,
  startFakeCallRingtone,
  stopFakeCallRingtone,
  stopSpeechVoice,
} from '../lib/audio';

export default function FakeCallOverlay({ isOpen, onClose }) {
  const [accepted, setAccepted] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      stopFakeCallRingtone();
      stopSpeechVoice();
      setAccepted(false);
      setSeconds(0);
      return undefined;
    }
    startFakeCallRingtone();
    return () => {
      stopFakeCallRingtone();
      stopSpeechVoice();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !accepted) return undefined;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isOpen, accepted]);

  if (!isOpen) return null;

  const handleAccept = () => {
    stopFakeCallRingtone();
    setAccepted(true);
    speakFakeMomVoice();
  };

  const handleHangup = () => {
    stopFakeCallRingtone();
    stopSpeechVoice();
    onClose();
  };

  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-[70] flex flex-col justify-between bg-slate-950 text-white px-7 py-14">
      <div className="text-center mt-6">
        <div className="mx-auto mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-coral/20 border-2 border-coral text-3xl font-bold text-coral">
          M
        </div>
        <p className="text-sm uppercase tracking-widest text-slate-400">
          {accepted ? `On Speaker • ${mins}:${secs}` : 'Incoming Mobile Call...'}
        </p>
        <h2 className="mt-2 text-4xl font-bold tracking-tight">Mom ❤️</h2>
        <p className="mt-1 text-sm text-slate-400">+91 98110 29481 • Live Location Shared</p>
      </div>

      {accepted && (
        <div className="mx-auto max-w-xs rounded-2xl bg-white/10 p-4 text-center text-xs text-slate-200 backdrop-blur-md">
          <div className="flex items-center justify-center gap-1.5 font-semibold text-emerald-300 mb-1">
            <Volume2 className="w-4 h-4 animate-pulse" />
            Speakerphone Active
          </div>
          “Hello beta! I am watching your live cab location right now and standing near the main gate with security...”
        </div>
      )}

      <div className="flex items-center justify-around pb-6">
        <button
          onClick={handleHangup}
          className="flex flex-col items-center gap-2"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 shadow-lg hover:bg-red-600 transition">
            <PhoneOff className="w-7 h-7" />
          </span>
          <span className="text-xs text-slate-300">{accepted ? 'End Call' : 'Decline'}</span>
        </button>

        {!accepted && (
          <button
            onClick={handleAccept}
            className="flex flex-col items-center gap-2"
          >
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 shadow-lg animate-bounce hover:bg-emerald-600 transition">
              <Phone className="w-7 h-7" />
            </span>
            <span className="text-xs text-slate-300">Accept</span>
          </button>
        )}
      </div>
    </div>
  );
}
