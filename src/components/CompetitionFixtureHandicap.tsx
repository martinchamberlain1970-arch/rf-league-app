import { signedHandicap, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";
import { divisionOneCompetitionAdjustment, eloSuggestedHandicapAtEntryClose } from "@/lib/fixed-competition-handicaps";

export default function CompetitionFixtureHandicap({ fixture }: { fixture: KnockoutFixtureLabel }) {
  const handicap = fixture.handicap;
  if (!handicap) return null;
  const { home, away, start } = handicap;
  const averages = [home, away].flatMap((players, index) => players.length === 2 ? [
    `${index === 0 ? "Home" : "Away"} pair average ${signedHandicap((players[0].handicap + players[1].handicap) / 2)}`,
  ] : []);
  const divisionOnePlayers = [...home, ...away].filter((player) => player.divisionOne);
  if (fixture.status === "Bye" && !averages.length) return null;
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-teal-50 p-2 text-sm text-teal-950">
      <p className="font-semibold">Fixed competition handicaps · No maximum start</p>
      {divisionOnePlayers.length ? <div className="space-y-0.5">
        <p className="font-semibold">Division 1 handicap calculation (fixed at entry close)</p>
        {divisionOnePlayers.map((player) => <p key={player.name}>
          {player.name}: Elo-suggested {signedHandicap(eloSuggestedHandicapAtEntryClose(player.handicap))}
          {` + ${divisionOneCompetitionAdjustment} = ${signedHandicap(player.handicap)}`}
        </p>)}
      </div> : null}
      {averages.length ? <p>{averages.join(" · ")}</p> : null}
      {start ? <p className="font-semibold">
        {start.homeStart > 0 ? `Home receives ${start.homeStart} points per frame`
          : start.awayStart > 0 ? `Away receives ${start.awayStart} points per frame` : "Level start"}
      </p> : fixture.status !== "Bye" ? <p>The frame start is available once both sides’ fixed handicaps are confirmed.</p> : null}
    </div>
  );
}
