# Sahaay

**From donation to verified delivery.**

Sahaay helps an NGO coordinate winter donations, volunteer pickups, inspected stock and confirmed shelter deliveries.

## Explore the demo

After [starting locally](#run-locally), open [Explore demo](http://127.0.0.1:5173/demo) in a private browser window. **No email, password or registration is needed for any of the four roles.**

- **Coordinator** — Choose **Compare allocations → Review split**. Two Delhi shelters request 14 and 10 gloves. With 12 available, deadline order gives them 12 and 0. Proportional sharing gives them 7 and 5. Close the preview to leave stock untouched or select **Confirm split** to reserve both shares.
- **Donor** — Offer the prefilled blankets or open the 12 socks in **My donations** to see inspection and delivery history.
- **Volunteer** — Claim the 15 jackets for pickup or the delivery of five gloves. Record actual quantities.
- **Shelter** — Choose **Quick tour · glove delivery → Verify receipt**. Enter 10, generate a code and close the dialog. Switch to Volunteer, open the same quick tour and use **Enter code** to confirm.

Use **Switch role** to follow the same records across roles. **Reset demo** starts fresh and **Exit demo** signs out. Starting a demo replaces the browser's current sign-in. Each workspace has fictional Delhi data, separate database keys and a two-hour lifetime. Use separate browser profiles for independent sessions. The demo uses the same service calls and transactions as ordinary local operations.

## Problem and approach

The **Blanket Run** problem at AWS Winter Hacks 2026 asks how to prevent duplicate collections, uneven distribution and uncertainty about what reaches shelters. Sahaay keeps a record from the donor's offer through each stock movement and the shelter's physical count.

| Role | Responsibilities |
| --- | --- |
| Donor | Find published needs, offer supplies for pickup or self-drop and track accepted and delivered quantities. |
| Volunteer | Filter work by area, claim or release tasks, record collections and deliver labelled batches. |
| Coordinator | Review applications, manage collection points, inspect stock, approve requests, reserve supplies, reconcile exceptions and export reports. |
| Shelter | Request supplies, revise demand, review deliveries and confirm actual receipts. |

**Example workflow.** A donor offers 20 blankets. A coordinator schedules pickup and one volunteer claims it. Inspection puts 17 into available stock, two into quarantine and one into rejects. The coordinator reserves accepted stock against approved demand. A volunteer dispatches the delivery and the shelter issues a single-use code for the received count. Shortfalls stay outstanding for reconciliation. The donor can see batch progress without learning recipient identities.

## Run locally

Use Node.js 22 LTS, npm, Docker with Compose v2 and a running Docker engine. The first install needs access to npm and the pinned DynamoDB Local image. No AWS account or credentials are required. Run from the [repository](https://github.com/lokesh-makam/AidLoop) root.

```sh
npm ci
npm run db:start
npm run db:init
npm run setup
npm run dev
```

- Initialization creates the local table, indexes and a private confirmation key in the ignored `.env`. The operational installation starts empty.
- Run setup once. Enter the first coordinator's name, email and a unique 12–128 character password twice. Then enter the organisation's name, description, public email, phone, city, service areas and comma-separated categories. Leave categories blank for all. There is no default admin password.
- Open [Sahaay](http://127.0.0.1:5173), [current needs](http://127.0.0.1:5173/needs) or [coordinator sign-in](http://127.0.0.1:5173/admin/login). The [API health check](http://127.0.0.1:4000/api/health) verifies database access. Docker binds DynamoDB Local to `127.0.0.1:8000`.
- For operational use, activate a **Collection point** before accepting pickups. Enable **Public drop-offs** only for approved public locations. Volunteers and shelters need coordinator approval.
- On subsequent starts run `npm run db:start` and `npm run dev`. Stop with Ctrl+C and `docker compose stop dynamodb`. Keep the database volume and existing `OTP_KEY`. See [.env.example](.env.example) for port overrides and [operations](OPERATIONS.md) for upgrades, recovery, access rules and stock reconciliation.

## Architecture

```mermaid
flowchart LR
  UI[React frontend] -->|Vite /api proxy| API[Local Express API]
  API --> Logic[Shared TypeScript business logic]
  SAM[AWS SAM CLI] -->|Docker| Lambda[AWS Lambda adapters]
  Lambda -->|Application| API
  Lambda -->|Scheduler| Job[Scheduled reminder handler]
  Timer[Local server timer] --> Job
  Job --> Logic
  Logic -->|AWS SDK v3| DB[(DynamoDB Local)]
```

The browser uses the local Express server with cookie sessions. SAM separately invokes the bundled Node.js 22 ARM64 handlers with API Gateway events and scheduled events. The Lambda HTTP adapter wraps the Express application. Both paths use the same role checks, planner and stock ledger.

React Router, TanStack Query, Zod, Tailwind CSS and Vite support the frontend. The backend uses Express, Helmet, Node crypto and serverless-http. Conditional DynamoDB transactions guard claims, reservations and receipt codes. Each transfer updates batch balances and movement history. Versioned previews reject stale approvals. The local server sends live refresh signals and checks reminders every minute.

## Tests

Keep DynamoDB Local running. Browser tests use Google Chrome on macOS if installed. Otherwise install Chromium with `npx playwright install chromium`. Run suites sequentially.

```sh
npm run lint
npm run typecheck
npm run build
npm test
npm run test:integration
npm run test:e2e
npm run test:public
npm run test:live
npm run test:ui
npm run test:scale
npm run test:restart
```

Integration and browser suites create temporary test tables. The restart check uses a separate Compose project, intentionally stops its own database and verifies recovery. Keep ports 14131, 15173–15179 and 18131 free for these checks.

## AWS SAM verification

Install the AWS SAM CLI and use Docker with ARM64 support. Run after `npm run build` with the default Compose network. The first invocation needs the Lambda runtime image. These commands use a local subshell and do not deploy resources.

```sh
(
  set -e
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE
  export SAM_CLI_TELEMETRY=0 AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
  export AWS_EC2_METADATA_DISABLED=true AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
  sam validate -t infrastructure/template.yaml
  sam validate --lint -t infrastructure/template.yaml
  sam build -t infrastructure/template.yaml
  sam local invoke Application --docker-network sahaay_default --env-vars infrastructure/local.json -e infrastructure/health-event.json
  npm run test:sam
)
```

The health event reads the table in [local.json](infrastructure/local.json). If using a custom table or project, adjust the table and network accordingly. The SAM suite discovers the Compose network, reaches `http://dynamodb:8000` inside Docker and removes its own test table on completion. It checks authorization, competing claims, inspection, allocation, confirmation, returns, reminders and final stock balances.

## Limitations

- This submission runs locally. The [SAM template](infrastructure/template.yaml) describes cloud resources. Hosted authentication, provisioning, AWS permissions, scheduled delivery and hosting have not been verified in AWS. SAM tests inject synthetic identity claims. The browser uses local authentication.
- Notifications are in-app. There is no outbound email, SMS or SNS delivery. Distances are straight-line estimates.
- One installation serves one organisation. Planning reads relevant partitions and serializes reservations against a plan revision. Splits support up to eight eligible lines and eight source lines. Very large campaigns may need smaller batches. Keep local database access, exports and keys private.

## Credits and AI disclosure

OpenAI Codex assisted with implementation, testing and documentation. The interface uses Lucide icons and locally bundled Inter. The [lockfile](package-lock.json) records the dependencies. The following projects informed the design of Sahaay's own workflows.

| Reference | Pattern examined | Application in Sahaay |
| --- | --- | --- |
| [Annapurna subscriptions](https://github.com/Pranjulrathour/annapurna.live/blob/7fd307c217a7707f1bd7533906971c032a9a6445/client/src/hooks/useDonations.ts) and [volunteer dashboard](https://github.com/Pranjulrathour/annapurna.live/blob/7fd307c217a7707f1bd7533906971c032a9a6445/client/src/pages/VolunteerDashboard.tsx) | Location filtering, claim ownership and current availability | Volunteers see localities before claiming. Server-confirmed changes refresh competing workspaces, with private addresses restricted to authorised users. |
| [Companion escalation](https://github.com/harshendram/firstcommit-hack/blob/329da62286426cb54d4b981c115311c2f74a6b24/ally/escalation/service.py) and [progress view](https://github.com/harshendram/firstcommit-hack/blob/329da62286426cb54d4b981c115311c2f74a6b24/dashboard/src/components/EscalationProgress.tsx) | A visible handoff to the responsible person | A blocked pickup creates one coordinator notice per claim. Volunteers see the waiting state and the next available action. |
| [Beacon execution](https://github.com/Prashant-thakur77/Beacon/blob/66a8ea8245c986b8efb1e690372748bb441e8906/src/beacon/remediate.py) and [approval records](https://github.com/Prashant-thakur77/Beacon/blob/66a8ea8245c986b8efb1e690372748bb441e8906/src/beacon/approvals.py) | Preview a specific action, check consent, verify its effect | Coordinators compare outcomes before committing a versioned split. Reservation rows and stock movements show what changed. |
| [Vayu advice](https://github.com/hrsh-kr/the-vayu-project/blob/efeb88d42e3955eba0c4a2f49cac1fbd8de09d65/apps/web/src/today/advice.ts) and [summary view](https://github.com/hrsh-kr/the-vayu-project/blob/efeb88d42e3955eba0c4a2f49cac1fbd8de09d65/apps/web/src/today/ui/Hero.tsx) | Connect measurements with a short recommendation | The active needs summary separates received units, commitments and gaps, then links to the relevant decision. |
