import { useState, type CSSProperties } from "react";
import { knockoutLadder, knockoutRoundLabel } from "@/lib/knockout-draw";
import type { OfficialDrawRound } from "@/lib/official-draw-schedule";
import styles from "./LeeFordBroadcast.module.css";

export default function DrawBracket({ entrants, schedule }: { entrants: readonly string[]; schedule?: readonly OfficialDrawRound[] }) {
  const [selectedNumber, setSelectedNumber] = useState(0);
  const rounds = knockoutLadder(entrants);
  const selected = rounds.flat().find(({ number }) => number === selectedNumber);
  const columns = rounds.length;
  const columnWidth = 100 / columns;
  const openingSlots = rounds[0].length;
  const matchStyle = { "--match-height": Math.min(24, 90 / openingSlots) } as CSSProperties;

  return (
    <section aria-label="Whole competition bracket" className={styles.bracket} style={matchStyle}>
      <div className={styles.bracketHeadings} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {rounds.map((_, index) => {
          const date = schedule?.[index];
          return (
            <div key={index}>
              <h2>{knockoutRoundLabel(index + 1, columns)}</h2>
              {date ? <p className={styles.bracketDate} title={date.label}>
                {date.dateTime ? <time dateTime={date.dateTime} aria-label={date.label}>{date.shortLabel}</time> : date.shortLabel}
                {date.matchNight ? <><br /><time dateTime={date.matchNight.dateTime} aria-label={date.matchNight.label}>{date.matchNight.shortLabel}</time></> : null}
              </p> : null}
            </div>
          );
        })}
      </div>
      <div className={styles.bracketMatches}>
        {rounds.map((ties, round) => (
          <ol key={round} aria-label={knockoutRoundLabel(round + 1, columns)}>
            {ties.map(({ number, home, away }, index) => {
              const x = columnWidth * round;
              const y = 100 * (index + 0.5) / ties.length;
              const feederY = 25 / ties.length;
              return (
                <li key={number}>
                  {round > 0 ? (
                    <div aria-hidden="true" className={styles.bracketLines}
                      style={{ left: `${x - columnWidth * 0.11}%`, width: `${columnWidth * 0.22}%`, top: `${y - feederY}%`, height: `${2 * feederY}%` }}>
                      <span />
                    </div>
                  ) : null}
                  <button type="button" className={styles.bracketMatch} aria-pressed={number === selectedNumber}
                    onClick={() => setSelectedNumber(number)} style={{ left: `${x + columnWidth * 0.11}%`, width: `${columnWidth * 0.78}%`, top: `${y}%` }}>
                    <small>Match {number}</small>
                    <strong title={home}>{home}</strong>
                    <span title={away ?? "Bye"}>{away ?? "Bye"}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        ))}
      </div>
      <div className={styles.bracketDetails}>
        <label>
          <span className="sr-only">Choose a match</span>
          <select value={selectedNumber} onChange={(event) => setSelectedNumber(Number(event.target.value))}>
            <option value={0}>Choose a match</option>
            {rounds.map((ties, round) => (
              <optgroup key={round} label={knockoutRoundLabel(round + 1, columns)}>
                {ties.map(({ number }) => <option key={number} value={number}>Match {number}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <div className={styles.bracketNames} aria-live="polite">
          {selected ? (
            <>
              <strong>{selected.home}</strong>
              {selected.away === null ? <span>Bye</span> : <><span>vs</span><strong>{selected.away}</strong></>}
            </>
          ) : <p>Tap a match to see the full names.</p>}
        </div>
      </div>
    </section>
  );
}
