import { Skeleton } from "@/components/ui/skeleton";

export default function DisplayLoading() {
  return (
    <div className="min-h-screen flex flex-col justify-between gap-6 bg-[#f8fafc] p-6 lg:p-10">
      <div className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-lg" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-52" />
            <Skeleton className="h-4 w-36" />
          </div>
        </div>
        <Skeleton className="h-10 w-40 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            key={i}
            className="overflow-hidden rounded-lg border border-slate-200 bg-white"
          >
            <div className="bg-[#0f172a] p-5">
              <Skeleton className="h-6 w-44 bg-slate-700" />
            </div>
            <div className="flex flex-col items-center justify-center p-10 space-y-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-20 w-44" />
              <Skeleton className="h-5 w-32" />
            </div>
          </div>
        ))}
      </div>

      <Skeleton className="h-10 w-full rounded-md" />
    </div>
  );
}
