# Sahaay

[Local verification, demo recording and shutdown instructions](LOCAL_VERIFICATION.md)

**Relief Coordination Platform** · From donation to verified delivery.

Sahaay was inspired by the official Blanket Run problem statement from AWS Winter Hacks 2026. One installation serves one relief organisation. Visitors can see public needs, register, and offer supplies. The coordinator reviews offers and applications. Volunteers collect and deliver supplies, and shelters confirm physical receipt. Only accepted units enter usable inventory. The operational database starts empty. The [interactive demo](http://localhost:5173/demo) creates fictional data inside a separate temporary workspace.

## Start in the Sahaay directory

Use a supported Node.js 22 LTS installation, npm and Docker Desktop with Compose v2. The workspace also pins Node 22 for npm scripts. The Playwright runner uses Google Chrome on macOS, or the Playwright Chromium installation on other machines. AWS credentials and the AWS CLI are unnecessary for local operations. SAM CLI is optional for infrastructure checks.

```sh
npm ci
npm run db:start
npm run db:init
npm run setup
npm run dev
```

1. Start Docker Desktop before the database. The first build downloads the pinned Amazon image. Compose builds the dedicated `sahaay-dynamodb:local` image and waits for the database to respond.
2. Initialization creates the table, indexes and TTL configuration. It generates a local HMAC key in the ignored `.env` if missing. Repeating initialization preserves existing records.
3. Enter the first coordinator's name, email and a unique 12–128 character password twice. The terminal hides the password. Supply the organisation name, description, public contact email and phone, city, service areas and comma-separated supply categories. Blank categories selects all. The owner, profile and setup lock are created together. There is no default administrator login.
4. Open [Sahaay](http://localhost:5173). The API is at [localhost:4000](http://localhost:4000/api/health). The health check verifies table access. DynamoDB Local listens on `127.0.0.1:8000`. Its root URL requires signed database requests.
5. For subsequent starts run `npm run db:start` and `npm run dev`. Stop the server with Ctrl+C and optionally stop the database with `docker compose stop dynamodb`. Keep the named volume. Removing it deletes the local history.

For custom settings, copy [.env.example](.env.example) to `.env` **before** first initialization or edit the existing file. Preserve `OTP_KEY`. Configure `PORT`, `WEB_PORT`, `DB_PORT`, `TABLE_NAME`, `CLAIM_MINUTES` and `OTP_SECONDS`. Restart affected services after changes. If health returns 503, check `docker compose ps`, `docker compose logs --tail 40 dynamodb`, the port and table name, then run `npm run db:init`. No fallback storage is used.

## Upgrade an existing installation

Keep the existing Docker volume, table name and local key. Run `npm run db:init` once after updating the source, then restart `npm run dev`. Initialization and setup both check the existing bootstrap marker. Version 2 promotes the original coordinator to owner in a conditional transaction, records the migration and preserves passwords, IDs, history and assignments. An ambiguous original owner causes a safe stop. Existing staff without an approval field retain their approved status.

Sign in at [Coordinator login](http://localhost:5173/admin/login) and complete **Organisation settings**. Existing locations are private by default. Add or activate a **Collection point** before approving pickup offers. Enable **Public drop-offs** on each warehouse whose address and hours should be public. Set home pickup and general donation preferences under settings. Without a configured profile the website can take registrations, but new donor offers require configured categories and a supported donation method.

## Access and recovery

- [Home](http://localhost:5173) · [Current needs](http://localhost:5173/needs) · [How it works](http://localhost:5173/how-it-works) · [Create account](http://localhost:5173/register) · [Sign in](http://localhost:5173/login)
- Registration routes are `/register/donor`, `/register/volunteer` and `/register/shelter`. Replace `register` with `login` for the contextual sign-in pages. A protected link preserves its destination, including the selected campaign. The server assigns one role per account.
- [Donor](http://localhost:5173/donor) access is immediate. [Volunteers](http://localhost:5173/volunteer) and [shelters](http://localhost:5173/shelter) start at `/application`. In the [coordinator workspace](http://localhost:5173/coordinator), open the corresponding applications list. Approve, request changes or decline with a reason. Check a representative's authority before linking to an existing shelter. Matching names confer no access. Review and disable or reactivate accounts in **Team accounts**.
- Only the owner can invite another coordinator from **Team accounts**. Share the single-use link privately with the verified recipient. It expires after 24 hours. They set a password at `/reset-password` and sign in. The original owner cannot be deactivated.
- Use [Forgot password](http://localhost:5173/forgot-password) to notify the team. After verifying identity, the owner opens the account and chooses **Create reset link**. The link lasts 30 minutes. The owner can recover access using `npm run recover` from a trusted private terminal on the installation. Never share a screenshot of that terminal. Links use a URL fragment and the database stores only token hashes. The app sends no email or SMS.

## Evaluator tour

Open [Explore demo](http://localhost:5173/demo) in its own browser profile. No credentials are required. Starting the tour replaces that profile's sign-in. Switch roles using the banner. The guide observes actual records and can be hidden. The prepared glove delivery is ready under **Shelter → Quick tour**. Enter the physical count, copy the displayed code, close the dialog and switch to **Volunteer → Quick tour → Enter code**.

For a quick inventory decision, start as **Coordinator → Compare allocations**. Orchard Lodge needs 14 gloves and Harbor Place needs 10 at the same priority. Twelve are available. The default plan offers 12 to the earlier request. **Review split** shows the alternative of 7 and 5, including the warehouses. Close to leave stock untouched or choose **Confirm split**. Verify the two new reservations, the remaining gaps of 7 and 5, and the movement history. Each delivery still requires a volunteer and shelter confirmation.

For a full run, use **Donor** to offer ten unsized blankets with a future pickup time. Follow **Open step** or **Continue as**. Accept the offer as coordinator, claim it as volunteer, record the actual count and submit for inspection. Approve usable units as coordinator. Request ten matching blankets as shelter. Approve the request and reserve stock as coordinator. Create a delivery for the blankets. As volunteer claim, collect, dispatch and request confirmation. Generate a receipt code as shelter and enter it as volunteer. Review the batch outcome in **My donations** and **Donation offers**.

Each evaluator receives a random server-issued session. The server maps it to a private workspace, prefixes every operational partition and both secondary indexes, and expires the workspace after two hours. Switching replaces the session and reloads the browser. Reset creates a fresh isolated workspace. Exit revokes access. Expired rows are removed by the local cleanup job. The regular scheduler only queries ordinary records. Demo creation is limited to ten starts or resets per IP per ten-minute window, with rate limits on switches and changes. Invitations, credential operations and private organisation settings are unavailable in the demo.

## Run a complete relief cycle

Use separate browser profiles for simultaneous users. Each profile shares one session across tabs. Use actual authorised information in the operational workspace. The public campaign is independent of any shelter's private request.

1. **Coordinator** — Publish a need in **Donation needs** or draft one from an approved shortage under **Recommendations**. Use a public area and description. Edit, pause, resume or close it. The progress bar uses accepted quantities. Offered and collected quantities are separate. Remaining units never go below zero.
2. **Donor** — Choose **Donate** on a requirement or make a general donation. Enter items, quantities, condition, optional sizes and notes. Choose pickup or self-drop, review and confirm. Track the reference in **My donations**. Respond to clarification or cancel while awaiting review.
3. **Coordinator** — Review **Donation offers**. Choose a receiving point and confirm the pickup schedule, or approve the selected public warehouse. A self-drop creates a receipt without a volunteer pickup. Use **Self-drop receipts → Record receipt** on physical arrival. For offline donors use **Donation pickups → New donation** without registering an account.
4. **Volunteer** — For pickups, claim the task, check the private instructions, record the actual items and submit for inspection. A coordinator can cancel an uncollected task, including an assigned pickup. Supplies already collected must follow physical inventory procedures.
5. **Coordinator** — Open **Inspections**. Classify the physical count as new, good, needing cleaning or damaged. Only new and good units become available immediately. Label each physical lot with the reference in inventory. Keep lots separate through storage, dispatch and returns. Reinspect cleaning stock before returned units within the same lot.
6. **Shelter** — Open **Supply requests → New request**. Submit matching categories, sizes, priority and a future deadline. The coordinator approves the request, reviews eligible warehouses and remaining stock under **Recommendations**, confirms the reservation and selects **Create delivery**.
7. **Volunteer** — Claim the delivery. Verify labels and quantities before collecting the reserved stock. Dispatch and request confirmation upon arrival. If labels do not match, stop and ask the coordinator to investigate.
8. **Shelter** — Select **Verify receipt**, enter the cumulative physical count and generate a six-digit code. Share it with the assigned volunteer. The volunteer enters the code to confirm. The donor can check the recorded progress without seeing the recipient's identity.
9. **Coordinator** — Reconcile exceptions and review inventory, request balances, stock movements and reports.

### Exceptions

- **Volunteer → Overview** shows supplies, area, deadlines and the next action. Filters use the device's local day. **Show more** reveals the next six jobs. For an assigned pickup with no active receiving point, choose **Notify coordinator** and wait before setting out. **Coordinator → Collection points** can add or activate a point. **Record collection** becomes available on the assigned job. The alert can be sent once per claim.
- Volunteers can release uncollected claims. The scheduler checks for expired claims, overdue tasks and deadlines within 24 hours every minute. A coordinator can submit a collected pickup for inspection or transfer custody of an in-transit delivery to another active volunteer after a physical handoff.
- Until approval, a shelter can edit a pending request. For an approved request, preview a change and submit it with a reason. An increase requires a coordinator decision. Existing approved work can continue. On rejection the previous quantity remains. Reductions that release reservations also need approval. The preview lists the stock and delivery impact. Approval cancels affected uncollected tasks and releases excess units atomically. Create a new task for a reduced reservation. Confirmed and in-transit quantities cannot be released.
- For partial receipts, a coordinator can record several outcomes together. If 25 of 30 arrive, enter 3 returned and 2 lost, or investigate in stages. Unresolved units stay in transit. Returns require quarantine and inspection. Lost and damaged units are recorded separately. A subsequent delivery requires a new recipient code for the updated cumulative total.
- Inspect the responsibility counts on the location or user detail before deactivation. Release assigned tasks or transfer physical custody first. A point with pending inspections and a site with in-transit stock or discrepancies cannot close. A shelter needs another active representative before its last representative can be disabled during transit. Disabling a representative revokes their sessions and previously issued codes. Activate a representative before collection. Inactive sites pause new reservations, claims and collection. Uncollected tasks may be released or cancelled and reservations can be released or resumed on reactivation.
- If an edit conflicts, use **Refresh records**. The draft remains open so you can copy unsaved edits before reopening the latest record.

## Design

```mermaid
flowchart LR
    Browser[React and Vite] -->|same-origin /api| Local[Express and session middleware]
    Local --> Services[Shared TypeScript services]
    Local -->|Authenticated refresh hints| Browser
    Timer[Local scheduler] --> Jobs[Reminder jobs]
    Gateway[API Gateway and Cognito] -.-> Lambda[Lambda HTTP adapter]
    Lambda -.-> Services
    EventBridge -.-> Jobs
    Jobs --> Repository[AWS SDK v3 repository]
    Services --> Repository
    Repository --> Docker[DynamoDB Local volume]
    Repository -.-> Cloud[Amazon DynamoDB]
```

Solid paths run locally. Dashed paths show the AWS target. The frontend uses React Router, TanStack Query, Zod, Tailwind CSS, Lucide and locally bundled Inter. Express, Helmet, Node crypto, the AWS SDK v3 and serverless-http support the backend. Strict TypeScript, Vite, esbuild, tsx, ESLint, Prettier, Node's test runner and Playwright support development. Exact dependency versions and package license metadata are recorded in the npm lockfile. The project was implemented and tested with OpenAI Codex.

### Live workspaces and allocation decisions

The public site loads its own routes first. React loads the workspace module only after authentication, approval and a successful dashboard read. The local Express server offers an authenticated event stream at `GET /api/updates`. The transaction collects audiences, scopes them to the current workspace and publishes once after DynamoDB commits. The stream carries only a refresh signal. TanStack Query coalesces signals, checks the current session and fetches allowed records again. The stream renews through access checks every minute. The **Live** button also refreshes the workspace manually. Dashboard polling every 20 seconds remains the fallback for missed events or separate server processes. Donor lot tracking polls every ten seconds. The Lambda API leaves the stream disabled.

The coordinator may compare two plans for scarce stock. The optional split is limited to the highest eligible priority for an exact item and requires at least two shelters. The planner sums each shelter's unallocated demand, allocates in proportion to those sums, then distributes leftover whole units by largest fractional remainder. Ties follow the existing queue order. It fills each shelter's earlier requests first and reruns the same warehouse and reservation checks. Repeated lines cannot earn extra rounding shares. Shelters may still receive zero when supply is very low.

The comparison appears only when it changes the outcome and fits one transaction, with at most eight eligible request lines and eight proposed source lines in the split. If there is deferred stock or the limits are exceeded, the original per-request planner stays available. The browser sends the split token alone. The server rebuilds the proposal, validates its revision, and writes all reservations, lots, movements, request totals, audit events and notices together. Stale proposals require a fresh review. No database migration is needed for this update. Existing pickups may omit the new `pointRequestedAt` timestamp.

### Design references

The review used read-only GitHub API calls against the source revisions linked below. The implementation uses Sahaay's own components and transactions.

| Reference | Pattern examined | Application in Sahaay |
| --- | --- | --- |
| [Annapurna subscriptions](https://github.com/Pranjulrathour/annapurna.live/blob/7fd307c217a7707f1bd7533906971c032a9a6445/client/src/hooks/useDonations.ts) and [volunteer dashboard](https://github.com/Pranjulrathour/annapurna.live/blob/7fd307c217a7707f1bd7533906971c032a9a6445/client/src/pages/VolunteerDashboard.tsx) | Location filtering, claim ownership and current availability | Volunteers see localities before claiming. Server-confirmed changes refresh competing workspaces, with private addresses restricted to authorised users. |
| [Companion escalation](https://github.com/harshendram/firstcommit-hack/blob/329da62286426cb54d4b981c115311c2f74a6b24/ally/escalation/service.py) and [progress view](https://github.com/harshendram/firstcommit-hack/blob/329da62286426cb54d4b981c115311c2f74a6b24/dashboard/src/components/EscalationProgress.tsx) | A visible handoff to the responsible person | A blocked pickup creates one coordinator notice per claim. Volunteers see the waiting state and the next available action. |
| [Beacon execution](https://github.com/Prashant-thakur77/Beacon/blob/66a8ea8245c986b8efb1e690372748bb441e8906/src/beacon/remediate.py) and [approval records](https://github.com/Prashant-thakur77/Beacon/blob/66a8ea8245c986b8efb1e690372748bb441e8906/src/beacon/approvals.py) | Preview a specific action, check consent, verify its effect | Coordinators compare outcomes before committing a versioned split. Reservation rows and stock movements show what changed. |
| [Vayu advice](https://github.com/hrsh-kr/the-vayu-project/blob/efeb88d42e3955eba0c4a2f49cac1fbd8de09d65/apps/web/src/today/advice.ts) and [summary view](https://github.com/hrsh-kr/the-vayu-project/blob/efeb88d42e3955eba0c4a2f49cac1fbd8de09d65/apps/web/src/today/ui/Hero.tsx) | Connect measurements with a short recommendation | The active needs summary separates received units, commitments and gaps, then links to the relevant decision. |

### Database and consistency

The `BlanketRun` table uses a resource partition `kind` and sort key `id`. Each row stores a version and typed value. Sparse `owner` and `groupKey` indexes use a chronological `sortKey`, prefixed by priority and deadline on request rows. Tables are queried by partition, following DynamoDB continuation keys. Critical decisions use strongly consistent base reads. Index views can briefly lag after a write.

| Partition | Lookup and purpose |
| --- | --- |
| users, emails, sessions | User ID, hashed email or Cognito binding, hashed session ID |
| organisation, campaigns | Single public profile, independently published needs by status |
| offers, receipts | Donor ID and status, linked task, warehouse, inspection and journey |
| tokens | Single-use invitations and password recovery, expiry and epoch |
| demoSessions, demoCleanup | Hashed access token and workspace expiry records |
| collection-points, shelters | Location ID, active flag and optional coordinates |
| pickups, deliveries | Task ID, volunteer index, pickup status or delivery shelter |
| inventory | Hash of point, category, custom supply and size. Indexes by point and category |
| requests, allocations | Shelter and status for demand. Request and shelter for reservations |
| discrepancies, movements | Delivery exception and append-only stock transitions |
| notifications, reads, audit | Audience, per-user read state, actor and entity history |
| meta, keys, rate, otp | Setup lock, plan revision, idempotency and reminder markers, counters and confirmation challenges |

Inventory records carry a versioned batch ledger alongside bin totals. Pre-existing inventory becomes an unattributed balance on its next movement. Each new inspection groups like items by source receipt and warehouse. Reservations select eligible lots in receipt order. Releases restore the selected lots. Allocation and delivery records carry the label and quantity list. When a mixed-lot receipt is short, the confirmed aggregate is recorded immediately, but attribution waits for a verified breakdown of returns, losses and damage or a subsequent verified receipt. The ledger checks conservation including the unresolved pool on every transfer. Reinspection of a return never counts as a second new campaign contribution.

Every stock transfer validates integer quantities and the source balance. The transaction includes state changes, stock, ledger, audit, relevant notifications, user version and operation key. A stale version aborts the entire write. HTTP 409 indicates a conflict. Reload before retrying a business decision. The SDK uses bounded retries for transient failures.

Only approved active requests contribute to outstanding demand, calculated as approved quantity minus confirmed receipts. Pending demand is shown separately. Cancelled, rejected and fulfilled lines retain their historical quantities and contribute zero actionable demand. Unallocated demand also subtracts active commitments. The planner considers active locations and exact categories, supply names and sizes. It sorts requests by Critical, High, Normal, earliest deadline, creation time and ID. It accounts for higher-ranked proposals in a working copy. It ranks sources by Haversine straight-line distance, then available quantity and ID. If any candidate lacks coordinates, all candidates for that line use descending stock then ID. Recommendations change no balances. Approval recomputes and checks the proposal token and plan revision before reserving. Collection moves reserved stock to in transit. Confirmation moves only the received amount to delivered.

### API and security

All paths below start with `/api`. Local browser mutations send JSON, `X-Blanket-Run: 1` and a fresh UUID `Idempotency-Key` per logical operation. Reuse that UUID on transport retry. The database transaction binds the key to the user and a keyed digest of the route and canonical JSON. Identical successful replays return HTTP 409 with `processed: true`. A changed payload or path conflicts without this flag. The browser retries uncertain responses with the same key and reconciles a committed write. It keeps pending keys for ordinary operations in tab storage and uses memory for credential and code submissions. If a code response is lost, explicitly generate a replacement. No plaintext confirmation code or password is stored as a replay result. Keep the original local table name, cookie and HTTP header for compatibility. Session cookies are HttpOnly, SameSite Strict and expire after 12 hours. A password change or account deactivation invalidates previous sessions. The API validates local origins, requires the custom header and does not permit cross-origin browser reads. Roles and ownership come from server records.

| Method | Endpoint or action |
| --- | --- |
| GET | `public/organisation`, `public/needs`, `public/needs/{id}` |
| POST | `auth/register/{donor,volunteer,shelter}`, `auth/forgot-password`, `auth/reset-password`, `team-links`, `application`, `applications/{id}` |
| GET, PATCH or POST | `organisation`, `campaigns` and campaign edits by ID. Pause, resume and close operations use POST |
| GET | `offers`, `offers/{id}`, `offers/{id}/tracking`, `batches/{stockId}`, `demo/guide` |
| POST | `offers`, `offers/{id}/{accept,reject,clarify,reply,cancel}`, `receipts/{id}/{receive,inspect,cancel}`, `demo/{start,switch,reset,exit}` |
| GET | `deliveries/{id}/timeline`, `health`, `auth/session`, `auth/me`, `dashboard`, `allocations/recommend`, `reports/{inventory,requests,deliveries}` |
| GET | `/{resource}` with `page`, `limit` and `q`, or `/{resource}/{id}`. Coordinator index queries can select `owner` or `group` |
| POST | `auth/login`, `auth/logout`, `auth/change-password` |
| POST | `users`, `collection-points`, `shelters` to create and `/{resource}/{id}` to update |
| POST | `pickups` and `pickups/{id}/{edit,claim,release,request-point,collect,submit,inspect,cancel}` |
| POST | `inventory/{id}/{reinspect,correct}` and `notifications/{id,all}` |
| POST | `requests` and `requests/{id}/{approve,reject,preview,change,cancel,accept-change,decline-change}` |
| POST | `allocations/{requestId}/{approve,share,reject,reconsider}` and `allocations/{allocationId}/release` |
| POST | `deliveries` and `deliveries/{id}/{claim,release,collect,dispatch,request-confirmation,generate-code,confirm,handoff,cancel}` |
| POST | `discrepancies/{id}/resolve` |

Updates to locations, account status, donations, requirements, coordinator decisions and mixed resolutions must send the displayed `version`. Stale forms receive 409. Coordinator CSV reports accept an optional category filter such as `GET /api/reports/inventory?category=Blankets`. The Reports page shows the filtered record counts and applies the selection to downloads.

Passwords use randomly salted scrypt. Login and confirmation attempts are rate limited. Six-digit codes use cryptographic randomness, HMAC-SHA256 bound to delivery, quantity and expiry, five verification attempts and single-use transactional deletion. TTL cleanup supplements explicit expiry checks. Keep the local volume, reports, keys, real donor information and sign-in details private. Local services bind to loopback. Anyone with local Docker or database access can bypass application permissions. Use a trusted workstation.

### Local key rotation

An ignored `.env` can still be included by a desktop folder compression tool. Treat any shared copy as exposed. Finish all active confirmations and pending retries, stop the API, and ensure no other local instance is writing. In the project root, run the following command to replace just the key without printing it. If you supply the key through the shell, update that source instead. Restart the API. **Rotation invalidates outstanding confirmation codes** and changes the key used for operation fingerprints. Generate new codes for any outstanding receipts. Existing pre-upgrade codes without issuer information also need replacement.

```sh
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync, renameSync } from "node:fs"
import { randomBytes } from "node:crypto"
const old = readFileSync(".env", "utf8")
const next = old.replace(/^OTP_KEY=.*$/gm, "")
const temp = ".env.rotate"
writeFileSync(temp, next + "\nOTP_KEY=" + randomBytes(32).toString("hex") + "\n", {mode: 0o600, flag: "wx"})
renameSync(temp, ".env")
NODE
npm run dev
```

For a release after reviewing and committing the intended files, use `git archive --format=zip --prefix=Sahaay/ -o Sahaay-source.zip HEAD`. Check the file list before sharing. This omits uncommitted changes. Avoid compressing the entire workspace.

## Test and build

Keep DynamoDB Local running. Each integration or browser fixture creates a unique `Test_` table, generates credentials in memory, and deletes that table at teardown. No fixture populates `BlanketRun`. A forcibly interrupted test may leave an isolated test table.

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
npm run test:ui
npm run test:public
npm run test:live
npm run test:scale
npm run test:restart
npm run build
npm audit
```

If Chrome is unavailable, run `npx playwright install chromium` before browser tests. The build writes `frontend/dist`, `backend/dist/server.cjs` and `backend/dist/lambda.cjs`. Bundles include backend dependencies.

- `test:live` uses port 15179 for two independent volunteer sessions, claim and release propagation, one-time blocked pickup alerts, point activation, account revocation and reduced motion.
- `test:public` uses port 15178 for public registration, mobile onboarding, both donation methods, mixed-donor verification and two demo sessions.
- `test:e2e`, `test:ui` and `test:scale` start temporary APIs and Vite on ports 15173, 15175 plus 15177, and 15174 respectively. They cover the relief cycle, the role and viewport matrix, fault recovery and a larger fictional dataset. UI screenshots go to the ignored `test-results/` folder.
- `test:restart` uses a separate Docker Compose project on ports 18131, 14131 and 15176. It automates setup, runs the Chrome workflow, deliberately stops that database, checks the error responses, recreates its container and compares the saved records. Expected connection errors appear during the outage. It removes only its disposable Compose stack and volume.

[QA_REPORT.md](QA_REPORT.md) lists the latest results and previous baseline. New checks include source limits, rejected proposals, approval races, private fields, mixed inspections and resolutions, account and site closure, demand exports, stale forms and six lost browser responses after committed writes.

## AWS preparation

[The SAM template](infrastructure/template.yaml) defines a retained DynamoDB table and indexes, Lambda adapters, an authenticated API Gateway HTTP API, a Cognito pool and app client, a generated confirmation secret, an EventBridge schedule, CloudWatch log groups, Amplify hosting rules and an optional SNS topic. The scheduled adapter calls the same reminder job as the local process. Lambda uses execution-role credentials. The local SDK creates ephemeral signing material for the loopback endpoint. SAM Local uses the Compose database hostname.

Run these local commands after `npm run build`. Use the Docker network name for your Compose project and update [local.json](infrastructure/local.json) if you changed the table name.

```sh
export AWS_DEFAULT_REGION=us-east-1 AWS_REGION=us-east-1 AWS_EC2_METADATA_DISABLED=true SAM_CLI_TELEMETRY=0
export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
sam validate -t infrastructure/template.yaml
sam validate --lint -t infrastructure/template.yaml
sam build -t infrastructure/template.yaml
sam local invoke Application --skip-pull-image --docker-network sahaay_default --env-vars infrastructure/local.json -e infrastructure/health-event.json
npm run test:sam
```

The health event uses the configured local table. `test:sam` discovers the network via the Compose DynamoDB container. Set `SAM_NETWORK` for a custom network and substitute its name in the optional health command. The first run needs a compatible Lambda runtime image. The test uses `--skip-pull-image` to reuse a cached image. It invokes the actual HTTP and scheduler Lambda handlers against a fresh test table, from donation through verified delivery, competing claims, proportional reservation, stale approval rejection, a partial receipt, return to quarantine, final balances, reminders and an unauthorized inventory read. Synthetic API Gateway identity claims exercise local subject mapping. Live Cognito, JWT validation and cloud resources remain untested.

The HTTP API defaults to Cognito. Only GET under `/api/public/{proxy+}` and POST to `/api/auth/register/{kind}` opt out. The Lambda registration adapter persists a role-bound application and returns `provisioningRequired`. Before release it needs a verified Cognito provisioning adapter and browser token flow. Password recovery, invitations and browser demo sessions run locally. Keep the operational catch-all protected when adding a cloud demo entry point.

### Future release procedure

Only after explicit deployment authorization and a review of AWS cost, IAM, data retention and region choices:

1. Review the SAM changeset and use `sam deploy --guided` in a separate staging account. Record the table, pool, client, API and hosting outputs.
2. Provision users through an administrator-controlled Cognito onboarding flow. Create trusted application user rows with role, active status, epoch and optional shelter ID. Bind the immutable pool subject using an `emails` row whose ID is the SHA-256 hex digest of `cognito:` plus the subject and whose value includes the application user ID. Use the repository row format. Preserve ownership IDs during migration. Never copy local password hashes, sessions, challenges or HMAC keys to the hosted system.
3. Replace the local browser login, password change, logout and account provisioning screens with Cognito flows. Send bearer tokens via the Amplify API rewrite, including authorized CSV fetches. API Gateway validates JWT issuer and audience. The Lambda adapter consumes the verified subject and loads permissions from the database. Local login endpoints are disabled under Lambda.
4. Publish the contents of `frontend/dist` to an Amplify branch, verify rewrite paths, HTTPS and allowed token types, and run the same acceptance scenarios against isolated staging data. Check EventBridge, CloudWatch, backup restoration and throttling. Add and test SNS subscriptions and a publishing adapter only if external delivery is required.

### Current scope and limits

- No AWS deployment, live Cognito connection, outbound email or SMS. Notifications are in-app. The hosted frontend authentication and identity provisioning work above remains for the AWS phase.
- The dashboard refreshes a role-scoped snapshot every 20 seconds. Audit and movement histories are loaded separately with server filtering before pagination. Recent activity uses a small cached query. Full CSV exports remain available. Aggregation and planning read entire relevant partitions and serialize plan-changing writes through one revision. For larger installations, add incremental aggregates and cursor-based reads and load-test contention.
- Each request line supports up to ten simultaneous reserved sources. A public offer supports twelve lines. Offline donations and request submissions support twenty. A stock ledger has a conservative 350 KB size guard. Split very large intake across receiving points and implement ledger archival before high-volume production use. The repository rejects transactions over 100 actions. Divide very large requirements into smaller lines before requesting allocation.
- Distances are estimates between coordinates. There is no route optimization or GPS tracking. Offline receiving locations are chosen at collection, so pending counts at a point include only collections with a recorded destination.
- Local validation used an Apple Silicon Mac and headless Chrome. Vite may report third-party Zod comment annotations. SAM CLI may report Python cryptography deprecations. These warnings did not prevent the local builds or invocation.

Keep private contact details, passwords and live confirmation codes out of recordings. Use only the dedicated demo for evaluator exploration.
