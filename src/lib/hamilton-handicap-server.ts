import { usesHamiltonEloTargets } from "@/lib/public-competition-entry";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hamiltonTargets } from "@/lib/hamilton-handicap";
import { knockoutSize } from "@/lib/knockout-draw";

export async function hamiltonTargetsForMatch(client: SupabaseClient, match: {
  competition_id: string; round_no: number | null; player1_id: string | null; player2_id: string | null;
}, name: string) {
  if (!usesHamiltonEloTargets(name)) return null;
  const { competition_id, player1_id, player2_id } = match;
  if (!player1_id || !player2_id) return null;
  const [draw, handicaps] = await Promise.all([
    client.from("official_draw_broadcasts").select("roster").eq("competition_id", competition_id)
      .not("published_at", "is", null).maybeSingle(),
    client.from("competition_fixed_handicaps").select("player_id,handicap").eq("competition_id", competition_id)
      .in("player_id", [player1_id, player2_id]),
  ]);
  if (draw.error || handicaps.error) throw draw.error ?? handicaps.error;
  const byPlayer = new Map(handicaps.data.map(({ player_id, handicap }) => [player_id, handicap as number]));
  const home = byPlayer.get(player1_id), away = byPlayer.get(player2_id);
  if (!Array.isArray(draw.data?.roster) || home === undefined || away === undefined) return null;
  return { ...hamiltonTargets(match.round_no ?? 1, knockoutSize(draw.data.roster.length).rounds, home, away), homeHandicap: home, awayHandicap: away };
}
