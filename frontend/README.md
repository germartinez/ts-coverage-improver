# Frontend

The React dashboard for TS Coverage Improver. It lists repositories and their files with
coverage, starts syncs and improvements, follows their progress and links to the resulting pull
requests.

For the overview and the quick start, see the [root README](../README.md).

## Stack

React 19, Vite, React Router, TanStack Query, Tailwind CSS and shadcn/ui, tested with Vitest.
Response types come from `@ts-coverage-improver/api-types`, shared with the backend.

## Getting started

Run the commands below from the repository root.

### Requirements

- Node.js 26 and npm 10+.
- The [backend](../backend/README.md#getting-started) running. The dashboard only shows what the
  API returns.

### Install

Installs every workspace, including the shared API types:

```bash
npm install
```

### Configure

Optional. Only needed when the backend doesn't run on `http://127.0.0.1:3000`:

```bash
cp frontend/.env.example frontend/.env
```

See [Configuration](#configuration).

### Run

The dev server, with hot reload:

```bash
npm run dev -w frontend
```

The dashboard runs on `http://localhost:5173` and calls the API at the relative path `/api/v1`,
which the dev server forwards to the backend.

### Build

A production build into `frontend/dist`:

```bash
npm run build -w frontend
```

To serve it locally on `http://localhost:4173`, with the same `/api` forwarding:

```bash
npm run preview -w frontend
```

### Test

```bash
npm test -w frontend
```

`npm run lint -w frontend` and `npm run typecheck -w frontend` check the code.

## Configuration

`frontend/.env` is read only by the Vite dev and preview servers. The browser code reads no
variables.

| Variable      | Default                 | Description                                                                             |
| ------------- | ----------------------- | --------------------------------------------------------------------------------------- |
| `BACKEND_URL` | `http://127.0.0.1:3000` | Where the dev server forwards `/api` requests. Change it if the backend runs elsewhere. |

## Scripts

| Command             | Purpose                        |
| ------------------- | ------------------------------ |
| `npm run dev`       | Dev server with hot reload     |
| `npm run build`     | Production build to `dist/`    |
| `npm run preview`   | Serve the production build     |
| `npm test`          | Vitest                         |
| `npm run lint`      | ESLint, including import rules |
| `npm run typecheck` | TypeScript                     |

Run them with `-w frontend` from the repository root.

## Pages

| Route                              | Shows                                                              |
| ---------------------------------- | ------------------------------------------------------------------ |
| `/`                                | Registered repositories; add one                                   |
| `/repositories/:id`                | Sync status and files with their coverage, with search and filters |
| `/repositories/:id/files/*`        | One file: coverage, improvement progress and pull request link     |
| `/repositories/:id/test-variables` | Test variables for the repository's test runs                      |

## Structure

```text
frontend/
├── src/
│   ├── main.tsx                  Entry point: colour scheme and render
│   ├── app/                      The shell
│   │   ├── App.tsx               Providers (TanStack Query, router)
│   │   ├── routes.tsx            Route table
│   │   ├── AppLayout.tsx         Page frame shared by every route
│   │   └── queryClient.ts        Query defaults: freshness, retries
│   ├── pages/                    One thin component per route
│   │   ├── repositories/         RepositoriesPage, RepositoryPage, FilePage, TestVariablesPage
│   │   └── NotFoundPage.tsx
│   ├── modules/                  Business modules, imported only through their index.ts
│   │   └── repositories/
│   │       ├── api/              Endpoint calls, query keys and query options
│   │       ├── components/       Sections and components (FilesTable, ImprovementCard, …)
│   │       ├── hooks/            Mutations and composed queries (useSync, …)
│   │       ├── lib/              Plain helpers (file page paths, GitHub URLs)
│   │       ├── model/            View rules without React (improvement steps, job states)
│   │       └── index.ts          The module's public surface
│   └── shared/                   Code with no business owner
│       ├── api/                  HTTP client and API errors
│       ├── hooks/                Generic hooks (page parameter, debounced value)
│       ├── layout/               Page layout
│       ├── lib/                  Formatting and class name helpers
│       ├── ui/                   shadcn/ui primitives, vendored
│       └── ui-kit/               In-house primitives (TableCard, Pagination, ErrorAlert, …)
├── vite.config.ts                Dev server, `/api` proxy and Vitest
├── eslint.config.mjs             Lint rules, including import boundaries
└── .env.example
```
