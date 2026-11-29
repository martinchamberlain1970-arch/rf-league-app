import LeeFordBroadcast from "@/components/LeeFordBroadcast";

export const metadata = { title: "Official competition draw | Rack & Frame" };

export default async function OfficialDrawPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeeFordBroadcast competitionId={id} />;
}
