"use client";

import { useEffect, useState } from "react";
import { officialDrawQueueApi, type OfficialDrawQueueItem } from "@/lib/official-draw-queue";
import { supabase } from "@/lib/supabase";

export default function useOfficialDrawQueue(enabled: boolean) {
  const [draws, setDraws] = useState<OfficialDrawQueueItem[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data } = await supabase?.auth.getSession() ?? {};
        const token = data?.session?.access_token;
        if (!token) throw new Error("Sign in to see the draw queue.");
        const response = await fetch(officialDrawQueueApi, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "The draw queue could not be loaded.");
        if (!controller.signal.aborted) setDraws(result.draws);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The draw queue could not be loaded.");
      }
    }
    void load();
    return () => controller.abort();
  }, [enabled, revision]);

  return { draws, error, refresh: () => { setError(""); setDraws(null); setRevision((value) => value + 1); } };
}
