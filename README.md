# TS Coverage Improver

Finds TypeScript files with low test coverage in a GitHub repository, has an AI CLI write tests
for the one you pick, checks them independently, and opens a pull request with the result.

Built with **NestJS**, **SQLite** and a **React** dashboard.

**Demo:** https://www.youtube.com/watch?v=AeXT0Crlc_c

**Example pull request:** [germartinez/ts-coverage-improver#1](https://github.com/germartinez/ts-coverage-improver/pull/1),
opened by this tool against its own repository.

## Features

- **Coverage scan:** runs the repository's Jest or Vitest suite and flags files below 80% line
  coverage.
- **Dashboard:** coverage per file, live progress of each improvement and its pull request link.
- **One-click improvement:** Claude Code writes the tests, the repository's test suite confirms
  they pass and raise coverage, and a pull request is opened.
- **Isolated and reliable:** untrusted code and the AI run in locked-down containers, and jobs
  survive restarts.

## User guide

Once the app is running, the [user guide](docs/USER_GUIDE.md) walks through adding a repository,
finding files with low coverage and getting a pull request with new tests.

## Repository layout

An npm workspace with three packages:

```text
├── backend/              NestJS service: jobs, sandbox, AI and GitHub
├── frontend/             React dashboard
├── packages/api-types/   HTTP response types shared by both
└── package.json          Workspace scripts
```

Each package's README covers its internals: [backend](backend/README.md) and
[frontend](frontend/README.md).

## Quick start

### Requirements

- Node.js 26 and npm 10+.
- Docker Desktop or Docker Engine 24+, running.
- An [Anthropic API key](https://console.anthropic.com/).
- A [GitHub token](https://github.com/settings/tokens) from an account that can push to the repositories you want to improve, as the
  owner or a collaborator with write access. Pull requests are opened from that account.

### Install

Installs the backend, the frontend and the shared types (npm workspaces):

```bash
npm install
```

### Configure

```bash
cp backend/.env.example backend/.env
```

```bash
cp frontend/.env.example frontend/.env
```

In `backend/.env`, set `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`. Everything else has a working
default. Every variable is described in the [backend](backend/README.md#configuration) and
[frontend](frontend/README.md#configuration) READMEs.

### Build

Build the backend (`backend/dist`) and the dashboard (`frontend/dist`).

```bash
npm run build
```

Build the Docker image the AI runs in. This is needed once, and again if `AI_IMAGE` changes:

```bash
npm run sandbox:build-ai -w backend
```

### Run

**Development**, with reload on change. Start each app in its own terminal:

```bash
npm run dev:backend
```

```bash
npm run dev:frontend
```

The API runs on `http://127.0.0.1:3000/api/v1` and the dashboard on `http://localhost:5173`.
The SQLite database is created, and its migration applied, on first start.

**Production build**, after `npm run build`:

```bash
npm start -w backend
```

```bash
npm run preview -w frontend
```

The preview serves the built dashboard on `http://localhost:4173` and forwards `/api` to the
backend in the same way.

### Test

| Command                       | Checks                                        |
| ----------------------------- | --------------------------------------------- |
| `npm test`                    | Vitest suites of the backend and the frontend |
| `npm run test:cov -w backend` | Backend coverage report                       |
| `npm run typecheck`           | TypeScript in every package                   |
| `npm run lint`                | ESLint, including the backend's layer rules   |
| `npm run format:check`        | Prettier (`npm run format` to fix)            |

## Security

- **Untrusted code** runs only in locked-down Docker containers, and tests run without network.
- **The AI** can only edit files, and reaches the outside only through a gateway in the backend
  that holds the API key and enforces a budget.
- **Secrets** never enter a container, and test variables are encrypted at rest.
- **Jobs** run one at a time per repository.

The [backend README](backend/README.md#sandbox-and-ai-isolation) has the details.

## Known limitations and proposed solutions

| Limitation                                                                                                 | Proposed solution                                                                                     |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Only Jest and Vitest suites are measured.                                                                  | Add a runner profile per tool, or a generic `c8` fallback for other Node runners.                     |
| Only npm, pnpm and Yarn (1 and 2+) can install dependencies; Bun projects aren't supported.                | Add a package manager profile: one file with its lockfiles, detection and install command.            |
| Repositories that need generated code before testing (e.g. Typechain types) fail to load their tests.      | A per-repository prepare command, run in the sandbox with an allow-listed network.                    |
| The API has no authentication and must stay on loopback.                                                   | Add authentication before exposing it.                                                                |
| Pull requests need a token whose user can push to the repository.                                          | Fork-based pull requests: push the branch to the bot's fork and open a cross-repository pull request. |
| Validation runs the tests, not the repository's typecheck or lint, so generated tests can still fail them. | Run the repository's typecheck in the sandbox during validation, and feed errors to the repair round. |

## Glossary

See the [glossary](docs/GLOSSARY.md) for the terms used across the code, the API and the dashboard.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to report issues and
submit changes.

## License

[MIT](LICENSE)
