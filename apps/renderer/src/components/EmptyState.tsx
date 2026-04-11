export function EmptyState() {
  return (
    <div className="flex flex-1 items-center justify-center px-6">
      <div className="max-w-sm text-center">
        <h2 className="text-lg font-semibold tracking-tight">Select or create a session to start</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Choose a project from the sidebar, open an existing session, or create a new one.
        </p>
      </div>
    </div>
  );
}
