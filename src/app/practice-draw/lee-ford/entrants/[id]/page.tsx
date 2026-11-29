import LeeFordBroadcast from "@/components/LeeFordBroadcast";

export const metadata = { title: "Watch the private Lee Ford rehearsal | Rack & Frame", robots: { index: false } };

export default async function WatchPrivateRehearsalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeeFordBroadcast privateRehearsal privateWatch sessionId={id} />;
}
