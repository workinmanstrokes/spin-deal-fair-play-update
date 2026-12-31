// Spin & Deal — cloud-backed state stub (Firebase / Firestore).
// The server (Firestore) is the source of truth for wallet, XP, level, streak and
// missions. Local storage is a cache only — a locally edited balance is never
// trusted and is overwritten by the server value on sync.
// Firebase config is loaded from Vite env vars (VITE_FIREBASE_*). When unset,
// the app runs in local free-play mode using localStorage cache only so it can
// bundle and run out of the box without a committed firebase.config.js file.

import { initializeApp } from 'firebase/app';
import { getAnalytics, logEvent } from 'firebase/analytics';
import { getFirestore, doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';

const env = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const firebaseConfig = env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID
  ? {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
      measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
    }
  : null;

let app = null;
export let analytics = null;
export let db = null;

if (firebaseConfig) {
  try {
    app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    try {
      analytics = getAnalytics(app);
    } catch {
      // Analytics is optional (e.g. blocked or unsupported environment).
    }
  } catch (err) {
    console.error('Firebase initialization failed — running in local free-play mode.', err);
    app = null;
    db = null;
    analytics = null;
  }
}

export const isCloudEnabled = () => Boolean(db);

function safeLogEvent(name, params) {
  if (!analytics) return;
  try {
    logEvent(analytics, name, params);
  } catch {
    // Analytics is best-effort.
  }
}

const CACHE_KEY = 'spindeal.cache.v1';

export function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeCache(state) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...state, cachedAt: Date.now() }));
  } catch {
    // Cache is best-effort; the server is authoritative.
  }
}

function freshPlayerState() {
  return {
    coins: 1000,
    xp: 0,
    level: 1,
    streakDays: 0,
    lastDailyClaim: null,
    missions: {},
    personalBests: { biggestSlotWin: 0, bestBlackjack: 0, bestRoulette: 0 },
    weeklyChallenge: null,
    updatedAt: db ? serverTimestamp() : Date.now(),
  };
}

function readLocalPlayerState() {
  const cached = readCache();
  if (cached && typeof cached.coins === 'number') {
    return {
      ...freshPlayerState(),
      ...cached,
      personalBests: {
        biggestSlotWin: 0,
        bestBlackjack: 0,
        bestRoulette: 0,
        ...(cached.personalBests || {}),
      },
      missions: cached.missions || {},
    };
  }
  const fresh = freshPlayerState();
  writeCache(fresh);
  return fresh;
}

async function ensurePlayerDoc(playerId) {
  const ref = doc(db, 'players', playerId);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    const fresh = freshPlayerState();
    await setDoc(ref, fresh);
    writeCache(fresh);
    return { ref, data: fresh };
  }
  return { ref, data: snap.data() };
}

// Load the player's authoritative state from Firestore, falling back to a local
// free-play state when Firebase is unconfigured.
export async function loadPlayerState(playerId) {
  if (!db) return readLocalPlayerState();
  const { data } = await ensurePlayerDoc(playerId);
  writeCache(data);
  return data;
}

// Every balance change goes through the server when configured. Callers pass
// the delta and the reason; the server value is re-read after the write so the
// UI shows the authoritative number, never a locally computed one.
// NOTE: this is a client read-modify-write, not a transaction — good enough for
// a free-play stub, but before any purchase work it must become a Firestore
// transaction or Cloud Function; see docs/release-pack.md.
export async function applyBalanceDelta(playerId, delta, reason) {
  if (!db) {
    const current = readLocalPlayerState();
    const next = Math.max(0, (current.coins || 0) + delta);
    writeCache({ ...current, coins: next });
    return next;
  }
  const ref = doc(db, 'players', playerId);
  const snap = await getDoc(ref);
  const current = snap.exists() ? snap.data() : { coins: 1000 };
  const next = Math.max(0, (current.coins || 0) + delta);
  await updateDoc(ref, { coins: next, updatedAt: serverTimestamp() });
  safeLogEvent('balance_change', { delta, reason, balance_after: next });
  writeCache({ ...current, coins: next });
  return next;
}

export function logSlotSpin({ bet, win, variant, freeSpins }) {
  safeLogEvent('slot_spin', { bet, win, variant, free_spins: !!freeSpins, net: win - bet });
}

export function logTableGame({ game, outcome, bet, win }) {
  safeLogEvent('table_game', { game, outcome, bet, win, net: win - bet });
}

export function logDailyClaim({ streakDays, coins, xp }) {
  safeLogEvent('daily_claim', { streak_days: streakDays, coins, xp });
}

// Personal bests: only the server value counts, and it only ever goes up.
// game is 'slot' | 'blackjack' | 'roulette'. Returns the stored best.
export async function savePersonalBest(playerId, game, value) {
  const key = { slot: 'biggestSlotWin', blackjack: 'bestBlackjack', roulette: 'bestRoulette' }[game];
  if (!key) throw new Error(`Unknown game for personal best: ${game}`);
  if (!db) {
    const data = readLocalPlayerState();
    const bests = data.personalBests || { biggestSlotWin: 0, bestBlackjack: 0, bestRoulette: 0 };
    if (value <= (bests[key] || 0)) return bests[key] || 0;
    const nextBests = { ...bests, [key]: value };
    writeCache({ ...data, personalBests: nextBests });
    return value;
  }
  const { ref, data } = await ensurePlayerDoc(playerId);
  const bests = data.personalBests || { biggestSlotWin: 0, bestBlackjack: 0, bestRoulette: 0 };
  if (value <= (bests[key] || 0)) return bests[key] || 0;
  const nextBests = { ...bests, [key]: value };
  await updateDoc(ref, { personalBests: nextBests, updatedAt: serverTimestamp() });
  safeLogEvent('personal_best', { game, value });
  writeCache({ ...data, personalBests: nextBests });
  return value;
}

// Weekly challenge record: the biggest single-week slot win. Same rule as
// personal bests — server-side, only ever goes up. Returns the stored record.
export async function saveWeeklyChallenge(playerId, value) {
  if (!db) {
    const data = readLocalPlayerState();
    if (value <= (data.weeklyChallenge || 0)) return data.weeklyChallenge || 0;
    writeCache({ ...data, weeklyChallenge: value });
    return value;
  }
  const { ref, data } = await ensurePlayerDoc(playerId);
  if (value <= (data.weeklyChallenge || 0)) return data.weeklyChallenge || 0;
  await updateDoc(ref, { weeklyChallenge: value, updatedAt: serverTimestamp() });
  safeLogEvent('weekly_challenge', { value });
  writeCache({ ...data, weeklyChallenge: value });
  return value;
}

// Daily streak claim: pays the escalating reward for streak day `streakDays`
// and records the claim so the same day cannot be claimed twice. Returns
// { alreadyClaimed, streakDays, coins }.
export async function claimDailyReward(playerId, streakDays, reward) {
  if (!db) {
    const data = readLocalPlayerState();
    const today = new Date().toISOString().slice(0, 10);
    if (data.lastDailyClaim === today) {
      return { alreadyClaimed: true, streakDays: data.streakDays || 0, coins: data.coins || 0 };
    }
    const next = {
      coins: Math.max(0, (data.coins || 0) + reward.coins),
      xp: (data.xp || 0) + reward.xp,
      streakDays,
      lastDailyClaim: today,
      updatedAt: Date.now(),
    };
    writeCache({ ...data, ...next });
    return { alreadyClaimed: false, ...next };
  }
  const { ref, data } = await ensurePlayerDoc(playerId);
  const today = new Date().toISOString().slice(0, 10);
  if (data.lastDailyClaim === today) {
    return { alreadyClaimed: true, streakDays: data.streakDays || 0, coins: data.coins || 0 };
  }
  const next = {
    coins: Math.max(0, (data.coins || 0) + reward.coins),
    xp: (data.xp || 0) + reward.xp,
    streakDays,
    lastDailyClaim: today,
    updatedAt: serverTimestamp(),
  };
  await updateDoc(ref, next);
  logDailyClaim({ streakDays, coins: reward.coins, xp: reward.xp });
  writeCache({ ...data, ...next });
  return { alreadyClaimed: false, ...next };
}

// Mission completion: marks one daily mission done for today and pays its
// stated reward. The server record is the completion state — the client never
// grants a reward twice for the same mission on the same day.
export async function completeMission(playerId, missionId, reward) {
  if (!db) {
    const data = readLocalPlayerState();
    const today = new Date().toISOString().slice(0, 10);
    const key = `${today}:${missionId}`;
    if (data.missions?.[key]) return { alreadyDone: true, coins: data.coins || 0 };
    const next = {
      coins: Math.max(0, (data.coins || 0) + reward.coins),
      xp: (data.xp || 0) + reward.xp,
      missions: { ...(data.missions || {}), [key]: true },
      updatedAt: Date.now(),
    };
    writeCache({ ...data, coins: next.coins, xp: next.xp, missions: next.missions });
    return { alreadyDone: false, coins: next.coins };
  }
  const { ref, data } = await ensurePlayerDoc(playerId);
  const today = new Date().toISOString().slice(0, 10);
  const key = `${today}:${missionId}`;
  if (data.missions?.[key]) return { alreadyDone: true, coins: data.coins || 0 };
  const next = {
    coins: Math.max(0, (data.coins || 0) + reward.coins),
    xp: (data.xp || 0) + reward.xp,
    missions: { ...(data.missions || {}), [key]: true },
    updatedAt: serverTimestamp(),
  };
  await updateDoc(ref, next);
  safeLogEvent('mission_complete', { mission_id: missionId, coins: reward.coins, xp: reward.xp });
  writeCache({ ...data, coins: next.coins, xp: next.xp, missions: next.missions });
  return { alreadyDone: false, coins: next.coins };
}
