export default function ScorecardDraftNotice({ status }: { status: "empty" | "restored" | "saved" | "unavailable" }) {
  return (
    <aside className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Keep this scorecard open while you play</p>
      <p className="mt-1">Drafts stay in this browser on this device. If the tab closes, reopen the same fixture here. Scores are only sent when you submit the result.</p>
      <p role="status" className="mt-1 font-semibold">
        {status === "restored" ? "Draft restored. Check the scores before continuing."
          : status === "saved" ? "Draft saved on this device."
          : status === "unavailable" ? "This browser couldn't save the draft. Closing or refreshing could lose your scores."
          : null}
      </p>
    </aside>
  );
}
