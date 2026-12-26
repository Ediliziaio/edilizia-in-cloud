import { useMemo, useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { escapeCsvCell } from "@/lib/csvExport";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useLifecycleEvents, type LifecycleEvent } from "@/hooks/useLifecycleEvents";
import { statusConfig } from "@/lib/companyUtils";
import { cn } from "@/lib/utils";
import type { CompanyStatus } from "@/types/auth";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";

const EVENT_TYPE_LABELS: Record<string, string> = {
  activated: "Attivazione",
  upgraded: "Passaggio a un piano superiore",
  downgraded: "Passaggio a un piano inferiore",
  plan_changed: "Cambio piano",
  payment_received: "Pagamento ricevuto",
  cancelled: "Cancellazione",
  suspended: "Sospensione",
  reactivated: "Riattivazione",
  trial_started: "Inizio prova",
  trial_extended: "Prova allungata",
  trial_expired: "Prova finita",
  renewed: "Rinnovo",
};
const NEGATIVI = new Set(["downgraded", "cancelled", "trial_expired"]);

const nomeEvento = (tipo: string) => EVENT_TYPE_LABELS[tipo] ?? tipo.replace(/_/g, " ").replace(/^\w/, (l) => l.toUpperCase());
const nomeStato = (stato: string | null) => (stato ? (statusConfig[stato as CompanyStatus]?.label ?? stato) : "—");

function exportCsv(events: LifecycleEvent[]) {
  const headers = ["Data", "Tipo evento", "Stato precedente", "Stato nuovo", "Piano", "Note"];
  const rows = events.map((e) => [
    new Date(e.created_at).toLocaleString("it-IT"),
    e.event_type,
    e.old_status ?? "",
    e.new_status ?? "",
    e.plan_id ?? "",
    e.notes ?? "",
  ]);
  const csv = [headers, ...rows].map((r) => r.map((v) => escapeCsvCell(v, ";")).join(";")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `storico_abbonamento_${new Date().toLocaleDateString("en-CA")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function TabLifecycle({ companyId }: { companyId: string }) {
  const { events, isLoading, isError } = useLifecycleEvents(companyId);
  const [typeFilter, setTypeFilter] = useState("tutti");

  const filteredEvents = useMemo(
    () => (typeFilter === "tutti" ? events : events.filter((e) => e.event_type === typeFilter)),
    [events, typeFilter],
  );
  const availableTypes = useMemo(() => [...new Set(events.map((e) => e.event_type))].sort(), [events]);

  const quando = (e: LifecycleEvent) => format(new Date(e.created_at), "dd/MM/yy HH:mm", { locale: it });
  const evento = (e: LifecycleEvent) => <span className={cn(NEGATIVI.has(e.event_type) && "text-destructive")}>{nomeEvento(e.event_type)}</span>;
  const passaggio = (e: LifecycleEvent) => (e.old_status && e.new_status ? `${nomeStato(e.old_status)} → ${nomeStato(e.new_status)}` : nomeStato(e.new_status ?? e.old_status));
  const codice = "max-w-[6rem] truncate text-muted-foreground";

  return (
    <>
      <BarraElenco label="Filtri storico abbonamento" destra={
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => exportCsv(filteredEvents)} disabled={filteredEvents.length === 0}><Download />Esporta CSV</Button>
      }>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger aria-label="Tipo di evento" className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutti gli eventi</SelectItem>
            {availableTypes.map((t) => <SelectItem key={t} value={t}>{nomeEvento(t)}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{filteredEvents.length} {filteredEvents.length === 1 ? "evento" : "eventi"}</span>
      </BarraElenco>
      <Riquadro titolo="Storico abbonamento">
        {isLoading ? <SchedaInAttesa /> : isError ? (
          <AvvisoScheda tono="errore" className="m-3">Impossibile caricare lo storico</AvvisoScheda>
        ) : filteredEvents.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            {typeFilter === "tutti" ? "Nessun evento registrato per questa azienda" : `Nessun evento di tipo "${nomeEvento(typeFilter)}"`}
          </p>
        ) : (
          <TabellaScheda
            nome="Storico abbonamento"
            righe={filteredEvents}
            chiave={(e) => e.id}
            colonne={[
              { nome: "Data", cella: quando, classe: "text-muted-foreground tabular-nums" },
              { nome: "Evento", cella: evento, title: (e) => (e.plan_id ? `ID piano: ${e.plan_id}${e.previous_plan_id ? `, prima ${e.previous_plan_id}` : ""}` : undefined), classe: "font-medium" },
              { nome: "Stato", cella: passaggio },
              { nome: "Note", cella: (e) => e.notes || "—", title: (e) => e.notes ?? undefined, classe: "max-w-[12rem] truncate xl:max-w-[28rem]" },
              { nome: "ID piano", cella: (e) => e.plan_id ?? "—", title: (e) => e.plan_id ?? undefined, classe: codice, soloComputer: true },
              { nome: "ID piano prima", cella: (e) => e.previous_plan_id ?? "—", title: (e) => e.previous_plan_id ?? undefined, classe: codice, soloComputer: true },
              { nome: "Eseguito da", cella: (e) => e.performed_by ?? "—", title: (e) => e.performed_by ?? undefined, classe: codice },
            ]}
            telefono={(e) => (
              <>
                <p className="flex justify-between gap-2 font-medium"><span>{evento(e)}</span><span className="shrink-0 text-xs font-normal text-muted-foreground">{quando(e)}</span></p>
                <p className="text-xs text-muted-foreground">{[passaggio(e) !== "—" && passaggio(e), e.notes].filter(Boolean).join(" · ")}</p>
                {(e.plan_id || e.previous_plan_id || e.performed_by) && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer py-1">Dettagli</summary>
                    {e.plan_id && <p className="break-all">ID piano: {e.plan_id}</p>}
                    {e.previous_plan_id && <p className="break-all">ID piano prima: {e.previous_plan_id}</p>}
                    {e.performed_by && <p className="break-all">Eseguito da: {e.performed_by}</p>}
                  </details>
                )}
              </>
            )}
          />
        )}
      </Riquadro>
    </>
  );
}
