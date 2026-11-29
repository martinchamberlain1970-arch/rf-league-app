import LeeFordBroadcast from "@/components/LeeFordBroadcast";

export const metadata = { title: "Private Lee Ford rehearsal | Rack & Frame", robots: { index: false } };

export default async function LeeFordEntrantsRehearsalPage({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const { session } = await searchParams;
  return <LeeFordBroadcast privateRehearsal sessionId={session} />;
}
