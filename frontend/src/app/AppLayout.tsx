import { Link, Outlet } from 'react-router';

export function AppLayout() {
  return (
    <div className="flex h-svh flex-col bg-muted/40">
      <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6">
        <Link to="/" className="mb-6 self-start text-xl hover:text-foreground">
          TS Coverage Improver
        </Link>
        <Outlet />
      </main>
    </div>
  );
}
