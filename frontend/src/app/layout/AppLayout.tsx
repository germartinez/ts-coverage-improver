import { Link, Outlet } from 'react-router';

export function AppLayout() {
  return (
    <div className="min-h-svh bg-muted/40">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Link
          to="/"
          className="mb-6 inline-block text-xl hover:text-foreground"
        >
          TS Coverage Improver
        </Link>
        <Outlet />
      </main>
    </div>
  );
}
