import type { SupabaseClient } from "@supabase/supabase-js";
import { knockoutSize } from "@/lib/knockout-draw";
import { officialDrawRoundSchedule } from "@/lib/official-draw-schedule";

// A draw can have playable early rounds before any later-round matches have
// been inserted. Use the published roster, just as the public fixture page does.
export async function publishedCompetitionRoundSchedule(
  client: SupabaseClient,
  competitionId: string,
  competitionName: string,
) {
  const { data, error } = await client.from("official_draw_broadcasts")
    .select("roster")
    .eq("competition_id", competitionId)
    .not("published_at", "is", null)
    .maybeSingle();
  if (error) throw error;
  const rounds = Array.isArray(data?.roster) ? knockoutSize(data.roster.length).rounds : 0;
  return officialDrawRoundSchedule(competitionName, rounds || undefined);
}
