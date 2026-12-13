import { personalOrderIds } from "@/lib/calendar/personalOrderIds";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import type { CalendarScope } from "@/types/calendar";
import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { spostaGiorno } from "@/lib/programmazione/giornata";

export interface InterventoRiepilogo {
  id: string;
  tipo: string;
  orderId: string | null;
  titolo: string;
  indirizzo: string | null;
  inizio: string | null;
  fine: string | null;
  momento: "prima" | "dopo" | null;
  capo: string | null;
  persone: string[];
  esterni: string[];
  mezzi: string[];
}

export interface RiepilogoGiorno {
  giorno: string;
  stato: "bozza" | "pubblicata";
  modificata_dopo: boolean;
  completa: boolean;
  numeroPersone: number | null;
  interventi: InterventoRiepilogo[];
}

export const chiaveRiepilogo = (companyId: string | null | undefined) => ["programmazione", "riepilogo", companyId] as const;

export function useRiepilogoProgrammazione(companyId: string | null | undefined, dal: Date | string, al: Date | string, attivo = true, scope: CalendarScope = "personal") {
  const auth = useAuth();
  const p = usePermissions();
  const da = typeof dal === "string" ? dal : format(dal, "yyyy-MM-dd");
  const a = typeof al === "string" ? al : format(al, "yyyy-MM-dd");
  const personale = scope !== "team" || !!p.onlyAssignedWork || !(p.isAdmin || p.canViewAllTeamCalendar);
  // Una simulazione di ruolo non deve riusare i diritti reali del superadmin.
  const enabled = !!companyId && auth.effectiveCompany?.id === companyId && !!auth.user?.id &&
    !auth.viewAsRole && !auth.viewAsUserId && attivo && a >= da && !p.isLoading && !p.loadError &&
    !!p.canViewCalendar && !!p.canViewOrders;
  const query = useQuery({
    queryKey: [...chiaveRiepilogo(companyId), da, a, auth.user?.id, auth.role, personale, JSON.stringify(p)],
    enabled,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: a > spostaGiorno(da, 61) ? false : 60_000,
    retry: false,
    meta: { silent: true },
    queryFn: async ({signal}): Promise<Map<string, RiepilogoGiorno>> => {
      const out = new Map<string, RiepilogoGiorno>();
      let legacy = false;
      let assegnate: Set<string> | undefined;
      // Intervalli inclusivi senza sovrapposizioni. Una pagina fallita invalida il risultato.
      for (let inizio = da; inizio <= a;) {
        signal.throwIfAborted();
        const limite = spostaGiorno(inizio, 61);
        const fine = limite < a ? limite : a;
        const args = { p_company_id: companyId, p_dal: inizio, p_al: fine };
        const leggi = (storico: boolean) => supabase.rpc(
          (storico ? "programmazione_riepilogo" : "programmazione_calendario") as never,
          (storico ? args : { ...args, p_personale: personale }) as never,
        ).setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
        let risposta = await leggi(legacy);
        // Solo una funzione assente nella cache dello schema consente il percorso preesistente.
        // Mai ripetere una lettura negata, interrotta o fallita per altri motivi.
        if (!legacy && risposta.error?.code === "PGRST202" && risposta.error.message.includes("programmazione_calendario")) {
          legacy = true;
          if (personale) assegnate = new Set(await personalOrderIds(companyId!, auth.user!.id, signal));
          risposta = await leggi(true);
        }
        const { data, error } = risposta;
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error("Riepilogo non disponibile");
        for (const g of data as RiepilogoGiorno[]) {
          if (!g || typeof g.giorno !== "string" || g.giorno < inizio || g.giorno > fine ||
              (!legacy && !Number.isInteger(g.numeroPersone)) || !Array.isArray(g.interventi) || out.has(g.giorno))
            throw new Error("Riepilogo non valido");
          if (!legacy) out.set(g.giorno, g);
          else {
            // Le vecchie risposte contengono solo nomi. Non dedurre il totale dai nomi.
            const interventi = g.interventi.filter(i => i.orderId
              ? (!assegnate || assegnate.has(i.orderId)) : !personale && i.tipo !== "commessa");
            if (interventi.length) out.set(g.giorno, { ...g, interventi, numeroPersone: null });
          }
        }
        if (fine === a) break;
        inizio = spostaGiorno(fine, 1);
      }
      if (legacy && out.size) {
        // Verifica anche le commesse fuori intervallo contrattuale con le policy sulle righe.
        const ids = [...new Set([...out.values()].flatMap(g => g.interventi.flatMap(i => i.orderId ? [i.orderId] : [])))];
        const visibili = new Set<string>();
        for (let k=0; k<ids.length; k+=100) {
          const {data, error} = await supabase.from("orders").select("id").eq("company_id",companyId!)
            .is("deleted_at",null).in("id",ids.slice(k,k+100)).abortSignal(signal);
          if (error) throw error;
          for (const ordine of data ?? []) visibili.add(ordine.id);
        }
        for (const [giorno, g] of out) {
          g.interventi = g.interventi.filter(i=>!i.orderId || visibili.has(i.orderId));
          if (!g.interventi.length) out.delete(giorno);
        }
      }
      return out;
    },
  });
  const errore = enabled && query.isError;
  return {
    data: enabled && !errore && !query.isPlaceholderData ? query.data : undefined,
    attesa: enabled && query.isPending && !query.isPaused,
    negato: errore && (query.error as {code?:string})?.code === "42501",
    errore: errore || (enabled && query.isPaused && !query.data),
    riprova: () => { if(enabled && !query.isFetching) void query.refetch(); },
  };
}

/** Il riepilogo del periodo, messo a disposizione dalla pagina Calendario. */
export const ProgrammazioneCalendarioContext = createContext<Map<string, RiepilogoGiorno> | null>(null);

export function useProgrammaDelGiorno(giorno: Date | string): RiepilogoGiorno | null {
  const mappa = useContext(ProgrammazioneCalendarioContext);
  if (!mappa) return null;
  const chiave = typeof giorno === "string" ? giorno.slice(0, 10) : format(giorno, "yyyy-MM-dd");
  return mappa.get(chiave) ?? null;
}

/** C'è la Programmazione in questa pagina (permesso e dati caricati)? */
export function useConProgrammazione(): boolean {
  return useContext(ProgrammazioneCalendarioContext) !== null;
}

/** Link alla Programmazione su un giorno. */
export const linkProgrammazione = (giorno: string) => `/azienda/ordini?tab=programmazione&giorno=${giorno}`;
