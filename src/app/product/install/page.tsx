import type { Metadata } from "next";
import Link from "next/link";
import ProductShowcaseShell from "@/components/ProductShowcaseShell";

export const metadata: Metadata = {
  title: "Use the web apps | Rack & Frame",
  description: "Open the Rack & Frame League or Club web app and add it to your phone's Home Screen.",
  alternates: { canonical: "https://www.rackandframe.app/product/install" },
};

export default function ProductInstallPage() {
  return (
    <ProductShowcaseShell>
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <p className="text-xs font-black uppercase tracking-[0.25em] text-cyan-300">Use the web app</p>
          <h1 className="mt-5 text-4xl font-black tracking-tight sm:text-6xl">Rack &amp; Frame on your phone.</h1>
          <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-300">The League and Club apps run in your browser and can be added to your Home Screen. Choose the product you use, then install from <strong className="text-white">that app’s address</strong>—not from this marketing website.</p>

          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <div className="rounded-3xl border border-cyan-300/25 bg-cyan-300/10 p-7">
              <p className="text-xs font-black uppercase tracking-widest text-cyan-300">For league players and captains</p>
              <h2 className="mt-3 text-2xl font-black">Rack &amp; Frame League</h2>
              <p className="mt-3 text-sm leading-6 text-slate-300">Open the League app’s install page. Public fixtures are open to everyone; entering scores and other personal tools require an approved account.</p>
              <a href="https://rf-league-app.vercel.app/install" className="mt-6 inline-flex rounded-xl bg-cyan-300 px-5 py-3 font-black text-slate-950 hover:bg-cyan-200">Open League install guide ↗</a>
            </div>
            <div className="rounded-3xl border border-emerald-300/25 bg-emerald-300/10 p-7">
              <p className="text-xs font-black uppercase tracking-widest text-emerald-300">For club members</p>
              <h2 className="mt-3 text-2xl font-black">Rack &amp; Frame Club</h2>
              <p className="mt-3 text-sm leading-6 text-slate-300">Open the Club app, sign in with your member account and choose “Install the app” from its menu. This is a private member area.</p>
              <a href="https://rf-club-app.vercel.app/" className="mt-6 inline-flex rounded-xl bg-emerald-300 px-5 py-3 font-black text-slate-950 hover:bg-emerald-200">Open Club app ↗</a>
            </div>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h2 className="text-lg font-black">iPhone or iPad</h2><p className="mt-3 text-sm leading-6 text-slate-300">Open the app in Safari. Tap Share, then “Add to Home Screen” and turn on “Open as Web App” if shown.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h2 className="text-lg font-black">Android</h2><p className="mt-3 text-sm leading-6 text-slate-300">Open the app in Chrome. Use “Install app” when offered, or choose it from Chrome’s menu.</p></div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6"><h2 className="text-lg font-black">Computer</h2><p className="mt-3 text-sm leading-6 text-slate-300">Use the app in your browser, or select the install option in the address bar when your browser offers one.</p></div>
          </div>
          <div className="mt-10 rounded-2xl border border-white/10 bg-slate-900 p-6 text-sm text-slate-300">
            <p className="font-black text-white">Looking at Rack &amp; Frame for another club or league?</p>
            <p className="mt-2">The live apps above belong to the organisations currently using them. <Link href="/product/league" className="font-bold text-cyan-200 underline">Explore the public league example</Link>, <Link href="/product/club" className="font-bold text-emerald-200 underline">see the club preview</Link>, or <Link href="/product#enquire" className="font-bold text-white underline">request your own walkthrough</Link>.</p>
          </div>
        </div>
      </section>
    </ProductShowcaseShell>
  );
}
