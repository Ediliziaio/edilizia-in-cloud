import { useMemo, useState } from "react";
import { format, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { Plus, Search, Ticket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTicketAzienda, type TicketRow } from "@/hooks/useTicketAzienda";
import { useAuth } from "@/contexts/AuthContext";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { TicketDetailDrawer } from "./TicketDetailDrawer";
import { NuovoTicketModal } from "./NuovoTicketModal";
import { cn } from "@/lib/utils";

interface TabSupportoProps {
  companyId: string;
}

const PRIORITA: Record<TicketRow["priorita"], { label: string; className?: string }> = {
  urgente: { label: "Urgente", className: "font-medium text-destructive" },
  alta: { label: "Alta", className: "font-medium text-orange-700 dark:text-orange-300" },
  normale: { label: "Normale" },
  bassa: { label: "Bassa", className: "text-muted-foreground" },
};
const STATO: Record<TicketRow["stato"], string> = { aperto: "Aperto", in_lavorazione: "In lavorazione", risolto: "Risolto" };

// FIX: enum DB ticket_status ha solo 3 valori (aperto/in_lavorazione/risolto).
// Rimossi "in_attesa" e "chiuso" che non esistono nel DB e producevano
// errori al filtro Select.
const statoLabels: Record<TicketRow["stato"] | "tutti", string> = {
  tutti: "Tutti",
  aperto: "Aperti",
  in_lavorazione: "In lavorazione",
  risolto: "Risolti",
};

const giorniAperto = (t: TicketRow) => differenceInDays(new Date(), new Date(t.created_at));
const fermo = (t: TicketRow) => (t.stato === "aperto" || t.stato === "in_lavorazione") && giorniAperto(t) > 7;
const priorita = (t: TicketRow) => <span className={PRIORITA[t.priorita].className}>{PRIORITA[t.priorita].label}</span>;
const data = (t: TicketRow) => format(new Date(t.created_at), "dd/MM/yyyy", { locale: it });
const daQuanto = (t: TicketRow) => {
  const giorni = giorniAperto(t);
  return <span className={cn(fermo(t) && "font-medium text-orange-700 dark:text-orange-300")}>{giorni === 0 ? "oggi" : `${giorni} giorn${giorni === 1 ? "o" : "i"} fa`}</span>;
};
/** Ci sono anche gli stati dell'assistenza dell'azienda (in_attesa_merce, programmato…): si leggono senza trattini. */
const stato = (t: TicketRow) => STATO[t.stato] ?? String(t.stato).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const categoria = (t: TicketRow) => (t.categoria && t.categoria !== "generale" ? t.categoria : "");

export function TabSupporto({ companyId }: TabSupportoProps) {
  const { user, profile } = useAuth();
  const { tickets, isLoading, isError, creaTicket, cambiaStato } = useTicketAzienda(companyId);
  const [selectedTicket, setSelectedTicket] = useState<TicketRow | null>(null);
  const [statoFilter, setStatoFilter] = useState<TicketRow["stato"] | "tutti">("tutti");
  const [prioritaFilter, setPrioritaFilter] = useState<TicketRow["priorita"] | "tutti">("tutti");
  const [search, setSearch] = useState("");
  const [nuovoOpen, setNuovoOpen] = useState(false);

  // Nome operatore reale per audit trail (prima passato come undefined → null in DB)
  const operatorName = (() => {
    if (profile?.first_name || profile?.last_name) {
      return `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim();
    }
    return user?.email ?? null;
  })();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statoFilter !== "tutti" && t.stato !== statoFilter) return false;
      if (prioritaFilter !== "tutti" && t.priorita !== prioritaFilter) return false;
      if (q) {
        const hay = `${t.titolo ?? ""} ${t.categoria ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, statoFilter, prioritaFilter, search]);

  const openCount = tickets.filter((t) => t.stato === "aperto" || t.stato === "in_lavorazione").length;

  // KPI counts: aperti, urgenti, vecchi (>7gg aperti), risolti
  const kpi = useMemo(() => {
    const today = new Date();
    return {
      open: openCount,
      urgent: tickets.filter(
        (t) =>
          t.priorita === "urgente" &&
          (t.stato === "aperto" || t.stato === "in_lavorazione"),
      ).length,
      stale: tickets.filter(
        (t) =>
          (t.stato === "aperto" || t.stato === "in_lavorazione") &&
          differenceInDays(today, new Date(t.created_at)) > 7,
      ).length,
      // "chiuso" non esiste tra gli stati (vedi union in useTicketAzienda):
      // il vecchio confronto era codice morto sempre-falso.
      resolved: tickets.filter((t) => t.stato === "risolto").length,
    };
  }, [tickets, openCount]);

  const hasActiveFilters =
    statoFilter !== "tutti" || prioritaFilter !== "tutti" || !!search;
  const togliFiltri = () => { setStatoFilter("tutti"); setPrioritaFilter("tutti"); setSearch(""); };
  const nuovo = (nome: string) => <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setNuovoOpen(true)}><Plus />{nome}</Button>;

  return (
    <div className="space-y-3">
      {tickets.length > 0 && (
        <NumeriPagina titolo="Supporto" icona={Ticket} numeri={[
          { nome: "Aperti", valore: kpi.open, tono: "attenzione" },
          { nome: "Urgenti", valore: kpi.urgent, tono: "critico" },
          { nome: "Vecchi (>7gg)", valore: kpi.stale, tono: "attenzione" },
          { nome: "Risolti", valore: kpi.resolved },
        ]} />
      )}

      <BarraElenco label="Ricerca e filtri dei ticket" destra={nuovo("Nuovo Ticket")}
        sotto={hasActiveFilters && (
          <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            {filtered.length} di {tickets.length}
            <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={togliFiltri}>Reset filtri</Button>
          </p>
        )}>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca ticket" placeholder="Cerca per titolo o categoria..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={statoFilter} onValueChange={(v) => setStatoFilter(v as TicketRow["stato"] | "tutti")}>
          <SelectTrigger aria-label="Stato" className="h-8 w-36 text-xs max-sm:w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(statoLabels) as (TicketRow["stato"] | "tutti")[]).map((s) => <SelectItem key={s} value={s}>{statoLabels[s]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={prioritaFilter} onValueChange={(v) => setPrioritaFilter(v as TicketRow["priorita"] | "tutti")}>
          <SelectTrigger aria-label="Priorità" className="h-8 w-36 text-xs max-sm:w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutte priorità</SelectItem>
            {(Object.keys(PRIORITA) as TicketRow["priorita"][]).map((p) => <SelectItem key={p} value={p}>{PRIORITA[p].label}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {isError ? <AvvisoScheda tono="errore">Impossibile caricare i ticket</AvvisoScheda> : (
        <Card className="overflow-hidden">
          {isLoading ? <SchedaInAttesa /> : filtered.length === 0 ? (
            <StatoVuoto icona={Ticket}
              titolo={tickets.length === 0 ? "Nessun ticket per questa azienda" : "Nessun ticket corrisponde ai filtri correnti"}
              azione={tickets.length === 0 ? nuovo("Crea il primo ticket") : undefined} />
          ) : (
            <TabellaScheda righe={filtered} chiave={(t) => t.id} onRiga={(t) => setSelectedTicket(t)}
              colonne={[
                { nome: "Oggetto", cella: (t) => t.titolo, classe: "max-w-md truncate font-medium max-lg:max-w-44", title: (t) => t.titolo },
                { nome: "Priorità", cella: priorita },
                { nome: "Stato", cella: stato },
                { nome: "Categoria", cella: (t) => categoria(t) || "—" },
                { nome: "Assegnato a", cella: (t) => t.assegnato_a_nome || "—", classe: "max-w-40 truncate max-lg:max-w-28", title: (t) => t.assegnato_a_nome ?? undefined },
                { nome: "Aperto", cella: daQuanto, title: data },
                { nome: "Data", cella: data, destra: true, soloComputer: true },
              ]}
              telefono={(t) => <>
                <p className="flex justify-between gap-2"><span className="truncate font-medium">{t.titolo}</span><span className="shrink-0 text-xs text-muted-foreground">{data(t)}</span></p>
                <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  {priorita(t)}<span>{stato(t)}</span>{categoria(t) && <span>{categoria(t)}</span>}<span>Aperto {daQuanto(t)}</span>
                  {t.assegnato_a_nome && <span>Assegnato a {t.assegnato_a_nome}</span>}
                </p>
              </>} />
          )}
        </Card>
      )}

      <TicketDetailDrawer
        ticket={selectedTicket}
        onClose={() => setSelectedTicket(null)}
        onCambiaStato={(ticketId, stato) => {
          cambiaStato.mutate(
            { ticketId, stato },
            {
              onSuccess: () =>
                setSelectedTicket((prev) => (prev ? { ...prev, stato } : prev)),
            }
          );
        }}
        isChangingState={cambiaStato.isPending}
      />

      <NuovoTicketModal
        open={nuovoOpen}
        onOpenChange={setNuovoOpen}
        // FIX schema: passiamo created_by_id (UUID) invece di aperto_da_nome.
        // Il hook fa manual join per mostrare il nome nella UI.
        onSubmit={(data, callbacks) =>
          creaTicket.mutate(
            {
              ...data,
              company_id: companyId,
              created_by_id: user?.id ?? null,
              aperto_da_nome: operatorName ?? undefined,
            },
            { onSuccess: callbacks.onSuccess },
          )
        }
        isLoading={creaTicket.isPending}
      />
    </div>
  );
}
