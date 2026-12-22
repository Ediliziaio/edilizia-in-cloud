import {readAllPages} from "@/lib/personale/readAllPages";
// ============================================================================
// useCostiPersonale — costo del personale mese per mese, per dipendente
// ============================================================================
// Incrocia due fonti:
//   - employees (contratto): stipendio lordo, oneri INPS, ore contrattuali
//   - campo_rapportini (lavoro reale): ore lavorate, straordinari, commesse
// Il link è employees.user_id ↔ campo_rapportini.user_id. I rapportini di
// utenti senza scheda dipendente finiscono in "altriOperatori" (visibili ma
// senza costo, perché non abbiamo il loro contratto).
//
// Costo orario aziendale = lordo × mensilità × (100 + oneri del tipo di dipendente) %
//                          / (ore contrattuali mese × 12 × ore produttive %), vedi costoOrarioDipendente.
// Costo effettivo mese  = lordo + oneri + straordinari × costo orario
// (stima prudente: SENZA maggiorazione CCNL, dichiarato in UI). Nei rapportini di squadra le
// presenze portano solo le ore totali di ogni persona: lì lo straordinario non è distinto.
// ============================================================================

import { useMemo } from "react";
import { profiloHrPrincipale } from "@/lib/personale/profiloHrPrincipale";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { costoOrarioDipendente, oreContrattualiMese } from "@/lib/costoOrarioDipendente";
import { costoMensileVero, eSubappaltatore } from "@/lib/costoPersonale";
import { useParametriCostoDi } from "@/hooks/useParametriCostoPersonale";
import { reportParticipants } from "@/lib/campo/laborCostReview";


export interface RapportinoGiorno {
  id: string;
  data_lavoro: string;
  ore_lavorate: number;
  ore_straordinario: number;
  descrizione_lavori: string | null;
  stato: string;
  orderId: string | null;
  orderCode: string | null;
}

export interface CommessaLavorata {
  orderId: string;
  orderCode: string;
  ore: number;
  oreStraordinario: number;
  giorni: number;
}

export interface DipendenteMese {
  employeeId: string;
  nome: string;
  qualifica: string | null;
  livello: string | null;
  /** Stipendio lordo mensile da contratto */
  lordoMensile: number;
  /** Oneri del mese medio: ratei delle mensilità aggiuntive, contributi, Cassa Edile, TFR */
  oneriMensili: number;
  /** Gli stessi oneri in % sul lordo */
  oneriPercento: number;
  /** Ore contrattuali del mese (monthly_hours o fallback) */
  oreContrattuali: number;
  /** Costo orario aziendale = (lordo+oneri)/ore contrattuali */
  costoOrario: number;
  /** Ore ordinarie registrate nei rapportini del mese */
  oreLavorate: number;
  /** Ore di straordinario registrate nei rapportini del mese */
  oreStraordinario: number;
  /** Stima costo straordinari (ore × costo orario, senza maggiorazione CCNL) */
  costoStraordinari: number;
  /** Costo effettivo mese = lordo + oneri + straordinari stimati */
  costoEffettivo: number;
  /** Saturazione = ore lavorate (ord+str) / ore contrattuali, 0..n */
  saturazione: number;
  giorniLavorati: number;
  commesse: CommessaLavorata[];
  rapportini: RapportinoGiorno[];
  /** true se il dipendente non ha un utente collegato → ore non tracciabili */
  senzaUtente: boolean;
}

export interface OperatoreEsterno {
  userId: string;
  nome: string;
  oreLavorate: number;
  oreStraordinario: number;
  giorniLavorati: number;
  commesse: CommessaLavorata[];
  rapportini: RapportinoGiorno[];
}

export interface CostiPersonaleTotali {
  costoTotale: number;
  lordoTotale: number;
  oneriTotali: number;
  costoStraordinari: number;
  oreLavorate: number;
  oreStraordinario: number;
  dipendentiAttivi: number;
  dipendentiConOre: number;
}

interface EmployeeRow {
  id: string;
  first_name: string;
  last_name: string;
  qualifica: string | null;
  livello_inquadramento: string | null;
  gross_salary: number;
  inps_rate: number | null;
  monthly_hours: number;
  ore_settimana: number | null;
  costo_orario: number | null;
  user_id: string | null;
  is_active: boolean;
  role_type: string | null;
  area: string | null;
  profilo_costo: string | null;
}

interface RapportinoRow {
  ufficio_employee_id?: string | null;
  id: string;
  user_id: string;
  order_id: string | null;
  data_lavoro: string;
  ore_lavorate: number | null;
  ore_straordinario: number | null;
  descrizione_lavori: string | null;
  stato: string;
  presenze?: unknown;
  autore: { first_name: string | null; last_name: string | null } | null;
  order: { id: string; order_code: string | null } | null;
}

function aggregaCommesse(rapportini: RapportinoGiorno[]): CommessaLavorata[] {
  const byOrder = new Map<string, CommessaLavorata & { giorniSet: Set<string> }>();
  for (const r of rapportini) {
    const key = r.orderId ?? "__senza_commessa__";
    let entry = byOrder.get(key);
    if (!entry) {
      entry = {
        orderId: r.orderId ?? key,
        orderCode: r.orderCode ?? "Senza commessa",
        ore: 0,
        oreStraordinario: 0,
        giorni: 0,
        giorniSet: new Set<string>(),
      };
      byOrder.set(key, entry);
    }
    entry.ore += r.ore_lavorate;
    entry.oreStraordinario += r.ore_straordinario;
    entry.giorniSet.add(r.data_lavoro);
  }
  return Array.from(byOrder.values())
    .map(({ giorniSet, ...rest }) => ({ ...rest, giorni: giorniSet.size }))
    .sort((a, b) => b.ore + b.oreStraordinario - (a.ore + a.oreStraordinario));
}

export function useCostiPersonale(companyId: string | undefined, month: Date) {
  const monthKey = format(month, "yyyy-MM");
  const monthStart = format(startOfMonth(month), "yyyy-MM-dd");
  const monthEnd = format(endOfMonth(month), "yyyy-MM-dd");

  const employeesQuery = useQuery({
    queryKey: ["costi-personale-employees", companyId],
    queryFn: async (): Promise<EmployeeRow[]> => {
      const data=await readAllPages((da,a)=>supabase
        .from("employees")
        .select(
          "id, first_name, last_name, qualifica, livello_inquadramento, gross_salary, inps_rate, monthly_hours, ore_settimana, costo_orario, user_id, is_active, role_type, area, profilo_costo, created_at, data_assunzione, hr_profili(data_assunzione, data_cessazione, attivo, updated_at)",
        )
        .eq("company_id", companyId!)
        .eq("is_active", true)
        .order("last_name").order("id").range(da,a));
      return data as unknown as EmployeeRow[];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const rapportiniQuery = useQuery({
    queryKey: ["costi-personale-rapportini", companyId, monthKey],
    queryFn: async (): Promise<RapportinoRow[]> => {
      const data=await readAllPages((da,a)=>supabase
        .from("campo_rapportini")
        .select(
          // NB: profiles va disambiguato per FK (user_id vs approvato_da),
          // altrimenti PostgREST rifiuta l'embed ("more than one relationship").
          "id, user_id, ufficio_employee_id, order_id, data_lavoro, ore_lavorate, ore_straordinario, descrizione_lavori, stato, presenze, autore:profiles!campo_rapportini_user_id_fkey(first_name, last_name), order:orders(id, order_code)",
        )
        .eq("company_id", companyId!)
        .is("annullato_at", null)
        .gte("data_lavoro", monthStart)
        .lte("data_lavoro", monthEnd)
        .in("stato", ["inviato", "approvato"])
        .order("data_lavoro").order("id").range(da,a));
      return data as unknown as RapportinoRow[];
    },
    enabled: !!companyId,
    staleTime: 60 * 1000,
  });

  const { data: parametri } = useParametriCostoDi(companyId);
  const employees = useMemo(() => employeesQuery.data ?? [], [employeesQuery.data]);
  const rapportiniRaw = useMemo(() => rapportiniQuery.data ?? [], [rapportiniQuery.data]);

  const { dipendenti, altriOperatori, totali } = useMemo(() => {
    // Rapportini normalizzati + indicizzati per user_id
    const byUser = new Map<string, RapportinoGiorno[]>();
    const byEmployee = new Map<string, RapportinoGiorno[]>();
    const nomiByUser = new Map<string, string>();
    for (const r of rapportiniRaw) {
      const norm: RapportinoGiorno = {
        id: r.id,
        data_lavoro: r.data_lavoro,
        ore_lavorate: Number(r.ore_lavorate) || 0,
        ore_straordinario: Number(r.ore_straordinario) || 0,
        descrizione_lavori: r.descrizione_lavori,
        stato: r.stato,
        orderId: r.order?.id ?? r.order_id ?? null,
        orderCode: r.order?.order_code ?? null,
      };
      const participants = reportParticipants({ ...r, company_id: companyId ?? "", order_id: r.order_id ?? "", updated_at: "" }, employees);
      const isCrew = Array.isArray(r.presenze) && r.presenze.length > 0;
      for (const person of participants) {
        if (person.hours == null || person.hours < 0 || person.hours > 24) continue;
        const line = isCrew ? { ...norm, ore_lavorate: person.hours, ore_straordinario: 0 } : norm;
        if (person.kind === "employee" && person.employee) {
          const list = byEmployee.get(person.employee.id) ?? [];
          list.push(line); byEmployee.set(person.employee.id, list);
        } else {
          // An external presence is not the head's personal hours or salary.
          const key = isCrew || r.ufficio_employee_id ? person.key : r.user_id;
          const list = byUser.get(key) ?? [];
          list.push(line); byUser.set(key, list);
          if (isCrew) nomiByUser.set(key, person.name);
        }
      }
      if (r.autore && !isCrew) {
        nomiByUser.set(
          r.user_id,
          [r.autore.first_name, r.autore.last_name].filter(Boolean).join(" ") || "Operatore",
        );
      }
    }

    // 14/11/2026: nel mese scelto contano solo i dipendenti già assunti e non ancora
    // cessati, con le date della Panoramica (costsUtils): prima ogni dipendente attivo
    // costava in qualunque mese, anche prima dell'assunzione.
    const inForza = employees.filter((emp) => {
      if (eSubappaltatore(emp)) return false;
      const e = emp as EmployeeRow & { created_at?: string | null; data_assunzione?: string | null; hr_profili?: Array<{ data_assunzione?: string | null; data_cessazione?: string | null }> | null };
      const hr = profiloHrPrincipale(e.hr_profili);
      const assunto = e.data_assunzione ?? hr?.data_assunzione ?? e.created_at ?? null;
      const cessato = hr?.data_cessazione ?? null;
      if (assunto && assunto.slice(0, 7) > monthKey) return false;
      if (cessato && cessato.slice(0, 7) < monthKey) return false;
      return true;
    });
    const dipendenti: DipendenteMese[] = inForza.map((emp) => {
      const lordo = Number(emp.gross_salary) || 0;
      // Oneri del mese medio: ratei di mensilità aggiuntive, contributi, Cassa Edile e TFR
      // del tipo di dipendente (src/lib/costoPersonale.ts).
      const oneri = Math.max(0, Math.round((costoMensileVero(emp, parametri) - lordo) * 100) / 100);
      const oneriPercento = lordo > 0 ? Math.round((oneri / lordo) * 1000) / 10 : 0;
      const oreContrattuali = oreContrattualiMese(emp);
      // Unica formula, condivisa col database e con le altre schermate: se il
      // dipendente ha una tariffa scritta a mano vince quella, ed è la stessa
      // che finisce nel costo di commessa.
      const costoOrario = costoOrarioDipendente(emp, parametri);

      const rapportini = byEmployee.get(emp.id) ?? [];

      const oreLavorate = rapportini.reduce((s, r) => s + r.ore_lavorate, 0);
      const oreStraordinario = rapportini.reduce((s, r) => s + r.ore_straordinario, 0);
      const giorniLavorati = new Set(rapportini.map((r) => r.data_lavoro)).size;
      const costoStraordinari = oreStraordinario * costoOrario;
      const costoEffettivo = lordo + oneri + costoStraordinari;

      return {
        employeeId: emp.id,
        nome: `${emp.first_name} ${emp.last_name}`.trim(),
        qualifica: emp.qualifica,
        livello: emp.livello_inquadramento,
        lordoMensile: lordo,
        oneriMensili: oneri,
        oneriPercento,
        oreContrattuali,
        costoOrario,
        oreLavorate,
        oreStraordinario,
        costoStraordinari,
        costoEffettivo,
        saturazione: oreContrattuali > 0 ? (oreLavorate + oreStraordinario) / oreContrattuali : 0,
        giorniLavorati,
        commesse: aggregaCommesse(rapportini),
        rapportini,
        senzaUtente: !emp.user_id && rapportini.length === 0,
      };
    });

    // Ordina: prima chi costa di più nel mese
    dipendenti.sort((a, b) => b.costoEffettivo - a.costoEffettivo);

    // Rapportini rimasti = utenti con ore ma senza scheda dipendente
    const altriOperatori: OperatoreEsterno[] = Array.from(byUser.entries())
      .map(([userId, rapportini]) => ({
        userId,
        nome: nomiByUser.get(userId) ?? "Operatore senza scheda",
        oreLavorate: rapportini.reduce((s, r) => s + r.ore_lavorate, 0),
        oreStraordinario: rapportini.reduce((s, r) => s + r.ore_straordinario, 0),
        giorniLavorati: new Set(rapportini.map((r) => r.data_lavoro)).size,
        commesse: aggregaCommesse(rapportini),
        rapportini,
      }))
      .sort((a, b) => b.oreLavorate - a.oreLavorate);

    const totali: CostiPersonaleTotali = {
      costoTotale: dipendenti.reduce((s, d) => s + d.costoEffettivo, 0),
      lordoTotale: dipendenti.reduce((s, d) => s + d.lordoMensile, 0),
      oneriTotali: dipendenti.reduce((s, d) => s + d.oneriMensili, 0),
      costoStraordinari: dipendenti.reduce((s, d) => s + d.costoStraordinari, 0),
      oreLavorate:
        dipendenti.reduce((s, d) => s + d.oreLavorate, 0) +
        altriOperatori.reduce((s, o) => s + o.oreLavorate, 0),
      oreStraordinario:
        dipendenti.reduce((s, d) => s + d.oreStraordinario, 0) +
        altriOperatori.reduce((s, o) => s + o.oreStraordinario, 0),
      dipendentiAttivi: dipendenti.length,
      dipendentiConOre: dipendenti.filter((d) => d.oreLavorate + d.oreStraordinario > 0).length,
    };

    return { dipendenti, altriOperatori, totali };
  }, [companyId, employees, rapportiniRaw, parametri, monthKey]);

  return {
    dipendenti,
    altriOperatori,
    totali,
    isLoading: employeesQuery.isLoading || rapportiniQuery.isLoading,
    isError: !!employeesQuery.error || !!rapportiniQuery.error,
    errorMessage:
      employeesQuery.error instanceof Error
        ? employeesQuery.error.message
        : rapportiniQuery.error instanceof Error
          ? rapportiniQuery.error.message
          : null,
    refetch: () => {
      void employeesQuery.refetch();
      void rapportiniQuery.refetch();
    },
  };
}
