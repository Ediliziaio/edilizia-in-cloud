/**
 * Regia operativa (la home /azienda da computer): cosa succede oggi e nei
 * prossimi giorni, cosa è fermo, quali commesse seguire. Niente soldi: venduto,
 * incassi e costi stanno nel Cruscotto, con le loro regole.
 */
import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { supabase } from "@/integrations/supabase/client";
import { haManutenzioniNelleCommesse, senzaManutenzioni } from "@/hooks/useCommesseGenerali";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { TIPO_ALTRO } from "@/lib/email-ai/documentiDaConfermare";

import { classifyWorkOrders, type WorkOrder, faseConclusiva, isLateWork } from "@/lib/cruscottoMetrics";
import { leggiFonteAgenda, type TipoEvento } from "@/lib/regia/agendaOperativa";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { totaleDaApprovare, type DaApprovare } from "@/components/campo/DaApprovareCantieri";
import { fonteRegia, fonteDisponibile, aggregaFonti, conteggioVerificato, type FonteRegia } from "@/lib/regia/sourceStatus";

/** Giorni dell'agenda, oggi compreso. */
export const GIORNI_AGENDA = 14;

export interface CommessaDaSeguire {
  id: string;
  codice: string;
  /** cosa si fa, quando `codice` è il codice della commessa */
  descrizione?: string | null;
  cliente: string | null;
  fase: string | null;
  /** fine lavori superata: giorni di ritardo */
  ritardo: number | null;
  /** prossima data di lavoro (inizio o posa), yyyy-MM-dd */
  prossima: string | null;
  /** fine lavori che oggi fa il ritardo, yyyy-MM-dd */
  scadenza: string | null;
}

export function useRegiaOperativa() {
  const auth = useAuth();
  const { effectiveCompany, user } = auth;
  const permessi = usePermissions();
  const companyId = effectiveCompany?.id;
  const actorId = user?.id;
  const oggi = oggiRoma();
  const fine = format(addDays(parseISO(oggi), GIORNI_AGENDA - 1), "yyyy-MM-dd");
  const pendingIdentity = !companyId || !actorId || permessi.isLoading;
  const accessReady = !pendingIdentity && !permessi.loadError;
  // Includes scope switches and view-as identities: same company never means same authority.
  const identity = [actorId, auth.viewAsUserId, auth.viewAsRole, auth.role, JSON.stringify(permessi)];
  const baseKey = ["regia-operativa", companyId, ...identity];
  const allowed = {
    lavoro: !!permessi.canViewOrders,
    merce: !!(permessi.isAdmin || permessi.canManagePurchasing),
    appuntamento: !!(permessi.canViewCalendar || permessi.canViewMarketingAppointments),
    ticket: !!permessi.canViewTickets,
    documenti: !!permessi.canViewMarketingEmail,
    approvazioni: !!permessi.canViewOrders && auth.role !== "accountant" && !!(permessi.isAdmin || permessi.canEditOrders),
  };
  const queryOptions = { staleTime: 0, gcTime: 0, refetchOnMount: "always" as const, retry: false as const };
  const status = (canRead: boolean, query: Parameters<typeof fonteRegia>[2], partial = false): FonteRegia =>
    permessi.loadError ? { status: "error", updatedAt: null } : fonteRegia(canRead, pendingIdentity, query, partial);

  const cantieriAgenda = useQuery({ ...queryOptions, queryKey: [...baseKey, "agenda-lavoro", oggi], enabled: accessReady && allowed.lavoro,
    queryFn: ({signal}) => leggiFonteAgenda(companyId!, oggi, fine, "lavoro", allowed.lavoro, signal) });
  const consegneAgenda = useQuery({ ...queryOptions, queryKey: [...baseKey, "agenda-merce", oggi], enabled: accessReady && allowed.merce,
    queryFn: ({signal}) => leggiFonteAgenda(companyId!, oggi, fine, "merce", allowed.lavoro, signal) });
  const appuntamentiAgenda = useQuery({ ...queryOptions, queryKey: [...baseKey, "agenda-appuntamento", oggi], enabled: accessReady && allowed.appuntamento,
    queryFn: ({signal}) => leggiFonteAgenda(companyId!, oggi, fine, "appuntamento", allowed.lavoro, signal) });
  const fontiAgenda: Record<TipoEvento, FonteRegia> = {
    lavoro: status(allowed.lavoro, cantieriAgenda, cantieriAgenda.data?.truncated),
    merce: status(allowed.merce, consegneAgenda, consegneAgenda.data?.truncated),
    appuntamento: status(allowed.appuntamento, appuntamentiAgenda, appuntamentiAgenda.data?.truncated),
  };
  const ticket = useQuery({ ...queryOptions, queryKey: [...baseKey, "ticket"], enabled: accessReady && allowed.ticket,
    queryFn: async ({signal}) => {
      const { count, error } = await supabase.from("tickets").select("id", { count: "exact", head: true })
        .eq("company_id", companyId!).not("status", "in", "(risolto,chiuso,annullato)").setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
      if (error) throw error;
      return conteggioVerificato(count);
    },
  });
  const merceInRitardo = useQuery({ ...queryOptions, queryKey: [...baseKey, "merce-in-ritardo", oggi], enabled: accessReady && allowed.merce,
    queryFn: async ({signal}) => {
      const { data, error, count } = await supabase.from("purchase_orders")
        .select("id, oda_number, expected_delivery_date, suppliers(name)", { count: "exact" })
        .eq("company_id", companyId!).in("status", ["inviato", "confermato", "parziale"])
        .lt("expected_delivery_date", oggi).order("expected_delivery_date", { ascending: true }).limit(3)
        .setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
      if (error) throw error;
      return { totale: conteggioVerificato(count), voci: (data ?? []) as unknown as Array<{ id: string; oda_number: string | null; expected_delivery_date: string; suppliers?: { name: string | null } | null }> };
    },
  });
  const documenti = useQuery({ ...queryOptions, queryKey: [...baseKey, "documenti"], enabled: accessReady && allowed.documenti,
    queryFn: async ({signal}) => {
      const {count,error} = await supabase.from("email_documento_estratto" as never).select("id", {count:"exact",head:true})
        .eq("company_id", companyId!).eq("stato", "da_confermare").neq("tipo", TIPO_ALTRO).setHeader("x-azienda-scheda", companyId!).abortSignal(signal);
      if(error) throw error; return conteggioVerificato(count);
    },
  });
  const approvare = useQuery({ ...queryOptions, queryKey: [...baseKey, "approvazioni"], enabled: accessReady && allowed.approvazioni,
    queryFn: async ({signal}) => {
      const {data,error} = await supabase.rpc("ufficio_da_approvare" as never).setHeader("x-azienda-scheda",companyId!).abortSignal(signal);
      if(error) throw error;
      const result = data as unknown as DaApprovare;
      if(!result || !Array.isArray(result.rapportini) || !Array.isArray(result.correzioni) || !Array.isArray(result.bolle)) throw new Error("Approvazioni non verificabili");
      return result;
    },
  });
  // Same native work-lifecycle reader/classifier as useCruscottoWorkOrders, scoped to this identity.
  const lavori = useQuery({ ...queryOptions, queryKey: [...baseKey, "commesse"], enabled: accessReady && allowed.lavoro,
    queryFn: async ({signal}) => {
      const manutenzioni = await haManutenzioniNelleCommesse(companyId!, signal);
      const [orders, statuses] = await Promise.all([
        readAllOrderRows<WorkOrder>((from,to) => senzaManutenzioni(supabase.from("orders")
          .select("id, current_status_id, status, fulfillment_status, work_start_date, work_end_date, expected_date, order_code, description")
          .eq("company_id",companyId!).is("deleted_at",null).or("workflow_kind.neq.generale"), manutenzioni)
          .order("id").range(from,to).setHeader("x-azienda-scheda",companyId!).abortSignal(signal)),
        supabase.from("order_statuses").select("id, name, position, is_support_phase").eq("company_id",companyId!)
          .order("position").setHeader("x-azienda-scheda",companyId!).abortSignal(signal),
      ]);
      if(statuses.error) throw statuses.error;
      signal.throwIfAborted();
      const phases = statuses.data ?? [];
      const f = faseConclusiva(phases);
      return {orders: classifyWorkOrders(orders,phases), faseFinale: f ? {id:f.id,nome:f.name} : null};
    },
  });
  const fonteCommesse = status(allowed.lavoro,lavori);
  const commesseDisponibili = fonteDisponibile(fonteCommesse);
  // commesse da seguire: prima quelle oltre la fine lavori, poi le prossime a partire
  const daSeguireBase = (() => {
    const aperte = (commesseDisponibili ? lavori.data?.orders ?? [] : []).filter((o) => o.work_state === "open");
    const oggiData = new Date();
    const conRitardo = aperte.filter((o) => isLateWork(o, oggiData)).map((o) => {
      const scad = o.work_end_date || o.expected_date!;
      return { o, ritardo: Math.round((oggiData.getTime() - new Date(`${scad}T12:00:00`).getTime()) / 86_400_000), prossima: null as string | null, scadenza: scad };
    }).sort((a, b) => b.ritardo - a.ritardo);
    const prossime = aperte.filter((o) => !isLateWork(o, oggiData)).map((o) => {
      const date = [o.work_start_date, o.expected_date].filter((d): d is string => !!d && d >= oggi).sort();
      return { o, ritardo: null as number | null, prossima: date[0] ?? null, scadenza: null as string | null };
    }).filter((x) => x.prossima).sort((a, b) => a.prossima!.localeCompare(b.prossima!));
    return { inRitardo: conRitardo.length, elenco: [...conRitardo.slice(0, 4), ...prossime].slice(0, 8) };
  })();

  const ids = daSeguireBase.elenco.map(x => x.o.id);
  const dettagli = useQuery({ ...queryOptions, queryKey: [...baseKey, "commesse-dettagli", ids], enabled: accessReady && allowed.lavoro && commesseDisponibili && ids.length > 0,
    queryFn: async ({signal}) => {
      const [righe,fasi] = await Promise.all([
        readAllOrderRows<{id:string;current_status_id:string|null;customer:{first_name:string|null;last_name:string|null}|null}>((da,a) => supabase.from("orders")
          .select("id, current_status_id, customer:profiles!orders_customer_id_fkey(first_name, last_name)")
          .eq("company_id",companyId!).in("id",ids).order("id").range(da,a).setHeader("x-azienda-scheda",companyId!).abortSignal(signal)),
        supabase.from("order_statuses").select("id, name").eq("company_id",companyId!).setHeader("x-azienda-scheda",companyId!).abortSignal(signal),
      ]);
      if(fasi.error) throw fasi.error;
      signal.throwIfAborted();
      const names = new Map((fasi.data??[]).map(f=>[f.id,f.name]));
      return new Map(righe.map(r=>[r.id,{cliente:[r.customer?.first_name,r.customer?.last_name].filter(Boolean).join(" ").trim()||null,fase:r.current_status_id?names.get(r.current_status_id)??null:null}]));
    },
  });
  const fonteDettagli = ids.length ? status(allowed.lavoro && commesseDisponibili,dettagli, dettagli.data != null && dettagli.data.size < ids.length) : fonteCommesse;
  // A fresh parent row is mandatory; a stale details cache cannot resurrect a revoked order.
  const daSeguire: CommessaDaSeguire[] = !commesseDisponibili || (ids.length > 0 && !fonteDisponibile(fonteDettagli)) ? [] : daSeguireBase.elenco.filter(({o})=>!ids.length || dettagli.data?.has(o.id)).map(({o,ritardo,prossima,scadenza})=>({
    id:o.id,codice:o.order_code||o.description||"Commessa",descrizione:o.order_code?o.description:null,ritardo,prossima,scadenza,
    cliente:fonteDisponibile(fonteDettagli)?dettagli.data?.get(o.id)?.cliente??null:null,
    fase:fonteDisponibile(fonteDettagli)?dettagli.data?.get(o.id)?.fase??null:null,
  }));
  const fonti = {
    agenda: aggregaFonti(Object.values(fontiAgenda)), ticket: status(allowed.ticket,ticket), merce: status(allowed.merce,merceInRitardo),
    commesse: ids.length ? aggregaFonti([fonteCommesse,fonteDettagli]) : fonteCommesse, approvazioni: status(allowed.approvazioni,approvare), documenti: status(allowed.documenti,documenti), dettagli: fonteDettagli,
  };
  const eventi = [
    ...(fonteDisponibile(fontiAgenda.lavoro)?cantieriAgenda.data?.eventi??[]:[]),
    ...(fonteDisponibile(fontiAgenda.merce)?consegneAgenda.data?.eventi??[]:[]),
    ...(fonteDisponibile(fontiAgenda.appuntamento)?appuntamentiAgenda.data?.eventi??[]:[]),
  ].sort((a,b)=>a.giorno.localeCompare(b.giorno)||a.tipo.localeCompare(b.tipo));
  const settimana = format(addDays(parseISO(oggi),6),"yyyy-MM-dd");
  const nellaSettimana = eventi.filter(e=>e.giorno<=settimana);
  const queries = { agenda: [cantieriAgenda,consegneAgenda,appuntamentiAgenda],ticket:[ticket],merce:[merceInRitardo],commesse:[lavori,dettagli],approvazioni:[approvare],documenti:[documenti],dettagli:[dettagli] };
  const aggiornaFonte = async (name: keyof typeof queries) => {
    if(!accessReady) return;
    const permitted = name === "agenda" ? true : name === "commesse" || name === "dettagli" ? allowed.lavoro : allowed[name];
    if(!permitted) return;
    if(name === "agenda") return Promise.all([allowed.lavoro?cantieriAgenda.refetch():null,allowed.merce?consegneAgenda.refetch():null,allowed.appuntamento?appuntamentiAgenda.refetch():null]);
    return Promise.all(queries[name].map(query=>query.refetch()));
  };
  return {
    isLoading: Object.values(fonti).some(f=>f.status==="loading"),
    error: [cantieriAgenda,consegneAgenda,appuntamentiAgenda,ticket,merceInRitardo,lavori,documenti,approvare,dettagli].find(q=>q.isError)?.error??null,
    fonti, fontiAgenda, aggiornaFonte, agenda:eventi,
    numeri:{
      lavori:fontiAgenda.lavoro.status==="ready"?new Set(nellaSettimana.filter(e=>e.tipo==="lavoro").map(e=>e.orderId??e.id)).size:null,
      merce:fontiAgenda.merce.status==="ready"?nellaSettimana.filter(e=>e.tipo==="merce").length:null,
      appuntamenti:fontiAgenda.appuntamento.status==="ready"?nellaSettimana.filter(e=>e.tipo==="appuntamento").length:null,
      ticket:fonti.ticket.status==="ready"?ticket.data??null:null,
    },
    daApprovare:fonti.approvazioni.status==="ready"?totaleDaApprovare(approvare.data):null,
    documentiDaConfermare:fonti.documenti.status==="ready"?documenti.data??null:null,
    cantieriInRitardo:fonti.commesse.status==="ready"?daSeguireBase.inRitardo:null,
    merceInRitardo:fonti.merce.status==="ready"&&merceInRitardo.data?merceInRitardo.data:{totale:null,voci:[]},
    daSeguire, faseFinale:commesseDisponibili?lavori.data?.faseFinale??null:null,
  };
}
