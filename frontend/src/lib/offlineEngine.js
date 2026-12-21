// 100% Offline Whole-Patna Street-Graph Router, Patna Landmarks Gazetteer & 16kHz Mono WAV Recorder

export const PATNA_OFFLINE_PLACES = [
  { short: 'Gandhi Maidan', name: 'Gandhi Maidan, Fraser Road Area, Patna, Bihar', area: 'Central Patna', lat: 25.6185, lng: 85.1447 },
  { short: 'Patna Junction', name: 'Patna Junction Railway Station, Fraser Road, Patna', area: 'Fraser Road', lat: 25.6033, lng: 85.1376 },
  { short: 'Patna Airport (JAY)', name: 'Jay Prakash Narayan International Airport, Patna', area: 'Sheikhpura', lat: 25.5913, lng: 85.0880 },
  { short: 'Boring Road Crossing', name: 'Boring Road Crossing, Sri Krishnapuri, Patna', area: 'Boring Road', lat: 25.6155, lng: 85.1197 },
  { short: 'Kankarbagh Main Rd', name: 'Kankarbagh Main Road, Lohia Nagar, Patna', area: 'Kankarbagh', lat: 25.5976, lng: 85.1583 },
  { short: 'Bailey Road (Nehru Path)', name: 'Bailey Road, Raja Bazar, Sheikhpura, Patna', area: 'Bailey Road', lat: 25.6090, lng: 85.0956 },
  { short: 'AIIMS Patna', name: 'AIIMS Phulwari Sharif, Patna', area: 'Phulwari Sharif', lat: 25.5620, lng: 85.0419 },
  { short: 'NIT Patna', name: 'NIT Patna, Ashok Rajpath, Patna', area: 'Mahendru', lat: 25.6207, lng: 85.1720 },
  { short: 'Danapur Cantt', name: 'Danapur Junction & Cantonment, Patna', area: 'Danapur', lat: 25.5819, lng: 85.0450 },
  { short: 'Saguna More', name: 'Saguna More, Danapur, Bailey Road, Patna', area: 'Danapur', lat: 25.6181, lng: 85.0416 },
  { short: 'P&M Mall, Patliputra', name: 'P&M Mall, Patliputra Industrial Area, Patna', area: 'Patliputra', lat: 25.6305, lng: 85.1072 },
  { short: 'City Centre Mall', name: 'City Centre Mall, Buddha Marg, Patna', area: 'Lodipur', lat: 25.6128, lng: 85.1342 },
  { short: 'Rajendra Nagar Terminal', name: 'Rajendra Nagar Terminal, Kankarbagh, Patna', area: 'Rajendra Nagar', lat: 25.6019, lng: 85.1656 },
  { short: 'PMCH Hospital', name: 'Patna Medical College & Hospital, Ashok Rajpath, Patna', area: 'Bankipur', lat: 25.6214, lng: 85.1606 },
  { short: 'IGIMS Hospital', name: 'IGIMS Hospital, Sheikhpura, Patna', area: 'Sheikhpura', lat: 25.6114, lng: 85.0871 },
  { short: 'Eco Park', name: 'Rajdhani Vatika (Eco Park), Strand Road, Patna', area: 'Secretariat', lat: 25.6030, lng: 85.1159 },
  { short: 'Patna Zoo', name: 'Sanjay Gandhi Biological Park, Bailey Road, Patna', area: 'Rajbansi Nagar', lat: 25.6020, lng: 85.1016 },
  { short: 'Patliputra Junction', name: 'Patliputra Railway Station, Rukanpura, Patna', area: 'Rukanpura', lat: 25.6197, lng: 85.0725 },
  { short: 'Marine Drive (JP Ganga Path)', name: 'JP Ganga Path, Digha-PMCH Riverfront, Patna', area: 'Digha', lat: 25.6365, lng: 85.1210 },
  { short: 'Dakbunglow Crossing', name: 'Dakbunglow Chowk, Fraser Road, Patna', area: 'Central Patna', lat: 25.6104, lng: 85.1371 },
  { short: 'Income Tax Golambar', name: 'Income Tax Golambar, Nehru Path, Patna', area: 'Kidwaipuri', lat: 25.6113, lng: 85.1277 },
  { short: 'Rajiv Nagar', name: 'Rajiv Nagar Road No. 24, Patna', area: 'Rajiv Nagar', lat: 25.6285, lng: 85.0915 },
  { short: 'Anisabad Golambar', name: 'Anisabad More, NH-139, Patna', area: 'Anisabad', lat: 25.5767, lng: 85.0937 },
  { short: 'Patna Sahib', name: 'Takht Sri Patna Sahib, Patna City', area: 'Patna City', lat: 25.5993, lng: 85.2297 },
  { short: 'Zero Mile / ISBT', name: 'Patliputra Bus Terminal (ISBT), Zero Mile, Patna', area: 'Kankarbagh South', lat: 25.5790, lng: 85.1820 },
  { short: 'Kurji Holy Family', name: 'Kurji More, Digha Road, Patna', area: 'Kurji', lat: 25.6382, lng: 85.1079 },
  { short: "Patna Women's College", name: "Patna Women's College, Bailey Road, Patna", area: 'Bailey Road', lat: 25.6122, lng: 85.1225 },
  { short: 'Bihar Museum', name: 'Bihar Museum, Bailey Road, Patna', area: 'Kidwaipuri', lat: 25.6075, lng: 85.1213 },
  { short: 'Golghar', name: 'Golghar Heritage Site, Gandhi Maidan West, Patna', area: 'Central Patna', lat: 25.6203, lng: 85.1394 },
  { short: 'Agamkuan', name: 'Agamkuan Overbridge, Gulzarbagh, Patna', area: 'Gulzarbagh', lat: 25.5956, lng: 85.1973 },
];

const DELHI_ROAD_NODES = [
  { id: 'gm', name: 'Gandhi Maidan', lat: 25.6185, lng: 85.1447 },
  { id: 'pj', name: 'Patna Junction', lat: 25.6033, lng: 85.1376 },
  { id: 'dk', name: 'Dakbunglow', lat: 25.6104, lng: 85.1371 },
  { id: 'itg', name: 'Income Tax Golambar', lat: 25.6113, lng: 85.1277 },
  { id: 'br', name: 'Boring Road', lat: 25.6155, lng: 85.1197 },
  { id: 'bm', name: 'Bihar Museum', lat: 25.6075, lng: 85.1213 },
  { id: 'bailey', name: 'Bailey Road', lat: 25.6090, lng: 85.0956 },
  { id: 'zoo', name: 'Patna Zoo', lat: 25.6020, lng: 85.1016 },
  { id: 'air', name: 'Patna Airport', lat: 25.5913, lng: 85.0880 },
  { id: 'anis', name: 'Anisabad', lat: 25.5767, lng: 85.0937 },
  { id: 'aiims', name: 'AIIMS Patna', lat: 25.5620, lng: 85.0419 },
  { id: 'dan', name: 'Danapur Cantt', lat: 25.5819, lng: 85.0450 },
  { id: 'sag', name: 'Saguna More', lat: 25.6181, lng: 85.0416 },
  { id: 'ptl', name: 'Patliputra Mall', lat: 25.6305, lng: 85.1072 },
  { id: 'md', name: 'Marine Drive', lat: 25.6365, lng: 85.1210 },
  { id: 'kkb', name: 'Kankarbagh', lat: 25.5976, lng: 85.1583 },
  { id: 'rnt', name: 'Rajendra Nagar', lat: 25.6019, lng: 85.1656 },
  { id: 'nit', name: 'NIT Patna', lat: 25.6207, lng: 85.1720 },
  { id: 'isbt', name: 'Zero Mile ISBT', lat: 25.5790, lng: 85.1820 },
  { id: 'agm', name: 'Agamkuan', lat: 25.5956, lng: 85.1973 },
  { id: 'sahib', name: 'Patna Sahib', lat: 25.5993, lng: 85.2297 },
];

const DELHI_EDGES = {
  gm: ['dk', 'nit', 'br', 'md'],
  dk: ['gm', 'pj', 'itg'],
  pj: ['dk', 'kkb', 'itg', 'anis'],
  itg: ['dk', 'pj', 'br', 'bm'],
  br: ['gm', 'itg', 'ptl', 'bailey'],
  bm: ['itg', 'zoo', 'bailey'],
  bailey: ['br', 'bm', 'zoo', 'air', 'sag', 'ptl'],
  zoo: ['bm', 'bailey', 'air'],
  air: ['zoo', 'bailey', 'anis', 'aiims'],
  anis: ['pj', 'air', 'aiims', 'isbt'],
  aiims: ['air', 'anis', 'dan'],
  dan: ['aiims', 'sag'],
  sag: ['dan', 'bailey', 'ptl'],
  ptl: ['br', 'bailey', 'sag', 'md'],
  md: ['ptl', 'gm', 'nit'],
  kkb: ['pj', 'rnt', 'isbt'],
  rnt: ['kkb', 'nit', 'agm'],
  nit: ['gm', 'md', 'rnt', 'agm'],
  isbt: ['kkb', 'anis', 'agm'],
  agm: ['isbt', 'rnt', 'nit', 'sahib'],
  sahib: ['agm'],
};

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function nearestNode(lat, lng) {
  let best = null;
  let bestD = Infinity;
  DELHI_ROAD_NODES.forEach((n) => {
    const d = haversineKm(lat, lng, n.lat, n.lng);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  });
  return { node: best, distKm: bestD };
}

function shortestNodePath(startId, endId) {
  if (startId === endId) return [startId];
  const queue = [[startId]];
  const visited = new Set([startId]);
  while (queue.length > 0) {
    const path = queue.shift();
    const curr = path[path.length - 1];
    for (const nxt of DELHI_EDGES[curr] || []) {
      if (nxt === endId) return [...path, nxt];
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push([...path, nxt]);
      }
    }
  }
  return [startId, endId];
}

function densifyWaypoints(waypoints) {
  const out = [];
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const [lat1, lng1] = waypoints[i];
    const [lat2, lng2] = waypoints[i + 1];
    const segKm = haversineKm(lat1, lng1, lat2, lng2);
    const steps = Math.max(8, Math.min(35, Math.round(segKm * 12)));
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const microCurve = Math.sin(t * Math.PI) * 0.04;
      const dlat = lat2 - lat1;
      const dlng = lng2 - lng1;
      out.push([
        Number((lat1 + dlat * t - dlng * microCurve).toFixed(6)),
        Number((lng1 + dlng * t + dlat * microCurve).toFixed(6)),
      ]);
    }
  }
  out.push(waypoints[waypoints.length - 1]);
  return out;
}

/**
 * Computes a realistic multi-turn arterial street polyline 100% offline in < 2ms.
 */
export function computeOfflineStreetRoute(pickup, dropoff) {
  const nearStart = nearestNode(pickup.lat, pickup.lng);
  const nearEnd = nearestNode(dropoff.lat, dropoff.lng);
  const nodeMap = Object.fromEntries(DELHI_ROAD_NODES.map((n) => [n.id, n]));

  let waypoints = [[pickup.lat, pickup.lng]];

  if (nearStart.distKm < 6 && nearEnd.distKm < 6) {
    const ids = shortestNodePath(nearStart.node.id, nearEnd.node.id);
    ids.forEach((id) => {
      const nd = nodeMap[id];
      if (nd) waypoints.push([nd.lat, nd.lng]);
    });
  } else {
    // Generic multi-avenue L-grid + arterial diagonal for any live GPS city in India
    const mid1 = [
      pickup.lat + (dropoff.lat - pickup.lat) * 0.35,
      pickup.lng + (dropoff.lng - pickup.lng) * 0.18,
    ];
    const mid2 = [
      pickup.lat + (dropoff.lat - pickup.lat) * 0.72,
      pickup.lng + (dropoff.lng - pickup.lng) * 0.82,
    ];
    waypoints.push(mid1, mid2);
  }
  waypoints.push([dropoff.lat, dropoff.lng]);

  const polyline = densifyWaypoints(waypoints);
  let totalKm = 0;
  for (let i = 1; i < polyline.length; i += 1) {
    totalKm += haversineKm(polyline[i - 1][0], polyline[i - 1][1], polyline[i][0], polyline[i][1]);
  }
  const distance_km = Number(Math.max(1.2, totalKm).toFixed(2));
  const duration_min = Number(Math.max(4, (distance_km / 24) * 60).toFixed(1));

  return { polyline, distance_km, duration_min, offline_generated: true };
}

/**
 * Local JS Zero-Surge Open-Formula Fare Calculator (Used if device is 100% standalone offline)
 */
export function calculateOfflineFares(rates, distanceKm, durationMin, isNight = false) {
  return (rates || []).map((r) => {
    const base = Number(r.base_fare);
    const distCost = Number((distanceKm * Number(r.fuel_rate_per_km)).toFixed(2));
    const durCost = Number((durationMin * Number(r.time_rate_per_min)).toFixed(2));
    const nightBonus = isNight ? Number(r.night_driver_bonus || 20) : 0;
    const subtotal = base + distCost + durCost;
    const total = Math.round(subtotal + nightBonus);
    const fee = r.platform_fee_mode === 'flat_5' ? 5 : Number(Math.max(5, subtotal * 0.05).toFixed(2));
    const payout = Number((total - fee).toFixed(2));
    const sharePct = Number(((payout / Math.max(1, total)) * 100).toFixed(1));
    const mult = isNight ? 2.35 : 1.35;
    const aggFare = Math.round(subtotal * mult);

    return {
      vehicle_type: r.vehicle_type,
      display_name: r.display_name,
      tagline: r.tagline,
      capacity: r.capacity,
      eta_min: r.eta_min,
      distance_km: distanceKm,
      duration_min: durationMin,
      is_night: isNight,
      base_fare: base,
      fuel_rate_per_km: Number(r.fuel_rate_per_km),
      time_rate_per_min: Number(r.time_rate_per_min),
      distance_cost: distCost,
      duration_cost: durCost,
      night_driver_bonus: nightBonus,
      platform_surge_inr: 0,
      surge_multiplier: 1.0,
      total_fare: total,
      platform_fee: fee,
      platform_fee_label:
        r.platform_fee_mode === 'flat_5' ? 'Flat ₹5 Platform Fee' : '5% Transparent Maintenance',
      driver_payout: payout,
      driver_share_pct: sharePct,
      formula_expression: `₹${base} Base + (${distanceKm} km × ₹${r.fuel_rate_per_km}) + (${Math.round(
        durationMin
      )} min × ₹${r.time_rate_per_min})${isNight ? ` + ₹${nightBonus} Night Bonus` : ''}`,
      comparison: {
        aggregator_surge_multiplier: mult,
        aggregator_estimated_fare: aggFare,
        aggregator_commission_pct: 30,
        aggregator_driver_gets: Math.round(aggFare * 0.7),
        rider_saves_inr: Math.max(0, aggFare - total),
      },
    };
  });
}

/**
 * Records 16kHz Mono 16-bit PCM WAV audio directly in browser memory (Base64)
 * so local Vosk STT on the laptop can transcribe speech 100% offline with zero Wi-Fi!
 */
export async function recordOfflineWavBase64(durationMs = 3400) {
  if (!navigator?.mediaDevices?.getUserMedia) {
    throw new Error('Microphone requires HTTPS or localhost.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: 16000 });
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];

  processor.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  source.connect(processor);
  processor.connect(ctx.destination);

  await new Promise((r) => setTimeout(r, durationMs));

  processor.disconnect();
  source.disconnect();
  stream.getTracks().forEach((t) => t.stop());
  const actualRate = ctx.sampleRate || 16000;
  await ctx.close().catch(() => {});

  // Flatten float32 samples & convert to 16-bit PCM WAV
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const pcm = new Int16Array(totalLen);
  let offset = 0;
  chunks.forEach((c) => {
    for (let i = 0; i < c.length; i += 1) {
      const s = Math.max(-1, Math.min(1, c[i]));
      pcm[offset + i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    offset += c.length;
  });

  const wavBuffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(wavBuffer);
  const writeStr = (pos, str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, actualRate, true);
  view.setUint32(28, actualRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);

  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(44 + i * 2, pcm[i], true);
  }

  const bytes = new Uint8Array(wavBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
