# First-release requirements

Approved 1 December 2026.

## Product

- Two Android users with separate Google accounts and one shared workspace. Both can see every income and expense entry, both budgets and their remaining amounts. Each edits, deletes and restores their own entries. Both manage shared categories and saved items.
- Track expenses, manually entered monthly salary and monthly budgets. Use INR and Indian civil dates. A person can set an overall limit and optional category limits. Spending resets every 1st.
- Entries include amount, date, category for expenses and optional notes. Android supports batch entry through Save and add another. Recurring bills create reviewable drafts and become expenses upon confirmation of the amount.
- Editable categories and subcategories support renaming, ordering, merging, archiving and restoration. Saved items can use a default category and amount. Start with a fresh ledger. Starter categories are optional through Settings.
- Both Android and web support durable offline expense capture after initial online sign-in and workspace approval. Reconnection synchronises changes, preserves pending work and exposes conflicts.
- The laptop dashboard opens on this month's income, spending and available budget. Category breakdown, previous-month comparison, person filters and a searchable transaction history are included.
- The owner has a private Google Sheet with synced transactions and monthly summaries, refreshed once a day without an open app. Keep optional notes in the app and private backups.
- The owner has eight weekly Drive recovery points and can request an additional backup. Archives preserve records, history, settings and Trash.
- Android shipping target is a locally signed standalone APK with a permanent package ID. In-place updates preserve pending and synced records. Use free infrastructure, maintain a public source repository with no credentials or financial data, and provide recovery procedures.

## Acceptance

Both authorised accounts can use the app simultaneously. An unlisted Google account cannot read it. Each account can view the other's entries and budget, and attempts to change the other's entries are rejected by the database. Offline entries survive restart on both platforms and sync once. In-place APK upgrade preserves data. Daily Sheets refresh, scheduled Drive backup and recovery each succeed against a billing-disabled project using fictional data before launch. Reports show the same totals in both apps. The owner receives the signing and recovery instructions.

Candidate future features include receipt attachments and advanced import. The first release starts fresh.

## Approved daily-use improvements

- Up to six saved items can be pinned to Overview for each account on a device. Using a pin fills the expense category, name and any default amount.
- Overview shows personal overdue bills and bills due within seven days. Confirm an amount to record a bill. Activity shows sync status and lets the user retry or resolve queued changes.
- The app warns about a possible duplicate for matching expenses by the same person on the same date with the same amount and reporting category. Users can save both. Undo can restore a deletion while offline or awaiting sync.
- Overview and Budgets show in-app alerts starting at 80% of a personal overall limit or a category cap. The alert opens the matching month's expenses.
- Settings shows the owner the last verified backup and can export synced transactions to CSV. CSV excludes notes and Trash. Encrypted recovery retains both.
