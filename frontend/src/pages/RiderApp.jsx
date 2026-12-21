import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Heart,
  Home as HomeIcon,
  KeyRound,
  Layers,
  Lock,
  MapPin,
  Moon,
  Navigation,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Tag,
  User,
  Users,
  Video,
  Wallet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import DualMap from '../components/DualMap';
import { VehicleSvgIcon } from '../components/VehicleIcons';
import FairFareModal from '../components/FairFareModal';
import FaceScanModal from '../components/FaceScanModal';
import FakeCallOverlay from '../components/FakeCallOverlay';
import SafetyCheckinPopup from '../components/SafetyCheckinPopup';
import SafetyCoPilotDrawer from '../components/SafetyCoPilotDrawer';
import ActiveRideDrawer from '../components/ActiveRideDrawer';
import PrivacySafetyModal from '../components/PrivacySafetyModal';
import AuthLoginModal from '../components/AuthLoginModal';
import PassengerFaceCaptureModal from '../components/PassengerFaceCaptureModal';
import { apiFetch } from '../lib/api';
import { PATNA_OFFLINE_PLACES } from '../lib/offlineEngine';
import { useWeeO } from '../context/WeeOContext';

const LOCAL_FALLBACK_PLACES = PATNA_OFFLINE_PLACES;

const MAX_PASSENGERS_BY_VEHICLE = {
  Auto: 3,
  Bike: 1,
  Mini: 4,
  Sedan: 4,
  SUV: 6,
  'Women-Only': 4,
};

/**
 * WeeO RIDE V2 — Consumer App (/)
 * - Uber x Ola Visual System: Full-screen Map, Draggable Bottom Sheet, Hero "Where to?" Search,
 *   Black (#000000) & White (#FFFFFF) structure with Ola Lime (#C6E000) highlights
 * - Real Live GPS Location + Live Nominatim Indian Street Search
 * - Phone OTP Login + Strict 1:1 Rider Face Pass + Privacy & Safety Consent Screen
 * - ZERO Admin access buttons anywhere!
 */
export default function RiderApp() {
  const {
    offlineMode,
    toggleOfflineMode,
    womenOnly,
    setWomenOnly,
    riderVerified,
    setRiderVerified,
    isNightMode,
    simulatedClock,
    stealthCodePhrase,
    setStealthCodePhrase,
    pickup,
    setPickup,
    dropoff,
    setDropoff,
    usingLiveGps,
    liveGpsStatus,
    liveRiderLocation,
    gpsAccuracyMeters,
    gpsLocateSeq,
    detectLiveGps,
    applyDetectedRealLocation,
    setRouteMetrics,
    selectedVehicle,
    setSelectedVehicle,
    fares,
    drivers,
    savedPlaces,
    recentRides,
    activeRide,
    envFlags,
    currentRiderUser,
    logoutAccount,
    bookRide,
  } = useWeeO();

  const [activeTab, setActiveTab] = useState('home');
  const [mapStyle, setMapStyle] = useState('street'); // 'street' | 'satellite'
  const [sheetExpanded, setSheetExpanded] = useState(true);
  const [dropQuery, setDropQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [patnaMenuOpen, setPatnaMenuOpen] = useState(false);
  const [liveSearchResults, setLiveSearchResults] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [passengerCount, setPassengerCount] = useState(1);
  const [passengerFaces, setPassengerFaces] = useState([]);
  const [passengerNames, setPassengerNames] = useState(['You (Primary Rider)']);
  const [passengerScanOpen, setPassengerScanOpen] = useState(false);
  const [pendingBookAfterScan, setPendingBookAfterScan] = useState(false);

  const maxPassengersForVehicle = MAX_PASSENGERS_BY_VEHICLE[selectedVehicle] || 4;

  useEffect(() => {
    if (passengerCount > maxPassengersForVehicle) {
      setPassengerCount(maxPassengersForVehicle);
      setPassengerFaces((prev) => prev.slice(0, maxPassengersForVehicle));
      setPassengerNames((prev) => prev.slice(0, maxPassengersForVehicle));
    }
  }, [maxPassengersForVehicle, passengerCount]);

  // Modals
  const [fareModalData, setFareModalData] = useState(null);
  const [faceModalOpen, setFaceModalOpen] = useState(false);
  const [fakeCallOpen, setFakeCallOpen] = useState(false);
  const [coPilotOpen, setCoPilotOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  // Account: Phone OTP JWT Login & Stealth Code-Phrase
  const [phoneInput, setPhoneInput] = useState('+91 98118 70241');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [demoOtpHint, setDemoOtpHint] = useState('');
  const [jwtLogged, setJwtLogged] = useState(() => Boolean(localStorage.getItem('weeo_rider_jwt')));
  const [authMsg, setAuthMsg] = useState('');

  const [phraseInput, setPhraseInput] = useState(stealthCodePhrase);
  const [phraseSaved, setPhraseSaved] = useState(false);

  const dropInputRef = useRef(null);
  const googleAutocompleteRef = useRef(null);
  const touchStartYRef = useRef(null);

  useEffect(() => {
    setPhraseInput(stealthCodePhrase);
  }, [stealthCodePhrase]);

  // Live Real-World Street & Landmark Search biased around user's REAL GPS
  useEffect(() => {
    const q = dropQuery.trim();
    if (q.length < 2 || offlineMode) {
      setLiveSearchResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/location/search?q=${encodeURIComponent(q)}&lat=${pickup.lat}&lng=${pickup.lng}`
        );
        if (Array.isArray(res.results)) {
          setLiveSearchResults(res.results);
        }
      } catch {
        setLiveSearchResults([]);
      }
    }, 320);
    return () => clearTimeout(timer);
  }, [dropQuery, pickup.lat, pickup.lng, offlineMode]);

  const attachGoogleAutocomplete = (googleObj) => {
    if (!googleObj?.maps?.places || !dropInputRef.current || googleAutocompleteRef.current) return;
    try {
      const ac = new googleObj.maps.places.Autocomplete(dropInputRef.current, {
        componentRestrictions: { country: 'in' },
        fields: ['formatted_address', 'geometry', 'name'],
      });
      ac.addListener('place_changed', () => {
        const pl = ac.getPlace();
        if (pl?.geometry?.location) {
          const chosen = {
            name: pl.name ? `${pl.name}, ${pl.formatted_address || ''}` : pl.formatted_address,
            lat: Number(pl.geometry.location.lat().toFixed(6)),
            lng: Number(pl.geometry.location.lng().toFixed(6)),
          };
          setDropQuery(chosen.name);
          setDropoff(chosen);
          setShowSuggestions(false);
        }
      });
      googleAutocompleteRef.current = ac;
    } catch {
      // fallback search active
    }
  };

  const combinedSuggestions = useMemo(() => {
    const q = dropQuery.trim().toLowerCase();
    const localMatches = !q
      ? LOCAL_FALLBACK_PLACES.slice(0, 5)
      : LOCAL_FALLBACK_PLACES.filter(
          (p) => p.name.toLowerCase().includes(q) || p.short.toLowerCase().includes(q)
        );
    const merged = [...liveSearchResults];
    localMatches.forEach((lm) => {
      if (!merged.some((m) => m.short === lm.short)) merged.push(lm);
    });
    return merged.slice(0, 6);
  }, [dropQuery, liveSearchResults]);

  const selectedFareObj = useMemo(
    () => fares.find((f) => f.vehicle_type === selectedVehicle) || fares[0] || null,
    [fares, selectedVehicle]
  );

  const femaleDriversOnline = useMemo(
    () => drivers.filter((d) => d.is_online && Boolean(d.verified_female)).length,
    [drivers]
  );

  const primarySavedPills = useMemo(
    () => savedPlaces.filter((p) => ['home', 'work', 'favorite'].includes(p.category)),
    [savedPlaces]
  );

  const handleSelectPlace = (place) => {
    const target = {
      name: place.address || place.name,
      lat: place.lat,
      lng: place.lng,
    };
    setDropQuery(place.label && place.address ? `${place.label} • ${place.address}` : target.name);
    setDropoff(target);
    setShowSuggestions(false);
    setSheetExpanded(true);
    setBookingError('');
  };

  const executeBooking = async (facesToUse, namesToUse) => {
    setBookingError('');
    let targetDrop = dropoff;
    if (!targetDrop) {
      const first = combinedSuggestions[0] || LOCAL_FALLBACK_PLACES[0];
      targetDrop = { name: first.name, lat: first.lat, lng: first.lng };
      setDropoff(targetDrop);
      setDropQuery(first.name);
    }
    setBookingBusy(true);
    try {
      await bookRide(targetDrop, selectedVehicle, passengerCount, facesToUse, namesToUse);
    } catch (err) {
      setBookingError(err.message || 'Could not confirm ride.');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleConfirmRide = async () => {
    setBookingError('');
    const verifiedFaces = passengerFaces.slice(0, passengerCount).filter(Boolean);
    if (verifiedFaces.length < passengerCount) {
      setPendingBookAfterScan(true);
      setPassengerScanOpen(true);
      return;
    }
    await executeBooking(verifiedFaces, passengerNames.slice(0, passengerCount));
  };

  const handleRebook = async (rec) => {
    const targetDrop = {
      name: `${rec.destination_name}, ${rec.destination_address}`,
      lat: rec.drop_lat,
      lng: rec.drop_lng,
    };
    setDropoff(targetDrop);
    setDropQuery(targetDrop.name);
    setSelectedVehicle(rec.vehicle_type);
    setWomenOnly(Boolean(rec.women_only));
    setActiveTab('home');
    setBookingBusy(true);
    try {
      await bookRide(targetDrop, rec.vehicle_type);
    } catch (err) {
      setBookingError(err.message);
    } finally {
      setBookingBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    setAuthMsg('');
    try {
      const res = await apiFetch('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneInput, role: 'rider' }),
      });
      setOtpRequested(true);
      setDemoOtpHint(res.demo_otp_hint || '');
      setOtpCodeInput(res.demo_otp_hint || '');
      setAuthMsg('OTP generated (also visible in Admin Console).');
    } catch (err) {
      setAuthMsg(err.message);
    }
  };

  const handleVerifyOtp = async () => {
    setAuthMsg('');
    try {
      const res = await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneInput, otp_code: otpCodeInput, role: 'rider' }),
      });
      localStorage.setItem('weeo_rider_jwt', res.token);
      setJwtLogged(true);
      setOtpRequested(false);
      setAuthMsg('Phone OTP verified! Signed JWT active.');
    } catch (err) {
      setAuthMsg(err.message);
    }
  };

  const handleSaveCodePhrase = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/settings/code-phrase', {
        method: 'POST',
        body: JSON.stringify({ phrase: phraseInput }),
      });
      setStealthCodePhrase(res.stealth_code_phrase);
      setPhraseSaved(true);
      setTimeout(() => setPhraseSaved(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-white text-black flex flex-col">
      {/* ================================================================
          HOME TAB: FULL-BLEED MAP + FLOATING UBER×OLA HEADER + DRAGGABLE BOTTOM SHEET
         ================================================================ */}
      {activeTab === 'home' && (
        <div className="relative flex-1 min-h-[calc(100vh-60px)] w-full overflow-hidden">
          {/* FULL-BLEED MAP */}
          <div className="absolute inset-0">
            <DualMap
              pickup={pickup}
              dropoff={dropoff}
              onPickupDrag={(coords) =>
                applyDetectedRealLocation(coords.lat, coords.lng, null, false)
              }
              drivers={drivers}
              womenOnly={womenOnly || selectedVehicle === 'Women-Only'}
              offlineMode={offlineMode}
              mapStyle={mapStyle}
              onMapStyleChange={setMapStyle}
              gpsLocateSeq={gpsLocateSeq}
              gpsAccuracyMeters={gpsAccuracyMeters}
              liveRiderLocation={liveRiderLocation}
              onLocateMe={detectLiveGps}
              activeRide={activeRide}
              onRouteComputed={(metrics) => setRouteMetrics(metrics)}
              onGoogleReady={attachGoogleAutocomplete}
            />
          </div>

          {/* FLOATING TOP HEADER BAR */}
          <div className="relative z-20 mx-auto max-w-lg px-3.5 pt-3 flex items-center justify-between gap-2">
            {/* Real Live Location + Whole-Patna Offline Area Jumper Pill */}
            <div className="relative max-w-[48%]">
              <button
                type="button"
                onClick={() => setPatnaMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md px-3 py-2 text-xs font-extrabold text-black shadow-soft max-w-full"
                title="Tap for My Live GPS or Jump to any Patna area offline"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-lime border border-black shrink-0 animate-pulse" />
                <span className="truncate">
                  {pickup.shortName || (usingLiveGps ? 'Live GPS' : 'Patna')}
                </span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              </button>

              {patnaMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-64 rounded-2xl bg-white p-2 shadow-float border border-zinc-200 max-h-72 overflow-y-auto z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setPatnaMenuOpen(false);
                      detectLiveGps();
                    }}
                    className="w-full flex items-center gap-2 rounded-xl bg-black text-lime px-3 py-2 text-xs font-black mb-1"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Use My Real Live GPS</span>
                  </button>
                  <div className="px-2 py-1 text-[10px] font-black uppercase text-zinc-400">
                    Whole Patna Offline (Street + Satellite)
                  </div>
                  {PATNA_OFFLINE_PLACES.map((bp) => (
                    <button
                      key={bp.short}
                      type="button"
                      onClick={() => {
                        setPatnaMenuOpen(false);
                        applyDetectedRealLocation(bp.lat, bp.lng, null, false);
                        setPickup({
                          name: bp.name,
                          shortName: bp.short,
                          lat: bp.lat,
                          lng: bp.lng,
                        });
                      }}
                      className="w-full text-left rounded-xl px-2.5 py-1.5 hover:bg-[#F3F3F3] text-xs font-bold text-black flex items-center justify-between"
                    >
                      <span className="truncate">{bp.short}</span>
                      <span className="text-[10px] text-zinc-400 ml-1 shrink-0">{bp.area}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Offline Mode Pill Toggle */}
              <button
                type="button"
                onClick={() => toggleOfflineMode(!offlineMode)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-2 text-[11px] font-extrabold shadow-soft transition ${
                  offlineMode
                    ? 'bg-black text-lime'
                    : 'bg-white/95 text-zinc-700'
                }`}
                title="Toggle Zero-WiFi Offline Edge Mode"
              >
                {offlineMode ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                <span>{offlineMode ? 'Offline' : 'Live'}</span>
              </button>

              {/* OLA LIME WOMEN-ONLY MODE PILL TOGGLE */}
              <button
                type="button"
                onClick={() => setWomenOnly((w) => !w)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-black shadow-soft transition ${
                  womenOnly
                    ? 'bg-lime text-black border border-black/15'
                    : 'bg-white/95 text-zinc-700'
                }`}
              >
                <Shield className="w-3.5 h-3.5 fill-current" />
                <span>Women-Only</span>
              </button>
            </div>
          </div>

          {/* REAL-TIME PASSENGER LIVE LOCATION HUD STRIP */}
          <div className="relative z-20 mx-auto max-w-lg px-3.5 mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md px-3 py-1.5 shadow-soft border border-zinc-200/80 min-w-0 flex-1">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-blue-600" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[10.5px] font-black text-black">
                  <span>
                    {liveGpsStatus === 'live'
                      ? 'YOUR LIVE GPS'
                      : liveGpsStatus === 'fallback'
                      ? 'APPROX LOCATION'
                      : 'LOCATING YOU...'}
                  </span>
                  <span className="font-mono font-bold text-zinc-500">
                    {liveRiderLocation.lat.toFixed(5)}, {liveRiderLocation.lng.toFixed(5)}
                  </span>
                  {liveRiderLocation.accuracy != null && (
                    <span className="rounded bg-lime px-1.5 py-0.2 text-[9.5px] font-black text-black">
                      ±{liveRiderLocation.accuracy}m
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {liveRiderLocation.address || pickup.name}
                  {liveRiderLocation.updatedAt ? ` • ${liveRiderLocation.updatedAt}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMapStyle((s) => (s === 'street' ? 'satellite' : 'street'))}
                className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[10px] font-black transition ${
                  mapStyle === 'satellite'
                    ? 'bg-lime text-black border border-black/15'
                    : 'bg-[#F3F3F3] text-black hover:bg-zinc-200'
                }`}
                title="Switch between Street Map and Satellite Imagery"
              >
                <Layers className="w-3 h-3" />
                <span>{mapStyle === 'satellite' ? 'Street' : 'Satellite'}</span>
              </button>
              <button
                type="button"
                onClick={detectLiveGps}
                className="shrink-0 rounded-xl bg-black px-2.5 py-1 text-[10px] font-black text-lime hover:bg-zinc-900"
                title="Refresh & Center on My Real-Time Location"
              >
                Locate Me
              </button>
            </div>
          </div>

          {/* Floating Trust Strip when Women-Only Active */}
          {womenOnly && !activeRide && (
            <div className="relative z-20 mx-auto max-w-lg px-3.5 mt-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-black/90 text-white px-3 py-1 text-[11px] font-bold shadow-sm">
                <span className="h-2 w-2 rounded-full bg-lime" />
                <span>{femaleDriversOnline} Verified Female Chauffeurs Nearby</span>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => setPrivacyOpen(true)}
                  className="text-lime underline font-extrabold"
                >
                  Edge Privacy
                </button>
              </div>
            </div>
          )}

          {/* DRAGGABLE UBER × OLA BOTTOM SHEET */}
          <div
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartYRef.current === null) return;
              const deltaY = (e.changedTouches?.[0]?.clientY ?? 0) - touchStartYRef.current;
              if (deltaY > 45) setSheetExpanded(false);
              if (deltaY < -45) setSheetExpanded(true);
              touchStartYRef.current = null;
            }}
            className="fixed bottom-[60px] inset-x-0 z-30 mx-auto max-w-lg rounded-t-3xl bg-white shadow-float border-t border-zinc-200/80 transition-all duration-300"
          >
            {/* Drag Handle */}
            <button
              type="button"
              onClick={() => setSheetExpanded((s) => !s)}
              className="w-full flex flex-col items-center pt-2.5 pb-1.5 focus:outline-none"
              aria-label="Toggle booking sheet height"
            >
              <span className="h-1.5 w-11 rounded-full bg-zinc-300" />
            </button>

            <div className="px-4 pb-4 max-h-[66vh] overflow-y-auto no-scrollbar">
              {activeRide ? (
                <ActiveRideDrawer
                  onOpenFaceVerify={() => setFaceModalOpen(true)}
                  onOpenFakeCall={() => setFakeCallOpen(true)}
                  onOpenCoPilot={() => setCoPilotOpen(true)}
                  onOpenFareBreakdown={(fb) => setFareModalData(fb || selectedFareObj)}
                  onOpenPrivacy={() => setPrivacyOpen(true)}
                />
              ) : (
                <>
                  {/* HERO "WHERE TO?" SEARCH BAR (Uber Style) */}
                  <div className="relative">
                    <div className="flex items-center gap-3 rounded-2xl bg-[#F3F3F3] px-4 py-3.5 border-2 border-transparent focus-within:border-black focus-within:bg-white transition">
                      <Search className="w-5 h-5 text-black stroke-[2.6] shrink-0" />
                      <input
                        ref={dropInputRef}
                        type="text"
                        value={dropQuery}
                        onFocus={() => {
                          setShowSuggestions(true);
                          setSheetExpanded(true);
                        }}
                        onChange={(e) => {
                          setDropQuery(e.target.value);
                          setShowSuggestions(true);
                          setSheetExpanded(true);
                        }}
                        placeholder="Where to?"
                        className="w-full bg-transparent text-base font-black text-black placeholder:text-zinc-500 focus:outline-none"
                      />
                      {dropQuery ? (
                        <button
                          type="button"
                          onClick={() => {
                            setDropQuery('');
                            setDropoff(null);
                          }}
                          className="text-xs font-extrabold text-zinc-500 hover:text-black"
                        >
                          Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSheetExpanded((s) => !s)}
                          className="rounded-lg bg-white p-1 text-black"
                        >
                          {sheetExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronUp className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>

                    {/* Autocomplete Dropdown */}
                    {showSuggestions && !googleAutocompleteRef.current && (
                      <div className="mt-1.5 rounded-2xl bg-white p-2 shadow-soft border border-zinc-200 max-h-48 overflow-y-auto">
                        {combinedSuggestions.map((item, idx) => (
                          <button
                            key={`${item.short}-${idx}`}
                            type="button"
                            onClick={() => handleSelectPlace(item)}
                            className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[#F3F3F3] transition"
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3F3F3] text-black">
                              <MapPin className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-black truncate">
                                {item.short}
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate">
                                {item.name}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Saved Places Chips (Home, Work, Favorites) */}
                  <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
                    {primarySavedPills.map((sp) => {
                      const Icon =
                        sp.category === 'home'
                          ? HomeIcon
                          : sp.category === 'work'
                          ? Briefcase
                          : Heart;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => handleSelectPlace(sp)}
                          className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[#F3F3F3] hover:bg-lime px-3.5 py-1.5 text-xs font-extrabold text-black transition"
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{sp.label}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCoPilotOpen(true)}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-black px-3.5 py-1.5 text-xs font-extrabold text-lime"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>AI Co-Pilot</span>
                    </button>
                  </div>

                  {sheetExpanded && (
                    <>
                      {/* Pickup Sub-row */}
                      <div className="mt-3 flex items-center justify-between rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2 w-2 rounded-xs bg-black shrink-0" />
                          <span className="text-zinc-500 shrink-0">Pickup:</span>
                          <span className="font-bold text-black truncate">{pickup.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={detectLiveGps}
                          className="ml-2 shrink-0 text-[11px] font-extrabold text-black underline"
                        >
                          GPS
                        </button>
                      </div>

                      {/* RIDE TYPE LIST (Auto, Bike, Mini, Sedan, SUV, Women-Only) */}
                      <div className="mt-3.5">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                            Select Ride • ₹0 Surge Guarantee
                          </span>
                          {selectedFareObj && (
                            <button
                              type="button"
                              onClick={() => setFareModalData(selectedFareObj)}
                              className="inline-flex items-center gap-1 text-xs font-extrabold text-black underline"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              Why ₹{selectedFareObj.total_fare}?
                            </button>
                          )}
                        </div>

                        <div className="space-y-2 max-h-[210px] overflow-y-auto pr-0.5">
                          {fares.map((item) => {
                            const isSelected = item.vehicle_type === selectedVehicle;
                            return (
                              <div
                                key={item.vehicle_type}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  setSelectedVehicle(item.vehicle_type);
                                  if (item.vehicle_type === 'Women-Only') setWomenOnly(true);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') setSelectedVehicle(item.vehicle_type);
                                }}
                                className={`flex items-center justify-between rounded-2xl px-3.5 py-2.5 cursor-pointer transition border-2 ${
                                  isSelected
                                    ? 'bg-lime/25 border-lime'
                                    : 'bg-white border-zinc-100 hover:bg-[#F3F3F3]'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <VehicleSvgIcon
                                    type={item.vehicle_type}
                                    active={isSelected}
                                    className="w-10 h-10 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="text-sm font-black text-black">
                                        {item.vehicle_type}
                                      </span>
                                      <span className="rounded-md bg-[#F3F3F3] px-1.5 py-0.5 text-[10px] font-extrabold text-zinc-700">
                                        {item.eta_min} min
                                      </span>
                                      <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600">
                                        Max {MAX_PASSENGERS_BY_VEHICLE[item.vehicle_type] || 4}
                                      </span>
                                      {item.vehicle_type === 'Women-Only' && (
                                        <span className="rounded-md bg-lime px-1.5 py-0.5 text-[10px] font-black text-black">
                                          Shield
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-zinc-500 truncate">
                                      {item.tagline}
                                    </p>
                                  </div>
                                </div>

                                <div className="text-right shrink-0 ml-2">
                                  <div className="text-base font-black text-black">
                                    ₹{item.total_fare}
                                  </div>
                                  {item.comparison?.aggregator_estimated_fare > item.total_fare && (
                                    <div className="text-[10px] text-zinc-400 line-through">
                                      ₹{item.comparison.aggregator_estimated_fare}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Visible In-Car Safety Camera Transparency & Payment Bar */}
                      <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-zinc-600">
                        <button
                          type="button"
                          onClick={() => setPrivacyOpen(true)}
                          className="inline-flex items-center gap-1.5 font-semibold hover:text-black"
                        >
                          <Video className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>
                            {selectedVehicle === 'Bike'
                              ? '2-Wheeler: GPS SafePulse + Phone Face Check (no cabin cam)'
                              : 'In-car safety camera active (RAM-only; SOS snapshots)'}
                          </span>
                        </button>

                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="rounded-lg bg-[#F3F3F3] px-2 py-1 text-xs font-extrabold text-black focus:outline-none"
                        >
                          <option value="UPI">UPI</option>
                          <option value="Card">Card</option>
                          <option value="Wallet">Wallet (₹{Math.round(envFlags.rider_wallet_inr)})</option>
                          <option value="Cash">Cash</option>
                        </select>
                      </div>

                      {/* Passenger Count Selection + Per-Vehicle Limit + Mandatory All-Passenger Face Verification */}
                      <div className="mt-3 rounded-2xl bg-[#F3F3F3] p-3 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Users className="w-4 h-4 text-black" />
                            <div>
                              <span className="text-xs font-black text-black">
                                Passengers (incl. you)
                              </span>
                              <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-zinc-600">
                                {selectedVehicle} Max {maxPassengersForVehicle}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const next = Math.max(1, passengerCount - 1);
                                setPassengerCount(next);
                                setPassengerFaces((prev) => prev.slice(0, next));
                                setPassengerNames((prev) => prev.slice(0, next));
                              }}
                              className="h-7 w-7 rounded-full bg-white flex items-center justify-center font-black hover:bg-zinc-200"
                            >
                              -
                            </button>
                            <span className="w-4 text-center text-sm font-black text-black">
                              {passengerCount}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setPassengerCount(Math.min(maxPassengersForVehicle, passengerCount + 1))
                              }
                              className="h-7 w-7 rounded-full bg-white flex items-center justify-center font-black hover:bg-zinc-200"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-200/80">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {passengerFaces.slice(0, passengerCount).filter(Boolean).length ===
                            passengerCount ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : (
                              <Camera className="w-4 h-4 text-black shrink-0" />
                            )}
                            <span className="text-[11px] font-bold text-zinc-700 truncate">
                              {passengerFaces.slice(0, passengerCount).filter(Boolean).length ===
                              passengerCount
                                ? `All ${passengerCount} passenger face(s) verified ✓`
                                : `Verify all ${passengerCount} passenger face(s) (${
                                    passengerFaces.slice(0, passengerCount).filter(Boolean).length
                                  }/${passengerCount})`}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingBookAfterScan(false);
                              setPassengerScanOpen(true);
                            }}
                            className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-black transition ${
                              passengerFaces.slice(0, passengerCount).filter(Boolean).length ===
                              passengerCount
                                ? 'bg-lime text-black'
                                : 'bg-black text-lime'
                            }`}
                          >
                            {passengerFaces.slice(0, passengerCount).filter(Boolean).length ===
                            passengerCount
                              ? 'Edit Faces'
                              : 'Scan Faces'}
                          </button>
                        </div>
                      </div>

                      {bookingError && (
                        <p className="mt-2 text-xs font-bold text-sos">{bookingError}</p>
                      )}


                      {/* BLACK FULL-WIDTH "CONFIRM RIDE" BUTTON */}
                      <button
                        type="button"
                        disabled={bookingBusy}
                        onClick={handleConfirmRide}
                        className="mt-3 w-full rounded-2xl bg-black py-4 px-5 text-sm font-black text-white hover:bg-zinc-900 active:scale-[0.99] disabled:opacity-55 transition flex items-center justify-between"
                      >
                        <span>
                          {bookingBusy
                            ? 'Matching Verified Chauffeur...'
                            : `Confirm ${selectedVehicle}`}
                        </span>
                        <span className="rounded-lg bg-lime px-2.5 py-1 text-xs font-black text-black">
                          ₹{selectedFareObj ? selectedFareObj.total_fare : '128'}
                        </span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================
          ACTIVITY TAB (Recent Rides + One-Tap Rebook)
         ================================================================ */}
      {activeTab === 'activity' && (
        <div className="mx-auto w-full max-w-lg px-4 pt-6 pb-24 space-y-3.5">
          <h1 className="text-2xl font-black tracking-tight text-black">Activity</h1>
          {activeRide && (
            <div className="rounded-2xl bg-black text-white p-4 flex items-center justify-between">
              <div>
                <span className="rounded bg-lime px-2 py-0.5 text-[10px] font-black text-black">
                  LIVE TRIP • PIN {activeRide.ride_pin}
                </span>
                <div className="mt-1.5 text-sm font-extrabold">{activeRide.drop_name}</div>
                <div className="text-xs text-zinc-400">
                  {activeRide.driver?.name} • ₹{activeRide.fare_inr}
                </div>
              </div>
              <button
                onClick={() => setActiveTab('home')}
                className="rounded-xl bg-lime px-3.5 py-2 text-xs font-black text-black"
              >
                Open Map
              </button>
            </div>
          )}

          {recentRides.map((trip) => (
            <div
              key={trip.id}
              className="rounded-2xl bg-[#F3F3F3] p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-black text-black truncate">
                  {trip.destination_name}
                </div>
                <div className="text-xs text-zinc-600 mt-0.5">
                  {trip.ride_date} • {trip.driver_name} • {trip.vehicle_type}
                </div>
                <div className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-lime px-2 py-0.5 text-[10px] font-black text-black">
                  ₹{trip.fare_inr} • ₹0 Surge
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRebook(trip)}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-black px-3.5 py-2.5 text-xs font-extrabold text-white"
              >
                <RotateCcw className="w-3.5 h-3.5 text-lime" />
                Rebook
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ================================================================
          OFFERS & ZERO-SURGE GUARANTEES TAB
         ================================================================ */}
      {activeTab === 'offers' && (
        <div className="mx-auto w-full max-w-lg px-4 pt-6 pb-24 space-y-3.5">
          <h1 className="text-2xl font-black tracking-tight text-black">
            Fair-Price & Wallet
          </h1>
          <div className="rounded-3xl bg-black text-white p-5 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-zinc-400">WeeO Fair Wallet</div>
              <div className="mt-1 text-3xl font-black text-lime">
                ₹{Math.round(envFlags.rider_wallet_inr)}
              </div>
            </div>
            <Wallet className="w-8 h-8 text-lime" />
          </div>

          <div className="rounded-2xl bg-[#F3F3F3] p-4 border-l-4 border-lime">
            <div className="text-xs font-black uppercase text-black">Anti-Surge Protocol</div>
            <h3 className="mt-1 text-base font-black text-black">
              ₹0 Dynamic Surge — Even at 11:30 PM or Heavy Rain
            </h3>
            <p className="mt-1 text-xs text-zinc-600 leading-relaxed">
              Every trip follows Base + (Distance × Fuel) + (Time × Fair Rate). Late-night trips add only a flat ₹20 bonus paid 100% to your verified female chauffeur.
            </p>
          </div>
        </div>
      )}

      {/* ================================================================
          ACCOUNT TAB (OTP Login, Rider Face Scan, Stealth Phrase, Privacy, Partner App — ZERO Admin Buttons!)
         ================================================================ */}
      {activeTab === 'account' && (
        <div className="mx-auto w-full max-w-lg px-4 pt-6 pb-24 space-y-3.5">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-black tracking-tight text-black">Account</h1>
            <span className="rounded-full bg-lime px-3 py-1 text-xs font-black text-black">
              {currentRiderUser ? `@${currentRiderUser.username} ✓` : jwtLogged ? 'JWT Verified ✓' : 'Rider Guest'}
            </span>
          </div>

          {/* Profile + Username/Password Login & Rider Face Scan */}
          <div className="rounded-2xl bg-[#F3F3F3] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-black text-lime font-black text-lg">
                  {(currentRiderUser?.full_name || 'P').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-black truncate">
                    {currentRiderUser?.full_name || 'Guest Rider'}
                  </h3>
                  <p className="text-xs text-zinc-600 truncate">
                    {currentRiderUser?.phone || phoneInput}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFaceModalOpen(true)}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-extrabold ${
                  riderVerified
                    ? 'bg-lime text-black'
                    : 'bg-black text-white'
                }`}
              >
                {riderVerified ? '✓ Women-Only Unlocked' : 'Face Scan Pass'}
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-black/10">
              <button
                type="button"
                onClick={() => setLoginModalOpen(true)}
                className="flex-1 rounded-xl bg-black py-2.5 text-xs font-extrabold text-lime hover:bg-zinc-900 transition"
              >
                {currentRiderUser ? 'Switch Rider / Login with Password' : 'Sign In / Create Account'}
              </button>
              {currentRiderUser && (
                <button
                  type="button"
                  onClick={() => {
                    logoutAccount('rider');
                    setJwtLogged(false);
                  }}
                  className="rounded-xl bg-white border border-black/15 px-3 py-2.5 text-xs font-extrabold text-black hover:bg-zinc-100"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>

          {/* Phone OTP Verification (Demo OTP synced to Admin Console) */}
          <div className="rounded-2xl border border-zinc-200 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-black text-black">
              <KeyRound className="w-4 h-4" />
              Phone OTP Verification (JWT Security)
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                className="flex-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-bold text-black focus:outline-none"
              />
              <button
                type="button"
                onClick={handleRequestOtp}
                className="rounded-xl bg-black px-3.5 py-2 text-xs font-extrabold text-lime"
              >
                Send OTP
              </button>
            </div>
            {otpRequested && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={otpCodeInput}
                  onChange={(e) => setOtpCodeInput(e.target.value)}
                  placeholder="6-digit OTP"
                  className="flex-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-mono font-bold text-black"
                />
                <button
                  type="button"
                  onClick={handleVerifyOtp}
                  className="rounded-xl bg-lime px-4 py-2 text-xs font-black text-black"
                >
                  Verify OTP
                </button>
              </div>
            )}
            {demoOtpHint && (
              <p className="text-[11px] text-zinc-500">
                Local Demo OTP: <strong className="font-mono text-black">{demoOtpHint}</strong>
              </p>
            )}
            {authMsg && <p className="text-[11px] font-bold text-emerald-700">{authMsg}</p>}
          </div>

          {/* Stealth SOS Secret Code-Phrase */}
          <form
            onSubmit={handleSaveCodePhrase}
            className="rounded-2xl border border-zinc-200 p-4 space-y-2"
          >
            <div className="flex items-center gap-2 text-xs font-black text-black">
              <Lock className="w-4 h-4" />
              Stealth SOS Secret Code-Phrase
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={phraseInput}
                onChange={(e) => setPhraseInput(e.target.value)}
                className="flex-1 rounded-xl bg-[#F3F3F3] px-3 py-2 text-xs font-bold text-black focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-black px-3.5 py-2 text-xs font-extrabold text-white"
              >
                {phraseSaved ? 'Saved ✓' : 'Save'}
              </button>
            </div>
          </form>

          {/* Privacy & Safety Guarantees Button */}
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="w-full flex items-center justify-between rounded-2xl bg-[#F3F3F3] p-4 text-left hover:bg-zinc-200/80 transition"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-black" />
              <div>
                <div className="text-xs font-black text-black">
                  Privacy, In-Car Camera & Edge-AI Guarantees
                </div>
                <div className="text-[11px] text-zinc-600">
                  Zero cloud video • AES-256 • 7-day auto-delete & permissions
                </div>
              </div>
            </div>
            <span className="text-xs font-black text-black">View →</span>
          </button>

          {/* Switch to Chauffeur / Driver Partner App (NO Admin button anywhere!) */}
          <Link
            to="/driver"
            className="block w-full rounded-2xl bg-black p-4 text-center text-xs font-black text-lime hover:bg-zinc-900 transition"
          >
            Open Driver / Chauffeur Partner App (/driver) →
          </Link>
        </div>
      )}

      {/* ================================================================
          4-TAB UBER-STYLE BOTTOM NAVIGATION BAR (Home, Activity, Offers, Account)
         ================================================================ */}
      <nav className="fixed bottom-0 inset-x-0 z-40 h-[60px] bg-white border-t border-zinc-200">
        <div className="mx-auto flex h-full max-w-lg items-center justify-around px-2">
          {[
            { id: 'home', label: 'Home', icon: HomeIcon },
            { id: 'activity', label: 'Activity', icon: Clock },
            { id: 'offers', label: 'Offers', icon: Tag },
            { id: 'account', label: 'Account', icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 px-4 py-1 text-[11px] font-extrabold transition ${
                  active ? 'text-black' : 'text-zinc-400 hover:text-zinc-700'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.6]' : 'stroke-[1.9]'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Safety Overlays */}
      <FairFareModal fare={fareModalData} onClose={() => setFareModalData(null)} />

      <FaceScanModal
        isOpen={faceModalOpen}
        mode={activeRide ? 'rider_verify_driver' : 'verify_rider'}
        ride={activeRide}
        driver={activeRide?.driver}
        onClose={() => setFaceModalOpen(false)}
        onSuccess={() => {
          if (!activeRide) setRiderVerified(true);
        }}
      />

      <FakeCallOverlay isOpen={fakeCallOpen} onClose={() => setFakeCallOpen(false)} />

      <SafetyCoPilotDrawer
        isOpen={coPilotOpen}
        onClose={() => setCoPilotOpen(false)}
        currentFare={selectedFareObj}
      />

      <PrivacySafetyModal isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <AuthLoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        role="rider"
        onSuccess={(u) => {
          setJwtLogged(true);
          if (u?.phone) setPhoneInput(u.phone);
        }}
      />

      <PassengerFaceCaptureModal
        isOpen={passengerScanOpen}
        onClose={() => {
          setPassengerScanOpen(false);
          setPendingBookAfterScan(false);
        }}
        mode="book_passengers"
        passengerCount={passengerCount}
        initialNames={passengerNames}
        initialFaces={passengerFaces}
        vehicleType={selectedVehicle}
        onComplete={({ faces, names }) => {
          setPassengerFaces(faces);
          setPassengerNames(names);
          if (pendingBookAfterScan) {
            setPendingBookAfterScan(false);
            executeBooking(faces, names);
          }
        }}
      />

      <SafetyCheckinPopup />
    </div>
  );
}
