/**
 * Economia → Incassi: in cima, lo stato della commessa in una lettura. Quanto è
 * entrato e quanto deve entrare (rate e SAL del cliente), quanto è uscito e
 * quanto deve uscire.
 *
 * Fatture e costi (UsciteCommessa): a chi, con quale fattura e per quando:
 * fornitori e ordini d'acquisto, subappaltatori e ditte, professionisti,
 * noleggi, costi extra anche senza fattura.
 *
 * I numeri li calcola commessa_quadro_pagamenti() (vedi la migrazione
 * 20281031250000): le stesse regole di chi registra i pagamenti.
 */
import { VoceCantiereDelConto } from "@/components/costi/VoceCantiereDelCosto";
import { corrispondeRicercaRicevute, terminiRicercaRicevute } from "@/lib/fatturazione/ricercaRicevute";
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Paperclip, Receipt, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import {
  CATEGORIE, STATO_USCITA, documentoUscita, filtraUscite, normalizzaQuadro, riepilogoCategorie, totaliQuadro,
  type FiltroUscite, type Uscita,
} from "@/lib/orders/quadroPagamenti";
import { ExpensePaymentDialog } from "./ExpensePaymentDialog";
import { IvaCommessa } from "./IvaCommessa";
import { PurchasePaymentsDialog } from "./PurchasePaymentsDialog";
import { RiquadroCommessa, TabellaCommessa, inserisciDopo, type ColonnaTabella } from "./TabellaCommessa";
import { ChipConto, CercaCosti, FiltriPillola, NumeriCosti, Troncato, useNomeConto, type PillolaFiltro } from "./VisteCosti";
import { NuovoCostoDialog, useCostiCommessa, type CostoCommessa } from "./OrderCostiCommessa";
import { SchedaCommessaDialog } from "@/components/sicurezza/SchedaCommessaDialog";
import { usePermissions } from "@/hooks/usePermissions";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { useIsMobile } from "@/hooks/use-mobile";
import { SENZA_CONTO, contoDiUscita, riepilogoPerConto, uscitaNelConto, type ContoUscita } from "@/lib/orders/contoCostoUscita";
import { useDettagliCosti } from "./dettagliCostiCommessa";

// La fattura si apre qui sopra, in finestra: per correggere un conto non si lascia la commessa.
const RiepilogoFatturaRicevuta = lazy(() => import("@/components/fatturazione/RiepilogoFatturaRicevuta").then((m) => ({ default: m.RiepilogoFatturaRicevuta })));
function FatturaInFinestra({ fatturaId, onClose }: { fatturaId: string; onClose: () => void }) {
  const { effectiveCompany } = useAuth();
  return <Suspense fallback={null}><RiepilogoFatturaRicevuta fatturaId={fatturaId} companyId={effectiveCompany?.id} onClose={onClose} /></Suspense>;
}

// La funzione è nuova: non ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const dataIt = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

export function useQuadroPagamenti(orderId: string) {
  return useQuery({
    // «order-supplier-payments» è fra le chiavi che si aggiornano dopo ogni pagamento registrato.
    queryKey: ["order-supplier-payments", "quadro", orderId],
    enabled: !!orderId,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("commessa_quadro_pagamenti", { p_order_id: orderId });
      if (error) throw error;
      return normalizzaQuadro(data);
    },
  });
}

interface Props {
  orderId: string;
  /** Vede importi della commessa: incassi dal cliente. */
  mostraIncassi: boolean;
  /** Vede i costi: uscite verso fornitori, subappalti, professionisti… */
  mostraUscite: boolean;
  /** Porta all'elenco delle uscite, in Fatture e costi. */
  onApriUscite?: () => void;
  /**
   * Le rate del cliente, subito sotto i quattro numeri (01/11/2026): la prima cosa da leggere è
   * lo stato degli incassi, poi i fornitori. L'IVA della commessa sta in fondo alla pagina.
   */
  incassi?: ReactNode | ((totali: ReturnType<typeof totaliQuadro>) => ReactNode);
  /** false = l'IVA della commessa la mostra chi chiama, più in basso. */
  conIva?: boolean;
  vistaUnificata?: boolean;
  documenti?: ReactNode;
}

export function QuadroPagamentiCommessa({ orderId, mostraIncassi, mostraUscite, onApriUscite, incassi, conIva = true, vistaUnificata = false, documenti }: Props) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useQuadroPagamenti(orderId);
  const totali = useMemo(() => totaliQuadro({ rate: data?.rate ?? [], uscite: data?.uscite ?? [],crediti_misura:data?.crediti_misura,incassi_unita:data?.incassi_unita }), [data]);

  const senzaAccessoCliente = <p role="note" className="rounded-lg border bg-background p-4 text-sm text-muted-foreground">{t("Il tuo ruolo non permette di consultare fatture e incassi del cliente. I costi restano nella scheda Costi e Fatture Fornitori.")}</p>;
  if (!mostraIncassi && !mostraUscite && !documenti) return vistaUnificata ? senzaAccessoCliente : null;
  if (isError) return <ErroreLettura onRiprova={() => void refetch()} />;
  if (isLoading || !data) return <Skeleton className="h-48 w-full" />;

  const contenutoIncassi = typeof incassi === "function" ? incassi(totali) : incassi;
  // Nella vista cliente ordinaria, rate e documenti sono già un unico elenco.
  if (vistaUnificata) {
    if (!mostraIncassi && !documenti) return senzaAccessoCliente;
    if (data.crediti_misura) return <div className="space-y-3"><p role="note" className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">{t("Commessa a misura: i crediti derivano dai documenti emessi. Rapportini e SAL in bozza restano da rendicontare.")}</p>{documenti}</div>;
    if (data.incassi_unita) return <div className="space-y-3"><Card><CardHeader><CardTitle className="text-base">{t("Versamenti dell’unità")}</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">{t("Caparra, acconti e saldo si registrano in Unità e vendite. Le permute coprono il prezzo senza generare entrate.")}</p><dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-muted-foreground">{t("Incassato dai versamenti")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(totali.incassato)}</dd></div><div><dt className="text-muted-foreground">{t("Da incassare sull’unità")}</dt><dd className="font-semibold tabular-nums">{formatCurrency(totali.daIncassare)}</dd></div></dl>{data.incassi_unita.da_collegare>0 && <p className="text-sm text-orange-800 dark:text-orange-300">{t("{n} incassi storici da collegare alla prima nota.", { n: data.incassi_unita.da_collegare })}</p>}{data.incassi_unita.generale_id && <Link className="text-sm font-medium text-primary underline" to={`/azienda/ordini/${data.incassi_unita.generale_id}?scheda=unita`}>{t("Apri Unità e vendite")}</Link>}</CardContent></Card>{documenti}</div>;
    return <>{contenutoIncassi ?? documenti}</>;
  }

  const rateAperte = data.rate.filter((r) => !r.is_paid);
  const [cassaPrima, cassaDopo = ""] = (totali.cassa >= 0
    ? t("Finora la commessa ha portato in cassa {importo} (incassato meno pagato, IVA inclusa).")
    : t("Finora la commessa ha anticipato {importo} (incassato meno pagato, IVA inclusa).")).split("{importo}");

  return (
    <div className="space-y-4">
      {/* ── Lo stato in quattro numeri ── */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {mostraIncassi && <>
          <Kpi icona={<ArrowDownLeft className="h-4 w-4 text-green-700" />} titolo={t("Incassato")} valore={totali.incassato} tono="verde" />
          <Kpi icona={<ArrowDownLeft className="h-4 w-4 text-orange-800 dark:text-orange-300" />} titolo={t("Da incassare")} valore={totali.daIncassare} tono={totali.incassoScaduto > 0 ? "rosso" : totali.daIncassare > 0 ? "ambra" : undefined}
            nota={totali.incassoScaduto > 0 ? t("{importo} scaduti", { importo: formatCurrency(totali.incassoScaduto) }) : rateAperte[0]?.expected_date ? t("prossima il {data}", { data: dataIt(rateAperte[0].expected_date) }) : undefined} />
        </>}
        {mostraUscite && <KpiUscite totali={totali} />}
      </div>
      {mostraIncassi && mostraUscite && (
        <p className="text-sm text-slate-600">
          <Wallet className="mr-1 inline h-4 w-4" aria-hidden="true" />
          {cassaPrima}<strong className={totali.cassa >= 0 ? "text-green-700" : "text-red-700"}>{formatCurrency(Math.abs(totali.cassa))}</strong>{cassaDopo}
          {mostraUscite && onApriUscite && <>{" "}<button type="button" className="font-medium text-primary underline underline-offset-2" onClick={onApriUscite}>{t("Vedi le uscite")}</button></>}
        </p>
      )}

      {/* ── Incassi dal cliente: le rate ── */}
      {mostraIncassi && data.crediti_misura ? <Card><CardHeader><CardTitle className="text-base">{t("Crediti da documenti emessi")}</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">{t("L’importo della commessa a misura è una stima. Rapportini e SAL in bozza restano da rendicontare; diventano crediti solo con il documento emesso.")}</p>
        {data.crediti_misura.documenti.length ? <ul className="divide-y">{data.crediti_misura.documenti.map(d=><li key={d.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><Link className="font-medium text-primary underline" to={d.nativo?`/azienda/documenti/${d.id}/dettaglio`:'/azienda/documenti/emesse-importate'}>{d.numero}</Link><span>{t("Emesso {emesso} · Incassato {incassato} · Residuo {residuo}", { emesso: formatCurrency(d.totale), incassato: formatCurrency(d.incassato), residuo: formatCurrency(d.residuo) })}{d.scadenza?` · ${dataIt(d.scadenza)}`:''}</span></li>)}</ul> : <p className="rounded-md bg-blue-50 p-3 text-sm text-blue-900">{t("Nessun credito emesso. Prosegui dal rendiconto delle lavorazioni.")}</p>}
      </CardContent></Card> : mostraIncassi && data.incassi_unita ? <Card><CardHeader><CardTitle className="text-base">{t("Incassi dell’unità collegati alla prima nota")}</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">{t("Caparra, acconti e saldo si registrano in Unità e vendite. Questa vista legge la stessa cassa effettiva; le permute coprono il prezzo senza generare entrate.")}</p>{data.incassi_unita.da_collegare>0 && <p className="text-sm text-orange-800 dark:text-orange-300">{t("{n} incassi storici ancora da collegare esplicitamente alla prima nota.", { n: data.incassi_unita.da_collegare })}</p>}{data.incassi_unita.generale_id && <Link className="text-sm font-medium text-primary underline" to={`/azienda/ordini/${data.incassi_unita.generale_id}?scheda=unita`}>{t("Apri Unità e vendite della commessa generale")}</Link>}</CardContent></Card> : contenutoIncassi}

      {/* ── SAL al cliente ── */}
      {mostraIncassi && data.sal_cliente.length > 0 && <SalCliente sal={data.sal_cliente} />}

      {/* ── IVA della commessa: a debito, a credito, saldo ── */}
      {conIva && mostraIncassi && mostraUscite && <IvaCommessa orderId={orderId} />}
    </div>
  );
}

/** Fatture e costi → Tutte: ogni uscita della commessa, in una tabella con la stessa veste delle altre viste. */
const ORDINE_STATO_USCITA: Record<string, number> = { scaduto: 0, da_pagare: 1, parziale: 2, fattura_da_arrivare: 3, da_maturare: 4, pagato: 5 };

/** I contratti dei subappalti, per aprire la scheda SAL e pagamenti della ditta giusta in pop-up. */
function useContrattiSubappalto(orderId: string, companyId: string | undefined) {
  return useQuery({
    queryKey: ["order-supplier-payments", "subappalti-contratti", companyId, orderId],
    enabled: !!companyId && !!orderId,
    staleTime: 60_000,
    queryFn: async (): Promise<Array<{ id: string; subappaltatore_id: string | null }>> => {
      const { data, error } = await db.from("contratti_subappalto").select("id, subappaltatore_id").eq("company_id", companyId).eq("order_id", orderId);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function UsciteCommessa({ orderId, onApriSubappalti, onApriMezzi, puoModificare = false, colonneExtra }: {
  orderId: string;
  /** Apre la vista dei subappalti (contratti e SAL passivi): solo se la scheda della ditta non si può aprire qui. */
  onApriSubappalti?: () => void;
  /** Porta ai mezzi del cantiere, dove si gestiscono noleggi e spese. */
  onApriMezzi?: () => void;
  /** Può modificare i costi senza fattura: il clic sulla riga apre il modulo del costo. */
  puoModificare?: boolean;
  /** Colonne in più dopo «Conto di costo» (es. «Voce di cantiere»). */
  colonneExtra?: ColonnaTabella<Uscita>[];
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuadroPagamenti(orderId);
  const [filtro, setFiltro] = useState<FiltroUscite>("aperte");
  const [costoAperto, setCostoAperto] = useState<string | null>(null);
  const [odaAperto, setOdaAperto] = useState<string | null>(null);
  const [costoInModifica, setCostoInModifica] = useState<CostoCommessa | null>(null);
  const [schedaDitta, setSchedaDitta] = useState<string | null>(null);
  const uscite = useMemo(() => data?.uscite ?? [], [data]);
  const totali = useMemo(() => totaliQuadro({ rate: [], uscite }), [uscite]);
  const categorie = useMemo(() => riepilogoCategorie(uscite), [uscite]);
  const [ricerca, setRicerca] = useState("");
  const [fatturaAperta, setFatturaAperta] = useState<string | null>(null);
  const [conto, setConto] = useState<string | null>(null);
  const telefono = useIsMobile(640);
  // Sotto i 1536 px (un portatile da 1280 o 1440) partono spente le colonne che non decidono: si riaccendono da «Colonne».
  const stretto = useIsMobile(1536);
  const idCosti = useMemo(() => uscite.filter((u) => u.origine_tipo === "costo").map((u) => u.origine_id).sort(), [uscite]);
  const dettagli = useDettagliCosti(orderId, idCosti);
  const costiCommessa = useCostiCommessa(orderId);
  const contratti = useContrattiSubappalto(orderId, effectiveCompany?.id);
  const conti = useMemo(() => Object.fromEntries(uscite.map((u) => [u.chiave,
    contoDiUscita(u, dettagli.data?.conti.get(u.origine_id), dettagli.data?.fattureId.get(u.origine_id) ?? null)])) as Record<string, ContoUscita>,
  [uscite, dettagli.data]);
  const righeFiltro = useMemo(() => {
    const termini = terminiRicercaRicevute(ricerca);
    return filtraUscite(uscite, filtro).filter(u => corrispondeRicercaRicevute(termini,
      [u.fatture, u.controparte, u.riferimento, u.descrizione]));
  }, [uscite, filtro, ricerca]);
  const perConto = useMemo(() => riepilogoPerConto(righeFiltro, conti), [righeFiltro, conti]);
  // Un conto scelto che col nuovo filtro non c'è più non deve lasciare l'elenco vuoto.
  const contoAttivo = conto && perConto.some((c) => c.conto === conto) ? conto : null;
  const righe = useMemo(() => (contoAttivo ? righeFiltro.filter((u) => uscitaNelConto(conti[u.chiave], contoAttivo)) : righeFiltro), [righeFiltro, conti, contoAttivo]);
  const costoNetto = (u: Uscita) => u.origine_tipo === "costo" ? dettagli.data?.netti.get(u.origine_id) : undefined;
  const dataFattura = (u: Uscita) => (u.origine_tipo === "costo" ? dettagli.data?.date.get(u.origine_id) ?? null : null);
  const nome = useNomeConto();

  if (isError) return <ErroreLettura onRiprova={() => void refetch()} />;
  if (isLoading || !data) return <Skeleton className="h-48 w-full" />;

  const scaduteUscite = uscite.filter((u) => u.stato === "scaduto").length;
  const aperte = uscite.filter((u) => u.stato !== "pagato").length;
  const [noleggiPrima, noleggiDopo = ""] = t("I noleggi si collegano ai mezzi in {link}.").split("{link}");
  const contoDi = (u: Uscita) => conti[u.chiave] ?? contoDiUscita(u);
  /** Quello che da telefono sta su più righe sotto il nome, qui in una riga sola; intero al passaggio del mouse. */
  const dettaglioUscita = (u: Uscita) => [
    descrizioneSenzaControparte(u.descrizione, u.controparte),
    u.riferimento,
    u.ripartito ? t("quota {pct}%", { pct: u.quota_pct.toLocaleString(intlCampo()) }) : null,
    u.origine_tipo === "subappalto" && u.contratto != null ? t("Contratto {contratto} · maturato {maturato}", { contratto: formatCurrency(u.contratto), maturato: formatCurrency(u.maturato_lordo ?? 0) }) : null,
    u.origine_tipo === "subappalto" && u.contratto != null && u.contratto - (u.maturato_lordo ?? 0) > 0.01 ? t("ancora da maturare {importo}", { importo: formatCurrency(u.contratto - (u.maturato_lordo ?? 0)) }) : null,
    u.ritenute ? t("ritenute {importo}", { importo: formatCurrency(u.ritenute) }) : null,
    (u.origine_tipo === "subappalto" || u.origine_tipo === "ditta") && u.iva_pct != null ? (u.reverse_charge ? t("reverse charge") : t("IVA {pct}% inclusa", { pct: Number(u.iva_pct).toLocaleString(intlCampo()) })) : null,
  ].filter(Boolean).join(" · ");
  /** La scheda SAL e pagamenti della ditta, in pop-up: serve il contratto per sapere quale ditta. */
  const schedaDi = (u: Uscita) => {
    if (u.origine_tipo !== "subappalto" || !contratti.isSuccess || !permessi.canViewSubappaltatori) return null;
    const c = contratti.data.find((x) => x.id === u.origine_id);
    const ditta = c ? c.subappaltatore_id : u.origine_id;
    return ditta ? `/azienda/subappaltatori/${ditta}?tab=contabilita${c ? `&contratto=${c.id}` : ""}` : null;
  };
  /** Il pulsante in fondo alla riga: registra un pagamento, o apre i SAL. */
  const azione = (u: Uscita) => {
    if (u.origine_tipo === "costo") return () => setCostoAperto(u.origine_id);
    if (u.origine_tipo === "oda") return () => setOdaAperto(u.origine_id);
    if (u.origine_tipo === "subappalto") { const s = schedaDi(u); return s ? () => setSchedaDitta(s) : onApriSubappalti; }
    return undefined;
  };
  /**
   * Il clic sulla riga apre la voce, sempre in pop-up (18/12/2026): la fattura col suo riepilogo,
   * il costo senza fattura nel suo modulo (se si può ancora modificare), l'ordine e il subappalto
   * nei loro registri. Il pulsante in fondo resta per registrare il pagamento.
   */
  const apriRiga = (u: Uscita) => {
    if (u.origine_tipo === "costo") {
      const fattura = dettagli.data?.fattureId.get(u.origine_id);
      if (fattura) { setFatturaAperta(fattura); return; }
      const costo = costiCommessa.data?.costi.find((c) => c.id === u.origine_id);
      if (puoModificare && costo && !costo.is_paid && costo.documento !== "fattura") { setCostoInModifica(costo); return; }
    }
    azione(u)?.();
  };
  const pillole: PillolaFiltro[] = [
    { chiave: "tutte", etichetta: t("Tutti"), valore: uscite.length, sempre: true },
    { chiave: "aperte", etichetta: t("Da pagare"), valore: aperte, sempre: true },
    { chiave: "scadute", etichetta: t("Scaduti"), valore: scaduteUscite, avviso: true },
    ...categorie.map((c) => ({ chiave: c.value, etichetta: t(c.label), valore: c.residuo > 0 ? formatCurrency(c.residuo) : c.voci })),
  ];
  const colonne: ColonnaTabella<Uscita>[] = [
    { titolo: t("Data fattura"), chiave: "data_fattura", valore: dataFattura, cella: (u) => <span className="whitespace-nowrap">{dataFattura(u) ? dataIt(dataFattura(u)!) : "—"}</span> },
    // Telefono: una scheda per uscita. Computer: una riga sola, una colonna per informazione.
    telefono
      ? { titolo: t("A chi"), chiave: "a_chi", principale: true, valore: (u) => u.controparte, cella: (u) => <CellaUscita u={u} netto={costoNetto(u)} /> }
      : { titolo: t("Fornitore"), chiave: "a_chi", principale: true, valore: (u) => u.controparte,
          cella: (u) => <Troncato testo={u.controparte ?? t("Senza fornitore")} className="max-w-[10rem] font-medium 2xl:max-w-[16rem]" /> },
    { titolo: t("Conto di costo"), chiave: "conto_costo", soloComputer: true, valore: (u) => nome(contoDi(u).parti[0].conto), cella: (u) => <ChipConto conto={contoDi(u)} onApriFattura={setFatturaAperta} /> },
    { titolo: t("Voce di cantiere"), chiave: "voce_cantiere", soloComputer: true, cella: (u) => <VoceCantiereDelConto conto={contoDi(u)} /> },
    { titolo: t("Descrizione"), chiave: "descrizione", soloComputer: true, valore: (u) => u.descrizione,
      cella: (u) => <Troncato testo={dettaglioUscita(u)} className="max-w-[10rem] text-xs text-muted-foreground 2xl:max-w-[20rem]" /> },
    { titolo: t("Documento"), chiave: "documento", valore: (u) => u.fatture, cella: (u) => telefono
      ? <span className="text-xs">{documentoUscita(u)}{u.ha_ricevuta && !u.senza_fattura && <span className="block text-muted-foreground"><Paperclip className="mr-1 inline h-3 w-3" aria-hidden="true" />{t("Ricevuta allegata")}</span>}</span>
      : <span className="commessa-troncato max-w-[8.5rem] text-xs 2xl:max-w-[13rem]" title={documentoUscita(u)}>{u.ha_ricevuta && !u.senza_fattura && <Paperclip className="mr-1 inline h-3 w-3" aria-label={t("Ricevuta allegata")} />}{documentoUscita(u)}</span> },
    { titolo: t("Costo netto"), chiave: "costo_netto", destra: true, soloComputer: true, valore: (u) => costoNetto(u) ?? null,
      cella: (u) => <span className="whitespace-nowrap">{costoNetto(u) != null ? formatCurrency(costoNetto(u)!) : "—"}</span> },
    { titolo: t("Importo totale"), chiave: "importo", destra: true, valore: (u) => u.importo, cella: (u) => <span className="whitespace-nowrap">{formatCurrency(u.importo)}</span> },
    { titolo: t("Pagato"), chiave: "pagato", destra: true, soloComputer: true, spenta: stretto, valore: (u) => u.pagato, cella: (u) => <span className="whitespace-nowrap">{u.pagato > 0 ? formatCurrency(u.pagato) : "—"}</span> },
    { titolo: t("Da pagare"), chiave: "residuo", destra: true, valore: (u) => (u.stato === "fattura_da_arrivare" ? null : u.residuo), cella: (u) => <span className="whitespace-nowrap font-medium">{u.stato === "fattura_da_arrivare" ? "—" : formatCurrency(u.residuo)}</span> },
    { titolo: t("Scadenza"), chiave: "scadenza", valore: (u) => (u.stato === "pagato" ? u.pagato_il : u.scadenza), cella: (u) => <CellaScadenza u={u} oggi={data.oggi} /> },
    { titolo: t("Stato"), chiave: "stato", soloComputer: true, spenta: stretto, valore: (u) => ORDINE_STATO_USCITA[u.stato] ?? 9, cella: (u) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${STATO_USCITA[u.stato].classe}`}>{t(STATO_USCITA[u.stato].label)}</span> },
    { titolo: t("Categoria"), chiave: "categoria", soloComputer: true, spenta: true, valore: (u) => u.categoria,
      cella: (u) => { const l = CATEGORIE.find((c) => c.value === u.categoria)?.label; return l ? t(l) : u.categoria; } },
    { titolo: t("Pagato il"), chiave: "pagato_il", soloComputer: true, spenta: true, valore: (u) => u.pagato_il,
      cella: (u) => <span className="whitespace-nowrap">{u.pagato_il ? dataIt(u.pagato_il) : "—"}</span> },
    { titolo: t("Azioni"), chiave: "azioni", inFondo: true, destra: true, senzaEtichetta: true, cella: (u) => { const fai = azione(u); return fai ? (
      <Button size="sm" variant="outline" className="commessa-azione h-7 whitespace-nowrap px-2 text-xs" onClick={fai}
        aria-label={u.origine_tipo !== "subappalto" && u.stato !== "pagato" ? t("Registra pagamento") : undefined}
        title={u.origine_tipo !== "subappalto" && u.stato !== "pagato" ? t("Registra pagamento") : undefined}>
        {u.origine_tipo === "subappalto" ? t("Apri SAL") : u.stato === "pagato" ? t("Pagamenti") : telefono ? t("Registra pagamento") : t("Registra")}</Button>
    ) : null; } },
  ];

  return (
    <>
      {costoAperto && <ExpensePaymentDialog key={costoAperto} costId={costoAperto} onClose={() => setCostoAperto(null)} />}
      {odaAperto && <PurchasePaymentsDialog orderId={odaAperto} onClose={() => setOdaAperto(null)} />}
      {fatturaAperta && <FatturaInFinestra fatturaId={fatturaAperta} onClose={() => { setFatturaAperta(null); void dettagli.refetch(); void refetch(); }} />}
      {schedaDitta && effectiveCompany?.id && (
        <SchedaCommessaDialog key={schedaDitta} destinazione={{ to: schedaDitta }} companyId={effectiveCompany.id} orderId={orderId}
          onClose={() => { setSchedaDitta(null); void queryClient.invalidateQueries({ queryKey: ["order-supplier-payments"] }); }} />
      )}
      {costoInModifica && effectiveCompany?.id && (
        <NuovoCostoDialog orderId={orderId} companyId={effectiveCompany.id} fasi={costiCommessa.data?.fasi ?? []} costo={costoInModifica}
          onClose={() => setCostoInModifica(null)}
          onSalvato={() => { refreshFinancialQueries(queryClient); void refetch(); }} />
      )}
      <RiquadroCommessa vista
        icona={<Receipt className="h-5 w-5 text-primary" aria-hidden="true" />}
        descrizione={t("Importi pagati e residui, con scadenze e movimenti riconciliati.")}
        titolo={t("Pagamenti della commessa")} conteggio={uscite.length}
        riassunto={scaduteUscite > 0 ? <span className="font-medium text-red-700">{scaduteUscite === 1 ? t("1 scaduto") : t("{n} scaduti", { n: scaduteUscite })}</span> : undefined}
        numeri={<NumeriCosti etichetta={t("Totali dei pagamenti")} voci={[
          { titolo: t("Pagato"), valore: totali.pagato },
          { titolo: t("Da pagare"), valore: totali.daPagare, tono: totali.daPagare > 0 ? "ambra" : undefined },
          { titolo: t("Scaduto"), valore: totali.pagamentoScaduto, tono: totali.pagamentoScaduto > 0 ? "rosso" : undefined },
          { titolo: t("Ordinato senza fattura"), valore: totali.impegnato },
        ]} />}
      >
        <div className="space-y-2">
          {uscite.length === 0 ? (
            <div className="commessa-empty space-y-1 text-sm text-muted-foreground">
              <p>{t("Niente da pagare qui: nessuna fattura di fornitore, ordine d’acquisto, subappalto o ditta su questa commessa.")}</p>
              <p className="text-xs">{t("I costi interni — manodopera, mezzi, rimborsi — non sono pagamenti a terzi: si vedono in Economia → Margini e costi.")}</p>
            </div>
          ) : (
            <TabellaCommessa nome="pagamenti" ordinamentoIniziale={{ chiave: "data_fattura", crescente: false }} etichetta={t("Pagamenti della commessa")} righe={righe} chiave={(u) => u.chiave}
              barra={<>
                <CercaCosti valore={ricerca} onCambia={setRicerca} segnaposto={t("Cerca {chi} o fattura", { chi: t("Fornitore").toLowerCase() })} />
                <FiltriPillola etichetta={t("Filtra i pagamenti")} attivo={filtro} voci={pillole}
                  onScegli={(c) => setFiltro((c ?? "aperte") as FiltroUscite)} />
              </>}
              vuoto={!righe.length && ricerca.trim() ? (
                <div role="status" className="commessa-empty text-sm text-muted-foreground">
                  {t("Nessun risultato")}
                  {filtro !== "tutte" && <Button variant="link" className="h-auto py-0" onClick={() => setFiltro("tutte")}>{t("Tutti ({n})", { n: uscite.length })}</Button>}
                </div>
              ) : <p className="commessa-empty commessa-empty-success rounded-md bg-green-50 p-3 text-sm text-green-800">{t("Niente da pagare qui: tutto saldato.")}</p>}
              /* Clic sulla riga: apre la voce in pop-up (la fattura, il costo, l'ordine, i SAL). */
              onRiga={apriRiga} colonne={inserisciDopo(colonne, "conto_costo", colonneExtra)} />
          )}
          {/* La divisione per conto di costo delle uscite mostrate: un tocco e resta solo quel conto. */}
          {perConto.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-muted-foreground max-sm:hidden" role="group" aria-label={t("Filtra per conto di costo")}>
              <span className="mr-1 font-medium text-foreground">{t("Per conto di costo")}</span>
              {perConto.map((c) => (
                <button key={c.conto} type="button" aria-pressed={contoAttivo === c.conto} onClick={() => setConto(contoAttivo === c.conto ? null : c.conto)}
                  className={`rounded px-1.5 py-0.5 hover:bg-slate-100 ${contoAttivo === c.conto ? "bg-slate-200 text-foreground" : ""} ${c.conto === SENZA_CONTO ? "text-orange-800 dark:text-orange-300" : ""}`}>
                  {nome(c.conto)} <span className="tabular-nums text-foreground">{formatCurrency(c.importo)}</span>
                </button>
              ))}
            </div>
          )}
          {data.mezzi_stimati?.costo ? (
            <p className="text-xs text-muted-foreground">
              {t("Mezzi dell’azienda usati in cantiere: costo stimato {importo} ({giorni} giorni-mezzo). È un costo interno, non un pagamento.", { importo: formatCurrency(Number(data.mezzi_stimati.costo)), giorni: data.mezzi_stimati.giorni ?? 0 })}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            <strong>{t("Pagamenti")}</strong> · {t("Importi IVA inclusa, tranne i subappalti in reverse charge: lì alla ditta va l'imponibile.")}
            {onApriMezzi && <>{" "}{noleggiPrima}<button type="button" className="font-medium text-primary underline underline-offset-2" onClick={onApriMezzi}>{t("Cantiere → Lavorazioni")}</button>{noleggiDopo}</>}
          </p>
        </div>
      </RiquadroCommessa>
    </>
  );
}

/** «Fattura X - Fornitore» quando il fornitore è già scritto prima: si toglie la coda ripetuta. */
export function descrizioneSenzaControparte(descrizione: string | null | undefined, controparte: string | null | undefined): string {
  const d = (descrizione ?? "").trim();
  const c = (controparte ?? "").trim();
  if (!c) return d;
  const coda = new RegExp(`\\s*[-–·]\\s*${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
  return d.replace(coda, "").trim() || d;
}

function CellaUscita({ u, netto }: { u: Uscita; netto?: number }) {
  const t = useT();
  const etichettaCategoria = CATEGORIE.find((c) => c.value === u.categoria)?.label;
  const categoria = etichettaCategoria ? t(etichettaCategoria) : u.categoria;
  const descrizione = descrizioneSenzaControparte(u.descrizione, u.controparte);
  return (
    <div className="min-w-0">
      <p className="font-medium">{u.controparte ?? t("Senza fornitore")} {descrizione && <span className="font-normal text-muted-foreground">· {descrizione}</span>}
        {/* Telefono: lo stato sta qui, non su una riga «Stato» a sé. */}
        <span className={`ml-1.5 inline-block whitespace-nowrap rounded-full px-2 py-0.5 align-middle text-[11px] font-medium sm:hidden ${STATO_USCITA[u.stato].classe}`}>{t(STATO_USCITA[u.stato].label)}</span>
      </p>
      <p className="text-xs text-muted-foreground">
        {categoria}{u.riferimento ? ` · ${u.riferimento}` : ""}{u.ripartito ? ` · ${t("quota {pct}%", { pct: u.quota_pct.toLocaleString(intlCampo()) })}` : ""}
      </p>
      {netto != null && <p className="text-xs">{t("Costo netto")} · {formatCurrency(netto)}</p>}
      {u.origine_tipo === "subappalto" && u.contratto != null && (
        <p className="text-xs text-muted-foreground">
          {t("Contratto {contratto} · maturato {maturato}", { contratto: formatCurrency(u.contratto), maturato: formatCurrency(u.maturato_lordo ?? 0) })}
          {u.ritenute ? ` · ${t("ritenute {importo}", { importo: formatCurrency(u.ritenute) })}` : ""}
          {u.contratto - (u.maturato_lordo ?? 0) > 0.01 ? ` · ${t("ancora da maturare {importo}", { importo: formatCurrency(u.contratto - (u.maturato_lordo ?? 0)) })}` : ""}
        </p>
      )}
      {(u.origine_tipo === "subappalto" || u.origine_tipo === "ditta") && u.iva_pct != null && (
        <p className="text-xs text-muted-foreground">
          {u.reverse_charge
            ? t("Reverse charge: alla ditta va l'imponibile; l'IVA {iva} la integri tu e la detrai insieme: non cambia quanto versi", { iva: `${Number(u.iva_pct).toLocaleString(intlCampo())}%${u.iva_da_versare ? ` (${formatCurrency(u.iva_da_versare)})` : ""}` })
            : t("IVA {pct}% inclusa", { pct: Number(u.iva_pct).toLocaleString(intlCampo()) })}
        </p>
      )}
    </div>
  );
}

function CellaScadenza({ u, oggi }: { u: Uscita; oggi: string }) {
  const t = useT();
  if (u.stato === "pagato") return u.pagato_il ? <span className="whitespace-nowrap text-xs text-muted-foreground">{t("Pagato il {data}", { data: dataIt(u.pagato_il) })}</span> : <span className="text-xs">—</span>;
  if (!u.scadenza) return <span className="text-xs">—</span>;
  const scaduta = u.stato === "scaduto";
  const giorni = oggi ? Math.round((Date.parse(u.scadenza) - Date.parse(oggi)) / 86_400_000) : null;
  return (
    <span className={`block text-xs sm:whitespace-nowrap ${scaduta ? "font-medium text-red-700" : "text-muted-foreground"}`}>
      {scaduta && <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden="true" />}
      {/* Subappalto: la data è quando il SAL è maturato; i termini di pagamento stanno nel contratto. */}
      {u.origine_tipo === "oda" ? t("Consegna prevista") : u.origine_tipo === "subappalto" ? t("SAL da pagare dal") : ""} <span className="whitespace-nowrap">{dataIt(u.scadenza)}</span>
      {giorni != null && u.origine_tipo !== "oda" && u.origine_tipo !== "subappalto" ? <>
        {/* Computer: i giorni in breve sulla stessa riga; la frase intera resta per telefono e lettori di schermo. */}
        <span className="block whitespace-nowrap sm:sr-only">{giorni < 0 ? t("scaduta da {n} giorni", { n: -giorni }) : giorni === 0 ? t("oggi") : t("tra {n} giorni", { n: giorni })}</span>
        <span className="ml-1 whitespace-nowrap max-sm:hidden" aria-hidden="true">· {giorni < 0 ? `−${-giorni} gg` : giorni === 0 ? t("oggi") : `+${giorni} gg`}</span>
      </> : null}
    </span>
  );
}

function ErroreLettura({ onRiprova }: { onRiprova: () => void }) {
  const t = useT();
  return (
    <p role="alert" className="rounded-lg border border-orange-200 dark:border-orange-900 bg-white p-4 text-sm">
      {t("Non riesco a leggere incassi e pagamenti della commessa.")} <button type="button" className="underline" onClick={onRiprova}>{t("Riprova")}</button>
    </p>
  );
}

function KpiUscite({ totali }: { totali: ReturnType<typeof totaliQuadro> }) {
  const t = useT();
  return <>
    <Kpi icona={<ArrowUpRight className="h-4 w-4 text-slate-700" />} titolo={t("Pagato")} valore={totali.pagato} />
    <Kpi icona={<ArrowUpRight className="h-4 w-4 text-orange-800 dark:text-orange-300" />} titolo={t("Da pagare")} valore={totali.daPagare} tono={totali.pagamentoScaduto > 0 ? "rosso" : "ambra"}
      nota={[totali.pagamentoScaduto > 0 ? t("{importo} scaduti", { importo: formatCurrency(totali.pagamentoScaduto) }) : null,
        totali.impegnato > 0 ? t("+ {importo} ordinati senza fattura", { importo: formatCurrency(totali.impegnato) }) : null].filter(Boolean).join(" · ") || undefined} />
  </>;
}

/** I SAL al cliente e la rata che li incassa: le rate si gestiscono nella scheda degli incassi. */
function SalCliente({ sal }: { sal: ReturnType<typeof normalizzaQuadro>["sal_cliente"] }) {
  const t = useT();
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><ArrowDownLeft className="h-5 w-5 text-primary" aria-hidden="true" />{t("SAL al cliente")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("Ogni SAL e la rata che lo incassa: rate, fatture e incassi si gestiscono negli incassi qui sopra.")}</p>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-wrap gap-2" aria-label={t("SAL del cliente")}>
          {sal.map((s) => (
            <li key={s.id} className="rounded-md border px-3 py-2 text-sm">
              <span className="font-semibold">SAL {s.numero_sal}</span> · {dataIt(s.data_emissione)} · {s.importo_sal_ivato != null
                ? <>{formatCurrency(s.importo_sal_ivato)} <span className="text-xs text-muted-foreground">{t("IVA inclusa ({imponibile} + IVA {pct}%)", { imponibile: formatCurrency(s.importo_sal ?? 0), pct: Number(s.iva_pct ?? 0).toLocaleString(intlCampo()) })}</span></>
                : formatCurrency(Number(s.importo_totale ?? 0))}
              <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${s.incassato ? "bg-green-50 text-green-800" : s.rata ? "bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300" : "bg-slate-100 text-slate-700"}`}>
                {s.incassato ? t("incassato") : s.rata ? t("da incassare con «{rata}»", { rata: s.rata }) : s.stato === "approvato" ? t("approvato, senza rata") : s.stato ?? t("bozza")}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Kpi({ icona, titolo, valore, nota, tono }: { icona: ReactNode; titolo: string; valore: number; nota?: string; tono?: "verde" | "ambra" | "rosso" }) {
  const colore = tono === "verde" ? "text-green-700" : tono === "rosso" ? "text-red-700" : tono === "ambra" ? "text-orange-800 dark:text-orange-300" : "text-slate-900";
  return (
    <div className="rounded-lg border bg-white p-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{icona}{titolo}</p>
      <p className={`mt-1 text-lg font-semibold tabular-nums ${colore}`}>{formatCurrency(valore)}</p>
      {nota && <p className={`text-xs ${tono === "rosso" ? "text-red-700" : "text-muted-foreground"}`}>{nota}</p>}
    </div>
  );
}
