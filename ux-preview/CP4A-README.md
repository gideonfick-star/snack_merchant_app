# CP 4.2A — Payment return and payment-method integrity
Baseline: feature/customer-ux-redesign, CP 3 / CP 3A / CP 3B checkpoint 892b508. This is a **local acceptance build, not a deployable release**.

## Implemented
- The customer-facing `Pay Online` choice now persists the exact `PayFast` value required by the existing normal-order ITN verification. The EFT and collection labels are unchanged. Existing orders are not amended.
- `/payment-success` and `/payment-cancelled` display a themed notification explaining that payment status must still be verified. A return URL is never proof of payment or cancellation. The existing pending order reference is retained, where available. No browser-initiated cancellation PATCH, no false paid confirmation and no deletion of pending markers occur on those routes.
- The existing local fixture server serves both return routes; fixture mode uses a clearly marked notification, reads no production pending reference and performs no real order or payment actions.
- Only `src/App.jsx` and `ux-preview/cp2-serve.mjs` are replaced. A pure payment helper, tests, read-only SQL diagnostic and this README are new. Backend source, shop styling, Admin Portal rendering, website, database, stock integration, email notifications and dependencies are not changed by this package.

## Install and test locally
1. Stop the fixture server. Check branch and baseline. Back up `src/App.jsx` and `ux-preview/cp2-serve.mjs`. Extract ZIP to project root.
2. Run `node --test .\ux-preview\CP4A-payment-integrity.test.mjs` (four tests expected). Run `npm exec --offline -- vite build --mode ux-integration --outDir ux-preview/dist/cp2`.
3. Run `node .\ux-preview\cp2-serve.mjs`. Use only http://127.0.0.1:4180. Open `/payment-success` and `/payment-cancelled` directly on that local host; check themed notifications, no claim of receipt/cancellation, no external redirect. Repeat the ordinary simulated PayFast/EFT/collection checkout checks using fictional details. Do not start the original backend or make any live transactions.

## Remaining blockers (must resolve before deployment)
- A safe status-checked recovery/retry flow is not implemented. Existing pending-order/uncertain-submission guard remains conservative and can block later checkout in that browser, including after successful payment. Contact the merchant for verification; do not clear markers and resubmit blindly. This package intentionally does not grant customer access to admin endpoints or assume a status from a browser return. A durable submission identity and secure status lookup/reconciliation mechanism are needed before release.
- Existing `POST /orders` does not consume frontend orderStatus/paymentStatus; actual column defaults and constraints are not known. Collection approval/payment method conversion and PUDO conversion require reconciliation. Existing historical `Pay Online` rows and admin-generated PayFast links also need separate review. No migration or historical data correction is included.
- `CP4A-orders-schema-readonly.sql` contains SELECT-only checks of existing order column definitions, constraints, indexes and aggregated order statuses. Run only when instructed in the actual Customer App database SQL editor; no customer records, secrets, writes or DDL are requested. Any necessary migration will be separately justified and approved.
- No actual payment, database, Resend, stock movement, backend runtime or browser acceptance test has been performed by the package preparation environment. Four Node tests, JSX parsing/transpilation, fixture syntax and ZIP integrity checked. The Vite build and local browser review remain outstanding.

## Rollback
Stop the fixture server. On the development branch, restore `src/App.jsx` and `ux-preview/cp2-serve.mjs` from commit 892b508 or their backups, and remove only the four new CP4A files (`src/customer-payment-integrity.mjs`, `ux-preview/CP4A-payment-integrity.test.mjs`, `ux-preview/CP4A-orders-schema-readonly.sql`, `ux-preview/CP4A-README.md`) if reverting entirely. Rebuild local integration. Nothing is deployed; no production rollback is necessary.
