import { redirect } from "next/navigation";
import { getVerifiedSession } from "@/lib/auth/session";
import { getReceptionQueue } from "@/services/queue.service";
import { ReceptionDeskClient } from "@/components/ReceptionDeskClient";

export const dynamic = "force-dynamic";

export default async function ReceptionDeskPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const session = await getVerifiedSession(slug);

  if (!session) {
    redirect(`/c/${slug}/login`);
  }
  if (session.role === "DOCTOR") {
    redirect(`/c/${slug}/doctor`);
  }

  const initialQueue = await getReceptionQueue(session.clinicId);

  return (
    <ReceptionDeskClient
      clinicSlug={slug}
      sessionUser={{
        userId: session.userId,
        name: session.name,
        role: session.role,
      }}
      initialQueue={initialQueue}
    />
  );
}
