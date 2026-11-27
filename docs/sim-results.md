# Simulation results — Spin & Deal

Generated 2026-11-27T19:01:48.714Z by `npm run sim` (50,000 paid spins per slot variant, 2,000 blackjack hands, 2,000 roulette spins; bet 10 coins per spin). Re-run any time with `npm run sim` — this file is overwritten by the harness.

## What the simulation caught (2026-11-27)

The first published run exposed a real math bug: with the original pair payout of
2x, the pair rate (~48% of spins) alone returned ~97% of all bets, for a total
theoretical RTP of **142%** — the virtual economy could only inflate. The pair
payout was retuned to 1x (stake back). Theoretical RTP is now **93.81%**
(classic) and **96.23%** (Neon Nights base game, before free-spins value).

## Classic slot (original 3-reel)

| Metric | Measured | Theory / target |
| --- | --- | --- |
| RTP | 94.25% | 93.81% theoretical |
| Hit frequency (paid spins with any win) | 54.01% | — |
| Jackpot (three of a kind) rate | 5.29% | — |
| Free-spin trigger rate | 0.00% | n/a (bonus is Neon-only) |

## Neon Nights slot (second variant)

| Metric | Measured | Theory / target |
| --- | --- | --- |
| RTP (incl. free-spins value) | 98.47% | 96.23% base game, before free spins |
| Hit frequency (paid spins with any win) | 55.56% | — |
| Jackpot (three of a kind) rate | 6.01% | — |
| Free-spin trigger rate (3+ ⭐) | 0.19% | — |
| Free spins played | 752 | — |
| Coins won on free spins | 14,100 | — |

## Table games (smoke check)

- Blackjack (stand on 17+, 2,000 hands): win 41.40%, loss 50.25%, push 8.35%.
- Roulette (red/even-money, European wheel, 2,000 spins): win 49.35% vs 48.65% expected.

## Prize table (disclosed in-app)

Three of a kind pays 🍒 x5, 🍋 x8, 🔔 x15, ⭐ x25, 💎 x50, 7️⃣ x100. Any two matching symbols returns the stake (x1). Neon Nights: 3+ ⭐ anywhere triggers 8 free spins at 2x.

## Verdict

**PASS — measured classic RTP within 3 points of the disclosed prize-table RTP.** Neon Nights measures above its base-game theory by the
free-spins value, as designed. Runs use unseeded randomness, so re-runs vary by
~1 point; a swing beyond 3 points from theory means the weights drifted and
must be retuned before release. Independent RNG/math review is still open —
see the production gates in the README.
