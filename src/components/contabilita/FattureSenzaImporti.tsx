/**
 * L'elenco delle fatture col solo totale, 30/11/2026.
 *
 * La vista IVA diceva già quante sono e in quali mesi («94 ricevute col solo totale, gennaio–luglio»),
 * ma non quali: chi deve rimetterle a posto non sapeva da dove partire. Qui si aprono una per una,
 * col numero, la controparte e il totale che l'import ha portato, e si portano fuori in Excel o CSV
 * per chiederle allo studio o al gestionale di prima.
 *
 * Perché la loro IVA non c'è: l'import le ha caricate col solo totale del documento. Senza
 * imponibile, imposta e riepilogo per aliquota la contabilità non può dividere il totale, quindi
 * quei mesi in liquidazione valgono zero. Si completano con l'XML, oppure si confermano i periodi
 * riportando i totali dei registri IVA.
 */
import { useState } from "react";
import { FileSpreadsheet, Printer } from "lucide-react";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { Button } from "@/components/ui/button";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { elencoSenzaImporti, mesiInLettere, totaleSenzaImporti, type DocumentoSenzaImporti } from "@/lib/contabilita/controlloIva";
import { htmlDocumentoContabile, type AziendaIntestazione } from "@/lib/contabilita/documentoContabile";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { neutralizeCsvFormula } from "@/lib/csvExport";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const dataIt = (d: string) => d.slice(0, 10).split("-").reverse().join("/");
const lato = (l: DocumentoSenzaImporti["lato"]) => (l === "emesse" ? "Emessa" : "Ricevuta");

export function htmlFattureSenzaImporti(d: {
  azienda: AziendaIntestazione;
  anno: number;
  righe: readonly DocumentoSenzaImporti[];
}): string {
  const t = totaleSenzaImporti(d.righe);
  return htmlDocumentoContabile<DocumentoSenzaImporti>({
    titolo: "Fatture col solo totale, senza IVA",
    periodo: `Anno ${d.anno} · ${mesiInLettere(d.righe.map((r) => r.data))}`,
    sottotitolo: "Documenti importati senza imponibile, imposta e riepilogo per aliquota: la loro IVA non è nei registri né nella liquidazione. Si completano con l'XML, oppure si confermano quei periodi riportando i totali dei registri IVA.",
    azienda: d.azienda,
    riepilogo: [
      { etichetta: "Documenti", valore: String(d.righe.length) },
      { etichetta: "Totale emesse", valore: formatCurrency(t.emesse) },
      { etichetta: "Totale ricevute", valore: formatCurrency(t.ricevute) },
    ],
    colonne: [
      { intestazione: "Data", valore: (r) => dataIt(r.data), compatta: true, larghezza: "12%" },
      { intestazione: "Tipo", valore: (r) => lato(r.lato), compatta: true, larghezza: "12%" },
      { intestazione: "Numero", valore: (r) => String(r.numero ?? ""), larghezza: "20%" },
      { intestazione: "Controparte", valore: (r) => String(r.controparte ?? ""), larghezza: "40%" },
      { intestazione: "Totale documento", valore: (r) => (r.totale == null ? "" : formatCurrency(r.totale)), allinea: "destra", compatta: true, larghezza: "16%" },
    ],
    righe: elencoSenzaImporti(d.righe),
    totali: [
      { etichetta: "Totale emesse", valore: formatCurrency(t.emesse) },
      { etichetta: "Totale ricevute", valore: formatCurrency(t.ricevute) },
    ],
    vuoto: "Nessuna fattura col solo totale: l'IVA dell'anno è completa.",
  });
}

export function FattureSenzaImporti({ anno, documenti, azienda }: {
  anno: number;
  documenti: readonly DocumentoSenzaImporti[];
  azienda: AziendaIntestazione;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [stampa, setStampa] = useState<string | null>(null);
  if (!documenti.length) return null;
  const righe = elencoSenzaImporti(documenti);
  const totali = totaleSenzaImporti(documenti);
  const emesse = righe.filter((r) => r.lato === "emesse").length;
  const nomeFile = `fatture-senza-importi-${anno}`;
  const scaricaExcel = (): void => void exportXlsx({
    filename: `${nomeFile}.xlsx`,
    brand: { company_name: azienda.ragione_sociale || undefined, title: "Fatture col solo totale, senza IVA", subtitle: `Anno ${anno}` },
    sheets: [{
      name: "Senza importi",
      rows: righe.map((r) => ({
        data: dataIt(r.data), tipo: lato(r.lato), numero: r.numero ?? "",
        controparte: r.controparte ?? "", totale: r.totale ?? null,
      })) as unknown[],
      columns: [
        { header: "Data", key: "data", width: 12 },
        { header: "Tipo", key: "tipo", width: 12 },
        { header: "Numero", key: "numero", width: 24 },
        { header: "Controparte", key: "controparte", width: 46 },
        { header: "Totale documento", key: "totale", type: "number" as const, width: 18 },
      ],
    }] as never,
  });
  const esportaCsv = () => {
    const cella = (v: string | number | null | undefined) => {
      if (v === null || v === undefined) return "";
      const testo = typeof v === "number" ? v.toFixed(2).replace(".", ",") : neutralizeCsvFormula(String(v));
      return /[";\n\r]/.test(testo) ? `"${testo.replace(/"/g, '""')}"` : testo;
    };
    const csv = [
      ["Data", "Tipo", "Numero", "Controparte", "Totale documento"].join(";"),
      ...righe.map((r) => [dataIt(r.data), lato(r.lato), r.numero ?? "", r.controparte ?? "", r.totale ?? ""].map(cella).join(";")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nomeFile}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={t("Fatture senza importi — anteprima di stampa")} fileName={nomeFile} soloPdf />
      )}
      <AvvisoInRiga largo testo={<>{t("Da completare")} · {t("{n} fatture", { n: righe.length })}</>}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-full">
          <p className="font-semibold">
            {t("{n} fatture col solo totale ({mesi}): la loro IVA non è nei registri", { n: righe.length, mesi: mesiInLettere(righe.map((r) => r.data)) })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("{emesse} emesse e {ricevute} ricevute · {totEmesse} e {totRicevute} di totali documento, senza imponibile né imposta", {
              emesse, ricevute: righe.length - emesse,
              totEmesse: formatCurrency(totali.emesse), totRicevute: formatCurrency(totali.ricevute),
            })}
          </p>
        </div>
        <Button size="sm" variant="outline" aria-expanded={aperto} onClick={() => setAperto((v) => !v)}>
          {aperto ? t("Chiudi l'elenco") : t("Vedi quali sono")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setStampa(htmlFattureSenzaImporti({ azienda, anno, righe }))}>
          <Printer className="mr-1 h-4 w-4" />{t("Stampa")}
        </Button>
        <Button size="sm" variant="outline" onClick={scaricaExcel}>
          <FileSpreadsheet className="mr-1 h-4 w-4" />{t("Excel")}
        </Button>
        <button type="button" onClick={esportaCsv} className="text-xs text-primary hover:underline">{t("Esporta CSV")}</button>
      </div>
      {aperto && (
        <div className="max-h-80 overflow-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted/60 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">{t("Data")}</th><th className="p-2">{t("Tipo")}</th><th className="p-2">{t("Numero")}</th>
                <th className="p-2">{t("Controparte")}</th><th className="p-2 text-right">{t("Totale documento")}</th>
              </tr>
            </thead>
            <tbody>
              {righe.map((r, i) => (
                <tr key={`${r.lato}:${r.data}:${r.numero ?? i}`} className="border-t">
                  <td className="p-2 tabular-nums">{dataIt(r.data)}</td>
                  <td className="p-2">{t(lato(r.lato))}</td>
                  <td className="p-2">{r.numero ?? "—"}</td>
                  <td className="p-2">{r.controparte ?? "—"}</td>
                  <td className="p-2 text-right tabular-nums">{r.totale == null ? "—" : formatCurrency(r.totale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </AvvisoInRiga>
    </>
  );
}
