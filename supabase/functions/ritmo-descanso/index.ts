// Ritmo · avisos de descanso e alongamento com o app fechado.
// O app manda os próximos avisos ("daqui a N segundos"); a função espera e envia por Web Push.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ORIGIN = "https://ventinjadi.github.io";
const cors = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const WINDOW = 90_000; // cada execução espera no máximo 90 s; depois passa o bastão para outra
const MAX_AHEAD = 20 * 60; // 20 min
const HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)google\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

type Config = { public_key: string; private_key: string; internal_secret: string };
type Ev = { at: number; id: string; title: string; body: string };
let cached: Config | null = null;

async function config(): Promise<Config> {
  if (cached) return cached;
  const read = () => db.from("ritmo_push_config").select("public_key,private_key,internal_secret").eq("id", 1).maybeSingle();
  let { data, error } = await read();
  if (error) throw error;
  if (!data) {
    // As chaves nascem aqui, na primeira chamada, e só o servidor consegue lê-las.
    const k = webpush.generateVAPIDKeys();
    await db.from("ritmo_push_config").upsert(
      { id: 1, public_key: k.publicKey, private_key: k.privateKey, internal_secret: crypto.randomUUID() + crypto.randomUUID() },
      { onConflict: "id", ignoreDuplicates: true },
    );
    ({ data, error } = await read());
    if (error || !data) throw error || Error("config");
  }
  return (cached = data as Config);
}

function validSub(s: any) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === "https:" && HOSTS.some((h) => h.test(u.hostname)) && typeof s.keys?.p256dh === "string" && typeof s.keys?.auth === "string";
  } catch { return false; }
}

async function send(c: Config, sub: any, ev: Ev) {
  const d = webpush.generateRequestDetails(sub, JSON.stringify(ev), {
    TTL: 45, urgency: "high",
    vapidDetails: { subject: ORIGIN + "/Ritmo/", publicKey: c.public_key, privateKey: c.private_key },
  } as any);
  const headers = { ...d.headers } as Record<string, string>;
  delete headers["Content-Length"];
  const r = await fetch(d.endpoint, { method: "POST", headers, body: d.body as any });
  await r.body?.cancel();
  if (!r.ok) console.warn("push", r.status);
  return r.status;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function work(userId: string, runId: string) {
  const c = await config(), stop = Date.now() + WINDOW;
  while (true) {
    const { data: run } = await db.from("ritmo_push_runs").select("*").eq("user_id", userId).eq("run_id", runId).maybeSingle();
    if (!run) return; // cancelado ou trocado por um descanso mais novo
    const ev: Ev | undefined = run.events[run.sent];
    if (!ev) { await db.from("ritmo_push_runs").delete().eq("user_id", userId).eq("run_id", runId); return; }
    const wait = ev.at - Date.now();
    if (wait > 0) {
      if (Date.now() + wait > stop) {
        await sleep(Math.max(0, stop - Date.now()));
        const r = await fetch(URL_ + "/functions/v1/ritmo-descanso", {
          method: "POST", headers: { "Content-Type": "application/json", "x-ritmo-interno": c.internal_secret },
          body: JSON.stringify({ action: "continue", userId, runId }),
        });
        await r.body?.cancel();
        return;
      }
      await sleep(wait);
    }
    // Marca antes de enviar: só envia se este descanso ainda for o atual.
    const { data: ok } = await db.from("ritmo_push_runs").update({ sent: run.sent + 1 })
      .eq("user_id", userId).eq("run_id", runId).eq("sent", run.sent).select("run_id");
    if (!ok?.length) return;
    if (Date.now() - ev.at > 45_000) continue;
    const status = await send(c, run.subscription, ev);
    if (status === 404 || status === 410) { await db.from("ritmo_push_runs").delete().eq("user_id", userId).eq("run_id", runId); return; }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método inválido" }, 405);
  try {
    const b = await req.json();
    if (b.action === "continue") {
      if (req.headers.get("x-ritmo-interno") !== (await config()).internal_secret) return json({ error: "Não autorizado" }, 401);
      (globalThis as any).EdgeRuntime.waitUntil(work(b.userId, b.runId));
      return json({ ok: true });
    }
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return json({ error: "Entre na sua conta." }, 401);
    if (b.action === "key") return json({ key: (await config()).public_key });
    if (b.action === "cancel") {
      const { error } = await db.from("ritmo_push_runs").delete().eq("user_id", user.id);
      if (error) throw error;
      return json({ ok: true });
    }
    if (b.action === "schedule") {
      if (!validSub(b.subscription)) return json({ error: "Aparelho inválido" }, 400);
      const now = Date.now();
      const events: Ev[] = (Array.isArray(b.events) ? b.events : []).slice(0, 30)
        .filter((e: any) => Number.isFinite(e?.in) && e.in >= 0 && e.in <= MAX_AHEAD)
        .map((e: any) => ({ at: now + e.in * 1000, id: String(e.id || "").slice(0, 60), title: String(e.title || "Ritmo").slice(0, 80), body: String(e.body || "").slice(0, 160) }))
        .sort((a: Ev, z: Ev) => a.at - z.at);
      if (!events.length) return json({ error: "Sem avisos" }, 400);
      const runId = crypto.randomUUID();
      const { error } = await db.from("ritmo_push_runs").upsert({ user_id: user.id, run_id: runId, subscription: b.subscription, events, sent: 0, updated_at: new Date().toISOString() });
      if (error) throw error;
      (globalThis as any).EdgeRuntime.waitUntil(work(user.id, runId));
      return json({ ok: true });
    }
    return json({ error: "Ação inválida" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Falha no aviso de descanso" }, 500);
  }
});
