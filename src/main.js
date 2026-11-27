// Spin & Deal — app wiring: routing, wallet/XP display, daily streak & missions,
// responsible-play session reminder. All balances come from cloud.js (Firestore
// is authoritative); localStorage is cache only.

import { spinReels, evaluateSpin, SYMBOLS } from './slot.js';
import {
  analytics,
  loadPlayerState,
  applyBalanceDelta,
  logSlotSpin,
  savePersonalBest,
  saveWeeklyChallenge,
  claimDailyReward,
  completeMission,
} from './cloud.js';
import { initCrashReporting } from './crash.js';

const PLAYER_ID = 'local-player'; // replaced by the signed-in uid once auth lands
const SESSION_REMINDER_MINUTES = 30;

const state = {
  player: null,
  variant: 'classic',
  freeSpinsLeft: 0,
  sessionStart: Date.now(),
  reminderShown: false,
  missionProgress: { spins: 0, biggestWin: 0 },
};

const $ = (id) => document.getElementById(id);
const todayKey = () => new Date().toISOString().slice(0, 10);
const yesterdayKey = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

function renderWallet() {
  if (!state.player) return;
  $('wallet-balance').textContent = state.player.coins.toLocaleString();
  $('xp-level').textContent = String(state.player.level);
  $('streak-line').textContent =
    `Streak: ${state.player.streakDays} day${state.player.streakDays === 1 ? '' : 's'} · ` +
    `Next reward grows with your streak — claim it below.`;
}

function renderStreakCalendar() {
  const cal = $('streak-calendar');
  if (!cal || !state.player) return;
  const claimedToday = state.player.lastDailyClaim === todayKey();
  cal.innerHTML = '';
  for (let day = 1; day <= 7; day++) {
    const box = document.createElement('span');
    box.className = 'cal-day' + (day <= state.player.streakDays ? ' done' : '');
    const reward = streakReward(day);
    box.textContent = `Day ${day} · ${reward.coins}🪙`;
    box.title = `Day ${day}: ${reward.coins} coins + ${reward.xp} XP` + (day <= state.player.streakDays ? ' — claimed' : '');
    cal.appendChild(box);
  }
  const btn = $('claim-daily-btn');
  if (btn) {
    btn.disabled = claimedToday;
    btn.textContent = claimedToday
      ? `Claimed — come back tomorrow`
      : `Claim day ${nextStreakDay()} reward`;
  }
}

function renderMissions() {
  const list = $('mission-list');
  if (!list || !state.player) return;
  const missions = missionsForDate();
  const done = state.player.missions || {};
  const today = todayKey();
  list.innerHTML = '';
  for (const m of missions) {
    const key = `${today}:${m.id}`;
    const isDone = !!done[key];
    // Blackjack/roulette tables are not in the UI yet (milestone 3) — their
    // missions are shown, not completable, so the state is never faked.
    const playable = m.game === 'slots';
    const row = document.createElement('div');
    row.className = 'mission' + (isDone ? ' done' : '');
    row.textContent = `${isDone ? '✓ ' : '• '}${m.text} — ${m.reward.coins} coins, ${m.reward.xp} XP` +
      (isDone ? ' — done' : playable ? '' : ' — table coming soon');
    list.appendChild(row);
  }
}

function renderRecords() {
  const el = $('records-list');
  if (!el || !state.player) return;
  const bests = state.player.personalBests || {};
  const fmt = (v) => (v ? `${v.toLocaleString()} coins` : '—');
  el.innerHTML =
    `<div>Biggest slot win: <strong>${fmt(bests.biggestSlotWin)}</strong></div>` +
    `<div>Best blackjack session: <strong>${fmt(bests.bestBlackjack)}</strong></div>` +
    `<div>Best roulette session: <strong>${fmt(bests.bestRoulette)}</strong></div>` +
    `<div>Weekly challenge (best week): <strong>${fmt(state.player.weeklyChallenge)}</strong></div>` +
    `<p class="muted">Records are stored server-side. Blackjack and roulette records unlock with their tables.</p>`;
}

async function boot() {
  try {
    initCrashReporting(analytics);
  } catch (err) {
    console.error('Crash reporting could not start.', err);
  }
  try {
    state.player = await loadPlayerState(PLAYER_ID);
  } catch (err) {
    console.error('Cloud state unavailable — showing cached balance only (never trusted).', err);
    state.player = { coins: 0, xp: 0, level: 1, streakDays: 0, missions: {}, personalBests: {} };
  }
  renderWallet();
  renderStreakCalendar();
  renderMissions();
  renderRecords();
  setInterval(maybeRemindSession, 60_000);
}

function maybeRemindSession() {
  const elapsed = (Date.now() - state.sessionStart) / 60_000;
  if (elapsed >= SESSION_REMINDER_MINUTES && !state.reminderShown) {
    state.reminderShown = true;
    alert(`You've been playing for ${Math.round(elapsed)} minutes. Take a break — your coins will be here when you get back.`);
  }
}

function nextStreakDay() {
  if (!state.player) return 1;
  if (state.player.lastDailyClaim === todayKey()) return Math.min(state.player.streakDays, 7);
  if (state.player.lastDailyClaim === yesterdayKey()) return Math.min((state.player.streakDays || 0) + 1, 7);
  return 1;
}

async function onClaimDaily() {
  if (!state.player) return;
  const day = nextStreakDay();
  const reward = streakReward(day);
  try {
    const res = await claimDailyReward(PLAYER_ID, day, reward);
    if (res.alreadyClaimed) {
      $('slot-message').textContent = 'Already claimed today — come back tomorrow.';
      return;
    }
    state.player.coins = res.coins;
    state.player.xp = (state.player.xp || 0) + reward.xp;
    state.player.streakDays = res.streakDays;
    state.player.lastDailyClaim = todayKey();
    $('slot-message').textContent = `Day ${day} claimed — +${reward.coins} coins, +${reward.xp} XP.`;
    renderWallet();
    renderStreakCalendar();
  } catch (err) {
    console.error('Daily claim failed', err);
    $('slot-message').textContent = 'Claim failed — check your connection and try again.';
  }
}

// Check the slots missions after each spin; completion is persisted
// server-side, so a reward can never be granted twice for the same day.
async function checkMissions() {
  if (!state.player) return;
  const missions = missionsForDate();
  const done = state.player.missions || {};
  const today = todayKey();
  for (const m of missions) {
    if (m.game !== 'slots') continue; // table-game missions wait for their tables
    const key = `${today}:${m.id}`;
    if (done[key]) continue;
    let met = false;
    if (m.id === 'slots-10') met = state.missionProgress.spins >= 10;
    if (m.id === 'slots-win-100') met = state.missionProgress.biggestWin >= 100;
    if (!met) continue;
    try {
      const res = await completeMission(PLAYER_ID, m.id, m.reward);
      if (res && !res.alreadyDone) {
        state.player.missions = { ...done, [key]: true };
        state.player.coins = res.coins;
        $('slot-message').textContent = `Mission complete: ${m.text} — +${m.reward.coins} coins, +${m.reward.xp} XP.`;
        renderWallet();
        renderMissions();
      }
    } catch (err) {
      console.error('Mission completion failed', err);
    }
  }
}

async function onSpin() {
  if (!state.player) return;
  const bet = 10;
  if (state.player.coins < bet && state.freeSpinsLeft === 0) {
    $('slot-message').textContent = 'Out of coins — come back tomorrow for your daily reward.';
    return;
  }
  const usingFreeSpin = state.freeSpinsLeft > 0;
  const reels = spinReels(state.variant);
  const result = evaluateSpin(reels, bet, { freeSpinsActive: usingFreeSpin });
  if (usingFreeSpin) state.freeSpinsLeft--;
  if (result.triggersFreeSpins && state.variant === 'neon') {
    state.freeSpinsLeft += 8;
    $('slot-message').textContent = `Bonus! 8 free spins at 2x — ${state.freeSpinsLeft} left.`;
  }
  reels.forEach((symbol, i) => { $(`reel-${i}`).textContent = SYMBOLS[symbol]; });
  const net = result.win - (usingFreeSpin ? 0 : bet);
  state.player.coins = await applyBalanceDelta(PLAYER_ID, net, usingFreeSpin ? 'free_spin' : 'slot_spin');
  logSlotSpin({ bet, win: result.win, variant: state.variant, freeSpins: usingFreeSpin });
  $('slot-last-win').textContent = result.win > 0 ? `${result.win} coins` : '—';
  if (!result.triggersFreeSpins) {
    $('slot-message').textContent =
      result.kind === 'jackpot' ? `Three of a kind — ${result.win} coins!`
      : result.kind === 'pair' ? `A pair — stake back (${result.win} coins).`
      : 'No win this time. The prize table is on the Math screen.';
  }
  // Personal bests + weekly challenge, saved server-side (never local-only).
  state.missionProgress.spins++;
  state.missionProgress.biggestWin = Math.max(state.missionProgress.biggestWin, result.win);
  const prevBest = state.player.personalBests?.biggestSlotWin || 0;
  if (result.win > prevBest) {
    state.player.personalBests = { ...(state.player.personalBests || {}), biggestSlotWin: result.win };
    $('slot-message').textContent = `New personal best — ${result.win} coins!`;
    savePersonalBest(PLAYER_ID, 'slot', result.win).catch((err) => console.error('Personal best save failed', err));
    saveWeeklyChallenge(PLAYER_ID, result.win).catch((err) => console.error('Weekly challenge save failed', err));
    renderRecords();
  }
  renderWallet();
  checkMissions();
}

// Escalating 7-day streak: day n pays 100 * n coins + 25 * n XP (day 7: 700 + 175).
export function streakReward(day) {
  const d = Math.min(Math.max(day, 1), 7);
  return { coins: 100 * d, xp: 25 * d };
}

// Three rotating daily missions — one per game, rotating by day-of-year.
export function missionsForDate(date = new Date()) {
  const dayOfYear = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86_400_000);
  const sets = [
    [
      { id: 'slots-10', game: 'slots', text: 'Spin the slots 10 times', reward: { coins: 150, xp: 50 } },
      { id: 'bj-win-2', game: 'blackjack', text: 'Win 2 blackjack hands', reward: { coins: 200, xp: 60 } },
      { id: 'roulette-5', game: 'roulette', text: 'Play 5 roulette spins', reward: { coins: 150, xp: 50 } },
    ],
    [
      { id: 'slots-win-100', game: 'slots', text: 'Win 100+ coins in one slot spin', reward: { coins: 200, xp: 60 } },
      { id: 'bj-21', game: 'blackjack', text: 'Hit blackjack (21) once', reward: { coins: 250, xp: 80 } },
      { id: 'roulette-red-3', game: 'roulette', text: 'Win 3 red bets', reward: { coins: 150, xp: 50 } },
    ],
  ];
  return sets[dayOfYear % sets.length];
}

const ROUTES = {
  slots: 'view-slots',
  daily: 'view-daily',
  records: 'view-records',
  store: 'view-store',
  settings: 'view-legal',
};

document.querySelectorAll('#lobby-nav button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#lobby-nav button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = ROUTES[btn.dataset.route];
    if (target) {
      $(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    // Blackjack / roulette tables are not in the UI yet (milestone 3) —
    // say so plainly instead of pretending the button worked.
    $('nav-note').textContent =
      btn.dataset.route === 'blackjack'
        ? 'Blackjack table coming with milestone 3 — the slot lobby is playable now.'
        : 'Roulette table coming with milestone 3 — the slot lobby is playable now.';
  });
});

function setVariant(variant) {
  state.variant = variant;
  $('variant-classic')?.classList.toggle('active', variant === 'classic');
  $('variant-neon')?.classList.toggle('active', variant === 'neon');
  $('variant-note').textContent =
    variant === 'neon'
      ? 'Neon Nights — rarer top symbols, but 3+ ⭐ anywhere triggers 8 free spins at 2x.'
      : 'Original 3-reel slot — same verified weighted-reel engine as Neon Nights.';
}

$('variant-classic')?.addEventListener('click', () => setVariant('classic'));
$('variant-neon')?.addEventListener('click', () => setVariant('neon'));
$('spin-btn')?.addEventListener('click', onSpin);
$('claim-daily-btn')?.addEventListener('click', onClaimDaily);

boot();
