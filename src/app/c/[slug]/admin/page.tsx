import { redirect } from "next/navigation";
import { getVerifiedSession } from "@/lib/auth/session";
import {
  getClinicSettings,
  getDailyAnalytics,
  listDisplays,
  listDoctors,
  listStaff,
} from "@/services/clinic.service";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";
import type { AdminNavTab } from "@/components/ClinicShell";

export const dynamic = "force-dynamic";

const VALID_TABS: AdminNavTab[] = [
  "analytics",
  "patients",
  "doctors",
  "staff",
  "displays",
  "settings",
];

export default async function ClinicAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { slug } = await params;
  const resolvedSearch = await searchParams;
  const session = await getVerifiedSession(slug);

  if (!session) {
    redirect(`/c/${slug}/login`);
  }
  if (session.role === "RECEPTION") {
    redirect(`/c/${slug}/reception`);
  }
  if (session.role === "DOCTOR") {
    redirect(`/c/${slug}/doctor`);
  }

  const initialTab: AdminNavTab = VALID_TABS.includes(
    resolvedSearch?.tab as AdminNavTab,
  )
    ? (resolvedSearch.tab as AdminNavTab)
    : "analytics";

  const [settings, doctors, staff, displays, analytics] = await Promise.all([
    getClinicSettings(session.clinicId),
    listDoctors(session.clinicId),
    listStaff(session.clinicId),
    listDisplays(session.clinicId),
    getDailyAnalytics(session.clinicId),
  ]);

  return (
    <AdminDashboardClient
      clinicSlug={slug}
      sessionUser={{
        userId: session.userId,
        name: session.name,
        role: session.role,
      }}
      initialTab={initialTab}
      initialSettings={settings}
      initialDoctors={doctors}
      initialStaff={staff}
      initialDisplays={displays}
      initialAnalytics={analytics}
    />
  );
}
