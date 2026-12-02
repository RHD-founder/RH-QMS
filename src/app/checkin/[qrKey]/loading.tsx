import { Skeleton } from "@/components/ui/skeleton";

export default function CheckInLoading() {
  return (
    <div className="min-h-screen bg-[#f8fafc] px-4 py-6">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-6 w-20 rounded-md" />
        </div>
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-3.5 w-64" />
          <Skeleton className="h-10 w-full rounded-md" />
        </div>
      </div>
    </div>
  );
}
