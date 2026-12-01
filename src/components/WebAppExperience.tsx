"use client";

import { useEffect, useState } from "react";

export default function WebAppExperience() {
  const [online, setOnline] = useState(true);
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    const wentOffline = () => {
      setRecovered(false);
      setOnline(false);
    };
    const cameOnline = () => {
      setOnline(true);
      setRecovered(true);
      window.setTimeout(() => setRecovered(false), 4000);
    };
    window.addEventListener("offline", wentOffline);
    window.addEventListener("online", cameOnline);
    return () => {
      window.removeEventListener("offline", wentOffline);
      window.removeEventListener("online", cameOnline);
    };
  }, []);

  return (
    <>
      {!online ? (
        <div role="status" className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-[200] bg-amber-400 px-4 py-3 text-center text-sm font-bold text-amber-950 shadow-lg print:hidden">
          You’re offline. Keep this screen open—reconnect before submitting or approving changes.
        </div>
      ) : recovered ? (
        <div role="status" className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-[200] bg-emerald-600 px-4 py-3 text-center text-sm font-bold text-white shadow-lg print:hidden">
          You’re back online. You can continue safely.
        </div>
      ) : null}
    </>
  );
}
