# Release pack — age rating, Play compliance, and remaining gates

Spin & Deal: Fair Play Update. Status as of the 2026-11-27 tester update.
Purchases stay OFF until every gate in the README passes.

## Age-rating questionnaire (answers to submit — the rating itself is assigned by IARC on submission, not claimed here)

| Question | Answer | Basis |
| --- | --- | --- |
| Simulated gambling (slot machine, blackjack, roulette with virtual currency) | Yes | The whole app: three-reel slot, simplified roulette, blackjack (table UI pending) |
| Real-money gambling or cash prizes | No | Virtual coins only, no cash value, no payouts; store is a mockup |
| Purchases | None enabled | Store mockup; nothing can be bought |
| User-generated content / chat / social play | No | Solo play only; no chat, no leaderboard yet (weekly challenge is a solo record) |
| Alcohol, drugs, violence, sexual content | None | — |
| Data collection | Analytics + cloud save | Firebase Analytics events and Firestore player state; see `docs/privacy-policy.md` |

Expect a simulated-gambling rating (IARC assigns the store rating; do not ship
with a self-declared one). The listing must carry the privacy-policy link and
the simulated-gambling disclosure before submission.

## Play compliance checklist

- [x] Privacy policy written (`docs/privacy-policy.md`), linked from the
      in-app Legal screen and the store listing (listing link still to do)
- [x] Terms written (`docs/terms.md`), linked from the in-app Legal screen
- [x] Prize table + simulation summary disclosed in-app (Math Transparency
      screen) and in `docs/sim-results.md`
- [x] Responsible-play session reminder (30 minutes) wired in `src/main.js`
- [x] Store is a clearly labelled mockup; purchases disabled in code and UI
- [ ] Age-rating questionnaire submitted in Play Console (answers above)
- [ ] Target-audience / Families-policy declaration completed in Play Console
- [ ] Data-safety form completed (Analytics + Firestore, no payment/location
      data collected)
- [ ] In-app analytics opt-out toggle (privacy policy notes it as follow-up)
- [ ] Internal Play Console test track run + crash/analytics smoke test
- [ ] Blackjack and roulette tables shipped in the UI (missions for those
      games are shown but not completable until their tables land)

## Analytics / crash reporting

- Firebase Analytics is wired (`src/cloud.js`): every slot spin, table-game
  session, balance change, daily claim and mission completion is logged.
- Crash reporting: the web build reports uncaught errors and unhandled
  rejections as Analytics `app_exception` events (`src/crash.js`). The web
  Firebase SDK has no Crashlytics, so for real device crash reports add
  `@capacitor-firebase/crashlytics`, run `npx cap sync android`, and report
  through its native Crashlytics from `src/crash.js` before the Play test.
- Firebase config: copy `firebase.config.example.js` to `src/firebase.config.js`
  (not committed) and enable Analytics in the Firebase console. Until then the
  app runs on the cached balance only.

## Cloud wallet — what is still a stub

- Wallet, XP, streak, missions, personal bests and weekly challenge are stored
  in Firestore and the server value wins; local storage is cache only.
- Limitation, stated plainly: `applyBalanceDelta` is a client read-modify-write,
  not a Firestore transaction or Cloud Function. It is fine for a free-play stub
  but must become server-side before any purchase work, along with receipt
  validation and independent RNG/math review.
- Weekly challenge is a solo personal record only. A cloud leaderboard would
  change the privacy and compliance scope (see the plan's open questions) and
  is not part of this update.

## Production gates (mirror of the README)

| Gate | Status |
| --- | --- |
| Balances server-authoritative (Firestore stub) | Done as a stub; transaction/Cloud Function still to do before purchases |
| Store receipts validated | Open |
| RNG and game math independently tested | Sim run published; independent review open |
| Analytics and crash reporting configured | Wired in code; enable the Firebase project |
| Legal / privacy / age rating / store compliance | Docs done; Play Console submissions open |
