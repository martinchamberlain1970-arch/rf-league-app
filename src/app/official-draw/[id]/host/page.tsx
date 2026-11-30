import LeeFordBroadcast from "@/components/LeeFordBroadcast";

export const metadata = { title: "Host an official competition draw | Rack & Frame", robots: { index: false } };

export default async function OfficialDrawHostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeeFordBroadcast key={id} host competitionId={id} />;
}
