import { knockoutRoundLabel } from "./knockout-draw";

type RoundDate = { dateTime?: string; label: string; shortLabel: string };
export type OfficialDrawRound = RoundDate & { name: string; matchNight?: RoundDate };

const seasonSuffix = " - 2026/2027";
// Before the draw, show the proposed bracket based on the current entry forecast.
const projectedRounds: Record<string, number> = {
  "Albery Cup (Billiards 3-Man Team)": 1,
  "Cross Cup (Doubles Scratch)": 4,
  "Fred Osbourne (Over 60s)": 3,
  "Gary Webb (Singles Scratch)": 5,
  "Hamilton Cup (Singles Billiards)": 3,
  "Handicap Doubles": 4,
  "Henry Fidge (Under 25s Scratch Singles)": 2,
  "Hodge Cup (Triples)": 3,
  "Jack Harvey (Over 50s)": 5,
  "Lee Ford (Singles Handicap)": 5,
  "Mick White Memorial Cup": 2,
};

const finals: RoundDate = {
  label: "April–May 2027 · Date and venue to be announced",
  shortLabel: "Apr–May",
};

const februaryMatchNight: RoundDate = {
  dateTime: "2027-02-04T19:30:00+00:00",
  label: "Proposed match night · Thursday 4 February 2027 at 7:30 pm",
  shortLabel: "4 Feb · 7:30 pm",
};

const deadlineDates = ["2027-04-04", "2027-03-07", "2027-02-07", "2027-01-10"];
const longDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const shortDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London", day: "numeric", month: "short",
});

export function officialDrawRoundSchedule(competitionName: string, actualRounds?: number): OfficialDrawRound[] | undefined {
  if (!competitionName.endsWith(seasonSuffix)) return;
  const cup = competitionName.slice(0, -seasonSuffix.length);
  if (!Object.hasOwn(projectedRounds, cup)) return;
  const rounds = actualRounds ?? projectedRounds[cup];

  return Array.from({ length: rounds }, (_, index) => {
    const name = knockoutRoundLabel(index + 1, rounds);
    const beforeFinal = rounds - index - 1;
    if (!beforeFinal) return { name, ...finals };
    if (cup === "Hodge Cup (Triples)" && beforeFinal === 2) return { name, ...februaryMatchNight };
    const matchNight = cup === "Mick White Memorial Cup" && beforeFinal === 1 && rounds === 2
      ? februaryMatchNight : undefined;
    const dateTime = deadlineDates[beforeFinal - 1];
    if (!dateTime) return { name, label: "Deadline to be announced", shortLabel: "TBA" };
    const date = new Date(dateTime);
    return {
      name, dateTime, matchNight,
      label: `Play and submit by ${longDate.format(date)}`,
      shortLabel: `By ${shortDate.format(date)}`,
    };
  });
}
