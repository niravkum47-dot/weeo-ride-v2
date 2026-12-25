import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  Copy,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

const QUICK_PROMPTS = [
  {
    label: 'SOS Triage (JSON)',
    json: true,
    text: 'Triage this WeeO safety event and return JSON only:\nType: OFF_APP_POACHING_ALERT\nDetails: Women-Shield ride cancelled; 2-min in-car camera detected 2 people inside BR 01 PW 4821 near Boring Road Crossing.',
  },
  {
    label: 'Head-Turn Grace (JSON)',
    json: true,
    text: 'Triage this WeeO safety event and return JSON only:\nType: HEAD_TURN_TRANSIENT\nDetails: Face mismatch lasted 3 seconds while driver turned head near Gandhi Maidan; matched green at second 4.',
  },
  {
    label: 'SafePulse Score (JSON)',
    json: true,
    text: 'Score this active ride telemetry near Patna Junction and return JSON only: deviation_m=240, stopped_s=75, speed_kmh=12, is_night=True, face_verified=True, women_only=True.',
  },
  {
    label: 'Post-Ride >100m',
    json: false,
    text: 'What happens if a passenger stays inside the car after a ride finishes and the car moves more than 100 meters?',
  },
  {
    label: 'Bike Camera Policy',
    json: false,
    text: 'Does a Bike ride have an in-car camera and how many passengers can sit on it?',
  },
  {
    label: 'Hinglish Distress',
    json: false,
    text: 'Bhaiya ride cancel karne bol rahe hain, kya karoon?',
  },
  {
    label: 'Fair Fare (JSON)',
    json: true,
    text: 'Explain this WeeO RIDE Auto fare clearly for a rider (JSON only): distance_km=5.0, duration_min=14, is_night=False, demand_spike=True.',
  },
  {
    label: 'NCRB & Patna Data',
    json: false,
    text: 'What real NCRB and World Bank data proves WeeO RIDE is needed in India and Patna?',
  },
];

function formatMaybeJson(text) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export default function ChatbotTestPage() {
  const [sessionId] = useState(() => {
    const existing = localStorage.getItem('weeo_chat_session_id');
    if (existing) return existing;
    const id = `sess_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('weeo_chat_session_id', id);
    return id;
  });
  const [models, setModels] = useState(['weeo-qwen3:4b', 'qwen3:4b']);
  const [selectedModel, setSelectedModel] = useState('weeo-qwen3:4b');
  const [ollamaOnline, setOllamaOnline] = useState(true);
  const [jsonMode, setJsonMode] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am WeeO AI (weeo-qwen3:4b) with persistent chat memory. Ask me anything in English or Hinglish, or toggle JSON Mode to test SOS triage, SafePulse scoring, fair-fare math, and tool calls.',
      model: 'weeo-qwen3:4b',
      latency_ms: null,
      valid_json: false,
      source: 'system',
    },
  ]);

  const bottomRef = useRef(null);

  useEffect(() => {
    apiFetch('/api/chatbot/models')
      .then((res) => {
        setOllamaOnline(Boolean(res.online));
        if (Array.isArray(res.models) && res.models.length > 0) {
          setModels(res.models);
          if (res.models.includes('weeo-qwen3:4b')) {
            setSelectedModel('weeo-qwen3:4b');
          } else {
            setSelectedModel(res.models[0]);
          }
        }
      })
      .catch(() => setOllamaOnline(false));

    // Load persisted SQLite chat memory for this browser session
    apiFetch(`/api/chatbot/history?session_id=${encodeURIComponent(sessionId)}`)
      .then((res) => {
        if (Array.isArray(res.messages) && res.messages.length > 0) {
          setMessages(
            res.messages.map((m) => ({
              id: `db_${m.id}`,
              role: m.role,
              content: m.content,
              model: m.model || 'weeo-qwen3:4b',
              latency_ms: m.latency_ms,
              valid_json: Boolean(m.valid_json),
              source: 'memory',
            }))
          );
        }
      })
      .catch(() => {});
  }, [sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  const sendMessage = async (overrideText = null, overrideJson = null) => {
    const text = (overrideText !== null ? overrideText : input).trim();
    if (!text || busy) return;
    const useJson = overrideJson !== null ? overrideJson : jsonMode;

    const userEntry = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      json_mode: useJson,
    };
    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userEntry];
    setMessages((prev) => [...prev, userEntry]);
    if (overrideText === null) setInput('');
    setBusy(true);

    try {
      const apiMessages = nextHistory.map((m) => ({ role: m.role, content: m.content }));
      const res = await apiFetch('/api/chatbot/test', {
        method: 'POST',
        body: JSON.stringify({
          session_id: sessionId,
          model: selectedModel,
          json_mode: useJson,
          message: text,
          messages: apiMessages,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.reply || '',
          model: res.model || selectedModel,
          latency_ms: res.latency_ms,
          valid_json: Boolean(res.valid_json),
          source: res.source || 'ollama_local',
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `Error: ${err.message || 'Could not reach backend /api/chatbot/test.'}`,
          model: 'error',
          latency_ms: null,
          valid_json: false,
          source: 'error',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (id, txt) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleClear = async () => {
    try {
      await apiFetch(`/api/chatbot/history?session_id=${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore
    }
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: `Memory cleared. Ready to test ${selectedModel}!`,
        model: selectedModel,
        latency_ms: null,
        valid_json: false,
        source: 'system',
      },
    ]);
  };

  const memoryCount = messages.filter((m) => m.id !== 'welcome').length;

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-black/95 backdrop-blur-md">
        <div className="mx-auto max-w-4xl px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="rounded-xl bg-zinc-900 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-lime transition"
              title="Back to Rider App"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-lime text-black font-black">
              <Bot className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-black tracking-tight truncate">
                WeeO AI <span className="text-lime">Chatbot Lab</span>
              </h1>
              <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ollamaOnline ? 'bg-lime animate-pulse' : 'bg-sos'
                  }`}
                />
                <span>
                  {ollamaOnline ? 'Local Ollama Connected' : 'Fallback Mode (Ollama Offline)'} • Memory ON ({memoryCount})
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="rounded-xl bg-zinc-900 border border-zinc-700 px-2.5 py-1.5 text-xs font-extrabold text-lime focus:outline-none focus:border-lime"
            >
              {models.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setJsonMode((j) => !j)}
              className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-black transition border ${
                jsonMode
                  ? 'bg-lime text-black border-lime'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:border-lime'
              }`}
              title="Force structured JSON output"
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>

            <button
              type="button"
              onClick={handleClear}
              className="rounded-xl bg-zinc-900 border border-zinc-700 p-1.5 text-zinc-300 hover:text-white hover:border-zinc-500"
              title="Clear Chat"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Chat Container */}
      <main className="mx-auto w-full max-w-4xl flex-1 flex flex-col px-4 py-4 gap-3 overflow-hidden">
        {/* Quick Test Prompt Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 shrink-0">
          <span className="inline-flex items-center gap-1 text-[10.5px] font-black uppercase text-zinc-500 shrink-0 mr-1">
            <Sparkles className="w-3.5 h-3.5 text-lime" />
            Quick Tests:
          </span>
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp.label}
              type="button"
              disabled={busy}
              onClick={() => {
                setJsonMode(qp.json);
                sendMessage(qp.text, qp.json);
              }}
              className="shrink-0 rounded-full bg-zinc-900 border border-zinc-700 hover:border-lime hover:text-lime px-3 py-1.5 text-[11px] font-bold text-zinc-200 transition disabled:opacity-50"
            >
              {qp.label}
            </button>
          ))}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto space-y-3 pr-1 pb-2 min-h-[380px]">
          {messages.map((m) => {
            const isUser = m.role === 'user';
            const displayTxt = m.valid_json ? formatMaybeJson(m.content) : m.content;
            return (
              <div
                key={m.id}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                    isUser
                      ? 'bg-lime text-black font-semibold'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-100'
                  }`}
                >
                  {m.valid_json ? (
                    <pre className="whitespace-pre-wrap font-mono text-xs text-lime overflow-x-auto">
                      {displayTxt}
                    </pre>
                  ) : (
                    <div className="whitespace-pre-wrap leading-relaxed">{displayTxt}</div>
                  )}

                  {!isUser && m.id !== 'welcome' && (
                    <div className="mt-2 pt-2 border-t border-zinc-800 flex items-center justify-between gap-3 text-[10.5px] text-zinc-400">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 font-bold text-lime">
                          <ShieldCheck className="w-3 h-3" />
                          {m.model}
                        </span>
                        {m.latency_ms != null && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-zinc-800 px-1.5 py-0.5 font-mono">
                            <Zap className="w-3 h-3 text-lime" />
                            {(m.latency_ms / 1000).toFixed(2)}s
                          </span>
                        )}
                        {m.valid_json && (
                          <span className="rounded bg-lime/20 text-lime px-1.5 py-0.5 font-black">
                            VALID JSON ✓
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(m.id, displayTxt)}
                        className="inline-flex items-center gap-1 hover:text-white"
                      >
                        {copiedId === m.id ? (
                          <Check className="w-3 h-3 text-lime" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedId === m.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {busy && (
            <div className="flex justify-start">
              <div className="rounded-2xl bg-zinc-900 border border-zinc-800 px-4 py-3 text-xs font-bold text-lime animate-pulse">
                Thinking with {selectedModel} ({jsonMode ? 'JSON mode' : 'chat mode'})…
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="shrink-0 flex items-center gap-2 rounded-2xl bg-zinc-900 border border-zinc-700 p-2 focus-within:border-lime transition"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              jsonMode
                ? 'Ask for structured JSON (triage, telemetry, fare, tool call)…'
                : 'Ask WeeO AI in English or Hinglish…'
            }
            className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-lime px-4 py-2.5 text-xs font-black text-black hover:brightness-95 disabled:opacity-45 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </main>
    </div>
  );
}
