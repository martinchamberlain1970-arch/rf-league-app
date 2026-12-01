import type { InvoiceMember, InvoicePlayer, InvoiceTeam, InvoiceCompetitionEntry, LeagueInvoiceItem } from "./league-invoice";

export type InvoiceTeamCharge = {
  teamId: string | null;
  teamName: string;
  leaguePence: number;
  teamCupPence: number;
  playerPence: number;
};

export function buildInvoiceTeamBreakdown({
  items, teams, members, players, entries,
}: {
  items: LeagueInvoiceItem[];
  teams: InvoiceTeam[];
  members: InvoiceMember[];
  players: InvoicePlayer[];
  entries: InvoiceCompetitionEntry[];
}): InvoiceTeamCharge[] {
  const buckets = new Map<string | null, InvoiceTeamCharge>(teams.map((team) => [team.id, {
    teamId: team.id, teamName: team.name, leaguePence: 0, teamCupPence: 0, playerPence: 0,
  }]));
  const unassigned = { teamId: null, teamName: "Club charges without a confirmed team", leaguePence: 0, teamCupPence: 0, playerPence: 0 };
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const playerById = new Map(players.map((player) => [player.id, player]));
  const teamsByPlayer = new Map<string, Set<string>>();
  for (const member of members) {
    if (!buckets.has(member.team_id)) continue;
    const ids = teamsByPlayer.get(member.player_id) ?? new Set<string>();
    ids.add(member.team_id);
    teamsByPlayer.set(member.player_id, ids);
  }
  const chargesFor = (teamId?: string | null) => buckets.get(teamId ?? null) ?? unassigned;

  for (const item of items) {
    if (item.kind === "league_team") {
      if (item.sourceIds.length === item.quantity && item.quantity * item.unitPence === item.totalPence) {
        for (const id of item.sourceIds) chargesFor(id).leaguePence += item.unitPence;
      } else unassigned.leaguePence += item.totalPence;
      continue;
    }

    const entry = entryById.get(item.sourceIds[0]);
    let note: { teamId?: string; teamMemberIds?: string[] } | null = null;
    try { note = JSON.parse(entry?.note ?? "null"); } catch { /* Legacy notes can contain plain text. */ }
    if (item.kind === "mick_white_team") {
      const matchingTeams = teams.filter((team) => team.name === item.detail);
      chargesFor(note?.teamId ?? (matchingTeams.length === 1 ? matchingTeams[0].id : null)).teamCupPence += item.totalPence;
      continue;
    }

    const names = item.entrantNames ?? (item.detail === "Individual entry" ? [] : item.detail.split(", "));
    if (names.length !== item.quantity || item.quantity * item.unitPence !== item.totalPence) {
      unassigned.playerPence += item.totalPence;
      continue;
    }
    const ids = new Set([entry?.player_id, ...(Array.isArray(note?.teamMemberIds) ? note.teamMemberIds : [])]);
    for (const name of names) {
      const matchingIds = [...ids].filter((id): id is string => {
        const player = id ? playerById.get(id) : undefined;
        return Boolean(id && player && (player.full_name?.trim() || player.display_name) === name);
      });
      if (matchingIds.length !== 1) {
        unassigned.playerPence += item.unitPence;
        continue;
      }
      const memberships = teamsByPlayer.get(matchingIds[0]);
      const chosenTeam = note?.teamId && memberships?.has(note.teamId)
        ? note.teamId
        : memberships?.size === 1 ? [...memberships][0] : null;
      chargesFor(chosenTeam).playerPence += item.unitPence;
    }
  }

  const rows = [...buckets.values()].sort((a, b) => a.teamName.localeCompare(b.teamName));
  if (unassigned.leaguePence || unassigned.teamCupPence || unassigned.playerPence) rows.push(unassigned);
  return rows;
}
