import type { Metadata } from "next";
import Link from "next/link";
import ProductShowcaseShell from "@/components/ProductShowcaseShell";

export const metadata: Metadata = {
  title: "Club in action | Rack & Frame",
  description: "See how Greenhithe Legion Social Club uses Rack & Frame for internal pool and snooker competitions and table bookings.",
  alternates: { canonical: "https://www.rackandframe.app/product/club" },
};

const clubSteps = [
  ["Run the competition", "Organisers manage fixtures, playing windows, results and changes in one place."],
  ["Make it easy for members", "Players see their fixtures, submit results and follow league tables from their phones."],
  ["Connect the tables", "Bookings can be linked to players and fixtures, so the club can see what is happening on its tables."],
];

export default function ClubShowcasePage() {
  return (
    <ProductShowcaseShell>
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[1fr_0.95fr] lg:items-center">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.25em] text-emerald-300">Live club example</p>
            <h1 className="mt-5 text-4xl font-black leading-tight tracking-tight sm:text-6xl">Give your club competitions a home of their own.</h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">Greenhithe Legion Social Club uses the Club version of Rack &amp; Frame for its internal pool and snooker competitions. Members can follow fixtures and rankings, while organisers handle results, handicaps, reschedules and linked table bookings.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#club-preview" className="rounded-xl bg-emerald-300 px-5 py-3 font-black text-slate-950 hover:bg-emerald-200">See the club journey</a>
              <Link href="/product#enquire" className="rounded-xl border border-white/20 px-5 py-3 font-black hover:bg-white/10">Book a club walkthrough</Link>
            </div>
            <p className="mt-4 text-sm text-slate-400">The live member area is private. The preview below illustrates the workflow without exposing member information.</p>
          </div>

          <div id="club-preview" className="scroll-mt-6 rounded-3xl border border-emerald-300/20 bg-gradient-to-br from-emerald-300/10 to-slate-900 p-5 shadow-2xl sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
              <div><p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-300">Rack &amp; Frame Club</p><h2 className="mt-2 text-xl font-black">Member competition view</h2></div>
              <span className="rounded-full border border-white/15 px-3 py-1 text-xs font-bold text-slate-300">Illustrative preview</span>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-5">
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-300">Your competitions</p>
                <p className="mt-4 text-lg font-black">Masters Snooker</p>
                <p className="mt-2 text-sm text-slate-400">Fixtures · Results · Table</p>
                <div className="mt-4 h-2 w-4/5 rounded-full bg-emerald-300/30" />
                <div className="mt-2 h-2 w-3/5 rounded-full bg-white/10" />
              </div>
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-5">
                <p className="text-xs font-bold uppercase tracking-widest text-cyan-300">Your next steps</p>
                <p className="mt-4 text-lg font-black">Arrange a fixture</p>
                <p className="mt-2 text-sm text-slate-400">Find your opponent and book a table</p>
                <div className="mt-4 rounded-lg border border-emerald-300/25 bg-emerald-300/10 px-3 py-2 text-center text-sm font-black text-emerald-200">Fixture details in the app</div>
              </div>
            </div>
            <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/60 p-5">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-300">Organiser view</p>
              <p className="mt-2 text-base font-black">Results, handicap reviews and outstanding fixtures in one place</p>
              <p className="mt-2 text-sm text-slate-400">Access is limited to the people authorised by the club.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-white/[0.035] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <h2 className="text-3xl font-black sm:text-4xl">One connected club journey</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {clubSteps.map(([title, detail], index) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-slate-950/60 p-6">
                <span className="text-2xl font-black text-emerald-300">0{index + 1}</span>
                <h3 className="mt-4 text-xl font-black">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{detail}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm text-slate-400">We do not publish a club member demo account or private fixture details on the marketing site. A walkthrough can show the real product with the right permissions.</p>
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 rounded-3xl border border-emerald-300/20 bg-emerald-300/10 p-7 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div><h2 className="text-2xl font-black sm:text-3xl">Want to see the Club app properly?</h2><p className="mt-2 text-slate-300">Tell us what your club runs and we will tailor a walkthrough. Enquiries only; no pricing or commitment yet.</p></div>
          <Link href="/product#enquire" className="shrink-0 rounded-xl bg-emerald-300 px-5 py-3 text-center font-black text-slate-950 hover:bg-emerald-200">Request a club walkthrough</Link>
        </div>
      </section>
    </ProductShowcaseShell>
  );
}
