import { tariffePersonaleVisibili } from "@/lib/authorization/consultazioniAccess";
import {useModalita} from "./useModalitaProgrammazione";
import { inizializza } from "@/lib/programmazione/modalita";
/**
 * I dati per programmare una giornata (26/11/2026): chi c'è, le squadre, i
 * mezzi e le commesse in calendario quel giorno.
 *
 * La giornata si salva nel database (`programmazione_salva`, debounce di
 * 700 ms) e si manda agli operai con `programmazione_pubblica`; una copia
 * resta in `localStorage` come rete di sicurezza. Solo se la funzione SQL non
 * c'è (migrazione non applicata) si lavora nel solo browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { oggiRoma, useGiornataOperai, useOperai, useSquadre, chiaviOperai } from "@/hooks/useOperai";
import type { WeatherDay } from "@/hooks/useWeatherForecast";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import { funzioneMancante, programmazioneAssente, segnaProgrammazioneAssente } from "@/lib/programmazione/disponibilita";
import { readSiteForecast, siteForecastAvailable, SITE_WEATHER_DAYS } from "@/lib/calendar/siteWeather";
import { useMezzi } from "@/hooks/useMezzi";
import { etichettaGiornata, statoNoto } from "@/lib/manodopera/giornata";
import { salvaGiornate, verificaGiornate, type OpzioniSalvaGiornate } from "@/lib/programmazione/salvataggi";
import { RETE_ASSENTE, riprovabile, tipoErrore } from "@/lib/programmazione/errori";
import { avviaIntervalloVisibile } from "@/lib/intervalloVisibile";
import { isTransientTimeoutError } from "@/lib/userErrorMessage";
import { commessaFinita, fasiCheChiudono, filtroCommesseAperte, MAX_IN_CALENDARIO, MAX_SENZA_FINE, STATI_TICKET_FUORI } from "@/lib/programmazione/lavoriAperti";
import {
  abilitazioniDaTitoli, aggiungiMinuti, chiaveNome, personeConSquadra, giornoOraRoma, proponiGiornata, type EsternoGiorno, type Intervento, type MerceGiorno, ruoloPersona, spostaGiorno, stessiInterventi, type CommessaGiorno, type Punto, type UscitaGiorno, type Giornata, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno, ora,
} from "@/lib/programmazione/giornata";

export interface FaseGiorno {
  id: string;
  orderId: string;
  nome: string;
  stato: string;
  attivaOggi: boolean;
  percentuale: number;
  dal: string | null;
  al: string | null;
  note: string | null;
}

/**
 * `client_name` e `client_company` su `orders` sono campi vecchi, che
 * `create_order_atomic` non scrive: su due commesse recenti su tre sono vuoti.
 * Il nome vero del cliente si legge dal profilo collegato (come fa l'elenco
 * Commesse), e quelli vecchi restano come ripiego.
 */
export const SELECT_COMMESSA = "id, order_code, status, current_status_id, fulfillment_status, client_name, client_company, client_phone, description, work_address, indirizzo_lavori, work_start_time, work_start_date, work_end_date, percentuale_avanzamento, work_lat, work_lng, customer_id, cliente:profiles!orders_customer_id_fkey(first_name, last_name, business_name, phone)";

export type RigaCommessa = {
  id: string;
  order_code: string | null;
  status?: string | null;
  current_status_id?: string | null;
  fulfillment_status?: string | null;
  client_name: string | null;
  client_company: string | null;
  description: string | null;
  work_address: string | null;
  indirizzo_lavori: string | null;
  work_start_time: string | null;
  work_start_date: string | null;
  work_end_date: string | null;
  percentuale_avanzamento: number | null;
  client_phone: string | null;
  work_lat: number | null;
  work_lng: number | null;
  customer_id?: string | null;
  cliente?: { first_name: string | null; last_name: string | null; business_name: string | null; phone: string | null } | null;
};

/** Il nome da mostrare: ragione sociale, altrimenti nome e cognome. */
export function nomeDelCliente(c: RigaCommessa["cliente"]): string | null {
  if (!c) return null;
  const persona = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();
  return c.business_name?.trim() || persona || null;
}

export function punto(lat: number | null | undefined, lng: number | null | undefined): Punto | null {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
}

/** `fasiChiuse`: le fasi dell'azienda che chiudono una commessa; senza, vale il solo vecchio stato. */
export function commessaDaRiga(r: RigaCommessa, fasiChiuse: readonly string[] = []): CommessaGiorno {
  return {
    id: r.id,
    codice: r.order_code,
    cliente: r.client_company || r.client_name || nomeDelCliente(r.cliente),
    descrizione: r.description,
    indirizzo: r.work_address || r.indirizzo_lavori,
    // Postgres risponde «08:00:00»: coi secondi il server scarta l'ora e il lavoro resta senza inizio.
    inizio: ora(r.work_start_time),
    dal: r.work_start_date,
    al: r.work_end_date,
    avanzamento: r.percentuale_avanzamento,
    telefono: r.client_phone || r.cliente?.phone || null,
    punto: punto(r.work_lat, r.work_lng),
    chiusa: commessaFinita(r, fasiChiuse),
  };
}

/** Di una lettura qui serve solo sapere se ha dati, se è rotta e come richiederla. */
type Lettura = {
  data: unknown; error: Error | null; isLoading: boolean; isFetched: boolean; isFetching: boolean; fetchStatus: string;
  refetch: (opzioni: { cancelRefetch: boolean }) => Promise<unknown>;
};

/**
 * Le fonti di contorno (sopralluoghi, assistenze, merce, capicantiere…) non fermano la pagina, ma se non rispondono
 * la pagina lo dice (`fontiFerme`). Fino al 24/12/2026 l'errore diventava un elenco vuoto: un sopralluogo fissato
 * con un cliente spariva dalla giornata senza una parola, e al primo ritocco restava fuori.
 * Niente altri tentativi: quelle cadute per la rete il client le ha già rifatte tre volte, e la pagina intanto aspetta.
 */
const FONTE = { retry: false, meta: { silent: true } };

/** Una fonte che questa persona non può vedere è vuota davvero; una che non risponde è un errore. */
function righeDi<T>(r: { data: T[] | null; error: unknown }): T[] {
  if (!r.error) return r.data ?? [];
  if (tipoErrore(r.error) === "permesso") return [];
  throw r.error;
}

/**
 * Le fasi che chiudono una commessa. Si leggono una volta sola per tutta la pagina: la chiave è quella delle fasi in
 * Impostazioni, così cambiarle si vede subito. Se non rispondono è un errore di chi le chiede, non «nessuna fase»:
 * si tornerebbe a proporre lavori finiti senza dirlo. Chi non le può leggere lavora con il vecchio stato.
 */
const fasiChiuseDi = (client: QueryClient, companyId: string): Promise<string[]> => client.fetchQuery({
  queryKey: ["order-statuses", companyId, "programmazione"],
  queryFn: async () => fasiCheChiudono(righeDi(await supabase.from("order_statuses").select("id, position, is_support_phase")
    .eq("company_id", companyId).order("position", { ascending: false, nullsFirst: false }).order("id", { ascending: false }).setHeader("x-azienda-scheda", companyId))),
  staleTime: 10 * 60_000,
  ...FONTE,
});

/** Le commesse dell'azienda, con le colonne che servono: i filtri li aggiunge chi chiama. */
const commesseDi = (companyId: string, colonne: string, opzioni?: { count: "exact"; head: true }) =>
  dbLibero.from("orders").select(colonne, opzioni).eq("company_id", companyId).is("deleted_at", null).setHeader("x-azienda-scheda", companyId);

/**
 * I cantieri che il calendario fa durare fra `dal` e `al`, dal primo a finire, poi quelli ancora aperti che una fine non
 * ce l'hanno, dall'ultimo iniziato. Dei primi si leggono anche i conclusi: non si propongono, ma la pagina dice quali sono.
 */
const cantieriFra = (companyId: string, colonne: string, fasi: string[], dal: string, al: string) => commesseDi(companyId, colonne)
  .lte("work_start_date", al)
  .or(`work_end_date.gte.${dal},and(work_end_date.is.null,${filtroCommesseAperte(fasi)})`)
  .order("work_end_date", { ascending: true, nullsFirst: false }).order("work_start_date", { ascending: false }).order("id");
/** Quante righe si leggono per un giorno: più dei tetti, così quasi sempre si sa chi resta fuori senza chiederlo a parte. */
const RIGHE_DEL_GIORNO = 300;

/** Fra le righe di `cantieriFra`, i cantieri da proporre in un giorno: quelli in calendario e quelli senza una fine. */
function daProporre(righe: RigaCommessa[], giorno: string, fasi: string[]): [RigaCommessa[], RigaCommessa[]] {
  const aperti = righe.filter((r) => !!r.work_start_date && r.work_start_date <= giorno && !commessaFinita(r, fasi));
  return [
    aperti.filter((r) => !!r.work_end_date && r.work_end_date >= giorno).slice(0, MAX_IN_CALENDARIO),
    aperti.filter((r) => !r.work_end_date).slice(0, MAX_SENZA_FINE),
  ];
}

const NESSUNO: string[] = [];

interface PrevistoDaFase { orderId: string; employeeId: string; dal: string; al: string }

/**
 * Le fasi con una data che tocca il periodo e una persona sopra: quella persona lì è prevista, anche se la commessa
 * non ha date sue né un incarico generale. Fino al 29/12/2026 la giornata non le proponeva.
 */
async function previstiDalleFasi(companyId: string, dal: string, al: string): Promise<PrevistoDaFase[]> {
  const fasi = righeDi(await supabase.from("order_work_phases").select("id, order_id, start_date, end_date")
    .eq("company_id", companyId).neq("status", "completata").lte("start_date", al)
    .or(`end_date.gte.${dal},and(end_date.is.null,start_date.gte.${dal})`).order("start_date").order("id").limit(500)
    .setHeader("x-azienda-scheda", companyId));
  if (!fasi.length) return [];
  const periodo = new Map(fasi.map((f) => [f.id, f]));
  const persone: { phase_id: string | null; employee_id: string | null }[] = [];
  const ids = [...periodo.keys()];
  for (let i = 0; i < ids.length; i += 100) persone.push(...righeDi(await supabase.from("order_employees").select("phase_id, employee_id")
    .in("phase_id", ids.slice(i, i + 100)).not("employee_id", "is", null).order("id").setHeader("x-azienda-scheda", companyId)));
  return persone.flatMap((r) => {
    const f = periodo.get(r.phase_id ?? "");
    return f?.start_date && r.employee_id ? [{ orderId: f.order_id, employeeId: r.employee_id, dal: f.start_date, al: f.end_date ?? f.start_date }] : [];
  });
}

/** Le persone previste dalle fasi in un giorno, col loro id del Personale quando lo si può leggere. */
function usePrevistiDalleFasi(companyId: string | null, giorno: string) {
  return useQuery({
    queryKey: ["programmazione", "previsti-fasi", companyId, giorno],
    queryFn: async (): Promise<{ orderId: string; personaId: string | null }[]> => {
      const righe = await previstiDalleFasi(companyId!, giorno, giorno);
      if (!righe.length) return [];
      const dipendenti = [...new Set(righe.map((r) => r.employeeId))];
      // Di contorno: senza l'abbinamento il cantiere si propone lo stesso, senza il nome.
      const { data } = await supabase.from("hr_profili").select("id, employee_id").eq("company_id", companyId!).in("employee_id", dipendenti.slice(0, 200));
      const persona = new Map((data ?? []).map((h) => [h.employee_id, h.id]));
      return righe.map((r) => ({ orderId: r.orderId, personaId: persona.get(r.employeeId) ?? null }));
    },
    enabled: !!companyId,
    staleTime: 60_000,
    ...FONTE,
  });
}

/** La prima lettura. Dopo un errore react-query torna «in caricamento» a ogni tentativo: la pagina sparirebbe ogni volta. */
const primaLettura = (q: Lettura) => q.isLoading && !q.isFetched;

const richiedi = (letture: readonly Lettura[]) => { for (const q of letture) void q.refetch({ cancelRefetch: false }); };

/**
 * L'errore di ogni lettura, che resta anche mentre la si richiede: react-query lo azzera a ogni tentativo se i dati
 * non sono mai arrivati, e l'avviso lampeggerebbe. Senza rete la lettura non parte nemmeno: per la pagina è un errore.
 */
function useGuasti(letture: readonly Lettura[]): (Error | null)[] {
  const [ultimi, ricorda] = useState<(Error | null)[]>([]);
  const adesso = letture.map((q) => q.error ?? (q.fetchStatus === "paused" && q.data === undefined ? RETE_ASSENTE : null));
  const nuovo = (e: Error | null, k: number) => !!e && (!ultimi[k] || tipoErrore(ultimi[k]) !== tipoErrore(e));
  if (adesso.some(nuovo)) ricorda(adesso.map((e, k) => e ?? ultimi[k] ?? null));
  return adesso.map((e, k) => e ?? (letture[k].data === undefined && letture[k].isFetched ? ultimi[k] ?? RETE_ASSENTE : null));
}

function usePersoneTutte(companyId: string | null) {
  return useQuery({
    queryKey: chiaviOperai.persone(companyId),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("manodopera_persone", { p_company_id: companyId! });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId,
    staleTime: 5 * 60_000,
  });
}

export interface CommesseDelGiorno {
  commesse: CommessaGiorno[];
  /** Cantieri aperti rimasti fuori dai tetti (`null`: ce ne sono, ma non si è riusciti a contarli). */
  fuori: { quanti: number | null } | null;
  /** Chi ci si aspetterebbe quel giorno, per calendario o perché ci va qualcuno, ma la commessa è conclusa o annullata. */
  conclusi: string[];
}

/** Commesse aperte con il cantiere in corso quel giorno, più quelle dove una squadra è prevista (anche chiuse: non si propongono, ma si sa che cosa sono). */
function useCommesseDelGiorno(companyId: string | null, giorno: string, previste: string[]) {
  const auth = useAuth();
  const permissions = usePermissions();
  const chiavePreviste = [...previste].sort().join(",");
  return useQuery({
    queryKey: ["programmazione", "commesse", companyId, giorno, chiavePreviste, auth.user?.id, auth.role, auth.viewAsUserId, auth.viewAsRole, JSON.stringify(permissions)],
    queryFn: async ({ client }): Promise<CommesseDelGiorno> => {
      const fasi = await fasiChiuseDi(client, companyId!);
      const [delGiorno, conSquadra] = await Promise.all([
        cantieriFra(companyId!, SELECT_COMMESSA, fasi, giorno, giorno).limit(RIGHE_DEL_GIORNO),
        previste.length ? commesseDi(companyId!, SELECT_COMMESSA).in("id", previste) : { data: [], error: null },
      ]);
      for (const r of [delGiorno, conSquadra]) if (r.error) throw r.error;
      const righe = (delGiorno.data ?? []) as RigaCommessa[], assegnate = (conSquadra.data ?? []) as RigaCommessa[];
      const [inCalendario, senzaFine] = daProporre(righe, giorno, fasi);
      inCalendario.sort((a, b) => (a.work_start_time ?? "99").localeCompare(b.work_start_time ?? "99"));
      const viste = [...new Map([...inCalendario, ...assegnate, ...senzaFine].map((r) => [r.id, r])).values()];

      const delCalendario = (r: RigaCommessa) => !!r.work_start_date && r.work_start_date <= giorno && (!r.work_end_date || r.work_end_date >= giorno);
      let aperti: number | null = righe.filter((r) => !commessaFinita(r, fasi)).length;
      if (righe.length >= RIGHE_DEL_GIORNO) {
        const { count, error } = await commesseDi(companyId!, "id", { count: "exact", head: true }).lte("work_start_date", giorno)
          .or(`work_end_date.gte.${giorno},work_end_date.is.null`).or(filtroCommesseAperte(fasi));
        aperti = error ? null : count;
      }
      const quanti = aperti == null ? null : Math.max(0, aperti - viste.filter((r) => delCalendario(r) && !commessaFinita(r, fasi)).length);
      const conclusi = new Map([...righe, ...assegnate].map((r) => [r.id, commessaDaRiga(r, fasi)] as const).filter(([, c]) => c.chiusa));
      return {
        commesse: viste.map((r) => commessaDaRiga(r, fasi)),
        fuori: quanti === 0 ? null : { quanti },
        conclusi: [...conclusi.values()].map((c) => c.cliente || c.descrizione || c.codice || "Commessa"),
      };
    },
    enabled: !!companyId && auth.effectiveCompany?.id === companyId && !!auth.user?.id && permissions.canViewOrders && !permissions.isLoading && !permissions.loadError,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    staleTime: 60_000,
    ...FONTE,
    // Senza cantieri la pagina non si apre: un errore passeggero del server merita un altro tentativo.
    retry: (n, e) => n < 2 && tipoErrore(e) === "server" && !isTransientTimeoutError(e),
  });
}

export function useFasiCommesse(companyId: string | null, giorno: string, orderIds: string[]) {
  const auth = useAuth();
  const permissions = usePermissions();
  const chiave = [...orderIds].sort().join(",");
  const enabled = !!companyId && !!auth.user?.id && auth.effectiveCompany?.id === companyId && !!permissions.canViewOrders && !permissions.isLoading && !permissions.loadError && orderIds.length > 0;
  const query = useQuery({
    queryKey: ["programmazione", "fasi", companyId, giorno, chiave, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions)],
    queryFn: async ({ signal }) => {
      signal.throwIfAborted();
      type RigaFase = { id: string; order_id: string; name: string; status: string; start_date: string | null; end_date: string | null; position: number | null; percentuale: number | null; notes: string | null };
      const righe: RigaFase[] = [];
      const ids = [...new Set(orderIds)].sort();
      // Pagine piccole e richieste sequenziali: il limite del server non deve
      // trasformare un riepilogo parziale in un elenco apparentemente completo.
      for (let i = 0; i < ids.length; i += 100) for (let offset = 0; ; offset += 200) {
        signal.throwIfAborted();
        const { data, error } = await supabase
          .from("order_work_phases")
          .select("id, order_id, name, status, start_date, end_date, position, percentuale, notes")
          .eq("company_id", companyId!)
          .in("order_id", ids.slice(i, i + 100))
          .neq("status", "completata")
          .order("position").order("id").range(offset, offset + 199)
          .setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
        signal.throwIfAborted();
        if (error) throw error;
        righe.push(...(data ?? []));
        if (!data || data.length < 200) break;
      }
      return righe.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.id.localeCompare(b.id)).map((f): FaseGiorno => ({
        id: f.id,
        orderId: f.order_id,
        nome: f.name,
        stato: f.status,
        attivaOggi: !!f.start_date && f.start_date <= giorno && (f.end_date ?? f.start_date) >= giorno,
        percentuale: f.percentuale ?? 0,
        dal: f.start_date,
        al: f.end_date,
        note: f.notes,
      }));
    },
    enabled,
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always",
  });
  return { ...query,
    data: enabled && !query.isFetching && !query.isError ? query.data : undefined,
    refetch: async () => { if (enabled && !query.isFetching) return query.refetch(); },
  };
}

export function useFasiAssistenze(companyId: string | null, giorno: string, ticketIds: string[], abilitato: boolean) {
  const auth = useAuth();
  const permissions = usePermissions();
  const chiave = [...ticketIds].sort().join(",");
  const enabled = !!companyId && !!auth.user?.id && auth.effectiveCompany?.id === companyId && !!permissions.canViewOrders && !!permissions.canViewTickets && !permissions.isLoading && !permissions.loadError && abilitato && ticketIds.length > 0;
  const query = useQuery({
    queryKey: ["programmazione", "fasi-assistenza", companyId, giorno, chiave, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions)],
    enabled,
    queryFn: async ({ signal }) => {
      signal.throwIfAborted();
      // I tipi del database saranno rigenerati dopo la migrazione.
      const db = dbLibero;
      const disponibilita = await db.rpc("programmazione_fasi_servizio_disponibili").setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
      signal.throwIfAborted();
      if (disponibilita.error || disponibilita.data !== true) throw disponibilita.error ?? new Error("Il servizio lavorazioni non è aggiornato.");
      type Riga = { id: string; nome: string; stato: string; dal: string | null; al: string | null; posizione: number; ticket_id?: string; impianto_id?: string };
      const tutteLePagine = async <T,>(tabella: string, campi: string, campo: string, ids: string[]) => {
        const righe: T[] = [];
        for (let i = 0; i < ids.length; i += 100) for (let offset = 0; ; offset += 200) {
          signal.throwIfAborted();
          const { data, error } = await db.from(tabella).select(campi).eq("company_id", companyId).in(campo, ids.slice(i, i + 100)).order("id").range(offset, offset + 199).setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
          signal.throwIfAborted();
          if (error) throw error;
          righe.push(...(data ?? []));
          if (!data || data.length < 200) break;
        }
        return righe;
      };
      const [tickets, assistenze] = await Promise.all([
        tutteLePagine<{ id: string; impianto_id: string | null }>("tickets", "id,impianto_id", "id", ticketIds),
        tutteLePagine<Riga>("assistenza_lavorazioni", "id,ticket_id,nome,stato,dal,al,posizione", "ticket_id", ticketIds),
      ]);
      const impianti = [...new Set(tickets.map((t: { impianto_id: string | null }) => t.impianto_id).filter(Boolean))] as string[];
      const manutenzioni = impianti.length ? await tutteLePagine<Riga>("manutenzione_lavorazioni", "id,impianto_id,nome,stato,dal,al,posizione", "impianto_id", impianti) : [];
      const ordine = (a: Riga, b: Riga) => a.posizione - b.posizione || a.id.localeCompare(b.id);
      const mappa = (f: Riga, ticketId: string): FaseGiorno & { ticketId: string } => ({ id: f.id, orderId: ticketId, ticketId, nome: f.nome, stato: f.stato, attivaOggi: !!f.dal && f.dal <= giorno && (f.al ?? f.dal) >= giorno, percentuale: f.stato === "completata" ? 100 : 0, dal: f.dal, al: f.al, note: null });
      signal.throwIfAborted();
      return [...assistenze.sort(ordine).map((f: Riga) => mappa(f, f.ticket_id!)), ...tickets.flatMap((t: { id: string; impianto_id: string | null }) => manutenzioni.filter((f: Riga) => !!t.impianto_id && f.impianto_id === t.impianto_id).sort(ordine).map((f: Riga) => mappa(f, t.id)))];
    },
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always",
  });
  return { ...query,
    data: enabled && !query.isFetching && !query.isError ? query.data : undefined,
    refetch: async () => { if (enabled && !query.isFetching) return query.refetch(); },
  };
}

export interface UscitaGrezza extends Omit<UscitaGiorno, "persone"> {
  /** Nomi delle persone previste (profiles), da abbinare al Personale. */
  nomi: { nome: string | null; cognome: string | null }[];
  /** Account di chi ci va: con la programmazione nel database si abbinano per account, non per nome. */
  utenti: string[];
  squadraId?: string | null;
}

type RigaSopralluogo = {
  id: string; code: string | null; address: string | null; address_number: string | null; city: string | null;
  latitude: number | null; longitude: number | null;
  scheduled_at: string | null; duration_minutes: number | null; notes: string | null; order_id: string | null; technician_id: string | null;
  contact_id: string | null; client_id: string | null;
  order: { order_code: string | null; client_name: string | null; client_company: string | null; cliente?: RigaCommessa["cliente"] } | null;
  survey_assignees: { user_id: string }[] | null;
};
type RigaAssistenza = {
  id: string; subject: string; indirizzo_intervento: string | null; data_intervento_prevista: string | null;
  durata_ore: number | null; lat_intervento: number | null; lng_intervento: number | null;
  order_id: string | null; assigned_to: string | null; squadra_id: string | null; tipo: string | null;
  customer: { first_name: string | null; last_name: string | null } | null;
};

/** Dal giorno prima a due dopo, in UTC: il giorno civile di Roma si decide riga per riga. */
const finestraUtc = (giorno: string) => [`${spostaGiorno(giorno, -1)}T00:00:00Z`, `${spostaGiorno(giorno, 2)}T00:00:00Z`] as const;

type NomePersona = { nome: string | null; cognome: string | null };

/** I nomi degli account: servono solo dove manca l'abbinamento esatto, quindi senza si va avanti. */
async function nomiDegliUtenti(ids: (string | null)[]): Promise<Map<string, NomePersona>> {
  const utenti = [...new Set(ids.filter((x): x is string => !!x))];
  if (!utenti.length) return new Map();
  const { data } = await supabase.from("profiles").select("id, first_name, last_name").in("id", utenti);
  return new Map((data ?? []).map((p) => [p.id, { nome: p.first_name, cognome: p.last_name }]));
}

/**
 * Da chi si va per un sopralluogo senza commessa: il contatto del CRM o il cliente in anagrafica (sopralluogo → nome).
 * Senza, la scheda diceva solo «Sopralluogo». Di contorno: se non si legge, il sopralluogo resta in giornata.
 */
async function clientiDeiSopralluoghi(companyId: string, righe: readonly RigaSopralluogo[]): Promise<Map<string, string>> {
  const unici = (ids: (string | null)[]) => [...new Set(ids.filter((x): x is string => !!x))];
  const contatti = unici(righe.map((s) => s.contact_id)), clienti = unici(righe.map((s) => s.client_id));
  const [daCrm, daAnagrafica] = await Promise.all([
    contatti.length ? supabase.from("marketing_contacts").select("id, first_name, last_name, company_name").eq("company_id", companyId).in("id", contatti) : { data: [] },
    clienti.length ? supabase.from("profiles").select("id, first_name, last_name, business_name").in("id", clienti) : { data: [] },
  ]);
  const nomi = new Map<string, string | null | undefined>([
    ...(daCrm.data ?? []).map((c) => [c.id, `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.company_name?.trim()] as const),
    ...(daAnagrafica.data ?? []).map((c) => [c.id, nomeDelCliente({ ...c, phone: null })] as const),
  ]);
  return new Map(righe.flatMap((s) => {
    const nome = nomi.get(s.contact_id ?? "") || nomi.get(s.client_id ?? "") || nomeDelCliente(s.order?.cliente);
    return nome ? [[s.id, nome] as const] : [];
  }));
}

/**
 * Sopralluoghi e assistenze (interventi tecnici) in programma quel giorno, con
 * i nomi di chi ci va. Le persone si abbinano al Personale per nome: il legame
 * persona↔account (hr_profili.user_id) lo legge solo l'amministratore.
 * Due letture separate: se una non risponde, l'altra si vede lo stesso.
 */
function useUsciteDelGiorno(companyId: string | null, giorno: string) {
  const sopralluoghi = useQuery({
    queryKey: ["programmazione", "uscite", companyId, giorno, "sopralluoghi"],
    queryFn: async (): Promise<UscitaGrezza[]> => {
      const [da, a] = finestraUtc(giorno);
      const righe = righeDi(await supabase
        .from("surveys")
        .select("id, code, address, address_number, city, latitude, longitude, scheduled_at, duration_minutes, notes, order_id, technician_id, contact_id, client_id, order:orders!surveys_order_id_fkey(order_code, client_name, client_company, cliente:profiles!orders_customer_id_fkey(first_name, last_name, business_name)), survey_assignees(user_id)")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .neq("status", "cancelled")
        .gte("scheduled_at", da)
        .lt("scheduled_at", a)
        .limit(200)) as unknown as RigaSopralluogo[];
      const [nomi, clienti] = await Promise.all([
        nomiDegliUtenti(righe.flatMap((s) => [s.technician_id, ...(s.survey_assignees ?? []).map((x) => x.user_id)])),
        clientiDeiSopralluoghi(companyId!, righe),
      ]);
      const out: UscitaGrezza[] = [];
      for (const s of righe) {
        if (!s.scheduled_at) continue;
        const { giorno: g, ora: h } = giornoOraRoma(s.scheduled_at);
        if (g !== giorno) continue;
        const chi = [...new Set([...(s.survey_assignees ?? []).map((x) => x.user_id), ...(s.technician_id ? [s.technician_id] : [])])];
        out.push({
          id: s.id,
          tipo: "sopralluogo",
          titolo: s.order?.client_company || s.order?.client_name || clienti.get(s.id) || "Sopralluogo",
          codice: s.code ?? s.order?.order_code ?? null,
          orderId: s.order_id,
          indirizzo: [[s.address, s.address_number].filter(Boolean).join(" "), s.city].filter(Boolean).join(", ") || null,
          inizio: h,
          fine: s.duration_minutes ? aggiungiMinuti(h, s.duration_minutes) : null,
          note: s.notes,
          punto: punto(s.latitude, s.longitude),
          nomi: chi.map((id) => nomi.get(id)).filter((x): x is NomePersona => !!x),
          utenti: chi,
        });
      }
      return out;
    },
    enabled: !!companyId,
    staleTime: 60_000,
    ...FONTE,
  });
  const assistenze = useQuery({
    queryKey: ["programmazione", "uscite", companyId, giorno, "assistenze"],
    queryFn: async (): Promise<UscitaGrezza[]> => {
      const [da, a] = finestraUtc(giorno);
      const righe = righeDi(await supabase
        .from("tickets")
        .select("id, subject, indirizzo_intervento, data_intervento_prevista, durata_ore, lat_intervento, lng_intervento, order_id, assigned_to, squadra_id, tipo, customer:profiles!tickets_customer_id_fkey(first_name, last_name)")
        .eq("company_id", companyId!)
        .not("status", "in", STATI_TICKET_FUORI)
        .gte("data_intervento_prevista", da)
        .lt("data_intervento_prevista", a)
        .limit(200)) as unknown as RigaAssistenza[];
      const nomi = await nomiDegliUtenti(righe.map((t) => t.assigned_to));
      const out: UscitaGrezza[] = [];
      for (const t of righe) {
        if (!t.data_intervento_prevista) continue;
        const mezzanotte = /T00:00(:00)?(\.0+)?(Z|\+00(:00)?)$/.test(t.data_intervento_prevista);
        const { giorno: g, ora: h } = mezzanotte
          ? { giorno: t.data_intervento_prevista.slice(0, 10), ora: null }
          : giornoOraRoma(t.data_intervento_prevista);
        if (g !== giorno) continue;
        const cliente = [t.customer?.first_name, t.customer?.last_name].filter(Boolean).join(" ");
        out.push({
          id: t.id,
          tipo: "manutenzione",
          titolo: cliente ? `${cliente} — ${t.subject}` : t.subject,
          codice: t.tipo === "emergenza" ? "Emergenza" : "Assistenza",
          orderId: t.order_id,
          indirizzo: t.indirizzo_intervento,
          inizio: h,
          fine: h && t.durata_ore != null && t.durata_ore > 0 ? aggiungiMinuti(h, Math.round(t.durata_ore * 60)) : null,
          note: null,
          punto: punto(t.lat_intervento, t.lng_intervento),
          nomi: t.assigned_to && nomi.get(t.assigned_to) ? [nomi.get(t.assigned_to)!] : [],
          utenti: t.assigned_to ? [t.assigned_to] : [],
          squadraId: t.squadra_id,
        });
      }
      return out;
    },
    enabled: !!companyId,
    staleTime: 60_000,
    ...FONTE,
  });
  const righe = useMemo(() => [...(sopralluoghi.data ?? []), ...(assistenze.data ?? [])], [sopralluoghi.data, assistenze.data]);
  return { sopralluoghi, assistenze, righe };
}

/** Squadre esterne e subappaltatori attivi. */
function useEsterni(companyId: string | null) {
  return useQuery({
    queryKey: ["programmazione", "esterni", companyId],
    queryFn: async (): Promise<EsternoGiorno[]> => {
      const righe = righeDi(await supabase.from("external_teams").select("id, name, color, phone").eq("company_id", companyId!).eq("kind", "esterna").eq("is_active", true).order("name"));
      return righe.map((t) => ({ id: t.id, nome: t.name, colore: t.color, telefono: t.phone }));
    },
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    ...FONTE,
  });
}

/** Merce in arrivo il giorno prima e quel giorno (ordini inviati o confermati). */
function useMerceDelGiorno(companyId: string | null, giorno: string) {
  return useQuery({
    queryKey: ["programmazione", "merce", companyId, giorno],
    queryFn: async (): Promise<MerceGiorno[]> => {
      type Riga = { id: string; oda_number: string; order_id: string | null; expected_delivery_date: string; delivery_address: string | null; fornitore: { name: string } | null; magazzino: { name: string; address: string | null } | null };
      const righe = righeDi<Riga>(await dbLibero
        .from("purchase_orders")
        .select("id, oda_number, order_id, expected_delivery_date, delivery_address, fornitore:suppliers!purchase_orders_supplier_id_fkey(name), magazzino:warehouses!purchase_orders_delivery_warehouse_id_fkey(name, address)")
        .eq("company_id", companyId)
        .in("status", ["inviato", "confermato"])
        .gte("expected_delivery_date", spostaGiorno(giorno, -1))
        .lte("expected_delivery_date", giorno)
        .limit(100));
      return righe.map((r) => ({
        id: r.id, numero: r.oda_number, orderId: r.order_id, fornitore: r.fornitore?.name ?? null, giorno: r.expected_delivery_date,
        magazzino: r.magazzino?.name ?? null, magazzinoIndirizzo: r.magazzino?.address ?? null, indirizzo: r.delivery_address,
      }));
    },
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    ...FONTE,
  });
}

export interface PersonaExtra {
  abilitazioni: string[];
  haApp: boolean;
  telefono: string | null;
  /** Solo per chi ha il permesso «Costi». */
  costoOrario: number | null;
}

/**
 * Abilitazioni (dai corsi del Personale), app e costo orario: vengono da
 * programmazione_persone_extra (migrazione). Senza, niente abilitazioni né costi.
 */
function usePersoneExtra(companyId: string | null) {
  const auth = useAuth();
  const permissions = usePermissions();
  const mostraCosti = tariffePersonaleVisibili(permissions);
  return useQuery({
    queryKey: ["programmazione", "persone-extra", companyId, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, permissions.actionPermissionsRevision, mostraCosti],
    queryFn: async (): Promise<Map<string, PersonaExtra> | null> => {
      if (programmazioneAssente()) return null;
      const { data, error } = await dbLibero.rpc("programmazione_persone_extra", { p_company_id: companyId });
      if (error) {
        if (funzioneMancante(error)) { segnaProgrammazioneAssente(); return null; }
        if (tipoErrore(error) === "permesso") return null;
        throw error;
      }
      const out = new Map<string, PersonaExtra>();
      for (const r of (data ?? []) as { hr_profilo_id: string; titoli: string[] | null; ha_app: boolean; telefono: string | null; costo_orario: number | null }[]) {
        out.set(r.hr_profilo_id, { abilitazioni: abilitazioniDaTitoli(r.titoli ?? []), haApp: r.ha_app, telefono: r.telefono, costoOrario: mostraCosti ? r.costo_orario : null });
      }
      return out;
    },
    enabled: !!companyId,
    staleTime: 10 * 60_000,
    ...FONTE,
  });
}

/** Il capocantiere attuale delle commesse (order_campo_assignments.is_capocantiere), con il nome. */
function useCapiCommesse(companyId: string | null, orderIds: string[]) {
  const chiave = [...orderIds].sort().join(",");
  return useQuery({
    queryKey: ["programmazione", "capi", companyId, chiave],
    queryFn: async () => righeDi<{ order_id: string; user_id: string; profile: { first_name: string | null; last_name: string | null } | null }>(await dbLibero
      .from("order_campo_assignments")
      .select("order_id, user_id, profile:profiles!order_campo_assignments_user_id_fkey(first_name, last_name)")
      .eq("company_id", companyId)
      .eq("is_capocantiere", true)
      .in("order_id", orderIds)),
    enabled: !!companyId && orderIds.length > 0,
    staleTime: 60_000,
    ...FONTE,
  });
}

/**
 * Le commesse che stanno in giornata ma non fra quelle del giorno: aggiunte a mano, oppure chiuse dopo averla preparata.
 * Dà le stesse informazioni delle altre (posizione, date, cliente) e dice se la commessa intanto è stata chiusa.
 */
export function usePuntiCommesse(companyId: string | null, ids: string[]) {
  const chiave = [...ids].sort().join(",");
  return useQuery({
    queryKey: ["programmazione", "punti", companyId, chiave],
    queryFn: async ({ client }): Promise<Map<string, CommessaGiorno>> => {
      const [fasi, { data, error }] = await Promise.all([fasiChiuseDi(client, companyId!), commesseDi(companyId!, SELECT_COMMESSA).in("id", ids)]);
      if (error) throw error;
      return new Map(((data ?? []) as RigaCommessa[]).map((r) => [r.id, commessaDaRiga(r, fasi)]));
    },
    enabled: !!companyId && ids.length > 0,
    // Aggiungendone una cambia la chiave: finché non risponde restano quelle di prima, invece di sparire tutte.
    placeholderData: (prima, letta) => letta?.queryKey[2] === companyId ? prima : undefined,
    staleTime: 60_000,
  });
}

/** Piccola pagina con una riga sentinella, senza conteggio totale costoso. */
export const CERCA_COMMESSE_PER_PAGINA = 12;

/** Ricerca commesse autorizzate da aggiungere alla giornata. */
export function useCercaCommesse(testo: string, { enabled: requested = true, pagina = 0, stato = "aperti", recenti = false }: {
  enabled?: boolean;
  pagina?: number;
  stato?: "aperti" | "tutti";
  recenti?: boolean;
} = {}) {
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const permissions = usePermissions();
  const enabled = requested && !!companyId && !!auth.user?.id && auth.effectiveCompany?.id === companyId && !!permissions.canViewOrders && !permissions.isLoading && !permissions.loadError;
  const q = testo.trim().replace(/[%,()"\\]/g, " ").trim();
  const paginaSicura = Number.isSafeInteger(pagina) && pagina >= 0 && Number.isSafeInteger(pagina * CERCA_COMMESSE_PER_PAGINA + CERCA_COMMESSE_PER_PAGINA) ? pagina : 0;
  const statoSicuro = stato === "tutti" ? "tutti" : "aperti";
  // Trenta date civili italiane, incluso oggi. Il limite viene convertito in UTC
  // usando l'offset di Roma di quella data, quindi anche al cambio ora legale.
  const primoGiorno = recenti ? spostaGiorno(oggiRoma(), -29) : null;
  const zeroUtc = primoGiorno ? `${primoGiorno}T00:00:00.000Z` : null;
  const oraRoma = zeroUtc ? giornoOraRoma(zeroUtc).ora.split(":").map(Number) : null;
  const sogliaRecenti = zeroUtc && oraRoma ? new Date(new Date(zeroUtc).getTime() - (oraRoma[0] * 60 + oraRoma[1]) * 60_000).toISOString() : null;
  const cercaCliente = !!q && !!permissions.canViewCustomers;
  const queryResult = useQuery({
    queryKey: ["programmazione", "cerca", companyId, auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions), q, paginaSicura, statoSicuro, sogliaRecenti],
    queryFn: async ({ signal, client }) => {
      signal.throwIfAborted();
      const fasi = await fasiChiuseDi(client, companyId!);
      signal.throwIfAborted();
      // Stessa tecnica di embed vuoto dell'elenco Commesse: il filtro cliente
      // resta sul server, senza lookup troncati o lunghe liste UUID nell'URL.
      // L'embed cliente esposto nella riga non viene limitato da questo filtro.
      const campi = cercaCliente ? `${SELECT_COMMESSA},cliente_cerca:profiles!orders_customer_id_fkey()` : SELECT_COMMESSA;
      let query = supabase.from("orders")
        .select(campi)
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("created_at", { ascending: false, nullsFirst: false })
        .order("id", { ascending: false })
        .range(paginaSicura * CERCA_COMMESSE_PER_PAGINA, paginaSicura * CERCA_COMMESSE_PER_PAGINA + CERCA_COMMESSE_PER_PAGINA)
        .setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
      if (sogliaRecenti) query = query.gte("created_at", sogliaRecenti);
      if (cercaCliente) query = query
        .eq("cliente_cerca.company_id", companyId!)
        .or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%,business_name.ilike.%${q}%`, { referencedTable: "cliente_cerca" });
      // La stessa regola della proposta e del server: completate (anche solo per fase), chiuse e annullate non sono cantieri aperti.
      const aperti = filtroCommesseAperte(fasi);
      if (q) {
        const pezzi = [
          `order_code.ilike.%${q}%`,
          `client_name.ilike.%${q}%`,
          `client_company.ilike.%${q}%`,
          `work_address.ilike.%${q}%`,
          `indirizzo_lavori.ilike.%${q}%`,
          `description.ilike.%${q}%`,
          ...(cercaCliente ? ["cliente_cerca.not.is.null"] : []),
        ];
        // Un solo OR della risorsa principale: ricerca e stato devono essere AND.
        query = query.or(statoSicuro === "aperti" ? `and(${aperti},or(${pezzi.join(",")}))` : pezzi.join(","));
      } else if (statoSicuro === "aperti") query = query.or(aperti);
      const { data, error } = await query;
      signal.throwIfAborted();
      if (error) throw error;
      const righe = (data ?? []) as unknown as RigaCommessa[];
      return { righe: righe.slice(0, CERCA_COMMESSE_PER_PAGINA).map((r) => commessaDaRiga(r, fasi)), hasNext: righe.length > CERCA_COMMESSE_PER_PAGINA };
    },
    enabled,
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always", refetchOnWindowFocus: "always",
  });
  const confermato = enabled && queryResult.isSuccess && !queryResult.isFetching && !queryResult.isError && !queryResult.isPlaceholderData;
  return { ...queryResult,
    data: confermato ? queryResult.data?.righe : undefined,
    hasNext: confermato && queryResult.data?.hasNext === true,
    refetch: async () => {
      if (enabled && !queryResult.isFetching) {
        const esito = await queryResult.refetch();
        return { ...esito, data: !esito.isError && !esito.isFetching ? esito.data?.righe : undefined };
      }
    },
  };
}

export interface GiornataServer {
  letturaVerificata?: boolean;
  esiste: boolean;
  stato: "bozza" | "pubblicata";
  versione: number;
  pubblicata_at: string | null;
  modificata_dopo: boolean;
  /** false = preparata solo in parte da un altro giorno. */
  completa?: boolean;
  interventi: Intervento[];
  utenti: Record<string, string>;
  /** hr_profilo_id → quando ha toccato «Ok, visto». */
  visti?: Record<string, string>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dbLibero = supabase as any;

export async function leggiProgramma(companyId: string | null, giorno: string, signal?: AbortSignal) {
  function leggi(nome: string) {
    const richiesta = dbLibero.rpc(nome, { p_company_id: companyId, p_giorno: giorno });
    return signal ? richiesta.setHeader("x-azienda-scheda", companyId!).abortSignal(signal) : richiesta;
  }
  const risposta = await leggi("programmazione_leggi");
  // Solo l'errore tecnico sulle tabelle RPC-only. I dinieghi applicativi restano definitivi.
  if (risposta.error?.code === "42501" && risposta.error.message === "permission denied for table programmazione_giornate") {
    signal?.throwIfAborted();
    const verificata = await leggi("programmazione_lettura_operativa");
    if (!verificata.error && verificata.data?.letturaVerificata === true) return verificata;
  }
  return risposta;
}

function useAmbitoGiornata(){
  const {user,role,viewAsRole,viewAsUserId}=useAuth();
  return JSON.stringify([user?.id,role,viewAsRole,viewAsUserId]);
}
export const chiaveServer = (companyId: string | null, giorno: string, ambito?:string) => ["programmazione", "server", companyId, giorno,...(ambito?[ambito]:[])] as const;

function segnalaModifica(companyId:string,giorno:string){
  try{localStorage.setItem("programmazione:aggiornata",JSON.stringify([companyId,giorno,Date.now()]));}catch{/* storage disabilitato */}
}

/**
 * La giornata salvata nel database. `null` = il database non ha ancora la
 * programmazione (si lavora nel browser, come prima).
 */
function accessoGiornataNegato(e: unknown) {
  return !!e && typeof e === "object" && "code" in e &&
    ["42501","PT401","PT403","PGRST301","PGRST302"].includes(String(e.code));
}

function useGiornataServer(companyId: string | null, giorno: string) {
  const ambito=useAmbitoGiornata();
  return useQuery({
    queryKey: chiaveServer(companyId, giorno, ambito),
    queryFn: async (): Promise<GiornataServer | null> => {
      if (programmazioneAssente()) return null;
      const { data, error } = await leggiProgramma(companyId, giorno);
      if (error) {
        if (funzioneMancante(error)) { segnaProgrammazioneAssente(); return null; }
        throw error;
      }
      return data as GiornataServer;
    },
    enabled: !!companyId,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    retry: (n, e) => !accessoGiornataNegato(e) && !funzioneMancante(e) && n < 2,
    meta: { silent: true },
  });
}

export function useDatiGiornata(giorno: string) {
  const companyId = useEffectiveCompanyId();
  const serverQ = useGiornataServer(companyId, giorno);
  const oggi = useGiornataOperai(giorno);
  const tutte = usePersoneTutte(companyId);
  const squadreQ = useSquadre();
  const mezziQ = useMezzi();

  const usciteQ = useUsciteDelGiorno(companyId, giorno);
  const esterniQ = useEsterni(companyId);
  const merceQ = useMerceDelGiorno(companyId, giorno);
  const extraQ = usePersoneExtra(companyId);
  const operaiQ = useOperai();
  const fasiPersoneQ = usePrevistiDalleFasi(companyId, giorno);
  const conConsuntivo = giorno <= oggiRoma();

  const personeBase = useMemo(() => {
    const delGiorno = new Map((oggi.data ?? []).map((r) => [r.profilo_id, r]));
    const elenco = tutte.data ?? [];
    const base = elenco.length ? elenco : (oggi.data ?? []).map((r) => ({ id: r.profilo_id, nome: r.nome, cognome: r.cognome, colore_avatar: r.colore_avatar, mansione: r.mansione, operaio: true }));
    return base.map((p) => ({ p, g: delGiorno.get(p.id) }));
  }, [oggi.data, tutte.data]);

  /** Sopralluoghi e assistenze con le persone abbinate per nome. */
  const uscite = useMemo<UscitaGiorno[]>(() => {
    const perNome = new Map<string, string>();
    for (const { p } of personeBase) perNome.set(chiaveNome(p.nome, p.cognome), p.id);
    // Con il database: account → persona, esatto. Senza: per nome e cognome.
    const perUtente = new Map<string, string>();
    for (const [profilo, utente] of Object.entries(serverQ.data?.utenti ?? {})) perUtente.set(utente, profilo);
    return usciteQ.righe.map(({ nomi, utenti, squadraId, ...u }) => ({
      ...u,
      persone: personeConSquadra(perUtente.size
        ? utenti.map((id) => perUtente.get(id)).filter((x): x is string => !!x)
        : nomi.map((n) => perNome.get(chiaveNome(n.nome, n.cognome))).filter((x): x is string => !!x), squadraId, squadreQ.data ?? []),
    }));
  }, [usciteQ.righe, personeBase, serverQ.data, squadreQ.data]);

  const persone = useMemo<PersonaGiorno[]>(() => {
    const conUscite = new Set(uscite.flatMap((u) => u.persone));
    const documenti = new Map((operaiQ.data ?? []).map((o) => [o.id, { scaduti: o.documenti_scaduti ?? 0, prossima: o.prossima_scadenza ?? null }]));
    const schedaOperaio = new Map((operaiQ.data ?? []).map((o) => [o.id, o]));
    const extra = extraQ.data;
    // Un incarico o la squadra vengono prima; chi non ne ha va sulla fase che ha quel giorno.
    const dallaFase = new Map<string, string>();
    for (const r of fasiPersoneQ.data ?? []) if (r.personaId && !dallaFase.has(r.personaId)) dallaFase.set(r.personaId, r.orderId);
    return personeBase
      .map(({ p, g }): PersonaGiorno => {
        const stato = g ? statoNoto(g.stato) : null;
        const operaio = p.operaio !== false;
        return {
          id: p.id,
          nome: p.nome ?? "",
          cognome: p.cognome ?? "",
          colore: p.colore_avatar ?? null,
          mansione: p.mansione ?? null,
          operaio,
          ruolo: ruoloPersona(operaio, p.mansione, conUscite.has(p.id)),
          squadraId: g?.squadra_id ?? null,
          previstoOrderId: g?.previsto_id ?? dallaFase.get(p.id) ?? null,
          assenza: stato === "assente" || stato === "riposo" ? etichettaGiornata(g?.stato, g?.assenza) : null,
          documenti: documenti.get(p.id) ?? null,
          abilitazioni: extra?.get(p.id)?.abilitazioni ?? [],
          haApp: extra?.get(p.id)?.haApp ?? ("ha_accesso_app" in p ? !!p.ha_accesso_app : schedaOperaio.get(p.id)?.ha_accesso_app ?? false),
          telefono: extra?.get(p.id)?.telefono ?? schedaOperaio.get(p.id)?.telefono ?? null,
          costoOrario: extra?.get(p.id)?.costoOrario ?? null,
          daCompletare: (() => {
            const o = schedaOperaio.get(p.id);
            return !!o && operaio && !o.tipo_contratto && !o.data_assunzione && !(o.documenti_scaduti ?? 0) && !(o.documenti_in_scadenza ?? 0) && !o.prossima_scadenza;
          })(),
          consuntivo: conConsuntivo && g ? { stato: g.stato, cantiereId: g.cantiere_id ?? null, ore: g.ore_lavorate ?? null, rapportino: !!g.rapportino } : null,
        };
      })
      .sort((a, b) => `${a.nome} ${a.cognome}`.localeCompare(`${b.nome} ${b.cognome}`, "it"));
  }, [personeBase, uscite, operaiQ.data, conConsuntivo, extraQ.data, fasiPersoneQ.data]);

  const squadre = useMemo<SquadraGiorno[]>(
    () => (squadreQ.data ?? []).map((s) => ({
      id: s.id,
      nome: s.nome,
      colore: s.colore,
      responsabileId: s.responsabile?.id ?? null,
      componenti: s.componenti.map((c) => c.id),
    })),
    [squadreQ.data],
  );

  const mezzi = useMemo<MezzoGiorno[]>(
    () => (mezziQ.data ?? [])
      .map((m) => ({ id: m.id, nome: m.nome, targa: m.targa ?? null, stato:m.stato, orderId: m.assegnato_order_id ?? null, attrezzatura: m.classe === "attrezzatura" })),
    [mezziQ.data],
  );

  const previste = useMemo(() => [...new Set([...persone.map((p) => p.previstoOrderId), ...(fasiPersoneQ.data ?? []).map((r) => r.orderId)]
    .filter((x): x is string => !!x))], [persone, fasiPersoneQ.data]);
  const commesseQ = useCommesseDelGiorno(companyId, giorno, previste);

  const caricamento = [oggi, tutte, squadreQ, mezziQ, commesseQ, fasiPersoneQ, usciteQ.sopralluoghi, usciteQ.assistenze, serverQ].some(primaLettura);

  const commesse = useMemo(() => commesseQ.data?.commesse ?? [], [commesseQ.data]);
  const capiQ = useCapiCommesse(companyId, commesse.map((c) => c.id));

  const fonti: [nome: string, lettura: Lettura][] = [
    ["persone", oggi], ["cantieri", commesseQ], ["sopralluoghi", usciteQ.sopralluoghi], ["assistenze", usciteQ.assistenze],
    ["squadre", squadreQ], ["mezzi", mezziQ], ["capicantiere", capiQ], ["subappaltatori", esterniQ], ["merce in arrivo", merceQ],
    ["documenti del personale", operaiQ], ["abilitazioni", extraQ], ["elenco del personale", tutte], ["persone sulle fasi", fasiPersoneQ],
  ];
  const letture: Lettura[] = [serverQ, ...fonti.map(([, q]) => q)];
  const guasti = useGuasti(letture);
  // `programmazione_leggi` risponde `null` solo quando la funzione non c'è.
  // Un errore vero (permesso, rete, 500) NON è «migrazione non applicata»:
  // dirlo all'utente, invece di promettere un salvataggio che non avviene.
  const erroreServer = guasti[0];
  const negato = accessoGiornataNegato(erroreServer);
  // La pagina si ferma solo se persone o cantieri del giorno non sono mai arrivati (o l'accesso è stato tolto):
  // una rilettura fallita lascia a schermo quello che c'è, e lo dichiara.
  const ferma = (q: Lettura, e: Error | null) => e && (q.data === undefined || ["permesso", "sessione"].includes(tipoErrore(e))) ? e : null;
  const errore = negato
    ? Object.assign(new Error("Accesso alla giornata non consentito."), { code: (erroreServer as { code?: string }).code })
    : ferma(oggi, guasti[1]) ?? ferma(commesseQ, guasti[2]);

  // Un permesso che manca è una risposta definitiva; il resto si può richiedere.
  const rotta = (k: number) => !!guasti[k] && tipoErrore(guasti[k]) !== "permesso";
  const rotte = letture.filter((_, k) => rotta(k));
  const fontiFerme = fonti.filter((_, k) => rotta(k + 1)).map(([nome]) => nome);
  /** Sopralluoghi o assistenze mai arrivati: la giornata a schermo non è completa e non si salva come tale. */
  const usciteNonLette = usciteQ.sopralluoghi.data === undefined || usciteQ.assistenze.data === undefined;
  // Quello che manca del tutto si richiede da sé ogni minuto, finché la pagina è in primo piano.
  const mancanti = rotte.filter((q) => q === serverQ || q.data === undefined);
  const daRichiedere = useRef<Lettura[]>([]);
  useEffect(() => { daRichiedere.current = mancanti; });
  const mancaQualcosa = mancanti.length > 0;
  useEffect(() => (mancaQualcosa ? avviaIntervalloVisibile(() => richiedi(daRichiedere.current), 60_000) : undefined), [mancaQualcosa]);

  /** Commessa → hr_profili.id del suo capocantiere (per account se c'è il database, altrimenti per nome). */
  const capi = useMemo(() => {
    const perUtente = new Map<string, string>();
    for (const [profilo, utente] of Object.entries(serverQ.data?.utenti ?? {})) perUtente.set(utente, profilo);
    const perNome = new Map(personeBase.map(({ p }) => [chiaveNome(p.nome, p.cognome), p.id]));
    const out = new Map<string, string>();
    for (const r of capiQ.data ?? []) {
      const id = perUtente.get(r.user_id) ?? perNome.get(chiaveNome(r.profile?.first_name, r.profile?.last_name));
      if (id) out.set(r.order_id, id);
    }
    return out;
  }, [capiQ.data, serverQ.data, personeBase]);
  /** hr_profili.id → account (solo col database: serve a «rendi capocantiere della commessa»). */
  const utenteDi = useMemo(() => new Map(Object.entries(serverQ.data?.utenti ?? {})), [serverQ.data]);
  const server = negato ? null : serverQ.data ?? null;
  const esterni = useMemo(() => esterniQ.data ?? [], [esterniQ.data]);
  const merce = useMemo(() => merceQ.data ?? [], [merceQ.data]);
  return { companyId, persone, squadre, mezzi, esterni, merce, capi, utenteDi, conAbilitazioni: !!extraQ.data, conCosti: !!extraQ.data && [...extraQ.data.values()].some((x) => x.costoOrario != null), commesse, cantieriFuori: commesseQ.data?.fuori ?? null, cantieriConclusi: commesseQ.data?.conclusi ?? NESSUNO,
    /** `false`: l'elenco è quello dei soli operai del giorno, e chi non c'è può essere uno che questa persona non vede. */
    elencoCompleto: !!tutte.data?.length,
    /** I subappaltatori non fermano la pagina: finché non sono arrivati non si sa chi manca dall'elenco. */
    elenchiInArrivo: primaLettura(esterniQ),
    /** Rilegge persone, mezzi e subappaltatori presi da più di un minuto. */
    aggiornaElenchi: () => Promise.all([oggi, tutte, mezziQ, esterniQ]
      .filter((q) => Date.now() - Math.max(q.dataUpdatedAt, q.errorUpdatedAt) > 60_000)
      .map((q) => q.refetch({ cancelRefetch: false }))),
    uscite, caricamento, errore, server, erroreServer, nelDatabase: !erroreServer && !!serverQ.data,
    /** La giornata vive nel database, anche nel momento in cui non si riesce a leggerla. */
    condivisa: serverQ.data !== null && !negato,
    fontiFerme, usciteNonLette, riprovaLetture: () => richiedi(rotte), rilettura: rotte.some((q) => q.isFetching) };
}

const CHIAVE_BOZZA = (companyId: string, giorno: string) => `programmazione:${companyId}:${giorno}`;
const CHIAVE_IN_ATTESA = (companyId: string, giorno: string) => `${CHIAVE_BOZZA(companyId, giorno)}:in-attesa`;
type BozzaInAttesa = { versione: number; firma: string };
function leggiInAttesa(companyId: string | null, giorno: string): BozzaInAttesa | null {
  if (!companyId) return null;
  try {
    const r = JSON.parse(localStorage.getItem(CHIAVE_IN_ATTESA(companyId, giorno)) ?? "null") as BozzaInAttesa | null;
    return r && Number.isSafeInteger(r.versione) && r.versione >= 0 && typeof r.firma === "string" ? r : null;
  } catch { return null; }
}

/** Scrive la bozza di un giorno (per «Ripeti nei prossimi giorni»). */
export function salvaBozza(companyId: string, g: Giornata) {
  try { localStorage.setItem(CHIAVE_BOZZA(companyId, g.giorno), JSON.stringify(g)); } catch { /* spazio pieno */ }
}

export function leggiBozza(companyId: string | null, giorno: string): Giornata | null {
  if (!companyId) return null;
  try {
    const raw = localStorage.getItem(CHIAVE_BOZZA(companyId, giorno));
    if (!raw) return null;
    const g = JSON.parse(raw) as Giornata;
    return g && Array.isArray(g.interventi) ? g : null;
  } catch {
    return null;
  }
}

/**
 * La giornata in preparazione: se c'è una bozza la riprende, altrimenti parte
 * dalla proposta (squadre + commesse in calendario). Ogni modifica si salva
 * nel browser, così un ricarico non fa perdere il lavoro.
 */
/**
 * Due persone sullo stesso giorno: il database rifiuta la scrittura vecchia.
 * `programmazione_salva` e `programmazione_pubblica` alzano `PT409`; si
 * accetta anche `40001` (serialization_failure) nel caso la funzione venga
 * riscritta usando il codice standard di Postgres.
 */
export function conflittoDiVersione(e: unknown): boolean {
  const x = e as { code?: string } | null;
  return x?.code === "PT409" || x?.code === "40001";
}

export type StatoSalvataggio = "salvato" | "in_corso" | "errore" | "conflitto";

/** Una giornata non arrivata per colpa della rete, con la versione da cui era partita. */
type Invio = { g: Giornata; versione: number };
/** Gli appunti rifiutati non restano in coda: si ripetono da lì, non da soli. */
const NOTA_NON_APPLICATA = Object.assign(new Error("Gli appunti non sono stati applicati: ripeti da lì."), { code: "P0001" });
/** Azienda, giorno e chi sta guardando: la stessa chiave per errori, tentativi e stato del salvataggio. */
const chiaveGiorno = (companyId: string | null, giorno: string, ambito: string) => `${companyId ?? ""}:${giorno}:${ambito}`;
const DATABASE_FERMO = "Il database non risponde: nessuna giornata è stata cambiata. Riprova fra poco.";
const senza = <T,>(chiave: string) => (x: Map<string, T>) => {
  if (!x.has(chiave)) return x;
  const out = new Map(x);
  out.delete(chiave);
  return out;
};

export function useBozzaGiornata(giorno: string) {
  const ambito=useAmbitoGiornata();
  const {read, save: salvaModalita} = useModalita();
  const config = read.data?.attiva ? read.data : null;
  const origine = config?.origine ?? "automatica";
  const dati = useDatiGiornata(giorno);
  const { companyId, caricamento, server, erroreServer, nelDatabase, condivisa, usciteNonLette } = dati;
  const qc = useQueryClient();
  const chiave = `${companyId ?? ""}:${giorno}:${ambito}`;
  // La storia (annulla / rifai) sta nello stato stesso: una modifica = una voce.
  const [stato, setStato] = useState<{ chiave: string; g: Giornata; daBozza: boolean; daProposta: boolean; passato: Giornata[]; futuro: Giornata[] } | null>(null);
  // Uno stato per giorno: un altro giorno che si rimanda da sé non deve far dire «Salvo…» a quello aperto.
  const [salvataggi, segnaSalvataggio] = useState<ReadonlyMap<string, StatoSalvataggio>>(() => new Map());
  const setSalvataggio = useCallback((nuovo: StatoSalvataggio, k: string) => segnaSalvataggio((m) => m.get(k) === nuovo ? m : new Map(m).set(k, nuovo)), []);
  const inCorso = salvataggi.get(chiave) === "in_corso";
  const [pubblicando, setPubblicando] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conferme = useRef(new WeakMap<Giornata,{nota:number;comando:boolean;versione:number}>());
  const daSalvare = useRef<Giornata | null>(null);
  const catena = useRef<Promise<unknown>>(Promise.resolve());
  const erroriSalvataggio = useRef(new Map<string, unknown>());
  const [erroriVisibili, setErroriVisibili] = useState<Map<string, unknown>>(() => new Map());
  /** Le giornate da rimandare da sole, per giorno. Chi ne manda una più nuova toglie quella vecchia. */
  const falliti = useRef(new Map<string, Invio>());
  /** Gli invii rimasti senza risposta: il server può averli presi lo stesso. */
  const senzaRisposta = useRef(new Map<string, Invio[]>());
  /** I giorni a cui mancano sopralluoghi o assistenze: si salvano come preparati in parte. */
  const incomplete = useRef(new Map<string, boolean>());
  useEffect(() => { incomplete.current.set(chiave, usciteNonLette && origine === "automatica"); }, [chiave, usciteNonLette, origine]);
  const ultimaRichiestaMultipla = useRef<{ firma: string; richiesta: string; versioni?: Record<string, number> } | null>(null);

  const proposta = useMemo(
    () => (caricamento ? null : proponiGiornata({ giorno, commesse: dati.commesse, persone: dati.persone, squadre: dati.squadre, mezzi: dati.mezzi, uscite: dati.uscite, capi: dati.capi })),
    [caricamento, giorno, dati.commesse, dati.persone, dati.squadre, dati.mezzi, dati.uscite, dati.capi],
  );
  // Finché non si tocca niente: quella nel database, altrimenti la bozza del browser, altrimenti la proposta.
  const bozza = useMemo(() => leggiBozza(companyId, giorno), [companyId, giorno]);
  const recupero = leggiInAttesa(companyId, giorno);
  const recuperabile = !!recupero;
  const dalServer: Giornata | null = server?.esiste ? { giorno, interventi: server.interventi, parziale: server.completa === false } : null;
  // Se un altro giorno fallisce, un salvataggio riuscito altrove non deve
  // cancellarne l'errore o nascondere la copia di sicurezza tornando indietro.
  const salvata = (recupero || erroriVisibili.has(chiave)) && bozza ? bozza : dalServer ?? bozza;
  // Una giornata preparata solo in parte (da «fisso fino a fine lavori») si completa con la proposta.
  const iniziale = inizializza(proposta, salvata, origine);
  const mia = stato?.chiave === chiave ? stato : null;
  const giornata = accessoGiornataNegato(dati.erroreServer) || dati.caricamento ? null : mia ? mia.g : iniziale;
  // Le altre schede comunicano soltanto la data. Il contenuto si rilegge con i permessi correnti.
  useEffect(()=>{
    if(!companyId||!nelDatabase)return;
    const aggiorna=(e:StorageEvent)=>{
      if(e.key!=="programmazione:aggiornata"||!e.newValue)return;
      try{
        const [azienda,data]=JSON.parse(e.newValue);
        if(azienda!==companyId)return;
        void qc.invalidateQueries({queryKey:["programmazione","cruscotto",companyId]});
        void qc.invalidateQueries({queryKey:["programmazione","preparata",companyId,data]});
        if(data!==giorno||daSalvare.current||inCorso||pubblicando||leggiInAttesa(companyId,giorno)||erroriSalvataggio.current.has(chiave))return;
        setStato(st=>st?.chiave===chiave&&!st.daBozza?null:st);
        void qc.invalidateQueries({queryKey:chiaveServer(companyId,giorno,ambito)});
      }catch{/* evento non pertinente */}
    };
    window.addEventListener("storage",aggiorna);
    return ()=>window.removeEventListener("storage",aggiorna);
  },[companyId,config,nelDatabase,giorno,inCorso,pubblicando,qc,chiave,ambito]);
  const daBozza = mia ? mia.daBozza : !!(salvata && (!salvata.parziale || origine !== "automatica"));
  const propostaInUso = origine === "automatica" && (!salvata || !!salvata.parziale);
  // Che cosa la proposta ha lasciato fuori interessa finché si lavora su di lei, anche dopo la prima modifica:
  // riaperta domani, questa è una giornata preparata da qualcuno e non deve più niente alla proposta.
  const daProposta = mia ? mia.daProposta : propostaInUso;

  /** Manda una giornata al database, una richiesta alla volta. `vista`: la versione da cui era partita, se è un nuovo tentativo. */
  const invia = useCallback((g: Giornata, vista?: number): Promise<unknown> => {
    if (!companyId) return catena.current;
    const chiaveQ = chiaveServer(companyId, g.giorno, ambito);
    const chiaveTentativo = chiaveGiorno(companyId, g.giorno, ambito);
    const conferma = conferme.current.get(g);
    let versioneAttesa = vista ?? 0;
    // Subito, e di nuovo quando tocca a lei: un tentativo vecchio non deve passare sopra a questa.
    falliti.current.delete(chiaveTentativo);
    const richiesta = catena.current.then(async () => {
      falliti.current.delete(chiaveTentativo);
      setSalvataggio("in_corso", chiaveTentativo);
      const precedente=erroriSalvataggio.current.get(chiaveTentativo);
      if(conflittoDiVersione(precedente))throw precedente;
      const prima = qc.getQueryData<GiornataServer | null>(chiaveQ);
      // Finché mancano sopralluoghi o assistenze la giornata nuova è «preparata in parte»: quando si rileggono
      // rientrano da soli. Una giornata già salvata intera resta intera.
      const parziale = !!g.parziale || (!(prima?.esiste && prima.completa !== false) && incomplete.current.get(chiaveTentativo) === true);
      const manda = async (versione: number): Promise<number> => {
        if (!conferma && prima?.letturaVerificata)
          return (await salvaGiornate(dbLibero, companyId, [parziale === !!g.parziale ? g : { ...g, parziale }], {versioni:{[g.giorno]:versione}})).versioni[g.giorno];
        const { data, error } = conferma ? await dbLibero.rpc("programmazione_conferma_nota",{
          p_company_id:companyId,p_giorno:g.giorno,p_nota:conferma.nota,p_versione:conferma.versione,p_interventi:g.interventi,p_comando:conferma.comando
        }) : await dbLibero.rpc("programmazione_salva", {
          p_company_id: companyId, p_giorno: g.giorno, p_interventi: g.interventi, p_versione: versione, p_completa: !parziale,
        });
        if (error) throw error;
        return data as number;
      };
      /** «Versione cambiata» può essere la nostra stessa scrittura, se la rete è caduta prima della risposta. */
      const riconosci = async (): Promise<{ versione: number; uguale: boolean } | null> => {
        const { data, error } = await leggiProgramma(companyId, g.giorno);
        const la = data as GiornataServer | null;
        if (error || !la?.esiste) return null;
        if (stessiInterventi(la.interventi, g.interventi)) return { versione: la.versione, uguale: (la.completa !== false) === !parziale };
        const mia = senzaRisposta.current.get(chiaveTentativo)?.some((x) => la.versione === x.versione + 1 && stessiInterventi(la.interventi, x.g.interventi));
        return mia ? { versione: la.versione, uguale: false } : null;
      };
      const partenza = leggiInAttesa(companyId, g.giorno)?.versione ?? vista ?? prima?.versione ?? 0;
      versioneAttesa = partenza;
      let versione: number;
      try {
        versione = await manda(versioneAttesa);
      } catch (e) {
        if (conferma || !conflittoDiVersione(e)) throw e;
        const nostra = await riconosci();
        if (!nostra) throw e;
        versioneAttesa = nostra.versione;
        versione = nostra.uguale ? nostra.versione : await manda(nostra.versione);
      }
      if(conferma){
        if(!leggiInAttesa(companyId,g.giorno)) salvaBozza(companyId,g);
        conferme.current.delete(g);
        void qc.invalidateQueries({queryKey:["appunti",companyId],predicate:q=>q.queryKey[3]===g.giorno});
      }
      erroriSalvataggio.current.delete(chiaveTentativo);
      senzaRisposta.current.delete(chiaveTentativo);
      setErroriVisibili(senza(chiaveTentativo));
      try {
        const adesso = leggiInAttesa(companyId, g.giorno);
        if (adesso?.firma === JSON.stringify(g)) localStorage.removeItem(CHIAVE_IN_ATTESA(companyId, g.giorno));
        else if (adesso && adesso.versione === partenza) localStorage.setItem(CHIAVE_IN_ATTESA(companyId, g.giorno), JSON.stringify({ ...adesso, versione }));
      } catch { /* La copia di sicurezza rimane; il database è stato confermato. */ }
      qc.setQueryData<GiornataServer | null>(chiaveQ, (x) => x ? { ...x, esiste: true, completa: !parziale, versione, interventi: g.interventi, modificata_dopo: x.stato === "pubblicata" } : x);
      // Salvata senza essere mai riusciti a leggerla: adesso si rilegge.
      if (!prima) void qc.invalidateQueries({ queryKey: chiaveQ, exact: true });
      setSalvataggio(daSalvare.current?.giorno === g.giorno ? "in_corso" : "salvato", chiaveTentativo);
      // Il database ha confermato proprio la giornata a schermo: non è più una bozza da riconciliare
      // (prima restava tale fino a ricaricare la pagina, e «Riepilogo e messaggio» restava spento).
      setStato((st) => (st && st.g === g && st.daBozza ? { ...st, daBozza: false } : st));
      segnalaModifica(companyId,g.giorno);
      void qc.invalidateQueries({ queryKey: ["programmazione","cruscotto",companyId] });
      void qc.invalidateQueries({ queryKey: ["programmazione", "riepilogo", companyId] });
      void qc.invalidateQueries({ queryKey: ["programmazione", "preparata", companyId, g.giorno] });
    }).catch((error: unknown) => {
      if(conferma){
        // Una proposta rifiutata non deve entrare nella coda di recupero delle modifiche manuali.
        setStato(st=>st?.g===g?null:st);
        void qc.invalidateQueries({queryKey:chiaveQ});
        void qc.invalidateQueries({queryKey:["appunti",companyId],predicate:q=>q.queryKey[3]===g.giorno});
      } else if (riprovabile(error)) {
        const invio = { g, versione: versioneAttesa };
        falliti.current.set(chiaveTentativo, invio);
        senzaRisposta.current.set(chiaveTentativo, [...(senzaRisposta.current.get(chiaveTentativo) ?? []), invio].slice(-5));
      }
      erroriSalvataggio.current.set(chiaveTentativo, error);
      setErroriVisibili(x => new Map(x).set(chiaveTentativo, conferma && riprovabile(error) ? NOTA_NON_APPLICATA : error));
      setSalvataggio(conflittoDiVersione(error) ? "conflitto" : "errore", chiaveTentativo);
      throw error;
    });
    // I salvataggi in coda possono ripartire, ma chi aspetta questo tentativo
    // (in particolare Pubblica) riceve l'errore e non pubblica dati precedenti.
    catena.current = richiesta.catch((): undefined => undefined);
    return richiesta;
  }, [ambito, companyId, qc, setSalvataggio]);

  /** Manda al database l'ultima modifica, senza aspettare i 700 ms. */
  const salvaOra = useCallback((): Promise<unknown> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const g = daSalvare.current;
    daSalvare.current = null;
    if (g && companyId) return invia(g);
    return catena.current.then(() => { if (erroriSalvataggio.current.has(chiave)) throw erroriSalvataggio.current.get(chiave); });
  }, [chiave, companyId, invia]);

  /**
   * Quello che non è partito per colpa della rete si rimanda da sé: appena torna la connessione, ogni 20 secondi, al
   * rientro sulla scheda. Fino al 24/12/2026 «Non salvato» restava lì, e la modifica in quel solo browser, finché
   * qualcuno non toccava di nuovo la giornata. Conflitti, permessi e dati rifiutati no: rimandarli uguali non serve.
   */
  const rimanda = useCallback(() => {
    for (const [k, { g, versione }] of [...falliti.current]) {
      // Solo la stessa azienda e la stessa persona; se il giorno ha una modifica più nuova in partenza, ci pensa lei.
      if (k === chiaveGiorno(companyId, g.giorno, ambito) && daSalvare.current?.giorno !== g.giorno) void invia(g, versione).catch((): void => undefined);
    }
  }, [ambito, companyId, invia]);
  const daRimandare = [...erroriVisibili.values()].some(riprovabile);
  useEffect(() => {
    if (!daRimandare) return;
    const ferma = avviaIntervalloVisibile(rimanda, 20_000);
    window.addEventListener("online", rimanda);
    return () => { ferma(); window.removeEventListener("online", rimanda); };
  }, [daRimandare, rimanda]);

  const persisti = useCallback((g: Giornata) => {
    if (!companyId) return;
    if(!conferme.current.has(g)) try {
      const firma = JSON.stringify(g);
      localStorage.setItem(CHIAVE_BOZZA(companyId, g.giorno), firma);
      if (condivisa) localStorage.setItem(CHIAVE_IN_ATTESA(companyId, g.giorno), JSON.stringify({ firma, versione: leggiInAttesa(companyId, g.giorno)?.versione ?? qc.getQueryData<GiornataServer | null>(chiaveServer(companyId, g.giorno, ambito))?.versione ?? 0 }));
    } catch { /* spazio pieno: resta in memoria */ }
    // Anche se la giornata in questo momento non si legge: se un collega l'ha già preparata, il server rifiuta e si sceglie.
    if (condivisa) {
      daSalvare.current = g;
      // Nei 700 ms prima dell'invio la copia «in attesa» c'è già: senza questo la pagina
      // diceva «Non salvato: controlla la connessione» dopo ogni modifica.
      setSalvataggio("in_corso", chiaveGiorno(companyId, g.giorno, ambito));
      if (timer.current) clearTimeout(timer.current);
      if(conferme.current.has(g)) queueMicrotask(()=>{if(daSalvare.current===g)void salvaOra().catch((): void => undefined);});
      else timer.current = setTimeout(() => { void salvaOra().catch((): void => undefined); }, 700);
    }
  }, [ambito, companyId, condivisa, salvaOra, setSalvataggio, qc]);

  // Uscendo dalla pagina (o cambiando giorno) l'ultima modifica non deve
  // restare nel timer dei 700 ms: si manda subito.
  useEffect(() => () => { if (daSalvare.current) void salvaOra().catch((): void => undefined); }, [salvaOra]);

  /** `azzeraStoria`: la modifica tocca anche un altro giorno (cantiere spostato), quindi Ctrl+Z qui
   *  rimetterebbe il cantiere anche in questo giorno, creando un doppione. Si riparte da qui. */
  const cambia = useCallback((f: (g: Giornata) => Giornata, opzioni?: { azzeraStoria?: boolean; conferma?: {nota:number;comando:boolean;versione:number} }) => {
    setStato((s) => {
      const mio = s?.chiave === chiave ? s : null;
      const base = mio ? mio.g : iniziale;
      if (!base || !companyId) return s;
      const g = f(base);
      if (g === base) return s;
      if(opzioni?.conferma) conferme.current.set(g,opzioni.conferma);
      persisti(g);
      return { chiave, g, daBozza: true, daProposta: mio ? mio.daProposta : propostaInUso, passato: opzioni?.azzeraStoria ? [] : [...(mio?.passato ?? []), base].slice(-60), futuro: [] };
    });
  }, [chiave, companyId, iniziale, persisti, propostaInUso]);

  const annulla = useCallback(() => {
    setStato((s) => {
      if (!s || s.chiave !== chiave || s.passato.length === 0) return s;
      const g = s.passato[s.passato.length - 1];
      persisti(g);
      return { ...s, g, passato: s.passato.slice(0, -1), futuro: [s.g, ...s.futuro].slice(0, 60) };
    });
  }, [chiave, persisti]);

  const rifai = useCallback(() => {
    setStato((s) => {
      if (!s || s.chiave !== chiave || s.futuro.length === 0) return s;
      const g = s.futuro[0];
      persisti(g);
      return { ...s, g, passato: [...s.passato, s.g], futuro: s.futuro.slice(1) };
    });
  }, [chiave, persisti]);

  const ricominciaDallaProposta = useCallback(() => {
    if (!companyId || !proposta) return;
    localStorage.removeItem(CHIAVE_BOZZA(companyId, giorno));
    localStorage.removeItem(CHIAVE_IN_ATTESA(companyId, giorno));
    setStato((s) => ({ chiave, g: proposta, daBozza: false, daProposta: true, passato: s?.chiave === chiave ? [...s.passato, s.g] : giornata ? [giornata] : [], futuro: [] }));
    if (condivisa) { daSalvare.current = proposta; void salvaOra().catch((): void => undefined); }
  }, [chiave, companyId, giorno, proposta, condivisa, salvaOra, giornata]);

  /** Riprende la giornata dal database (dopo un conflitto). */
  const ricarica = useCallback(async () => {
    daSalvare.current = null;
    setStato(null);
    falliti.current.delete(chiave);
    senzaRisposta.current.delete(chiave);
    erroriSalvataggio.current.delete(chiave);
    setErroriVisibili(senza(chiave));
    if (companyId) localStorage.removeItem(CHIAVE_IN_ATTESA(companyId, giorno));
    setSalvataggio("salvato", chiave);
    await qc.invalidateQueries({ queryKey: chiaveServer(companyId, giorno, ambito) });
  }, [ambito,qc, companyId, giorno, chiave, setSalvataggio]);

  /** Dopo un conflitto: la giornata a schermo va sopra quella che un altro ha salvato nel frattempo.
   *  Prima l'unica uscita era «Ricarica la sua versione», che buttava via le proprie modifiche
   *  (Innovasol, 21/12/2026: due persone sulla stessa giornata, due conflitti in venti minuti). */
  const tieniLaMia = useCallback(async () => {
    if (!companyId || !giornata) return;
    const g = giornata;
    const chiaveQ = chiaveServer(companyId, giorno, ambito);
    await qc.refetchQueries({ queryKey: chiaveQ, exact: true });
    const fresca = qc.getQueryData<GiornataServer | null>(chiaveQ);
    try {
      localStorage.setItem(CHIAVE_IN_ATTESA(companyId, giorno), JSON.stringify({ firma: JSON.stringify(g), versione: fresca?.versione ?? 0 }));
    } catch { /* spazio pieno: vale la versione appena riletta */ }
    erroriSalvataggio.current.delete(chiave);
    setErroriVisibili(senza(chiave));
    daSalvare.current = g;
    await salvaOra();
  }, [ambito, qc, companyId, giorno, chiave, giornata, salvaOra]);

  /** Rilegge la giornata salvata senza toccare quello che c'è a schermo. */
  const rileggi = useCallback(
    () => qc.refetchQueries({ queryKey: chiaveServer(companyId, giorno, ambito), exact: true }),
    [ambito, qc, companyId, giorno],
  );

  /** «Riprova ora»: manda subito le modifiche rimaste indietro, anche quelle di una visita precedente. */
  const riprova = useCallback(async () => {
    if (!companyId) return;
    const fallita = falliti.current.get(chiave);
    const g = fallita?.g ?? (leggiInAttesa(companyId, giorno) ? leggiBozza(companyId, giorno) : null);
    erroriSalvataggio.current.delete(chiave);
    setErroriVisibili(senza(chiave));
    if (!daSalvare.current && !g) { setSalvataggio("salvato", chiave); await rileggi(); return; }
    setSalvataggio("in_corso", chiave);
    await (daSalvare.current || !g ? salvaOra() : invia(g, fallita?.versione)).catch((): void => undefined);
  }, [companyId, giorno, chiave, invia, rileggi, salvaOra, setSalvataggio]);

  /** Pubblica: prima salva quello che manca, poi accessi e notifiche. */
  const pubblica = useCallback(async (): Promise<{ accessi: number; avvisati: number; tolti: number; senza_app: number; persone: number } | null> => {
    if (!companyId || !nelDatabase || !giornata) return null;
    setPubblicando(true);
    try {
      // Una giornata «parziale» a schermo è la proposta completata: se non la si
      // salva, agli operai arriva solo il pezzo memorizzato.
      // Un salvataggio andato male si ritenta qui: senza, «Pubblica» si fermava finché non si toccava qualcosa.
      const daRitentare = erroriSalvataggio.current.has(chiave);
      if (!daSalvare.current && (daRitentare || !mia && (recuperabile || !server?.esiste || server.completa === false))) daSalvare.current = giornata;
      await salvaOra();
      const chiaveQ = chiaveServer(companyId, giorno, ambito);
      const versione = qc.getQueryData<GiornataServer | null>(chiaveQ)?.versione ?? 0;
      const { data, error } = await dbLibero.rpc(config?"programmazione_pubblica_operativa":"programmazione_pubblica", { p_company_id: companyId, p_giorno: giorno, p_versione: versione });
      if (error) throw error;
      qc.setQueryData<GiornataServer | null>(chiaveQ, (x) => x ? { ...x, stato: "pubblicata", modificata_dopo: false, pubblicata_at: new Date().toISOString() } : x);
      segnalaModifica(companyId,giorno);
      void qc.invalidateQueries({ queryKey: ["programmazione","cruscotto",companyId] });
      void qc.invalidateQueries({ queryKey: ["programmazione", "riepilogo", companyId] });
      return data;
    } finally {
      // Una risposta persa può seguire un commit riuscito. Rileggi anche le conferme di lettura.
      void qc.invalidateQueries({queryKey:chiaveServer(companyId,giorno,ambito)});
      setPubblicando(false);
    }
  }, [ambito, chiave, config, companyId, nelDatabase, giornata, server?.esiste, server?.completa, mia, recuperabile, salvaOra, qc, giorno]);

  /** Un altro giorno già preparato (per «Copia il giorno prima»): dal database o dal browser. Con la versione letta:
   *  chi poi lo riscrive la passa a `salvaAltriGiorni`, e se intanto un collega l'ha cambiato non lo sovrascrive. */
  const leggiGiorno = useCallback(async (altro: string): Promise<(Giornata & { versione?: number }) | null> => {
    if (!companyId) return null;
    if (condivisa && !programmazioneAssente()) {
      const { data, error } = await leggiProgramma(companyId, altro);
      if (error) throw error;
      const la = data as GiornataServer | null;
      if (la?.esiste) return { giorno: altro, interventi: la.interventi, parziale: la.completa === false, versione: la.versione };
    }
    return leggiBozza(companyId, altro);
  }, [companyId, condivisa]);

  const verificaBozzePendenti = useCallback(async (giornate: Giornata[]) => {
    if (!companyId) return;
    if (giornate.some(g => g.giorno === giorno) && leggiInAttesa(companyId, giorno)) {
      if (!daSalvare.current) daSalvare.current = leggiBozza(companyId, giorno);
      await salvaOra();
    }
    if (giornate.some(g => leggiInAttesa(companyId, g.giorno)))
      throw new Error("Una giornata contiene modifiche locali non sincronizzate. Aprila e risolvi il salvataggio prima della modifica multipla.");
  }, [companyId, giorno, salvaOra]);
  const verificaAltriGiorni = useCallback(async (giornate: Giornata[]) => {
    if (!companyId || !nelDatabase) throw new Error(erroreServer ? DATABASE_FERMO : "Il controllo delle disponibilità richiede il servizio di programmazione aggiornato.");
    await verificaBozzePendenti(giornate);
    return verificaGiornate(dbLibero, companyId, giornate);
  }, [companyId, erroreServer, nelDatabase, verificaBozzePendenti]);

  /** Tutti i giorni o nessuno: mai sostituire senza la versione osservata. */
  const salvaAltriGiorni = useCallback(async (giornate: Giornata[], opzioni: OpzioniSalvaGiornate = {}) => {
    if (!companyId || !nelDatabase) throw new Error(erroreServer ? DATABASE_FERMO : "La copia sicura di più giornate richiede il servizio di programmazione aggiornato.");
    await verificaBozzePendenti(giornate);
    const firma = JSON.stringify({ companyId, giornate, versioni: opzioni.versioni });
    if (ultimaRichiestaMultipla.current?.firma !== firma) ultimaRichiestaMultipla.current = { firma, richiesta: crypto.randomUUID() };
    const richiesta = ultimaRichiestaMultipla.current;
    if (!richiesta.versioni) richiesta.versioni = opzioni.versioni ?? (await verificaGiornate(dbLibero, companyId, giornate)).versioni;
    const esito = await salvaGiornate(dbLibero, companyId, giornate, { versioni: richiesta.versioni, origineNota: opzioni.origineNota, richiesta: opzioni.richiesta ?? richiesta.richiesta });
    // Copie di sicurezza locali aggiornate soltanto dopo la conferma atomica.
    for (const g of giornate) {
      // Una modifica locale iniziata durante la richiesta deve conservare la propria versione.
      if(!leggiInAttesa(companyId,g.giorno)){
        salvaBozza(companyId,g);
        if(g.giorno===giorno&&!daSalvare.current){
          setStato(st=>st?.chiave===chiave&&!st.daBozza?null:st);
        }
        const key=chiaveServer(companyId,g.giorno,ambito);
        qc.setQueryData<GiornataServer|null>(key,old=>old&&old.versione<esito.versioni[g.giorno]?{...old,esiste:true,completa:!g.parziale,versione:esito.versioni[g.giorno],interventi:g.interventi,modificata_dopo:old.stato==="pubblicata"}:old);
        void qc.invalidateQueries({queryKey:key});
      }
      void qc.invalidateQueries({queryKey:["programmazione","preparata",companyId,g.giorno]});
    }
    for (const g of giornate) segnalaModifica(companyId,g.giorno);
    void qc.invalidateQueries({queryKey:["programmazione","cruscotto",companyId]});
    ultimaRichiestaMultipla.current = null;

    void qc.invalidateQueries({ queryKey: ["programmazione", "riepilogo", companyId] });
    return esito;
  }, [ambito,companyId, erroreServer, giorno, chiave, nelDatabase, qc, verificaBozzePendenti]);

  const puoAnnullare = (mia?.passato.length ?? 0) > 0;
  const puoRifare = (mia?.futuro.length ?? 0) > 0;
  // Solo quello di questo giorno: l'errore di un altro giorno si vede aprendolo (e intanto si rimanda da sé).
  const erroreDelGiorno = erroriVisibili.get(chiave) ?? null;
  const statoDelGiorno: StatoSalvataggio = erroreDelGiorno ? (conflittoDiVersione(erroreDelGiorno) ? "conflitto" : "errore")
    : inCorso ? "in_corso" : recupero ? "errore" : "salvato";
  return { ...dati, config, modalita: { attuale: read.data, salva: salvaModalita.mutate, inCorso: salvaModalita.isPending }, modificata: !!mia, erroreSalvataggio: erroreDelGiorno, riprova, rileggi, propostaAttiva: !mia && propostaInUso, cantieriFuori: daProposta ? dati.cantieriFuori : null, cantieriConclusi: daProposta ? dati.cantieriConclusi : NESSUNO, caricamentoConfig:read.isLoading, erroreConfig:read.isError, configDaLeggere: read.fetchStatus !== "idle" && !read.isSuccess && !read.data, suggerimenti: proposta?.interventi ?? [], giornata, daBozza, cambia, ricominciaDallaProposta, salvataggio: statoDelGiorno, pubblica, pubblicando, ricarica, tieniLaMia, leggiGiorno, salvaAltriGiorni, verificaAltriGiorni, annulla, rifai, puoAnnullare, puoRifare };
}

/**
 * Il meteo del giorno per ogni punto della giornata (open-meteo, come il
 * calendario). Punti vicini (~1 km) condividono la richiesta. Solo da oggi a
 * 16 giorni: oltre non ci sono previsioni.
 */
export function useMeteoPunti(punti: Punto[], giorno: string): Map<string, WeatherDay> & { perData?:(chiave:string,data:string)=>WeatherDay|undefined } {
  const oggi = oggiRoma();
  const attivo = siteForecastAvailable(giorno, oggi);
  const chiavi = [...new Set(punti.map(chiaveMeteo))].slice(0, 30);
  const risposte = useQueries({
    queries: chiavi.map((k) => ({
      queryKey: ["programmazione", "meteo", k, oggi],
      enabled: attivo,
      staleTime: 30 * 60_000,
      retry: 1,
      meta: { silent: true },
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const [lat, lng] = k.split(",");
        const params = new URLSearchParams({
          latitude: lat, longitude: lng, timezone: "Europe/Rome", forecast_days: String(SITE_WEATHER_DAYS),
          daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code",
        });
        const r = await fetchWithTimeout("https://api.open-meteo.com/v1/forecast?" + params.toString(), { signal, timeoutMs: 12_000, context: "weather.programmazione" });
        if (!r.ok) throw new Error("Meteo non disponibile");
        return readSiteForecast(await r.json());
      },
    })),
  });
  const out = new Map<string, WeatherDay>();
  chiavi.forEach((k, idx) => {
    const d = risposte[idx]?.data?.get(giorno);
    if (d) out.set(k, d);
  });
  return Object.assign(out,{perData:(chiave:string,data:string)=>risposte[chiavi.indexOf(chiave)]?.data?.get(data)});
}

export function chiaveMeteo(p: Punto): string {
  return `${Math.round(p.lat * 100) / 100},${Math.round(p.lng * 100) / 100}`;
}


/**
 * The week only presents current, authorized native snapshots. Browser drafts
 * predate actor attribution and cannot certify a programme for another view.
 */
export function useGiornatePreparate(companyId: string | null, giorni: string[], nelDatabase: boolean, mensile=false, uso: "verifica" | "vista" = "verifica") {
  const auth = useAuth();
  const permissions = usePermissions();
  const identityPending = !auth.user?.id || !companyId || permissions.isLoading;
  const allowed = !!companyId && auth.effectiveCompany?.id === companyId && !!permissions.canViewOrders;
  const nativeAvailable = nelDatabase && !programmazioneAssente();
  const enabled = !identityPending && !permissions.loadError && allowed && nativeAvailable;
  const authority = [auth.user?.id, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permissions)];
  // Il mese usa le stesse letture autorizzate della settimana, al massimo sette in parallelo.
  const leggiLimitato = useMemo(()=>{
    const attesa:Array<()=>void>=[];
    let inCorso=0;
    return async (azienda:string|null,data:string,signal:AbortSignal)=>{
      if(inCorso>=7) await new Promise<void>(ok=>attesa.push(ok));
      else inCorso++;
      try {
        signal.throwIfAborted();
        return await leggiProgramma(azienda,data,signal);
      } finally {
        const prossimo=attesa.shift();
        if(prossimo)prossimo();
        else inCorso--;
      }
    };
  },[]);
  const r = useQueries({
    queries: giorni.map((g) => ({
      queryKey: ["programmazione", "preparata", companyId, g, nelDatabase, ...authority],
      enabled,
      staleTime: 0,
      gcTime: 0,
      retry: false,
      refetchOnMount: "always" as const,
      refetchOnWindowFocus: "always" as const,
      refetchInterval: mensile?false as const:60_000,
      refetchIntervalInBackground: false,
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<(Giornata & { versione?: number }) | null> => {
        signal.throwIfAborted();
        const { data, error } = await leggiLimitato(companyId, g, signal);
        signal.throwIfAborted();
        if (error) throw error;
        const snapshot = data as GiornataServer | null;
        if (!snapshot || typeof snapshot.esiste !== "boolean") throw new Error("Il programma della giornata non è verificabile. Riprova.");
        if (!snapshot.esiste) return null;
        if (!Array.isArray(snapshot.interventi) || !Number.isSafeInteger(snapshot.versione) || snapshot.versione < 0)
          throw new Error("Il programma della giornata non è verificabile. Riprova.");
        return { giorno: g, interventi: snapshot.interventi, parziale: snapshot.completa === false, versione: snapshot.versione };
      },
    })),
  });
  const scopeError = identityPending ? null : !allowed || permissions.loadError
    ? new Error("Non puoi consultare il programma di questa azienda.")
    : !nativeAvailable ? new Error("Per verificare la settimana è necessario il database della programmazione. Le bozze del browser non vengono usate.") : null;
  return giorni.map((g, k) => {
    const query = r[k];
    // Solo calendario e lavagna mantengono la versione già letta in questa vista.
    // Condivisione e copie attendono sempre la conferma del server.
    const attesa = !!query?.isFetching && (uso === "verifica" || !query.isFetchedAfterMount);
    const data = enabled && !attesa && query?.isSuccess && !query.isPlaceholderData ? query.data : null;
    return { giorno: g, giornata: data ?? null, caricamento: !!identityPending || enabled && attesa,
      errore: scopeError ?? query?.error ?? null, versione: data?.versione ?? 0 };
  });
}

/** Giorno civile a Roma di un istante (sopralluoghi e assistenze sono salvati in UTC). */
function giornoRoma(istante: string): string {
  return new Date(istante).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
}

/**
 * Quanti cantieri la proposta metterebbe in ciascun giorno di un intervallo, per i giorni non ancora preparati.
 * Stesse fonti e stessa regola della proposta (manodopera_oggi + useCommesseDelGiorno + useUsciteDelGiorno): commesse
 * aperte in calendario con gli stessi tetti, commesse con persone o squadre assegnate in quel periodo, sopralluoghi e
 * assistenze. Poche letture per tutto l'intervallo, non una per giorno. Non conta le assenze: è un «da preparare»,
 * non il numero esatto che si troverà aprendo il giorno.
 */
export function useProposteGiorni(companyId: string | null, dal: string, al: string) {
  return useQuery({
    queryKey: ["programmazione", "proposte-giorni", companyId, dal, al],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async ({ client }): Promise<Record<string, { n: number; commesse: string[] }>> => {
      const da = `${spostaGiorno(dal, -1)}T00:00:00Z`;
      const a = `${spostaGiorno(al, 2)}T00:00:00Z`;
      const fasi = await fasiChiuseDi(client, companyId!);
      const [ord, sop, ass, inc, squ, sulleFasi] = await Promise.all([
        cantieriFra(companyId!, "id, status, current_status_id, fulfillment_status, work_start_date, work_end_date", fasi, dal, al).limit(1000),
        supabase.from("surveys").select("id, scheduled_at").eq("company_id", companyId!).is("deleted_at", null)
          .neq("status", "cancelled").gte("scheduled_at", da).lt("scheduled_at", a).limit(500),
        supabase.from("tickets").select("id, data_intervento_prevista").eq("company_id", companyId!)
          .not("status", "in", STATI_TICKET_FUORI).gte("data_intervento_prevista", da).lt("data_intervento_prevista", a).limit(500),
        supabase.from("order_campo_assignments").select("order_id, data_inizio, data_fine_prevista").eq("company_id", companyId!)
          .or(`data_inizio.is.null,data_inizio.lte.${al}`).or(`data_fine_prevista.is.null,data_fine_prevista.gte.${dal}`).limit(1000),
        supabase.from("squadre_commesse").select("order_id, dal, al").eq("company_id", companyId!)
          .or(`dal.is.null,dal.lte.${al}`).or(`al.is.null,al.gte.${dal}`).limit(1000),
        previstiDalleFasi(companyId!, dal, al).catch((): PrevistoDaFase[] => []),
      ]);
      if (ord.error) throw ord.error;
      const righe = (ord.data ?? []) as RigaCommessa[];
      const periodi = [
        ...(inc.error ? [] : inc.data ?? []).map((x) => ({ id: x.order_id as string, dal: x.data_inizio as string | null, al: x.data_fine_prevista as string | null })),
        ...(squ.error ? [] : squ.data ?? []).map((x) => ({ id: x.order_id as string, dal: x.dal as string | null, al: x.al as string | null })),
        ...sulleFasi.map((x) => ({ id: x.orderId, dal: x.dal as string | null, al: x.al as string | null })),
      ];
      // Un incarico non dice se la commessa è ancora aperta: di quelle fuori dal calendario lo si va a guardare.
      const note = new Map(righe.map((r) => [r.id, r]));
      const daGuardare = [...new Set(periodi.map((x) => x.id))].filter((id) => id && !note.has(id));
      for (let n = 0; n < daGuardare.length; n += 100) {
        const { data, error } = await commesseDi(companyId!, "id, status, current_status_id, fulfillment_status").in("id", daGuardare.slice(n, n + 100));
        if (error) throw error;
        for (const r of (data ?? []) as RigaCommessa[]) note.set(r.id, r);
      }
      const aperte = new Set([...note.values()].filter((r) => !commessaFinita(r, fasi)).map((r) => r.id));
      const out: Record<string, { n: number; commesse: string[] }> = {};
      for (let g = dal; g <= al; g = spostaGiorno(g, 1)) {
        const commesse = new Set(daProporre(righe, g, fasi).flat().map((r) => r.id));
        for (const x of periodi) if (aperte.has(x.id) && (!x.dal || x.dal <= g) && (!x.al || x.al >= g)) commesse.add(x.id);
        out[g] = { n: commesse.size, commesse: [...commesse] };
      }
      // Sopralluoghi e assistenze: una fonte che non si legge (permessi, modulo spento) non ferma il conteggio.
      for (const s of sop.error ? [] : sop.data ?? []) { const g = s.scheduled_at ? giornoRoma(s.scheduled_at) : null; if (g && g in out) out[g].n += 1; }
      for (const t of ass.error ? [] : ass.data ?? []) { const g = t.data_intervento_prevista ? giornoRoma(t.data_intervento_prevista) : null; if (g && g in out) out[g].n += 1; }
      return out;
    },
  });
}
