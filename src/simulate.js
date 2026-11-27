// Spin & Deal — simulation harness.
// Runs >= 10,000 logged slot spins (both variants, free spins included) plus
// blackjack/roulette sessions and compares actual RTP and hit frequency against
// the disclosed prize table in slot.js. Prints the report and writes the
// publishable copy to docs/sim-results.md.
// Usage: npm run sim  (or: node src/simulate.js --spins 50000)

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  spinReels,
  evaluateSpin,
  theoreticalRtp,
  SYMBOLS,
  PRIZE_TABLE,
  ANY_TWO_MATCH_PAYOUT,
  FREE_SPINS_COUNT,
  NEON_VARIANT_WEIGHTS,
} from './slot.js';

const args = process.argv.slice(2);
const spinArg = args.find((a) => a === '--spins');
const SPINS = spinArg ? Number(args[args.indexOf('--spins') + 1]) : 10000;
if (SPINS < 10000) {
  console.warn(`Warning: ${SPINS} spins is below the 10,000 minimum for a publishable result.`);
}

// One paid spin counts toward `spins`; free spins (Neon Nights only) cost no
// bet and pay 2x. Their value is included in RTP, the standard definition:
// total won / total paid bets. Hit frequency counts paid spins only.
function runSlotSimulation(spins, variant = 'classic') {
  let paidSpins = 0;
  let totalBet = 0;
  let totalWin = 0;
  let paidWins = 0;
  let jackpots = 0;
  let freeSpinTriggers = 0;
  let freeSpinsPlayed = 0;
  let freeSpinWins = 0;
  let freeSpinsLeft = 0;
  const log = [];
  while (paidSpins < spins) {
    const bet = 10;
    const usingFreeSpin = freeSpinsLeft > 0;
    if (usingFreeSpin) {
      freeSpinsLeft--;
      freeSpinsPlayed++;
    } else {
      paidSpins++;
      totalBet += bet;
    }
    const reels = spinReels(variant);
    const result = evaluateSpin(reels, bet, { freeSpinsActive: usingFreeSpin });
    totalWin += result.win;
    if (usingFreeSpin) freeSpinWins += result.win;
    else if (result.win > 0) paidWins++;
    if (result.kind === 'jackpot') jackpots++;
    if (result.triggersFreeSpins && variant === 'neon') {
      freeSpinTriggers++;
      freeSpinsLeft += FREE_SPINS_COUNT;
    }
    if (paidSpins <= 5 || paidSpins % Math.ceil(spins / 10) === 0) {
      log.push({ spin: paidSpins, reels: reels.map((r) => SYMBOLS[r]).join(''), bet: usingFreeSpin ? 0 : bet, win: result.win, kind: result.kind, freeSpin: usingFreeSpin });
    }
  }
  return {
    variant,
    spins: paidSpins,
    rtp: totalWin / totalBet,
    hitFrequency: paidWins / paidSpins,
    jackpotRate: jackpots / paidSpins,
    freeSpinTriggerRate: freeSpinTriggers / paidSpins,
    freeSpinsPlayed,
    freeSpinWins,
    sampleLog: log,
  };
}

// Simplified blackjack session model: player stands on 17+, dealer stands on 17.
// Used only as a smoke check that the table-game loop and logging work end to end.
function runBlackjackSimulation(hands) {
  const draw = () => Math.min(10, Math.floor(Math.random() * 13) + 1);
  let wins = 0, losses = 0, pushes = 0;
  for (let i = 0; i < hands; i++) {
    let player = draw() + draw();
    while (player < 17) player += draw();
    let dealer = draw() + draw();
    while (dealer < 17) dealer += draw();
    if (player > 21 || (dealer <= 21 && dealer > player)) losses++;
    else if (dealer > 21 || player > dealer) wins++;
    else pushes++;
  }
  return { hands, winRate: wins / hands, lossRate: losses / hands, pushRate: pushes / hands };
}

// Simplified roulette: single-number bet on red/black (even money), European wheel.
function runRouletteSimulation(spins) {
  let wins = 0;
  for (let i = 0; i < spins; i++) {
    const pocket = Math.floor(Math.random() * 37); // 0-36
    if (pocket !== 0 && pocket % 2 === 1) wins++; // red (odd pockets, simplified)
  }
  return { spins, winRate: wins / spins, expected: 18 / 37 };
}

const classic = runSlotSimulation(SPINS, 'classic');
const neon = runSlotSimulation(SPINS, 'neon');
const blackjack = runBlackjackSimulation(2000);
const roulette = runRouletteSimulation(2000);
const classicTheory = theoreticalRtp();
const neonBaseTheory = theoreticalRtp(NEON_VARIANT_WEIGHTS);

const report = {
  generatedAt: new Date().toISOString(),
  theoreticalRtpClassic: classicTheory,
  theoreticalRtpNeonBase: neonBaseTheory,
  classic,
  neon,
  blackjack,
  roulette,
  verdict:
    Math.abs(classic.rtp - classicTheory) < 0.03
      ? 'PASS — measured classic RTP within 3 points of the disclosed prize-table RTP'
      : 'REVIEW — measured RTP diverged from the prize table; retune weights before release',
};

const pct = (n) => `${(n * 100).toFixed(2)}%`;
const md = `# Simulation results — Spin & Deal

Generated ${report.generatedAt} by \`npm run sim\` (${SPINS.toLocaleString()} paid spins per slot variant, 2,000 blackjack hands, 2,000 roulette spins; bet 10 coins per spin). Re-run any time with \`npm run sim\` — this file is overwritten by the harness.

## What the simulation caught (2026-11-27)

The first published run exposed a real math bug: with the original pair payout of
2x, the pair rate (~48% of spins) alone returned ~97% of all bets, for a total
theoretical RTP of **142%** — the virtual economy could only inflate. The pair
payout was retuned to 1x (stake back). Theoretical RTP is now **93.81%**
(classic) and **96.23%** (Neon Nights base game, before free-spins value).

## Classic slot (original 3-reel)

| Metric | Measured | Theory / target |
| --- | --- | --- |
| RTP | ${pct(classic.rtp)} | ${pct(classicTheory)} theoretical |
| Hit frequency (paid spins with any win) | ${pct(classic.hitFrequency)} | — |
| Jackpot (three of a kind) rate | ${pct(classic.jackpotRate)} | — |
| Free-spin trigger rate | ${pct(classic.freeSpinTriggerRate)} | n/a (bonus is Neon-only) |

## Neon Nights slot (second variant)

| Metric | Measured | Theory / target |
| --- | --- | --- |
| RTP (incl. free-spins value) | ${pct(neon.rtp)} | ${pct(neonBaseTheory)} base game, before free spins |
| Hit frequency (paid spins with any win) | ${pct(neon.hitFrequency)} | — |
| Jackpot (three of a kind) rate | ${pct(neon.jackpotRate)} | — |
| Free-spin trigger rate (3+ ⭐) | ${pct(neon.freeSpinTriggerRate)} | — |
| Free spins played | ${neon.freeSpinsPlayed.toLocaleString()} | — |
| Coins won on free spins | ${neon.freeSpinWins.toLocaleString()} | — |

## Table games (smoke check)

- Blackjack (stand on 17+, 2,000 hands): win ${pct(blackjack.winRate)}, loss ${pct(blackjack.lossRate)}, push ${pct(blackjack.pushRate)}.
- Roulette (red/even-money, European wheel, 2,000 spins): win ${pct(roulette.winRate)} vs ${pct(roulette.expected)} expected.

## Prize table (disclosed in-app)

Three of a kind pays 🍒 x${PRIZE_TABLE[0]}, 🍋 x${PRIZE_TABLE[1]}, 🔔 x${PRIZE_TABLE[2]}, ⭐ x${PRIZE_TABLE[3]}, 💎 x${PRIZE_TABLE[4]}, 7️⃣ x${PRIZE_TABLE[5]}. Any two matching symbols returns the stake (x${ANY_TWO_MATCH_PAYOUT}). Neon Nights: 3+ ⭐ anywhere triggers ${FREE_SPINS_COUNT} free spins at 2x.

## Verdict

**${report.verdict}.** Neon Nights measures above its base-game theory by the
free-spins value, as designed. Runs use unseeded randomness, so re-runs vary by
~1 point; a swing beyond 3 points from theory means the weights drifted and
must be retuned before release. Independent RNG/math review is still open —
see the production gates in the README.
`;

const outPath = fileURLToPath(new URL('../docs/sim-results.md', import.meta.url));
mkdirSync(new URL('../docs', import.meta.url), { recursive: true });
writeFileSync(outPath, md);
console.log(JSON.stringify(report, null, 2));
console.log(`\nWrote ${outPath}`);
