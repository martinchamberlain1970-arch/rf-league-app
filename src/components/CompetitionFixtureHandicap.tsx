import { signedHandicap, type KnockoutFixtureLabel } from "@/lib/knockout-fixtures";

export default function CompetitionFixtureHandicap({ fixture }: { fixture: KnockoutFixtureLabel }) {
  if (fixture.billiardsTargets !== undefined && fixture.status !== "Bye") {
    return <p className="mt-2 rounded-lg bg-teal-50 p-2 text-sm font-semibold text-teal-950">
      {fixture.billiardsTargets
        ? `Billiards targets · Home ${fixture.billiardsTargets.home} · Away ${fixture.billiardsTargets.away}`
        : "Billiards points targets to be confirmed"}
    </p>;
  }
  const handicap = fixture.handicap;
  if (!handicap) return null;
  const { home, away, start } = handicap;
  const side = (players: typeof home, average?: number) => {
    const labels = players.map(({ name, handicap }) => `${name} (${signedHandicap(handicap)})`).join(" & ");
    return players.length === 2 && average !== undefined ? `${labels} · pair average ${signedHandicap(average)}` : labels;
  };
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-teal-50 p-2 text-sm text-teal-950">
      <p className="font-semibold">Fixed competition handicaps</p>
      {home.length ? <p>Home · {side(home, start?.homeHandicap)}</p> : null}
      {away.length ? <p>Away · {side(away, start?.awayHandicap)}</p> : null}
      {start ? <p className="font-semibold">
        {start.homeStart > 0 ? `Home receives ${start.homeStart} points per frame`
          : start.awayStart > 0 ? `Away receives ${start.awayStart} points per frame` : "Level start"}
      </p> : fixture.status !== "Bye" ? <p>The frame start is available once both sides’ fixed handicaps are confirmed.</p> : null}
    </div>
  );
}
