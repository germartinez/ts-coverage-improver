interface ErrorLike {
  readonly code?: unknown;
  readonly cause?: unknown;
}

/**
 * True when `error` (or any error in its `cause` chain) is a SQLite UNIQUE or
 * PRIMARY KEY violation. Drizzle may wrap the driver's error, so the chain is
 * walked instead of checking the top-level error only.
 *
 * Repositories insert first and translate this into a domain `ConflictError`
 * (answered as 409), instead of checking for an existing row beforehand, which
 * would let two concurrent writers both pass the check.
 */
export function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  for (let e = error; e instanceof Object && !seen.has(e); e = (e as ErrorLike).cause) {
    seen.add(e);
    const { code } = e as ErrorLike;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return true;
  }
  return false;
}
