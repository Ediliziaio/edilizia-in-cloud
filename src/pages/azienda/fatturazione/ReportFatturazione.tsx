import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { eachMonthOfInterval, endOfMonth, endOfQuarter, endOfYear, format, startOfMonth, startOfQuarter, startOfYear, subMonths, subYears } from "date-fns";
import { BarChart3, Download, FileText, Landmark, Receipt, Undo2, Users, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { TESTO_ASSE, TooltipScheda, euroAsse, testoLegenda } from "@/components/charts/grafici/comune";
import { Attesa, AvvisoDati, BarreConfronto, NumeroChiave, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { VerificaCollisioniFatture } from "@/components/fatturazione/VerificaCollisioniFatture";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { SceltaPeriodoReport, importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta } from "@/lib/cruscotto/tinte";
import { escapeCsvCell } from "@/lib/csvExport";
import { caricaRegistroVendite } from "@/lib/fatturazione/caricaRegistroVendite";
import { scaricaFileOriginale } from "@/lib/fatturazione/originaleEmessaImportata";
import { chiaveClienteVendite, documentoNelRegistro, isNotaCredito, isTipoVendita, nomeIntestatario, statoConIncassiRilevabili, type RigaVendite } from "@/lib/fatturazione/registroVendite";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";

/** Tutto il registro, a pagine: oltre le mille righe Supabase si ferma. */
function useAllDocumentiForReport() {
  const companyId = useEffectiveCompanyId();

  return useQuery({
    queryKey: ["documenti-report-all", companyId, "native-e-importate"],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: () => caricaRegistroVendite(companyId!),
  });
}

const PERIODI = [
  { id: "12m", nome: "Ultimi 12 mesi", da: (o: Date) => startOfMonth(subMonths(o, 11)), a: (o: Date) => o },
  { id: "mese", nome: "Mese corrente", da: startOfMonth, a: (o: Date) => o },
  { id: "mese_prec", nome: "Mese scorso", da: (o: Date) => startOfMonth(subMonths(o, 1)), a: (o: Date) => endOfMonth(subMonths(o, 1)) },
  { id: "trimestre", nome: "Trimestre corrente", da: startOfQuarter, a: (o: Date) => o },
  { id: "trimestre_prec", nome: "Trimestre scorso", da: (o: Date) => startOfQuarter(subMonths(o, 3)), a: (o: Date) => endOfQuarter(subMonths(o, 3)) },
  { id: "anno", nome: "Anno corrente", da: startOfYear, a: (o: Date) => o },
  { id: "anno_prec", nome: "Anno scorso", da: (o: Date) => startOfYear(subYears(o, 1)), a: (o: Date) => endOfYear(subYears(o, 1)) },
] as const;
const giorno = (d: Date) => format(d, "yyyy-MM-dd");
const euro = (v: number) => importoReport(Math.round(v * 100));

/** Le somme di un gruppo di documenti; le note di credito nel registro sono già col segno meno. */
function somma(docs: readonly RigaVendite[]) {
  const note = docs.filter((d) => isNotaCredito(d.tipo));
  const di = (righe: readonly RigaVendite[], campo: "imponibile_totale" | "iva_totale" | "totale_documento" | "importo_pagato") => righe.reduce((s, d) => s + (d[campo] ?? 0), 0);
  return {
    documenti: docs.length - note.length, note: note.length, netto: di(docs, "imponibile_totale"), stornato: Math.abs(di(note, "imponibile_totale")),
    iva: di(docs, "iva_totale"), ivaNote: Math.abs(di(note, "iva_totale")), totale: di(docs, "totale_documento"), incassato: di(docs, "importo_pagato"),
  };
}

export default function ReportFatturazione() {
  const t = useT();
  const { data: docs = [], isLoading, isError, refetch } = useAllDocumentiForReport();
  const [scelta, setScelta] = useState<(typeof PERIODI)[number]["id"] | null>("12m");
  const [giorni, setGiorni] = useState<{ da: Date; a: Date } | null>(null);
  const preset = PERIODI.find((p) => p.id === scelta) ?? PERIODI[0], oggi = new Date();
  const da = giorni?.da ?? preset.da(oggi), a = giorni?.a ?? preset.a(oggi);

  const registrate = useMemo(() => docs.filter(documentoNelRegistro), [docs]);
  // Si confrontano i giorni scritti sul documento, non gli istanti.
  const nel = (dal: Date, al: Date) => registrate.filter((d) => d.data_emissione?.slice(0, 10) >= giorno(dal) && d.data_emissione?.slice(0, 10) <= giorno(al));
  const scelte = nel(da, a);
  const ora = somma(scelte), prima = somma(nel(subYears(da, 1), subYears(a, 1)));
  const importate = scelte.filter((d) => d.origine === "importata").length;

  // Un mese per riga, anche quelli vuoti.
  const mensile = eachMonthOfInterval({ start: da, end: a }).map((m) => {
    const chiave = format(m, "yyyy-MM");
    const suoi = scelte.filter((d) => d.data_emissione.startsWith(chiave));
    // Uno scarto SDI non fa fatturato, ma l'incasso già registrato resta.
    const scartati = docs.filter((d) => !documentoNelRegistro(d) && d.origine === "nativa" && isTipoVendita(d.tipo) && !isNotaCredito(d.tipo)
      && statoConIncassiRilevabili(d.stato, d.sdi_stato) && d.importo_pagato !== null && d.data_emissione?.startsWith(chiave)
      && d.data_emissione.slice(0, 10) >= giorno(da) && d.data_emissione.slice(0, 10) <= giorno(a));
    return { mese: format(m, "MMM yy", { locale: dateFnsCampo() }), fatturato: suoi.reduce((s, d) => s + d.imponibile_totale, 0), incassato: [...suoi, ...scartati].reduce((s, d) => s + d.importo_pagato, 0) };
  });

  const perCliente = new Map<string, { id: string; nome: string; valore: number }>();
  for (const d of scelte) {
    const id = chiaveClienteVendite(d);
    const voce = perCliente.get(id) ?? { id, nome: nomeIntestatario(d.cliente_snapshot), valore: 0 };
    voce.valore += d.imponibile_totale;
    perCliente.set(id, voce);
  }
  const clienti = [...perCliente.values()].filter((c) => c.valore > 0).sort((x, y) => y.valore - x.valore).slice(0, 10);

  const handleExportCSV = () => {
    const header = "Numero;Data;Tipo;Cliente;P.IVA;CF;Imponibile;IVA;Totale;Origine\n";
    // Numero all'italiana: separatore di colonna ";" e virgola decimale, come
    // se lo aspetta Excel in italiano (col punto leggeva 1234.56 come 123456).
    const num = (v: number) => v.toFixed(2).replace(".", ",");
    const rows = nel(da, a)
      .map((d) => {
        // La nota di credito storna: va col segno meno, come nel registro.
        return [
          d.numero, d.data_emissione, d.tipo,
          nomeIntestatario(d.cliente_snapshot), d.cliente_snapshot?.partita_iva ?? "", d.cliente_snapshot?.codice_fiscale ?? "",
          num(d.imponibile_totale), num(d.iva_totale), num(d.totale_documento), d.origine,
        ].map((v) => escapeCsvCell(v as string | number, ";")).join(";");
      })
      .join("\n");
    scaricaFileOriginale(new Blob(["\uFEFF", header, rows], { type: "text/csv;charset=utf-8" }), `registro-iva-${giorno(da)}-${giorno(a)}.csv`);
    toast.success(t("CSV esportato"));
  };

  const notaPrima = t("Confronto con gli stessi giorni dell'anno prima");
  const variazione = (campo: "netto" | "iva" | "documenti", testo: (v: number) => string) => prima.documenti + prima.note > 0
    ? { pct: variazionePercentuale(ora[campo], prima[campo]), prima: testo(prima[campo]), nota: notaPrima } : undefined;
  const pronto = !isLoading && !isError;

  return (
    <PaginaAzienda titolo={t("Report Fatturazione")} icona={BarChart3}
      filtri={pronto && (
        <SceltaPeriodoReport voci={PERIODI} scelta={giorni ? null : scelta} da={da} a={a}
          onScegli={(id) => { setScelta(id); setGiorni(null); }} onGiorni={(dal, al) => setGiorni({ da: dal, a: al })} />
      )}
      azioni={pronto && <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={handleExportCSV} disabled={!scelte.length}><Download />{t("Registro IVA CSV")}</Button>}>
      {isError ? (
        <>
          <AvvisoDati grave onRiprova={() => void refetch()}>{t("Non riesco a caricare il registro completo. Nessun totale parziale viene mostrato.")}</AvvisoDati>
          <VerificaCollisioniFatture />
        </>
      ) : (
        <>
          <FasciaNumeri label={t("Fatturazione")}>
            <NumeroChiave icona={Receipt} tinta="blu" nome={t("Fatturato")} valore={euro(ora.netto)} nota={t("senza IVA, tolte le note di credito")} attesa={isLoading} variazione={variazione("netto", euro)} />
            <NumeroChiave icona={Landmark} tinta="arancio" nome={t("IVA sulle vendite")} valore={euro(ora.iva)} nota={ora.ivaNote > 0 ? t("già tolti {importo} di note di credito", { importo: euro(ora.ivaNote) }) : t("a debito")} attesa={isLoading} />
            <NumeroChiave icona={FileText} tinta="cielo" nome={t("Fatture emesse")} valore={numeroReport(ora.documenti)} nota={ora.documenti > 0 ? t("in media {importo}", { importo: euro((ora.netto + ora.stornato) / ora.documenti) }) : undefined} attesa={isLoading} variazione={variazione("documenti", numeroReport)} />
            <NumeroChiave icona={Undo2} tinta="oro" nome={t("Note di credito")} valore={euro(ora.stornato)} nota={t("{n} in tutto", { n: ora.note })} attesa={isLoading} />
            <NumeroChiave icona={Wallet} tinta="acqua" nome={t("Già incassato")} valore={euro(ora.incassato)} nota={ora.totale > 0 ? t("{percentuale} del totale con IVA", { percentuale: percentoReport((ora.incassato / ora.totale) * 100, 0) }) : undefined} attesa={isLoading} />
          </FasciaNumeri>
          {pronto && (
            <p className="px-1 text-xs text-muted-foreground">
              {t("{n} documenti emessi, di cui {importate} importati, senza le bozze.", { n: scelte.length, importate })}
              {importate > 0 && ` ${t("Gli incassi delle fatture importate vanno controllati: il file della fattura non dice se è stata pagata.")}`}
            </p>
          )}

          <Pannello icona={BarChart3} titolo={t("Mese per mese")} nota={t("l'incassato sta nel mese della fattura, non in quello del pagamento")}>
            {isLoading ? <Attesa righe={6} /> : !scelte.length ? <Vuoto>{t("Nessuna fattura emessa nel periodo.")}</Vuoto> : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={mensile}>
                  <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="mese" tick={TESTO_ASSE} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={14} />
                  <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={60} tickFormatter={euroAsse} />
                  <Tooltip cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }} content={<TooltipScheda formato={euro} />} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={testoLegenda} />
                  <Bar dataKey="fatturato" name={t("Fatturato (senza IVA)")} fill={coloreTinta("blu")} radius={[5, 5, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="incassato" name={t("Incassato (con IVA)")} fill={coloreTinta("acqua")} radius={[5, 5, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Pannello>

          <Pannello icona={Users} titolo={t("Clienti con più fatturato")} nota={t("i primi dieci, senza IVA")} tinta="cielo">
            {isLoading ? <Attesa righe={6} /> : !clienti.length ? <Vuoto>{t("Nessuna fattura emessa nel periodo.")}</Vuoto> : (
              <BarreConfronto righe={clienti.map((c) => ({ ...c, testo: euro(c.valore), nota: ora.netto > 0 ? percentoReport((c.valore / ora.netto) * 100, 0) : undefined }))} />
            )}
          </Pannello>
          <p className="px-1 text-xs text-muted-foreground">{t("L'IVA qui è solo quella delle vendite: per la liquidazione vale il conto del commercialista.")}</p>
        </>
      )}
    </PaginaAzienda>
  );
}
