import LeeFordBroadcast from "@/components/LeeFordBroadcast";

export const metadata = { title: "Watch the Lee Ford Singles practice draw | Rack & Frame" };

export default async function LeeFordPracticeSessionPage({ params }: { params: Promise<{ session: string }> }) {
  const { session } = await params;
  return <LeeFordBroadcast sessionId={session} />;
}
