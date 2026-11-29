import type { CSSProperties } from "react";
import { knockoutLadder, knockoutRoundLabel } from "@/lib/knockout-draw";
import styles from "./LeeFordBroadcast.module.css";

export default function DrawBracket({ entrants }: { entrants: readonly string[] }) {
  const rounds = knockoutLadder(entrants);
  const columns = rounds.length;
  const columnWidth = 100 / columns;
  const openingSlots = rounds[0].length;
  const matchStyle = { "--match-height": Math.min(24, 90 / openingSlots) } as CSSProperties;

  return (
    <section aria-label="Whole competition bracket" className={styles.bracket} style={matchStyle}>
      <div className={styles.bracketHeadings} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {rounds.map((_, index) => <h2 key={index}>{knockoutRoundLabel(index + 1, columns)}</h2>)}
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
                  <div className={styles.bracketMatch} style={{ left: `${x + columnWidth * 0.11}%`, width: `${columnWidth * 0.78}%`, top: `${y}%` }}>
                    <small>Match {number}</small>
                    <strong title={home}>{home}</strong>
                    <span title={away ?? "Bye"}>{away ?? "Bye"}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        ))}
      </div>
    </section>
  );
}
