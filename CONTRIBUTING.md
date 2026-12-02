# Contributing

Thanks for your interest in improving TS Coverage Improver. Bug reports, ideas and pull requests
are welcome.

## Reporting issues

Open an issue with what you did, what you expected and what happened. For a failed job, include
its failure code and message from the dashboard.

## Making a change

1. Fork the repository and create a branch from `main`.
2. Set up the project as described in the [quick start](README.md#quick-start).
3. Make your change, with tests. Unit tests sit next to the code as `*.spec.ts`.
4. Run the checks from the repository root. All of them must pass:

   ```bash
   npm run format:check
   ```

   ```bash
   npm run typecheck
   ```

   ```bash
   npm run lint
   ```

   ```bash
   npm test
   ```

5. Open a pull request that explains what changed and why.

## Guidelines

- **Layers:** the backend follows Domain-Driven Design.
- **Security:** code from scanned repositories is untrusted. Never pass tokens or keys to a
  container, and never log secrets.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
