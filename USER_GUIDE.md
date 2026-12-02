# User guide

How to find files with low coverage in a repository and get tests for them as a pull request.
Start the backend and the dashboard first, as described in the [quick start](README.md#quick-start).

## 1. Add a repository

Open the dashboard and add a repository, as `owner/name` or by its GitHub URL.

![Adding a repository on the Repositories page](docs/add-repository.png)

![A synced repository in the list](docs/list-repository.png)

## 2. Sync it

Open the repository and click **Sync**. The latest commit is downloaded, and a coverage scan
starts on its own.

## 3. Find files with low coverage

The **Files** list shows each file's statements, branches, functions and lines. Filter by
**With coverage** to see what was measured. Files below the threshold are marked red.

![The files in the repository](docs/list-files.png)

## 4. Improve a file

Open a file and click **Improve coverage**. Progress moves through **Scan**, **Generate**, **Validate** and **Pull request**.

![A file's coverage, ready to improve](docs/file-coverage.png)

When it completes, the page shows the baseline, the generated test file, the coverage before and after, and the pull request link.

![A completed improvement with its pull request](docs/coverage-progress.png)

## 5. Open the pull request

Follow its link to review the tests on GitHub.

![A completed improvement with its pull request](docs/pull-request.png)
