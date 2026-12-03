# Data model

One Firestore workspace is stored under `workspaces/household`. Membership documents at `members/{firebaseUid}` include a display name and role. An admin assigns exactly one owner and one member for this release. Client rules prohibit changes to membership.

| Record kind | Important fields |
| --- | --- |
| entry | Owner UID, expense or income, positive integer paise, INR civil date, category ID, optional note, recurring bill ID |
| category | Stable ID, name, parent ID, order, archived state and optional merge target |
| item | Name, category, optional default amount, order and archived state |
| budget | Owner, effective month, category or overall, and limit in paise. Zero ends the limit for later months. |
| bill | Owner, name, default amount, start date, day of month, category and archived state |

Records store `revision`, `operation`, `modifiedBy`, `updatedAt` and `deleted` beside the payload. Each committed revision has a corresponding immutable document at `records/{id}/history/{operation}`. Trash is a reversible record state. Budget and recurring bill occurrence IDs are deterministic. Category archives preserve history, and a merge groups historical totals under the new category while preserving the original references.

Civil dates are YYYY-MM-DD using Asia/Kolkata. All amounts are integers in paise until presentation. Parent budgets include descendant categories. The client cursor is a separate local metadata row.

The data model and recovery format begin at version 1. Test read compatibility and an in-place SQLite upgrade when changing schemas. Restore tools preserve both record revisions and membership relationships.
