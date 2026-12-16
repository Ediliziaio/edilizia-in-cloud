/** /commercialista/scadenzario — tutte le scadenze di tutti i clienti: stato, incaricato, attività dello studio. */
import { useMemo, useState } from "react";
import { CalendarClock, Download, Plus, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { ElencoScadenze } from "@/components/accountant/area/ElencoScadenze";
import { NuovaAttivita } from "@/components/accountant/area/NuovaAttivita";
import { CercaStudio, FiltroPersona, riquadro, Scelta, StatoLettura, rigaFiltri } from "@/components/accountant/area/comuni";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { useSEO } from "@/hooks/useSEO";
import { useAzioneStudio, useScadenzarioStudio, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { eAperta, FINESTRE, filtraScadenze, GIORNI_INDIETRO, giorniDa, perServer, STATI_SCADENZA, TIPI_SCADENZA } from "@/lib/commercialista/scadenzarioStudio";
import { creaCsv, dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

export default function AccountantDeadlines() {
  useSEO({ title: "Scadenzario dello studio", noindex: true });
  const { valore, cambia } = useFiltriIndirizzo();
  const oggi = giornoIso(new Date());
  const finestra = FINESTRE.find((f) => f.value === valore("giorni"))?.value ?? "30";
  const al = giorniDa(oggi, Number(finestra));
  const q = useScadenzarioStudio(giorniDa(oggi, -GIORNI_INDIETRO), al);
  const colleghi = useStudioColleghi();
  const segna = useAzioneStudio("studio_segna_scadenze");
  const [nuova, setNuova] = useState(false);
  const [scelte, setScelte] = useState<ReadonlySet<string>>(new Set());

  const filtri = { cerca: valore("q"), cliente: valore("cliente"), chi: valore("chi"), tipo: valore("tipo"), stato: valore("stato"), io: colleghi.io?.user_id };
  const base = filtraScadenze(q.voci, { ...filtri, stato: "tutte" }), voci = filtraScadenze(q.voci, filtri);
  // Si agisce solo su ciò che si vede: una scelta nascosta da un filtro non conta.
  const agisci = voci.filter((v) => scelte.has(v.k)), bloccate = agisci.filter((v) => v.statoDaAzienda).length;
  const aperte = base.filter(eAperta);
  const conti = [
    { t: "Passate da chiudere", n: aperte.filter((v) => v.scadenza < oggi).length, grave: true },
    { t: "Entro 7 giorni", n: aperte.filter((v) => v.scadenza >= oggi && v.scadenza <= giorniDa(oggi, 7)).length },
    { t: "Senza incaricato", n: aperte.filter((v) => !v.incaricato).length },
    { t: "Chiuse", n: base.length - aperte.length },
  ];
  const nomi = useMemo(() => new Map(colleghi.colleghi.map((c) => [c.user_id, c.nome])), [colleghi.colleghi]);
  const senzaRegime = q.clienti.filter((c) => !c.iva_periodicita);
  const attivi = ["q", "cliente", "chi", "tipo", "stato"].some((k) => valore(k));

  function applica(cambi: Record<string, unknown>) {
    const righe = "stato" in cambi ? agisci.filter((v) => !v.statoDaAzienda) : agisci;
    if (righe.length === 0) return;
    segna.mutate({ p_voci: righe.map(perServer), p_cambi: cambi }, { onSuccess: () => { toast.success(righe.length === 1 ? "Scadenza aggiornata" : `${righe.length} scadenze aggiornate`); setScelte(new Set()); } });
  }
  function esporta() {
    scaricaCsv(`scadenzario-studio-${oggi}.csv`, creaCsv(["Scadenza", "Cosa", "Cliente", "Tipo", "Stato", "Se ne occupa", "Importo", "Nota"], voci.map((v) => [
      dataBreve(v.scadenza), v.titolo, v.cliente, TIPI_SCADENZA.find((t) => t.value === v.tipo)?.label ?? "", STATI_SCADENZA.find((s) => s.value === v.stato)!.label, nomi.get(v.incaricato ?? "") ?? "", v.importo, v.nota,
    ])));
  }

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Scadenzario dello studio" icon={CalendarClock} description={`Fino al ${dataBreve(al)}, con quelle degli ultimi ${GIORNI_INDIETRO} giorni`} action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" className="gap-1.5" disabled={!voci.length} onClick={esporta}><Download aria-hidden="true" className="size-4" /> Excel</Button>
          <Button variant="outline" className="gap-1.5" disabled={!voci.length} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa</Button>
          {colleghi.puoScrivere && <Button className="gap-1.5" disabled={!q.clienti.length} onClick={() => setNuova(true)}><Plus aria-hidden="true" className="size-4" /> Nuova attività</Button>}
        </div>} />
      {nuova && <NuovaAttivita onChiudi={() => setNuova(false)} clienti={q.clienti} colleghi={colleghi.incaricabili} iniziali={valore("cliente") ? [valore("cliente")] : []} data={oggi} />}
      <StatoLettura q={q}>
        <dl className="grid grid-cols-4 divide-x overflow-hidden rounded-xl border bg-card">
          {conti.map((c) => <div key={c.t} className="flex min-w-0 flex-col-reverse justify-end px-2 py-2.5 sm:px-4"><dt className="text-[11px] leading-tight text-muted-foreground sm:text-xs">{c.t}</dt><dd className={cn("text-lg font-semibold tabular-nums sm:text-xl", c.grave && c.n > 0 && "text-red-700 dark:text-red-300")}>{c.n}</dd></div>)}
        </dl>
        <div className={rigaFiltri}>
          <CercaStudio etichetta="Cerca cliente o scadenza" valore={valore("q")} onChange={(v) => cambia({ q: v })} />
          <Scelta aria-label="Periodo" value={finestra} onChange={(e) => cambia({ giorni: e.target.value === "30" ? "" : e.target.value })}>{FINESTRE.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</Scelta>
          <FiltroPersona valore={valore("chi")} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />
          <Scelta aria-label="Stato" value={valore("stato")} onChange={(e) => cambia({ stato: e.target.value })}><option value="">Da chiudere</option><option value="chiuse">Chiuse</option><option value="tutte">Tutte</option>{STATI_SCADENZA.map((s) => <option key={s.value} value={s.value}>Solo «{s.label.toLowerCase()}»</option>)}</Scelta>
          <Scelta aria-label="Tipo" value={valore("tipo")} onChange={(e) => cambia({ tipo: e.target.value })}><option value="">Tutti i tipi</option>{TIPI_SCADENZA.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Scelta>
          <Scelta aria-label="Cliente" className="w-44" value={valore("cliente")} onChange={(e) => cambia({ cliente: e.target.value })}><option value="">Tutti i clienti</option>{q.clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.nome}</option>)}</Scelta>
          {attivi && <Button size="sm" variant="ghost" onClick={() => cambia({ q: "", cliente: "", chi: "", tipo: "", stato: "" })}>Azzera filtri</Button>}
        </div>
        {agisci.length > 0 && (
          <div role="group" aria-label="Azioni sulle scadenze scelte" className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm shadow-sm lg:top-2 print:hidden">
            <b className="font-medium">{agisci.length} {agisci.length === 1 ? "scelta" : "scelte"}</b>
            <Button size="sm" disabled={segna.isPending || bloccate === agisci.length} onClick={() => applica({ stato: "fatto" })}>Segna fatte</Button>
            <Scelta aria-label="Cambia stato alle scelte" value="" disabled={segna.isPending || bloccate === agisci.length} onChange={(e) => applica({ stato: e.target.value })}><option value="" disabled>Altro stato…</option>{STATI_SCADENZA.filter((s) => s.value !== "fatto").map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Scelta>
            <Scelta aria-label="Assegna le scelte" value="" disabled={segna.isPending} onChange={(e) => applica({ assegnata_a: e.target.value === "-" ? null : e.target.value })}><option value="" disabled>Assegna a…</option><option value="-">Chi segue il cliente</option>{colleghi.incaricabili.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}</Scelta>
            <Button size="sm" variant="ghost" onClick={() => setScelte(new Set())}>Annulla scelta</Button>
            {bloccate > 0 && <span className="text-xs text-muted-foreground">{bloccate} già {bloccate === 1 ? "chiusa" : "chiuse"} dall’azienda: lo stato resta com’è.</span>}
          </div>
        )}
        <section aria-label="Scadenze" className={cn(riquadro, "overflow-clip")}>
          {voci.length === 0 ? <p className="p-5 text-sm">{q.clienti.length === 0 ? "Nessuna delega attiva." : attivi ? "Nessuna scadenza con questi filtri." : "Niente da chiudere in questo periodo."}</p>
            : <ElencoScadenze voci={voci} colleghi={colleghi} oggi={oggi} selezione={{ scelte, cambia: (chiavi, dentro) => setScelte((s) => { const n = new Set(s); for (const k of chiavi) if (dentro) n.add(k); else n.delete(k); return n; }) }} />}
        </section>
        <div className="space-y-1 text-xs text-muted-foreground">
          {senzaRegime.length > 0 && <p>Senza date IVA perché l’azienda non ha impostato la periodicità: {senzaRegime.map((c) => c.nome).join(", ")}.</p>}
          <p>IVA e LIPE hanno le date ordinarie, senza eventuali proroghe. F24 e adempimenti arrivano dal gestionale dell’azienda. Segnare qui una scadenza non cambia niente nell’azienda.</p>
        </div>
      </StatoLettura>
    </div>
  );
}
