/** /commercialista/esportazioni — registri IVA e XML di uno o più clienti in un solo zip. */
import { useEffect, useRef, useState } from "react";
import { Download, FolderDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { ElencoClienti } from "@/components/accountant/area/ElencoClienti";
import { Barra, FiltroPersona, riquadro, Scelta, StatoLettura } from "@/components/accountant/area/comuni";
import { useSEO } from "@/hooks/useSEO";
import { registraEsportazione, useStudioClienti, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useAccountantFirm } from "@/hooks/accountant/useAccountantPortalData";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { codiceUltimoMese, periodiChiusura, periodoDaCodice } from "@/lib/commercialista/chiusuraPeriodo";
import { seguitoDa } from "@/lib/commercialista/clientiStudio";
import { COSA_ESPORTARE, esportaClienti, type CosaEsportare, type EsitoEsportazione } from "@/lib/commercialista/esportazioniStudio";
import { dataBreve } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const ESITI = { ok: { t: "Completo", c: "text-emerald-700 dark:text-emerald-300" }, avviso: { t: "Da controllare", c: "text-amber-800 dark:text-amber-300" }, vuoto: { t: "Vuoto", c: "text-muted-foreground" }, errore: { t: "Non esportato", c: "text-red-700 dark:text-red-300" } };

export default function AccountantExports() {
  useSEO({ title: "Scarica documenti", noindex: true });
  const { valore, cambia } = useFiltriIndirizzo();
  const elenco = useStudioClienti(), colleghi = useStudioColleghi();
  const { data: firm } = useAccountantFirm();
  const { mesi, trimestri, anni } = periodiChiusura();
  const periodo = periodoDaCodice(valore("periodo")) ?? periodoDaCodice(codiceUltimoMese())!;
  const [scelti, setScelti] = useState<ReadonlySet<string>>(() => new Set(valore("cliente") ? [valore("cliente")] : []));
  const [cosa, setCosa] = useState<ReadonlySet<CosaEsportare>>(new Set(["vendite", "acquisti"]));
  const [lavoro, setLavoro] = useState<{ testo: string; fatti: number; totale: number } | null>(null);
  const [esito, setEsito] = useState<{ esiti: EsitoEsportazione[]; periodo: string; messaggio: string } | null>(null);
  const fermato = useRef(false);
  // Chi lascia la pagina non resta con un'esportazione che gira.
  useEffect(() => { fermato.current = false; return () => { fermato.current = true; }; }, []);

  const visti = elenco.clienti.filter((c) => seguitoDa(c.responsabile, valore("chi"), colleghi.miei));
  const da = visti.filter((c) => scelti.has(c.company_id));

  async function esporta() {
    fermato.current = false;
    setEsito(null);
    setLavoro({ testo: "Inizio", fatti: 0, totale: 1 });
    try {
      const { blob, esiti } = await esportaClienti({ clienti: da.map((c) => ({ id: c.company_id, nome: c.nome })), dal: periodo.dal, al: periodo.al, cosa,
        avanzamento: (testo, fatti, totale) => setLavoro({ testo, fatti, totale }), fermato: () => fermato.current });
      if (fermato.current) { setEsito({ esiti: [], periodo: periodo.label, messaggio: "Esportazione fermata: nessun file scaricato." }); return; }
      if (blob) {
        const url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url;
        a.download = `studio-documenti-${periodo.codice}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        // Chi ha scaricato cosa, e di chi: una riga per azienda nel registro dello studio.
        // Gli esiti portano il nome del cliente: due clienti omonimi contano entrambi (meglio una riga in più che una in meno).
        const nomiUsciti = new Set(esiti.filter((e) => e.stato === "ok" || e.stato === "avviso").map((e) => e.cliente));
        const uscite = da.filter((c) => nomiUsciti.has(c.nome)).map((c) => c.company_id);
        if (firm?.id) void registraEsportazione(firm.id, uscite, periodo.dal, periodo.al, [...cosa]);
      }
      const no = esiti.filter((e) => e.stato === "errore").length;
      setEsito({ esiti, periodo: periodo.label, messaggio: !blob ? "Nessun file da scaricare per questa scelta." : no ? `File scaricato, ma ${no === 1 ? "un documento non è uscito" : `${no} documenti non sono usciti`}.` : "File scaricato." });
    } catch {
      setEsito({ esiti: [], periodo: periodo.label, messaggio: "Esportazione non riuscita. Riprova con meno clienti." });
    } finally { setLavoro(null); }
  }

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Scarica documenti" icon={FolderDown} description="Registri IVA e fatture elettroniche, una cartella per cliente" />
      <StatoLettura q={elenco}>
        {elenco.clienti.length === 0 ? <p className="rounded-xl border bg-card p-5 text-sm">Nessuna delega attiva.</p> : (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className={cn(riquadro, "space-y-3 p-3 sm:p-4")}>
              <FiltroPersona valore={valore("chi")} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />
              <ElencoClienti clienti={visti} scelti={new Set(da.map((c) => c.company_id))} onChange={setScelti} alto="max-h-[26rem]" />
            </div>
            <div className={cn(riquadro, "space-y-4 p-3 sm:p-4")}>
              <label className="block space-y-1 text-sm font-medium">Periodo
                <Scelta className="block w-full font-normal" value={periodo.codice} onChange={(e) => cambia({ periodo: e.target.value })}>
                  {![...mesi, ...trimestri, ...anni].some((p) => p.codice === periodo.codice) && <option value={periodo.codice}>{periodo.label}</option>}
                  <optgroup label="Mesi">{mesi.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
                  <optgroup label="Trimestri">{trimestri.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
                  <optgroup label="Anni">{anni.map((p) => <option key={p.codice} value={p.codice}>{p.label}</option>)}</optgroup>
                </Scelta>
                <span className="block text-xs font-normal text-muted-foreground">Dal {dataBreve(periodo.dal)} al {dataBreve(periodo.al)}</span>
              </label>
              <fieldset><legend className="mb-1.5 text-sm font-medium">Cosa esportare</legend>
                <div className="space-y-2">{COSA_ESPORTARE.map((c) => <label key={c.value} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={cosa.has(c.value)} onChange={(e) => setCosa((s) => { const n = new Set(s); if (e.target.checked) n.add(c.value); else n.delete(c.value); return n; })} /><span>{c.label}<span className="block text-xs text-muted-foreground">{c.nota}</span></span></label>)}</div>
              </fieldset>
              {lavoro ? (
                <div role="status" className="space-y-2 text-sm"><Barra etichetta="Avanzamento dell’esportazione" fatti={lavoro.fatti} totale={lavoro.totale} /><p className="break-words">{lavoro.testo}</p><Button size="sm" variant="outline" onClick={() => { fermato.current = true; }}>Ferma</Button></div>
              ) : <Button className="w-full gap-1.5" disabled={!da.length || !cosa.size} onClick={() => void esporta()}><Download aria-hidden="true" className="size-4" /> {da.length > 1 ? `Esporta ${da.length} clienti` : "Esporta"}</Button>}
              {!da.length && <p className="text-xs text-muted-foreground">Scegli almeno un cliente.</p>}
            </div>
          </div>
        )}
        {esito && <section aria-labelledby="esito" className={riquadro}>
          <h2 id="esito" className="border-b p-3 text-base font-semibold sm:px-4">Esito, {esito.periodo}</h2>
          <p role="status" className="px-3 pt-3 text-sm sm:px-4">{esito.messaggio}</p>
          <ul className="divide-y p-3 text-sm sm:px-4">{esito.esiti.map((e, i) => <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5"><span className="min-w-0 flex-[1_1_16rem] break-words"><b className="font-medium">{e.cliente}</b> · {e.cosa}</span><span className={cn("font-medium", ESITI[e.stato].c)}>{ESITI[e.stato].t}</span><span className="min-w-0 break-words text-muted-foreground">{e.dettaglio}</span></li>)}</ul>
        </section>}
        <p className="text-xs text-muted-foreground">I registri riportano i documenti presenti nel gestionale: non sostituiscono la liquidazione approvata dall’azienda. Nello zip trovi anche il riepilogo e l’esito di ogni file.</p>
      </StatoLettura>
    </div>
  );
}
