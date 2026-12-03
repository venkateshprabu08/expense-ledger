# Expense Ledger

A private household expense, income and budget tracker. The project shares TypeScript financial logic across a native Android app and a responsive React Native Web app.

**Live demo (fictional data, runs in your browser):** https://expense-ledger-browser-demo.web.app/

In daily use by a two-person household. Its real data lives only in a private Firebase project and is never part of this repository.

## Run locally

Install Node 22.13 or later and run the following commands.

```sh
npm ci
npm run typecheck
npm test
EXPO_PUBLIC_DEMO_MODE=1 npm run web
```

Demo mode displays fictional records and uses its own local browser storage. For a static offline-capable QA build, run `EXPO_PUBLIC_DEMO_MODE=1 npm run build:web` and serve `dist` over localhost or HTTPS. For production, configure your Spark project using [the deployment guide](DEPLOYMENT.md).

## Verify

- `npm run test:rules` runs the Firestore emulator. Use Java 21 or later and allow localhost binding. The first run downloads the emulator.
- `npm run test:web` exercises the demo web build on desktop and narrow viewports. Set `CHROMIUM_PATH` to your local Chrome or Chromium binary when necessary.
- `npm run build:automation` creates the private Apps Script bundle under `.local/apps-script`.
- `npm run build:android` compiles and signs the production APK using your permanent key and production Firebase configuration.

Read [requirements](REQUIREMENTS.md), [architecture](ARCHITECTURE.md), [security](SECURITY.md), [backup and recovery](BACKUP_RECOVERY.md), and [the cost audit](COST_AUDIT.md).
