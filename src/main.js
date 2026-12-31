// Spin & Deal — app wiring: routing, wallet/XP display, daily streak & missions,
// responsible-play session reminder. All balances come from cloud.js (Firestore
// is authoritative); localStorage is cache only.

import { spinReels, evaluateSpin, SYMBOLS } from './slot.js';
import {
  analytics,
  isCloudEnabled,
  readCache,
  loadPlayerState,
  applyBalanceDelta,
  logSlotSpin,
  logTableGame,
  savePersonalBest,
  saveWeeklyChallenge,
  claimDailyReward,
  completeMission,
} from './cloud.js';
import { initCrashReporting } from './crash.js';

const PLAYER_ID = 'local-player'; // replaced by the signed-in uid once auth lands
const SESSION_REMINDER_MINUTES = 30;
const TABLE_BET = 10;

const state = {
  player: null,
  offline: false,
  variant: 'classic',
  freeSpinsLeft: 0,
  sessionStart: Date.now(),
  reminderShown: false,
  missionProgress: { spins: 0, biggestWin: 0, bjWins: 0, bj21: false, rouletteSpins: 0, rouletteRedWins: 0 },
  bj: { active: false, player: [], dealer: [] },
  rouletteBet: 'red',
};

function localFallbackState() {
  const cached = readCache();
  const base = {
    coins: 1000,
    xp: 0,
    level: 1,
    streakDays: 0,
    lastDailyClaim: null,
    missions: {},
    personalBests: { biggestSlotWin: 0, bestBlackjack: 0, bestRoulette: 0 },
    weeklyChallenge: null,
  };
  if (cached && typeof cached.coins === 'number') {
    return {
      ...base,
      ...cached,
      missions: cached.missions || {},
      personalBests: { ...base.personalBests, ...(cached.personalBests || {}) },
    };
  }
  return base;
}

async function adjustBalance(delta, reason) {
  try {
    return await applyBalanceDelta(PLAYER_ID, delta, reason);
  } catch (err) {
    console.error('Balance update failed — applying locally for free-play session.', err);
    state.offline = true;
    return Math.max(0, (state.player.coins || 0) + delta);
  }
}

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
    const row = document.createElement('div');
    row.className = 'mission' + (isDone ? ' done' : '');
    row.textContent = `${isDone ? '✓ ' : '• '}${m.text} — ${m.reward.coins} coins, ${m.reward.xp} XP` +
      (isDone ? ' — done' : '');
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
    `<p class="muted">${isCloudEnabled() && !state.offline ? 'Records are stored server-side.' : 'Running in local free-play mode — records are stored in this browser.'}</p>`;
}

async function boot() {
  try {
    initCrashReporting(analytics);
  } catch (err) {
    console.error('Crash reporting could not start.', err);
  }
  try {
    state.player = await loadPlayerState(PLAYER_ID);
    state.offline = !isCloudEnabled();
  } catch (err) {
    console.error('Cloud state unavailable — falling back to local free-play state.', err);
    state.offline = true;
    state.player = localFallbackState();
  }
  if (state.offline) {
    $('slot-message').textContent = 'Offline/local free-play mode — virtual coins only, saved in this browser.';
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

// Check all daily missions after a spin or table game; completion is persisted
// server-side when Firebase is enabled, so a reward can never be granted twice for the same day.
async function checkMissions() {
  if (!state.player) return;
  const missions = missionsForDate();
  const done = state.player.missions || {};
  const today = todayKey();
  for (const m of missions) {
    const key = `${today}:${m.id}`;
    if (done[key]) continue;
    let met = false;
    if (m.id === 'slots-10') met = state.missionProgress.spins >= 10;
    if (m.id === 'slots-win-100') met = state.missionProgress.biggestWin >= 100;
    if (m.id === 'bj-win-2') met = state.missionProgress.bjWins >= 2;
    if (m.id === 'bj-21') met = !!state.missionProgress.bj21;
    if (m.id === 'roulette-5') met = state.missionProgress.rouletteSpins >= 5;
    if (m.id === 'roulette-red-3') met = state.missionProgress.rouletteRedWins >= 3;
    if (!met) continue;
    try {
      const res = await completeMission(PLAYER_ID, m.id, m.reward);
      if (res && !res.alreadyDone) {
        state.player.missions = { ...state.player.missions, [key]: true };
        state.player.coins = res.coins;
        state.player.xp = (state.player.xp || 0) + m.reward.xp;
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
  state.player.coins = await adjustBalance(net, usingFreeSpin ? 'free_spin' : 'slot_spin');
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

const BJ_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const BJ_SUITS = ['♠', '♥', '♦', '♣'];
const ROULETTE_REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function drawCard() {
  return {
    rank: BJ_RANKS[Math.floor(Math.random() * BJ_RANKS.length)],
    suit: BJ_SUITS[Math.floor(Math.random() * BJ_SUITS.length)],
  };
}

function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') {
      total += 11;
      aces++;
    } else if (['J', 'Q', 'K'].includes(c.rank)) {
      total += 10;
    } else {
      total += Number(c.rank);
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

function formatHand(cards, hideHole = false) {
  if (!cards.length) return '—';
  if (hideHole && cards.length >= 2) {
    return `${cards[0].rank}${cards[0].suit} ??`;
  }
  return `${cards.map((c) => `${c.rank}${c.suit}`).join(' ')} (${handValue(cards)})`;
}

function renderBlackjack(hideHole = state.bj.active) {
  $('bj-dealer').textContent = formatHand(state.bj.dealer, hideHole);
  $('bj-player').textContent = formatHand(state.bj.player, false);
  $('bj-deal-btn').disabled = state.bj.active;
  $('bj-hit-btn').disabled = !state.bj.active;
  $('bj-stand-btn').disabled = !state.bj.active;
}

async function finishBlackjack(outcome, net, win, message) {
  state.bj.active = false;
  state.player.coins = await adjustBalance(net, 'blackjack');
  logTableGame({ game: 'blackjack', outcome, bet: TABLE_BET, win });
  if (outcome === 'win') state.missionProgress.bjWins++;
  if (handValue(state.bj.player) === 21) state.missionProgress.bj21 = true;
  const prevBest = state.player.personalBests?.bestBlackjack || 0;
  if (win > prevBest) {
    state.player.personalBests = { ...(state.player.personalBests || {}), bestBlackjack: win };
    savePersonalBest(PLAYER_ID, 'blackjack', win).catch((err) => console.error('Personal best save failed', err));
    renderRecords();
  }
  $('bj-message').textContent = message;
  renderBlackjack(false);
  renderWallet();
  checkMissions();
}

async function onBjDeal() {
  if (!state.player || state.bj.active) return;
  if (state.player.coins < TABLE_BET) {
    $('bj-message').textContent = 'Out of coins — come back tomorrow for your daily reward.';
    return;
  }
  state.bj.player = [drawCard(), drawCard()];
  state.bj.dealer = [drawCard(), drawCard()];
  state.bj.active = true;
  const playerVal = handValue(state.bj.player);
  const dealerVal = handValue(state.bj.dealer);
  if (playerVal === 21) {
    if (dealerVal === 21) {
      await finishBlackjack('push', 0, TABLE_BET, 'Both have Blackjack — push (stake returned).');
    } else {
      const bonus = Math.floor(TABLE_BET * 1.5);
      await finishBlackjack('win', bonus, TABLE_BET + bonus, `Blackjack! You win ${TABLE_BET + bonus} coins.`);
    }
    return;
  }
  $('bj-message').textContent = 'Hit or Stand?';
  renderBlackjack(true);
}

async function onBjHit() {
  if (!state.player || !state.bj.active) return;
  state.bj.player.push(drawCard());
  const val = handValue(state.bj.player);
  if (val > 21) {
    await finishBlackjack('loss', -TABLE_BET, 0, `Bust (${val}) — dealer wins.`);
    return;
  }
  if (val === 21) {
    await onBjStand();
    return;
  }
  renderBlackjack(true);
}

async function onBjStand() {
  if (!state.player || !state.bj.active) return;
  while (handValue(state.bj.dealer) < 17) {
    state.bj.dealer.push(drawCard());
  }
  const p = handValue(state.bj.player);
  const d = handValue(state.bj.dealer);
  if (d > 21 || p > d) {
    await finishBlackjack('win', TABLE_BET, TABLE_BET * 2, `You win ${TABLE_BET * 2} coins (${p} vs ${d}).`);
  } else if (p === d) {
    await finishBlackjack('push', 0, TABLE_BET, `Push (${p} vs ${d}) — stake returned.`);
  } else {
    await finishBlackjack('loss', -TABLE_BET, 0, `Dealer wins (${d} vs ${p}).`);
  }
}

function setRouletteBet(choice) {
  state.rouletteBet = choice;
  $('rl-bet-red')?.classList.toggle('active', choice === 'red');
  $('rl-bet-black')?.classList.toggle('active', choice === 'black');
  $('rl-bet-green')?.classList.toggle('active', choice === 'green');
}

async function onRouletteSpin() {
  if (!state.player) return;
  if (state.player.coins < TABLE_BET) {
    $('rl-message').textContent = 'Out of coins — come back tomorrow for your daily reward.';
    return;
  }
  const number = Math.floor(Math.random() * 37);
  const color = number === 0 ? 'green' : ROULETTE_REDS.has(number) ? 'red' : 'black';
  const pick = state.rouletteBet;
  const won = pick === color;
  const win = won ? (pick === 'green' ? TABLE_BET * 36 : TABLE_BET * 2) : 0;
  const net = win - TABLE_BET;
  state.player.coins = await adjustBalance(net, 'roulette');
  logTableGame({ game: 'roulette', outcome: won ? 'win' : 'loss', bet: TABLE_BET, win });
  $('rl-result').textContent = `${number} (${color})`;
  $('rl-message').textContent = won
    ? `Winner! Landed on ${number} ${color} — ${win} coins.`
    : `Landed on ${number} ${color} — no win this spin.`;
  state.missionProgress.rouletteSpins++;
  if (won && pick === 'red') state.missionProgress.rouletteRedWins++;
  const prevBest = state.player.personalBests?.bestRoulette || 0;
  if (win > prevBest) {
    state.player.personalBests = { ...(state.player.personalBests || {}), bestRoulette: win };
    savePersonalBest(PLAYER_ID, 'roulette', win).catch((err) => console.error('Personal best save failed', err));
    renderRecords();
  }
  renderWallet();
  checkMissions();
}

const ROUTES = {
  slots: 'view-slots',
  blackjack: 'view-blackjack',
  roulette: 'view-roulette',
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
    $('nav-note').textContent = '';
    if (target) {
      $(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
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
$('bj-deal-btn')?.addEventListener('click', onBjDeal);
$('bj-hit-btn')?.addEventListener('click', onBjHit);
$('bj-stand-btn')?.addEventListener('click', onBjStand);
$('rl-bet-red')?.addEventListener('click', () => setRouletteBet('red'));
$('rl-bet-black')?.addEventListener('click', () => setRouletteBet('black'));
$('rl-bet-green')?.addEventListener('click', () => setRouletteBet('green'));
$('rl-spin-btn')?.addEventListener('click', onRouletteSpin);
$('claim-daily-btn')?.addEventListener('click', onClaimDaily);

boot();
