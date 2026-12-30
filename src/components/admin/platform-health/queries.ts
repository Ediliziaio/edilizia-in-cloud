import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { segnalazioniKey, type RigaErrore, type Salute } from "./data";
import { causaEmail, chiaveFlusso, eGuasto, GIORNI_INDIETRO, SERVIZI_PIATTAFORMA, type InvioFallito, type InvioRiuscito, type LetturaEmail } from "./email";
import type { Appuntamento, Contatto, InvioArrivato, InvioMancato, LetturaPersone } from "./persone";
import { trovaProblemi, type AllarmeAi } from "./problemi";

const OGNI = 120_000;
const ritmoDi = (ogni: number) => ({ staleTime: 60_000, refetchInterval: ogni });
export const saluteKey = ["admin-platform-health"] as const;
const ORE = 48;

export function useSegnalazioni(ogni = OGNI) {
  return useQuery({
    queryKey: [...segnalazioniKey, "piattaforma"],
    ...ritmoDi(ogni),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_errori_raggruppati" as never, { p_ore: ORE, p_limit: 100 } as never);
      if (error) throw error;
      return (data ?? []) as unknown as RigaErrore[];
    },
  });
}

/** Schermate andate in errore agli utenti, raggruppate per pagina e messaggio. */
export function useSchermateInErrore(ogni = OGNI) {
  return useQuery({
    queryKey: [...segnalazioniKey, "schermate"],
    ...ritmoDi(ogni),
    queryFn: async () => {
      const { data, error } = await supabase.from("system_health_metrics").select("id, error_message, metadata, recorded_at")
        .eq("metric_type", "client_error").gte("recorded_at", new Date(Date.now() - ORE * 3_600_000).toISOString())
        .order("recorded_at", { ascending: false }).limit(200);
      if (error) throw error;
      const gruppi = new Map<string, RigaErrore>();
      for (const riga of data ?? []) {
        const indirizzo = (riga.metadata as { url?: unknown } | null)?.url;
        // Solo il percorso, e senza i codici delle singole schede: servono a raggruppare, non a identificare.
        const pagina = typeof indirizzo === "string"
          ? indirizzo.replace(/^https?:\/\/[^/]+/, "").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "…") || "/" : null;
        const messaggio = riga.error_message;
        const chiave = pagina + "|" + messaggio;
        const gia = gruppi.get(chiave);
        if (gia) {
          gia.numero_eventi += 1;
          gia.primo_evento = riga.recorded_at;
        } else {
          gruppi.set(chiave, {
            origine: "schermata", id: riga.id, avvenuto_il: riga.recorded_at, primo_evento: riga.recorded_at, componente: pagina, messaggio,
            codice: null, azienda_nome: null, gravita: "avviso", categoria: "errore_tecnico", numero_eventi: 1,
          });
        }
      }
      return [...gruppi.values()];
    },
  });
}

export function useAllarmiAi(ogni = OGNI) {
  return useQuery({
    queryKey: [...segnalazioniKey, "ai"],
    ...ritmoDi(ogni),
    queryFn: async () => {
      const { data, error } = await supabase.from("ai_allarmi")
        .select("provider, motivo, aperto_il, ultima_vista, conteggio, funzioni").is("chiuso_il", null).order("aperto_il");
      if (error) throw error;
      return (data ?? []) as unknown as AllarmeAi[];
    },
  });
}

/** PostgREST consegna al massimo mille righe per volta: si va a pagine, fino a un tetto dichiarato in pagina. */
const PAGINE_EMAIL = 20;

async function aPagine<T>(pagina: (da: number) => PromiseLike<{ data: unknown; error: unknown; count: number | null }>) {
  const righe: T[] = [];
  let totale = 0;
  for (let giro = 0; giro < PAGINE_EMAIL; giro++) {
    const { data, error, count } = await pagina(righe.length);
    if (error) throw error;
    const nuove = (data ?? []) as T[];
    if (giro === 0) totale = count ?? Infinity;
    righe.push(...nuove);
    // Chi non chiede il conteggio (costa quanto la lettura) finisce alla prima pagina non piena.
    if (totale === Infinity && nuove.length < 1000) totale = righe.length;
    if (!nuove.length || righe.length >= totale) break;
  }
  return { righe, totale: Math.max(totale, righe.length) };
}

async function leggiEmail(): Promise<LetturaEmail> {
  const adesso = Date.now();
  const al = new Date(adesso).toISOString();
  const dal = new Date(adesso - ORE * 3_600_000).toISOString();
  const invii = (colonne: string, da: number) => supabase.from("email_delivery_log")
    .select(colonne, da === 0 ? { count: "exact" } : undefined).gte("sent_at", dal).lte("sent_at", al);
  const [falliti, riusciti] = await Promise.all([
    aPagine<InvioFallito>((da) => invii("provider, stream, sent_at, error_message, company_id, recipient", da)
      .eq("status", "failed").order("sent_at", { ascending: false }).order("id").range(da, da + 999)),
    aPagine<InvioRiuscito>((da) => invii("provider, stream, sent_at", da)
      .neq("status", "failed").neq("status", "queued").order("sent_at", { ascending: false }).order("id").range(da, da + 999)),
  ]);

  return {
    falliti: falliti.righe, riusciti: riusciti.righe, totaleFalliti: falliti.totale, totaleRiusciti: riusciti.totale,
    ...await primaDelPeriodo(falliti.righe, riusciti.righe, dal, new Date(adesso - GIORNI_INDIETRO * 86_400_000).toISOString()), al,
  };
}

/**
 * Dove nel periodo non parte niente, il silenzio non è una buona notizia: si guarda indietro,
 * con poche righe, l'ultimo invio riuscito e i guasti venuti dopo.
 */
async function primaDelPeriodo(falliti: InvioFallito[], riusciti: InvioRiuscito[], dal: string, limite: string) {
  const conSuccessi = new Set(riusciti.map(chiaveFlusso));
  const guasti = new Set(falliti.filter((r) => eGuasto(causaEmail(r.error_message))).map(chiaveFlusso));
  const daGuardare = new Map<string, { provider: string | null; stream: string | null }>();
  for (const provider of SERVIZI_PIATTAFORMA) {
    for (const stream of ["marketing", "transactional", null]) daGuardare.set(chiaveFlusso({ provider, stream }), { provider, stream });
  }
  for (const riga of falliti.filter((r) => guasti.has(chiaveFlusso(r)))) daGuardare.set(chiaveFlusso(riga), riga);

  const precedenti: InvioRiuscito[] = [];
  const vecchi: InvioFallito[] = [];
  let incompleto = false;
  await Promise.all([...daGuardare].filter(([chiave]) => !conSuccessi.has(chiave)).map(async ([chiave, { provider, stream }]) => {
    const cerca = (colonne: string) => {
      let query = supabase.from("email_delivery_log").select(colonne).gte("sent_at", limite).lt("sent_at", dal);
      query = provider == null ? query.is("provider", null) : query.eq("provider", provider);
      return stream == null ? query.is("stream", null) : query.eq("stream", stream);
    };
    try {
      let prima: InvioFallito[] = [];
      if (provider != null && SERVIZI_PIATTAFORMA.includes(provider)) {
        const { data, error } = await cerca("provider, stream, sent_at, error_message, company_id, recipient")
          .eq("status", "failed").not("error_message", "ilike", "%suppression list%")
          .not("error_message", "ilike", "%insufficient credits%").not("error_message", "ilike", "%email non valido%").order("sent_at", { ascending: false }).limit(50);
        if (error) throw error;
        prima = ((data ?? []) as unknown as InvioFallito[]).filter((r) => eGuasto(causaEmail(r.error_message)));
      }
      // Mai usato, o lasciato senza errori: non c'è niente da cercare.
      if (!prima.length && !guasti.has(chiave)) return;
      const { data, error } = await cerca("provider, stream, sent_at")
        .neq("status", "failed").neq("status", "queued").order("sent_at", { ascending: false }).limit(1);
      if (error) throw error;
      const ultimo = ((data ?? []) as unknown as InvioRiuscito[])[0];
      if (ultimo) precedenti.push(ultimo);
      vecchi.push(...prima.filter((r) => !ultimo || Date.parse(r.sent_at) > Date.parse(ultimo.sent_at)));
    } catch {
      incompleto = true;
    }
  }));
  return { precedenti, vecchi, incompleto };
}

/** Invii delle ultime 48 ore. Sta sotto la chiave delle segnalazioni: «Aggiorna» rinfresca anche questo. */
export function useInviiEmail(ogni = OGNI) {
  return useQuery({ queryKey: [...segnalazioniKey, "email"], ...ritmoDi(ogni), queryFn: leggiEmail });
}

// Come testo semplice: il calcolo dei tipi su queste colonne supera il limite di TypeScript.
const COLONNE_ARRIVATI: string = "recipient, company_id, template_type, subject, sent_at, appuntamento:metadata->>appointment_id";
const COLONNE_MANCATI: string = COLONNE_ARRIVATI + ", stream, error_message, contatto:metadata->>contact_id";

const unici = (valori: Array<string | null | undefined>) => [...new Set(valori.filter((v): v is string => !!v))];

/** Gli elenchi lunghi non stanno in un indirizzo solo: a gruppi di cento. */
async function aGruppi<T>(valori: string[], leggi: (gruppo: string[]) => Promise<T[]>) {
  const gruppi: string[][] = [];
  for (let i = 0; i < valori.length; i += 100) gruppi.push(valori.slice(i, i + 100));
  return (await Promise.all(gruppi.map(leggi))).flat();
}

async function leggiPersone(giorni: number): Promise<LetturaPersone> {
  const adesso = Date.now();
  const al = new Date(adesso).toISOString();
  const dal = new Date(adesso - giorni * 86_400_000).toISOString();
  const { righe, totale } = await aPagine<InvioMancato>((da) => supabase.from("email_delivery_log")
    .select(COLONNE_MANCATI, da === 0 ? { count: "exact" } : undefined)
    .eq("status", "failed").gte("sent_at", dal).lte("sent_at", al).order("sent_at", { ascending: false }).order("id").range(da, da + 999));
  const mancati = righe.filter((r) => causaEmail(r.error_message) !== "indirizzo");
  let troncato = righe.length < totale;

  const [arrivati, appuntamenti, aziende] = await Promise.all([
    aGruppi(unici(mancati.map((r) => r.recipient)), async (gruppo) => {
      const letti = await aPagine<InvioArrivato>((da) => supabase.from("email_delivery_log")
        .select(COLONNE_ARRIVATI)
        .in("recipient", gruppo).neq("status", "failed").neq("status", "queued").neq("status", "bounced")
        .gte("sent_at", dal).lte("sent_at", al).order("sent_at", { ascending: false }).order("id").range(da, da + 999));
      if (letti.righe.length < letti.totale) troncato = true;
      return letti.righe;
    }),
    aGruppi(unici(mancati.map((r) => r.appuntamento)), async (gruppo) => {
      const { data, error } = await supabase.from("appointments").select("id, contact_id, appointment_date, appointment_time, cancelled_at, status").in("id", gruppo);
      if (error) throw error;
      return (data ?? []) as Appuntamento[];
    }),
    aGruppi(unici(mancati.map((r) => r.company_id)), async (gruppo) => {
      const { data, error } = await supabase.from("companies").select("id, name").in("id", gruppo);
      if (error) throw error;
      return data ?? [];
    }),
  ]);
  const contatti = await aGruppi(unici([...mancati.map((r) => r.contatto), ...appuntamenti.map((a) => a.contact_id)]), async (gruppo) => {
    const { data, error } = await supabase.from("marketing_contacts").select("id, first_name, last_name, phone, deleted_at").in("id", gruppo);
    if (error) throw error;
    return (data ?? []) as Contatto[];
  });
  return { mancati, arrivati, appuntamenti, contatti, aziende, troncato };
}

/** Si legge solo aprendo la scheda Email, senza ripetersi da sola: sono molte righe e cambiano poco. */
export function usePersoneSenzaEmail(giorni: number) {
  return useQuery({ queryKey: [...segnalazioniKey, "persone", giorni], staleTime: 300_000, queryFn: () => leggiPersone(giorni) });
}

/**
 * La salute della piattaforma e i problemi trovati: li leggono la pagina «Salute» e la Dashboard, dagli stessi dati.
 * La Dashboard si aggiorna più di rado, perché resta aperta tutto il giorno.
 */
export function useSalutePiattaforma(ogni = OGNI) {
  const salute = useQuery({
    queryKey: saluteKey,
    ...ritmoDi(ogni),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_platform_health");
      if (error) throw error;
      const letta = data as unknown as Salute | null;
      if (!letta?.riepilogo || !Array.isArray(letta.job) || !Array.isArray(letta.job_falliti) || !Array.isArray(letta.funzioni)) {
        throw new Error("Verifica della piattaforma incompleta");
      }
      return letta;
    },
  });
  const segnalazioni = useSegnalazioni(ogni);
  const schermate = useSchermateInErrore(ogni);
  const allarmi = useAllarmiAi(ogni);
  const email = useInviiEmail(ogni);
  const incomplete = { segnalazioni: segnalazioni.isError, schermate: schermate.isError, ai: allarmi.isError, email: email.isError || !!email.data?.incompleto };
  return {
    // Le schede riusano le letture del riepilogo, senza un secondo timer.
    letture: { piattaforma: segnalazioni, schermate, invii: email },
    salute, email: email.data, incomplete,
    problemi: salute.data
      ? trovaProblemi({ salute: salute.data, segnalazioni: segnalazioni.data, schermate: schermate.data, allarmi: allarmi.data, email: email.data }) : [],
    inAttesa: segnalazioni.isLoading || schermate.isLoading || allarmi.isLoading || email.isLoading,
    nonLette: [incomplete.segnalazioni && "segnalazioni", incomplete.schermate && "schermate", incomplete.ai && "allarmi AI", incomplete.email && "email"]
      .filter((nome): nome is string => !!nome),
  };
}
