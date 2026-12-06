import { signedHandicap, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";

export default function CompetitionFixtureHandicap({ fixture }: { fixture: KnockoutFixtureLabel }) {
  const handicap = fixture.handicap;
  if (!handicap) return null;
  const { home, away, start } = handicap;
  const averages = [home, away].flatMap((players, index) => players.length === 2 ? [
    `${index === 0 ? "Home" : "Away"} pair average ${signedHandicap((players[0].handicap + players[1].handicap) / 2)}`,
  ] : []);
  if (fixture.status === "Bye" && !averages.length) return null;
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-teal-50 p-2 text-sm text-teal-950">
      <p className="font-semibold">Fixed competition handicaps</p>
      {averages.length ? <p>{averages.join(" · ")}{start ? " · Maximum start 40" : ""}</p> : null}
      {start ? <p className="font-semibold">
        {start.homeStart > 0 ? `Home receives ${start.homeStart} points per frame`
          : start.awayStart > 0 ? `Away receives ${start.awayStart} points per frame` : "Level start"}
      </p> : fixture.status !== "Bye" ? <p>The frame start is available once both sides’ fixed handicaps are confirmed.</p> : null}
    </div>
  );
}
