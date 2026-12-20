# Sahaay operations guide

See the [README](README.md) for installation and demo access.

## Upgrade an existing installation

Keep the existing Docker volume, table name and local key. Run `npm run db:init` once after updating the source, then restart `npm run dev`. Initialization and setup both check the existing bootstrap marker. Version 2 promotes the original coordinator to owner in a conditional transaction, records the migration and preserves passwords, IDs, history and assignments. An ambiguous original owner causes a safe stop. Existing staff without an approval field retain their approved status.

Sign in at [Coordinator login](http://127.0.0.1:5173/admin/login) and complete **Organisation settings**. Existing locations are private by default. Add or activate a **Collection point** before approving pickup offers. Enable **Public drop-offs** on each warehouse whose address and hours should be public. Set home pickup and general donation preferences under settings. Without a configured profile the website can take registrations, but new donor offers require configured categories and a supported donation method.

## Access and recovery

- [Home](http://127.0.0.1:5173) · [Current needs](http://127.0.0.1:5173/needs) · [How it works](http://127.0.0.1:5173/how-it-works) · [Create account](http://127.0.0.1:5173/register) · [Sign in](http://127.0.0.1:5173/login)
- Registration routes are `/register/donor`, `/register/volunteer` and `/register/shelter`. Replace `register` with `login` for the contextual sign-in pages. A protected link preserves its destination, including the selected campaign. The server assigns one role per account.
- [Donor](http://127.0.0.1:5173/donor) access is immediate. [Volunteers](http://127.0.0.1:5173/volunteer) and [shelters](http://127.0.0.1:5173/shelter) start at `/application`. In the [coordinator workspace](http://127.0.0.1:5173/coordinator), open the corresponding applications list. Approve, request changes or decline with a reason. Check a representative's authority before linking to an existing shelter. Matching names confer no access. Review and disable or reactivate accounts in **Team accounts**.
- Only the owner can invite another coordinator from **Team accounts**. Share the single-use link privately with the verified recipient. It expires after 24 hours. They set a password at `/reset-password` and sign in. The original owner cannot be deactivated.
- Use [Forgot password](http://127.0.0.1:5173/forgot-password) to notify the team. After verifying identity, the owner opens the account and chooses **Create reset link**. The link lasts 30 minutes. The owner can recover access using `npm run recover` from a trusted private terminal on the installation. Never share a screenshot of that terminal. Links use a URL fragment and the database stores only token hashes. The app sends no email or SMS.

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

## Live workspaces and allocation decisions

The public site loads its own routes first. React loads the workspace module only after authentication, approval and a successful dashboard read. The local Express server offers an authenticated event stream at `GET /api/updates`. The transaction collects audiences, scopes them to the current workspace and publishes once after DynamoDB commits. The stream carries only a refresh signal. TanStack Query coalesces signals, checks the current session and fetches allowed records again. The stream renews through access checks every minute. The **Live** button also refreshes the workspace manually. Dashboard polling every 20 seconds remains the fallback for missed events or separate server processes. Donor lot tracking polls every ten seconds. The Lambda API leaves the stream disabled.

The coordinator may compare two plans for scarce stock. The optional split is limited to the highest eligible priority for an exact item and requires at least two shelters. The planner sums each shelter's unallocated demand, allocates in proportion to those sums, then distributes leftover whole units by largest fractional remainder. Ties follow the existing queue order. It fills each shelter's earlier requests first and reruns the same warehouse and reservation checks. Repeated lines cannot earn extra rounding shares. Shelters may still receive zero when supply is very low.

The comparison appears only when it changes the outcome and fits one transaction, with at most eight eligible request lines and eight proposed source lines in the split. If there is deferred stock or the limits are exceeded, the original per-request planner stays available. The browser sends the split token alone. The server rebuilds the proposal, validates its revision, and writes all reservations, lots, movements, request totals, audit events and notices together. Stale proposals require a fresh review. No database migration is needed for this update. Existing pickups may omit the new `pointRequestedAt` timestamp.

## Database and consistency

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

## API and security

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
