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
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Download, FileText, Landmark, Loader2, ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  csvDistinta, etichettaStato, nomeFileDistinta, nomeStrumento, percentualeScarto, periodi,
  scartoGrave, senzaSpiegazione, sommaRighe, tonoRiga, vociRiepilogo,
  type DettaglioDistinta, type Registro, type RigaDistinta, type StatoDistinta,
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
  const [aperta, setAperta] = useState<RigaDistinta | null>(null);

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
    queryKey: ["distinta-dettaglio", aperta?.movimento_id],
    enabled: !!aperta?.movimento_id,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_dettaglio_registro", { p_movimento: aperta?.movimento_id });
      if (error) throw new Error(error.message);
      return data as DettaglioDistinta;
    },
  });

  const tutte = registro.data?.righe ?? [];
  const righe = soloSenzaRate ? tutte.filter(senzaSpiegazione) : tutte;
  const totali = registro.data?.totali;
  const voci = vociRiepilogo(totali);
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
            {voci.length > 0 && (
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
        {registro.isLoading ? <Skeleton className="h-40 rounded-xl" />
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
                        onClick={() => setAperta(r)}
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
                        onClick={() => setAperta(r)}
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
                        <td className="w-8 text-right">
                          <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                          <span className="sr-only">{t("Apri la distinta")}</span>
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

      <Sheet open={!!aperta} onOpenChange={(v) => !v && setAperta(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader className="space-y-1">
            <SheetTitle className="flex items-center gap-2 text-base">
              <Landmark aria-hidden="true" className="h-4 w-4" />
              {t("Distinta del {data}", { data: aperta ? formatDateIt(aperta.data) : "" })}
            </SheetTitle>
            {aperta && (
              <div className="grid grid-cols-3 gap-3 pt-1 text-left">
                {[
                  { k: "banca", e: t("Addebitato dalla banca"), v: formatCurrency(aperta.importo_banca), c: "" },
                  { k: "nostro", e: t("Nelle nostre Ri.Ba."), v: formatCurrency(aperta.importo_nostro), c: "" },
                  { k: "scarto", e: t("Scarto"), v: formatCurrency(Number(aperta.scarto ?? 0)),
                    c: scartoGrave(aperta.scarto) ? TONO[tonoRiga(aperta)] : "text-muted-foreground" },
                ].map((x) => (
                  <div key={x.k} className="rounded-lg border bg-muted/30 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">{x.e}</p>
                    <p className={cn("mt-0.5 font-semibold tabular-nums", x.c)}>{x.v}</p>
                  </div>
                ))}
              </div>
            )}
          </SheetHeader>

          {dettaglio.isLoading ? <Skeleton className="mt-4 h-60 rounded-xl" />
            : !dettaglio.data?.trovata ? (
              <p className="mt-6 text-sm text-muted-foreground">
                {t(dettaglio.data?.motivo ?? "Distinta non disponibile.")}
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">
                    {t("{n} effetti", { n: dettaglio.data.effetti.length })}
                  </p>
                  <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={esporta}>
                    <Download aria-hidden="true" className="h-3.5 w-3.5" /> {t("Esporta CSV")}
                  </Button>
                </div>

                {dettaglio.data.effetti.length === 0 ? (
                  <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                    {t("A questo addebito non corrisponde nessuna Ri.Ba. in piattaforma: va capito di cosa si tratta prima di chiuderlo.")}
                  </p>
                ) : (
                  <div className="rounded-lg border">
                    <table className="w-full table-fixed text-left text-xs [&_td]:px-2.5 [&_th]:px-2.5 [&_td]:py-2 [&_th]:py-1.5">
                      <thead className="bg-muted/50 text-[11px] font-normal text-muted-foreground">
                        <tr>
                          <th className="w-[32%]">{t("Fornitore")}</th>
                          <th className="w-[19%]">{t("Fattura")}</th>
                          <th className="w-[20%]">{t("Commessa")}</th>
                          <th className="w-[16%] text-right">{t("Importo")}</th>
                          <th className="w-[13%]" />
                        </tr>
                      </thead>
                      <tbody>
                        {dettaglio.data.effetti.map((e) => (
                          <tr key={e.rata_id} className="border-t align-top">
                            <td className="truncate font-medium" title={e.fornitore ?? undefined}>{e.fornitore ?? "—"}</td>
                            <td className="truncate">
                              {e.fattura ?? "—"}
                              {e.data_fattura && <span className="block text-[11px] text-muted-foreground">{formatDateIt(e.data_fattura)}</span>}
                            </td>
                            <td className="truncate text-muted-foreground" title={e.commessa ?? undefined}>{e.commessa ?? "—"}</td>
                            <td className="text-right tabular-nums">{formatCurrency(e.importo)}</td>
                            <td className="whitespace-nowrap text-right">
                              <span className={cn("rounded-full px-1.5 py-0.5 text-[10px]",
                                e.stato === "pagata" ? "bg-muted text-muted-foreground" : PASTIGLIA.attesa)}>
                                {e.stato === "pagata" ? t("pagata") : t("da pagare")}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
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
                      <p key={k.id} className={cn("text-xs text-muted-foreground", k.disfatta_il && "line-through")}>
                        {formatDateIt(k.fatta_il)} · {NOME_CORREZIONE(t, k.famiglia)} → {NOME_CORREZIONE(t, k.azione)}
                        {k.importo != null && ` · ${formatCurrency(k.importo)}`}
                        {k.nota ? ` — ${k.nota}` : ""}
                      </p>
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
        </SheetContent>
      </Sheet>
    </Card>
  );
}
