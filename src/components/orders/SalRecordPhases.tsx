import { useId, useState } from "react";
import { Download, Layers3, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatCurrency } from "@/lib/formatters";
import { nettoSal } from "@/lib/orders/salNetto";
import type { SalCertificato } from "@/lib/orders/salCertificato";
import { detrazioniDelPeriodo } from "@/lib/orders/salNuovoVerbale";
import { calcolaVociDelPeriodo, voceAvanzata, type SalVoce, type SalVoceSottofase } from "@/lib/orders/salPeriodo";
import { quantitaOltreContratto } from "@/lib/orders/salSottofasi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useFraseOltreContratto } from "./oltreContratto";

const formattaQuantita = (n: number) => Number(n).toLocaleString(intlCampo(), { maximumFractionDigits: 3 });
const euro = (n: number | null | undefined) => n == null ? "—" : formatCurrency(n);
const deltaPercentuale = (n: number | null | undefined) => n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString(intlCampo())} p.p.`;

function quantitaDellaVoce(voce: SalVoceSottofase) {
  if (voce.quantita_a_oggi == null && voce.quantita_contratto == null) return "—";
  const eseguita = voce.quantita_a_oggi == null ? "—" : formattaQuantita(voce.quantita_a_oggi);
  const prevista = voce.quantita_contratto == null ? "" : ` / ${formattaQuantita(voce.quantita_contratto)}`;
  return `${eseguita}${prevista}${voce.unita ? ` ${voce.unita}` : ""}`;
}

/** I metri fatti oltre il contratto non sono nel SAL: chi legge le quantità lo deve sapere lì. */
function oltreDellaVoce(voce: SalVoce | SalVoceSottofase, conImporti: boolean) {
  if (!("quantita_a_oggi" in voce) || ["corpo", "a corpo"].includes((voce.unita ?? "").trim().toLocaleLowerCase("it"))) return null;
  return quantitaOltreContratto({ quantita_contratto: voce.quantita_contratto, unita: voce.unita, quantita_a_oggi: voce.quantita_a_oggi, importo_contrattuale: conImporti ? voce.importo_contrattuale : null });
}

export function SalRecordPhases({ fasi, fasiPrecedenti, totale, precedente, certificato, certificatoPrima, nota, vedeImporti, pdfInCorso, onScaricaPdf }: {
  fasi: SalVoce[];
  fasiPrecedenti: SalVoce[] | null;
  totale: number;
  precedente: number;
  certificato: SalCertificato | null;
  certificatoPrima: SalCertificato | null;
  nota: string | null;
  vedeImporti: boolean;
  pdfInCorso: boolean;
  onScaricaPdf: (formato: "periodo" | "completo") => void;
}) {
  const t = useT();
  const fraseOltre = useFraseOltreContratto();
  // Si apre sul verbale intero (22/12/2026): partiva dalla prima macrofase, e sembrava che le altre non ci fossero.
  const [faseId, setFaseId] = useState<string | null>(fasi.length === 1 ? fasi[0].id : null);
  const [soloPeriodo, setSoloPeriodo] = useState(false);
  const [soloAvanzate, setSoloAvanzate] = useState(false);
  const titoloId = useId();
  const periodo = calcolaVociDelPeriodo(fasi, fasiPrecedenti);
  const fasiVisibili = soloAvanzate ? fasi.filter(voce => {
    const delta = periodo.get(voce.id);
    return voceAvanzata(delta) || Array.from(delta?.dettaglio.values() ?? []).some(voceAvanzata);
  }) : fasi;
  const fase = fasiVisibili.find((voce) => voce.id === faseId);
  const periodoFase = fase && periodo.get(fase.id);
  const sottofasi = [...(fase?.sal_voci_sottofasi ?? [])].sort((a, b) => a.posizione - b.posizione);
  const haSottofasi = sottofasi.length > 0;
  const righe = haSottofasi
    ? sottofasi
      .map((voce) => {
        const delta = periodoFase?.dettaglio.get(voce.id);
        const quantita = soloPeriodo
          ? delta?.quantita == null ? "—" : `${formattaQuantita(delta.quantita)}${voce.unita ? ` ${voce.unita}` : ""}`
          : quantitaDellaVoce(voce);
        return { voce, quantita, delta };
      })
      .filter(({ delta }) => !soloAvanzate || voceAvanzata(delta))
    : (fase ? [fase] : fasiVisibili).map((voce) => ({ voce, quantita: "", delta: periodo.get(voce.id) }));
  const quota = nettoSal(totale, precedente).daFatturare;
  const detrazioni = certificato ? detrazioniDelPeriodo(quota, certificato, certificatoPrima, fasiPrecedenti !== null) : [];
  const etichettaImporto = soloPeriodo ? t("Importo del periodo") : t("Cumulativo SAL");
  const avanza = (v: number, delta: number | null | undefined) => soloPeriodo ? deltaPercentuale(delta) : `${String(v).replace(".", ",")}%`;
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026, «fai lo stesso anche nella
  // commessa normale»). Le colonne seguono la vista: «Contrattuale» c'è solo nel cumulativo.
  type RigaSal = (typeof righe)[number];
  const tab = useTabellaAScelta<RigaSal>("commessa_sal_verbale", [
    { chiave: "voce", titolo: fase ? t("Lavorazione") : t("Macrofase"), prima: true, valore: (r) => r.voce.descrizione },
    ...(haSottofasi ? [{ chiave: "quantita", titolo: soloPeriodo ? t("Quantità del periodo") : t("Quantità a oggi"), destra: true,
      valore: (r: RigaSal) => (soloPeriodo ? r.delta?.quantita ?? null : "quantita_a_oggi" in r.voce ? r.voce.quantita_a_oggi : null) }] : []),
    { chiave: "avanzamento", titolo: soloPeriodo ? t("Δ Avanz.") : t("Avanz."), destra: true,
      valore: (r) => (soloPeriodo ? r.delta?.percentuale ?? null : r.voce.percentuale_avanzamento) },
    ...(vedeImporti && !soloPeriodo ? [{ chiave: "contrattuale", titolo: t("Contrattuale"), destra: true, valore: (r: RigaSal) => r.voce.importo_contrattuale }] : []),
    ...(vedeImporti ? [{ chiave: "importo", titolo: etichettaImporto, destra: true,
      valore: (r: RigaSal) => (soloPeriodo ? r.delta?.importo ?? null : r.voce.importo_sal) }] : []),
  ]);

  return (
    <>
      <div className="sal-record-phase-options">
        <div className="sal-record-phase-modes" role="group" aria-label={t("Vista del SAL")}>
          <button type="button" aria-pressed={soloPeriodo} onClick={() => setSoloPeriodo(true)}>{t("Solo questo SAL")}</button>
          <button type="button" aria-pressed={!soloPeriodo} onClick={() => setSoloPeriodo(false)}>{t("Cumulativo")}</button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input type="checkbox" className="h-4 w-4 accent-primary" checked={soloAvanzate} onChange={(e) => setSoloAvanzate(e.target.checked)} />
            {t("Solo voci avanzate")}
          </label>
          {vedeImporti && (
            <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={pdfInCorso}
              title={t("Scarica il verbale intero nel formato della vista selezionata")}
              onClick={() => onScaricaPdf(soloPeriodo ? "periodo" : "completo")}>
              {pdfInCorso ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
              {pdfInCorso ? t("Preparo il PDF…") : t("Scarica PDF")}
            </Button>
          )}
        </div>
      </div>
      <div className="sal-record-phase-layout">
        <nav className="sal-record-phase-nav" aria-label={t("Macrofasi del verbale")}>
          <button type="button" className="sal-record-phase-overview" aria-pressed={!fase} onClick={() => setFaseId(null)}>
            <Layers3 className="h-4 w-4 shrink-0" aria-hidden />
            <span>{t("Tutte le macrofasi")}</span>
            <small>{fasiVisibili.length}</small>
          </button>
          {fasiVisibili.map((voce) => (
            <button key={voce.id} type="button" aria-pressed={fase?.id === voce.id} onClick={() => setFaseId(voce.id)}>
              <span>{voce.descrizione}</span>
              <small>{avanza(voce.percentuale_avanzamento, periodo.get(voce.id)?.percentuale)}</small>
            </button>
          ))}
        </nav>
        <section key={fase?.id ?? "tutte"} className="sal-record-phase-panel" aria-labelledby={titoloId} tabIndex={0}>
          <div className="sal-record-phase-heading">
            <h3 id={titoloId}>{fase?.descrizione ?? t("Tutte le macrofasi")}</h3>
            <div className="flex items-center gap-2">
              {haSottofasi && <span>{t(righe.length === 1 ? "{n} lavorazione" : "{n} lavorazioni", { n: righe.length })}</span>}
              {righe.length > 0 && <SceltaColonne colonne={tab.scelta} compatto />}
            </div>
          </div>
          {fase && haSottofasi && (
            <dl className="sal-record-phase-stats">
              {vedeImporti && !soloPeriodo && <div><dt>{t("Contrattuale")}</dt><dd>{euro(fase.importo_contrattuale)}</dd></div>}
              <div><dt>{soloPeriodo ? t("Avanzamento del periodo") : t("Avanzamento")}</dt><dd>{avanza(fase.percentuale_avanzamento, periodoFase?.percentuale)}</dd></div>
              {vedeImporti && <div><dt>{etichettaImporto}</dt><dd>{euro(soloPeriodo ? periodoFase?.importo : fase.importo_sal)}</dd></div>}
            </dl>
          )}
          {righe.length > 0 ? <div className="sal-record-phase-table-scroll">
            <table className="sal-record-table w-full text-xs">
              <thead><tr>{tab.teste()}</tr></thead>
              <tbody>
                {tab.ordina(righe).map(({ voce, quantita, delta }) => {
                  const oltre = soloPeriodo ? null : oltreDellaVoce(voce, vedeImporti);
                  return <tr key={voce.id}>
                    {tab.celle({
                      voce: (
                        <th scope="row" className="text-left font-medium">
                          {fase ? voce.descrizione : (
                            <button type="button" className="text-left text-primary hover:underline" onClick={() => setFaseId(voce.id)}>{voce.descrizione}</button>
                          )}
                          {oltre && <small className="sal-oltre">{fraseOltre(oltre)}</small>}
                        </th>
                      ),
                      quantita: <td className="text-right text-muted-foreground">{quantita}</td>,
                      avanzamento: <td className="text-right">{avanza(voce.percentuale_avanzamento, delta?.percentuale)}</td>,
                      contrattuale: <td className="text-right text-muted-foreground">{euro(voce.importo_contrattuale)}</td>,
                      importo: <td className="text-right font-medium">{euro(soloPeriodo ? delta?.importo : voce.importo_sal)}</td>,
                    })}
                  </tr>;
                })}
              </tbody>
            </table>
          </div> : <p className="sal-record-phase-note" role="status">{t("Nessuna voce con avanzamento verificabile nel periodo.")}</p>}
          {soloPeriodo && righe.some(({ delta, quantita }) => delta?.percentuale == null || (vedeImporti && delta.importo == null) || quantita === "—") &&
            <p className="sal-record-phase-note">{t("Il trattino indica un dato del periodo non ricostruibile.")}</p>}
          {fase?.note && <p className="sal-record-phase-note">{t("Nota della fase · {nota}", { nota: fase.note })}</p>}
          {nota && <p className="sal-record-phase-note">{t("Nota del verbale · {nota}", { nota })}</p>}
        </section>
      </div>
      {vedeImporti && (
        <Collapsible className="sal-record-phase-footer">
          <div className="sal-record-phase-summary">
            <dl className="sal-record-phase-totals" aria-label={t("Totali del verbale")}>
              {!soloPeriodo && <div><dt>{t("Cumulativo del verbale")}</dt><dd>{euro(totale)}</dd></div>}
              {!soloPeriodo && precedente > 0 && <div><dt>{t("Già riconosciuto")}</dt><dd>{euro(precedente)}</dd></div>}
              {(soloPeriodo || precedente > 0) && <div className="sal-record-phase-quota" data-rettifica={quota < 0}><dt>{quota < 0 ? t("Rettifica da verificare") : t("Quota nuova del SAL")}</dt><dd>{euro(quota)}</dd></div>}
            </dl>
            {certificato && (
              <CollapsibleTrigger className="sal-record-phase-certificate">
                <span>{t("Netto del certificato")}<strong>{euro(certificato.netto)}</strong></span>
                <span className="sal-record-phase-dettaglio">{t("Dettaglio")}</span>
              </CollapsibleTrigger>
            )}
          </div>
          {certificato && <CollapsibleContent className="sal-record-phase-deductions">
            <dl aria-label={t("Detrazioni del certificato")}>
              <div><dt>{t("Lavori del periodo")}</dt><dd>{euro(quota)}</dd></div>
              {detrazioni.map(({ chiave, valori, amount }) => <div key={chiave}><dt>{t(chiave, valori)}</dt><dd>{euro(amount)}</dd></div>)}
              <div className="font-semibold"><dt>{t("Netto certificato · IVA esclusa")}</dt><dd>{euro(certificato.netto)}</dd></div>
            </dl>
            {detrazioni.length === 0 && <p className="sal-record-phase-note">{t("Nessuna detrazione nel periodo.")}</p>}
            {certificato.altre_detrazioni_nota && <p className="sal-record-phase-note">{certificato.altre_detrazioni_nota}</p>}
          </CollapsibleContent>}
        </Collapsible>
      )}
    </>
  );
}
