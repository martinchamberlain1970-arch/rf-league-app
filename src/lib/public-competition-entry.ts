export type PublicCompetition = { id: string; name: string; match_mode: string; signup_deadline?: string | null };
export type PublicCompetitionPlayer = {
  id: string;
  name: string;
  ageEligibility: Record<string, "eligible" | "ineligible">;
};

export type PublicCompetitionPartner = { id: string; name: string; teamNames: string[] };

export type PublicCompetitionEntry = { entryId: string; playerIds: string[]; entrantDateOfBirth: string };
export type PublicCompetitionSelection = { competitionId: string; decision: "pending" | "enter" | "no_entry"; entries: PublicCompetitionEntry[] };

export function selectedPlayerCounts(entries: readonly PublicCompetitionEntry[]) {
  const counts = new Map<string, number>();
  for (const { playerIds } of entries) {
    for (const id of playerIds) {
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

export const maySelectCompetitionPlayer = (
  playerId: string,
  currentPlayerId: string,
  counts: ReadonlyMap<string, number>,
) => playerId === currentPlayerId || !counts.has(playerId);

export const isHodgeCompetitionName = (name: string) => /^Hodge Cup \(Triples\)(?: - |$)/i.test(name);
export const isAlberyCompetitionName = (name: string) => /^Albery Cup \(Billiards 3-Man Team\)(?: - |$)/i.test(name);
export const isHamiltonCompetitionName = (name: string) =>
  /^Hamilton Cup \((?:Singles Billiards|Billiards Singles)\)(?: - |$)/i.test(name);

export const usesHamiltonEloTargets = (name: string) => isHamiltonCompetitionName(name) && name.endsWith(" - 2026/2027");
export const hamiltonEloTargetBases = { early: 150, late: 250 } as const;

export const isMickWhiteCompetitionName = (name: string) => /^Mick White\b/i.test(name);
export const isDivisionOneSeason = (name: string) => /\b(?:division\s+(?:1|one)|first division)\b/i.test(name);
export const mickWhiteFormat = "Four singles and one doubles · off scratch";
export const mickWhiteScoring =
  "Use the normal Division One match-night scoring. Record all five frames off scratch and award one point per frame won. The team with more frame wins goes through.";

export function competitionEntryTeamName(note: string | null, teamNames?: ReadonlyMap<string, string>) {
  try {
    const { teamId, teamName }: { teamId?: unknown; teamName?: unknown } = JSON.parse(note ?? "{}") ?? {};
    const registeredName = typeof teamId === "string" ? teamNames?.get(teamId) : undefined;
    return registeredName || (typeof teamName === "string" ? teamName.trim() : "") || "League team";
  } catch {
    return "League team";
  }
}

type CompetitionFormatFields = { name: string; match_mode?: string; sport_type?: string };

export const entrantsRequired = (competition: CompetitionFormatFields) =>
  isHodgeCompetitionName(competition.name) || isAlberyCompetitionName(competition.name) ? 3 : competition.match_mode === "doubles" ? 2 : 1;

export function competitionEntryFormat(competition: CompetitionFormatFields) {
  const { name, sport_type } = competition;
  const entrants = entrantsRequired(competition);
  const sport = isAlberyCompetitionName(name) || isHamiltonCompetitionName(name) || sport_type === "billiards"
    ? "Billiards"
    : "Snooker";
  const mode = isMickWhiteCompetitionName(name) ? "League team" : entrants === 3 ? "Three-player team" : entrants === 2 ? "Doubles" : "Singles";
  return { sport, mode };
}

export function specialCompetitionScoring(name: string, stage?: "early" | "late") {
  if (isMickWhiteCompetitionName(name)) return mickWhiteFormat;
  if (isHodgeCompetitionName(name)) return "First to 5 points · 6 singles frames and 3 aggregate points";
  if (isAlberyCompetitionName(name)) return "Race to 300 · cumulative legs to 100, 200 and 300";
  if (usesHamiltonEloTargets(name)) {
    const early = `${hamiltonEloTargetBases.early} points plus handicap`;
    const late = `${hamiltonEloTargetBases.late} points plus handicap`;
    return stage === "early" ? early : stage === "late" ? late
      : `${early} through the quarter-finals · ${late} in the semi-finals and final`;
  }
  if (isHamiltonCompetitionName(name)) {
    if (stage === "early") return "200 up plus handicap";
    if (stage === "late") return "400 up plus twice the handicap";
    return "200 up plus handicap · 400 up plus twice the handicap in the semi-finals and final";
  }
  return null;
}

export type CompetitionAgeRule = { minimum: number | null; maximum: number | null };

export const competitionAgeRule = (name: string): CompetitionAgeRule => {
  const lower = name.toLowerCase();
  if (lower.includes("over 60")) return { minimum: 60, maximum: null };
  if (lower.includes("over 50")) return { minimum: 50, maximum: null };
  if (lower.includes("under 25") || lower.includes("henry fidge")) return { minimum: null, maximum: 24 };
  return { minimum: null, maximum: null };
};

export const minimumAge = (name: string) => competitionAgeRule(name).minimum;
export const maximumAge = (name: string) => competitionAgeRule(name).maximum;

export const ageFromDob = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const dob = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(dob.getTime()) || dob.toISOString().slice(0, 10) !== value) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  if (now.getUTCMonth() < dob.getUTCMonth() || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age >= 0 ? age : null;
};

export const meetsCompetitionAgeRule = (age: number, { minimum, maximum }: CompetitionAgeRule) =>
  (minimum === null || age >= minimum) && (maximum === null || age <= maximum);

export function validatePublicSelections(
  selections: PublicCompetitionSelection[],
  competitions: PublicCompetition[],
  teamPlayerIds: ReadonlySet<string>,
  clubPlayerIds: ReadonlySet<string>,
  final: boolean,
  registeredDobs: ReadonlyMap<string, string>,
) {
  const byId = new Map(selections.map((selection) => [selection.competitionId, selection]));
  if (byId.size !== selections.length) return "Each competition must appear only once on the form.";
  for (const competition of competitions) {
    const selection = byId.get(competition.id);
    if (!selection || selection.decision === "pending") {
      if (final) return `Complete ${competition.name} or choose No entry.`;
      continue;
    }
    if (selection.decision === "no_entry") continue;
    if (isMickWhiteCompetitionName(competition.name)) {
      if (selection.decision !== "enter" || selection.entries.length) return "Enter the registered team for the Mick White Cup.";
      continue;
    }
    if (!selection.entries.length) return `Add an entry for ${competition.name}.`;
    const used = new Set<string>();
    for (const entry of selection.entries) {
      const selected = entry.playerIds;
      const required = entrantsRequired(competition);
      if (selected.length !== required || selected.some((id) => !id)) return `${competition.name} needs ${required} player${required === 1 ? "" : "s"} per entry.`;
      if (new Set(selected).size !== selected.length || selected.some((id) => used.has(id))) return `A player is repeated in ${competition.name}.`;
      if (!teamPlayerIds.has(selected[0])) return `Choose the first player in ${competition.name} from the selected team.`;
      if (selected.slice(1).some((id) => !clubPlayerIds.has(id))) return `Choose partners in ${competition.name} from the same club.`;
      selected.forEach((id) => used.add(id));
      const { minimum: min, maximum: max } = competitionAgeRule(competition.name);
      if (min !== null || max !== null) {
        const age = ageFromDob(registeredDobs.get(selected[0]) ?? entry.entrantDateOfBirth);
        if (age === null) return `Enter a valid date of birth for ${competition.name}.`;
        if (min !== null && age < min) return `An entrant in ${competition.name} is under the minimum age of ${min}.`;
        if (max !== null && age > max) return `An entrant in ${competition.name} must be under 25.`;
      }
    }
  }
  return null;
}

export type PublicCompetitionReceipt = {
  teamName: string;
  submittedAt: string | null;
  competitions: Array<{
    name: string;
    groups: string[][];
  }>;
};

export function competitionEntryReceipt(
  teamName: string,
  submittedAt: string | null,
  selections: PublicCompetitionSelection[],
  competitionNames: ReadonlyMap<string, string>,
  playerNames: ReadonlyMap<string, string>,
): PublicCompetitionReceipt {
  return {
    teamName,
    submittedAt,
    competitions: selections
      .filter(({ decision }) => decision === "enter" || decision === "no_entry")
      .map(({ competitionId, decision, entries }) => ({
        name: competitionNames.get(competitionId) ?? "Competition details unavailable",
        groups: decision === "enter"
          ? isMickWhiteCompetitionName(competitionNames.get(competitionId) ?? "") ? [[teamName]] : entries.map(({ playerIds }) => playerIds.map((id) => playerNames.get(id) ?? "Player name unavailable"))
          : [],
      })),
  };
}

export function groupTeamCompetitionEntries<T extends {
  id: string;
  requester_user_id: string | null;
  note: string | null;
}>(entries: readonly T[]) {
  const groups = new Map<string, { id: string; teamId: string; entries: T[] }>();
  const individual: T[] = [];
  for (const entry of entries) {
    let form = null;
    if (entry.requester_user_id === null && entry.note) {
      try { form = JSON.parse(entry.note); } catch { /* Older entries can have a plain-text note. */ }
    }
    if (form?.source !== "public_team_competition_form" ||
        typeof form.teamId !== "string" || !form.teamId ||
        typeof form.draftToken !== "string" || !/^[a-f0-9]{48}$/i.test(form.draftToken)) {
      individual.push(entry);
      continue;
    }
    const key = `${form.teamId}:${form.draftToken}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { id: entry.id, teamId: form.teamId, entries: [entry] });
  }
  return { forms: [...groups.values()], individual };
}
