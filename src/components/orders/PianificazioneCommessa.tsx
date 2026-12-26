import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calcolaFineLavori, dataValida, type SettimanaLavorativa } from "@/lib/orders/pianificazioneAvvio";
import { OfficeSelect } from "./OfficeSelect";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

export type CampoDataPiano = "work_start_date" | "work_end_date" | "expected_date" | "warehouse_arrival_date";
interface Props {
  date: Partial<Record<CampoDataPiano, Date>>;
  onData: (campo: CampoDataPiano, valore: Date | undefined) => void;
  durata: string;
  onDurata: (valore: string) => void;
  settimana: SettimanaLavorativa;
  onSettimana: (valore: SettimanaLavorativa) => void;
  erroreFine?: string;
}

export function PianificazioneCommessa({ date, onData, durata, onDurata, settimana, onSettimana, erroreFine }: Props) {
  const t = useT();
  const [dettagli, setDettagli] = useState(!!(date.expected_date || date.warehouse_arrival_date));
  const fineCalcolata = calcolaFineLavori(date.work_start_date, Number(durata), settimana);
  const finePrima = dataValida(date.work_end_date) && dataValida(date.work_start_date) && date.work_end_date < date.work_start_date;
  const materialiTardi = dataValida(date.warehouse_arrival_date) && dataValida(date.work_start_date) && date.warehouse_arrival_date > date.work_start_date;
  const aggiornaData = (nome: CampoDataPiano, valore: string) => {
    const nuova = valore ? new Date(`${valore}T00:00:00`) : undefined;
    onData(nome, dataValida(nuova) ? nuova : undefined);
  };
  const campo = (nome: CampoDataPiano, titolo: string) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`piano-${nome}`} className="text-xs sm:text-sm">{titolo}</Label>
      <Input id={`piano-${nome}`} type="date" className="h-10 min-w-0 w-full bg-white text-sm"
        value={dataValida(date[nome]) ? format(date[nome]!, "yyyy-MM-dd") : ""}
        aria-invalid={nome === "work_end_date" && !!(finePrima || erroreFine)}
        aria-describedby={nome === "work_end_date" && (finePrima || erroreFine) ? "errore-fine-piano" : undefined}
        onInput={(e) => aggiornaData(nome, e.currentTarget.value)}
        onChange={(e) => aggiornaData(nome, e.target.value)} />
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
        {campo("work_start_date", t("Inizio lavori"))}
        {campo("work_end_date", t("Fine lavori prevista"))}
      </div>
      {(finePrima || erroreFine) && <p id="errore-fine-piano" role="alert" className="text-xs text-red-600">{erroreFine || t("La fine lavori non può precedere l’inizio.")}</p>}
      {/* Durata e settimana servono solo a stimare la fine: una riga sola, col pulsante accanto. */}
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="piano-durata" className="text-xs">{t("Durata stimata · giorni lavorativi")}</Label>
          <Input id="piano-durata" type="number" min={1} max={3660} step={1} inputMode="numeric" className="h-10 bg-white" placeholder={t("Es. 40")} value={durata} onChange={(e) => onDurata(e.target.value)} />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="piano-settimana" className="text-xs">{t("Settimana di lavoro")}</Label>
          <OfficeSelect id="piano-settimana" label={t("Settimana lavorativa")} value={String(settimana)} onValueChange={(v) => onSettimana(Number(v) as SettimanaLavorativa)}
            options={[{ value: "5", label: t("Lun – ven") }, { value: "6", label: t("Lun – sab") }]} />
        </div>
        <Button type="button" variant="outline" className="h-10 max-sm:col-span-2" disabled={!fineCalcolata} onClick={() => onData("work_end_date", fineCalcolata)}>
          <CalendarDays className="mr-1.5 h-4 w-4" />{t("Calcola fine")}
        </Button>
      </div>
      <p className="!mt-1.5 text-xs text-muted-foreground" aria-live="polite">
        {fineCalcolata ? t("Fine stimata: {data}, festività escluse.", { data: format(fineCalcolata, "d MMM yyyy", { locale: dateFnsCampo() }) }) : t("Inizio e durata: «Calcola fine» stima la data.")}
      </p>
      <div className="border-t border-slate-100 pt-1.5 dark:border-border">
        <Button type="button" variant="ghost" className="h-9 w-full justify-between px-0 text-sm text-slate-600 hover:bg-transparent" aria-expanded={dettagli} aria-controls="date-secondarie-piano" onClick={() => setDettagli(!dettagli)}>
          {t("Date cliente e materiali")} <ChevronDown className={`h-4 w-4 transition-transform ${dettagli ? "rotate-180" : ""}`} />
        </Button>
        {!dettagli && (date.expected_date || date.warehouse_arrival_date) && <p className="text-xs text-slate-500">{t("Date aggiuntive impostate")}</p>}
        {dettagli && <div id="date-secondarie-piano" className="mt-2 grid gap-3 sm:grid-cols-2">
          <div>{campo("expected_date", t("Data prevista per il cliente"))}<p className="mt-1 text-[11px] text-slate-500">{t("Riferimento cliente, distinto dalle date di lavoro.")}</p></div>
          <div>{campo("warehouse_arrival_date", t("Arrivo merce in magazzino"))}<p className="mt-1 text-[11px] text-slate-500">{t("Facoltativa: non tutti i lavori prevedono un passaggio in magazzino.")}</p></div>
        </div>}
      </div>
      {materialiTardi && <p role="status" className="rounded-lg bg-orange-50 p-2.5 text-xs text-orange-800 dark:bg-orange-950/40 dark:text-orange-300">{t("La merce arriva dopo l’inizio lavori: verifica quali fasi possono partire senza quei materiali.")}</p>}
    </div>
  );
}
