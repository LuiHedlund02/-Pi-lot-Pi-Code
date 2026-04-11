export function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card text-xl font-semibold tracking-tight shadow-lg shadow-black/20">
          Pi
        </div>

        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Pi Code</h1>
          <p className="text-sm text-muted-foreground">Initializing your workspace…</p>
        </div>

        <div
          aria-label="Loading"
          className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-foreground/70"
        />
      </div>
    </div>
  );
}
