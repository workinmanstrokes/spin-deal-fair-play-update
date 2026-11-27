// Spin & Deal — cloud-backed state stub (Firebase / Firestore).
// The server (Firestore) is the source of truth for wallet, XP, level, streak and
// missions. Local storage is a cache only — a locally edited balance is never
// trusted and is overwritten by the server value on sync.
// Firebase config lives in src/firebase.config.js (NOT committed — copy the
// example values from firebase.config.example.js). Analytics + Crashlytics log every
// spin, hand and session with outcome and balance delta (crash reporting lives
// in crash.js — the web SDK has no Crashlytics, so errors go out as Analytics
// app_exception events; see docs/release-pack.md for the native step).

import { initializeApp } from 'firebase/app';
import { getAnalytics, logEvent } from 'firebase/analytics';
import { getFirestore, doc, getDoc, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { firebaseConfig } from './firebase.config.js';

const app = initializeApp(firebaseConfig);
export const analytics = getAnalytics(app);
export const db = getFirestore(app);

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
    updatedAt: serverTimestamp(),
  };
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

// Load the player's authoritative state from Firestore, falling back to the
// (stale, untrusted) cache only while offline. The cache never writes back.
export async function loadPlayerState(playerId) {
  const { data } = await ensurePlayerDoc(playerId);
  writeCache(data);
  return data;
}

// Every balance change goes through the server. Callers pass the delta and the
// reason; the server value is re-read after the write so the UI shows the
// authoritative number, never a locally computed one.
// NOTE: this is a client read-modify-write, not a transaction — good enough for
// a free-play stub, but before any purchase work it must become a Firestore
// transaction or Cloud Function; see docs/release-pack.md.
export async function applyBalanceDelta(playerId, delta, reason) {
  const ref = doc(db, 'players', playerId);
  const snap = await getDoc(ref);
  const current = snap.exists() ? snap.data() : { coins: 1000 };
  const next = Math.max(0, (current.coins || 0) + delta);
  await updateDoc(ref, { coins: next, updatedAt: serverTimestamp() });
  logEvent(analytics, 'balance_change', { delta, reason, balance_after: next });
  writeCache({ ...current, coins: next });
  return next;
}

export function logSlotSpin({ bet, win, variant, freeSpins }) {
  logEvent(analytics, 'slot_spin', { bet, win, variant, free_spins: !!freeSpins, net: win - bet });
}

export function logTableGame({ game, outcome, bet, win }) {
  logEvent(analytics, 'table_game', { game, outcome, bet, win, net: win - bet });
}

export function logDailyClaim({ streakDays, coins, xp }) {
  logEvent(analytics, 'daily_claim', { streak_days: streakDays, coins, xp });
}

// Personal bests: only the server value counts, and it only ever goes up.
// game is 'slot' | 'blackjack' | 'roulette'. Returns the stored best.
export async function savePersonalBest(playerId, game, value) {
  const key = { slot: 'biggestSlotWin', blackjack: 'bestBlackjack', roulette: 'bestRoulette' }[game];
  if (!key) throw new Error(`Unknown game for personal best: ${game}`);
  const { ref, data } = await ensurePlayerDoc(playerId);
  const bests = data.personalBests || { biggestSlotWin: 0, bestBlackjack: 0, bestRoulette: 0 };
  if (value <= (bests[key] || 0)) return bests[key] || 0;
  const nextBests = { ...bests, [key]: value };
  await updateDoc(ref, { personalBests: nextBests, updatedAt: serverTimestamp() });
  logEvent(analytics, 'personal_best', { game, value });
  writeCache({ ...data, personalBests: nextBests });
  return value;
}

// Weekly challenge record: the biggest single-week slot win. Same rule as
// personal bests — server-side, only ever goes up. Returns the stored record.
export async function saveWeeklyChallenge(playerId, value) {
  const { ref, data } = await ensurePlayerDoc(playerId);
  if (value <= (data.weeklyChallenge || 0)) return data.weeklyChallenge || 0;
  await updateDoc(ref, { weeklyChallenge: value, updatedAt: serverTimestamp() });
  logEvent(analytics, 'weekly_challenge', { value });
  writeCache({ ...data, weeklyChallenge: value });
  return value;
}

// Daily streak claim: pays the escalating reward for streak day `streakDays`
// and records the claim so the same day cannot be claimed twice. Returns
// { alreadyClaimed, streakDays, coins }.
export async function claimDailyReward(playerId, streakDays, reward) {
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
  logEvent(analytics, 'mission_complete', { mission_id: missionId, coins: reward.coins, xp: reward.xp });
  writeCache({ ...data, coins: next.coins, xp: next.xp, missions: next.missions });
  return { alreadyDone: false, coins: next.coins };
}
