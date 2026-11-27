# Terms of Use — Spin & Deal: Free Casino

Free-play social casino (package `com.diddlersfreq0ff.casino`). Last updated
2026-11-27.

## 1. Free play only

Spin & Deal is a social casino. All coins are virtual, have no cash value, and
can never be redeemed, transferred, or cashed out for money, prizes, or goods.
No real-money gambling takes place in the app.

## 2. Who can play

You must be 18 years old or the age of majority where you live, whichever is
higher, and old enough to meet the store listing's age rating. The app is not
directed at children.

## 3. The store is a mockup

The store screen is a labelled mockup. No purchase can be made in the app.
Purchases stay disabled until **all** production gates pass (see the README):
server-authoritative balances, validated store receipts, independently tested
RNG and game math, configured analytics/crash reporting, and the completed
legal, privacy, age-rating and store-compliance review.

## 4. Fair play and the math

The prize table is disclosed in the app (Math Transparency screen) and the
logged simulation results are published in `docs/sim-results.md` — currently
Classic RTP 94.25% measured vs 93.81% theory over 50,000 spins. Results use
unseeded randomness, so short sessions vary; a swing beyond 3 points from
theory means the weights must be retuned. Independent RNG/math review is still
open. Virtual balances are stored server-side (Firestore); editing local data
does not change your balance, and manipulated or exploited balances may be
reset.

## 5. Responsible play

Play is meant to be entertainment. A session reminder appears after 30 minutes
of play — take a break when it does. If play stops feeling fun, stop playing.
If gambling is affecting you, contact a local problem-gambling helpline (in the
US: call or text 1-800-GAMBLER).

## 6. Availability and changes

The game is provided as-is. The maker may change the prize table, rewards, or
features at any time; material changes to payouts ship with an updated
simulation run and an updated `docs/sim-results.md`.

## 7. Contact

Questions about these terms or the privacy policy go to the maker via the
store listing contact.
