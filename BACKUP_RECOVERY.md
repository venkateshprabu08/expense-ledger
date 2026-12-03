# Backup and recovery

## Set up the private scheduled backup

1. The owner creates a standalone private Apps Script project. Use a standard Google Cloud project for its OAuth configuration under that account. Keep the project owner-only. Enable the Google Drive API, Google Sheets API and Service Account Credentials API on the calling project where Google requires them. Use the default no-charge Drive tier and check that both projects remain unlinked from billing.
2. In the Firebase project, create a dedicated service account with the Firestore read-only Datastore Viewer role. Give the backup owner permission to mint access tokens on that service account only. Restrict the Viewer grant with the IAM condition `resource.name == "projects/PROJECT_ID/databases/(default)"`. Attach token creation permission to this service account alone. Avoid generating a persistent service-account key.
3. Run `npm run build:automation` locally. Copy the generated `.local/apps-script/Code.gs` and manifest into the standalone script. The OAuth user needs to be able to authorise the listed scopes on their own account. Validate on a private test project before production.
4. Generate a 32-byte recovery key locally and save it as base64 with restrictive permissions, for example `umask 077; openssl rand -base64 32 > /private/path/expense-ledger-recovery.key`. Save two protected copies separate from the ZIPs and the Android signing key. Set the standalone script's `BACKUP_KEY_BASE64` script property without sharing it in chat or source control.
5. Set `FIREBASE_PROJECT_ID`, `BACKUP_OWNER_UID` and `EXPORT_SERVICE_ACCOUNT` in Script Properties. Run `setupExpenseLedger` while signed in as owner, approve the displayed scopes, and record the private Sheet and Drive URLs from the execution log. Check that no visitor can open either URL without access.

The job checks every 15 minutes and publishes the first successful refresh of each calendar day in IST. It creates the first weekly backup on its first successful run, then every seven days. The owner can request a backup in the app or run `backUpExpenseLedgerNow` directly. The report includes synced transactions, excluding Trash and notes, and person and combined monthly totals. Check the last refresh tab to confirm freshness. Drive retains eight weekly and up to eight manual recovery points. Chunks referenced by a retained snapshot are preserved.

Settings → Workspace shows the most recent verified backup after the rules and Apps Script have been updated. Install the generated script and manifest together, then manually run `scheduledExpenseLedger` as the owner to authorise the added Firestore scope. The script publishes the timestamp, weekly or manual status, and the two private Drive identifiers using the script owner's existing project access. The backup reader stays read-only. Existing verified snapshots can supply the first health timestamp without an extra backup. Only the ledger owner can read this status and the Drive links in the app.


The same screen offers a transaction CSV for everyday use in Excel or Google Sheets. The file contains the latest synced transactions stored on the device and excludes notes and Trash. Recovery still uses the encrypted Drive archive.

## Prepare a portable recovery copy

In Apps Script, run `prepareExpenseLedgerDownload` to assemble the most recent snapshot and its encrypted chunks into one ZIP. Download and keep a copy outside the Drive account in a protected location. Save the backup key separately. Periodically open a copy on a trusted device and follow the verification procedure.

## Verify and restore

1. Extract the ZIP locally into a protected directory. Use the encrypted `manifest.json` and neighbouring chunk files. Verify authentication tags and create a new plaintext archive with `node scripts/recover.mjs /path/manifest.json /path/chunks /path/backup-key /private/path/recovered.json`. The ZIP stores chunk files alongside the manifest. Pass its extracted directory for both.
2. Create an empty test Firestore database. Preview the archive with `node scripts/restore-firestore.mjs /private/path/recovered.json TARGET_PROJECT_ID`. Use a short-lived Google Cloud OAuth token through the `EXPENSE_RESTORE_TOKEN` environment variable for writes. For an emulator-only recovery drill, set `FIRESTORE_EMULATOR_HOST`.
3. Apply only to the empty target by repeating its ID as the third argument. Compare representative reports, settings, categories, Trash and audit revisions before using the recovered workspace. Keep both original and restored copies until the comparison passes.
4. If Google sign-in gives either member a new UID in the target project, create a local JSON object mapping old UIDs to new UIDs. Set `EXPENSE_RESTORE_UID_MAP_FILE` to that file for the preview and restore. The script remaps member documents, budget IDs, record owners and edit authors together. Verify both users' access before switching the app configuration.
5. Store or securely remove the plaintext recovered archive when finished. Preserve the encrypted source archive and the original key.

Large restores stop after 15,000 records per invocation. Keep the generated checkpoint and rerun the same command after the quota resets. The script checks existing documents against the archive before resuming.
