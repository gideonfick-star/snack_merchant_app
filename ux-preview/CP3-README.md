# CP 3 — Customer basket and checkout integration (local acceptance build)
Base: feature/customer-ux-redesign, 442d26c (CP 2); UX 4C accepted preview, c7623aa.

Replacement files: src/App.jsx, src/CustomerShopping.jsx, src/CustomerShopping.css. New files: src/CustomerCheckout.jsx, src/customer-checkout-model.mjs, this README. Existing backend, App.css, quotations, dependencies and database are not included. CP2 fixture service remains unchanged and serves the new CP3 build from the same directory.

## Install and test locally only
1. Stop the CP2 fixture server (Ctrl+C). Ensure the current branch and commit are the CP2 baseline. Back up the three replacement files or use the existing Git checkpoint.
2. Extract this ZIP into the project root. Do not push or deploy.
3. Run `npm exec --offline -- vite build --mode ux-integration --outDir ux-preview/dist/cp2`.
4. After successful compilation run `node .\ux-preview\cp2-serve.mjs`, open http://127.0.0.1:4180 and refresh. Use fictional contact details. Do not start the real backend or follow external links.

## Acceptance scope
Search uses product name, variant option, code and size rather than shared category labels. Basket provides quantity controls, delivery estimates, weight protection, thirty-day recovery of variant IDs/quantities/prices and current-catalogue reconciliation. Local fixture storage is separate from production. Collection does not request immediate payment. Delivery offers existing EFT or PayFast choices. Simulated order completion validates the existing payload and does not POST a real order. The existing website and Admin Portal retain their source and global styles; customer styles are isolated in a shadow root.

## Important outstanding production verification
This is an integration candidate, not a deployable release. JSX syntax/transpilation, CSS parsing and selected pure model tests were checked in the preparation environment. Actual Vite compilation, browser acceptance, production data compatibility, email delivery, Stock Control sales/FIFO, Admin writes, all payment return/cancellation paths and safe payment retry need verification. No live PayFast tests. Existing backend does not supply a verified customer retry/idempotency contract in this package; an uncertain order submission or saved PayFast order blocks blind resubmission and directs the customer to contact the merchant. A safe recovery/retry design must be completed before deployment. This guard is intentionally conservative and may block subsequent orders on that browser until resolved. No new backend route is supplied. Local simulation does not establish production payment, email or stock success.

## Rollback
Stop the fixture server. On the development branch, restore only the three replacement files from 442d26c using `git restore --source=442d26c -- src/App.jsx src/CustomerShopping.jsx src/CustomerShopping.css`. Remove only the three new files listed above if reverting CP3 completely. Do not delete backups or approved UX previews. Rebuild CP2 using its documented command. No production rollback is needed for local testing.
