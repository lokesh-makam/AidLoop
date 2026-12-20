# Sahaay QA report

See [the latest Sahaay verification](LOCAL_VERIFICATION.md) for the expanded SAM test, current balances and recording instructions. The results below are historical.

## Winter distribution update

The existing installation was at `c0a342f` when this work began. Development used isolated DynamoDB Local tables and separate Docker Compose projects. The four reference repositories were inspected through read-only `gh api` requests. The [design notes](README.md#design-references) link to the specific revisions.

| Check | Observed result |
| --- | --- |
| Static checks | ESLint, strict TypeScript and the frontend and backend builds passed. The production build splits the 438.41 kB entry script and 76.64 kB workspace script before compression. A 390 px browser test of the built application confirmed that the public home page skips the workspace module, then loaded it in the coordinator demo and approved a split. |
| Unit and database suites | 19 unit and 41 integration tests passed, including nested tests. No failures or skips. [Planner tests](backend/tests/rules.unit.ts) cover rounding, eligibility, multiple warehouses, commitments, repeated requests, small quantities and limits. [Transaction tests](backend/tests/split.integration.ts) check stale and concurrent approvals, conflicting writes, batch conservation, access control, demo isolation and refresh hints. |
| Live workspaces | [Two independent volunteer sessions](e2e/live.ts) verified claim and release visibility within a four-second assertion window. A non-owner could not ask for a receiving point. A coordinator received one notice and activation restored collection. Seven assignments, local filters, a 320 px viewport, reduced motion and access revocation were checked. |
| Public and demo workflows | [Chrome journey](e2e/public.ts) passed the existing donor-to-shelter workflow, both intake methods, mixed-lot tracking, need search, isolation and reset. The two-shelter comparison showed 12 and 0 by deadline versus 7 and 5 proportionally. Dismissing the preview preserved stock. Confirming created both reservations. Nine viewport sizes from 320 to 1920 px were checked. |
| Existing workspaces | The end-to-end workflow passed competing claims, receipt verification, quantity changes, discrepancy reconciliation and account changes. Browser checks covered 51 role and route combinations, 31 authorised pages, 23 dashboard counters, 22 record details and two dialogs. Six interrupted responses reconciled once. The scale fixture included 500 pickups and 250 deliveries. |
| Clean source copy | Copied 91 project files without dependencies, generated assets, private configuration or operational data. A fresh `npm ci` installed 338 packages. The restart test passed initialization, interactive setup, development startup, an intentional database outage and recovery with the same 17 record groups. The project dependency audit reported zero known vulnerabilities. |
| Local AWS checks | SAM validation, lint, build and the existing local workflow passed with 34 Application invocations and two Scheduler invocations. The simulated receipt finished with 15 delivered and 5 available. New split approval and live browser checks used Express and DynamoDB Local. |

### Corrections and boundaries

An early test run overlapped the planner edit and hit an unfinished helper. The completed planner passed the full rerun. The rounding test was corrected to account for splits that coincide with the default plan, including 11 units for two equal gaps of six. The UI omits redundant comparisons.

During account deactivation, an early live refresh could request protected records after the session was revoked. The client now rechecks its session before refreshing records. The prior browser workflow and an explicit live revocation test passed. Private fields remain subject to server authorization on every read.

The event stream runs in one local Express process. Disconnected clients and other processes rely on periodic reads. The Lambda adapter does not expose a persistent stream. The optional split covers up to eight eligible request lines and eight proposed source lines at the highest matching priority. Full rules and a repeatable demo are in the [README](README.md#evaluator-tour). Testing used headless Chrome and local services. AWS deployment, live Cognito and physical devices remain outside this verification. Existing dependency notices from ESLint, Zod and SAM CLI did not block the checks.

## Previous public platform and evaluator demo review

That verification used the existing repository and an isolated source copy on macOS with Docker Desktop, DynamoDB Local and headless Chrome. The repository was initially clean at `8721a50`. Baseline checks began before the feature changes. The original suites passed, including the 15 unit and 36 integration tests. The original browser tests were updated for public routing, return-to-page login and explicit identification of mixed-batch exceptions. Their prior assertions remain in place.

### Earlier execution results

| Check | Result |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build` | Passed. TypeScript, Vite and the server and Lambda bundles built locally. |
| `npm test`, `npm run test:integration` | 15 unit and 39 integration tests passed, including nested tests. Zero failures or skips. |
| `npm run test:e2e` | Passed the original pickup, partial receipt, return, request change, access, reporting and account workflows. |
| `npm run test:ui` | Passed 51 original role and route combinations, 31 allowed pages, 22 details and two dialogs at nine sizes. Six lost commit responses reconciled once. |
| `npm run test:public` | Passed new public, registration, mobile, donation, allocation, demo, organisation and invitation journeys in Chrome. |
| `npm run test:scale` | The 500-pickup, 250-delivery fixture passed with 100 volunteers, 25 shelters, 250 requests and 1,250 movements. One measured snapshot was 690,061 bytes and took 45 ms locally. |
| Fresh install | Copied 84 intended files without environment secrets, dependencies or generated output. `npm ci` installed 338 packages. `npm audit` reported zero known vulnerabilities. |
| `npm run test:restart` | Verified `db:start`, `db:init`, interactive `setup` and `dev` in the fresh copy. Injected a database outage and verified safe errors, restart, existing cookies and 17 persisted groups. |
| SAM | `sam validate -t infrastructure/template.yaml`, validation with `--lint`, `sam build -t infrastructure/template.yaml` and `npm run test:sam` passed. The run invoked Application 34 times and Scheduler twice using Docker and DynamoDB Local. |

The restart comparison included users, inventory, requests, allocations, deliveries, pickups, movements, shelters, collection points, discrepancies, notifications, audit, organisation, campaigns, donor offers, receipts and batches. HTTP 503, 500 and loopback connection errors during the deliberate outage were expected. Disposable test tables and separate Compose projects kept fictional fixtures out of the operational data. Local health and public routes returned 200 after the real installation's idempotent owner migration. Anonymous dashboard access returned 401.

### What the new tests established

- [Identity and migration](backend/tests/onboarding.integration.ts) checked privilege injection, foreign shelter association, approvals, updates, rejection, disabled sessions, invitation reuse and expiry, reset expiry, owner protection and migration replay. A simulated prior inventory record retained its balances as unattributed stock after correction. The private owner-recovery command was separately exercised in a disposable terminal session.
- [Offer and batch tests](backend/tests/donation.integration.ts) exercised both donation methods, concurrent acceptance, self-drop receipt, mixed inspection, allocation and resolution. They checked campaign pause, resume, over-target acceptance, cancellation, clarification and closure. Reinspection added the newly usable cleaning units without counting previously accepted returns again.
- [Browser workflows A–G](e2e/public.ts) used two donors. The first offered 20, had 18 collected, 15 accepted, two quarantined and one rejected. The second delivered 15 directly. A reservation for 25 selected 15 and 10 in order. After 23 arrived, attribution stayed pending until a coordinator identified two returns from the second lot. Donor totals became 15 and eight confirmed. Aggregate stock showed 23 delivered, five available and four quarantined. The donor-overview and tracking routes expose no recipient identity.
- [Evaluator isolation](backend/tests/demo.integration.ts) and the browser tests checked two simultaneous workspaces, the complete ten-step guided journey, quick verification, switching, reset, exit, expired access and cleanup. The service rejected a supplied workspace ID and demo access to private settings, real sign-in and invitation creation. A second evaluator and the ordinary inventory stayed unchanged.
- [Concurrency](backend/tests/concurrency.integration.ts), [review regressions](backend/tests/review.integration.ts) and the new browser suite covered competing claims, stale plans, repeated codes, concurrent returns, interrupted submissions and immutable request ownership. The new donor flow retried a deliberately lost response and preserved a single offer.
- The additional route matrix included public pages, all role-specific login and registration pages, the four workspaces, application review, campaigns, offers, receipts, quarantine, organisation settings and donation tracking. Width and height pairs were 320×568, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1280×800, 1440×900 and 1920×1080. The tested pages passed overflow checks. These checks used browser emulation.
- [SAM invocations](scripts/sam-test.ts) covered anonymous reads, protected denials, donor and volunteer registration, pending and approved access, publication, offer acceptance, the original pickup and distribution path, batch totals and reminders. The final inspected stock contained five available and 15 delivered with no live challenge.

### Regressions resolved

| Finding | Correction and check |
| --- | --- |
| Separate batch writes exceeded DynamoDB's 100-action transaction limit during a mixed 20-line inspection. | Embedded lot balances in the versioned stock row. The original 20-line transaction test and contention tests passed. |
| Returning from login could lose the requested resource. | Redirect to the validated local destination after the session is saved. Direct inventory access and selected donation needs passed. |
| Required empty options blocked general donations and approving a new shelter. | Made the campaign optional when general offers are enabled and the existing-shelter choice optional. Both Chrome paths passed. |
| Mixed returns could not be safely assigned from total quantities alone. | Withhold donor attribution and require physical label counts. Invalid breakdowns failed and the verified mixed resolution passed. |

### Scope of the result

No deployment or live external messaging took place. SAM used synthetic verified-subject events. Hosted Cognito sign-in, Gateway authorization, IAM, hosted demo routing, managed TTL and physical devices still require separate verification. The local demo is time-limited. Warehouse staff must preserve batch labels and report actual counts. The ledger size guard, operational limits and restart instructions are in the [README](README.md). npm reported a deprecation notice for the existing ESLint release. Vite reported third-party Zod annotations and SAM CLI reported a Python cryptography deprecation warning. These did not block the checks.

## Prior review archive

The following material records the previous three-role version. Its counts, timings, coverage and session descriptions are historical.

<details>
<summary>Original review and regression matrix</summary>

Relief Coordination Platform · Independent review follow-up · 18 December 2026 · macOS on Apple Silicon

## Result

**The tested local workflows passed.** The original review had 8 unit and 26 integration tests. Those earlier results are separate from the final rerun below. The earlier app name was replaced with Sahaay. The internal table name, session cookie, request header and original volume remain compatible.

The fresh run copied all 70 intended source, config, documentation and test files without prior dependencies, generated builds, private environment or Git metadata. It ran `npm ci`, `npm run db:start` and `npm run db:init` with an isolated Compose project on port 18323. The restart test launched another disposable stack, answered the interactive `npm run setup` prompts, started `npm run dev` on ports 15176 and 14131 and exercised Chrome with new accounts. The original app database remained stopped throughout verification.

The DynamoDB Local image was `sahaay-dynamodb:local`. Direct and proxied health checks passed. The API ran the local scheduler. Repeated scheduler jobs were checked with controlled times. Browser and Node suites used randomly named test tables. The restart test deliberately produced HTTP 503 and 500 responses during an outage, then compared 12 collections after replacing the database container and restarting the servers. Tests included the separately paginated histories. No fixtures were added to operational storage.

## Test execution

| Final run | Executed | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Unit | 15 | 15 | 0 | 0 |
| Integration, including the three subsets below | 36 | 36 | 0 | 0 |
| ↳ Dedicated API and security file | 5 | 5 | 0 | 0 |
| ↳ Dedicated concurrency and conservation file | 10 | 10 | 0 | 0 |
| ↳ Independent review regressions | 10 | 10 | 0 | 0 |
| Acceptance workflows A–L | 12 | 12 | 0 | 0 |
| Additional large-dataset scenario | 1 | 1 | 0 | 0 |

Node reported **51 tests passed**, counting parent tests and nested cases. The API file contains four nested cases and the concurrency file contains nine. The independent review file has nine nested cases. Other integration files also exercise HTTP and contention. The last two rows count workflows by scenario, independently of the Node runner. Playwright scripts use browser assertions directly. Restart repetitions, coverage runs, individual HTTP calls and viewport checks are excluded from the workflow counts.

- `npm run lint`, `npm run typecheck`, `npm run build`, SAM validation and SAM build passed. `npm audit` reported zero known dependency vulnerabilities at the time of testing.
- Node coverage of backend source files loaded by unit and integration tests measured **98.08% lines, 93.73% branches and 94.55% functions**. Browser and SAM processes were outside that measurement.
- Tooling included workspace Node 22.24.0, npm 11.10, Docker 28.0.4, Compose 2.34, Git 2.50.1, Playwright 1.66 with Chrome, AWS CLI 2.44.1 and SAM CLI 1.175.0. The host Node version was 25.2.1. See [README](README.md#test-and-build) for the commands.

## Follow-up findings and regression coverage

The pre-fix API run reproduced 11 recommended sources followed by a 400, a rejection that disappeared after adding an unrelated point, an approved quantity that jumped from 11 to 100 without review, donor contact in a completed volunteer record, instructions in an open delivery and a code issued by an inactive shelter. Source inspection also confirmed per-attempt retry keys, missing version checks, full history downloads, incorrect closed demand and single-outcome inspection and discrepancy forms.

| Priority | Change | Verified result |
| --- | --- | --- |
| Critical | Cap planning and approval with one limit, count existing reservations, isolate rejected requests from global plan revisions | Tests at 0, 1, 9, 10, 11 and 18 locations verified reservation capacity and separate deferred quantities. One approval won each race. Ten reservations plus a later one-unit batch met an 11-unit request. Multiple rejections persisted until explicit reconsideration. |
| Critical | Enforce private fields at source and separate locality from address | Different volunteers saw public area and city without donor or instruction leaks across dashboard, direct reads, search, audit, notifications or related locations. Expiry, cancellation, handoff and completion revoked private access. Legacy records kept their address private. |
| Critical | Bind operation IDs to actor, route and normalized body | Playwright fetched the real successful response then aborted delivery to the page. Registration, requests, corrections, approvals, delivery creation and confirmation each retried with the same key. Six reconciliations completed without duplicate writes. Different bodies and paths conflicted. Invalid code retries counted once. |
| High | Preserve approved demand pending a coordinator decision | 11 stayed approved during a proposed increase to 100. The estimated extra shortage was 85 against 15 available. Approval, decline, concurrent decisions, stale versions, partial allocation, dispatch and receipt were exercised. Cancelled and rejected CSV lines kept original quantities and zero actionable demand. |
| High | Separate collection from final counts | A single 18-unit line became 15 available, 2 quarantined and 1 rejected. Invalid counts, unreasoned corrections and duplicate approval failed. Twenty mixed lines committed atomically. |
| High | Protect closure and disputed balances | Active custody, inspection and last-representative checks blocked unsafe deactivation. A revoked issuer could not authorize an old code. A 30-unit browser shipment with 25 confirmed split the remaining 5 into 3 returned and 2 lost. API tests also covered partial resolution, damage and a newly verified follow-up. |
| Medium | Preserve drafts and list context, improve tracking and focus | Two tabs edited the same point. HTTP 409 protected the first address and the second draft survived refresh. List filters survived detail navigation. The mobile drawer returned keyboard focus. The timeline showed recorded delivery events. |

New assertions are in [unit rules](backend/tests/rules.unit.ts), [review integration](backend/tests/review.integration.ts), [browser review](e2e/review.ts), [UI matrix](e2e/ui.ts), [scale](e2e/scale.ts), [restart](scripts/restart.ts) and [SAM](scripts/sam-test.ts). OpenAI Codex assisted with implementation, test development and execution.

## Feature verification matrix

C means coordinator, V means volunteer and S means shelter representative. Workflow letters follow the QA brief. Test references link to the scripts or identify the backend test file.

[Rules](backend/tests/rules.unit.ts) · [Setup](backend/tests/setup.integration.ts) · [Auth](backend/tests/auth.integration.ts) · [API](backend/tests/api.integration.ts) · [Race](backend/tests/concurrency.integration.ts) · [Core](backend/tests/core.integration.ts) · [Jobs](backend/tests/operations.integration.ts) · [Flow](e2e/workflow.ts) · [UI](e2e/ui.ts) · [Scale](e2e/scale.ts) · [Restart](scripts/restart.ts) · [SAM](scripts/sam-test.ts)

| Feature | Role | Scenario | Expected | Observed | Status | Test |
| --- | --- | --- | --- | --- | --- | --- |
| Bootstrap | C | Run interactive setup, repeat it | One account, hidden input | One user created, second setup prevented | PASSED | Setup, Auth, Restart |
| Authentication | All | Sign in, reload, expire one session, sign out | Valid session persists, invalid sessions denied | Browser returned to login, second session stayed active until revoked | PASSED | API, Auth, UI, Flow |
| Account settings | All | Toggle password display, submit wrong current password, then change password | Reject invalid change and revoke old sessions on success | HTTP 400 for wrong password, previous credentials and sessions failed after change | PASSED | Auth, API, UI, Flow |
| Team access | C | Add both roles, disable and enable an account, attempt privilege escalation | Restrict roles, require fresh login | Invalid coordinator creation and duplicate email blocked, old session stayed invalid | PASSED | API, Flow |
| H · Role and ownership checks | All | Direct routes, changed browser storage, foreign IDs and restricted API calls | Only permitted resources visible | 20 denied route combinations, HTTP 401/403/404, unclaimed donor contact hidden | PASSED | API, Core, Race, UI, Flow |
| Input and transport | All | Malformed JSON, object input, cross-origin POST, missing header, invalid dates, coordinates and quantities | Reject invalid data safely | Errors redacted, cookie flags checked, script text rendered inert, 11th failed login throttled | PASSED | Rules, API, Jobs, UI |
| Location directories | C | Create, search, update, deactivate, reactivate, duplicate and use invalid IDs | Preserve history, block duplicates and invalid links | Normalized duplicates returned 409, missing records 404, inactive sites excluded | PASSED | API, Race, Flow |
| Donation offers | C | Create multiple items, edit, resubmit stale version, cancel | Only open offers editable, no stock credit | Updated sizes and notes saved, stale or claimed edits blocked, stock unchanged | PASSED | API, UI |
| C · Assignment contention | V, C | Race 2, 5, 10 and 20 pickup claims, release, reclaim and refresh | One owner and one assignment event | One success per race, losers got 409, one audit event and two audience notices | PASSED | Race, Core, Flow |
| A · Collection and inspection | V, C | Offer 20, collect 18, submit twice and inspect concurrently | Credit actual quantities once | 15 available, 2 quarantined, 1 rejected, offer retained. Also collected above estimate | PASSED | Race, Flow, UI |
| G · Quarantine and corrections | C | Approve one cleaned unit, reject one, retry, adjust with reason | No double use or negative balances | 16 usable and 2 rejected before correction, invalid excess and blank reasons blocked | PASSED | Race, UI, Flow |
| Ledger and audit | C | Rebuild balances from movements, force stale and duplicate-key writes | Reconcile all bins, abort whole failed writes | Stock, commitments, deliveries and related events matched, failed writes left no partial changes | PASSED | Race, Jobs |
| Supply requests | S, C | Submit linked lines, approve, reject, cancel, try foreign changes | Separate tracking per line, ownership enforced | Batch retained, statuses and ownership checked, unauthorized changes denied | PASSED | Core, API, UI |
| Allocation planning | C | Priority, ties, distance, missing coordinates, split sources, size and shortage | Deterministic compatible plan without mutation | Stable repeat plan with correct shortage, inactive and incompatible sources excluded | PASSED | Rules, Core, Race |
| D · Reservations | C | Two coordinators reserve 40 and 30 against 50 | Never oversell | One initial 200 and one 409, refresh allocated 50 in total, stale approvals failed | PASSED | Race, UI |
| Release and reconsideration | C | Decline, restore and release, race release with approval | Each reservation released at most once | Repeat release failed, ledger reconciled after race | PASSED | UI, Core, Race |
| E · Requirement changes | S, C | Change 40 to 20 after allocation, reassign excess, try stale edits and cancellation | Only eligible excess released | 20 released, other shelter reached 30 committed, in-transit and delivered units protected | PASSED | UI, Core, Race |
| Delivery lifecycle | C, V | Create, claim, release, cancel, collect, dispatch, request confirmation and hand off custody | Move reserved units once, enforce custody | Invalid transitions, inactive sites, pending changes and quantity overrides blocked. Handoff invalidated the prior code | PASSED | Core, Race, UI, Flow |
| B · Verified receipt | S, V | Issue, expire, regenerate, exhaust attempts, race confirmations and replay | Only authorized receipt counts once | One winning confirmation, request fulfilled, challenge stored as a digest and excluded from volunteer data | PASSED | Rules, Core, Race, Flow |
| F · Partial delivery | All | Confirm 25 of 30, race two physical returns | Keep 5 in transit pending resolution | Exactly 25 delivered and 5 quarantined after one resolution. No automatic restock | PASSED | Race, Flow |
| Other discrepancy outcomes | All | Recount with fresh code, record loss or damage | Conserve units and close affected commitment | Follow-up delivery credited once, separate loss and damage runs each accounted for 2 units | PASSED | Core |
| Notifications and history | All | Read one, mark all, navigate, check actor and audience | Private, persistent read state and authorized links | Read state saved, other shelter denied, audit and movement links opened | PASSED | Jobs, Race, UI, Flow |
| I · Scheduler | All | Expire claims, run overdue and deadline jobs repeatedly | Release uncollected work only, avoid duplicates | Reopened eligible assignments, retained collected work, one overdue notice per audience | PASSED | Jobs, Core, UI, SAM |
| Dashboards | All | Empty and mixed datasets | Role-specific values match records | 12 coordinator zero counters and 23 mixed-state counters matched | PASSED | UI, Scale |
| Lists and reports | C | Search, filter, page, download all three CSVs, test quoting and formulas | Correct count, category and escaping | All downloads completed, quoted values and formula protection verified | PASSED | API, Flow, UI, Scale |
| Recovery and duplicate submissions | All | Slow, interrupted and non-JSON response, double submit and status errors | Show feedback, retry, avoid duplicate work | Successful retries, one persisted donation and visible 400/429 messages | PASSED | UI, Restart |
| J · Persistence | All | Stop isolated database and API, replace container, restart and reload | Signal outage and preserve all records | Health 503 and redacted 500 during outage, original session and 12 collections matched after recovery | PASSED | Restart |
| K · Local AWS execution | All | Invoke real HTTP and scheduler adapters in Docker | Enforce role and persist relief workflow | Volunteer inventory access denied, receipt verified, balances reconciled, reminder recorded | PASSED | SAM |
| L · Mobile operation | V, S, C | Run workflows at phone widths and inspect layout across sizes | Accessible actions without horizontal overflow | Mobile collection and confirmation completed, layout checks passed | PASSED | Flow, UI |
| Hosted authentication and deployment | All | Real tokens, managed infrastructure and hosting | Requires authorized staging environment | Cloud deployment excluded from this QA run | NOT TESTED | See AWS limits below |

## Earlier issues retested

| Severity | Reproduced issue and cause | Fix and verification |
| --- | --- | --- |
| High | An open offer could only be replaced. The edit endpoint returned 404 and the UI had no form for it. | Added a coordinator action with version checking and local time conversion. API and UI passed, including stale and claimed records. |
| High | A delivery could be claimed for an inactive location or pending change. Blocking the write alone left unavailable jobs visible. | Guarded the request and both locations in the transaction. Filtered open work on the API and dashboard while retaining assigned history. Race verified hide, deny, restore and release. |
| High | The password schema accepted twelve spaces because it only checked length. | Required a non-space character. API rejected the blank password. Auth and setup passed. |
| Medium | Directory duplicates survived spelling case and spacing changes. | Checked normalized name, city and address per location type under the plan revision guard. API verified conflicts and retained 404 for missing IDs. |
| Medium | Free-form contacts and date format checks allowed invalid contacts and past dates. | Added contact and future-time validation. API and UI verified rejection and retry. |
| Medium | An inactive shelter could increase demand, version zero bypassed stale checks and unchanged quantities advanced to confirmation. | Checked active status on increases and shared version and quantity checks between preview and commit. API, Race and UI passed. |
| Medium | Collection ignored an unexpected quantity field, reporting success despite the caller supplying a different count. | Only an empty collection body is accepted. Race rejected a 31-unit override on a 30-unit allocation before stock moved. |
| Medium | CSV exports lacked category selection. | Implemented matching filters and counts for inventory, requests and deliveries. API, UI and Scale verified downloads, totals and empty categories. |
| Medium | Pending UI state alone left a window for repeated submits. Invalid or delayed responses lacked consistent handling. | Added an immediate submission guard, request timeout and response checks. UI verified a single record and successful error recovery. |
| Medium | A sticky form action obscured fields, narrow navigation wrapped poorly and long names overflowed dialogs and profiles. | Adjusted scrolling, wrapping and option labels. Repeated the layout matrix and inspected phone screenshots. |
| Low | Test fixtures sometimes selected the wrong session or crossed a scheduler or rate-limit window. | Targeted the browser cookie hash, asserted the second session stayed valid, moved scheduled dates outside the reminder window and kept bursts inside a single rate window. Clean reruns passed. |

## UI and scale

Three roles were exercised in separate Chrome sessions, including two coordinators approving simultaneously. The 17 routes were overview, pickups, inspections, collection points, inventory, movements, shelters, requests, recommendations, allocations, deliveries, discrepancies, team accounts, reports, activity history, notifications and profile. Sign-in, unknown routes, record details and dialogs were also exercised.

The role matrix checked 51 combinations. All 31 permitted pages were checked at 320×568, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1280×800, 1440×900 and 1920×1080, for 279 page-size checks. A further 22 role-specific record detail views and two new dialogs passed width and dialog checks at all nine sizes, adding 216 checks. No measured horizontal overflow or uncaught page error remained in that run. The core flow also checked for unexpected HTTP, network and console errors. Deliberate faults included aborting a request and redirecting a dashboard fetch to a real HTML page.

- The contention fixture used two coordinators, ten volunteers, four shelter representatives, four shelters, four points and 25 offers. The 20-attempt race reused the ten authenticated volunteers.
- The scale fixture used 100 volunteers, one coordinator, 25 shelters, four points, 500 pickups, 250 requests, 250 allocations, 250 deliveries and 1,250 movements. The fixture wrote historical records through database transactions. Search, sorting, both paging directions, tabs, secondary-index queries and filtered CSV totals passed. The files totaled 4,000 available, 0 outstanding and 1,000 received.

The earlier QA report measured 1,696,019 bytes. The comparison below reran the original scale script before this round of changes and retained its measurements in the updated script. Measurements are individual observations, not throughput guarantees.

| Local measurement | Before this review | Final clean run |
| --- | ---: | ---: |
| Dashboard payload | 1,696,019 bytes | 690,032 bytes |
| Dashboard API | 96 ms | 47 ms |
| Login submission to dashboard | 396 ms | 322 ms |
| List rendering | 151 ms | 87 ms |
| Filter and search | 69 ms | 62 ms |
| Ten paged searches together | 101 ms | 84 ms |
| Node test, API and Vite resident memory | 414 MiB | 423 MiB |

The dashboard response fell by 59.3%. Audit and movement data now load separately. The test confirmed 1,250 ledger entries independently, fetched the last page of filtered movements, checked the complete CSV totals and verified empty history arrays on the dashboard. General search and planning can still read whole relevant partitions. Peak production load was not measured.

## AWS verification

The SAM CLI validated the template, linted it and built the ARM64 Node 22 functions from the bundled backend. A separate health invocation returned 200 during the earlier QA round. [The SAM test](scripts/sam-test.ts) then used real `sam local invoke` calls with an isolated table, generated local secret, test subject mappings and the Compose network. It exercised the shared application services with AWS SDK v3 against DynamoDB Local.

```sh
npm run build
export AWS_DEFAULT_REGION=us-east-1 AWS_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true
sam validate -t infrastructure/template.yaml
sam validate --lint -t infrastructure/template.yaml
sam build -t infrastructure/template.yaml
sam local invoke Application --docker-network sahaay_default --env-vars infrastructure/local.json -e infrastructure/health-event.json
npm run test:sam
```

The latest SAM workflow ran **19 Application events and two Scheduler events**. One inventory read returned the expected 403. The other 18 requests passed. They created a point, shelter and donation, claimed and inspected a collection, submitted and approved a request, reserved stock, scheduled and dispatched a delivery, issued a code and verified receipt. The first scheduler run recorded a deadline notice. The second followed fulfillment.

DynamoDB assertions verified 20 inspected units, 15 reserved, then 15 in transit, and finally 15 delivered with 5 available, zero reserved, zero in transit, four movements, a fulfilled request, a closed allocation and a consumed challenge. A registry timeout occurred on the first extended run. The rerun used the cached runtime with `--skip-pull-image` and detected the active Compose network automatically.

## Repository checks

A value-suppressed scan checked common credential formats and sensitive filenames across 70 current files, two reachable commits and 80 unique historical blobs. No matches were found. The ignored local environment was excluded. A rotation rehearsal used a synthetic temporary key and verified permissions and preserved configuration. No operating key was rotated. See [rotation instructions](README.md#local-key-rotation). Git history was not rewritten. The scan cannot certify the contents of a previously distributed archive.

## Limits

- No AWS deployment. Synthetic Gateway events supplied the identity claim. Live JWT validation, Cognito onboarding, IAM enforcement, hosted DynamoDB, API Gateway, Amplify, EventBridge delivery, Secrets Manager, SNS and CloudWatch remain unverified. Hosted sign-in and provisioning need the work described in [the release procedure](README.md#future-release-procedure).
- Chrome viewport emulation covered mobile layouts. Physical phones, Safari, Firefox, every possible combination of control, page and fault, prolonged load and a complete audit of external logs were outside this run. Controlled outages tested service recovery. Transaction conflicts tested atomic rollback separately.
- The clean install showed an ESLint deprecation notice. Rollup removed two third-party Zod comment annotations. SAM CLI emitted a Python cryptography deprecation warning and copied prebundled functions without a package manifest. These messages did not prevent builds or invocations. No unresolved critical failure was observed in the executed checks.

</details>
