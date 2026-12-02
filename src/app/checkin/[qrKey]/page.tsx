import { CheckInClient } from "./CheckInClient";

export const dynamic = "force-dynamic";

export default async function CheckInPage({
  params,
}: {
  params: Promise<{ qrKey: string }>;
}) {
  const { qrKey } = await params;
  return <CheckInClient qrKey={qrKey} />;
}
