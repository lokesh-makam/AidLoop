# Sahaay local submission verification

## Recording runbook

Start Docker Desktop. The application was left running after verification. Skip the first block if ports 4000 and 5173 are already in use by Sahaay. For a later start, use Terminal 1.

```sh
cd /Users/loki/Documents/ChatGPT/Sahaay
npm run db:start
npm run db:init
npm run dev
```

Dependencies are installed on this Mac. A fresh checkout needs `npm ci` first. Run `npm run setup` only for an empty installation. This installation already has an owner. Do not reset it for a recording.

Open [the evaluator demo](http://localhost:5173/demo) in a private browser window. Choose Coordinator, then Compare allocations and Review split. Show the change from 12 and 0 to 7 and 5 gloves. Confirm to show both reservations. For pickup and delivery, use the guided donor journey and switch roles in the banner. The evaluator demo uses separate, temporary records and the local Express server. Keep passwords, confirmation codes and real contact details off the recording.

In Terminal 2 run the following. The AWS settings are confined to the subshell. The Docker images used during verification are already cached on this Mac.

```sh
cd /Users/loki/Documents/ChatGPT/Sahaay
(
  set -e
  unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE AWS_LAMBDA_FUNCTION_NAME AWS_SAM_LOCAL
  export SAM_CLI_TELEMETRY=0 AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
  export AWS_EC2_METADATA_DISABLED=true AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null
  docker compose ps
  docker image inspect public.ecr.aws/lambda/nodejs:22-rapid-arm64 sahaay-dynamodb:local --format '{{.Architecture}}'
  npm run build
  sam validate -t infrastructure/template.yaml
  sam validate --lint -t infrastructure/template.yaml
  sam build -t infrastructure/template.yaml
  sam local invoke Application --skip-pull-image --docker-network sahaay_default --env-vars infrastructure/local.json -e infrastructure/health-event.json
  npm run test:sam
)
```

The separate health invocation reads the configured local table without writing. The workflow creates a random Test_ table and removes it afterwards. No sam:health script is required. The second command below can be run during test:sam to show the short-lived runtime containers.

```sh
cd /Users/loki/Documents/ChatGPT/Sahaay
docker events --filter type=container --filter event=start --format '{{.Actor.Attributes.image}}' | grep --line-buffered 'lambda/nodejs'
```

Show both valid-template messages, Build Succeeded, Invoking lambda.handler (nodejs22.x), the read-only /var/task mount, SAM_CONTAINER_ID, START/END/REPORT and HTTP 200. Then show the SAM Docker network, distinct temporary table, rejected anonymous access, one 409 during the claim race, Scheduler true, the 3 + 2 reservation and final 20-unit balance. The simulated billed duration is emitted locally. Describe the recording as AWS SAM Local on ARM64 with DynamoDB Local. It demonstrates no hosted resources.

## Shutdown

Press Ctrl+C in the Docker events monitor and in the terminal running npm run dev. If the application was started by Codex, use this guarded command to stop that development pair. The concurrently runner stops Vite when the API exits.

```sh
cd /Users/loki/Documents/ChatGPT/Sahaay
pid=$(lsof -nP -t -iTCP:4000 -sTCP:LISTEN)
if [ -n "$pid" ] && lsof -a -p "$pid" -d cwd -Fn | grep -Fxq "n$PWD" && ps -p "$pid" -o command= | grep -Fq 'tsx backend/src/server.ts'; then
  kill -TERM "$pid"
fi
docker compose stop dynamodb
```

Leave the named volume in place. The previous database volume is an offline backup. Do not start the old stack alongside Sahaay.

## Verification scope

The machine reported macOS arm64, Node 25.2.1 in the shell, workspace Node 22.24.0 for npm scripts, npm 11.10.0, Git 2.50.1, Docker CLI and Engine 28.0.4, Compose v2.34.0-desktop.1, AWS CLI 2.44.1 and SAM CLI 1.175.0. Docker Engine reported aarch64. Both inspected images reported arm64. The workspace lock and installed dependencies supported the build, so reinstalling was unnecessary.

The template declares Node.js 22 on arm64. The Application export is lambda.handler, with API Gateway v2 event adaptation, and Scheduler uses lambda.scheduled. Both use the built backend/dist bundle. Compose binds DynamoDB Local to 127.0.0.1:8000. Lambda containers join sahaay_default and contact http://dynamodb:8000 using the service alias. Local SDK clients use random signing material. The harness supplies a fresh temporary table and confirmation key, invokes SAM with disabled credential files and checks persisted state through the local SDK. No AWS account calls, profile edits, deployment or remote Git writes were needed.

The local SAM harness supplies synthetic gateway subject claims. Fixture setup creates the initial coordinator and test subject mappings locally. The handler verifies role access against DynamoDB. Live Cognito sign-in, JWT signature validation by API Gateway, cloud IAM, hosted secrets, EventBridge timing, managed TTL, SNS, CloudWatch and Amplify hosting were outside local verification. Scheduler was invoked directly. Browser tests used Chrome viewport emulation. Physical phones remain untested.

## Preservation and corrections

Docker Desktop was initially stopped. After startup the original project container was still stopped. A new Sahaay volume received an offline copy from the read-only original. The image lacked cmp, so the copy was verified using SHA-256 before boot. The owner migration marker was already version 2. The table name BlanketRun and existing session and protocol identifiers remain compatible. No existing coordinator was reset. The private data directory and existing archives were preserved. Older archive filenames were renamed, with their historical contents unchanged.

Only branding, packaging, documentation and verification code changed. The gateway test helper needed a log variable correction during expansion. TypeScript and ESLint then passed. No assertion was removed. The two Lambda claims are independent overlapping SAM CLI processes, and the test checks the recorded winner. SDK checks also verify the original 15-unit receipt, single-use challenge removal, reminder persistence and physical batch totals. The local application uses Express behind Vite. The browser does not call SAM directly.

## Results

The local build, both template validations and SAM build succeeded. The independent CLI invocation used infrastructure/health-event.json and a temporary table override on sahaay_default. It returned HTTP 200 with ready true and setup false. SAM mounted the built Application at /var/task read-only. The container ID began c4022e530955, and the runtime reported 169.62 ms. Docker events showed public.ecr.aws/lambda/nodejs:22-rapid-arm64 container starts.

The automated SAM run passed 53 sequential API calls, two concurrent claims and two Scheduler invocations. Including the standalone health call, there were 58 Lambda invocations. A missing identity returned 401. Donor and volunteer inventory reads and a pending volunteer dashboard returned 403. The pending volunteer gained dashboard access after approval. The two concurrent claims returned 409 and 200, with one recorded owner. A repeated split returned 409 by design. All other calls succeeded. No live credentials were used for invocation.

| Inventory | Available | Reserved | In transit | Delivered | Quarantined | Lost, rejected or damaged |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Existing local table before verification | 131 | 45 | 19 | 52 | 14 | 0 |
| Existing local table after verification | 131 | 45 | 19 | 52 | 14 | 0 |
| SAM initial | 0 | 0 | 0 | 0 | 0 | 0 |
| SAM after reservation | 5 | 15 | 0 | 0 | 0 | 0 |
| SAM first receipt | 5 | 0 | 0 | 15 | 0 | 0 |
| SAM after proportional split and partial return | 0 | 2 | 0 | 17 | 1 | 0 |

The existing local table retained 14 users, 13 requests, 10 pickups, eight deliveries, 15 offers and six inventory records. SAM used fictional data only. Its five remaining blankets were divided 3 and 2 across requests for 6 and 4. Two of the three dispatched items arrived. The third returned to quarantine. The batch record and inventory matched.

### SAM invocation trace

Generated IDs have been abbreviated. The scheduler invokes the reminder function directly.

```text
SAM Docker network sahaay_default · temporary DynamoDB table Test_<id>
SAM GET health 200
SAM health { ready: true, setup: false }
SAM GET dashboard 401
SAM POST organisation 200
SAM GET public/organisation 200
SAM POST auth/register/donor 201
SAM GET inventory 403
SAM POST auth/register/volunteer 201
SAM GET dashboard 403
SAM POST applications/<id> 200
SAM GET dashboard 200
SAM POST collection-points 201
SAM POST shelters 201
SAM GET inventory 403
SAM POST campaigns 201
SAM GET public/needs 200
SAM POST offers 201
SAM POST offers/<id>/accept 200
SAM GET offers/<id> 200
SAM simultaneous pickup claims [ 409, 200 ] one verified owner
SAM POST pickups 201
SAM POST pickups/<id>/claim 200
SAM POST pickups/<id>/collect 200
SAM POST pickups/<id>/submit 200
SAM POST pickups/<id>/inspect 200
SAM POST requests 201
SAM POST requests/<id>/approve 200
SAM GET allocations/recommend 200
SAM POST allocations/<id>/approve 200
SAM Scheduler true
SAM POST deliveries 201
SAM POST deliveries/<id>/claim 200
SAM POST deliveries/<id>/collect 200
SAM POST deliveries/<id>/dispatch 200
SAM POST deliveries/<id>/request-confirmation 200
SAM POST deliveries/<id>/generate-code 200
SAM POST deliveries/<id>/confirm 200
SAM GET batches/<id> 200
SAM Scheduler true
SAM workflow passed, 5 available, 15 delivered, challenge consumed, reminder recorded
SAM POST shelters 201
SAM POST requests 201
SAM POST requests 201
SAM POST requests/<id>/approve 200
SAM POST requests/<id>/approve 200
SAM GET allocations/recommend 200
SAM POST allocations/<id>/share 200
SAM POST allocations/<id>/share 409
SAM proportional reservation: 5 available for 6 + 4 requested, split 3 + 2
SAM POST deliveries 201
SAM POST deliveries/<id>/claim 200
SAM POST deliveries/<id>/collect 200
SAM POST deliveries/<id>/dispatch 200
SAM POST deliveries/<id>/request-confirmation 200
SAM POST deliveries/<id>/generate-code 200
SAM POST deliveries/<id>/confirm 200
SAM POST discrepancies/<id>/resolve 200
SAM GET inventory/<id> 200
SAM GET batches/<id> 200
SAM final: 20 inspected = 17 delivered + 2 reserved + 1 quarantined, zero available or in transit
```

### Node and browser checks

All 19 unit tests and 41 integration tests passed, including nested tests. No skips. The Express tests covered cookie authentication, donor registration, applications, operational permissions, live refresh, concurrent edits and claims, stock conservation, browser-based delivery, reporting and the guided evaluator workspace. The restart test deliberately stopped only its own temporary database and verified recovery of 17 record groups. Expected failure responses and the injected outage are successful negative tests.

```text
ok 1 - Haversine uses kilometres and supports coordinates at zero
ok 2 - priority, commitments, nearby split, no mutation and shortage
ok 3 - earlier deadlines and creation time then stable ID ordering
ok 4 - fallback, inactive locations, item and size restrictions
ok 5 - quantity validation and stock balance
ok 6 - progress and transition guards
ok 7 - password salts and comparison
ok 8 - OTP binding, expiry and attempt limits
ok 9 - executable plan with 0 locations
ok 10 - executable plan with 1 locations
ok 11 - executable plan with 9 locations
ok 12 - executable plan with 10 locations
ok 13 - executable plan with 11 locations
ok 14 - executable plan with 18 locations
ok 15 - pending, active and historical demand
ok 16 - a split counts only uncovered units, rounds stably and uses multiple warehouses
ok 17 - fragmenting shelter demand does not inflate its share
ok 18 - sharing never bypasses priority, pending reductions, rejected proposals or item identity
ok 19 - optional splits conserve stock across integer boundaries and fall back outside transaction limits
    ok 1 - invalid credentials, JSON, cross-origin requests, headers and expiry
    ok 2 - directory validation, normalized duplicates, state and ownership
    ok 3 - CSV row counts, quoting, formula protection and category filters
    ok 4 - offers, updates, cancellation, invalid inputs and protected claims
ok 1 - API and session security
ok 2 - setup lock, cookie session, CSRF, password revocation and logout
    ok 1 - 2 simultaneous claim requests
    ok 2 - 5 simultaneous claim requests
    ok 3 - 10 simultaneous claim requests
    ok 4 - 20 simultaneous claim requests
    ok 5 - inspection race and exact 15 / 2 / 1 classification
    ok 6 - 40 plus 30 compete for 50, then release races approval
    ok 7 - simultaneous request changes and stale preview
    ok 8 - inactive shelters and pending changes pause new work, preserving history
    ok 9 - delivery claim and confirm races, 25 of 30, concurrent return
ok 3 - database contention and conservation
    ok 1 - 20 simultaneous claims yield one winner
    ok 2 - concurrent reservations, retries and releases preserve all balances
    ok 3 - OTP expiry, limited attempts, single use and return quarantine
    ok 4 - atomic confirmation only once under concurrency
    ok 5 - multi-line changes, proposal rejection, active task cancellation and custody transfer
    ok 6 - expired delivery reopens before collection and resolves lost units
    ok 7 - expired delivery reopens before collection and resolves damaged units
ok 4 - real relief lifecycle and contention
ok 5 - independent writable demos, server-owned roles, limits and cleanup
ok 6 - offers, inspection and donor isolation
ok 7 - registration, approval, single-use links and owner migration
ok 8 - job deduplication, operation IDs, rollback and persisted access
    ok 1 - versions, redaction of donor data, expiry and legacy locality
    ok 2 - 11 sources, multiple durable rejections, race and second batch
    ok 3 - split quantities, reasoned counts, classifications and concurrent inspection
    ok 4 - increases require review, decline preserves original and approval is versioned
    ok 5 - delivery privacy, custody transfer, deactivation barriers and code revocation
    ok 6 - mixed partial return, loss, damage and verified subsequent delivery
    ok 7 - pending edits, approval races and closed CSV demand
    ok 8 - 20 mixed inspection lines fit one transaction and pending inspection protects site
    ok 9 - operation keys bind normalized payloads, path and actor without retaining secrets
ok 9 - independent review regressions
ok 10 - interactive setup creates exactly one user with a hidden password
    ok 1 - one refresh per committed transaction and none on conflict or disconnect
ok 11 - a proportional reservation is scoped, reviewed and atomic
A · Public route matrix, prefill, lost response, saved offer and acceptance passed
B/C · Mobile application, access denial, pickup and mixed inspection passed
D · Mobile self-drop to inspection, no volunteer task
E/F/G · Shelter onboarding, distribution and mixed lot reconciliation passed
Proportional split preview, dismissal, approval and verified reservations passed
Full ten-step guided demo and ready-to-verify delivery passed
Organisation settings, campaign publication and coordinator invitation passed
H/I/J/K · Independent demos, role switching, reset, exit, retries and nine viewports passed
Live claims, private addresses, blocked pickups, receiving point activation, release, pagination and reduced motion passed
A · Donation to inspected stock passed
B · Request to verified delivery passed
C · Competing browser claims passed
D · Requirement reduction passed
E · Partial delivery and inspected return queue passed
F · Permissions and logout passed
Search, filter, pagination, notification state and CSV passed
Reinspection, movement history, location status, account activation and password change passed
J · API failure, database outage, restart and 17 persisted collections passed
I · Scheduler and persistent notification navigation passed
G · Inspection, sanitation, rejection, correction and ledger passed
D · Independent coordinators compete for 50 units without overselling
E · Released stock reassigned to a different shelter
UI dimensions []
L · 51 route/role combinations, 31 permitted pages at 9 sizes and all 23 dashboard counters
Release, reconsideration, rejection, handoff, cancellation, exports, 400 validation and double submission passed
Slow dashboard, invalid response, interrupted request, retry, session isolation and login throttling passed
Stale two-tab edit rejected and unsaved address retained
22 permitted record details and 2 dialogs at 9 sizes passed
Six interrupted post-commit responses reconciled once, split inspection, approved increase, timeline and 3 returned / 2 lost passed
Scale test ms {"dashboard":46,"concurrent":85,"browserLoad":845,"render":99,"filter":82,"rssMiB":458,"responseBytes":690080}
```

## Local submission decision

Ready for a local demonstration. All 19 unit and 41 integration tests passed. No automated suite failed. The Express suites covered donor, volunteer, coordinator and shelter accounts, the evaluator journey, access controls, responsive layouts, recovery and persistence. The SAM trace above covers the actual Docker-based Lambda calls. Negative authorization, conflict and outage tests passed by producing the expected errors. The scale measurements are from this Mac and are not cloud performance estimates. Build warnings about Zod and OpenSSL did not block validation or execution.

To repeat the remaining checks with Docker running, use the project directory and run these commands in addition to the recording sequence.

```sh
npm run lint
npm test
npm run test:integration
npm run test:e2e
npm run test:ui
npm run test:scale
npm run test:public
npm run test:live
npm run test:restart
```

