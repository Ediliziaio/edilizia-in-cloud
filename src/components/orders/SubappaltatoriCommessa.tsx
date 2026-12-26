import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
/**
 * Fatture e costi → Subappaltatori: ditta per ditta quanto è maturato, pagato e da pagare e a che punto
 * sono i SAL. SAL, verbali, ritenute e pagamenti si gestiscono nella vera scheda dell'impresa, aperta in
 * popup: la commessa resta sotto, e le regole restano una sola.
 * In Cantiere → Lavorazioni la stessa lettura in una riga per ditta.
 */
import { VoceCantiereDelConto } from "@/components/costi/VoceCantiereDelCosto";
import { ConfrontoSubappalto } from "./ConfrontoSubappalto";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCurrency } from "@/lib/formatters";
import { percentualeMaturato, righeSubappalti, statoRigaSubappalto, totaliSubappalti, type ContrattoRiga, type RigaSubappalto, type SalRiga, type StatoSubappalto } from "@/lib/orders/subappaltiCommessa";
import { SchedaCommessaDialog } from "@/components/sicurezza/SchedaCommessaDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ExpensePaymentDialog } from "./ExpensePaymentDialog";
import { useQuadroPagamenti } from "./QuadroPagamentiCommessa";
import { RiquadroCommessa, StatoPill, TabellaCommessa, inserisciDopo, sommaColonna, type ColonnaTabella, type TonoStato } from "./TabellaCommessa";
import { ChipConto, CercaCosti, FiltriPillola, NumeriCosti, Troncato } from "./VisteCosti";
import { contoDiUscita } from "@/lib/orders/contoCostoUscita";
import { corrispondeRicercaRicevute, terminiRicercaRicevute } from "@/lib/fatturazione/ricercaRicevute";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Tabelle dei subappalti non ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const TONO: Record<StatoSubappalto, TonoStato> = { problema: "rosso", daVerificare: "ambra", daPagare: "ambra", inRegola: "verde", nessuno: "grigio" };

function useRigheSubappalti(orderId: string) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const quadro = useQuadroPagamenti(orderId);
  const documenti = useQuery({
    queryKey: ["order-supplier-payments", "subappalti", companyId, orderId],
    enabled: !!companyId && !!orderId,
    queryFn: async (): Promise<{ contratti: ContrattoRiga[]; sal: SalRiga[] }> => {
      const [contratti, sal] = await Promise.all([
        loadCatalogPages<ContrattoRiga>((da,a) => db.from("contratti_subappalto").select("id, subappaltatore_id").eq("company_id", companyId).eq("order_id", orderId).order("id").range(da,a)),
        loadCatalogPages<SalRiga>((da,a) => db.from("sal_subappaltatori").select("id, contratto_id, subappaltatore_id, numero_sal, stato, data_emissione, importo_netto").eq("company_id", companyId).eq("order_id", orderId).order("id").range(da,a)),
      ]);
      return { contratti, sal };
    },
  });
  const righe = useMemo(
    () => righeSubappalti(quadro.data?.uscite ?? [], documenti.data?.sal ?? [], documenti.data?.contratti ?? []),
    [quadro.data, documenti.data],
  );
  return { righe, companyId, isLoading: quadro.isLoading || documenti.isLoading, isError: quadro.isError || documenti.isError, riprova: () => { void quadro.refetch(); void documenti.refetch(); } };
}

const STATO_SAL: Record<string, { testo: string; tono: TonoStato }> = {
  ricevuto: { testo: "da verificare", tono: "ambra" },
  verificato: { testo: "da pagare", tono: "blu" },
  pagato: { testo: "pagato", tono: "verde" },
  contestato: { testo: "contestato", tono: "rosso" },
};

const euro = (n: number | null) => (n == null ? "—" : formatCurrency(n));
const statoDi = (r: RigaSubappalto) => statoRigaSubappalto({ ...r, residuo: r.uscita.residuo });

function useSchedaImpresa(orderId: string, companyId: string | undefined) {
  const queryClient = useQueryClient();
  const [destinazione, setDestinazione] = useState<string | null>(null);
  const apri = (r: RigaSubappalto) => setDestinazione(`/azienda/subappaltatori/${r.subappaltatoreId}?tab=contabilita${r.contrattoId ? `&contratto=${r.contrattoId}` : ""}`);
  const scheda = destinazione && companyId ? (
    <SchedaCommessaDialog key={destinazione} destinazione={{ to: destinazione }} companyId={companyId} orderId={orderId}
      onClose={() => { setDestinazione(null); void queryClient.invalidateQueries({ queryKey: ["order-supplier-payments"] }); }} />
  ) : null;
  return { apri, scheda };
}

export function SubappaltatoriCommessa({ orderId, onApriCantiere, colonneExtra }: {
  orderId: string; onApriCantiere: () => void;
  /** Colonne in più dopo «Conto di costo» (es. «Voce di cantiere»). */
  colonneExtra?: ColonnaTabella<RigaSubappalto>[];
}) {
  const t = useT();
  const permessi = usePermissions();
  const { righe, companyId, isLoading, isError, riprova } = useRigheSubappalti(orderId);
  const { apri, scheda } = useSchedaImpresa(orderId, companyId);
  const [confronto, setConfronto] = useState<string | null>(null);
  const selezionata = confronto ? righe.find(r => r.contrattoId === confronto) : undefined;
  const puoConfrontare = permessi.canViewCosts && permessi.canViewSubappaltatori && permessi.canViewSubappaltatoriAmministrazione && permessi.canViewOrderPayables;
  const [filtro, setFiltro] = useState<string | null>(null);
  const [costoAperto, setCostoAperto] = useState<string | null>(null);
  const [ricerca, setRicerca] = useState("");
  // Sotto i 1536 px il conto (per i subappalti è sempre «Subappalti») parte spento: si riaccende da «Colonne».
  // Da telefono «Colonne» non c'è: ci sono tutte, e la tabella si trascina.
  const telefono = useIsMobile();
  const stretto = useIsMobile(1536) && !telefono;
  const conta = (chiave: StatoSubappalto) => righe.filter((r) => statoDi(r).chiave === chiave).length;
  const visibili = filtro ? righe.filter((r) => statoDi(r).chiave === filtro) : righe;
  const totali = totaliSubappalti(righe);
  // Il testo dello stato, tradotto qui: quello della libreria resta in italiano.
  const testoStato = (r: RigaSubappalto): string => {
    const s = statoDi(r);
    if (s.chiave === "problema") return t(r.salContestati === 1 ? "{n} SAL contestato" : "{n} SAL contestati", { n: r.salContestati });
    if (s.chiave === "daVerificare") return t("{n} SAL da verificare", { n: r.salDaVerificare });
    if (s.chiave === "daPagare") return t("Da pagare");
    return s.chiave === "inRegola" ? t("Saldato") : t("Nessun SAL");
  };
  const filtri = ([
    { chiave: "problema", etichetta: t("Contestati"), avviso: true },
    { chiave: "daVerificare", etichetta: t("SAL da verificare"), avviso: true },
    { chiave: "daPagare", etichetta: t("Da pagare") },
    { chiave: "inRegola", etichetta: t("Saldati") },
    { chiave: "nessuno", etichetta: t("Senza SAL") },
  ] as const).map((v) => ({ ...v, valore: conta(v.chiave) }));
  const termini = terminiRicercaRicevute(ricerca);
  const mostrate = visibili.filter((r) => corrispondeRicercaRicevute(termini, [r.uscita.controparte, r.uscita.riferimento, r.uscita.descrizione]));
  /** Il clic sulla riga: la scheda SAL e pagamenti della ditta, in pop-up; un costo apre i suoi pagamenti. */
  const apriRiga = (r: RigaSubappalto) => {
    if (r.subappaltatoreId && permessi.canViewSubappaltatori) apri(r);
    else if (r.uscita.origine_tipo === "costo") setCostoAperto(r.uscita.origine_id);
    else onApriCantiere();
  };
  const riassuntoSal = (r: RigaSubappalto) => r.sal.map((s) => {
    const noto = STATO_SAL[s.stato ?? ""];
    return `SAL ${s.numero_sal} · ${formatCurrency(Number(s.importo_netto ?? 0))} · ${noto ? t(noto.testo) : s.stato ?? ""}`;
  }).join("\n");
  const colonne: ColonnaTabella<RigaSubappalto>[] = [
    { titolo: t("Ditta"), chiave: "ditta", principale: true, valore: (r) => r.uscita.controparte,
      cella: (r) => <Troncato testo={r.uscita.controparte ?? t("Senza nome")} className="max-w-[11rem] font-medium 2xl:max-w-[16rem]" /> },
    { titolo: t("Conto di costo"), chiave: "conto_costo", soloComputer: true, spenta: stretto, valore: (r) => r.uscita.categoria, cella: (r) => <ChipConto conto={contoDiUscita(r.uscita)} /> },
    { titolo: t("Voce di cantiere"), chiave: "voce_cantiere", soloComputer: true, spenta: stretto, cella: (r) => <VoceCantiereDelConto conto={contoDiUscita(r.uscita)} /> },
    { titolo: t("Descrizione"), chiave: "descrizione", soloComputer: true, spenta: stretto, valore: (r) => r.uscita.descrizione,
      cella: (r) => <Troncato testo={[r.uscita.riferimento, r.uscita.descrizione].filter(Boolean).join(" · ")} className="max-w-[12rem] text-xs text-muted-foreground 2xl:max-w-[20rem]" /> },
    { titolo: t("Avanzamento"), chiave: "avanzamento", soloComputer: true, valore: (r) => percentualeMaturato(r.uscita), cella: (r) => {
      const pct = percentualeMaturato(r.uscita);
      return pct == null ? <span className="text-muted-foreground">—</span> : (
        <span className="flex w-24 items-center gap-1.5" title={t("Maturato il {pct}% del contratto", { pct })}>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></span>
          <span className="text-xs tabular-nums text-muted-foreground">{pct}%</span>
        </span>
      );
    } },
    { titolo: t("SAL"), chiave: "sal", valore: (r) => r.salTotali, cella: (r) => r.sal.length ? (
      // Tutti i SAL in una riga: il numero e lo stato dell'ultimo, l'elenco intero al passaggio del mouse.
      <span className="inline-flex items-center gap-1" title={riassuntoSal(r)}
        aria-label={t("SAL di {ditta}", { ditta: r.uscita.controparte ?? t("questa ditta") }) + ": " + riassuntoSal(r).replace(/\n/g, "; ")}>
        {(() => { const s = r.sal[r.sal.length - 1]; const noto = STATO_SAL[s.stato ?? ""];
          return <StatoPill tono={noto?.tono ?? "grigio"}>SAL {s.numero_sal} · {noto ? t(noto.testo) : s.stato}</StatoPill>; })()}
        {r.sal.length > 1 && <span className="text-xs text-muted-foreground">+{r.sal.length - 1}</span>}
      </span>
    ) : <span className="text-muted-foreground">—</span> },
    ...(puoConfrontare ? [{ titolo: t("Analisi"), chiave: "confronto", cella: (r: RigaSubappalto) => r.contrattoId ?
      <Button size="sm" variant="outline" className="commessa-azione h-7 px-2 text-xs" onClick={e=>{ e.stopPropagation(); setConfronto(r.contrattoId); }}>{t("Confronta")}</Button> : "—" }] : []),
    { titolo: t("Contratto"), chiave: "contratto", destra: true, totale: (v) => euro(sommaColonna(v, (r) => r.uscita.contratto)), valore: (r) => r.uscita.contratto, cella: (r) => (r.uscita.contratto != null ? formatCurrency(r.uscita.contratto) : "—") },
    { titolo: t("Maturato"), chiave: "maturato", destra: true, totale: (v) => euro(sommaColonna(v, (r) => r.uscita.maturato_lordo)), valore: (r) => r.uscita.maturato_lordo, cella: (r) => (r.uscita.maturato_lordo != null ? formatCurrency(r.uscita.maturato_lordo) : "—") },
    { titolo: t("Ritenute"), chiave: "ritenute", destra: true, spenta: stretto, totale: (v) => euro(sommaColonna(v, (r) => r.uscita.ritenute)), valore: (r) => r.uscita.ritenute, cella: (r) => (r.uscita.ritenute ? formatCurrency(r.uscita.ritenute) : "—") },
    { titolo: t("Pagato"), chiave: "pagato", destra: true, totale: (v) => euro(sommaColonna(v, (r) => r.uscita.pagato)), valore: (r) => r.uscita.pagato, cella: (r) => formatCurrency(r.uscita.pagato) },
    { titolo: t("Da pagare"), chiave: "residuo", destra: true, totale: (v) => euro(sommaColonna(v, (r) => r.uscita.residuo)), valore: (r) => r.uscita.residuo, cella: (r) => <span className="font-medium">{formatCurrency(r.uscita.residuo)}</span> },
    { titolo: t("Stato"), chiave: "stato", valore: (r) => statoDi(r).chiave, cella: (r) => { const s = statoDi(r); return <StatoPill tono={TONO[s.chiave]}>{testoStato(r)}</StatoPill>; } },
    { titolo: t("Azioni"), chiave: "azioni", inFondo: true, destra: true, senzaEtichetta: true, cella: (r) => r.subappaltatoreId ? (
      permessi.canViewSubappaltatori ? <Button size="sm" variant="outline" className="commessa-azione h-7 px-2 text-xs" onClick={() => apri(r)}>{t("SAL e pagamenti")}</Button> : null
    ) : r.uscita.origine_tipo === "costo" ? (
      <Button size="sm" variant="outline" className="commessa-azione h-7 px-2 text-xs" onClick={() => setCostoAperto(r.uscita.origine_id)}>{t("Pagamenti")}</Button>
    ) : (
      <Button size="sm" variant="ghost" className="commessa-azione h-7 px-2 text-xs" onClick={onApriCantiere}>{t("Contratto")}</Button>
    ) },
  ];

  return (
    <>
      {scheda}
      {puoConfrontare && companyId && selezionata?.contrattoId && <ConfrontoSubappalto
        key={[companyId,orderId,selezionata.contrattoId].join("-")} companyId={companyId} orderId={orderId}
        contrattoId={selezionata.contrattoId} modifica={!!permessi.canEditOrders && !permessi.solaLettura}
        titolo={[selezionata.uscita.controparte,selezionata.uscita.riferimento,selezionata.uscita.descrizione].filter(Boolean).join(" · ")}
        chiudi={()=>setConfronto(null)} />}
      {costoAperto && <ExpensePaymentDialog key={costoAperto} costId={costoAperto} onClose={() => setCostoAperto(null)} />}
      <RiquadroCommessa vista
        icona={<Users className="h-5 w-5 text-primary" aria-hidden="true" />}
        titolo={t("Subappaltatori e ditte")} conteggio={righe.length}
        numeri={righe.length > 0 ? (
          <NumeriCosti etichetta={t("Totali dei subappalti")} voci={[
            { titolo: t("Contratti"), valore: totali.contratto },
            { titolo: t("Maturato"), valore: totali.maturato },
            { titolo: t("Ritenute"), valore: totali.ritenute },
            { titolo: t("Pagato"), valore: totali.pagato },
            { titolo: t("Da pagare"), valore: totali.residuo, tono: totali.residuo > 0 ? "ambra" : undefined },
          ]} />
        ) : undefined}
      >
        {isError ? (
          <p role="alert" className="text-sm text-destructive">{t("Non riesco a leggere i subappalti.")} <button type="button" className="underline" onClick={riprova}>{t("Riprova")}</button></p>
        ) : isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : righe.length === 0 ? (
          <p className="commessa-empty text-sm text-muted-foreground">{t("Nessun subappaltatore su questa commessa. Ditte e contratti si assegnano in Cantiere → Lavorazioni.")}</p>
        ) : (
          <TabellaCommessa nome="subappalti" ordinamentoIniziale={null} etichetta={t("Subappaltatori e ditte")} righe={mostrate} chiave={(r) => r.uscita.chiave}
            barra={<>
              <CercaCosti valore={ricerca} onCambia={setRicerca} segnaposto={t("Cerca ditta o contratto")} />
              {/* Con una ditta sola i filtri non filtrano niente. */}
              {righe.length > 1 && <FiltriPillola etichetta={t("Ditte per stato")} attivo={filtro ?? "tutte"} onScegli={(c) => setFiltro(c === "tutte" ? null : c as typeof filtro)}
                voci={[{ chiave: "tutte", etichetta: t("Tutte"), valore: righe.length, sempre: true }, ...filtri]} />}
            </>}
            vuoto={<p role="status" className="commessa-empty text-sm text-muted-foreground">{t("Nessun risultato")}</p>}
            onRiga={apriRiga} colonne={inserisciDopo(colonne, "conto_costo", colonneExtra)} />
        )}
      </RiquadroCommessa>
    </>
  );
}

