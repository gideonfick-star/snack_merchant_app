# CP 4.5A — Production activation wiring candidate
Baseline: 42eeca1e7e3291c9f6e0777cc7d910693e9d379f. No production activation or migration authorized.

## Changes
- Explicit opt-in `VITE_CUSTOMER_CHECKOUT_RECOVERY_ENABLED=true` in a production Vite build. Without it, normal production continues to use the legacy branch; the existing isolated build remains enabled and loopback-only.
- The accepted token-based order-saving function now executes for either the isolated build or the explicitly enabled production build. Fresh production submissions still preflight existing retail prices. Pending submissions reuse the original token without a new price preflight; server-side validation/replay remains authoritative.
- Production successful keyed submissions retain the order-submitted analytics event (best effort). Collection confirmation is selected using the saved order type. Two old confirmation buttons now route through the guarded checkout dispatcher instead of calling payment/save functions directly.
- Updated one prior static gate assertion to reflect the explicit, default-off configuration; retained its backend reconciliation checks. Seven new tests execute the actual extracted save function with stubs and test the configuration/legacy paths. Total 63 Node tests passed on Node 22.16.0, JSX transpile diagnostics zero. No actual Vite build or browser execution in preparation environment.
- No backend, database migration, Admin Portal layout, website, pricing catalogue, Stock Control or email source changes in this package. The existing normal paid-order stock sync function and normal new-order email block were compared to the original Customer App review archive and are textually identical (normalized line endings).

## Installation and verification
Back up checkpoint 42eeca1. Extract only the four listed package files to the repository root. Run `node --test ".\ux-preview\CP4*.test.*"` (63 pass expected). Build `npm exec --offline -- vite build --mode ux-integration --outDir ux-preview/dist/cp2`. Do not start actual backend or deploy. Targeted collection/EFT/PayFast local smoke and production build configuration checks remain necessary.

## Do NOT enable production yet
Vercel proposed variables: VITE_CUSTOMER_CHECKOUT_RECOVERY_ENABLED, VITE_CUSTOMER_ORDER_HISTORY_ENABLED (both explicit true only after approval). Render proposed variables: CUSTOMER_CHECKOUT_RECOVERY_ENABLED, CUSTOMER_PAYMENT_STATUS_ENABLED, CUSTOMER_PAYFAST_GATEWAY_ENABLED, CUSTOMER_ORDER_HISTORY_ENABLED and a separate random 64-hex CUSTOMER_ORDER_HISTORY_SECRET. Leave disabled/unset now. Never expose the secret in Vite. Existing merchant and stock secrets are not changed.

Source audit identified release blockers independent of this wiring patch:
1. Legacy unkeyed POST /orders remains reachable and is not independently price-verified; need a controlled compatibility/security decision for stale clients. Do not turn on recovery flags alone.
2. The legacy /orders/:id/create-payment-link route rejects keyed orders, including potential Admin approved collection payment requests; current admin function calls that route without credentials. Existing approved collection messages advertise both EFT and PayFast, but keyed collection orders start with pending payment method. Verify the approved collection/conversion/confirmation and Admin payment-link paths without removing keyed guards or guessing new business rules. Existing legacy link routes also need payment eligibility and authorisation review.
3. PayFast signed form replay/provider-side duplicate charge protection and actual provider acceptance not demonstrated; a local attempt record alone cannot guarantee gateway-side uniqueness. Use non-live verification consistent with the user's no-live-transaction constraint and a manual reconciliation plan.
4. Stock Control concurrency/idempotency and complete backend/DB integration, actual Resend delivery and Supabase runtime role access are not proven by static source or schema tests. No real orders/payments were created by this package.
5. Historical email ownership/eligibility and rate limiting need approval before enabling history. Do not disclose old order summaries based on potentially shared, placeholder or mistyped historical addresses without reviewing the policy. Production Supabase migrations have not been executed.
6. Existing local legacy pending-payment markers deliberately remain untouched; do not clear them automatically. A server price change between preflight and submission may leave an unresolved recovery requiring safe reconciliation rather than unsafe retry. Production return notification does not identify an exact keyed payment from the bare return URL.

## Rollback
Before activation, restore src/App.jsx and ux-preview/CP43B2-gateway.test.cjs from 42eeca1; remove ux-preview/CP45A-production-activation.test.mjs and this README only. Do not remove other files. No schema rollback required for this package. After any eventual activation, preserve allocated payment attempts and recovery records until reconciled; do not blindly restore legacy checkout.
