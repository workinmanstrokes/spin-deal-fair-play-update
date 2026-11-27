# Privacy Policy — Spin & Deal: Free Casino

Free-play social casino (package `com.diddlersfreq0ff.casino`). Virtual currency
only, no cash value, no real-money gambling. Last updated 2026-11-27.

## What we collect

- **Game state (Firebase / Firestore):** virtual coin balance, XP, level, daily
  streak, mission completion, personal-best and weekly-challenge records. This
  is the server-side record of your progress; the copy on your device is a
  cache only.
- **Analytics events (Firebase Analytics):** slot spins, blackjack hands and
  roulette sessions with outcome and balance change; daily claims and mission
  completions; app errors as `app_exception` events. Events carry no name,
  email, address, payment data or location.
- **Crash data:** uncaught errors and unhandled rejections, reported as
  Analytics exceptions and, on Android, through native Crashlytics once that
  step lands (see `docs/release-pack.md`).

## What we do NOT collect

No real name, email, phone number, payment information, precise location,
contacts, or advertising ID. No real-money transactions exist in the app — the
store is a mockup and all purchases are disabled.

## How data is used

Only to run the game (load your wallet and progress), to measure and fix the
game (tune the slot math, find crashes), and to keep the economy fair
(server-side balances). Data is not sold, not shared with advertisers, and not
used for real-money gambling.

## Your choices

- Delete your data: remove the app and ask the maker (via the store listing
  contact) to delete your player record from Firestore.
- Analytics can be disabled in the Firebase console per project; there is no
  in-app toggle yet — that is listed as follow-up work in
  `docs/release-pack.md`.

## Children

Spin & Deal is a simulated-gambling game and is not directed at children. The
store listing carries the age rating assigned through the IARC questionnaire
(see `docs/release-pack.md`); players must be 18+ or the age of majority where
they live.

## Changes

If this policy changes, the new version ships with the app update and the date
above is updated. The policy text lives in this repo so every change is
reviewable in version history.
