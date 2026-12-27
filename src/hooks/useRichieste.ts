import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrProfilo, HrRichiesta, RichiestaStato, RichiestaTipo } from "@/types/hr";
import type { TablesInsert } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { aggiornaPresenze } from "@/lib/personale/aggiornaPresenze";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { workingDates } from "@/lib/personale/calendarioLavorativo";
import { readAllPages } from "@/lib/personale/readAllPages";

export type RichiestaWithProfilo = HrRichiesta & {
  profilo?: { id: string; nome: string; cognome: string; colore_avatar: string; reparto: string | null; mansione: string | null };
};

type BalanceProfilo = Pick<HrProfilo, "id" | "ferie_residue" | "permessi_residui_ore" | "rol_residuo_ore" | "ore_giornaliere">;
type OverlapRow = Pick<HrRichiesta, "id" | "tipo" | "stato" | "data_inizio" | "data_fine">;
type HrRichiestaInsert = TablesInsert<"hr_richieste">;
type RpcError = { code?: string; message?: string; details?: string; hint?: string };
type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>;
};

const BLOCKING_ABSENCE_TYPES = new Set<RichiestaTipo>([
  "ferie",
  "permesso",
  "malattia",
  "rol",
  "infortunio",
  "maternita",
  "paternita",
  "lutto",
  "legge_104",
  "sciopero",
  "congedo_studio",
  "smart_working",
  "trasferta",
]);

function isMissingRpcError(error: RpcError | null) {
  if (!error) return false;
  const message = `${error.code ?? ""} ${error.message ?? ""} ${error.details ?? ""} ${error.hint ?? ""}`.toLowerCase();
  return message.includes("pgrst202")
    || message.includes("could not find the function")
    || message.includes("function public.hr_update_richiesta_stato");
}

export async function updateRichiestaStatoRpc({
  id,
  stato,
  noteRisposta,
}: {
  id: string;
  stato: RichiestaStato;
  noteRisposta?: string;
}) {
  const { error } = await (supabase as unknown as RpcClient).rpc("hr_update_richiesta_stato", {
    p_richiesta_id: id,
    p_stato: stato,
    p_note_risposta: noteRisposta ?? null,
  });

  if (!error) return true;
  if (isMissingRpcError(error)) return false;
  throw new Error(error.message || "Aggiornamento richiesta HR non riuscito");
}

export async function annullaRichiestaPersonale(id: string, profiloId: string, companyId: string) {
  const { data, error } = await supabase
    .from("hr_richieste")
    .update({ stato: "annullata", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("profilo_id", profiloId)
    .eq("company_id", companyId)
    .eq("stato", "in_attesa")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

function inclusiveDays(start: string, end: string) {
  const startTime = new Date(`${start}T12:00:00`).getTime();
  const endTime = new Date(`${end}T12:00:00`).getTime();
  return Math.max(1, Math.round((endTime - startTime) / 86_400_000) + 1);
}

function requestedHours(data: Partial<HrRichiesta>, profilo: BalanceProfilo, workDays?: number) {
  if (data.ore_richieste != null) return data.ore_richieste;
  return (workDays ?? inclusiveDays(data.data_inizio!, data.data_fine!)) * Number(profilo.ore_giornaliere || 8);
}

export function assertBalanceAvailable(data: Partial<HrRichiesta>, profilo: BalanceProfilo, workDays?: number) {
  const tipo = data.tipo ?? "ferie";

  if (tipo === "ferie") {
    const requested = workDays ?? inclusiveDays(data.data_inizio!, data.data_fine!);
    const available = Number(profilo.ferie_residue ?? 0);
    if (requested > available) {
      throw new Error(`Ferie residue insufficienti: richiesta ${requested} gg, disponibili ${available} gg`);
    }
  }

  if (tipo === "permesso") {
    const requested = requestedHours(data, profilo, workDays);
    const available = Number(profilo.permessi_residui_ore ?? 0);
    if (requested > available) {
      throw new Error(`Permessi insufficienti: richiesta ${requested}h, disponibili ${available}h`);
    }
  }

  if (tipo === "rol") {
    const requested = requestedHours(data, profilo, workDays);
    const available = Number(profilo.rol_residuo_ore ?? 0);
    if (requested > available) {
      throw new Error(`ROL insufficienti: richiesta ${requested}h, disponibili ${available}h`);
    }
  }
}

export async function assertNoOverlappingRequest({
  companyId,
  profiloId,
  tipo,
  dataInizio,
  dataFine,
  stati,
  excludeId,
}: {
  companyId: string;
  profiloId: string;
  tipo: RichiestaTipo;
  dataInizio: string;
  dataFine: string;
  stati: RichiestaStato[];
  excludeId?: string;
}) {
  if (!BLOCKING_ABSENCE_TYPES.has(tipo)) return;

  let query = supabase
    .from("hr_richieste")
    .select("id, tipo, stato, data_inizio, data_fine")
    .eq("company_id", companyId)
    .eq("profilo_id", profiloId)
    .in("stato", stati)
    .lte("data_inizio", dataFine)
    .gte("data_fine", dataInizio);

  if (excludeId) query = query.neq("id", excludeId);

  const { data, error } = await query;
  if (error) throw error;

  const overlap = ((data ?? []) as OverlapRow[]).find((row) => BLOCKING_ABSENCE_TYPES.has(row.tipo));
  if (overlap) {
    throw new Error("In quei giorni c’è già una richiesta per questa persona");
  }
}

export function useRichieste(filters?: { stato?: RichiestaStato; meseAnno?: string }, options?: { enabled?: boolean }) {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["hr-richieste", companyId, filters],
    enabled: !!companyId && options?.enabled !== false,
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => {
      let q = supabase
        .from("hr_richieste")
        .select("*, profilo:hr_profili!hr_richieste_profilo_id_fkey(id, nome, cognome, colore_avatar, reparto, mansione)")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false });

      if (filters?.stato) {
        q = q.eq("stato", filters.stato);
      }
      if (filters?.meseAnno) {
        const [y, m] = filters.meseAnno.split("-");
        const start = `${y}-${m}-01`;
        const endDate = new Date(Number(y), Number(m), 0);
        const end = `${y}-${m}-${String(endDate.getDate()).padStart(2, "0")}`;
        q = q.gte("data_fine", start).lte("data_inizio", end);
      }

      return q.order("id").range(from, to).abortSignal(signal);
      });
      const righe = (data || []) as unknown as RichiestaWithProfilo[];

      // Richieste nate senza profilo HR collegato (solo con l'utente: succede con quelle
      // create da fuori la scheda Personale): il nome si cerca dal profilo HR di quell'utente
      // o, in mancanza, dalla sua anagrafica. Così la riga non resta senza nome.
      type ProfiloRichiesta = { id: string; nome: string; cognome: string; colore_avatar: string; reparto: string | null; mansione: string | null };
      const utenteDi = (r: RichiestaWithProfilo) => (r as unknown as { user_id?: string | null }).user_id ?? null;
      const senzaProfilo = righe.filter((r) => !r.profilo && utenteDi(r));
      if (senzaProfilo.length > 0) {
        const userIds = Array.from(new Set(senzaProfilo.map((r) => utenteDi(r) as string)));
        const nomi = new Map<string, ProfiloRichiesta>();
        const { data: hr } = await supabase
          .from("hr_profili")
          .select("id, user_id, nome, cognome, colore_avatar, reparto, mansione")
          .eq("company_id", companyId!)
          .in("user_id", userIds);
        for (const p of (hr ?? []) as Array<{ id: string; user_id: string | null; nome: string; cognome: string; colore_avatar: string; reparto: string | null; mansione: string | null }>) {
          if (p.user_id) nomi.set(p.user_id, { id: p.id, nome: p.nome, cognome: p.cognome, colore_avatar: p.colore_avatar, reparto: p.reparto, mansione: p.mansione });
        }
        const mancanti = userIds.filter((id) => !nomi.has(id));
        if (mancanti.length > 0) {
          const { data: anag } = await supabase.from("profiles").select("id, first_name, last_name").in("id", mancanti);
          for (const p of (anag ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
            nomi.set(p.id, { id: "", nome: p.first_name ?? "", cognome: p.last_name ?? "", colore_avatar: "", reparto: null, mansione: null });
          }
        }
        for (const r of senzaProfilo) {
          const trovato = nomi.get(utenteDi(r) as string);
          if (trovato) r.profilo = trovato as unknown as RichiestaWithProfilo["profilo"];
        }
      }
      return righe;
    },
    // Chi decide deve vedere le richieste di adesso: un dipendente può averla ritirata.
    staleTime: 30 * 1000,
    refetchOnWindowFocus: true,
    gcTime: 15 * 60 * 1000,
  });
}

export function useCreateRichiesta() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();

  return useMutation({
    /** `approva`: l'ufficio la registra già decisa. Se l'approvazione non passa la richiesta resta in attesa. */
    mutationFn: async ({ approva, ...data }: Partial<HrRichiesta> & { approva?: boolean }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (!data.profilo_id) throw new Error("Profilo HR obbligatorio");
      if (!data.data_inizio || !data.data_fine) throw new Error("Periodo richiesta obbligatorio");
      if (data.data_fine < data.data_inizio) {
        throw new Error("La data fine non può essere precedente alla data inizio");
      }
      if (data.ore_richieste != null && (!Number.isFinite(data.ore_richieste) || data.ore_richieste <= 0)) {
        throw new Error("Le ore richieste devono essere maggiori di zero");
      }

      const tipo = data.tipo ?? "ferie";

      const { data: profilo, error: profiloError } = await supabase
        .from("hr_profili")
        .select("id, ferie_residue, permessi_residui_ore, rol_residuo_ore, ore_giornaliere, giorni_lavorativi")
        .eq("company_id", companyId)
        .eq("id", data.profilo_id)
        .maybeSingle();

      if (profiloError) throw profiloError;
      if (!profilo) throw new Error("Profilo HR non valido per questa azienda");

      let workDays: number | undefined;
      if (tipo === "rol") {
        const { data: holidays, error: calendarError } = await supabase.from("hr_festivita")
          .select("data,descrizione,ricorrente").eq("company_id", companyId);
        if (calendarError) throw calendarError;
        workDays = workingDates(data.data_inizio, data.data_fine, profilo.giorni_lavorativi || [], holidays || []).length;
        if (!workDays) throw new Error("Nessun giorno lavorativo nel periodo selezionato");
        if (!profilo.ore_giornaliere || profilo.ore_giornaliere <= 0) throw new Error("Ore giornaliere da configurare");
        if (data.ore_richieste != null && data.ore_richieste > workDays * profilo.ore_giornaliere) throw new Error("Le ore richieste superano quelle previste nel periodo");
      }
      // Ferie/permessi: la RPC di approvazione sceglie il registro in ore o il saldo precedente.
      // Bloccare qui sul vecchio saldo impedirebbe richieste con un saldo in ore valido.
      if (tipo === "rol") assertBalanceAvailable({ ...data, tipo }, profilo as BalanceProfilo, workDays);
      await assertNoOverlappingRequest({
        companyId,
        profiloId: data.profilo_id!,
        tipo,
        dataInizio: data.data_inizio!,
        dataFine: data.data_fine!,
        stati: ["in_attesa", "approvata"],
      });

      const id = crypto.randomUUID();
      const payload: HrRichiestaInsert = {
        id,
        company_id: companyId,
        profilo_id: data.profilo_id!,
        tipo,
        data_inizio: data.data_inizio!,
        data_fine: data.data_fine!,
        ore_richieste: data.ore_richieste ?? null,
        motivo: data.motivo ?? null,
        stato: "in_attesa",
        // Solo se compilati: finché la migrazione non è applicata queste colonne non esistono.
        ...((data.rettifica_entrata || data.rettifica_uscita) && { rettifica_entrata: data.rettifica_entrata || null, rettifica_uscita: data.rettifica_uscita || null }),
      };

      const { error } = await supabase.from("hr_richieste").insert(payload);
      if (error) throw error;
      if (!approva) return { id, nonApprovata: null };
      try {
        const riuscita = await updateRichiestaStatoRpc({ id, stato: "approvata" });
        return { id, nonApprovata: riuscita ? null : "Riprova dall’elenco." };
      } catch (errore) {
        return { id, nonApprovata: messaggioErrore(errore, "Riprova dall’elenco.") };
      }
    },
    onSuccess: ({ nonApprovata }, { approva }) => {
      qc.invalidateQueries({ queryKey: ["hr-richieste"] });
      qc.invalidateQueries({ queryKey: ["hr-registro-personale"] });
      if (nonApprovata) {
        toast.warning("Richiesta creata, ma resta da approvare", { description: nonApprovata });
        return;
      }
      if (approva) dopoDecisione(qc);
      toast.success(approva ? "Richiesta creata e approvata" : "Richiesta creata");
    },
    onError: (error: unknown) => toast.error(messaggioErrore(error, "Creazione non riuscita. Riprova.")),
  });
}

/** Collega a una scheda del personale una richiesta arrivata solo con l'utente: senza, non si può decidere. */
export function useCollegaRichiesta() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ richiesta: r, profiloId }: { richiesta: HrRichiesta; profiloId: string }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      await assertNoOverlappingRequest({
        companyId, profiloId, tipo: r.tipo, dataInizio: r.data_inizio, dataFine: r.data_fine,
        stati: ["in_attesa", "approvata"], excludeId: r.id,
      });
      const { data, error } = await supabase.from("hr_richieste").update({ profilo_id: profiloId })
        .eq("id", r.id).eq("company_id", companyId).eq("stato", "in_attesa").is("profilo_id", null).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("La richiesta è cambiata nel frattempo. Riaprila e riprova.");
    },
    onSuccess: () => {
      void aggiornaPresenze(qc);
      toast.success("Richiesta collegata alla persona");
      return qc.invalidateQueries({ queryKey: ["hr-richieste"] });
    },
    onError: (error: unknown) => toast.error(messaggioErrore(error, "Collegamento non riuscito. Riprova.")),
  });
}

/** Dopo una decisione cambiano anche saldi, scheda e Presenze. */
export function dopoDecisione(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ["hr-richieste"] });
  qc.invalidateQueries({ queryKey: ["my-richieste"] });
  qc.invalidateQueries({ queryKey: ["hr-richieste-da-decidere"] });
  // Una rettifica approvata corregge la timbratura.
  qc.invalidateQueries({ queryKey: ["hr-timbrature"] });
  // Anche in «Le mie ore», per chi approva la propria.
  qc.invalidateQueries({ queryKey: ["my-timbrature-mese"] });
  qc.invalidateQueries({ queryKey: ["hr-my-timbrature-today"] });
  qc.invalidateQueries({ queryKey: ["hr-registro-personale"] });
  qc.invalidateQueries({ queryKey: ["hr-profili-all"] });
  qc.invalidateQueries({ queryKey: ["hr-organigramma"] });
  void aggiornaPresenze(qc);
}

const ESITO: Partial<Record<RichiestaStato, string>> = {
  approvata: "Richiesta approvata", rifiutata: "Richiesta rifiutata", revocata: "Approvazione annullata",
};

export function useUpdateRichiestaStato() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, stato, note_risposta }: { id: string; stato: RichiestaStato; note_risposta?: string }) => {
      if (!companyId) throw new Error("Azienda non disponibile");

      const rpcHandled = await updateRichiestaStatoRpc({ id, stato, noteRisposta: note_risposta });
      if (rpcHandled) return;

      throw new Error("Le richieste non si possono aggiornare adesso. Nessun saldo è cambiato.");
    },
    onSuccess: (_esito, { stato }) => {
      dopoDecisione(qc);
      toast.success(ESITO[stato] ?? "Richiesta aggiornata");
    },
    onError: (error: unknown) => {
      // Può essere cambiata nel frattempo: si rilegge, così a schermo c'è lo stato vero.
      void qc.invalidateQueries({ queryKey: ["hr-richieste"] });
      void qc.invalidateQueries({ queryKey: ["hr-richieste-da-decidere"] });
      toast.error(messaggioErrore(error, "Aggiornamento non riuscito. Riprova."));
    },
  });
}
