/**
 * silvio-orchestratore — MP-SILVIO-02 (esecuzione) · il cervello operativo
 *
 * Cascata intento→piano→esecuzione a basso costo:
 *   gradino 0 deterministico (gratis) → 1 Haiku (piano JSON) → 2 Sonnet (solo se serve)
 * Il modello produce SOLO un PIANO di azioni del REGISTRO (MP-SILVIO-01); il codice:
 *   - valida il piano sul registro (azioni ignote → rifiutate)
 *   - applica i permessi via silvio_puo_eseguire (regola ferrea inclusa)
 *   - esegue le 'autonoma' (dispatcher conservativo) · mette le 'conferma' in CODA (MP-06)
 *   - traccia TUTTO in silvio_audit (append-only)
 * Sicurezza: trigger/playbook (senza utente) → tutto in coda, mai auto-eseguito.
 * Auth: Bearer utente (origine 'richiesta') · service role / x-cron-secret (trigger/playbook).
 */

// deno-lint-ignore-file no-explicit-any

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import {
  validaPiano, matchDeterministico, serveSonnet, stimaCostoToken, type Piano,
} from "../_shared/silvio-orchestratore-logic.ts";
import { chargeDirectAiCall } from "../_shared/directAiLedger.ts";
import { claudeMessages, hasClaudeProvider } from "../_shared/claudeProxy.ts";

// Costo reale USD per modello (listino 2026), per registrare nel ledger
// centrale ai_call_ledger oltre al budget Silvio già contato (silvio_budget_consuma).
const MODEL_COST_USD: Record<string, { in: number; out: number; tier: string }> = {
  "claude-haiku-4-5": { in: 1.0, out: 5.0, tier: "t3_balanced" },
  "claude-sonnet-4-5": { in: 3.0, out: 15.0, tier: "t4_premium" },
};

// Registra una chiamata Anthropic nel ledger centrale (best-effort: un errore
// di charge non deve negare il risultato già prodotto).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ledgerCharge(supa: any, companyId: string, userId: string | null, model: string, tokenIn: number, tokenOut: number) {
  const c = MODEL_COST_USD[model];
  if (!c || !companyId) return;
  try {
    await chargeDirectAiCall({
      supabase: supa,
      idempotencyKey: `silvio-orch:${crypto.randomUUID()}`,
      companyId,
      userId,
      taskKey: "silvio_orchestratore",
      tierKey: c.tier,
      modelUsed: model,
      personaKey: "silvio",
      tokensIn: tokenIn,
      tokensOut: tokenOut,
      costRealUsd: (tokenIn / 1_000_000) * c.in + (tokenOut / 1_000_000) * c.out,
    });
  } catch (e) {
    console.warn("[silvio-orchestratore] ledger charge skipped:", e instanceof Error ? e.message : String(e));
  }
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || SERVICE_ROLE;
const CRON_SECRET = Deno.env.get("PROACTIVE_CRON_SECRET") || "";
const HAIKU = "claude-haiku-4-5";
const SONNET = "claude-sonnet-4-5";

// gradino 0: comandi diretti → azione del registro
const COMANDI: Record<string, string> = {
  "crea la bozza di questa fattura": "crea_bozza_fattura_passiva",
  "registra la fattura": "crea_bozza_fattura_passiva",
  "apri opportunità": "apri_opportunita_preventivo",
  "apri un'opportunità": "apri_opportunita_preventivo",
  "aggiungi la scadenza": "aggiungi_scadenza_previsionale",
  "rispondi con ai": "genera_bozza_risposta",
  "genera una risposta": "genera_bozza_risposta",
  "collega al cantiere": "collega_email_entita",
};

// dispatcher: quali funzioni_target sono edge function chiamabili genericamente
const EDGE_TARGETS = new Set([
  "email-ai-estrai-allegato", "email-ai-ddt-carico", "email-ai-opportunita",
  "email-ai-scadenza", "email-ai-evento", "email-ai-l4-draft",
]);

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, cors);

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
  const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const cronHeader = req.headers.get("x-cron-secret") || "";
  const isService = !!token && token === SERVICE_ROLE;
  const isCron = !!CRON_SECRET && cronHeader === CRON_SECRET;

  const body = await req.json().catch(() => ({}));
  const origine: string = body.origine || "richiesta";
  const richiesta: string = (body.richiesta || "").toString();

  // ── Auth + contesto ────────────────────────────────────────────────────────
  let userId: string | null = null;
  let companyId: string | null = body.company_id ?? null;
  let userClient = supa; // per silvio_puo_eseguire serve il contesto utente
  const autoConsentito = origine === "richiesta" && !isService && !isCron;

  if (autoConsentito) {
    const { data: u } = await supa.auth.getUser(token);
    if (!u.user) return json({ error: "Unauthorized" }, 401, cors);
    userId = u.user.id;
    userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: cid } = await userClient.rpc("get_effective_company_id");
    companyId = (cid as string) ?? companyId;
  } else if (!(isService || isCron)) {
    return json({ error: "Unauthorized" }, 401, cors);
  }
  if (!companyId) return json({ error: "company_richiesta" }, 400, cors);

  try {
    // ── Catalogo (chiavi valide + funzione_target + reversibilità + ambito) ───
    const { data: catRows } = await supa.from("silvio_azioni").select("chiave, funzione_target, reversibilita, ambito, attiva").eq("attiva", true);
    const catalogo = new Map<string, string>(((catRows as any[]) || []).map((r) => [r.chiave, r.funzione_target]));
    const catalogoRev = new Map<string, boolean>(((catRows as any[]) || []).map((r) => [r.chiave, r.reversibilita === "reversibile"]));
    const catalogoAmbito = new Map<string, string>(((catRows as any[]) || []).map((r) => [r.chiave, r.ambito || "generale"]));
    const chiaviValide = [...catalogo.keys()];

    // Ambiti-dati visibili all'utente (segregazione: marketing non vede finanza, ecc.)
    let ambitiUtente: string[] = [];
    if (autoConsentito) {
      const { data: amb } = await userClient.rpc("silvio_ambiti_utente");
      ambitiUtente = (amb as string[]) || [];
    }
    // catalogo "pianificabile": il modello vede SOLO le azioni negli ambiti del ruolo
    const chiaviPianificatore = autoConsentito
      ? chiaviValide.filter((k) => ambitiUtente.includes(catalogoAmbito.get(k) || "generale"))
      : chiaviValide;

    // ── MP-06: Approva = ESEGUI una voce di coda confermata ───────────────────
    if (body.coda_id) {
      if (!autoConsentito) return json({ error: "serve un utente per approvare" }, 401, cors);
      const { data: voce } = await supa.from("silvio_coda_conferme").select("*").eq("id", body.coda_id).maybeSingle();
      const v = voce as any;
      if (!v || v.company_id !== companyId) return json({ error: "voce_non_trovata" }, 404, cors);
      if (v.stato !== "in_attesa") return json({ error: "voce_gia_gestita" }, 409, cors);
      const chiave = v.azione_chiave;
      const params = v.parametri_modificati ?? v.parametri ?? {};
      const { data: aut } = await userClient.rpc("silvio_puo_eseguire", { p_chiave: chiave });
      if ((aut as string) === "vietata") return json({ error: "non_autorizzato" }, 403, cors);
      const rev = catalogoRev.get(chiave) ?? false;
      const target = catalogo.get(chiave) || "";
      // Prima di prendere in carico: ciò che non sappiamo eseguire resta in attesa.
      if (!eseguibile(target, params)) return json({ ok: false, motivo: "azione_non_eseguibile_in_automatico" }, 200, cors);
      // Presa in carico atomica: solo la richiesta che trova la voce ancora in attesa la esegue.
      // Leggere, eseguire e poi aggiornare faceva partire due volte l'azione con un doppio clic.
      const { data: presa, error: errorePresa } = await supa.from("silvio_coda_conferme").update({
        stato: "approvata", risolto_da: userId, risolto_at: new Date().toISOString(),
      }).eq("id", body.coda_id).eq("company_id", companyId).eq("stato", "in_attesa").select("id").maybeSingle();
      if (errorePresa) return json({ error: "presa_in_carico_non_riuscita" }, 500, cors);
      if (!presa) return json({ error: "voce_gia_gestita" }, 409, cors);
      const res = await esegui(supa, target, chiave, params, companyId, userId, token);
      const esito = res.ok ? "eseguita" : "errore";
      if (!res.ok) {
        const note = res.errore || "errore esecuzione";
        const { error: erroreStato } = await supa.from("silvio_coda_conferme").update({ stato: "errore", note }).eq("id", body.coda_id);
        // Stato «errore» non ancora ammesso dal database: almeno il motivo resta scritto.
        if (erroreStato) await supa.from("silvio_coda_conferme").update({ note }).eq("id", body.coda_id);
      }
      await supa.from("silvio_audit").insert({
        company_id: companyId, azione_chiave: chiave, esito, autonomia: "confermata",
        motivo: "approvata dall'utente", origine: v.origine || "richiesta",
        per_conto_di: userId, approvata_da: userId, reversibile: rev, parametri: params,
        oggetto_tipo: res.oggetto_tipo ?? null, oggetto_id: res.oggetto_id ?? null,
      }).then(() => {}, () => {});
      // Sempre un booleano: con `ok` assente l'app mostrava «Eseguito» anche per un'azione fallita.
      const riuscita = res.ok === true;
      return json({ ok: riuscita, eseguita: riuscita, azione: chiave, errore: res.errore }, 200, cors);
    }

    // ── Costruzione piano ─────────────────────────────────────────────────────
    let piano: Piano | null = body.piano ?? null;
    let gradino = 0;
    let tokenIn = 0, tokenOut = 0;
    let pbAvviato: any = null;

    // ── Playbook → piano (ricetta deterministica, niente AI) ──────────────────
    if (!piano && body.playbook_chiave) {
      const { data: pbs } = await supa.from("silvio_playbook").select("*")
        .eq("chiave", body.playbook_chiave).eq("attivo", true)
        .or(`company_id.eq.${companyId},company_id.is.null`)
        .order("company_id", { ascending: true, nullsFirst: false }).limit(1);
      const pb = (pbs as any[])?.[0];
      if (pb) {
        pbAvviato = pb;
        const passi = (Array.isArray(pb.passi) ? pb.passi : [])
          .filter((s: any) => s.azione_chiave)
          .map((s: any) => ({ azione: s.azione_chiave, parametri: { ...(body.contesto || {}), ...(s.parametri || {}) } }));
        piano = { intento: pb.chiave, passi, confidenza: 1 };
      }
    }

    if (!piano && richiesta) {
      const det = matchDeterministico(richiesta, COMANDI);
      if (det) {
        piano = { intento: det, passi: [{ azione: det, parametri: body.contesto || {} }], confidenza: 1 };
        gradino = 0;
      } else if (hasClaudeProvider()) {
        gradino = 1;
        const sys = `Sei l'orchestratore di un gestionale edile. Converti la richiesta in un PIANO JSON di azioni.
USA SOLO queste azioni (chiave): ${chiaviPianificatore.join(", ")}.
Output SOLO JSON: {"intento":"...","serve_ragionamento":false,"passi":[{"azione":"<chiave>","parametri":{}}],"confidenza":0.0-1.0}
Se non sei sicuro o serve giudizio, metti serve_ragionamento=true. Non inventare azioni fuori elenco.`;
        const r = await callAnthropic(HAIKU, sys, richiesta, body.contesto);
        tokenIn += r.tokenIn; tokenOut += r.tokenOut;
        piano = r.piano;
        await ledgerCharge(supa, companyId, userId, HAIKU, r.tokenIn, r.tokenOut);
        if (piano && serveSonnet(piano)) {
          gradino = 2;
          const r2 = await callAnthropic(SONNET, sys, richiesta, body.contesto);
          tokenIn += r2.tokenIn; tokenOut += r2.tokenOut;
          if (r2.piano) piano = r2.piano;
          await ledgerCharge(supa, companyId, userId, SONNET, r2.tokenIn, r2.tokenOut);
        }
      }
    }

    // ── Validazione piano ─────────────────────────────────────────────────────
    const val = validaPiano(piano, chiaviValide);
    const { data: esecRow } = await supa.from("silvio_esecuzioni").insert({
      company_id: companyId, utente_id: userId, origine, origine_id: body.origine_id ?? null,
      intento: piano?.intento ?? richiesta?.slice(0, 200) ?? null, piano: piano ?? {}, gradino_max: gradino,
      stato: val.valido ? "pianificata" : "rifiutata", token_input: tokenIn, token_output: tokenOut,
      costo_stimato: stimaCostoToken(tokenIn, tokenOut),
    }).select("id").maybeSingle();
    const esecuzioneId = (esecRow as any)?.id ?? null;

    if (!val.valido) {
      return json({ ok: false, motivo: piano ? "piano_non_valido" : "nessun_piano",
        azioni_ignote: val.azioniIgnote, esecuzione_id: esecuzioneId,
        suggerimento: !piano ? "Riformula la richiesta o indica l'azione." : undefined }, 200, cors);
    }

    // ── Esecuzione passi ──────────────────────────────────────────────────────
    let inviati = 0, inCoda = 0, vietati = 0, errori = 0;
    const esiti: { azione: string; parametri: unknown; stato: string }[] = [];
    for (const passo of piano!.passi) {
      const chiave = passo.azione;
      // permessi: solo origine utente li valuta; trigger/playbook → sempre coda (sicuro)
      let autor = "conferma";
      if (autoConsentito) {
        const { data: a } = await userClient.rpc("silvio_puo_eseguire", { p_chiave: chiave });
        autor = (a as string) || "vietata";
      }

      if (autor === "vietata") {
        vietati++;
        esiti.push({ azione: chiave, parametri: passo.parametri, stato: "saltato" });
        await audit(supa, companyId, chiave, "rifiutata", "autonoma", "permesso negato per il ruolo", origine, body.origine_id, userId, false);
        continue;
      }
      if (autor === "conferma" || !autoConsentito) {
        inCoda++;
        esiti.push({ azione: chiave, parametri: passo.parametri, stato: "attende_conferma" });
        await supa.from("silvio_coda_conferme").insert({
          company_id: companyId, esecuzione_id: esecuzioneId, azione_chiave: chiave,
          parametri: passo.parametri || {}, anteprima: anteprima(chiave, passo.parametri), origine,
        });
        continue;
      }
      // autonoma → dispatcher conservativo
      const target = catalogo.get(chiave) || "";
      const rev = catalogoRev.get(chiave) ?? false;
      const res = await esegui(supa, target, chiave, passo.parametri || {}, companyId, userId, token);
      if (res.ok) {
        inviati++;
        esiti.push({ azione: chiave, parametri: passo.parametri, stato: "fatto" });
        await audit(supa, companyId, chiave, "eseguita", "autonoma", "azione autonoma sicura", origine, body.origine_id, userId, rev, res.oggetto_tipo, res.oggetto_id);
      } else if (res.coda) {
        // non eseguibile in sicurezza → in coda invece di indovinare
        inCoda++;
        esiti.push({ azione: chiave, parametri: passo.parametri, stato: "attende_conferma" });
        await supa.from("silvio_coda_conferme").insert({
          company_id: companyId, esecuzione_id: esecuzioneId, azione_chiave: chiave,
          parametri: passo.parametri || {}, anteprima: anteprima(chiave, passo.parametri), origine,
        });
      } else {
        errori++;
        esiti.push({ azione: chiave, parametri: passo.parametri, stato: "fallito" });
        await audit(supa, companyId, chiave, "errore", "autonoma", res.errore || "errore esecuzione", origine, body.origine_id, userId, rev);
      }
    }

    if (companyId) await supa.rpc("silvio_budget_consuma", { p_company: companyId, p_token_in: tokenIn, p_token_out: tokenOut }).then(() => {}, () => {});
    const statoFinale = errori > 0 ? "parziale" : inCoda > 0 && inviati === 0 ? "in_attesa_conferma" : "eseguita";
    if (esecuzioneId) await supa.from("silvio_esecuzioni").update({ stato: statoFinale, esito: { inviati, in_coda: inCoda, vietati, errori } }).eq("id", esecuzioneId);

    // ── Playbook → crea il task di memoria (MP-04) coi passi e i loro esiti ───
    let taskId: string | null = null;
    if (pbAvviato) {
      const statoTask = inCoda > 0 ? "in_attesa_conferma" : errori > 0 ? "fallito" : "completato";
      const passoCorrente = esiti.filter((e) => e.stato === "fatto" || e.stato === "saltato").length;
      const { data: t } = await supa.from("silvio_task").insert({
        company_id: companyId, titolo: pbAvviato.nome, origine: "playbook", origine_id: body.origine_id ?? null,
        contesto: body.contesto || {}, stato: statoTask, passo_corrente: passoCorrente,
        esecuzione_id: esecuzioneId, playbook_chiave: pbAvviato.chiave, creato_da: userId,
      }).select("id").maybeSingle();
      taskId = (t as any)?.id ?? null;
      if (taskId && esiti.length) {
        await supa.from("silvio_task_passi").insert(
          esiti.map((e, i) => ({ task_id: taskId, ordine: i, azione_chiave: e.azione, parametri: e.parametri || {}, stato: e.stato })),
        ).then(() => {}, () => {});
      }
    }

    return json({ ok: true, esecuzione_id: esecuzioneId, task_id: taskId, gradino, inviati, in_coda: inCoda, vietati, errori }, 200, cors);
  } catch (e) {
    console.error("[silvio-orchestratore] error", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500, cors);
  }
});

async function callAnthropic(model: string, system: string, richiesta: string, contesto: any): Promise<{ piano: Piano | null; tokenIn: number; tokenOut: number }> {
  try {
    const resp = await claudeMessages({
      model, max_tokens: 600, temperature: 0.2,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: `Richiesta: ${richiesta}\nContesto: ${JSON.stringify(contesto || {})}` }],
    });
    if (!resp.ok) return { piano: null, tokenIn: 0, tokenOut: 0 };
    const d = await resp.json();
    const txt = d.content?.[0]?.text || "{}";
    const m = txt.match(/\{[\s\S]*\}/);
    const piano = m ? JSON.parse(m[0]) as Piano : null;
    return { piano, tokenIn: d.usage?.input_tokens || 0, tokenOut: d.usage?.output_tokens || 0 };
  } catch { return { piano: null, tokenIn: 0, tokenOut: 0 }; }
}

// Esito esecuzione: oggetto_tipo/oggetto_id catturati abilitano l'undo (MP-06).
type EsitoEsec = { ok?: boolean; coda?: boolean; errore?: string; oggetto_tipo?: string | null; oggetto_id?: string | null };

/** Le azioni che `esegui` sa portare a termine; il resto va in coda per una persona. */
function eseguibile(target: string, parametri: any): boolean {
  return EDGE_TARGETS.has(target) || target === "digest_log" ||
    (target === "email_collegamenti" && !!parametri?.email_id && !!parametri?.oggetto_id);
}

// Dispatcher: esegue le autonome SOLO se sa farlo in sicurezza, altrimenti coda.
async function esegui(supa: any, target: string, chiave: string, parametri: any, companyId: string, userId: string | null, token: string): Promise<EsitoEsec> {
  // non sappiamo eseguirla in sicurezza → coda (conferma umana)
  if (!eseguibile(target, parametri)) return { coda: true };
  try {
    if (EDGE_TARGETS.has(target)) {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/${target}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(parametri),
      });
      const j = await res.json().catch(() => ({}));
      if (!(res.ok && j.ok !== false)) return { errore: j.error || `HTTP ${res.status}` };
      // cattura l'oggetto creato → undo della bozza estratta (elimina_bozza_documento)
      if (target === "email-ai-estrai-allegato" && j.draft?.id) {
        return { ok: true, oggetto_tipo: "email_documento_estratto", oggetto_id: j.draft.id };
      }
      return { ok: true };
    }
    if (target === "digest_log") {
      await supa.from("digest_log").insert({ company_id: companyId, utente_id: userId, contenuto: { titolo: "Silvio", righe: [String(parametri?.testo || "Aggiornamento")] } });
      return { ok: true };
    }
    if (target === "email_collegamenti") {
      const oggettoTipo = parametri.oggetto_tipo || "cantiere";
      const { data: ins, error } = await supa.from("email_collegamenti").insert({
        email_id: parametri.email_id, oggetto_tipo: oggettoTipo,
        oggetto_id: parametri.oggetto_id, company_id: companyId, origine: "silvio",
      }).select("id").maybeSingle();
      if (!error && ins) return { ok: true, oggetto_tipo: "email_collegamento", oggetto_id: (ins as any).id };
      // collegamento già presente (UNIQUE) → ok, ma niente nuovo oggetto da annullare
      if (error && (error.code === "23505" || /duplicate|unique/i.test(error.message || ""))) return { ok: true };
      if (error) return { errore: error.message };
      return { ok: true };
    }
    return { coda: true };
  } catch (e) {
    return { errore: e instanceof Error ? e.message : "errore" };
  }
}

async function audit(supa: any, companyId: string, chiave: string, esito: string, autonomia: string, motivo: string, origine: string, origineId: any, perConto: string | null, reversibile: boolean, oggettoTipo?: string | null, oggettoId?: string | null) {
  await supa.from("silvio_audit").insert({
    company_id: companyId, azione_chiave: chiave, esito, autonomia, motivo, origine,
    origine_id: origineId ?? null, per_conto_di: perConto, reversibile,
    oggetto_tipo: oggettoTipo ?? null, oggetto_id: oggettoId ?? null,
  }).then(() => {}, () => {});
}

function anteprima(chiave: string, parametri: any): string {
  const p = parametri && typeof parametri === "object"
    ? Object.entries(parametri).filter(([, v]) => v !== null && v !== undefined && v !== "").slice(0, 4).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(" · ")
    : "";
  return `${chiave}${p ? " — " + p : ""}`;
}

function json(payload: any, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(payload), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
