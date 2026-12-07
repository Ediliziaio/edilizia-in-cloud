/**
 * Il registro delle distinte Ri.Ba. (07/12/2026).
 *
 * «Se un'azienda vuole vedere le Ri.Ba. che sono state pagate, con i riferimenti,
 * come fa?» — prima di oggi: non poteva. Lo scadenzario dà le righe, «RiBa ai
 * fornitori» esclude le pagate di proposito, «Distinte da abbinare» scompare
 * quando la coda è vuota, e il banco di lavoro si apre un movimento per volta.
 *
 * Qui la riga è l'ADDEBITO DELLA BANCA, abbinato o no. Aperta, mostra i suoi
 * effetti con fornitore, fattura e commessa, i documenti caricati e le correzioni
 * fatte — ed è esportabile, perché è il foglio da dare al commercialista o da
 * allegare quando un fornitore chiede conto di un pagamento.
 *
 * Le distinte a cui non corrisponde NIENTE stanno in cima e sono marcate: sono
 * quelle che nessuno sa spiegare, cioè le uniche che chiedono una decisione.
 */
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Download, FileText, Landmark, Loader2, ScrollText, Undo2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { DistintaConfronto } from "./DistintaConfronto";
import { DistinteFornitori } from "./DistinteFornitori";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  csvDistinta, etichettaStato, nomeFileDistinta, nomeStrumento, percentualeScarto, periodi,
  scartoGrave, senzaSpiegazione, sommaRighe, tonoRiga, vociRiepilogo,
  type DettaglioDistinta, type Registro, type StatoDistinta,
} from "@/lib/finance/registroDistinte";

// Le due funzioni sono del 07/12/2026 e nei tipi generati non ci sono: su questo
// progetto i tipi non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Le etichette dei periodi scritte per esteso: una frase dentro una variabile non
 *  la vede il controllo delle traduzioni, e resterebbe in italiano per tutti. */
const ETICHETTA_PERIODO = (t: (s: string) => string, chiave: string, ripiego: string) =>
  chiave === "mese" ? t("Questo mese")
  : chiave === "scorso" ? t("Mese scorso")
  : chiave === "trimestre" ? t("Ultimi 3 mesi")
  : chiave === "anno" ? t("Tutto l'anno")
  : ripiego;

/** Le famiglie e le azioni arrivano dal classificatore come chiavi: qui si leggono.
 *  Scritte a una a una, e non in una mappa, perché il controllo delle traduzioni
 *  vede le frasi solo dove stanno in chiaro dentro una chiamata a t(). */
const NOME_CORREZIONE = (t: (s: string) => string, chiave: string | null | undefined): string => {
  switch (chiave) {
    case "rata_non_spezzata": return t("rata da spezzare");
    case "metodo_sbagliato": return t("metodo di pagamento sbagliato");
    case "data_spostata": return t("scadenza spostata");
    case "fattura_mancante": return t("fattura che non abbiamo");
    case "fuori_distinta": return t("rata fuori distinta");
    case "sconto_o_arrotondamento": return t("sconto o arrotondamento");
    case "importo_e_fornitore": return t("importo e fornitore");
    case "spezza": return t("spezzata in più rate");
    case "scrivi_netto": return t("importo riscritto al netto");
    case "correggi_metodo": return t("metodo corretto");
    case "sposta_scadenza": return t("scadenza spostata");
    case "accetta_senza_modifica": return t("accettata così com'è");
    default: return (chiave ?? "").replace(/_/g, " ");
  }
};

const TONO = {
  grave: "text-destructive dark:text-red-400",
  attesa: "text-amber-700 dark:text-amber-400",
  quieto: "text-muted-foreground",
} as const;

/** La pastiglia dello stato: un fondo tenue, perché la colonna si scorra con l'occhio. */
const PASTIGLIA = {
  grave: "bg-destructive/10 text-destructive dark:bg-red-500/10 dark:text-red-400",
  attesa: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  quieto: "bg-muted text-muted-foreground",
} as const;

export function RegistroDistinte({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const periodiPronti = useMemo(() => periodi(), []);
  const [periodo, setPeriodo] = useState("trimestre");
  const [stato, setStato] = useState<StatoDistinta | "tutti">("tutti");
  const [strumento, setStrumento] = useState<"tutti" | "riba" | "rid">("tutti");
  const [soloSenzaRate, setSoloSenzaRate] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [apertaId, setApertaId] = useState<string | null>(() => searchParams.get("distinta"));
  const [lavora, setLavora] = useState<string | null>(null);
  /* Due modi di leggere gli stessi soldi: per addebito (la banca) o per
     fornitore (il telefono). Non due pagine: gli stessi filtri, lo stesso
     periodo, un interruttore. */
  const [vista, setVista] = useState<"distinte" | "fornitori">("distinte");

  /**
   * Quale distinta si sta guardando sta nell'indirizzo. Non è un vezzo: il
   * canarino avvisa già «la distinta del 30/11 non quadra», e quell'avviso deve
   * poter portare qui con un clic; e «guarda questa» a un collega dev'essere un
   * link, non una spiegazione. `replace` perché il pannello non è un passo
   * della cronologia.
   */
  const apri = useCallback((id: string | null) => {
    setApertaId(id);
    setSearchParams((p) => {
      const n = new URLSearchParams(p);
      if (id) n.set("distinta", id);
      else n.delete("distinta");
      return n;
    }, { replace: true });
  }, [setSearchParams]);

  const scelto = periodiPronti.find((p) => p.chiave === periodo) ?? periodiPronti[2];

  const registro = useQuery<Registro>({
    queryKey: ["distinte-registro", companyId, scelto.dal, scelto.al, stato, strumento],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_registro", {
        p_company_id: companyId,
        p_dal: scelto.dal,
        p_al: scelto.al,
        p_stato: stato === "tutti" ? null : stato,
        p_strumento: strumento === "tutti" ? null : strumento,
      });
      if (error) throw new Error(error.message);
      return data as Registro;
    },
  });

  const dettaglio = useQuery<DettaglioDistinta>({
    queryKey: ["distinta-dettaglio", apertaId],
    enabled: !!apertaId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_dettaglio_registro", { p_movimento: apertaId });
      if (error) throw new Error(error.message);
      return data as DettaglioDistinta;
    },
  });

  /* Disfare è la metà che rende sicuro il correggere: senza, nessuno clicca.
     Il database rifiuta se intanto la rata è stata pagata, e lo dice. */
  const disfa = useMutation({
    mutationFn: async (correzioneId: string) => {
      const { data, error } = await db.rpc("distinta_correzione_disfa", { p_correzione: correzioneId });
      if (error) throw new Error(error.message);
      return data as { disfatta?: boolean };
    },
    onSuccess: (r) => {
      toast.success(r?.disfatta === false
        ? t("Questa correzione era già disfatta.")
        : t("Disfatta: le rate sono tornate come stavano."));
      void dettaglio.refetch();
      void registro.refetch();
    },
    onError: (e: Error) => toast.error(e.message || t("Non si è potuto disfare")),
  });

  const tutte = registro.data?.righe ?? [];
  const righe = soloSenzaRate ? tutte.filter(senzaSpiegazione) : tutte;
  const totali = registro.data?.totali;
  const voci = vociRiepilogo(totali);
  /* Con un indirizzo si può arrivare a una distinta che sta fuori dal periodo
     scelto: allora la riga non è in elenco, e la testa la dà il dettaglio, che
     la prende dallo stesso registro. */
  const testa = dettaglio.data?.testa ?? tutte.find((r) => r.movimento_id === apertaId) ?? null;
  const somma = useMemo(() => (soloSenzaRate ? sommaRighe(righe) : null), [soloSenzaRate, righe]);

  /**
   * Le pastiglie del riepilogo filtrano: dire «9 senza nessuna Ri.Ba.» e lasciare
   * all'utente il compito di ritrovarle in elenco è il modo di non farle guardare
   * a nessuno. Un secondo clic le spegne.
   */
  function accendiFiltro(chiave: string) {
    if (chiave === "senza_rate") {
      setSoloSenzaRate((v) => !v);
      return;
    }
    setSoloSenzaRate(false);
    setStato((v) => (v === chiave ? "tutti" : (chiave as StatoDistinta)));
  }

  function esporta() {
    const d = dettaglio.data;
    if (!d?.trovata) return;
    const blob = new Blob(["﻿" + csvDistinta(d)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nomeFileDistinta(d);
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (registro.data && registro.data.permesso === false) {
    return <p className="p-6 text-sm text-muted-foreground">{t("Le distinte le vede chi ha il permesso sui costi.")}</p>;
  }

  return (
    <Card className="rounded-2xl">
      <CardHeader className="gap-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText aria-hidden="true" className="h-4 w-4" />
            {t("Distinte Ri.Ba. e RID")}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5">
              {(["distinte", "fornitori"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={vista === v}
                  onClick={() => setVista(v)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs transition-colors",
                    vista === v ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v === "distinte" ? t("Per distinta") : t("Per fornitore")}
                </button>
              ))}
            </div>
            <Select value={periodo} onValueChange={setPeriodo}>
              <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {periodiPronti.map((p) => <SelectItem key={p.chiave} value={p.chiave}>{ETICHETTA_PERIODO(t, p.chiave, p.etichetta)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={strumento} onValueChange={(v) => setStrumento(v as typeof strumento)}>
              <SelectTrigger className="h-8 w-[110px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Ri.Ba. e RID")}</SelectItem>
                <SelectItem value="riba">{t("Solo Ri.Ba.")}</SelectItem>
                <SelectItem value="rid">{t("Solo RID")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={stato} onValueChange={(v) => setStato(v as typeof stato)}>
              <SelectTrigger className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti gli stati")}</SelectItem>
                <SelectItem value="con_scarto">{t("Non quadrano")}</SelectItem>
                <SelectItem value="da_abbinare">{t("Da abbinare")}</SelectItem>
                <SelectItem value="abbinata">{t("Abbinate")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {totali && (
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <p className="text-2xl font-semibold leading-none tabular-nums">{formatCurrency(totali.addebitato)}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t("addebitati dalla banca in {n} distinte", { n: totali.distinte })}
                {scartoGrave(totali.scarto) && (
                  <> · <span className="tabular-nums">{t("scarto")} {formatCurrency(totali.scarto)}</span></>
                )}
              </p>
            </div>
            {vista === "distinte" && voci.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {voci.map((v) => {
                  const acceso = v.chiave === "senza_rate" ? soloSenzaRate : stato === v.chiave;
                  return (
                    <button
                      key={v.chiave}
                      type="button"
                      aria-pressed={acceso}
                      onClick={() => accendiFiltro(v.chiave)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs transition-colors",
                        PASTIGLIA[v.tono],
                        acceso ? "ring-1 ring-current" : "opacity-80 hover:opacity-100",
                      )}
                    >
                      {t(v.testo)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        {vista === "fornitori" ? (
          <DistinteFornitori
            companyId={companyId}
            dal={scelto.dal}
            al={scelto.al}
            strumento={strumento}
            /* Dal fornitore si torna nel registro, sulla sua distinta: è il
               giro che chiude la domanda del telefono. */
            onApriDistinta={(movimentoId) => { setVista("distinte"); apri(movimentoId); }}
          />
        ) : registro.isLoading ? <Skeleton className="h-40 rounded-xl" />
          : registro.isError ? (
            <p role="alert" className="py-6 text-sm text-destructive">
              {t("Non riesco a leggere le distinte.")}{" "}
              <Button variant="link" size="sm" onClick={() => void registro.refetch()}>{t("Riprova")}</Button>
            </p>
          ) : righe.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {soloSenzaRate || stato !== "tutti"
                ? t("Nessuna distinta con questo filtro.")
                : t("Nessuna distinta in questo periodo.")}
            </p>
          ) : (
            <>
              {/* Sul telefono la tabella porterebbe fuori schermo proprio le due
                  colonne per cui si apre questa pagina — lo scarto e lo stato —
                  e si vedrebbero solo data e importo. Quindi: una riga alta, con
                  tutto dentro. */}
              <ul className="md:hidden">
                {righe.map((r) => {
                  const tono = tonoRiga(r);
                  const pct = percentualeScarto(r);
                  return (
                    <li key={r.movimento_id}>
                      <button
                        type="button"
                        onClick={() => apri(r.movimento_id)}
                        className="flex w-full items-start justify-between gap-3 border-b py-3 text-left last:border-0"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">
                            {formatDateIt(r.data)}
                            <span className="ml-2 text-xs font-normal text-muted-foreground">{nomeStrumento(r.strumento)}</span>
                          </span>
                          <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs", PASTIGLIA[tono])}>
                            {senzaSpiegazione(r) ? t("Nessuna Ri.Ba. nostra") : t(etichettaStato(r.stato))}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-semibold tabular-nums">{formatCurrency(r.importo_banca)}</span>
                          {/* Su una distinta senza nessuna Ri.Ba. nostra lo dice già la
                              pastiglia, e lo scarto è l'intero addebito: ripeterlo due
                              volte non aggiunge niente. */}
                          {!senzaSpiegazione(r) && (
                            <>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {t("nostre {importo} ({n})", { importo: formatCurrency(r.importo_nostro), n: r.riba_nostre })}
                              </span>
                              {scartoGrave(r.scarto) && (
                                <span className={cn("mt-0.5 block text-xs font-semibold tabular-nums", TONO[tono])}>
                                  {t("scarto")} {formatCurrency(Number(r.scarto))}{pct ? ` ${pct}` : ""}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="hidden overflow-x-auto md:block">
              <table className="w-full whitespace-nowrap text-left text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:py-2.5 [&_th]:py-2">
                <thead className="border-b text-xs font-normal text-muted-foreground">
                  <tr>
                    <th>{t("Ritirata il")}</th>
                    <th className="text-right">{t("Addebitato")}</th>
                    <th className="text-right">{t("Nostre Ri.Ba.")}</th>
                    <th className="text-right">{t("Scarto")}</th>
                    <th>{t("Stato")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {righe.map((r) => {
                    const tono = tonoRiga(r);
                    const pct = percentualeScarto(r);
                    return (
                      <tr
                        key={r.movimento_id}
                        onClick={() => apri(r.movimento_id)}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/50"
                      >
                        <td>
                          <span className="font-medium">{formatDateIt(r.data)}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{nomeStrumento(r.strumento)}</span>
                        </td>
                        <td className="text-right font-semibold tabular-nums">{formatCurrency(r.importo_banca)}</td>
                        <td className="text-right tabular-nums">
                          {senzaSpiegazione(r)
                            ? <span className="text-muted-foreground">{t("nessuna")}</span>
                            : <>{formatCurrency(r.importo_nostro)} <span className="text-xs text-muted-foreground">({r.riba_nostre})</span></>}
                        </td>
                        <td className={cn("text-right tabular-nums", scartoGrave(r.scarto) ? cn("font-semibold", TONO[tono]) : "text-muted-foreground")}>
                          {r.scarto == null ? "—" : formatCurrency(r.scarto)}
                          {pct && <span className="ml-1 text-xs font-normal">{pct}</span>}
                        </td>
                        <td>
                          <span className={cn("rounded-full px-2 py-0.5 text-xs", PASTIGLIA[tono])}>
                            {senzaSpiegazione(r) ? t("Nessuna Ri.Ba. nostra") : t(etichettaStato(r.stato))}
                          </span>
                        </td>
                        {/* Il clic sulla riga è la comodità; questo è il modo di aprirla
                            da tastiera, che una riga con onClick da sola non dà. */}
                        <td className="w-8 text-right">
                          <button
                            type="button"
                            aria-label={t("Apri la distinta del {data}", { data: formatDateIt(r.data) })}
                            onClick={(e) => { e.stopPropagation(); apri(r.movimento_id); }}
                            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronRight aria-hidden="true" className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {righe.length > 1 && (somma ?? totali) && (
                  <tfoot className="border-t text-xs text-muted-foreground">
                    <tr>
                      <td>{somma ? t("Totale di queste righe") : t("Totale del periodo")}</td>
                      <td className="text-right font-semibold tabular-nums text-foreground">{formatCurrency((somma ?? totali!).addebitato)}</td>
                      <td className="text-right tabular-nums">{formatCurrency((somma ?? totali!).nostro)}</td>
                      <td className={cn("text-right tabular-nums", scartoGrave((somma ?? totali!).scarto) && "font-semibold")}>
                        {formatCurrency((somma ?? totali!).scarto)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                )}
              </table>
              </div>
            </>
          )}
      </CardContent>

      {/* Una finestra al centro, non un pannello che entra da destra: è la
          stessa forma del banco di lavoro, così la distinta si apre sempre
          allo stesso modo, e ci sta dentro il confronto per intero. */}
      <Dialog open={!!apertaId && !lavora} onOpenChange={(v) => !v && !lavora && apri(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 space-y-2 border-b px-4 py-3 pr-10">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Landmark aria-hidden="true" className="h-4 w-4" />
              {t("Distinta del {data}", { data: testa ? formatDateIt(testa.data) : "" })}
              {testa && <span className="text-xs font-normal text-muted-foreground">{nomeStrumento(testa.strumento)}</span>}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("Gli effetti di questa distinta, i documenti e le correzioni.")}
            </DialogDescription>
            {/* Tre colonne non reggono tre importi a sei cifre su un telefono, e un
                importo troncato non è un importo: sotto i 640 px si impilano. */}
            {testa && (
              <div className="grid gap-2 text-left sm:grid-cols-3 sm:gap-3">
                {[
                  { k: "banca", e: t("Addebitato dalla banca"), v: formatCurrency(testa.importo_banca), c: "" },
                  { k: "nostro", e: t("Nelle nostre Ri.Ba."), v: formatCurrency(testa.importo_nostro), c: "" },
                  { k: "scarto", e: t("Scarto"), v: formatCurrency(Number(testa.scarto ?? 0)),
                    c: scartoGrave(testa.scarto) ? TONO[tonoRiga(testa)] : "text-muted-foreground" },
                ].map((x) => (
                  <div key={x.k} className="flex items-baseline justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-1.5 sm:block sm:py-2">
                    <p className="text-[11px] text-muted-foreground">{x.e}</p>
                    <p className={cn("font-semibold tabular-nums sm:mt-0.5", x.c)}>{x.v}</p>
                  </div>
                ))}
              </div>
            )}
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {dettaglio.isLoading ? <Skeleton className="h-60 rounded-xl" />
              : !dettaglio.data?.trovata ? (
                <p className="text-sm text-muted-foreground">
                  {t(dettaglio.data?.motivo ?? "Distinta non disponibile.")}
                </p>
              ) : (
                <div className="space-y-5">
                  {/* Il confronto, cioè le associazioni: cosa torna, cosa ha un
                      nome e cosa aspetta una persona. Il classificatore lo sa
                      dal 01/12; fino a oggi non lo chiedeva nessuno. */}
                  {apertaId && (
                    <DistintaConfronto
                      movimentoId={apertaId}
                      onCambiato={() => { void registro.refetch(); void dettaglio.refetch(); }}
                    />
                  )}

                  {dettaglio.data.documenti.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold">{t("Documenti caricati")}</p>
                      {dettaglio.data.documenti.map((d) => (
                        <p key={d.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                          <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{d.nome_file}</span>
                          <span className="shrink-0">· {t("{n} effetti", { n: d.effetti })}</span>
                          {d.importo_totale != null && <span className="shrink-0">· {formatCurrency(d.importo_totale)}</span>}
                          {d.via_lettura === "testo" && <span className="shrink-0">· {t("letto dal testo")}</span>}
                          {d.via_lettura === "vista" && <span className="shrink-0">· {t("letto dall'immagine")}</span>}
                        </p>
                      ))}
                    </div>
                  )}

                  {dettaglio.data.correzioni.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold">{t("Correzioni fatte")}</p>
                      {dettaglio.data.correzioni.map((k) => (
                        <div key={k.id} className="flex items-start justify-between gap-3">
                          <p className={cn("text-xs text-muted-foreground", k.disfatta_il && "line-through")}>
                            {formatDateIt(k.fatta_il)} · {NOME_CORREZIONE(t, k.famiglia)} → {NOME_CORREZIONE(t, k.azione)}
                            {k.importo != null && ` · ${formatCurrency(k.importo)}`}
                            {k.nota ? ` — ${k.nota}` : ""}
                          </p>
                          {/* Una correzione sbagliata si disfa: le rate tornano
                              come stavano, e il database rifiuta se intanto
                              qualcuno ha pagato. */}
                          {!k.disfatta_il && (
                            <Button
                              variant="ghost" size="sm"
                              className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                              disabled={disfa.isPending}
                              onClick={() => disfa.mutate(k.id)}
                            >
                              <Undo2 aria-hidden="true" className="h-3 w-3" /> {t("Disfa")}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {dettaglio.isFetching && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" /> {t("Aggiorno…")}
                    </p>
                  )}
                </div>
              )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {testa ? t("Ritirata il {data}", { data: formatDateIt(testa.data) }) : ""}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={esporta}>
                <Download aria-hidden="true" className="h-3.5 w-3.5" /> {t("Esporta CSV")}
              </Button>
              {/* Senza questo la pagina è un vicolo cieco: si legge che a un
                  addebito non corrisponde niente e non si può fare niente. */}
              {companyId && apertaId && (
                <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => setLavora(apertaId)}>
                  <Wrench aria-hidden="true" className="h-3.5 w-3.5" /> {t("Lavora questa distinta")}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {companyId && lavora && (
        <DistintaRibaDialog
          companyId={companyId}
          movimentoId={lavora}
          /* Chiuso il banco di lavoro si torna alla distinta da cui si è partiti,
             coi numeri rifatti: `apertaId` non è mai stato spento, e nemmeno
             l'indirizzo. */
          onClose={() => { setLavora(null); void registro.refetch(); void dettaglio.refetch(); }}
        />
      )}
    </Card>
  );
}
