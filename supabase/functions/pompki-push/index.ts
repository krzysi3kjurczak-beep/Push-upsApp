// Powiadomienia push Pompek. Klucze VAPID są już w sekretach projektu (ustawione przy badmintonie).
// { eventId } od właściciela → do kibiców; { reactionTo } od kibica → do właściciela. Treść bierzemy z bazy, nie z żądania.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const REACT: Record<string, string> = { heart: "❤️", strong: "💪", yum: "😋", clap: "👏" };

// deno-lint-ignore no-explicit-any
async function push(sb: any, to: string[], msg: Record<string, unknown>) {
  const { data: subs } = await sb.from("pompki_push").select("endpoint, sub").in("user_id", to);
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s: { endpoint: string; sub: webpush.PushSubscription }) => {
    try { await webpush.sendNotification(s.sub, JSON.stringify(msg), { TTL: 3 * 3600, urgency: "high" }); sent++; }
    catch (err) { if ([404, 410].includes((err as { statusCode?: number }).statusCode ?? 0)) await sb.from("pompki_push").delete().eq("endpoint", s.endpoint); }
  }));
  return sent;
}
const plural = (n: number, a: string, b: string, c: string) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14)) ? b : c;
const pompki = (n: number) => `${n} ${plural(n, "pompka", "pompki", "pompek")}`;
const dni = (n: number) => `${n} ${plural(n, "dzień", "dni", "dni")}`;
// Kopia Core.remind z js/core.js
function remind({ slot, day, done, goal, streak }: { slot: string; day: string; done: number; goal: number; streak: number }) {
  const left = goal - done, i = Math.round(Date.parse(day) / 864e5), pick = (a: string[]) => a[i % a.length], n = Math.max(1, Math.ceil(left / 20)), ser = n === 1 ? 'Jedna seria' : `${n} ${plural(n, 'seria', 'serie', 'serii')} po ${Math.ceil(left / n)}`;
  if (slot === 'start') return { title: pick(['Dobra pora na pierwsze pompki', 'Podłoga czeka', 'Zacznij od dziesięciu', 'Pompki na dziś: jeszcze zero']),
    body: (streak > 1 ? `Masz ${dni(streak)} z rzędu, dołóż dzisiejszy. ` : pick(['Pierwsza seria jest najtrudniejsza, potem idzie samo. ', 'Minuta teraz i wieczorem będzie luźniej. ', 'Wystarczy zacząć, reszta się dokręci. '])) + `Cel na dziś: ${goal}.` };
  return { title: left <= 10 ? `Tylko ${left} do celu!` : `Do celu ${plural(left, 'została', 'zostały', 'zostało')} ${pompki(left)}`,
    body: done ? `${pick(['Jesteś już w połowie roboty, dokończ to.', 'Szkoda zostawić to tak blisko.', 'Tyle już zrobiłeś, domknij dzień.'])} ${ser} i masz ${goal}.`.replace('Jesteś już w połowie roboty', done * 2 >= goal ? 'Więcej niż połowa za Tobą' : 'Początek już masz')
      : `${streak > 1 ? `${dni(streak)} z rzędu wisi na włosku.` : pick(['Dzień jeszcze się nie skończył.', 'Jeszcze zdążysz.', 'Wieczór to też dobra pora.'])} ${ser} i cel zrobiony.` };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return out({ error: "vapid" }, 503);
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com", pub, priv);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Przypomnienia: woła je harmonogram w bazie. Bez logowania, bo baza oddaje tylko te, które są teraz do wysłania, i każde tylko raz.
  let req1: Record<string, unknown>;
  try { req1 = await req.json(); } catch (_) { return out({ error: "bad_request" }, 400); }
  if (req1.remind) {
    const { data: due, error } = await sb.rpc("pompki_claim_reminders");
    if (error) return out({ error: error.message }, 500);
    let n = 0;
    for (const d of due ?? []) n += await push(sb, [d.user_id], { ...remind(d), data: { go: "dzis", tag: "pompki-remind" } });
    return out({ sent: n });
  }
  const { data: auth } = await sb.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const me = auth?.user?.id;
  if (!me) return out({ error: "unauthorized" }, 401);

  try {
    const { eventId, reactionTo } = req1;
    let to: string[] = [], msg: Record<string, unknown>;
    if (eventId) {
      // pushed_at zajmuje wiadomość: drugi raz nie wyjdzie. Starsze niż 3 h (telefon był bez sieci) zostają tylko na liście.
      const { data: e } = await sb.from("pompki_events").update({ pushed_at: new Date().toISOString() })
        .eq("id", eventId).eq("owner_id", me).is("pushed_at", null).gt("created_at", new Date(Date.now() - 3 * 3600e3).toISOString()).select().maybeSingle();
      if (!e) return out({ sent: 0 });
      // osiągnięcie: powiadomienie dostaje też właściciel
      const own = e.kind === "ach" ? await push(sb, [me], { title: e.title.replace(/^🏅 .*? zdobywa: /u, "🏅 Zdobywasz: "), body: e.body, data: { go: "rekordy", tag: "pompki-ach" } }) : 0;
      const { data: f } = await sb.from("pompki_followers").select("follower_id").eq("owner_id", me);
      to = (f ?? []).map((x) => x.follower_id);
      msg = { title: e.title, body: e.body, data: { eventId: e.id, react: true, tag: "pompki-" + e.id } };
      if (!to.length) return out({ sent: own });
    } else if (reactionTo) {
      const { data: r } = await sb.from("pompki_reactions").select("kind, pompki_events(owner_id, title)").eq("event_id", reactionTo).eq("user_id", me).maybeSingle();
      const ev = r?.pompki_events as unknown as { owner_id: string; title: string } | undefined;
      if (!r || !ev) return out({ sent: 0 });
      to = [ev.owner_id];
      msg = { title: `${REACT[r.kind]} Reakcja od Twojego kibica`, body: ev.title, data: { tag: "pompki-r-" + reactionTo } };
    } else return out({ error: "bad_request" }, 400);

    if (!to.length) return out({ sent: 0 });
    return out({ sent: await push(sb, to, msg) });
  } catch (e) { return out({ error: String(e) }, 500); }
});
