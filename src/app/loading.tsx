export default function Loading() {
  return (
    <main aria-busy="true" className="mx-auto max-w-5xl space-y-6 px-5 py-16">
      <div className="h-10 w-60 animate-pulse rounded-xl bg-muted" />
      <div className="h-64 animate-pulse rounded-3xl bg-muted" />
    </main>
  );
}
