import { createClient } from "@supabase/supabase-js";
import { requireLeagueManager } from "./server-role";

export async function authorizeLeagueInvoice(request: Request, requireManager = true) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) throw new Error("SERVER_NOT_CONFIGURED");
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("UNAUTHORIZED");
  const authClient = createClient(url, anonKey);
  const auth = await authClient.auth.getUser(token);
  if (auth.error || !auth.data.user) throw new Error("UNAUTHORIZED");
  const adminClient = createClient(url, serviceRoleKey);
  if (requireManager) await requireLeagueManager(adminClient, auth.data.user);
  return { adminClient, user: auth.data.user };
}
