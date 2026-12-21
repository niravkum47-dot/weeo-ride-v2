import React, { useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, ShieldCheck, Sparkles, WifiOff, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { captureSilentFrontSnapshot } from '../lib/camera';
import { recordOfflineWavBase64 } from '../lib/offlineEngine';
import { useWeeO } from '../context/WeeOContext';

export default function SafetyCoPilotDrawer({ isOpen, onClose, currentFare }) {
  const { activeRide, pickup, stealthCodePhrase, offlineMode, triggerStealthSOS } = useWeeO();
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Hi Priya! I’m powered by WeeO’s locally trained SafePulse Neural Model + Offline Indian-English Voice STT. Ask about your Zero-Surge fare or speak hands-free—even with zero Wi-Fi!',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceModeNote, setVoiceModeNote] = useState('');
  const recognitionRef = useRef(null);

  if (!isOpen) return null;

  const sendMessage = async (rawText) => {
    const text = (rawText ?? input).trim();
    if (!text || sending) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setSending(true);

    const lower = text.toLowerCase();
    const maybeStealth =
      lower.includes('medical') ||
      lower.includes('pharmacy') ||
      lower.includes('chemist') ||
      lower.includes(stealthCodePhrase.slice(0, 10)) ||
      lower.includes('help') ||
      lower.includes('galat') ||
      lower.includes('unsafe');

    try {
      const snap = maybeStealth ? await captureSilentFrontSnapshot(1100) : null;
      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          ride_id: activeRide?.id || null,
          lat: activeRide?.current_lat || pickup.lat,
          lng: activeRide?.current_lng || pickup.lng,
          snapshot_b64: snap,
          fare_context: activeRide?.fare_breakdown || currentFare || null,
        }),
      });
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch {
      // Standalone Device-Offline Fallback (Even if disconnected from laptop hotspot!)
      if (maybeStealth) {
        triggerStealthSOS('Standalone Offline Code-Phrase Trigger', text);
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: 'Sure! There is an Apollo 24×7 Pharmacy 550m ahead along this avenue—tap anytime to add a quick 2-minute stop.',
          },
        ]);
      } else {
        const fb = activeRide?.fare_breakdown || currentFare;
        const offlineReply = fb
          ? `Offline Audit: Your ₹${fb.total_fare} fare uses WeeO's Open Formula (${fb.formula_expression}) with ₹0 surge and ₹${fb.driver_payout} (${fb.driver_share_pct}%) paid directly to your chauffeur.`
          : 'SafePulse Offline Neural Mode is active on your device with ₹0 dynamic surge and 100% local privacy.';
        setMessages((prev) => [...prev, { role: 'assistant', text: offlineReply }]);
      }
    } finally {
      setSending(false);
    }
  };

  // Offline Vosk 16kHz WAV Capture & Local Transcription
  const runOfflineVoskCapture = async () => {
    setListening(true);
    setVoiceModeNote('Recording 3.4s for Local Offline Vosk STT...');
    try {
      const wavB64 = await recordOfflineWavBase64(3400);
      setListening(false);
      setSending(true);
      setVoiceModeNote('Transcribing locally on laptop (Zero Wi-Fi)...');
      const snap = await captureSilentFrontSnapshot(900);
      const res = await apiFetch('/api/ai/voice-offline', {
        method: 'POST',
        body: JSON.stringify({
          wav_b64: wavB64,
          ride_id: activeRide?.id || null,
          lat: activeRide?.current_lat || pickup.lat,
          lng: activeRide?.current_lng || pickup.lng,
          snapshot_b64: snap,
          fare_context: activeRide?.fare_breakdown || currentFare || null,
        }),
      });
      if (res.transcript) {
        setMessages((prev) => [
          ...prev,
          { role: 'user', text: `🎤 ${res.transcript}` },
          { role: 'assistant', text: res.reply },
        ]);
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Offline Mic Notice: ${err.message || 'Tap a quick chip below or allow microphone access over HTTPS/localhost.'}`,
        },
      ]);
    } finally {
      setListening(false);
      setSending(false);
      setVoiceModeNote('');
    }
  };

  const toggleVoiceInput = () => {
    // Whenever Offline Mode is toggled ON (or browser has no internet), go straight to Local Offline Vosk WAV STT!
    if (offlineMode || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      if (!listening) runOfflineVoskCapture();
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      runOfflineVoskCapture();
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
      setVoiceModeNote('Listening...');
    };
    rec.onend = () => {
      setListening(false);
      setVoiceModeNote('');
    };
    rec.onerror = (ev) => {
      setListening(false);
      setVoiceModeNote('');
      // Automatic fallback: if Chrome Web Speech fails due to no Wi-Fi ('network'), immediately switch to Offline Vosk STT!
      if (ev?.error === 'network' || ev?.error === 'service-not-allowed') {
        runOfflineVoskCapture();
      }
    };
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) sendMessage(transcript);
    };

    recognitionRef.current = rec;
    rec.start();
  };

  const quickPrompts = [
    'Why is there ₹0 surge tonight?',
    'Does WeeO work offline without Wi-Fi?',
    'Can we stop at the medical store?',
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-3">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-float flex flex-col max-h-[82vh]">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-electric-soft text-electric">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                SafePulse Trained Neural Assistant
              </h3>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                {offlineMode ? (
                  <>
                    <WifiOff className="w-3 h-3 text-emerald-600" />
                    100% Offline Neural MLP + Local Vosk Voice
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    Trained Local Neural MLP • Offline Voice Ready
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-3.5 space-y-2.5 min-h-[210px]">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-electric text-white rounded-br-sm'
                    : 'bg-[#FAF7F2] text-slate-800 rounded-bl-sm'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {(sending || voiceModeNote) && (
            <div className="text-[11px] text-electric font-semibold flex items-center gap-1.5 pl-1">
              <Sparkles className="w-3.5 h-3.5 animate-spin" />
              {voiceModeNote || 'Running trained neural inference locally...'}
            </div>
          )}
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-2.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => sendMessage(qp)}
              className="shrink-0 rounded-full bg-[#FAF7F2] hover:bg-electric-soft hover:text-electric px-3 py-1.5 text-[11px] font-medium text-slate-600 transition"
            >
              {qp}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2 pt-1"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition ${
              listening
                ? 'bg-coral text-white animate-pulse'
                : 'bg-[#FAF7F2] text-slate-700 hover:bg-slate-200/70'
            }`}
            title="Speak to Offline Vosk + Trained Neural AI"
          >
            {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? 'Speak now (3.4s offline capture)...'
                : 'Ask fare/safety or speak code phrase...'
            }
            className="flex-1 rounded-2xl border border-slate-200 bg-[#FAF7F2] px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-electric focus:bg-white focus:outline-none"
          />

          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-coral text-white shadow-xs hover:bg-coral-hover disabled:opacity-45 transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
