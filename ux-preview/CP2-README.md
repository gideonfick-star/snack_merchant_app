# CP 2 — Customer shopping interface integration

## Baselines
- Production source: c42136d (original Customer App source snapshot).
- Accepted preview: c7623aa (UX 4C). CP 2 reuses the accepted catalogue/product selection and delivery information presentation.
- Install only on feature/customer-ux-redesign, with the UX 4 checkpoint committed and no tracked changes to the original production source.

## Scope
- Full replacement `src/App.jsx`; new `src/CustomerShopping.jsx` and `src/CustomerShopping.css`.
- New local-only fixture service `ux-preview/cp2-serve.mjs` and this README.
- The new catalogue reads the existing App.jsx productOptions, productImages, category function, delivery tiers and cart state. The existing addToCart accepts an optional quantity (default 1) and preserves all original order item identifiers and fields. The selected IDs are resolved against the current production catalogue before adding.
- Existing availability indicators and stock filters are retained; no actual stock quantities are exposed.
- Shopping styling lives in a Shadow DOM, not in the existing global App.css. The new shop has a Back to website link and an Admin entry that opens the existing PIN modal.
- The original website, Admin Portal rendering, authentication, pricing/availability loading, order payload and order submission/payment functions are retained. The legacy basket and checkout temporarily remain available via the new basket button. CP 3 will integrate the approved basket, 30-day recovery and checkout using the same business functions. Do not deploy this interim stage.
- No production backend file, database migration, quotation component, global stylesheet or dependency file is included or changed.

## Safe local compilation and testing
1. Stop any currently running preview server with Ctrl+C. Back up src/App.jsx outside the project and extract the package to the project root.
2. Compile the actual Customer App with the explicit isolated mode and separate output directory:
   `npm exec --offline -- vite build --mode ux-integration --outDir ux-preview/dist/cp2`
3. Only after a successful build, run `node .\ux-preview\cp2-serve.mjs` and open `http://127.0.0.1:4180`.
4. This mode uses the loopback fixture API; never run it using the production backend or deploy the test build. Use fictional details. Do not submit orders or click external website/payment/support links. The server is deliberately disconnected from all production services; it blocks writes, except simulated admin login/logout. The CSP blocks cross-origin network connections, forms and frames. It permits local scripts, local images and inline styles required for the existing portal. No real emails, payments, stock deductions or database transactions can be performed through this service.
5. Test data: catalogue prices use existing source fallback prices; image URLs point at the committed local upload backups referenced by ux-preview/catalogue.json; a few availability statuses are synthetic fixtures and other statuses use the original fallback. No current live prices or stock are asserted. Admin testing, when instructed, uses fictional local PIN `000000`; never enter the real admin PIN. The fixture returns an empty orders list, not actual customer data. All admin writes are blocked.

## Verification performed before packaging
- Source diff reviewed; protected product data/pricing/availability, admin auth, order payload, order processing/payment, and website source blocks compared exactly with the original snapshot (ignoring newline convention).
- React JSX parser and TypeScript transpilation: no diagnostics in both changed/new JSX files.
- New component unresolved local identifiers check: passed.
- CSS parsing: no errors.
- Fixture service syntax and endpoint checks: passed using a temporary placeholder index (not an actual compiled app). Product-image map returned 122 entries, read endpoints returned fixtures, order POST/PATCH/payment link, pricing/stock updates, upload and reseller application writes rejected with 405; mock admin login/logout and incorrect PIN behaviour, foreign origin rejection and CSP header checked.
- Actual local Vite build, browser visual/functional testing, real live data verification, admin visual non-regression and all production integration checks remain outstanding.
- Existing payment and collection flow risks noted in CP 1 are intentionally not modified in CP 2. CP 3 must reconcile the legacy collection confirmation payment selector, overweight delivery handling, successful order clearing and pending PayFast order retry safeguards. No live PayFast tests.

## Rollback
Stop the integration server. Restore src/App.jsx from the recovery backup (or `git restore --source=c7623aa -- src/App.jsx` while on the development branch), then remove only the newly added files src/CustomerShopping.jsx, src/CustomerShopping.css, ux-preview/cp2-serve.mjs and ux-preview/CP2-README.md if reverting CP 2 entirely. Do not remove the accepted UX 3/4 preview files. Rebuild the original source if needed. No database or production rollback is necessary because nothing has been deployed.
