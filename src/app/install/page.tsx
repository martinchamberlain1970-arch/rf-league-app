"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export default function InstallPage() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [marketingHost, setMarketingHost] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const isMarketingHost = ["rackandframe.app", "www.rackandframe.app"].includes(window.location.hostname);
    setMarketingHost(isMarketingHost);
    setInstalled(window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    const onPrompt = (event: Event) => {
      event.preventDefault();
      if (!isMarketingHost) setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
      setMessage("The League app has been added to this device.");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    setMessage(choice.outcome === "accepted" ? "Installation started. Look for the Rack & Frame League icon." : "You can install later using your browser menu.");
    setPrompt(null);
  };

  return (
    <main className="min-h-screen bg-slate-100 p-4 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <section className="rounded-3xl bg-gradient-to-br from-slate-950 via-[#0b2d39] to-teal-800 p-6 text-white shadow-xl sm:p-8">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-200">Rack &amp; Frame League</p>
          <h1 className="mt-3 text-3xl font-black sm:text-4xl">Add the web app to your phone</h1>
          <p className="mt-3 max-w-xl leading-7 text-slate-200">Keep fixtures, results, standings and your match-night tools one tap away. You do not need an app-store download.</p>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <Image src="/icons/rack-frame-icon-192-v2.png" width={88} height={88} alt="Rack & Frame League icon" className="h-22 w-22 rounded-2xl" priority />
          {marketingHost ? (
            <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
              <p className="font-bold">Install from the League app address</p>
              <p className="mt-1 text-sm">This marketing website is not the League app. Open the link below first so your Home Screen icon leads to the right place.</p>
              <a href="https://rf-league-app.vercel.app/install" className="mt-4 inline-flex rounded-xl bg-teal-700 px-5 py-3 text-sm font-bold text-white">Open the League app install page ↗</a>
            </div>
          ) : installed ? (
            <p role="status" className="mt-5 rounded-2xl bg-emerald-50 p-4 font-bold text-emerald-900">The League app is already installed on this device.</p>
          ) : prompt ? (
            <button type="button" onClick={() => void install()} className="mt-5 rounded-xl bg-teal-700 px-5 py-3 font-bold text-white hover:bg-teal-800">Install League app</button>
          ) : (
            <p className="mt-5 text-sm text-slate-600">If your browser does not show an install button, follow the steps below.</p>
          )}
          {message ? <p role="status" className="mt-3 text-sm font-medium text-teal-800">{message}</p> : null}
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-lg font-black text-slate-950">iPhone or iPad</h2><p className="mt-2 text-sm leading-6 text-slate-700">Open this page in Safari, tap Share, then “Add to Home Screen”. Turn on “Open as Web App” if shown, then tap Add.</p></div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-lg font-black text-slate-950">Android or computer</h2><p className="mt-2 text-sm leading-6 text-slate-700">Open this page in Chrome and choose “Install app” from the browser menu or address bar. The button above may also appear on supported devices.</p></div>
        </section>

        <section className="rounded-2xl border border-sky-200 bg-sky-50 p-5 text-sm leading-6 text-sky-950">
          <p><strong>Need to sign in?</strong> Installing does not create an account. Public league pages remain available without sign-in; player, captain and officer actions still need the correct league access.</p>
          <div className="mt-4 flex flex-wrap gap-4 font-bold"><Link href="/auth/sign-in" className="underline">Sign in</Link><Link href="/league-hub" className="underline">Public league hub</Link><Link href="/dashboard" className="underline">Back to app</Link></div>
        </section>
      </div>
    </main>
  );
}
