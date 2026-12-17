# Blanket Run

Blanket Run coordinates winter relief for the WeMakeDevs AWS Winter Hacks 2026 project. It helps a coordinator see which donations actually arrived, what passed inspection, which shelters still need supplies, and who has custody of stock. Volunteers claim tasks. Shelter representatives request supplies and confirm receipts. The local database starts empty.

## Start in the AidLoop directory

Use a supported Node.js 22 LTS installation, npm and Docker Desktop with Compose v2. The workspace also pins Node 22 for npm scripts. The Playwright runner uses Google Chrome on macOS, or the Playwright Chromium installation on other machines. AWS credentials and the AWS CLI are unnecessary for local operations. SAM CLI is optional for infrastructure checks.

```sh
npm install
npm run db:start
npm run db:init
npm run setup
npm run dev
```

1. Start Docker Desktop before the database. The first build downloads the pinned Amazon image. Compose builds the dedicated `aidloop-dynamodb:local` image and waits for the database to respond.
2. Initialization creates the table, indexes and TTL configuration. It generates a local HMAC key in the ignored `.env` if missing. Repeating initialization preserves existing records.
3. Enter a full name, email and a unique 12–128 character password in the terminal. Password input is hidden. The first coordinator and the setup lock are created in one transaction. There are no default credentials or public registration. If the app is already running after initialization, use a second terminal for setup.
4. Open [Blanket Run](http://localhost:5173). The API is at [localhost:4000](http://localhost:4000/api/health). The health check verifies table access. DynamoDB Local listens on `127.0.0.1:8000`. Its root URL requires signed database requests.
5. For subsequent starts run `npm run db:start` and `npm run dev`. Stop the server with Ctrl+C and optionally stop the database with `docker compose stop dynamodb`. Keep the named volume. Removing it deletes the local history.

For custom settings, copy [.env.example](.env.example) to `.env` **before** first initialization or edit the existing file. Preserve `OTP_KEY`. Configure `PORT`, `WEB_PORT`, `DB_PORT`, `TABLE_NAME`, `CLAIM_MINUTES` and `OTP_SECONDS`. Restart affected services after changes. If health returns 503, check `docker compose ps`, `docker compose logs --tail 40 dynamodb`, the port and table name, then run `npm run db:init`. No fallback storage is used.

## Run a complete relief cycle

Use separate browser profiles for the three roles. Tabs in one profile share the same session. Select a record row to view its details and actions.

1. **Coordinator** — Register a receiving location under **Collection points** and a recipient under **Shelters**. Use **Team accounts → New account** to create a Volunteer and a Shelter account. Select the registered shelter for its representative. Give each person a separate initial password privately. Users can change passwords in the account menu.
2. **Coordinator** — Open **Donation pickups → New donation**. Enter contact, timing and estimated item lines. Offers never add stock. The volunteer sees the private pickup details only after claiming.
3. **Volunteer** — Open **Donation pickups → Available**, claim the pickup, record actual quantities, sizes, conditions, receiving points and notes. Add separate lines for different conditions. Submit for inspection.
4. **Coordinator** — Open **Inspections**, check each condition and approve. Check **Inventory** and **Stock movements**. New and good supplies become available. Cleaning holds stock in quarantine. Reinspect cleaned or returned supplies before reuse. Damaged donations go to rejected stock. Corrections require a reason.
5. **Shelter** — Open **Supply requests → New request** and submit matching categories and sizes, priority and deadline. Multiple lines are submitted atomically and linked, with independent review and fulfillment for each line. For Other supplies use the name registered by the coordinator.
6. **Coordinator** — Approve a request, review **Recommendations**, then reserve stock. Under **Allocations** open each approved source and create a delivery. Declining a proposal releases its place in the current plan. Reconsider it to include it again.
7. **Volunteer** — Claim the delivery, collect supplies, dispatch and request confirmation at the destination.
8. **Shelter** — Open **Deliveries → Verify receipt**. Enter the cumulative amount physically received, generate a six-digit code and share it directly with the assigned volunteer. A new code invalidates the old one.
9. **Volunteer** — Enter the code on the delivery. Check the confirmed quantity, request progress, inventory ledger, notifications and activity history. The coordinator can export inventory, request and delivery CSVs under **Reports**.

### Exceptions

- Volunteers can release uncollected claims. The scheduler checks for expired claims, overdue tasks and deadlines within 24 hours every minute. A coordinator can submit a collected pickup for inspection or transfer custody of an in-transit delivery to another active volunteer after a physical handoff.
- A shelter can preview and change a requirement or cancel an eligible request. Excess reservations require coordinator approval. Approval releases the excess and cancels affected tasks atomically. Create a replacement task for any reduced reservation. In-transit commitments need resolution before reduction below that balance.
- A partial confirmation opens **Discrepancies**. The remainder stays in transit. A coordinator can record physical return to quarantine, loss, damage or a subsequent receipt. Subsequent receipt requires a fresh shelter code for the updated cumulative quantity.
- Deactivate accounts or locations to retain their history. Resolve or release outstanding work before retiring a location. Inactive sources are excluded from new recommendations.

## Design

```mermaid
flowchart LR
    Browser[React and Vite] -->|same-origin /api| Local[Express and session middleware]
    Local --> Services[Shared TypeScript services]
    Timer[Local scheduler] --> Jobs[Reminder jobs]
    Gateway[API Gateway and Cognito] -.-> Lambda[Lambda HTTP adapter]
    Lambda -.-> Services
    EventBridge -.-> Jobs
    Jobs --> Repository[AWS SDK v3 repository]
    Services --> Repository
    Repository --> Docker[DynamoDB Local volume]
    Repository -.-> Cloud[Amazon DynamoDB]
```

Solid paths run locally. Dashed paths show the AWS target. The frontend uses React Router, TanStack Query, React Hook Form, Zod, Tailwind CSS, Lucide and locally bundled Inter. Express, Helmet, Node crypto, the AWS SDK v3 and serverless-http support the backend. Strict TypeScript, Vite, esbuild, tsx, ESLint, Prettier, Node's test runner and Playwright support development. Exact dependency versions and package license metadata are recorded in the npm lockfile. The project was implemented and tested with OpenAI Codex.

### Database and consistency

The `BlanketRun` table uses a resource partition `kind` and sort key `id`. Each row stores a version and typed value. Sparse `owner` and `groupKey` indexes use a chronological `sortKey`, prefixed by priority and deadline on request rows. Tables are queried by partition, following DynamoDB continuation keys. Critical decisions use strongly consistent base reads. Index views can briefly lag after a write.

| Partition | Lookup and purpose |
| --- | --- |
| users, emails, sessions | User ID, hashed email or Cognito binding, hashed session ID |
| collection-points, shelters | Location ID, active flag and optional coordinates |
| pickups, deliveries | Task ID, volunteer index, pickup status or delivery shelter |
| inventory | Hash of point, category, custom supply and size. Indexes by point and category |
| requests, allocations | Shelter and status for demand. Request and shelter for reservations |
| discrepancies, movements | Delivery exception and append-only stock transitions |
| notifications, reads, audit | Audience, per-user read state, actor and entity history |
| meta, keys, rate, otp | Setup lock, plan revision, idempotency and reminder markers, counters and confirmation challenges |

Every stock transfer validates integer quantities and the source balance. The transaction includes state changes, stock, ledger, audit, relevant notifications, user version and operation key. A stale version aborts the entire write. HTTP 409 indicates a conflict. Reload before retrying a business decision. The SDK uses bounded retries for transient failures.

Outstanding demand equals requested minus confirmed. Unallocated demand also subtracts active commitments. The planner considers active locations and exact categories, supply names and sizes. It sorts requests by Critical, High, Normal, earliest deadline, creation time and ID. It accounts for higher-ranked proposals in a working copy. It ranks sources by Haversine straight-line distance, then available quantity and ID. If any candidate lacks coordinates, all candidates for that line use descending stock then ID. Recommendations change no balances. Approval recomputes and checks the proposal token and plan revision before reserving. Collection moves reserved stock to in transit. Confirmation moves only the received amount to delivered.

### API and security

All paths below start with `/api`. Local browser mutations send JSON, `X-Blanket-Run: 1` and a fresh UUID `Idempotency-Key` per logical operation. Reuse that UUID on transport retry. A replay conflicts rather than repeating a write. Session cookies are HttpOnly, SameSite Strict and expire after 12 hours. A password change or account deactivation invalidates previous sessions. The API validates local origins, requires the custom header and does not permit cross-origin browser reads. Roles and ownership come from server records.

| Method | Endpoint or action |
| --- | --- |
| GET | `health`, `auth/session`, `auth/me`, `dashboard`, `allocations/recommend`, `reports/{inventory,requests,deliveries}` |
| GET | `/{resource}` with `page`, `limit` and `q`, or `/{resource}/{id}`. Coordinator index queries can select `owner` or `group` |
| POST | `auth/login`, `auth/logout`, `auth/change-password` |
| POST | `users`, `collection-points`, `shelters` to create and `/{resource}/{id}` to update |
| POST | `pickups` and `pickups/{id}/{claim,release,collect,submit,inspect,cancel}` |
| POST | `inventory/{id}/{reinspect,correct}` and `notifications/{id,all}` |
| POST | `requests` and `requests/{id}/{approve,reject,preview,change,cancel,accept-change,decline-change}` |
| POST | `allocations/{requestId}/{approve,reject,reconsider}` and `allocations/{allocationId}/release` |
| POST | `deliveries` and `deliveries/{id}/{claim,release,collect,dispatch,request-confirmation,generate-code,confirm,handoff,cancel}` |
| POST | `discrepancies/{id}/resolve` |

Passwords use randomly salted scrypt. Login and confirmation attempts are rate limited. Six-digit codes use cryptographic randomness, HMAC-SHA256 bound to delivery, quantity and expiry, five verification attempts and single-use transactional deletion. TTL cleanup supplements explicit expiry checks. Keep the local volume, reports, keys, real donor information and sign-in details private. Local services bind to loopback. Anyone with local Docker or database access can bypass application permissions. Use a trusted workstation.

## Test and build

Keep DynamoDB Local running. Each integration or browser fixture creates a unique `Test_` table, generates credentials in memory, and deletes that table at teardown. No fixture populates `BlanketRun`. A forcibly interrupted test may leave an isolated test table.

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
npm run build
```

If Chrome is unavailable, run `npx playwright install chromium` once. The end-to-end runner uses an ephemeral API port and Vite on port 15173. It runs real desktop and mobile Chrome sessions. The build writes `frontend/dist`, `backend/dist/server.cjs` and `backend/dist/lambda.cjs`. Bundles include backend dependencies. For npm installs on CI use `npm ci`.

Local checks included 8 unit tests, 11 integration tests counting nested cases, all six browser scenarios and additional browser checks for account controls, reinspection, location status, search, filtering, pagination, notification state and CSV downloads. The concurrency test sends 20 requests across two authenticated volunteer accounts. A separate container replacement check verified a temporary record survived on the volume. These checks cover the described paths, not every browser, dataset or load level.

## AWS preparation

[The SAM template](infrastructure/template.yaml) defines a retained DynamoDB table and indexes, Lambda adapters, an authenticated API Gateway HTTP API, a Cognito pool and app client, a generated confirmation secret, an EventBridge schedule, CloudWatch log groups, Amplify hosting rules and an optional SNS topic. The scheduled adapter calls the same reminder job as the local process. Lambda uses execution-role credentials. The local SDK creates ephemeral signing material for the loopback endpoint. SAM Local uses the Compose database hostname.

Run these local commands after `npm run build`. Use the Docker network name for your Compose project and update [local.json](infrastructure/local.json) if you changed the table name.

```sh
sam validate --lint --region us-east-1 -t infrastructure/template.yaml
sam build -t infrastructure/template.yaml
sam local invoke Application --docker-network aidloop_default --env-vars infrastructure/local.json -e infrastructure/health-event.json
```

The template validated and built locally. The Docker-based SAM invocation returned HTTP 200 from the health handler against DynamoDB Local. No cloud resources have been created or tested.

### Future release procedure

Only after explicit deployment authorization and a review of AWS cost, IAM, data retention and region choices:

1. Review the SAM changeset and use `sam deploy --guided` in a separate staging account. Record the table, pool, client, API and hosting outputs.
2. Provision users through an administrator-controlled Cognito onboarding flow. Create trusted application user rows with role, active status, epoch and optional shelter ID. Bind the immutable pool subject using an `emails` row whose ID is the SHA-256 hex digest of `cognito:` plus the subject and whose value includes the application user ID. Use the repository row format. Preserve ownership IDs during migration. Never copy local password hashes, sessions, challenges or HMAC keys to the hosted system.
3. Replace the local browser login, password change, logout and account provisioning screens with Cognito flows. Send bearer tokens via the Amplify API rewrite, including authorized CSV fetches. API Gateway validates JWT issuer and audience. The Lambda adapter consumes the verified subject and loads permissions from the database. Local login endpoints are disabled under Lambda.
4. Publish the contents of `frontend/dist` to an Amplify branch, verify rewrite paths, HTTPS and allowed token types, and run the same acceptance scenarios against isolated staging data. Check EventBridge, CloudWatch, backup restoration and throttling. Add and test SNS subscriptions and a publishing adapter only if external delivery is required.

### Current scope and limits

- No AWS deployment, live Cognito connection, outbound email or SMS. Notifications are in-app. The hosted frontend authentication and identity provisioning work above remains for the AWS phase.
- The local dashboard loads a role-scoped snapshot and refreshes it every 20 seconds. Lists support paging and server queries. Aggregation and planning read entire relevant partitions and serialize plan-changing writes through one revision. For a large multi-region operation, partition by organization and region, add incremental aggregates and cursor-based reads, then load-test contention.
- Each request line supports up to ten simultaneous reserved sources. Each donation or request submission supports twenty lines. The repository rejects transactions over 100 actions. Divide very large requirements into smaller lines before requesting allocation.
- Distances are estimates between coordinates. There is no route optimization or GPS tracking. Receiving locations are chosen at collection, so pending counts at a point include only collections with a recorded destination.
- Local validation used an Apple Silicon Mac and headless Chrome. Vite may report third-party Zod comment annotations. SAM CLI may report Python cryptography deprecations. These warnings did not prevent the local builds or invocation.

## Suggested demonstration under three minutes

Use isolated, non-sensitive records for a recorded demonstration. Open the three signed-in profiles in advance. Spend 30 seconds on the donation and contested claim, 30 on inspection and balances, 35 on prioritization and reservation, 45 on dispatch and verified receipt, and 25 on the ledger, reports and the real SAM Local health invocation. Keep passwords, confirmation codes and contact information out of the recording. Review the repository and video before any publication.
