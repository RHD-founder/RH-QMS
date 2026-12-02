import { TrackTokenClient } from "./TrackTokenClient";

export const dynamic = "force-dynamic";

export default async function TrackTokenPage({
  params,
}: {
  params: Promise<{ secret: string }>;
}) {
  const { secret } = await params;
  return <TrackTokenClient secret={secret} />;
}
