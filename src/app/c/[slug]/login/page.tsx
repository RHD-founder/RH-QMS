import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { getVerifiedSession } from "@/lib/auth/session";
import { ClinicLoginClient } from "@/components/ClinicLoginClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";

export const dynamic = "force-dynamic";

const ROLE_PATH: Record<"CLINIC_ADMIN" | "RECEPTION" | "DOCTOR", string> = {
  CLINIC_ADMIN: "admin",
  RECEPTION: "reception",
  DOCTOR: "doctor",
};

export default async function ClinicLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const clinic = await prisma.clinic.findUnique({
    where: { slug },
    select: {
      slug: true,
      name: true,
      address: true,
      phone: true,
      status: true,
    },
  });

  if (!clinic) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <Card className="w-full max-w-md border border-border ring-0 shadow-none">
          <CardHeader>
            <CardTitle className="text-lg font-semibold">
              Clinic not found
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              No clinic exists for identifier{" "}
              <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
                {slug}
              </span>
              . Verify the clinic address and try again.
            </p>
            <Link href="/" className={buttonVariants({ variant: "default" })}>
              Back to gateway
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const session = await getVerifiedSession(slug);
  if (session) {
    redirect(`/c/${slug}/${ROLE_PATH[session.role]}`);
  }

  return <ClinicLoginClient clinic={clinic} />;
}
