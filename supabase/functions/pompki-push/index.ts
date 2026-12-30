// Powiadomienia push Pompek. Klucze VAPID są już w sekretach projektu (ustawione przy badmintonie).
// Woła ją baza: { remind } z harmonogramu i { notes } po każdym nowym wierszu w pompki_notes.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const out = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Msg = { to: string; msg: Record<string, unknown> };
/** Wysyła wszystkie wiadomości naraz: adresy telefonów czyta z bazy jednym zapytaniem. Zwraca, ile telefonów dostało każdą z nich. */
// deno-lint-ignore no-explicit-any
async function push(sb: any, list: Msg[]): Promise<number[]> {
  if (!list.length) return [];
  const { data } = await sb.from("pompki_push").select("endpoint, user_id, sub").in("user_id", [...new Set(list.map((m) => m.to))]);
  const subs = (data ?? []) as { endpoint: string; user_id: string; sub: webpush.PushSubscription }[], dead = new Set<string>();
  const sent = await Promise.all(list.map(async ({ to, msg }) => (await Promise.all(subs.filter((s) => s.user_id === to).map(async (s) => {
    try { await webpush.sendNotification(s.sub, JSON.stringify(msg), { TTL: 3 * 3600, urgency: "high" }); return 1; }
    catch (err) { if ([404, 410].includes((err as { statusCode?: number }).statusCode ?? 0)) dead.add(s.endpoint); return 0; }
  }))).reduce((a: number, b: number) => a + b, 0)));
  if (dead.size) await sb.from("pompki_push").delete().in("endpoint", [...dead]);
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
type Note = { id: string; user_id: string; kind: string; title: string; body: string; go: string; event_id: string | null };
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
    const list = (due ?? []).map((d: Parameters<typeof remind>[0] & { user_id: string }) => ({ to: d.user_id, m: remind(d) }));
    const sent = await push(sb, list.map(({ to, m }: { to: string; m: Record<string, string> }) => ({ to, msg: { ...m, data: { go: "dzis", tag: "pompki-remind" } } })));
    const rows = list.filter((_: unknown, i: number) => sent[i]).map(({ to, m }: { to: string; m: Record<string, string> }) => ({ user_id: to, kind: "remind", ...m, go: "dzis", pushed_at: new Date().toISOString() }));
    if (rows.length) await sb.from("pompki_notes").insert(rows);
    return out({ sent: rows.length });
  }
  if (req1.notes) { // wszystko z centrum powiadomień: treść z bazy, każda wiadomość raz
    const { data: notes, error } = await sb.rpc("pompki_claim_notes");
    if (error) return out({ error: error.message }, 500);
    const sent = await push(sb, (notes ?? []).map((n: Note) => ({ to: n.user_id, msg: { title: n.title, body: n.body, data: {
      noteId: n.id, eventId: n.event_id, go: n.go, react: !!n.event_id && n.kind !== "react",
      tag: n.kind === "react" ? "pompki-r-" + n.event_id : n.go === "rekordy" ? "pompki-ach" : "pompki-" + n.id } } })));
    return out({ sent: sent.reduce((a, b) => a + b, 0) });
  }
  return out({ sent: 0 });
});
