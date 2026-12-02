# Backend

The NestJS service behind TS Coverage Improver. It syncs GitHub repositories, measures their
coverage in a Docker sandbox, generates tests with Claude Code, validates them and opens pull
requests. State lives in SQLite.

For the overview and the quick start, see the [root README](../README.md). The domain terms are
defined in the [glossary](../docs/GLOSSARY.md).

## Getting started

Run the commands below from the repository root.

### Requirements

- Node.js 26 and npm 10+.
- Docker Desktop or Docker Engine 24+, running. Scans and test generation run in containers.
- An Anthropic API key and a GitHub token, for generating tests and opening pull requests.

### Install

Installs every workspace, including the shared API types:

```bash
npm install
```

### Configure

```bash
cp backend/.env.example backend/.env
```

Set `ANTHROPIC_API_KEY` and `GITHUB_TOKEN` in `backend/.env`. Everything else has a working
default; see [Configuration](#configuration).

### Build

The AI image, once (and again when `AI_IMAGE` changes):

```bash
npm run sandbox:build-ai -w backend
```

The service itself, into `backend/dist` (only needed for the production run):

```bash
npm run build -w backend
```

### Run

In watch mode, for development:

```bash
npm run dev -w backend
```

Or the built service:

```bash
npm start -w backend
```

The API listens on `http://127.0.0.1:3000/api/v1`. The SQLite database is created, and its
migration applied, on first start. To check it's up:

```bash
curl http://127.0.0.1:3000/api/v1/health
```

### Test

```bash
npm test -w backend
```

`npm run test:cov -w backend` adds a coverage report, and `npm run lint -w backend` and
`npm run typecheck -w backend` check the code.

## Configuration

Configuration is read from `backend/.env` and validated at startup. An invalid value stops the
process with the variable's name (never its value).

**Credentials.** Both are optional, but without them the main flow can't finish.

| Variable            | Default | Description                                                                                                                                                                                                                                 |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | none    | Lets Claude Code generate tests. Without it, improvements stop with `AI_UNAVAILABLE`. Only the backend's AI gateway uses it.                                                                                                                |
| `GITHUB_TOKEN`      | none    | Reads repositories and opens pull requests. Its account must be able to push to the repository. A classic token needs `public_repo` (or `repo` for private repositories); a fine-grained one needs Contents and Pull requests write access. |

**Server and storage**

| Variable        | Default                                  | Description                                                                                                                       |
| --------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`      | `development`                            | `development`, `test` or `production`.                                                                                            |
| `HOST`          | `127.0.0.1`                              | Address the API listens on. Keep it on loopback: the API has no authentication.                                                   |
| `PORT`          | `3000`                                   | API port.                                                                                                                         |
| `CORS_ORIGIN`   | `http://localhost:5173`                  | Browser origin allowed to call the API (the dashboard).                                                                           |
| `LOG_LEVEL`     | `log`                                    | `error`, `warn`, `log`, `debug` or `verbose`.                                                                                     |
| `LOG_FORMAT`    | `json` in production, otherwise `pretty` | Log output format: `json` or `pretty`.                                                                                            |
| `DATA_DIR`      | `./data`                                 | Folder for the database, repository workspaces and the secrets key, relative to `backend/`.                                       |
| `DATABASE_PATH` | `<DATA_DIR>/app.sqlite`                  | SQLite file.                                                                                                                      |
| `SECRETS_KEY`   | generated in `<DATA_DIR>/secrets.key`    | Key that encrypts test variables: 32 bytes, base64 (`openssl rand -base64 32`). Set it to keep the key out of `DATA_DIR` backups. |

**Jobs and coverage**

| Variable               | Default | Description                                                                                   |
| ---------------------- | ------- | --------------------------------------------------------------------------------------------- |
| `WORKER_CONCURRENCY`   | `2`     | Jobs that may run at the same time (1–8). Jobs of one repository never overlap.               |
| `COVERAGE_THRESHOLD`   | `80`    | Files below this line coverage (%) are flagged for improvement.                               |
| `IMPROVEMENT_MIN_GAIN` | `5`     | Percentage points of line coverage new tests must add, unless the file reaches the threshold. |

**Sandbox (Docker)**

| Variable                  | Default                                   | Description                                                             |
| ------------------------- | ----------------------------------------- | ----------------------------------------------------------------------- |
| `SANDBOX_IMAGE`           | `node:24-slim`, pinned by digest          | Image that installs dependencies and runs the repository's tests.       |
| `SANDBOX_TIMEOUT_MINUTES` | `10`                                      | Each install or test step is stopped after this many minutes (1–60).    |
| `SANDBOX_REGISTRY_HOSTS`  | `registry.npmjs.org,registry.yarnpkg.com` | The only hosts the install step can reach. Add a private registry here. |

**AI test generation.** The limits apply to each generation; an improvement with a repair round
runs two.

| Variable                    | Default                  | Description                                                                                                                    |
| --------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `AI_MODEL`                  | `claude-sonnet-5-5`      | The only model the gateway accepts.                                                                                            |
| `AI_EFFORT`                 | `high`                   | Reasoning effort: `low`, `medium`, `high`, `xhigh` or `max`.                                                                   |
| `AI_IMAGE`                  | `ts-coverage-ai:2.1.326` | Image with the Claude Code CLI, built with `npm run sandbox:build-ai -w backend`.                                              |
| `AI_TIMEOUT_MINUTES`        | `20`                     | The AI container is stopped after this many minutes (1–60).                                                                    |
| `AI_MAX_TURNS`              | `40`                     | Agent turns per generation. Each turn is at least one API request.                                                             |
| `AI_MAX_REQUESTS`           | `100`                    | API requests the gateway allows per generation. Keep it above `AI_MAX_TURNS`.                                                  |
| `AI_MAX_TOKENS`             | `5000000`                | Tokens the gateway allows per generation, cache reads included.                                                                |
| `AI_MAX_OUTPUT_TOKENS`      | `32000`                  | Upper bound for each request's `max_tokens`.                                                                                   |
| `AI_MAX_BUDGET_USD`         | `5`                      | Spending cap per generation, enforced by the CLI.                                                                              |
| `AI_MAX_OUTPUT_FILES`       | `5`                      | Test files one improvement may create or edit.                                                                                 |
| `AI_MAX_OUTPUT_BYTES`       | `200000`                 | Total size of the files the AI proposes.                                                                                       |
| `AI_GATEWAY_HOST`           | `127.0.0.1`              | Address of the gateway that forwards the AI's requests. On Linux Docker Engine, use the `docker0` address (e.g. `172.17.0.1`). |
| `AI_GATEWAY_PORT`           | `3101`                   | Gateway port.                                                                                                                  |
| `AI_GATEWAY_CONTAINER_HOST` | `host.docker.internal`   | Host name containers use to reach the gateway.                                                                                 |

## Scripts

| Command                              | Purpose                                      |
| ------------------------------------ | -------------------------------------------- |
| `npm run dev`                        | Watch mode on `http://127.0.0.1:3000/api/v1` |
| `npm run build` / `npm start`        | Build to `dist/` and run it                  |
| `npm test` / `npm run test:cov`      | Vitest, without or with coverage             |
| `npm run lint` / `npm run typecheck` | ESLint (with layer rules) and TypeScript     |
| `npm run db:generate`                | Generate the SQL migration from the schema   |
| `npm run sandbox:build-ai`           | Build the Claude Code image (`AI_IMAGE`)     |

Run them with `-w backend` from the repository root.

## How it works

```mermaid
flowchart LR
    A[Register repository] --> B[Sync<br/>download latest commit]
    B --> C[Scan<br/>run tests with coverage]
    C --> D{File below<br/>threshold?}
    D -- Improve --> E[Baseline]
    E --> F[Generate<br/>Claude Code]
    F --> G[Validate<br/>run the test suite]
    G -- rejected once --> F
    G -- accepted --> H[Pull request]
```

Every step after registering runs as a background job, and the dashboard shows its progress.

## Architecture

The backend follows Domain-Driven Design. Business rules live in a framework-free domain, and
ESLint enforces the dependency rule between layers.

```mermaid
flowchart TB
    P[presentation<br/>NestJS controllers] --> A[application<br/>use cases and ports]
    I[infrastructure<br/>SQLite, Docker, GitHub, AI] --> A
    A --> D[domain<br/>entities, value objects, policies]
    I --> D
    B[bootstrap<br/>wiring] -.-> P & A & I
```

### Domain model

```mermaid
classDiagram
    direction LR
    Repository "1" --> "*" Job : runs
    Repository "1" --> "*" CoverageReport : one per commit
    Repository "1" --> "*" TestVariable
    CoverageReport "1" *-- "*" FileCoverage
    Improvement "1" --> "1" Job : improve job
    Improvement --> Repository
    Improvement *-- "0..1" Baseline
    Improvement *-- "0..1" Candidate
    Improvement *-- "0..1" Validation
    Improvement *-- "0..1" PullRequest
    class Job {
        type: sync, scan or improve
        status
        stage
    }
```

`Repository`, `Job` and `Improvement` are entities that guard their own state changes. The
improvement's parts fill in as its job advances. Value objects such as `RepositoryName`,
`CommitSha` and `CoverageCount` validate themselves on creation.

## Structure

```text
backend/
├── src/
│   ├── main.ts                   Entry point: loads .env, validates config, starts the app
│   ├── domain/                   Business rules. No framework, database or I/O.
│   │   ├── repository/           Repository, repository name, commit SHA, test variables
│   │   ├── job/                  Job lifecycle (status, stages, attempts), sync policy
│   │   ├── coverage/             Coverage counts and reports, coverable files, threshold
│   │   ├── improvement/          Improvement, candidate, validation rules, pull request
│   │   └── shared/               Base domain errors
│   ├── application/              One plain class per use case, plus ports (interfaces)
│   │   ├── repository/           Register, list, remove, files, test variables
│   │   ├── job/                  Sync, scan, claim and recover jobs
│   │   ├── coverage/             Coverage measurement and report store port
│   │   ├── improvement/          Request and run an improvement, step by step
│   │   ├── workspace/            Repository archives and workspaces ports
│   │   ├── settings/             Settings shown to the dashboard
│   │   └── shared/               Id generation, secret redaction
│   ├── infrastructure/           Adapters that implement the ports
│   │   ├── persistence/sqlite/   Drizzle schema, migrations runner, stores
│   │   ├── sandbox/              Docker runner, install proxy, test scripts
│   │   │   ├── package-managers/ npm, pnpm, Yarn 1 and Yarn 2+ profiles
│   │   │   └── test-runners/     Jest and Vitest profiles
│   │   ├── ai/                   Claude Code generator, prompt, AI gateway, candidate extraction
│   │   ├── github/               REST client, archives, file listing, pull request publisher
│   │   ├── workspace/            Archive extraction into workspaces
│   │   ├── worker/               Background job worker
│   │   ├── secrets/              Test variable encryption
│   │   ├── config/               Environment parsing and validation
│   │   └── ids/                  Random ids
│   ├── presentation/http/        Controllers by area, request schemas, domain error filter
│   └── bootstrap/                Nest modules that wire ports to adapters, logger
├── test/
│   ├── http/                     End-to-end tests against the running app
│   └── support/                  Test helpers (archive builder)
├── drizzle/                      SQL migration, applied at startup
├── docker/ai/                    Dockerfile of the Claude Code image
├── eslint.config.mjs             Lint rules, including the layer boundaries
├── vitest.config.ts              Test runner config
└── .env.example
```

## Jobs

All background work is a `Job` of type `sync`, `scan` or `improve`, stored in SQLite.

| Job       | Stages                                                                    |
| --------- | ------------------------------------------------------------------------- |
| `sync`    | `resolving` → `downloading`                                               |
| `scan`    | `installing` → `testing`                                                  |
| `improve` | `baselining` → `generating` → `validating` → (`repairing`) → `publishing` |

- **Queue.** Workers poll every 5 seconds and claim the oldest queued job in one `IMMEDIATE`
  transaction, skipping repositories that already have a running job. So jobs of one repository
  run one at a time, and different repositories run in parallel.
- **Recovery.** At startup, containers, volumes and networks left by the previous process are
  removed, and jobs left running are queued again, or failed with `INTERRUPTED` after 3 attempts.
  An improvement that fails only at publishing keeps its accepted tests and resumes from
  `publishing`.
- **Sync.** The archive is pinned to the resolved commit and streamed into
  `<DATA_DIR>/workspaces/<jobId>/repo`. Links, devices and paths that climb out of the folder are
  dropped or rejected, and archives over 200 MB, 1 GB extracted or 50,000 files are refused. A
  completed sync queues a scan.
- **Scan.** Installs with the repository's package manager (npm, pnpm or Yarn) and runs each
  Jest or Vitest package with coverage of every TypeScript file. The report is stored per commit.
- **Improve.** Reuses the commit's report as the baseline, or measures it. Then Claude Code
  writes tests in its own container, the repository's test suite validates them in a new
  sandbox, and the job opens a pull request. A fixable rejection gets one repair round.

### Validation

A candidate is accepted only if, comparing raw covered and total counts:

1. every new or edited test file ran and passed, and more tests ran than in the baseline;
2. no more tests failed, and no more test files failed to load, than in the baseline;
3. the target's line coverage gained at least `IMPROVEMENT_MIN_GAIN` points or reached the
   threshold;
4. no file the baseline measured lost coverage;
5. only test files, and allowed setup files, changed.

### Pull requests

The backend calls GitHub's REST API directly: no git CLI and no repository code runs. It creates
a branch `ts-coverage-improver/<file>-<id>` from the validated commit with exactly the accepted
files (plus a regenerated lockfile when the AI added test dependencies), and opens a pull request
against the default branch. Nothing is force-pushed. A retry reuses the branch only if it holds
exactly the generated commit.

## Sandbox and AI isolation

| Step     | Runs                         | Network                              | Gets                     |
| -------- | ---------------------------- | ------------------------------------ | ------------------------ |
| Copy     | `cp` only                    | none                                 | synced files (read-only) |
| Install  | package manager, no scripts  | registry hosts only, through a proxy | nothing                  |
| Test     | repository code              | none                                 | test variables           |
| Generate | Claude Code, file tools only | internal network to the gateway only | a per-job gateway token  |

Every container runs as your user, with a read-only root filesystem, no capabilities,
`no-new-privileges`, memory, CPU and process limits, and a timeout. Each job gets its own Docker
volume, removed when the job ends.

The AI gateway runs inside the backend and holds `ANTHROPIC_API_KEY`. It accepts only the
Messages API for `AI_MODEL`, strips server tools and MCP servers, caps `max_tokens`, and enforces
the per-job request and token budget. The per-job token is revoked when the CLI exits. The
repository's own Claude configuration is deleted from the AI's copy, and repository text never
enters the prompt: only validated paths and numbers do.

`GITHUB_TOKEN` and `ANTHROPIC_API_KEY` stay in the backend process. Test variables are encrypted
with AES-256-GCM (key from `SECRETS_KEY` or `<DATA_DIR>/secrets.key`) and reach only the test
container. Logs mask keys such as `token`, `authorization` and `password`.

## HTTP API

All routes live under `/api/v1`.

| Route                                             | Purpose                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------- |
| `GET /health`                                     | Liveness                                                             |
| `GET /settings`                                   | `{ coverageThreshold }`                                              |
| `POST /repositories`                              | Register `{ "repository": "owner/name" }` (201, 409 if registered)   |
| `GET /repositories`                               | List, paged with `limit` and `offset`                                |
| `GET /repositories/{id}`                          | One repository                                                       |
| `DELETE /repositories/{id}`                       | Remove it with its jobs and workspaces (204)                         |
| `GET /repositories/{id}/files`                    | Files with coverage; `limit`, `offset`, `search`, `path`, `show`     |
| `POST /repositories/{id}/syncs`                   | Queue a sync (202)                                                   |
| `GET /repositories/{id}/syncs/latest`             | Newest sync; `?status=completed` for the newest finished             |
| `GET /repositories/{id}/scans/latest`             | Newest scan; same filter                                             |
| `POST /repositories/{id}/improvements`            | Improve `{ "path": "src/a.ts" }` (202, 409 if active)                |
| `GET /repositories/{id}/improvements`             | Newest improvements, optionally `?path=`                             |
| `GET /improvements/{id}`                          | One improvement with its job, candidate, validation and pull request |
| `GET /repositories/{id}/test-variables`           | Variable names (values are never returned)                           |
| `PUT /repositories/{id}/test-variables/{name}`    | Set `{ "value": "..." }`                                             |
| `DELETE /repositories/{id}/test-variables/{name}` | Remove one (204)                                                     |

Errors answer `{ statusCode, error, code, message }`. A failed job carries `failure.code`, for
example `NO_TEST_RUNNER`, `INSTALL_FAILED`, `NEW_TESTS_FAILING`, `NO_COVERAGE_GAIN` or
`PUBLISH_FORBIDDEN`.

## Persistence

SQLite through `better-sqlite3` and Drizzle ORM, in WAL mode with foreign keys on. Tables are
persistence models, mapped to domain objects in the stores. Duplicates are caught by unique
indexes and turned into 409s, never checked beforehand. The single migration in `drizzle/` is
applied at startup.
