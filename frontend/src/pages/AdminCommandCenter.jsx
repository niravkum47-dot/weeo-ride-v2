import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  BookmarkCheck,
  Bot,
  Camera,
  CheckCircle2,
  Cpu,
  Eye,
  FileCheck2,
  FileText,
  FlaskConical,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  Lock,
  Moon,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import DualMap from '../components/DualMap';
import FaceScanModal from '../components/FaceScanModal';
import PrivacySafetyModal from '../components/PrivacySafetyModal';
import { apiFetch } from '../lib/api';
import { playAdminSirenPulse } from '../lib/audio';
import { useWeeO } from '../context/WeeOContext';

const ALL_SAFETY_EVENTS = [
  { id: 'route_deviation', label: 'Route Deviation (>185m)' },
  { id: 'unscheduled_stop', label: 'Unscheduled Stop (>18s)' },
  { id: 'speeding', label: 'Speeding (98 km/h)' },
  { id: 'wrong_driver_face', label: 'Wrong Driver Face (In-Car Cam)' },
  { id: 'harsh_braking', label: 'Harsh Braking (-8.4 m/s²)' },
  { id: 'gps_loss', label: 'Toggle GPS Loss' },
  { id: 'phone_offline', label: 'Phone Offline / Zero Wi-Fi' },
  { id: 'stealth_sos', label: 'Stealth SOS + Cabin Burst' },
  { id: 'normal_sos', label: 'Normal SOS + Cabin Burst' },
  { id: 'code_phrase', label: 'Voice Code-Phrase SOS' },
  { id: 'fake_driver_attempt', label: 'Fake Driver DL Mismatch' },
  { id: 'expired_doc', label: 'Expired Licence Upload' },
];

const LIFECYCLE_STAGES = [
  { id: 'request', label: '1. Request' },
  { id: 'driver_assigned', label: '2. Assigned' },
  { id: 'driver_arriving', label: '3. Arriving' },
  { id: 'pin_verify', label: '4. PIN + Face' },
  { id: 'trip_start', label: '5. Start Trip' },
  { id: 'payment', label: '6. Payment' },
  { id: 'rating', label: '7. 5★ Rating' },
  { id: 'trip_end', label: '8. End Trip' },
];

export default function AdminCommandCenter() {
  const {
    socketConnected,
    offlineMode,
    toggleOfflineMode,
    isNightMode,
    simulatedClock,
    pickup,
    liveRiderLocation,
    drivers,
    rates,
    fares,
    activeRide,
    enrolledFaces,
    driverDocuments,
    otpSessions,
    auditLogs,
    autopilotDecisions,
    autopilotConfig,
    payments,
    simScenarios,
    setSimScenarios,
    demoAccounts,
    autoWorldState,
    toggleAutoWorld,
    triggerRandomAutoEvent,
    generateRandomAccount,
    envFlags,
    sosAlerts,
    aiStatus,
    setAiStatus,
    aiLogs,
    simState,
    retrainLocalAI,
    refreshBootstrap,
  } = useWeeO();

  const [navSection, setNavSection] = useState('ops'); // 'ops' | 'sim' | 'autopilot' | 'security' | 'pricing'
  const [aiBusy, setAiBusy] = useState(false);
  const [trainBusy, setTrainBusy] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [genAcctBusy, setGenAcctBusy] = useState(false);
  const [selectedModel, setSelectedModel] = useState('qwen3:4b');
  const [sirenEnabled, setSirenEnabled] = useState(true);
  const [judgeFaceModalOpen, setJudgeFaceModalOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Decrypted In-Car SOS Burst Incident Viewer Modal
  const [incidentViewer, setIncidentViewer] = useState(null);

  // Simulation Lab custom scenario builder
  const [spawnType, setSpawnType] = useState('Mini');
  const [spawnCount, setSpawnCount] = useState(3);
  const [spawnFemale, setSpawnFemale] = useState(true);
  const [customScenName, setCustomScenName] = useState('');
  const [customSteps, setCustomSteps] = useState(['spawn_ride', 'pin_verify', 'start_move', 'stealth_sos']);

  // Autopilot Report, Fraud & Support Drafter
  const [dailyReport, setDailyReport] = useState(null);
  const [fraudFindings, setFraudFindings] = useState(null);
  const [supportQuery, setSupportQuery] = useState('Rider left her handbag in the backseat of DL 01 CW 4821');
  const [supportDraft, setSupportDraft] = useState('');
  const [chainVerifyResult, setChainVerifyResult] = useState(null);

  // Pricing editor
  const [editingRates, setEditingRates] = useState({});
  const [savingRateType, setSavingRateType] = useState('');

  useEffect(() => {
    const map = {};
    rates.forEach((r) => {
      map[r.vehicle_type] = {
        base_fare: r.base_fare,
        fuel_rate_per_km: r.fuel_rate_per_km,
        time_rate_per_min: r.time_rate_per_min,
        night_driver_bonus: r.night_driver_bonus,
      };
    });
    setEditingRates(map);
  }, [rates]);

  const unresolvedAlerts = useMemo(
    () => (sosAlerts || []).filter((a) => !a.resolved),
    [sosAlerts]
  );

  const pendingDocsCount = useMemo(
    () => (driverDocuments || []).filter((d) => d.status === 'pending_review').length,
    [driverDocuments]
  );

  useEffect(() => {
    if (!sirenEnabled || unresolvedAlerts.length === 0) return undefined;
    playAdminSirenPulse();
    const interval = setInterval(() => playAdminSirenPulse(), 1600);
    return () => clearInterval(interval);
  }, [sirenEnabled, unresolvedAlerts.length]);

  const notify = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  // AI Controls
  const handleStartAI = async () => {
    setAiBusy(true);
    notify('Booting Local Ollama (qwen3:4b) + SFace + PaddleOCR on RTX 3050...');
    try {
      const st = await apiFetch('/api/ai/start', {
        method: 'POST',
        body: JSON.stringify({ model: selectedModel }),
      });
      setAiStatus(st);
      await refreshBootstrap();
      notify(
        st.ollama_connected
          ? `Qwen3:4B & Full Edge-AI Online (${((st.gpu?.vram_used_mib || 2800) / 1024).toFixed(2)} GB VRAM)`
          : 'Local Edge-AI Stack Online (<4.5GB RTX 3050 Cap)'
      );
    } catch (err) {
      notify(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const handleStopAI = async () => {
    setAiBusy(true);
    try {
      const st = await apiFetch('/api/ai/stop', { method: 'POST' });
      setAiStatus(st);
    } finally {
      setAiBusy(false);
    }
  };

  const handleRetrainAI = async () => {
    setTrainBusy(true);
    try {
      await retrainLocalAI();
      notify('Local SafePulse Neural Models Retrained!');
    } finally {
      setTrainBusy(false);
    }
  };

  const handleChangeAutopilotMode = async (mode) => {
    await apiFetch('/api/autopilot/config', {
      method: 'POST',
      body: JSON.stringify({ enabled: true, mode }),
    });
    notify(`AI Autopilot switched to ${mode}`);
  };

  // SOS Snapshot Decrypt & Viewer
  const handleOpenIncidentSnapshots = async (alertObj) => {
    try {
      const res = await apiFetch(`/api/safety/sos/${alertObj.id}/snapshots`);
      setIncidentViewer({ ...alertObj, ...res });
    } catch (err) {
      notify(err.message);
    }
  };

  const handleToggleFlagKeep = async (alertId) => {
    const res = await apiFetch(`/api/safety/sos/${alertId}/flag`, { method: 'POST' });
    if (incidentViewer?.id === alertId) {
      setIncidentViewer((prev) => ({ ...prev, flagged_keep: res.flagged_keep }));
    }
  };

  const handleResolveSOS = async (alertId) => {
    await apiFetch(`/api/safety/sos/${alertId}/resolve`, { method: 'POST' });
    if (incidentViewer?.id === alertId) setIncidentViewer(null);
  };

  // Simulation Lab Actions
  const triggerSimEvent = async (eventType) => {
    const res = await apiFetch('/api/sim/event', {
      method: 'POST',
      body: JSON.stringify({ event_type: eventType }),
    });
    notify(res.detail || `Triggered ${eventType}`);
    refreshBootstrap();
  };

  const triggerLifecycle = async (stage) => {
    await apiFetch('/api/sim/lifecycle', {
      method: 'POST',
      body: JSON.stringify({ stage }),
    });
    refreshBootstrap();
  };

  const setSimClock = async (playing, mult) => {
    await apiFetch('/api/sim/clock', {
      method: 'POST',
      body: JSON.stringify({ playing, speed_multiplier: mult }),
    });
  };

  const toggleEnv = async (patch) => {
    await apiFetch('/api/sim/environment', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
    refreshBootstrap();
  };

  const runScenario = async (scenarioId) => {
    const res = await apiFetch('/api/sim/scenario/run', {
      method: 'POST',
      body: JSON.stringify({ scenario_id: scenarioId }),
    });
    notify(`Running Scenario: ${res.name}`);
  };

  const saveCustomScenario = async (e) => {
    e.preventDefault();
    if (!customScenName.trim() || customSteps.length === 0) return;
    const res = await apiFetch('/api/sim/scenario/save', {
      method: 'POST',
      body: JSON.stringify({
        name: customScenName,
        description: `Custom (${customSteps.join(' → ')})`,
        steps: customSteps,
      }),
    });
    if (res.sim_scenarios) setSimScenarios(res.sim_scenarios);
    setCustomScenName('');
    notify('Custom Scenario Saved!');
  };

  const handleResetDemo = async () => {
    await apiFetch('/api/sim/reset', { method: 'POST' });
    refreshBootstrap();
    notify('Demo Reset to Clean Seeded State!');
  };

  const gpu = aiStatus?.gpu || {};
  const vramUsedGb = ((gpu.vram_used_mib || 495) / 1024).toFixed(2);
  const vramTotalGb = ((gpu.vram_total_mib || 6144) / 1024).toFixed(1);
  const vramPct = Math.min(
    100,
    Math.round(((gpu.vram_used_mib || 495) / (gpu.vram_total_mib || 6144)) * 100)
  );
  const lights = aiStatus?.services_lights || {
    ollama: aiStatus?.ollama_connected,
    face_engine: true,
    ocr_anpr: true,
    voice_stt: true,
    autopilot: true,
  };

  return (
    <div className="min-h-screen bg-[#F3F3F3] text-black flex">
      {/* =================================================================
          PURE BLACK UBER × OLA DESKTOP LEFT SIDEBAR
         ================================================================= */}
      <aside className="w-64 shrink-0 bg-black text-white flex flex-col justify-between p-4 sticky top-0 h-screen">
        <div>
          <div className="flex items-center gap-3 px-2 py-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-lime text-black font-black text-lg">
              W
            </div>
            <div>
              <div className="text-sm font-black tracking-tight">WeeO COMMAND</div>
              <div className="text-[10.5px] text-zinc-400">V2 Edge-AI Control</div>
            </div>
          </div>

          <nav className="mt-6 space-y-1.5">
            {[
              {
                id: 'ops',
                label: 'Live Ops & SOS Cam',
                icon: LayoutDashboard,
                badge: unresolvedAlerts.length || null,
                badgeRed: true,
              },
              {
                id: 'sim',
                label: 'Simulation Lab',
                icon: FlaskConical,
                badge: 'Lab',
              },
              {
                id: 'autopilot',
                label: 'AI Autopilot',
                icon: Bot,
                badge: autopilotConfig.mode,
              },
              {
                id: 'security',
                label: 'OCR, OTP & Audit',
                icon: ShieldCheck,
                badge: pendingDocsCount || null,
                badgeRed: true,
              },
              {
                id: 'pricing',
                label: 'Fair Pricing & Fleet',
                icon: IndianRupee,
              },
            ].map((item) => {
              const Icon = item.icon;
              const active = navSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNavSection(item.id)}
                  className={`w-full flex items-center justify-between rounded-xl px-3.5 py-3 text-xs font-extrabold transition ${
                    active
                      ? 'bg-lime text-black'
                      : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${
                        item.badgeRed
                          ? 'bg-sos text-white'
                          : active
                          ? 'bg-black text-lime'
                          : 'bg-zinc-800 text-lime'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Sidebar Links & Hardware Budget */}
        <div className="space-y-2.5 border-t border-zinc-800 pt-4 text-xs">
          <div className="rounded-xl bg-zinc-900 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-zinc-300">
              <span>RTX 3050 VRAM</span>
              <span className="text-lime">
                {vramUsedGb} / {vramTotalGb} GB
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
              <div className="h-full bg-lime" style={{ width: `${vramPct}%` }} />
            </div>
            <div className="mt-1 text-[10px] text-zinc-400">
              Strict &lt;4.5 GB Edge Cap • {gpu.temperature_c ?? 43}°C
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Link
              to="/"
              target="_blank"
              className="flex items-center justify-center gap-1 rounded-xl bg-zinc-900 py-2 text-[11px] font-bold text-white hover:bg-zinc-800"
            >
              <Smartphone className="w-3.5 h-3.5 text-lime" />
              Rider (/)
            </Link>
            <Link
              to="/driver"
              target="_blank"
              className="flex items-center justify-center gap-1 rounded-xl bg-zinc-900 py-2 text-[11px] font-bold text-white hover:bg-zinc-800"
            >
              <Video className="w-3.5 h-3.5 text-lime" />
              Driver
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="w-full rounded-xl bg-zinc-900 py-2 text-[11px] font-bold text-zinc-400 hover:text-lime"
          >
            Edge Privacy & Retention Policy
          </button>
        </div>
      </aside>

      {/* =================================================================
          MAIN CONTENT WORKSPACE
         ================================================================= */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TOP COMMAND HEADER WITH START AI, 5 STATUS LIGHTS, AUTOPILOT MODE & OFFLINE TOGGLE */}
        <header className="sticky top-0 z-30 bg-white border-b border-zinc-200 px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* 5 Service Status Lights */}
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: 'Ollama', ok: lights.ollama, standbyOk: aiStatus.started },
                { label: 'Face SFace', ok: lights.face_engine },
                { label: 'OCR/ANPR', ok: lights.ocr_anpr },
                { label: 'Voice Vosk', ok: lights.voice_stt },
                { label: 'Autopilot', ok: autopilotConfig.enabled },
              ].map((st) => (
                <span
                  key={st.label}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F3F3] px-2.5 py-1 text-[11px] font-extrabold text-black"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      st.ok
                        ? 'bg-emerald-500'
                        : st.standbyOk
                        ? 'bg-lime'
                        : 'bg-zinc-400'
                    }`}
                  />
                  {st.label}
                </span>
              ))}

              <span className="rounded-full bg-black px-2.5 py-1 text-[11px] font-bold text-lime">
                {simulatedClock} • {simState.speed_multiplier || 1}×
              </span>
            </div>

            {/* Right Controls: Offline Toggle + Autopilot Mode + Train + Big Start/Stop AI */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => toggleOfflineMode(!offlineMode)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-black transition ${
                  offlineMode
                    ? 'bg-black text-lime'
                    : 'bg-[#F3F3F3] text-black hover:bg-zinc-200'
                }`}
              >
                {offlineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                {offlineMode ? 'Offline: ON' : 'Offline: OFF'}
              </button>

              {/* Autopilot Mode Selector */}
              <div className="inline-flex rounded-xl bg-[#F3F3F3] p-0.5 text-[11px] font-black">
                {['Manual', 'Assisted', 'Full Auto'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleChangeAutopilotMode(m)}
                    className={`rounded-lg px-2.5 py-1.5 transition ${
                      autopilotConfig.mode === m
                        ? 'bg-black text-lime'
                        : 'text-zinc-600 hover:text-black'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={autoBusy}
                onClick={async () => {
                  setAutoBusy(true);
                  try {
                    const nextRunning = !autoWorldState?.running;
                    await toggleAutoWorld(nextRunning);
                    notify(
                      nextRunning
                        ? 'FULL AUTO AI SHOWCASE STARTED — Random Patna rides, safety & AI running live!'
                        : 'Full Auto AI Showcase paused.'
                    );
                  } finally {
                    setAutoBusy(false);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition ${
                  autoWorldState?.running
                    ? 'bg-black text-lime ring-2 ring-lime'
                    : 'bg-lime/30 text-black border border-black/15 hover:bg-lime'
                }`}
              >
                {autoWorldState?.running ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-lime animate-ping" />
                    STOP FULL AUTO ({autoWorldState?.events_executed || 0})
                  </>
                ) : (
                  <>
                    <Bot className="w-4 h-4" />
                    FULL AUTO AI
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={autoBusy}
                onClick={async () => {
                  setAutoBusy(true);
                  try {
                    const res = await triggerRandomAutoEvent();
                    if (res?.event?.title) notify(`Random AI: ${res.event.title}`);
                  } finally {
                    setAutoBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-extrabold text-black hover:bg-lime transition"
              >
                <Zap className="w-3.5 h-3.5" />
                Random Event
              </button>

              <button
                type="button"
                disabled={trainBusy}
                onClick={handleRetrainAI}
                className="inline-flex items-center gap-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-extrabold text-black hover:bg-zinc-200"
              >
                <Sparkles className={`w-3.5 h-3.5 ${trainBusy ? 'animate-spin' : ''}`} />
                {trainBusy ? 'Training...' : 'Train AI'}
              </button>

              {!aiStatus.started ? (
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={handleStartAI}
                  className="inline-flex items-center gap-2 rounded-xl bg-lime px-4 py-2 text-xs font-black text-black shadow-xs hover:bg-lime-hover transition"
                >
                  <Power className="w-4 h-4" />
                  {aiBusy ? 'Starting AI...' : 'START AI'}
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-lime px-3 py-2 text-xs font-black text-black">
                    <span className="h-2 w-2 rounded-full bg-black animate-ping" />
                    {aiStatus.ollama_connected ? 'AI ONLINE (qwen3:4b)' : 'AI RUNNING'}
                  </span>
                  <button
                    type="button"
                    onClick={handleStopAI}
                    className="rounded-xl bg-black px-3 py-2 text-xs font-extrabold text-white"
                  >
                    Stop AI
                  </button>
                </div>
              )}
            </div>
          </div>

          {toastMsg && (
            <div className="mt-2 rounded-xl bg-black text-lime px-3.5 py-1.5 text-xs font-extrabold inline-flex items-center gap-2">
              <Zap className="w-3.5 h-3.5" />
              {toastMsg}
            </div>
          )}

          {(autoWorldState?.running || autoWorldState?.last_event) && (
            <div className="mt-2 rounded-2xl bg-black text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                    autoWorldState?.running ? 'bg-lime text-black' : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {autoWorldState?.running && <span className="h-1.5 w-1.5 rounded-full bg-black animate-ping" />}
                  {autoWorldState?.running ? 'AI Autonomous World LIVE' : 'Last Random AI Event'}
                </span>
                <span className="text-xs font-bold text-lime truncate">
                  {autoWorldState?.last_event?.title || 'Dispatching autonomous Patna events...'}
                </span>
                <span className="hidden md:inline text-[11px] text-zinc-300 truncate">
                  — {autoWorldState?.last_event?.ai_note || autoWorldState?.last_event?.detail || ''}
                </span>
              </div>
              <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                #{autoWorldState?.events_executed || 0} • {autoWorldState?.last_event?.engine || 'Local AI'}
              </span>
            </div>
          )}
        </header>

        <main className="p-6 space-y-6">
          {/* ===============================================================
              PRIORITY SOS & IN-CAR CABIN BURST BANNER (ALWAYS VISIBLE WHEN UNRESOLVED)
             =============================================================== */}
          {unresolvedAlerts.length > 0 && (
            <section className="rounded-3xl bg-white border-2 border-sos p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-200">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sos text-white animate-pulse">
                    <AlertOctagon className="w-6 h-6" />
                  </span>
                  <div>
                    <h2 className="text-base font-black text-sos">
                      {unresolvedAlerts.length} ACTIVE SOS INCIDENT(S) — ENCRYPTED IN-CAR BURST READY
                    </h2>
                    <p className="text-xs text-zinc-600">
                      Every snapshot access is recorded in the immutable SHA-256 audit log • Auto-deletes after 7 days unless flagged.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSirenEnabled((s) => !s)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black ${
                    sirenEnabled ? 'bg-sos text-white' : 'bg-[#F3F3F3] text-black'
                  }`}
                >
                  {sirenEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {sirenEnabled ? 'Mute Siren' : 'Siren Muted'}
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                {unresolvedAlerts.map((al) => (
                  <div
                    key={al.id}
                    className="rounded-2xl bg-[#F3F3F3] p-4 flex flex-col justify-between gap-3 border border-sos/30"
                  >
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-sos px-2 py-0.5 text-[10px] font-black text-white">
                            {al.stealth ? 'STEALTH SOS' : al.alert_type}
                          </span>
                          <span className="rounded bg-black px-2 py-0.5 text-[10px] font-black text-lime uppercase">
                            Triage: {al.triage_severity || 'critical'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-bold text-zinc-500">
                          {al.id} • {al.created_at}
                        </span>
                      </div>

                      <div className="text-sm font-black text-black">
                        Rider: {al.rider_name} • Cab: {al.plate_number} ({al.driver_name})
                      </div>
                      <div>
                        <strong>Trigger:</strong> {al.trigger_source}
                      </div>
                      {al.transcript && (
                        <div className="rounded-xl bg-white px-3 py-1.5 font-semibold text-black">
                          Voice Cue: “{al.transcript}”
                        </div>
                      )}
                      <div className="font-mono text-[11px] text-zinc-600">
                        GPS: {Number(al.lat).toFixed(5)}, {Number(al.lng).toFixed(5)} • Speed {al.speed_kmh || 0} km/h
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenIncidentSnapshots(al)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-black px-3.5 py-2 text-xs font-black text-lime hover:bg-zinc-900"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View In-Car Burst ({al.incar_frame_count || 4} Frames)
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleFlagKeep(al.id)}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold ${
                          al.flagged_keep
                            ? 'bg-lime text-black'
                            : 'bg-white text-black border border-zinc-300'
                        }`}
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        {al.flagged_keep ? 'Flagged (Kept)' : '7-Day Auto-Delete'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleResolveSOS(al.id)}
                        className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-zinc-600 hover:text-black"
                      >
                        Resolve
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ===============================================================
              VIEW 1: LIVE OPERATIONS & QUICK JUDGE DECK
             =============================================================== */}
          {navSection === 'ops' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-4">
                {/* Quick 4-Button Judge Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSimClock(!simState.moving, simState.speed_multiplier || 1)}
                    className={`rounded-2xl p-3.5 text-left font-black text-xs transition ${
                      simState.moving ? 'bg-lime text-black' : 'bg-white text-black'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      {simState.moving ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      {simState.moving ? 'Pause Cab' : 'Simulate Cab'}
                    </div>
                    <div className="text-[10.5px] font-normal opacity-75 mt-0.5">
                      Progress {simState.progress_pct || 0}%
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      triggerSimEvent(simState.deviating ? 'clear' : 'route_deviation')
                    }
                    className={`rounded-2xl p-3.5 text-left font-black text-xs transition ${
                      simState.deviating ? 'bg-sos text-white' : 'bg-white text-black'
                    }`}
                  >
                    <div>{simState.deviating ? 'Restore Route' : 'Route Deviation'}</div>
                    <div className="text-[10.5px] font-normal opacity-75 mt-0.5">
                      &gt;185m AI Check-in
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleEnv({ is_night: !isNightMode })}
                    className={`rounded-2xl p-3.5 text-left font-black text-xs transition ${
                      isNightMode ? 'bg-black text-lime' : 'bg-white text-black'
                    }`}
                  >
                    <div>{isNightMode ? '11:30 PM Active' : 'Night (11:30 PM)'}</div>
                    <div className="text-[10.5px] font-normal opacity-75 mt-0.5">
                      ₹0 Surge Proof
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJudgeFaceModalOpen(true)}
                    className="rounded-2xl bg-white p-3.5 text-left font-black text-xs text-black hover:bg-lime/30 transition"
                  >
                    <div className="flex items-center gap-1.5">
                      <Camera className="w-4 h-4" />
                      Enroll Judge Face
                    </div>
                    <div className="text-[10.5px] font-normal text-zinc-500 mt-0.5">
                      Strict 1:1 Lock
                    </div>
                  </button>
                </div>

                {/* Live Fleet & Corridor Map */}
                <div className="rounded-3xl bg-white p-4 shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <div>
                      <h3 className="text-sm font-black text-black">
                        Live Operations Map (Black Route + Lime Progress)
                      </h3>
                      <p className="text-xs text-zinc-500">
                        {activeRide
                          ? `${activeRide.id} • PIN ${activeRide.ride_pin} (${
                              activeRide.pin_verified ? 'Verified' : 'Pending'
                            }) • ${activeRide.driver?.name} • Safety ${activeRide.safety_score}%`
                          : `${drivers.filter((d) => d.is_online).length} Active Fleet Units (${
                              drivers.filter((d) => d.verified_female).length
                            } Women-Only)`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNavSection('sim')}
                      className="rounded-xl bg-black px-3 py-1.5 text-xs font-extrabold text-lime"
                    >
                      Open Full Simulation Lab →
                    </button>
                  </div>

                  <div className="h-[430px] w-full overflow-hidden rounded-2xl">
                    <DualMap
                      pickup={
                        activeRide
                          ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng }
                          : pickup
                      }
                      dropoff={
                        activeRide
                          ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng }
                          : null
                      }
                      drivers={drivers}
                      womenOnly={false}
                      offlineMode={offlineMode}
                      liveRiderLocation={liveRiderLocation}
                      liveRiderLabel="PASSENGER • LIVE"
                      showAllFleetOnAdmin
                      activeRide={activeRide}
                    />
                  </div>
                </div>
              </div>

              {/* Right 4 Columns: Live AI Telemetry & Enrolled Faces */}
              <div className="lg:col-span-4 space-y-4">
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-black flex items-center gap-2">
                      <Cpu className="w-4 h-4" />
                      Edge-AI Live Stream
                    </h3>
                    <span className="rounded-md bg-lime px-2 py-0.5 text-[10px] font-black text-black">
                      {aiStatus.active_model?.slice(0, 22) || 'Local Neural'}
                    </span>
                  </div>

                  {enrolledFaces.length > 0 && (
                    <div className="rounded-2xl bg-[#F3F3F3] p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-black">
                        <span>AES-256 Face Templates ({enrolledFaces.length})</span>
                        <button
                          type="button"
                          onClick={() => apiFetch('/api/face/profiles', { method: 'DELETE' })}
                          className="text-sos hover:underline flex items-center gap-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                          Clear
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {enrolledFaces.map((ef) => (
                          <span
                            key={ef.id}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-black"
                          >
                            <Lock className="w-2.5 h-2.5" />
                            {ef.person_name} ({ef.role})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="max-h-[415px] overflow-y-auto space-y-2 pr-1">
                    {aiLogs.map((log) => (
                      <div
                        key={log.id}
                        className={`rounded-2xl p-3 text-xs border ${
                          log.level === 'error'
                            ? 'bg-sos/10 border-sos/30'
                            : log.level === 'success'
                            ? 'bg-lime/20 border-lime'
                            : 'bg-[#F3F3F3] border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between font-black text-black">
                          <span>{log.title}</span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            {log.created_at}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-600">{log.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              VIEW 2: ADMIN SIMULATION LAB ("SIMULATE EVERYTHING — NO PHONE NEEDED")
             =============================================================== */}
          {navSection === 'sim' && (
            <div className="space-y-6">
              {/* Top Time & Reset Bar */}
              <div className="rounded-3xl bg-black text-white p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="rounded bg-lime px-2 py-0.5 text-[10px] font-black text-black uppercase">
                    No Phone Needed • Virtual Twin Engine
                  </span>
                  <h2 className="mt-1 text-lg font-black">
                    Admin Simulation Lab — Simulate Everything Live
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSimClock(!simState.moving, simState.speed_multiplier || 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-lime px-4 py-2 text-xs font-black text-black"
                  >
                    {simState.moving ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {simState.moving ? 'Pause Clock' : 'Play Clock'}
                  </button>

                  {[1, 5, 20].map((mult) => (
                    <button
                      key={mult}
                      type="button"
                      onClick={() => setSimClock(simState.moving, mult)}
                      className={`rounded-xl px-3 py-2 text-xs font-black ${
                        (simState.speed_multiplier || 1) === mult
                          ? 'bg-white text-black'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {mult}×
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={handleResetDemo}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sos px-3.5 py-2 text-xs font-black text-white"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Demo
                  </button>
                </div>
              </div>

              {/* Map + Live Simulation Event Timeline */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-3xl bg-white p-4 shadow-card">
                  <div className="h-[340px] w-full overflow-hidden rounded-2xl">
                    <DualMap
                      pickup={
                        activeRide
                          ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng }
                          : pickup
                      }
                      dropoff={
                        activeRide
                          ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng }
                          : null
                      }
                      drivers={drivers}
                      womenOnly={false}
                      offlineMode={offlineMode}
                      liveRiderLocation={liveRiderLocation}
                      liveRiderLabel="PASSENGER • LIVE"
                      showAllFleetOnAdmin
                      activeRide={activeRide}
                    />
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-3xl bg-white p-5 shadow-card flex flex-col">
                  <h3 className="text-sm font-black text-black mb-2 flex items-center gap-2">
                    <Activity className="w-4 h-4" />
                    Live Simulation Event Timeline
                  </h3>
                  <div className="flex-1 max-h-[300px] overflow-y-auto space-y-2 pr-1">
                    {(simState.timeline || []).length === 0 && (
                      <p className="text-xs text-zinc-400">
                        Click any Scenario Preset, Lifecycle Stage, or Safety Event below to watch the live timeline!
                      </p>
                    )}
                    {(simState.timeline || []).map((ev) => (
                      <div key={ev.id} className="rounded-xl bg-[#F3F3F3] p-2.5 text-xs">
                        <div className="flex items-center justify-between font-black text-black">
                          <span>{ev.title}</span>
                          <span className="text-[10px] font-mono text-zinc-500">{ev.time}</span>
                        </div>
                        {ev.detail && <div className="text-[11px] text-zinc-600 mt-0.5">{ev.detail}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 7 Scenario Presets + Custom Scenario Builder */}
              <div className="rounded-3xl bg-white p-5 shadow-card space-y-4">
                <h3 className="text-sm font-black text-black">
                  One-Click Scenario Presets & Custom Scenario Builder
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {simScenarios.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => runScenario(sc.id)}
                      className="rounded-2xl bg-[#F3F3F3] hover:bg-lime p-3.5 text-left transition group"
                    >
                      <div className="text-xs font-black text-black flex items-center justify-between">
                        <span>{sc.name}</span>
                        <Play className="w-3.5 h-3.5" />
                      </div>
                      <p className="mt-1 text-[10.5px] text-zinc-600 group-hover:text-black line-clamp-2">
                        {sc.description}
                      </p>
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={saveCustomScenario}
                  className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-100"
                >
                  <input
                    type="text"
                    value={customScenName}
                    onChange={(e) => setCustomScenName(e.target.value)}
                    placeholder="Custom Scenario Name (e.g. Judge Night Stealth Test)"
                    className="flex-1 min-w-[210px] rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-bold text-black focus:outline-none"
                  />
                  <input
                    type="text"
                    value={customSteps.join(',')}
                    onChange={(e) =>
                      setCustomSteps(
                        e.target.value
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      )
                    }
                    className="flex-1 min-w-[240px] rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-mono text-zinc-700 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-black px-4 py-2 text-xs font-black text-lime"
                  >
                    Save Scenario
                  </button>
                </form>
              </div>

              {/* Ride Lifecycle Stepper + 12 Safety Events */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <h3 className="text-sm font-black text-black">Ride Lifecycle Stages</h3>
                  <div className="grid grid-cols-2 gap-2">
                    {LIFECYCLE_STAGES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => triggerLifecycle(st.id)}
                        className="rounded-xl bg-[#F3F3F3] hover:bg-black hover:text-lime py-2.5 px-3 text-left text-xs font-extrabold text-black transition"
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {/* Fleet & Virtual Riders Spawner */}
                  <div className="pt-3 border-t border-zinc-100 space-y-2.5">
                    <h4 className="text-xs font-black uppercase text-zinc-500">
                      Fleet & Autonomous Virtual Riders
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={spawnType}
                        onChange={(e) => setSpawnType(e.target.value)}
                        className="rounded-xl bg-[#F3F3F3] px-2.5 py-2 text-xs font-bold"
                      >
                        <option value="Auto">Auto</option>
                        <option value="Bike">Bike</option>
                        <option value="Mini">Mini</option>
                        <option value="Sedan">Sedan</option>
                        <option value="SUV">SUV</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          apiFetch('/api/sim/fleet/spawn', {
                            method: 'POST',
                            body: JSON.stringify({
                              count: spawnCount,
                              vehicle_type: spawnType,
                              verified_female: spawnFemale,
                            }),
                          }).then(() => notify(`Spawned ${spawnCount} virtual ${spawnType} cabs`))
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-black px-3 py-2 text-xs font-black text-lime"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Spawn +{spawnCount} Cabs
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          apiFetch('/api/sim/fleet/remove', {
                            method: 'POST',
                            body: JSON.stringify({ count: 2 }),
                          })
                        }
                        className="rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-bold text-black"
                      >
                        Remove 2
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        apiFetch('/api/sim/virtual-rider', { method: 'POST' }).then(() =>
                          notify('Virtual Rider spawned & riding!')
                        )
                      }
                      className="w-full rounded-xl bg-lime py-2.5 text-xs font-black text-black"
                    >
                      + Spawn Virtual Rider (Auto-Book, PIN, Ride & Tip)
                    </button>
                  </div>
                </div>

                {/* 12 Safety Events + Environment + Payments */}
                <div className="lg:col-span-7 rounded-3xl bg-white p-5 shadow-card space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-black">
                      Safety & Fraud Event Triggers (12 Scenarios)
                    </h3>
                    <button
                      type="button"
                      onClick={() => triggerSimEvent('clear')}
                      className="text-xs font-extrabold text-zinc-500 underline"
                    >
                      Clear Anomalies
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {ALL_SAFETY_EVENTS.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => triggerSimEvent(ev.id)}
                        className="rounded-xl bg-[#F3F3F3] hover:bg-sos hover:text-white p-2.5 text-left text-xs font-extrabold text-black transition"
                      >
                        {ev.label}
                      </button>
                    ))}
                  </div>

                  {/* Environment Matrix */}
                  <div className="pt-3 border-t border-zinc-100">
                    <div className="text-xs font-black uppercase text-zinc-500 mb-2">
                      Environment Conditions (Proves ₹0 Surge!)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { key: 'is_night', label: 'Night (11:30 PM)', active: isNightMode },
                        { key: 'traffic', label: 'Heavy Traffic', active: envFlags.traffic },
                        { key: 'rain', label: 'Monsoon Rain', active: envFlags.rain },
                        { key: 'poor_internet', label: 'Poor Internet', active: envFlags.poor_internet },
                        { key: 'demand_spike', label: '3× Demand Spike (₹0 Surge)', active: envFlags.demand_spike },
                      ].map((env) => (
                        <button
                          key={env.key}
                          type="button"
                          onClick={() => toggleEnv({ [env.key]: !env.active })}
                          className={`rounded-full px-3 py-1.5 text-xs font-black transition ${
                            env.active ? 'bg-lime text-black' : 'bg-[#F3F3F3] text-zinc-700'
                          }`}
                        >
                          {env.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Payments Simulator */}
                  <div className="pt-3 border-t border-zinc-100">
                    <div className="flex items-center justify-between text-xs font-black uppercase text-zinc-500 mb-2">
                      <span>Payments & Wallet Simulator</span>
                      <span className="text-black">
                        Rider Wallet: ₹{Math.round(envFlags.rider_wallet_inr)}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { label: 'UPI Success', method: 'UPI', outcome: 'success', amount_inr: 176 },
                        { label: 'Card Fail', method: 'Card', outcome: 'failed', amount_inr: 210 },
                        { label: 'Cash Paid', method: 'Cash', outcome: 'success', amount_inr: 140 },
                        { label: 'Instant Refund +₹150', method: 'Wallet', outcome: 'refund', amount_inr: 150 },
                        { label: 'Wallet Top-Up +₹500', method: 'UPI', outcome: 'topup', amount_inr: 500 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            apiFetch('/api/sim/payment', {
                              method: 'POST',
                              body: JSON.stringify(p),
                            }).then(() => notify(p.label))
                          }
                          className="rounded-xl bg-[#F3F3F3] hover:bg-black hover:text-lime px-3 py-2 text-xs font-extrabold text-black transition"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              VIEW 3: AI OPERATIONS AUTOPILOT ("AI RUNS THE PLATFORM LOCALLY")
             =============================================================== */}
          {navSection === 'autopilot' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-4">
                {/* Daily Executive Summary Report */}
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-black flex items-center gap-2">
                      <FileText className="w-4 h-4" />
                      AI Daily Platform Report
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch('/api/autopilot/report').then((r) => setDailyReport(r))
                      }
                      className="rounded-xl bg-black px-3 py-1.5 text-xs font-black text-lime"
                    >
                      Generate Report
                    </button>
                  </div>

                  {dailyReport ? (
                    <div className="rounded-2xl bg-[#F3F3F3] p-4 space-y-2 text-xs">
                      <p className="leading-relaxed font-semibold text-black">
                        {dailyReport.narrative}
                      </p>
                      <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                        <div className="rounded-xl bg-white p-2">
                          <div className="text-[10px] text-zinc-500">Surge Saved</div>
                          <div className="font-black text-black">
                            ₹{dailyReport.women_surge_saved_inr}
                          </div>
                        </div>
                        <div className="rounded-xl bg-white p-2">
                          <div className="text-[10px] text-zinc-500">Avg Trust</div>
                          <div className="font-black text-black">
                            {dailyReport.avg_trust_score}/100
                          </div>
                        </div>
                        <div className="rounded-xl bg-white p-2">
                          <div className="text-[10px] text-zinc-500">Alerts Triaged</div>
                          <div className="font-black text-black">
                            {dailyReport.total_sos_triaged}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">
                      Click Generate Report to compile live session rides, women's surge savings, trust deltas, and SOS triage stats.
                    </p>
                  )}
                </div>

                {/* Fraud Sentinel + AI Support Reply Drafter */}
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-black">Fraud & Duplicate Face Sentinel</h3>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch('/api/autopilot/fraud-scan', { method: 'POST' }).then((r) =>
                          setFraudFindings(r.findings || [])
                        )
                      }
                      className="rounded-xl bg-[#F3F3F3] px-3 py-1.5 text-xs font-extrabold text-black hover:bg-lime"
                    >
                      Run Fraud Scan
                    </button>
                  </div>
                  {fraudFindings && (
                    <div className="space-y-1.5 text-xs">
                      {fraudFindings.length === 0 ? (
                        <div className="rounded-xl bg-lime/30 p-2.5 font-bold text-black">
                          ✓ No duplicate face vectors or GPS spoofing anomalies found.
                        </div>
                      ) : (
                        fraudFindings.map((f, i) => (
                          <div key={i} className="rounded-xl bg-sos/10 p-2.5 text-sos font-bold">
                            [{f.type}] {f.detail}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  <div className="pt-3 border-t border-zinc-100 space-y-2">
                    <h4 className="text-xs font-black text-black">
                      AI Support Reply Drafter (Lost Item / Refund / Fare)
                    </h4>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={supportQuery}
                        onChange={(e) => setSupportQuery(e.target.value)}
                        className="flex-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-semibold text-black focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          apiFetch('/api/autopilot/support-draft', {
                            method: 'POST',
                            body: JSON.stringify({ query: supportQuery, sender_role: 'rider' }),
                          }).then((r) => setSupportDraft(r.draft_reply))
                        }
                        className="rounded-xl bg-black px-3 py-2 text-xs font-black text-lime"
                      >
                        Draft
                      </button>
                    </div>
                    {supportDraft && (
                      <div className="rounded-xl bg-[#F3F3F3] p-3 text-xs text-black font-medium">
                        {supportDraft}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* AI Decision Log with 1-Click Admin Override */}
              <div className="lg:col-span-7 rounded-3xl bg-white p-5 shadow-card">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-black text-black">
                      Autonomous AI Decision Log ({autopilotConfig.mode})
                    </h3>
                    <p className="text-xs text-zinc-500">
                      Every dispatch, OCR approval, SOS triage, and fraud hold includes transparent reasoning and Admin Override.
                    </p>
                  </div>
                </div>

                <div className="max-h-[540px] overflow-y-auto space-y-2.5 pr-1">
                  {autopilotDecisions.map((dec) => (
                    <div
                      key={dec.id}
                      className="rounded-2xl bg-[#F3F3F3] p-3.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-black px-2 py-0.5 text-[10px] font-black text-lime uppercase">
                            {dec.module}
                          </span>
                          <span className="font-black text-black">{dec.title}</span>
                        </div>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {dec.created_at} • {dec.status}
                        </span>
                      </div>
                      <p className="text-zinc-600">{dec.reasoning}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="font-bold text-black">{dec.action_taken}</span>
                        {dec.status !== 'admin_overridden' && (
                          <button
                            type="button"
                            onClick={() =>
                              apiFetch(`/api/autopilot/decision/${dec.id}/override`, {
                                method: 'POST',
                              })
                            }
                            className="rounded-lg bg-white px-2.5 py-1 text-[10.5px] font-extrabold text-sos border border-zinc-200 hover:bg-sos hover:text-white transition"
                          >
                            Override
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              VIEW 4: VERIFICATION, OCR HUMAN REVIEW, DEMO OTP & AUDIT CHAIN
             =============================================================== */}
          {navSection === 'security' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 6 Cols: Document OCR & ANPR Human Review Queue */}
              <div className="lg:col-span-6 rounded-3xl bg-white p-5 shadow-card space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-black text-black">
                      Driver Document OCR & ANPR Review Queue
                    </h3>
                    <p className="text-xs text-zinc-500">
                      Local PaddleOCR-ONNX extracts Name, Number, Plate & Expiry.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerSimEvent('expired_doc')}
                    className="rounded-xl bg-[#F3F3F3] px-3 py-1.5 text-xs font-extrabold text-black hover:bg-lime"
                  >
                    + Test Expired DL
                  </button>
                </div>

                <div className="max-h-[480px] overflow-y-auto space-y-2.5 pr-1">
                  {driverDocuments.map((doc) => (
                    <div
                      key={doc.id}
                      className={`rounded-2xl p-3.5 text-xs border ${
                        doc.status === 'pending_review'
                          ? 'bg-sos/5 border-sos/40'
                          : 'bg-[#F3F3F3] border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-black text-black uppercase">
                          {doc.driver_name} — {doc.doc_type}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-black ${
                            doc.status === 'auto_approved'
                              ? 'bg-lime text-black'
                              : doc.status === 'rejected'
                              ? 'bg-black text-white'
                              : 'bg-sos text-white'
                          }`}
                        >
                          {doc.status}
                        </span>
                      </div>
                      <div className="mt-1 text-zinc-600">
                        Extracted: <strong>{doc.extracted_name}</strong> •{' '}
                        <span className="font-mono">{doc.extracted_number}</span>
                        {doc.expiry_date ? ` • Exp: ${doc.expiry_date}` : ''} ({doc.ocr_confidence}% OCR)
                      </div>
                      {doc.flag_reason && (
                        <div className="mt-1 font-bold text-sos">{doc.flag_reason}</div>
                      )}
                      {doc.status === 'pending_review' && (
                        <div className="mt-2.5 flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              apiFetch(`/api/docs/${doc.id}/review`, {
                                method: 'POST',
                                body: JSON.stringify({ decision: 'approved' }),
                              })
                            }
                            className="rounded-lg bg-lime px-3 py-1.5 font-black text-black"
                          >
                            Approve Override
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              apiFetch(`/api/docs/${doc.id}/review`, {
                                method: 'POST',
                                body: JSON.stringify({ decision: 'rejected' }),
                              })
                            }
                            className="rounded-lg bg-black px-3 py-1.5 font-extrabold text-white"
                          >
                            Reject & Lock Driver
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Right 6 Cols: Demo Login Credentials Directory + Phone OTP Console + Immutable SHA-256 Audit Trail */}
              <div className="lg:col-span-6 space-y-5">
                {/* Demo Login Credentials Directory (Rider & Driver Username + Password) */}
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-black text-black flex items-center gap-2">
                        <Users className="w-4 h-4" />
                        Rider & Driver Login Directory (Judge Demo)
                      </h3>
                      <p className="text-[11px] text-zinc-500">
                        Use any username & password below on Rider (/) or Driver (/driver) apps.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={genAcctBusy}
                        onClick={async () => {
                          setGenAcctBusy(true);
                          try {
                            const r = await generateRandomAccount('rider', false);
                            notify(`New Rider: ${r.user.username} / ${r.demo_password} (${r.user.full_name})`);
                          } finally {
                            setGenAcctBusy(false);
                          }
                        }}
                        className="rounded-xl bg-lime px-2.5 py-1.5 text-[11px] font-black text-black hover:brightness-95"
                      >
                        + Random Rider
                      </button>
                      <button
                        type="button"
                        disabled={genAcctBusy}
                        onClick={async () => {
                          setGenAcctBusy(true);
                          try {
                            const r = await generateRandomAccount('driver', false);
                            notify(`New Driver: ${r.user.username} / ${r.demo_password} (${r.user.full_name})`);
                          } finally {
                            setGenAcctBusy(false);
                          }
                        }}
                        className="rounded-xl bg-black px-2.5 py-1.5 text-[11px] font-black text-lime hover:bg-zinc-900"
                      >
                        + Random Driver
                      </button>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {(demoAccounts || []).map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${
                                a.role === 'driver' ? 'bg-black text-lime' : 'bg-lime text-black'
                              }`}
                            >
                              {a.role}
                            </span>
                            <span className="font-black text-black truncate">{a.full_name}</span>
                          </div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">{a.phone}</div>
                        </div>
                        <span className="rounded-lg bg-white border border-black/10 px-2.5 py-1 font-mono text-[11px] font-black text-black shrink-0">
                          {a.username} / {a.demo_password}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Demo OTP Console */}
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-2.5">
                  <h3 className="text-sm font-black text-black flex items-center gap-2">
                    <KeyRound className="w-4 h-4" />
                    Live Phone OTP Console (Exhibition Demo)
                  </h3>
                  {otpSessions.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      Click "Send OTP" in the Rider App Account tab to watch the live 6-digit OTP appear here.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {otpSessions.slice(0, 4).map((o) => (
                        <div
                          key={o.id}
                          className="flex items-center justify-between rounded-xl bg-[#F3F3F3] px-3.5 py-2 text-xs"
                        >
                          <span className="font-bold text-black">
                            {o.phone} ({o.role})
                          </span>
                          <span className="rounded-md bg-black px-2.5 py-1 font-mono font-black text-lime">
                            OTP: {o.otp_code} {o.verified ? '✓' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Immutable SHA-256 Audit Trail */}
                <div className="rounded-3xl bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-black text-black flex items-center gap-2">
                        <Lock className="w-4 h-4" />
                        Immutable SHA-256 Security Audit Trail
                      </h3>
                      <p className="text-[11px] text-zinc-500">
                        Hash-chained record of every biometric scan, SOS access & admin action.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch('/api/security/audit-verify').then((r) =>
                          setChainVerifyResult(r)
                        )
                      }
                      className="rounded-xl bg-black px-3 py-1.5 text-xs font-black text-lime"
                    >
                      Verify Chain
                    </button>
                  </div>

                  {chainVerifyResult && (
                    <div
                      className={`rounded-xl p-2.5 text-xs font-black ${
                        chainVerifyResult.valid
                          ? 'bg-lime text-black'
                          : 'bg-sos text-white'
                      }`}
                    >
                      {chainVerifyResult.valid
                        ? `✓ Cryptographic SHA-256 Chain Intact (${chainVerifyResult.entries_checked} blocks verified)`
                        : `Chain Tamper Detected at Block #${chainVerifyResult.broken_at_id}!`}
                    </div>
                  )}

                  <div className="max-h-[300px] overflow-y-auto space-y-1.5 pr-1">
                    {auditLogs.map((a) => (
                      <div key={a.id} className="rounded-xl bg-[#F3F3F3] p-2.5 text-[11px]">
                        <div className="flex items-center justify-between font-black text-black">
                          <span>
                            #{a.id} [{a.actor_role}] {a.action}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">{a.timestamp}</span>
                        </div>
                        <div className="text-zinc-600 mt-0.5">{a.detail}</div>
                        <div className="mt-1 font-mono text-[9.5px] text-zinc-400 truncate">
                          SHA256: {a.entry_hash}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              VIEW 5: FAIR PRICING & FLEET TRUST REGISTRY
             =============================================================== */}
          {navSection === 'pricing' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 rounded-3xl bg-white p-5 shadow-card">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-black text-black">
                      Zero-Surge Open-Formula Rates
                    </h3>
                    <p className="text-xs text-zinc-500">
                      95% Chauffeur Direct Share • ₹0 Platform Surge
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 text-[11px] text-zinc-500">
                        <th className="pb-2 font-black">Tier</th>
                        <th className="pb-2 font-black">Base (₹)</th>
                        <th className="pb-2 font-black">Fuel/km</th>
                        <th className="pb-2 font-black">Time/min</th>
                        <th className="pb-2 text-right font-black">Save</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {rates.map((r) => {
                        const ed = editingRates[r.vehicle_type] || r;
                        return (
                          <tr key={r.vehicle_type}>
                            <td className="py-2.5 font-black text-black">{r.vehicle_type}</td>
                            <td className="py-2.5">
                              <input
                                type="number"
                                value={ed.base_fare}
                                onChange={(e) =>
                                  setEditingRates((prev) => ({
                                    ...prev,
                                    [r.vehicle_type]: { ...ed, base_fare: e.target.value },
                                  }))
                                }
                                className="w-16 rounded-lg bg-[#F3F3F3] px-2 py-1 font-bold"
                              />
                            </td>
                            <td className="py-2.5">
                              <input
                                type="number"
                                step="0.5"
                                value={ed.fuel_rate_per_km}
                                onChange={(e) =>
                                  setEditingRates((prev) => ({
                                    ...prev,
                                    [r.vehicle_type]: { ...ed, fuel_rate_per_km: e.target.value },
                                  }))
                                }
                                className="w-16 rounded-lg bg-[#F3F3F3] px-2 py-1 font-bold"
                              />
                            </td>
                            <td className="py-2.5">
                              <input
                                type="number"
                                step="0.25"
                                value={ed.time_rate_per_min}
                                onChange={(e) =>
                                  setEditingRates((prev) => ({
                                    ...prev,
                                    [r.vehicle_type]: { ...ed, time_rate_per_min: e.target.value },
                                  }))
                                }
                                className="w-16 rounded-lg bg-[#F3F3F3] px-2 py-1 font-bold"
                              />
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={async () => {
                                  setSavingRateType(r.vehicle_type);
                                  await apiFetch('/api/admin/rates', {
                                    method: 'PUT',
                                    body: JSON.stringify({
                                      vehicle_type: r.vehicle_type,
                                      base_fare: Number(ed.base_fare),
                                      fuel_rate_per_km: Number(ed.fuel_rate_per_km),
                                      time_rate_per_min: Number(ed.time_rate_per_min),
                                      night_driver_bonus: Number(ed.night_driver_bonus || 20),
                                    }),
                                  });
                                  setSavingRateType('');
                                  notify(`Updated ${r.vehicle_type} rates`);
                                }}
                                className="rounded-lg bg-black px-2.5 py-1 text-[11px] font-black text-lime"
                              >
                                {savingRateType === r.vehicle_type ? '...' : 'Apply'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Fleet Trust Score Registry */}
              <div className="lg:col-span-6 rounded-3xl bg-white p-5 shadow-card">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-black text-black">
                    Fleet Trust Scores & Women-Only Eligibility
                  </h3>
                  <span className="rounded-full bg-lime px-3 py-1 text-xs font-black text-black">
                    {drivers.filter((d) => d.verified_female).length} Female Verified
                  </span>
                </div>

                <div className="max-h-[340px] overflow-y-auto space-y-2 pr-1">
                  {drivers.map((drv) => (
                    <div
                      key={drv.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F3F3F3] px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-black text-black">
                          {drv.name} • <span className="font-mono">{drv.plate_number}</span> ({drv.vehicle_type})
                        </div>
                        <div className="text-[11px] text-zinc-600">
                          Trust: <strong>{drv.trust_score || 95}/100</strong> • Battery {drv.battery_pct || 88}% • Docs: {drv.doc_status || 'verified'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            apiFetch(`/api/admin/drivers/${drv.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                verified_female: !Boolean(drv.verified_female),
                                is_online: Boolean(drv.is_online),
                              }),
                            })
                          }
                          className={`rounded-lg px-2.5 py-1 text-[10.5px] font-black ${
                            drv.verified_female
                              ? 'bg-lime text-black'
                              : 'bg-white text-zinc-600'
                          }`}
                        >
                          {drv.verified_female ? 'Women-Only ✓' : 'General'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            apiFetch(`/api/admin/drivers/${drv.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                verified_female: Boolean(drv.verified_female),
                                is_online: !Boolean(drv.is_online),
                              }),
                            })
                          }
                          className={`rounded-lg px-2.5 py-1 text-[10.5px] font-black ${
                            drv.is_online
                              ? 'bg-black text-white'
                              : 'bg-zinc-300 text-zinc-600'
                          }`}
                        >
                          {drv.is_online ? 'Online' : 'Offline'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* =================================================================
          DECRYPTED IN-CAR SOS SNAPSHOT BURST INCIDENT VIEWER MODAL
         ================================================================= */}
      {incidentViewer && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl rounded-3xl bg-white p-6 shadow-float max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200">
              <div>
                <span className="rounded bg-sos px-2.5 py-1 text-xs font-black text-white">
                  AES-256 DECRYPTED INCIDENT EVIDENCE • {incidentViewer.id}
                </span>
                <h3 className="mt-2 text-lg font-black text-black">
                  Cab {incidentViewer.plate_number} ({incidentViewer.driver_name}) • Rider {incidentViewer.rider_name}
                </h3>
                <p className="text-xs text-zinc-500">
                  Access logged to SHA-256 Audit Trail • Auto-Delete Date: {incidentViewer.expires_at || '7 Days'}
                </p>
              </div>
              <button
                onClick={() => setIncidentViewer(null)}
                className="rounded-full bg-[#F3F3F3] p-2 text-black"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4">
              <div className="text-xs font-black uppercase text-zinc-500 mb-2">
                In-Car Safety Camera Burst ({incidentViewer.incar_burst_b64?.length || 0} Wide-Cabin Frames)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(incidentViewer.incar_burst_b64 || []).map((src, idx) => (
                  <img
                    key={idx}
                    src={src}
                    alt={`In-Car Cabin Burst #${idx + 1}`}
                    className="w-full rounded-2xl border-2 border-black object-cover"
                  />
                ))}
              </div>
            </div>

            {incidentViewer.rider_snapshot_b64 && (
              <div className="mt-4">
                <div className="text-xs font-black uppercase text-zinc-500 mb-2">
                  Rider Front-Camera Silent Snapshot
                </div>
                <img
                  src={incidentViewer.rider_snapshot_b64}
                  alt="Rider Front Snapshot"
                  className="h-44 rounded-2xl border border-zinc-300 object-cover"
                />
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-zinc-200">
              <button
                type="button"
                onClick={() => handleToggleFlagKeep(incidentViewer.id)}
                className={`rounded-xl px-4 py-2.5 text-xs font-black ${
                  incidentViewer.flagged_keep
                    ? 'bg-lime text-black'
                    : 'bg-[#F3F3F3] text-black'
                }`}
              >
                {incidentViewer.flagged_keep
                  ? '✓ Flagged: Exempt from 7-Day Auto-Delete'
                  : 'Flag Incident (Prevent 7-Day Auto-Delete)'}
              </button>
              <button
                type="button"
                onClick={() => handleResolveSOS(incidentViewer.id)}
                className="rounded-xl bg-black px-5 py-2.5 text-xs font-black text-lime"
              >
                Mark Incident Resolved
              </button>
            </div>
          </div>
        </div>
      )}

      <FaceScanModal
        isOpen={judgeFaceModalOpen}
        mode="register_judge"
        ride={activeRide}
        driver={activeRide?.driver}
        driversList={drivers}
        defaultName="Sunita Devi"
        onClose={() => setJudgeFaceModalOpen(false)}
      />

      <PrivacySafetyModal isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </div>
  );
}
