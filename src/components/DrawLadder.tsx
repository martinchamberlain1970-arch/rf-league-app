import { useState, useSyncExternalStore } from "react";
import { knockoutLadder, knockoutRoundLabel } from "@/lib/knockout-draw";
import type { OfficialDrawRound } from "@/lib/official-draw-schedule";
import styles from "./LeeFordBroadcast.module.css";

const compactLayout = "(max-width: 570px), (max-height: 470px)";

function subscribeLayout(update: () => void) {
  const media = window.matchMedia(compactLayout);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

const useCompactLayout = () => useSyncExternalStore(subscribeLayout, () => window.matchMedia(compactLayout).matches, () => false);

export default function DrawLadder({ entrants, schedule }: { entrants: readonly string[]; schedule?: readonly OfficialDrawRound[] }) {
  const rounds = knockoutLadder(entrants);
  const [round, setRound] = useState(0);
  const [matchOffset, setMatchOffset] = useState(0);
  const tiesPerPage = useCompactLayout() ? 2 : 4;
  const page = Math.floor(matchOffset / tiesPerPage);
  const matches = rounds[round];
  const pages = Math.ceil(matches.length / tiesPerPage);
  const label = knockoutRoundLabel(round + 1, rounds.length);
  const date = schedule?.[round];
  const first = page * tiesPerPage;
  const visible = matches.slice(first, first + tiesPerPage);

  return (
    <section className={styles.ladder} aria-labelledby="ladder-title">
      <div className={styles.ladderHeading}>
        <h2 id="ladder-title">Round-by-round ladder</h2>
        <label>
          <span className="sr-only">Choose round</span>
          <select value={round} onChange={(event) => { setRound(Number(event.target.value)); setMatchOffset(0); }}>
            {rounds.map((_, index) => <option key={index} value={index}>{knockoutRoundLabel(index + 1, rounds.length)}</option>)}
          </select>
        </label>
      </div>
      {date ? (
        <p className={styles.ladderDate}>
          <strong>{label}</strong> · {date.dateTime ? <time dateTime={date.dateTime}>{date.label}</time> : date.label}
          {date.matchNight ? <><br /><time dateTime={date.matchNight.dateTime}>{date.matchNight.label}</time></> : null}
        </p>
      ) : null}
      <ol className={styles.pairings} aria-label={label} start={visible[0].number}>
        {visible.map(({ number, home, away }) => (
          <li key={number}>
            <p>Match {number}</p>
            <div>
              <strong>{home}</strong>
              {away === null ? <span className={styles.bye}>Bye</span> : <><span>vs</span><strong>{away}</strong></>}
            </div>
          </li>
        ))}
      </ol>
      {pages > 1 ? (
        <nav className={styles.pager} aria-label="Matches in this round">
          <button type="button" disabled={page === 0} onClick={() => setMatchOffset(first - tiesPerPage)}>Previous</button>
          <span aria-live="polite">{first + 1}–{first + visible.length} of {matches.length}</span>
          <button type="button" disabled={page + 1 === pages} onClick={() => setMatchOffset(first + tiesPerPage)}>Next</button>
        </nav>
      ) : null}
    </section>
  );
}
