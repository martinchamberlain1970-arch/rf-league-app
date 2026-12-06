import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Competition contact request | Rack & Frame",
  robots: { index: false, follow: false },
};

export default function CompetitionContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
