import { redirect } from "next/navigation";
import { getVerifiedSession } from "@/lib/auth/session";
import { DoctorPortalClient } from "./DoctorPortalClient";

export const dynamic = "force-dynamic";

export default async function DoctorPortalPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const session = await getVerifiedSession(slug);

  if (!session) {
    redirect(`/c/${slug}/login`);
  }

  if (session.role === "CLINIC_ADMIN") {
    redirect(`/c/${slug}/admin`);
  }

  if (session.role === "RECEPTION") {
    redirect(`/c/${slug}/reception`);
  }

  if (session.role !== "DOCTOR" || !session.doctor) {
    redirect(`/c/${slug}/login`);
  }

  return (
    <DoctorPortalClient
      clinicSlug={session.clinicSlug}
      clinicName={session.clinicName}
      userName={session.name}
      initialDoctor={{
        id: session.doctor.id,
        displayName: session.doctor.displayName,
        specialty: session.doctor.specialty,
        roomNumber: session.doctor.roomNumber,
        tokenPrefix: session.doctor.tokenPrefix,
        availability: session.doctor.availability,
      }}
    />
  );
}
