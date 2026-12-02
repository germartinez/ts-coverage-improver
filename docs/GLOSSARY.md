# Glossary

The domain language of TS Coverage Improver. The same words are used in the code, the API and
the dashboard.

## Repositories

### Repository

A GitHub repository whose test coverage you want to improve. You register it once, as
`owner/name` or by its GitHub URL, and a second registration of the same repository is refused.
It must exist on GitHub. Public repositories can be read without a token, at up to 60 GitHub
requests an hour; private ones need a `GITHUB_TOKEN` that can read them. For pull requests to be
opened, the account behind `GITHUB_TOKEN` must be able to push to the repository, as its owner or
a collaborator with write access.

### Test variable

An environment variable passed to a repository's tests, for suites that expect values their CI
normally provides. Only the test run receives it, and the repository's code can read it, so it
must hold synthetic, test-only values, never real credentials. Names use letters, digits and `_`,
and names the sandbox sets itself, such as `PATH`, `HOME` or `CI`, are refused, as is the
server's own GitHub token as a value.

## Jobs

### Job

A piece of background work for one repository: a [sync](#sync), a [scan](#scan) or an
[improvement](#improvement). A job is `queued`, `running`, `completed` or `failed`, and a failed
job carries a failure code explaining why. Only one job runs per repository at a time; jobs of
different repositories run in parallel, up to `WORKER_CONCURRENCY`. Jobs survive a restart: a
job interrupted by one is queued again, and fails with `INTERRUPTED` after 3 attempts.

### Sync

Downloading the latest commit of the repository's default branch, so it can be scanned and
improved. It goes through `resolving` and `downloading`. Only one sync per repository can be
active, and archives over 200 MB, over 1 GB once extracted, or with more than 50,000 files are
refused. A completed sync starts a [scan](#scan) on its own.

### Scan

Running the repository's own tests with coverage, to see which files need tests. It goes through
`installing` and `testing`, inside Docker, which must be running. The repository must test with
Jest or Vitest (otherwise `NO_TEST_RUNNER`) and install with npm, pnpm or Yarn. Dependencies
install without running their install scripts. Tests run without network access, so tests that call live services
fail, and each step stops after `SANDBOX_TIMEOUT_MINUTES`. Failing tests don't stop the scan:
coverage is still measured.

## Coverage

### Coverage report

The result of a [scan](#scan): for each file of one commit, how many statements, branches,
functions and lines its tests run, out of the total. A file the test tool doesn't report, for
example because its config excludes it, has no coverage and shows as "—", not 0%.

### Coverable file

A file that can get tests: a TypeScript source (`.ts`, `.tsx`, `.mts` or `.cts`) that isn't a
declaration file (`.d.ts`) or a test file (`.test.*` or `.spec.*`). Only coverable files can be
improved.

### Threshold

The line coverage a file should reach, 80% unless `COVERAGE_THRESHOLD` changes it. Coverable
files below it are flagged in the dashboard as needing improvement.

## Improvements

### Improvement

Asking the AI to raise one file's coverage, from writing the tests to opening the pull request.
It goes through `baselining`, `generating`, `validating`, `repairing` (when needed) and
`publishing`. The file must be [coverable](#coverable-file) and exist in the last synced commit,
so the repository needs a completed [sync](#sync) first (`NOT_SYNCED`, `TARGET_NOT_FOUND`). A file
can have only one improvement in progress. Generating needs `ANTHROPIC_API_KEY` and the AI image
built with `npm run sandbox:build-ai -w backend` (`AI_UNAVAILABLE`, `AI_IMAGE_MISSING`).

### Baseline

The file's coverage and the suite's test results before the AI changes anything, which the new
tests are compared against. It reuses the commit's [coverage report](#coverage-report) when
there is one. Broken or missing tests are fine, but a repository whose dependencies can't be
installed stops the improvement with `BASELINE_FAILED`.

### Candidate

The tests the AI proposes: new test files, or additions to existing ones. When the package has no
test runner, it may also add one: test dependencies in `package.json` and a new Jest config. It may change at most `AI_MAX_OUTPUT_FILES`
test files and `AI_MAX_OUTPUT_BYTES` in total, and must not focus or skip tests (`.only`,
`.skip`). Touching any other file, such as source code or configuration, rejects the whole
candidate with `PATCH_REJECTED`.

### Validation

Running the [candidate](#candidate) with the repository's whole test suite, in a new sandbox, to
decide whether to keep it. Every new test must run and pass (`NEW_TESTS_NOT_RUN`,
`NEW_TESTS_FAILING`), no more tests may fail than before and no file may lose coverage
(`REGRESSION`), and the file's line
coverage must rise by at least `IMPROVEMENT_MIN_GAIN` points or reach the [threshold](#threshold)
(`NO_COVERAGE_GAIN`).

### Repair round

A second and last attempt after a fixable rejection: the AI gets the reason and the test results,
and its new candidate is validated from scratch. It follows `PATCH_REJECTED`, `SETUP_FAILED`,
`NEW_TESTS_FAILING`, `NEW_TESTS_NOT_RUN`, `NO_COVERAGE_GAIN` or `REGRESSION`; timeouts, a spent AI
budget and infrastructure failures aren't repaired.

### Pull request

The accepted tests, proposed to the repository's default branch from a new
`ts-coverage-improver/…` branch, based on the commit they were validated against. It needs a
`GITHUB_TOKEN` (`PUBLISH_UNAVAILABLE`) whose account can push to the repository
(`PUBLISH_FORBIDDEN`). If publishing fails, the accepted tests are kept and publishing is retried
after a restart, without generating them again. Nothing is ever force-pushed.
