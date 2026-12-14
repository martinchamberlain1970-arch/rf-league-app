import Image from "next/image";
import Link from "next/link";

export default function ProductShowcaseShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#07101f] text-white">
      <header className="border-b border-white/10 bg-[#07101f]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/product" aria-label="Rack & Frame home">
            <Image src="/brand/rack-and-frame-wordmark-light.svg" alt="Rack & Frame" width={260} height={52} className="h-10 w-auto sm:h-12" priority />
          </Link>
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-bold text-slate-300" aria-label="Product navigation">
            <Link href="/product/league" className="hover:text-cyan-200">League example</Link>
            <Link href="/product/club" className="hover:text-emerald-200">Club example</Link>
            <Link href="/product/install" className="hover:text-white">Use the web app</Link>
            <Link href="/product#enquire" className="rounded-xl bg-cyan-300 px-4 py-2 font-black text-slate-950 hover:bg-cyan-200">Book a walkthrough</Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-t border-white/10 px-4 py-8 text-sm text-slate-400 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <p>Rack &amp; Frame · Club and league management for cue sports.</p>
          <div className="flex flex-wrap gap-5">
            <Link href="/product" className="hover:text-white">Home</Link>
            <Link href="/product#enquire" className="hover:text-white">Enquiries</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
