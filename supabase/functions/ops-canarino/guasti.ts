/**
 * Il controllo «guasti» (ops-canarino, modo «guasti»), ogni 15 minuti.
 *
 * Email ferme e funzioni ferme: legge i conteggi (`ops_guasti_dati`), decide con
 * guastiRegole.ts, tiene un solo allarme aperto per servizio e tipo di invio
 * (`ops_guasti_allarmi`) e avvisa il titolare: un solo riassunto per giro, con
 * il ripiego sull'altro provider, più campanella e push. Cadenze, ritentativi e
 * presa in carico stanno nel database. `anteprima` non registra e non spedisce.
 *
 * La campanella arriva a tutto lo staff di piattaforma: lì solo il servizio, la
 * causa e il rimedio, mai il testo dell'errore.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { avvisaSuperAdmin } from "../_shared/avvisaSuperAdmin.ts";
import { destinatariDa, htmlAvviso } from "../_shared/avvisoEmail.ts";
import { CAUSE, type CausaEmail, servizioEmail } from "../_shared/causeEmail.ts";
import { inviaConRipiego } from "../_shared/invioConRipiego.ts";
import { type AllarmeGuasto, type DatiGuasti, type Guasto, valutaGuasti } from "./guastiRegole.ts";

export interface EsitoGuasti {
  guasti: Array<{ servizio: string; stream: string; tipo: string; conteggio: number }>;
  rientrati: string[];
  avvisi_inviati: number;
  avvisi_falliti: number;
  errori: string[];
  /** Solo con `anteprima`: cosa il controllo aprirebbe o chiuderebbe. */
  anteprima?: string[];
}

/** Una riga presa in carico: chiuso_il valorizzato = «risolto» da mandare. */
type DaComunicare = AllarmeGuasto & { chiuso_il: string | null; email: boolean; campanella: boolean };

const motivoErrore = (e: unknown) => (e instanceof Error ? e.message : String(e));
const quando = (iso: string) =>
  new Date(iso).toLocaleString("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const TIPO_INVIO: Record<string, string> = { marketing: " (marketing)", transactional: " (di servizio)" };

/** Il nome, cosa succede, e il testo per l'email (con dettaglio) e per la campanella (senza). */
export function descrivi(a: AllarmeGuasto, rientrato: boolean) {
  const email = a.tipo === "email";
  const nome = email ? `${servizioEmail(a.servizio).nome}${TIPO_INVIO[a.stream] ?? ""}` : a.servizio;
  const titolo = email
    ? `${nome} ${rientrato ? "spedisce di nuovo" : "non spedisce"}`
    : `la funzione ${nome} ${rientrato ? "risponde di nuovo" : "è ferma"}`;
  if (rientrato) {
    const prova = email ? "Un invio è riuscito dopo l'ultimo errore." : "Una chiamata è riuscita dopo l'ultimo errore.";
    return { titolo, breve: prova, esteso: prova };
  }
  const stato = /^HTTP \d{3}/.exec(a.ultimo_dettaglio ?? "")?.[0];
  const causa = CAUSE[a.causa as CausaEmail] ?? CAUSE.altro;
  const breve = email ? `${causa.causa} ${causa.rimedio}` : `Ogni chiamata fallisce${stato ? ` (${stato})` : ""}.`;
  const esteso = [
    breve,
    `${email ? "Invii" : "Chiamate"} falliti: almeno ${a.conteggio}. Ultimo errore: ${quando(a.ultima_vista)}.`,
    a.ultimo_dettaglio ? `Risposta: ${a.ultimo_dettaglio}` : "",
  ].filter(Boolean).join("\n");
  return { titolo, breve, esteso };
}

/** Un solo messaggio per tutti i guasti (o i rientri) del giro. */
export function componi(righe: AllarmeGuasto[], rientrato: boolean) {
  const voci = righe.map((r) => descrivi(r, rientrato));
  const uno = voci.length === 1;
  const titolo = uno
    ? voci[0].titolo
    : `${voci.length} ${rientrato ? "guasti rientrati" : "guasti insieme"}: ${voci.map((v) => v.titolo).join("; ")}`;
  return {
    oggetto: `${rientrato ? "Risolto" : "URGENTE"} — ${titolo}`.slice(0, 180),
    esteso: uno ? voci[0].esteso : voci.map((v) => `${v.titolo}\n${v.esteso}`).join("\n\n"),
    breve: (uno ? voci[0].breve : voci.map((v) => v.titolo).join("; ")).slice(0, 240),
    url: "/admin/salute",
  };
}

async function destinatari(supabase: SupabaseClient, riserva: () => Promise<string[]>): Promise<string[]> {
  const { data } = await supabase.from("platform_settings").select("value").eq("key", "internal_alert_email").maybeSingle();
  const valore = data?.value as unknown;
  const scritti = destinatariDa((valore as { email?: unknown } | null)?.email ?? valore);
  if (scritti.length) return scritti;
  const env = destinatariDa(Deno.env.get("INTERNAL_ALERT_EMAIL"));
  return env.length ? env : await riserva();
}

/** Email (con ripiego) e/o campanella per un gruppo di guasti o di rientri. */
async function comunica(
  supabase: SupabaseClient,
  righe: DaComunicare[],
  rientrato: boolean,
  opzioni: { to: string[]; evita: ReadonlySet<string>; esito: EsitoGuasti },
): Promise<void> {
  const { esito } = opzioni;
  const perEmail = righe.filter((r) => r.email);
  if (perEmail.length) {
    const c = componi(perEmail, rientrato);
    let partita = false;
    if (opzioni.to.length) {
      try {
        const r = await inviaConRipiego({
          adminClient: supabase,
          to: opzioni.to,
          subject: c.oggetto,
          html: htmlAvviso({ titolo: c.oggetto, testo: c.esteso, url: c.url }, Deno.env.get("APP_URL") ?? "https://app.ediliziaincloud.com"),
          templateName: "ops_guasto",
          metadata: { internal_alert: true },
          evita: opzioni.evita,
        });
        partita = r.ok;
        if (r.stessoProvider) esito.errori.push("i due canali email usano lo stesso provider: non c'è una seconda via");
      } catch (e) {
        esito.errori.push(`invio: ${motivoErrore(e)}`);
      }
    }
    if (partita) esito.avvisi_inviati++;
    else esito.avvisi_falliti++;
    const { error } = await supabase.rpc("ops_guasti_esito", { p_ids: perEmail.map((r) => r.id), p_inviata: partita });
    if (error) esito.errori.push(`ops_guasti_esito: ${error.message}`);
  }

  const perCampanella = righe.filter((r) => r.campanella);
  if (!perCampanella.length) return;
  const c = componi(perCampanella, rientrato);
  try {
    await avvisaSuperAdmin(supabase, {
      tipo: "ops_guasto",
      titolo: c.oggetto,
      testo: c.breve,
      url: c.url,
      tag: rientrato ? "ops-guasto:risolto" : "ops-guasto",
      entityType: "ops_guasto",
      entityId: perCampanella[0].id,
    });
  } catch (e) {
    console.warn("[guasti] campanella:", motivoErrore(e));
  }
}

export async function controllaGuasti(
  supabase: SupabaseClient,
  opzioni: { anteprima?: boolean; riservaDestinatari: () => Promise<string[]> },
): Promise<EsitoGuasti> {
  const adesso = new Date();
  const errori: string[] = [];
  const { data: dati, error: erroreDati } = await supabase.rpc("ops_guasti_dati");
  if (erroreDati) throw new Error(`ops_guasti_dati: ${erroreDati.message}`);
  const { data: apertiGrezzi, error: erroreAperti } = await supabase
    .from("ops_guasti_allarmi").select("*").is("chiuso_il", null);
  if (erroreAperti) throw new Error(`lettura allarmi: ${erroreAperti.message}`);
  const aperti = (apertiGrezzi ?? []) as AllarmeGuasto[];

  const { guasti, rientri } = valutaGuasti(dati as DatiGuasti, aperti, adesso);
  const esito: EsitoGuasti = {
    guasti: guasti.map((g) => ({ servizio: g.servizio, stream: g.stream, tipo: g.tipo, conteggio: g.conteggio })),
    rientrati: [],
    avvisi_inviati: 0,
    avvisi_falliti: 0,
    errori,
  };

  if (opzioni.anteprima) {
    esito.anteprima = [
      ...guasti.map((g) => componi([comeAllarme(g)], false).oggetto),
      ...rientri.map((r) => componi([r.allarme], true).oggetto),
    ];
    return esito;
  }

  for (const g of guasti) {
    const { error } = await supabase.rpc("ops_guasti_registra", {
      p_tipo: g.tipo,
      p_servizio: g.servizio,
      p_stream: g.stream,
      p_motivo: g.motivo,
      p_causa: g.causa,
      p_dettaglio: g.dettaglio,
      p_ultimo: g.ultimo,
      p_conteggio: g.conteggio,
    });
    if (error) errori.push(`registra ${g.servizio}: ${error.message}`);
  }

  for (const { allarme, riuscito_il } of rientri) {
    const { data: chiuso, error } = await supabase.rpc("ops_guasti_chiudi", {
      p_id: allarme.id,
      p_nota: `riuscito il ${riuscito_il}`,
    });
    if (error) errori.push(`chiusura ${allarme.servizio}: ${error.message}`);
    else if (chiuso) esito.rientrati.push(allarme.servizio);
  }

  // I provider guasti adesso o con un allarme ancora aperto: l'avviso non parte da lì per primo.
  const rientrati = new Set(rientri.map((r) => r.allarme.id));
  const evita = new Set([
    ...guasti.filter((g) => g.tipo === "email").map((g) => g.servizio),
    ...aperti.filter((a) => a.tipo === "email" && !rientrati.has(a.id)).map((a) => a.servizio),
  ]);

  const { data: prese, error: erroreCoda } = await supabase.rpc("ops_guasti_da_notificare");
  if (erroreCoda) {
    errori.push(`ops_guasti_da_notificare: ${erroreCoda.message}`);
    return esito;
  }
  const righe = (prese ?? []) as DaComunicare[];
  if (!righe.length) return esito;
  const to = await destinatari(supabase, opzioni.riservaDestinatari);
  if (!to.length) errori.push("nessun destinatario per gli avvisi");
  for (const rientrato of [false, true]) {
    await comunica(supabase, righe.filter((r) => (r.chiuso_il !== null) === rientrato), rientrato, { to, evita, esito });
  }
  return esito;
}

function comeAllarme(g: Guasto): AllarmeGuasto {
  return {
    id: "anteprima", tipo: g.tipo, servizio: g.servizio, stream: g.stream, motivo: g.motivo, causa: g.causa,
    aperto_il: g.ultimo, ultima_vista: g.ultimo, conteggio: g.conteggio, ultimo_dettaglio: g.dettaglio,
  };
}
