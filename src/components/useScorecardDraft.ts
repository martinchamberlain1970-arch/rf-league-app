"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const lifetimeMs = 7 * 24 * 60 * 60 * 1_000;
type DraftStatus = "empty" | "restored" | "saved" | "unavailable";
type Draft<T> = { savedAt: number; value: T };

export default function useScorecardDraft<T>(defaults: T) {
  const [value, setValue] = useState(defaults);
  const [status, setStatus] = useState<DraftStatus>("empty");
  const current = useRef(defaults);
  const storageKey = useRef<string | null>(null);

  const openDraft = useCallback((key: string | null, initial: T) => {
    storageKey.current = key ? `rack-frame:scorecard-draft:v1:${key}` : null;
    let restored = initial;
    let nextStatus: DraftStatus = "empty";
    try {
      const item = storageKey.current ? window.localStorage.getItem(storageKey.current) : null;
      if (item) {
        const entry = JSON.parse(item) as Draft<T>;
        if (entry?.value && Date.now() - entry.savedAt < lifetimeMs) {
          restored = entry.value;
          nextStatus = "restored";
        } else if (storageKey.current) {
          window.localStorage.removeItem(storageKey.current);
        }
      }
    } catch {
      nextStatus = "unavailable";
    }
    current.current = restored;
    setValue(restored);
    setStatus(nextStatus);
  }, []);

  function updateDraft(update: (previous: T) => T) {
    const next = update(current.current);
    current.current = next;
    setValue(next);
    if (!storageKey.current) return;
    try {
      const entry: Draft<T> = { savedAt: Date.now(), value: next };
      window.localStorage.setItem(storageKey.current, JSON.stringify(entry));
      setStatus("saved");
    } catch {
      setStatus("unavailable");
    }
  }

  function clearDraft() {
    try {
      if (storageKey.current) window.localStorage.removeItem(storageKey.current);
    } catch {
      // A blocked browser cannot retain a new draft.
    }
    storageKey.current = null;
    setStatus("empty");
  }

  useEffect(() => {
    if (status !== "unavailable") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  return { value, status, openDraft, updateDraft, clearDraft };
}
