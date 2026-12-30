// Powiadomienia push Pompek. Klucze VAPID są już w sekretach projektu (ustawione przy badmintonie).
// { eventId } od właściciela → do kibiców; { reactionTo } od kibica → do właściciela. Treść bierzemy z bazy, nie z żądania.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const REACT: Record<string, string> = { heart: "❤️", clap: "👏", fire: "🔥", strong: "💪" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return out({ error: "vapid" }, 503);
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com", pub, priv);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: auth } = await sb.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const me = auth?.user?.id;
  if (!me) return out({ error: "unauthorized" }, 401);

  try {
    const { eventId, reactionTo } = await req.json();
    let to: string[] = [], msg: Record<string, unknown>;
    if (eventId) {
      // pushed_at zajmuje wiadomość: drugi raz nie wyjdzie. Starsze niż 3 h (telefon był bez sieci) zostają tylko na liście.
      const { data: e } = await sb.from("pompki_events").update({ pushed_at: new Date().toISOString() })
        .eq("id", eventId).eq("owner_id", me).is("pushed_at", null).gt("created_at", new Date(Date.now() - 3 * 3600e3).toISOString()).select().maybeSingle();
      if (!e) return out({ sent: 0 });
      const { data: f } = await sb.from("pompki_followers").select("follower_id").eq("owner_id", me);
      to = (f ?? []).map((x) => x.follower_id);
      msg = { title: e.title, body: e.body, data: { eventId: e.id, react: true, tag: "pompki-" + e.id } };
    } else if (reactionTo) {
      const { data: r } = await sb.from("pompki_reactions").select("kind, pompki_events(owner_id, title)").eq("event_id", reactionTo).eq("user_id", me).maybeSingle();
      const ev = r?.pompki_events as unknown as { owner_id: string; title: string } | undefined;
      if (!r || !ev) return out({ sent: 0 });
      to = [ev.owner_id];
      msg = { title: `${REACT[r.kind]} Reakcja od Twojego kibica`, body: ev.title, data: { tag: "pompki-r-" + reactionTo } };
    } else return out({ error: "bad_request" }, 400);

    if (!to.length) return out({ sent: 0 });
    const { data: subs } = await sb.from("pompki_push").select("endpoint, sub").in("user_id", to);
    let sent = 0;
    await Promise.all((subs ?? []).map(async (s) => {
      try { await webpush.sendNotification(s.sub, JSON.stringify(msg), { TTL: 6 * 3600, urgency: "high" }); sent++; }
      catch (err) { if ([404, 410].includes((err as { statusCode?: number }).statusCode ?? 0)) await sb.from("pompki_push").delete().eq("endpoint", s.endpoint); }
    }));
    return out({ sent });
  } catch (e) { return out({ error: String(e) }, 500); }
});
