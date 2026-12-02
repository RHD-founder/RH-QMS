import { Skeleton } from "@/components/ui/skeleton";

export default function DoctorLoading() {
  return (
    <div className="min-h-screen flex bg-background">
      <aside className="hidden w-60 shrink-0 border-r border-border bg-card lg:flex lg:flex-col">
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="space-y-2 p-3">
          <Skeleton className="h-8 w-full rounded-md" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-border bg-card px-6">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-7 w-7 rounded-md" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-8 w-20 rounded-md" />
        </header>

        <main className="mx-auto w-full max-w-[1440px] space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-5">
            <div className="space-y-2">
              <Skeleton className="h-6 w-52" />
              <Skeleton className="h-4 w-72" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-48 rounded-lg" />
              <Skeleton className="h-10 w-44 rounded-lg" />
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-span-7">
              <Skeleton className="h-5 w-36" />
              <div className="flex items-center gap-4">
                <Skeleton className="h-20 w-24 rounded-lg" />
                <div className="space-y-2">
                  <Skeleton className="h-5 w-44" />
                  <Skeleton className="h-4 w-56" />
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <Skeleton className="h-9 w-32 rounded-md" />
                <Skeleton className="h-9 w-24 rounded-md" />
                <Skeleton className="h-9 w-28 rounded-md" />
              </div>
            </div>
            <div className="space-y-3 rounded-lg border border-border bg-card p-5 lg:col-span-5">
              <Skeleton className="h-5 w-32" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full rounded-md" />
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
