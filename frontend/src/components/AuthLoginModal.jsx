import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useWeeO } from '../context/WeeOContext';

/**
 * Uber × Ola style Username/Phone + Password Login & Registration Modal
 * Works for both Rider ('rider') and Driver Partner ('driver') apps.
 * ZERO Admin links or buttons.
 */
export default function AuthLoginModal({ open, onClose, role = 'rider', onSuccess }) {
  const { demoAccounts, loginAccount, registerAccount, generateRandomAccount } = useWeeO();
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  // Register fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+91 98110 22334');
  const [vehicleType, setVehicleType] = useState('Mini');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const roleAccounts = useMemo(
    () => (demoAccounts || []).filter((a) => a.role === role),
    [demoAccounts, role]
  );

  if (!open) return null;

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await loginAccount({ identifier, password, role });
      setInfo(`Signed in as ${res.user.full_name}`);
      if (onSuccess) onSuccess(res.user);
      setTimeout(() => onClose(), 350);
    } catch (err) {
      setError(err.message || 'Login failed. Check username and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await registerAccount({
        username: identifier,
        phone,
        full_name: fullName,
        password,
        role,
        gender: 'female',
        vehicle_type: vehicleType,
      });
      setInfo(`Created & signed in as ${res.user.full_name}`);
      if (onSuccess) onSuccess(res.user);
      setTimeout(() => onClose(), 400);
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRandomSignup = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await generateRandomAccount(role, true);
      setInfo(`AI created ${res.user.full_name} (${res.user.username} / ${res.demo_password}) and signed you in!`);
      if (onSuccess) onSuccess(res.user);
      setTimeout(() => onClose(), 700);
    } catch (err) {
      setError(err.message || 'Could not generate random account.');
    } finally {
      setBusy(false);
    }
  };

  const quickFill = (acct) => {
    setMode('login');
    setIdentifier(acct.username);
    setPassword(acct.demo_password || '');
    setError('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-black text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-lime text-black flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold tracking-tight">
                {role === 'driver' ? 'Chauffeur Partner Login' : 'WeeO Rider Login'}
              </h2>
              <p className="text-[11px] text-white/65">
                HS256 JWT • Username or Phone + Password
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 bg-surface p-1 rounded-xl">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'login' ? 'bg-black text-white' : 'text-ink-muted'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                mode === 'register' ? 'bg-black text-white' : 'text-ink-muted'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> New Account
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-sos">
              {error}
            </div>
          )}
          {info && (
            <div className="px-3.5 py-2.5 rounded-xl bg-lime/25 border border-lime text-xs font-bold text-black flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          <form onSubmit={mode === 'login' ? handleLogin : handleRegister} className="space-y-3">
            {mode === 'register' && (
              <div>
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={role === 'driver' ? 'e.g. Sunita Kumari' : 'e.g. Priya Sharma'}
                  className="mt-1 w-full px-3.5 py-2.5 rounded-xl bg-surface text-sm font-semibold outline-none focus:ring-2 focus:ring-black"
                />
              </div>
            )}

            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted">
                {mode === 'login' ? 'Username or Phone' : 'Username'}
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={role === 'driver' ? 'e.g. sunita' : 'e.g. priya'}
                className="mt-1 w-full px-3.5 py-2.5 rounded-xl bg-surface text-sm font-semibold outline-none focus:ring-2 focus:ring-black"
              />
            </div>

            {mode === 'register' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted">
                    Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-xl bg-surface text-xs font-semibold outline-none focus:ring-2 focus:ring-black"
                  />
                </div>
                {role === 'driver' && (
                  <div>
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted">
                      Vehicle
                    </label>
                    <select
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      className="mt-1 w-full px-3 py-2.5 rounded-xl bg-surface text-xs font-bold outline-none"
                    >
                      <option value="Mini">Mini</option>
                      <option value="Sedan">Sedan</option>
                      <option value="Auto">Auto</option>
                      <option value="Bike">Bike</option>
                      <option value="SUV">SUV</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted">
                Password
              </label>
              <div className="mt-1 relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-surface text-sm font-semibold outline-none focus:ring-2 focus:ring-black"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-black"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-black text-white font-extrabold text-sm hover:bg-neutral-800 disabled:opacity-50 transition flex items-center justify-center gap-2"
            >
              {busy ? 'Authenticating...' : mode === 'login' ? 'Sign In' : 'Create & Sign In'}
            </button>
          </form>

          {/* 1-Click Random AI Account */}
          <button
            type="button"
            disabled={busy}
            onClick={handleRandomSignup}
            className="w-full py-2.5 rounded-xl bg-lime text-black font-extrabold text-xs hover:brightness-95 transition flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            Generate Random {role === 'driver' ? 'Female Chauffeur' : 'Rider'} & Sign In
          </button>

          {/* Ready-to-Use Demo Credentials */}
          {roleAccounts.length > 0 && (
            <div className="pt-2 border-t border-black/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-ink-muted flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-black" />
                  Tap to Quick-Fill Demo {role === 'driver' ? 'Driver' : 'Rider'}
                </span>
                <span className="text-[10px] font-bold text-ink-muted">{roleAccounts.length} accounts</span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {roleAccounts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => quickFill(a)}
                    className="w-full text-left px-3 py-2 rounded-xl bg-surface hover:bg-lime/25 border border-black/5 transition flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-black text-lime flex items-center justify-center text-xs font-extrabold shrink-0">
                        <User className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-black truncate">{a.full_name}</p>
                        <p className="text-[10px] text-ink-muted truncate">{a.phone}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-black text-lime font-mono text-[10px] font-bold">
                        {a.username} / {a.demo_password}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
