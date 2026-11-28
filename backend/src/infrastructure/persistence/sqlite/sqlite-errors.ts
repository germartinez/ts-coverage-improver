interface ErrorLike {
  readonly code?: unknown;
  readonly cause?: unknown;
}

export function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  for (let e = error; e instanceof Object && !seen.has(e); e = (e as ErrorLike).cause) {
    seen.add(e);
    const { code } = e as ErrorLike;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') return true;
  }
  return false;
}
