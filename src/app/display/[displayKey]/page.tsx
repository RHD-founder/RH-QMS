import { DisplayBoardClient } from "./DisplayBoardClient";

export const dynamic = "force-dynamic";

export default async function DisplayBoardPage({
  params,
}: {
  params: Promise<{ displayKey: string }>;
}) {
  const { displayKey } = await params;
  return <DisplayBoardClient displayKey={displayKey} />;
}
