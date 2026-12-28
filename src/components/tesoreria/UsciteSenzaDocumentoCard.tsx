/**
 * Le uscite di banca senza documento, come coda di lavoro (01/12/2026).
 *
 * La quadratura dello scadenzario conta da mesi le «uscite in banca da
 * abbinare» — su Impresa Vulcano 109 per 687.367,06 € — ma da un numero in una
 * striscia gialla non si lavora: l'unico modo di affrontarle era aprirle una per
 * una in Tesoreria, senza sapere da dove cominciare.
 *
 * Qui stanno in ordine di IMPORTO, non di data: si parte dai pezzi grossi. E la
 * prima cosa che la coda dice, senza che nessuno apra niente, è quante sono
 * chiudibili in un clic, quante hanno più candidati e quante non hanno nessun
 * documento.
 *
 * Ogni riga è una di due cose: **un pagamento che non abbiamo registrato**,
 * oppure **una fattura che non ci è mai arrivata** — e nel secondo caso quel
 * movimento è l'unica traccia che esista. Da qui si fa l'una o l'altra:
 *   · collega alla fattura (o alle rate che ne fanno l'importo);
 *   · crea il costo, per quello che una fattura non l'ha: F24, INAIL, oneri
 *     comunali — su quel cliente la maggior parte della coda;
 *   · è un giroconto, fra conti propri, e non è un costo;
 *   · chiedi la fattura, quando il fornitore lo sappiamo e il documento no.
 * Le distinte Ri.Ba. non si chiudono qui: si chiudono nel loro banco, con la
 * contabile della banca accanto, e la coda lo dice invece di far finta.
 *
 * I ricorrenti identici (stesso fornitore, stesso importo, ogni mese) si
 * chiudono insieme: la rata del leasing non si decide dodici volte.
 *
 * Tutto si disfa, e si vede chi ha chiuso cosa: «Chiuse di recente» in fondo.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowLeftRight, CheckCheck, ChevronDown, ChevronRight,
  Loader2, Mail, Repeat, Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { vociSenzaFattura, type VoceSenzaFattura } from "@/lib/finance/movimentoSenzaFattura";
import {
  candidatiPerImporto, candidatiProposti, esitoProposta, gruppiRicorrenti, importoEsatto, propostaUnica,
  puoChiedereLaFattura, riepilogoCoda, righeDaAbbinare,
  type CandidatoUscita, type CodaUscite, type EsitoProposta, type NaturaUscita,
  type SommaRate, type UscitaSenzaDocumento,
} from "@/lib/finance/usciteSenzaDocumento";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { MovimentoSenzaFattura, erroreSenzaFattura } from "./MovimentoSenzaFattura";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { BankMovementDetail } from "./BankMovementDetail";
import { ChiediFatturaDialog } from "./ChiediFatturaDialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Le due funzioni sono del 01/12/2026 e in `types.ts` non ci sono: su questo
// progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Quante righe si mostrano per volta: oltre, la coda diventa un muro. */
const PAGINA = 10;
/** Da telefono si comincia dalle tre più grosse: dieci riempivano più di una schermata (25/12/2026). */
const PRIME_TELEFONO = 3;

type Filtro = "tutte" | EsitoProposta;

interface Chiusa {
  movimento: string;
  data: string | null;
  importo: number;
  causale: string | null;
  esito: string | null;
  quando: string | null;
  chi: string | null;
  chi_nome: string | null;
  ritorno: "riapri" | "dettaglio";
  riconciliazione: string | null;
}

export function UsciteSenzaDocumentoCard({ companyId }: { companyId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const prime = useIsMobile() ? PRIME_TELEFONO : PAGINA;
  const [quanteScelte, setQuante] = useState<number | null>(null);
  const quante = quanteScelte ?? prime;
  const [apertaScelta, setApertaScelta] = useState<string | null>(null);
  const [costoDi, setCostoDi] = useState<UscitaSenzaDocumento | null>(null);
  const [distintaDi, setDistintaDi] = useState<string | null>(null);
  const [dettaglioDi, setDettaglioDi] = useState<string | null>(null);
  const [emailDi, setEmailDi] = useState<UscitaSenzaDocumento | null>(null);
  const [gruppoDi, setGruppoDi] = useState<string | null>(null);
  const [storico, setStorico] = useState(false);

  const coda = useQuery<CodaUscite>({
    queryKey: ["uscite-senza-documento", companyId],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("uscite_senza_documento", { p_company_id: companyId, p_limite: 400 });
      if (error) throw new Error(error.message);
      return (data ?? { generato_il: "", limite: 0, righe: [] }) as CodaUscite;
    },
  });

  const chiuse = useQuery<Chiusa[]>({
    queryKey: ["uscite-senza-documento-chiuse", companyId],
    enabled: !!companyId && storico,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("uscite_senza_documento_chiuse", { p_company_id: companyId, p_limite: 25 });
      if (error) throw new Error(error.message);
      return ((data?.righe ?? []) as Chiusa[]);
    },
  });

  // `?? []` dentro le dipendenze darebbe un array nuovo a ogni render, e i due
  // conti si rifarebbero sempre.
  // Le distinte Ri.Ba. non sono «uscite senza documento»: hanno le loro rate e
  // stanno in «Distinte e addebiti» (11/12/2026).
  const tutteLeRighe = useMemo(() => coda.data?.righe ?? [], [coda.data]);
  const righe = useMemo(() => tutteLeRighe.filter((r) => esitoProposta(r) !== "riba"), [tutteLeRighe]);
  const distinteAltrove = tutteLeRighe.length - righe.length;
  const riepilogo = useMemo(() => riepilogoCoda(righe), [righe]);
  const gruppi = useMemo(() => gruppiRicorrenti(righe), [righe]);

  const aggiorna = () => {
    refreshFinancialQueries(queryClient);
    queryClient.invalidateQueries({ queryKey: ["uscite-senza-documento", companyId] });
    queryClient.invalidateQueries({ queryKey: ["uscite-senza-documento-chiuse", companyId] });
  };

  const collega = useMutation({
    mutationFn: async ({ riga, scelta }: { riga: UscitaSenzaDocumento; scelta: CandidatoUscita | SommaRate }) => {
      const { error } = await db.rpc("riconcilia_movimento_su_documenti", {
        p_transazione: riga.id,
        p_righe: righeDaAbbinare(riga, scelta),
        p_nota: "Dalla coda delle uscite senza documento",
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Pagamento registrato: il documento è chiuso")); setApertaScelta(null); aggiorna(); },
    onError: (e: { message?: string }) => toast.error(e.message || t("Pagamento non registrato")),
  });

  const giroconto = useMutation({
    mutationFn: async (riga: UscitaSenzaDocumento) => {
      const voce = vociSenzaFattura(true).find((v) => v.etichetta === "Giroconto");
      if (!voce) throw new Error("Voce «Giroconto» non disponibile");
      const { error } = await db.rpc("chiudi_movimento_senza_fattura", {
        p_transazione: riga.id,
        p_tipo: voce.tipo,
        p_categoria: voce.categoria,
        p_descrizione: null,
        p_categoria_costo: voce.categoriaCosto,
        p_riferimento: null,
        p_commessa: null,
        p_mezzo: null,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Segnato come giroconto: non è un costo")); aggiorna(); },
    onError: (e: { message?: string; code?: string }) => {
      const { titolo, testo } = erroreSenzaFattura(e);
      toast.error(t(titolo), { description: t(testo), duration: 12_000 });
    },
  });

  const riapri = useMutation({
    mutationFn: async (movimento: string) => {
      const { error } = await db.rpc("riapri_movimento_senza_fattura", { p_transazione: movimento });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Movimento riaperto: torna nella coda")); aggiorna(); },
    onError: (e: { message?: string }) => toast.error(e.message || t("Movimento non riaperto")),
  });

  if (coda.isError) {
    return (
      <div role="alert" className="rounded-xl border p-4 text-sm xl:col-span-2">
        {t("Uscite senza documento non disponibili.")}{" "}
        <button className="underline" onClick={() => void coda.refetch()}>{t("Riprova")}</button>
      </div>
    );
  }
  if (coda.isLoading || righe.length === 0) return null;

  const ETICHETTE: Record<EsitoProposta, string> = {
    chiudibile: t("da chiudere in un clic"),
    piu_candidati: t("con più candidati"),
    somma_rate: t("pagano più rate"),
    riba: t("distinte Ri.Ba."),
    senza_documento: t("senza nessun documento"),
  };
  const NATURE: Record<NaturaUscita, string> = {
    riba: t("Ri.Ba."), anticipo: t("Anticipo"), tributi: t("F24 e tributi"),
    stipendi: t("Stipendi"), giroconto: t("Giroconto"), mav: t("MAV/RAV"),
    sdd: t("Addebito SDD"), carta: t("Carta"), finanziamento: t("Finanziamento"),
    spese_banca: t("Spese bancarie"), bonifico: t("Bonifico"), altro: t("Altro"),
  };
  const CONTEGGI: Array<{ chiave: Filtro; quante: number; importo?: number }> = [
    { chiave: "chiudibile", quante: riepilogo.chiudibili, importo: riepilogo.totaleChiudibili },
    { chiave: "piu_candidati", quante: riepilogo.piuCandidati },
    { chiave: "somma_rate", quante: riepilogo.sommaRate },
    { chiave: "senza_documento", quante: riepilogo.senzaDocumento, importo: riepilogo.totaleSenzaDocumento },
  ];

  const filtrate = filtro === "tutte" ? righe : righe.filter((r) => esitoProposta(r) === filtro);
  const mostrate = filtrate.slice(0, quante);
  const gruppoAperto = gruppi.find((g) => g.chiave === gruppoDi) ?? null;

  return (
    <Card id="uscite-senza-documento">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 p-3 pb-2 sm:p-4 sm:pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">
          {t("Uscite in banca senza documento")}
          <Badge variant="secondary" className="text-xs">{riepilogo.righe}</Badge>
          <AvvisoInRiga testo={t("Cosa sono")} className="font-medium text-muted-foreground dark:text-muted-foreground">
            <p>{t("Soldi usciti dal conto che non risultano pagare niente. Ogni riga è un pagamento che non abbiamo registrato, oppure una fattura che non ci è mai arrivata: in quel caso questo movimento è l'unica traccia che esista. In ordine di importo: si parte dai pezzi grossi.")}</p>
            {riepilogo.conFornitore < riepilogo.righe && (
              <p>
                {t("Su {righe} uscite il fornitore si riconosce dalla causale in {conFornitore}: per le altre la banca non manda il nome e nella causale non c'è. Un documento trovato col solo importo si mostra, ma non vale come proposta.", {
                  righe: String(riepilogo.righe), conFornitore: String(riepilogo.conFornitore),
                })}
              </p>
            )}
          </AvvisoInRiga>
        </CardTitle>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(riepilogo.totale)}</span>
      </CardHeader>

      <CardContent className="space-y-2 p-3 pt-0 sm:p-4 sm:pt-0">
        {distinteAltrove > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {t("{n} addebiti di distinte Ri.Ba. sono in «Distinte e addebiti», qui sopra.", { n: String(distinteAltrove) })}
          </p>
        )}

        {/* Quello che la coda dice senza che nessuno apra niente. */}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={filtro === "tutte"}
            onClick={() => { setFiltro("tutte"); setQuante(null); }}
            className={cn("rounded-full border px-2.5 py-1 max-md:min-h-11 max-md:px-4 max-md:text-sm text-xs transition-colors hover:bg-accent/50",
              filtro === "tutte" && "border-primary bg-primary/10 font-medium text-primary")}>
            {t("tutte")} · {riepilogo.righe}
          </button>
          {CONTEGGI.filter((c) => c.quante > 0).map((c) => (
            <button key={c.chiave} type="button" aria-pressed={filtro === c.chiave}
              onClick={() => { setFiltro(c.chiave); setQuante(null); }}
              className={cn("rounded-full border px-2.5 py-1 max-md:min-h-11 max-md:px-4 max-md:text-sm text-xs transition-colors hover:bg-accent/50",
                filtro === c.chiave && "border-primary bg-primary/10 font-medium text-primary")}>
              {c.quante} {ETICHETTE[c.chiave as EsitoProposta]}
              {c.importo ? ` · ${formatCurrency(c.importo)}` : ""}
            </button>
          ))}
        </div>

        {/* I ricorrenti identici: una decisione per tutti. */}
        {gruppi.length > 0 && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900/50 dark:bg-sky-950/20">
            <p className="flex items-center gap-1.5 text-xs font-medium text-sky-900 dark:text-sky-200">
              <Repeat aria-hidden="true" className="h-3.5 w-3.5" />
              {t("{n} ricorrenti identici: si chiudono insieme", { n: String(gruppi.length) })}
            </p>
            <div className="mt-2 space-y-1">
              {gruppi.slice(0, 6).map((g) => (
                <div key={g.chiave} className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate">{g.etichetta || t("senza nome")}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {t("{quanti} × {importo}", { quanti: String(g.righe.length), importo: formatCurrency(g.importo) })}
                  </span>
                  <span className="shrink-0 tabular-nums font-medium">{formatCurrency(g.totale)}</span>
                  <Button size="sm" variant="outline" className="h-6 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px]"
                    onClick={() => setGruppoDi(g.chiave)}>
                    {t("Chiudi tutte")}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* La coda. */}
        <div className="divide-y border-t">
          {mostrate.map((r) => {
            const esito = esitoProposta(r);
            const unica = propostaUnica(r);
            const proposti = candidatiProposti(r).filter((c) => importoEsatto(r, c));
            const perImporto = candidatiPerImporto(r);
            const scelteAperte = apertaScelta === r.id;
            return (
              <div key={r.id} className="py-1.5 text-sm">
                <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
                  <span className="w-20 shrink-0 tabular-nums text-xs text-muted-foreground">
                    {r.data ? formatDateIt(r.data) : "—"}
                  </span>
                  <span className="w-28 shrink-0 text-right font-semibold tabular-nums">{formatCurrency(r.importo)}</span>
                  <span className="w-28 shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">{NATURE[r.natura]}</span>
                  {/* Una riga sola: il fornitore se si sa, poi la causale; per intero al passaggio del mouse. */}
                  <p className="min-w-0 flex-1 truncate max-sm:basis-full" title={[r.fornitore ?? t("fornitore non riconosciuto"), r.causale].filter(Boolean).join(" · ")}>
                    {r.fornitore && <span className="font-medium">{r.fornitore}{r.causale ? " · " : ""}</span>}
                    <span className={r.fornitore ? "text-muted-foreground" : undefined}>{r.causale || (r.fornitore ? "" : t("fornitore non riconosciuto"))}</span>
                  </p>
                  {esito === "chiudibile" && unica && (
                    <Button size="sm" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 text-xs" disabled={collega.isPending}
                      onClick={() => collega.mutate({ riga: r, scelta: unica })}>
                      {collega.isPending ? <Loader2 aria-hidden="true" className="mr-1 h-3 w-3 animate-spin" />
                        : <CheckCheck aria-hidden="true" className="mr-1 h-3 w-3" />}
                      {t("Collega")}
                    </Button>
                  )}
                  {(esito === "piu_candidati" || esito === "somma_rate") && (
                    <Button size="sm" variant="outline" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 text-xs"
                      onClick={() => setApertaScelta(scelteAperte ? null : r.id)}>
                      {scelteAperte ? <ChevronDown aria-hidden="true" className="mr-1 h-3 w-3" />
                        : <ChevronRight aria-hidden="true" className="mr-1 h-3 w-3" />}
                      {t("Scegli il documento")}
                    </Button>
                  )}
                  {esito === "riba" && (
                    <Button size="sm" variant="outline" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 text-xs"
                      onClick={() => setDistintaDi(r.id)}>
                      {t("Apri la distinta")}
                    </Button>
                  )}
                  {esito === "senza_documento" && (
                    <>
                      <Button size="sm" variant="outline" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 text-xs" onClick={() => setCostoDi(r)}>
                        {t("Crea il costo")}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-xs"
                        disabled={giroconto.isPending} onClick={() => giroconto.mutate(r)}>
                        <ArrowLeftRight aria-hidden="true" className="mr-1 h-3 w-3" />{t("Giroconto")}
                      </Button>
                      {puoChiedereLaFattura(r) && (
                        <Button size="sm" variant="ghost" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-xs" onClick={() => setEmailDi(r)}>
                          <Mail aria-hidden="true" className="mr-1 h-3 w-3" />{t("Chiedi la fattura")}
                        </Button>
                      )}
                    </>
                  )}
                  <Button size="sm" variant="ghost" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px] text-muted-foreground"
                    onClick={() => setDettaglioDi(r.id)}>
                    {t("Apri")}
                  </Button>
                </div>

                {esito === "chiudibile" && unica && (
                  <p className="mt-0.5 pl-20 text-[11px] text-emerald-700 dark:text-emerald-400">
                    {t("{titolo}{sottotitolo} · l'importo torna al centesimo", {
                      titolo: unica.titolo,
                      sottotitolo: unica.sottotitolo ? ` · ${unica.sottotitolo}` : "",
                    })}
                  </p>
                )}
                {esito === "riba" && (
                  <p className="mt-0.5 pl-20 text-[11px] text-muted-foreground">
                    {t("Una distinta non si chiude contro una fattura: si chiude contro le sue rate, nel banco delle distinte.")}
                  </p>
                )}
                {esito === "senza_documento" && perImporto.length > 0 && (
                  <p className="mt-0.5 flex items-start gap-1 pl-20 text-[11px] text-orange-700 dark:text-orange-400">
                    <AlertTriangle aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
                    {t("{n} documenti con questo importo, ma il fornitore non è riconosciuto: potrebbe essere un caso. Guardali in «Apri».", { n: String(perImporto.length) })}
                  </p>
                )}

                {/* I candidati, quando sceglie una persona. */}
                {scelteAperte && (
                  <div className="mt-2 space-y-1 rounded-lg border bg-muted/30 p-2">
                    {proposti.map((c) => (
                      <div key={`${c.tipo}:${c.id}`} className="flex items-center gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{c.titolo}</p>
                          <p className="truncate text-[11px] text-muted-foreground">{c.sottotitolo ?? ""}</p>
                        </div>
                        <span className="shrink-0 tabular-nums">{formatCurrency(c.residuo)}</span>
                        <Button size="sm" className="h-6 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px]" disabled={collega.isPending}
                          onClick={() => collega.mutate({ riga: r, scelta: c })}>
                          {t("È questo")}
                        </Button>
                      </div>
                    ))}
                    {r.somme_rate.map((s) => (
                      <div key={s.fattura_id} className="flex items-center gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {t("{quante} rate della stessa fattura", { quante: String(s.quante) })}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {s.rate.map((x) => formatCurrency(x.residuo)).join(" + ")}
                          </p>
                        </div>
                        <span className="shrink-0 tabular-nums">{formatCurrency(s.totale)}</span>
                        <Button size="sm" className="h-6 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px]" disabled={collega.isPending}
                          onClick={() => collega.mutate({ riga: r, scelta: s })}>
                          {t("Sono queste")}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {filtrate.length > mostrate.length && (
          <Button size="sm" variant="outline" className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm text-xs" onClick={() => setQuante(quante + PAGINA)}>
            {t("Mostra altre {n}", { n: String(Math.min(PAGINA, filtrate.length - mostrate.length)) })}
          </Button>
        )}

        {/* La via di ritorno. */}
        <div className="border-t pt-2">
          <Button type="button" size="sm" variant="ghost" aria-expanded={storico}
            className="h-7 max-md:h-11 max-md:min-w-11 max-md:text-sm gap-1 px-2 text-xs text-muted-foreground"
            onClick={() => setStorico((v) => !v)}>
            {storico ? <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /> : <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />}
            {t("Chiuse di recente")}
          </Button>
          {storico && (
            chiuse.isLoading ? <p className="px-2 text-xs text-muted-foreground">{t("Caricamento…")}</p>
            : chiuse.isError ? <p role="alert" className="px-2 text-xs text-destructive">{t("Elenco non disponibile.")}</p>
            : (chiuse.data ?? []).length === 0 ? <p className="px-2 text-xs text-muted-foreground">{t("Nessuna chiusa, per ora.")}</p>
            : <div className="mt-1 divide-y rounded-xl border">
                {(chiuse.data ?? []).map((c) => (
                  <div key={`${c.movimento}-${c.riconciliazione ?? "senza"}`} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                    <span className="w-20 shrink-0 tabular-nums text-muted-foreground">
                      {c.data ? formatDateIt(c.data) : "—"}
                    </span>
                    <span className="shrink-0 tabular-nums font-medium">{formatCurrency(c.importo)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate">{c.esito ?? ""}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {c.chi_nome
                          ? t("chiuso da {chi}{quando}", {
                              chi: c.chi_nome,
                              quando: c.quando ? ` · ${formatDateIt(c.quando.slice(0, 10))}` : "",
                            })
                          : t("chiuso dal sistema{quando}", { quando: c.quando ? ` · ${formatDateIt(c.quando.slice(0, 10))}` : "" })}
                      </p>
                    </div>
                    {c.ritorno === "riapri" ? (
                      <Button size="sm" variant="ghost" className="h-6 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px]"
                        disabled={riapri.isPending} onClick={() => riapri.mutate(c.movimento)}>
                        <Undo2 aria-hidden="true" className="mr-1 h-3 w-3" />{t("Disfa")}
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" className="h-6 max-md:h-11 max-md:min-w-11 max-md:text-sm shrink-0 px-2 text-[11px]"
                        onClick={() => setDettaglioDi(c.movimento)}>
                        {t("Scollega")}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
          )}
        </div>
      </CardContent>

      {costoDi && (
        <Dialog open onOpenChange={(v) => { if (!v) setCostoDi(null); }}>
          <DialogContent struttura="contenuta" className="max-w-xl">
            <DialogHeader>
              <DialogTitle>{t("Questa uscita non ha una fattura")}</DialogTitle>
              <DialogDescription>
                {t("{data} · {importo}{fornitore}", {
                  data: costoDi.data ? formatDateIt(costoDi.data) : "—",
                  importo: formatCurrency(costoDi.importo),
                  fornitore: costoDi.fornitore ? ` · ${costoDi.fornitore}` : "",
                })}
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <MovimentoSenzaFattura key={costoDi.id} esito={costoDi}
                tx={{
                  id: costoDi.id,
                  amount: -Math.abs(costoDi.importo),
                  category: costoDi.categoria,
                  description: costoDi.causale,
                  transaction_type: "debit",
                }}
                companyId={companyId}
                fornitoreId={costoDi.fornitore_id}
                onFatto={() => { setCostoDi(null); aggiorna(); }}
              />
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}

      {gruppoAperto && (
        <ChiudiGruppoDialog
          gruppo={gruppoAperto}
          onClose={() => setGruppoDi(null)}
          onFatto={() => { setGruppoDi(null); aggiorna(); }}
        />
      )}

      {distintaDi && (
        <DistintaRibaDialog companyId={companyId} movimentoId={distintaDi}
          onClose={() => { setDistintaDi(null); aggiorna(); }} />
      )}

      {dettaglioDi && (
        <BankMovementDetail company={companyId} id={dettaglioDi}
          onClose={() => { setDettaglioDi(null); aggiorna(); }} />
      )}

      {emailDi && <ChiediFatturaDialog riga={emailDi} onClose={() => setEmailDi(null)} />}
    </Card>
  );
}

/**
 * Chiudere un ricorrente in blocco: una categoria sola per tutti i movimenti
 * del gruppo, e ognuno diventa la sua riga. Si va avanti anche se uno non passa
 * (uno dei movimenti può essere stato abbinato nel frattempo da qualcun altro):
 * alla fine si dice quanti sono andati e quanti no, invece di fermarsi al primo.
 */
function ChiudiGruppoDialog({ gruppo, onClose, onFatto }: {
  gruppo: { etichetta: string; importo: number; totale: number; righe: UscitaSenzaDocumento[] };
  onClose: () => void;
  onFatto: () => void;
}) {
  const t = useT();
  const [voce, setVoce] = useState<VoceSenzaFattura | null>(null);
  const voci = vociSenzaFattura(true);

  const chiudi = useMutation({
    mutationFn: async () => {
      if (!voce) return { fatti: 0, falliti: [] as string[] };
      let fatti = 0;
      const falliti: string[] = [];
      for (const r of gruppo.righe) {
        const { error } = await db.rpc("chiudi_movimento_senza_fattura", {
            p_transazione: r.id,
            p_tipo: voce.tipo,
            p_categoria: voce.categoria,
            p_descrizione: voce.tipo === "spesa" ? `${voce.etichetta} · ${gruppo.etichetta}`.slice(0, 200) : null,
            p_categoria_costo: voce.categoriaCosto,
            p_riferimento: null,
            p_commessa: null,
            p_mezzo: null,
            // Tutti i movimenti di un gruppo sono dello stesso fornitore, quando lo si conosce.
            p_fornitore: r.fornitore_id,
          });
        if (error) falliti.push(error.message ?? r.id);
        else fatti += 1;
      }
      return { fatti, falliti };
    },
    onSuccess: ({ fatti, falliti }) => {
      if (fatti > 0) toast.success(t("{n} movimenti chiusi", { n: String(fatti) }));
      if (falliti.length > 0) {
        toast.error(t("{n} non si sono chiusi", { n: String(falliti.length) }), {
          description: falliti[0], duration: 12_000,
        });
      }
      if (fatti > 0) onFatto(); else onClose();
    },
    onError: (e: Error) => toast.error(e.message || t("Gruppo non chiuso")),
  });

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent struttura="contenuta" className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Chiudi insieme {n} movimenti identici", { n: String(gruppo.righe.length) })}</DialogTitle>
          <DialogDescription>
            {t("{etichetta} · {quanti} × {importo} = {totale}. Stesso importo, stessa causale: una decisione sola.", {
              etichetta: gruppo.etichetta || t("senza nome"),
              quanti: String(gruppo.righe.length),
              importo: formatCurrency(gruppo.importo),
              totale: formatCurrency(gruppo.totale),
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="max-h-32 space-y-0.5 overflow-y-auto rounded-lg border bg-muted/30 p-2 text-xs">
            {gruppo.righe.map((r) => (
              <p key={r.id} className="truncate">
                <span className="tabular-nums text-muted-foreground">{r.data ? formatDateIt(r.data) : "—"}</span>{" "}
                {r.causale ?? ""}
              </p>
            ))}
          </div>
          <div className="space-y-1">
            <p className="text-xs font-medium">{t("Di cosa si tratta")}</p>
            <div className="flex flex-wrap gap-1.5">
              {voci.map((v) => (
                <button key={v.etichetta} type="button" aria-pressed={voce?.etichetta === v.etichetta}
                  onClick={() => setVoce(v)}
                  className={cn("rounded-full border px-2.5 py-1 max-md:min-h-11 max-md:px-4 max-md:text-sm text-xs transition-colors hover:bg-accent/50",
                    voce?.etichetta === v.etichetta && "border-primary bg-primary/10 font-medium text-primary")}>
                  {v.etichetta}
                </button>
              ))}
            </div>
          </div>
          {voce && (
            <p className="text-xs text-muted-foreground">
              {voce.tipo === "spesa"
                ? t("Ognuno diventa un costo senza fattura, già pagato dal suo movimento. Non entrano nel registro IVA.")
                : t("I movimenti si chiudono con questa categoria. Non creano costi: non li contano due volte.")}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button size="sm" variant="ghost" onClick={onClose}>{t("Annulla")}</Button>
          <Button size="sm" disabled={!voce || chiudi.isPending} onClick={() => chiudi.mutate()}>
            {chiudi.isPending && <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />}
            {t("Chiudi tutti e {n}", { n: String(gruppo.righe.length) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
