import type { Metadata } from "next";
import Link from "next/link";
import ProductShowcaseShell from "@/components/ProductShowcaseShell";

export const metadata: Metadata = {
  title: "League in action | Rack & Frame",
  description: "See how the Gravesend & District Indoor Games League uses Rack & Frame for fixtures, results, tables and competitions.",
  alternates: { canonical: "https://www.rackandframe.app/product/league" },
};

const publicViews = [
  { title: "Fixtures and results", detail: "Browse the published programme and completed matches.", href: "https://rf-league-app.vercel.app/display/fixtures" },
  { title: "League tables", detail: "Follow team standings as approved results are recorded.", href: "https://rf-league-app.vercel.app/display/league-table" },
  { title: "Player standings", detail: "See individual records and who has played whom.", href: "https://rf-league-app.vercel.app/display/player-table" },
  { title: "Weekly report", detail: "Read the round-up, Elo detail and match-by-match results.", href: "https://rf-league-app.vercel.app/display/weekly-report" },
];

export default function LeagueShowcasePage() {
  return (
    <ProductShowcaseShell>
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[1fr_0.9fr] lg:items-center">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.25em] text-cyan-300">Live league example</p>
            <h1 className="mt-5 text-4xl font-black leading-tight tracking-tight sm:text-6xl">A whole league, from fixture night to final table.</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">The Gravesend &amp; District Indoor Games League uses Rack &amp; Frame to run its snooker and billiards competitions. Captains enter scores, officers review results, and players can follow the league through public, read-only pages.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="https://rf-league-app.vercel.app/league-hub" className="rounded-xl bg-cyan-300 px-5 py-3 font-black text-slate-950 hover:bg-cyan-200">Explore the live public hub ↗</a>
              <Link href="/product#enquire" className="rounded-xl border border-white/20 px-5 py-3 font-black hover:bg-white/10">Book a league walkthrough</Link>
            </div>
            <p className="mt-4 text-sm text-slate-400">Public views need no account. Captain and officer tools stay behind sign-in.</p>
          </div>
          <div className="rounded-3xl border border-cyan-300/20 bg-gradient-to-br from-cyan-300/10 to-slate-900 p-6 shadow-2xl sm:p-8">
            <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-200">How a result flows</p>
            <ol className="mt-6 space-y-4">
              {[
                ["01", "Fixture published", "Teams and players can see when and where they play."],
                ["02", "Scores entered", "Captains record line-ups and frame scores on match night."],
                ["03", "Result approved", "The league table, player records and reports update from the confirmed result."],
              ].map(([step, title, detail]) => (
                <li key={step} className="flex gap-4 rounded-2xl border border-white/10 bg-slate-950/50 p-4">
                  <span className="text-xl font-black text-cyan-300">{step}</span>
                  <div><h2 className="font-black">{title}</h2><p className="mt-1 text-sm leading-6 text-slate-400">{detail}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.035] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <h2 className="text-3xl font-black sm:text-4xl">Explore the actual public screens</h2>
          <p className="mt-3 max-w-3xl text-slate-300">These links open the league’s current published information, not a sales mock-up. Results and standings will change as the season progresses.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {publicViews.map((view) => (
              <a key={view.title} href={view.href} className="group rounded-2xl border border-white/10 bg-slate-950/60 p-6 hover:border-cyan-300/50">
                <h3 className="text-xl font-black text-white group-hover:text-cyan-200">{view.title} ↗</h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{view.detail}</p>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 rounded-3xl border border-cyan-300/20 bg-cyan-300/10 p-7 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div><h2 className="text-2xl font-black sm:text-3xl">Could this work for your league?</h2><p className="mt-2 text-slate-300">We can show the captain, player and officer journeys and talk through your own rules. Enquiries only; no pricing or commitment yet.</p></div>
          <Link href="/product#enquire" className="shrink-0 rounded-xl bg-cyan-300 px-5 py-3 text-center font-black text-slate-950 hover:bg-cyan-200">Request a walkthrough</Link>
        </div>
      </section>
    </ProductShowcaseShell>
  );
}
