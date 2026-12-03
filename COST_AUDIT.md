# Cost audit

Checked against product documentation on 1 December 2026. Keep the project on Spark with Cloud Billing unlinked.

| Service | Plan and expected cost |
| --- | --- |
| Firebase Authentication | Google sign-in for two accounts on Spark. ₹0. |
| Cloud Firestore | One Spark database. 1 GiB stored, 50,000 reads/day, 20,000 writes/day, 20,000 deletes/day, and 10 GiB/month outbound. ₹0 within quotas. |
| Firebase Hosting | Free HTTPS subdomain, 10 GB storage and 10 GB/month transfer. ₹0 within quotas. |
| Google Apps Script | Ordinary Google account, currently 6 min per execution and 90 minutes per day for triggers. Confirm end-to-end execution with billing disabled. |
| Google Sheets API and Drive Standard Tier | No charge under current quotas. Drive files use the owner's available account storage. |
| GitHub Free | Private source repository. No hosted build service required. |
| Android | Local SDK/Gradle and direct APK installation. Free limited-distribution account is available. Google requires a payments profile for the owner registration route. |

At an illustrative combined 20 entries/day, expect about 7,300 entries at 1 year, 36,500 at 5, 73,000 at 10 and 109,500 at 15. App sync and Drive exports use incremental cloud reads so history length does not multiply ordinary reads. Profile a bulk recovery on a test project and throttle writes under the Spark quota. Review database storage, audit storage, Drive capacity and current service policies before launch and periodically thereafter. Spark quotas can interrupt cloud services. Pending entries remain local, and versioned archives preserve migration options.

## Sources

[Spark pricing](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Hosting quotas](https://firebase.google.com/docs/hosting/usage-quotas-pricing), [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas), [Sheets quotas](https://developers.google.com/workspace/sheets/api/limits), [Drive tiers](https://developers.google.com/workspace/drive/api/guides/quotas), [GitHub plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans), [Android limited distribution](https://developer.android.com/developer-verification/guides/limited-distribution).
