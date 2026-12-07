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
import { Download, FileText, Landmark, Loader2, ScrollText } from "lucide-react";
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
  csvDistinta, etichettaStato, nomeFileDistinta, periodi, scartoGrave, senzaSpiegazione, tonoStato,
  vociRiepilogo, type DettaglioDistinta, type Registro, type RigaDistinta, type StatoDistinta,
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

const TONO = {
  grave: "text-destructive",
  attesa: "text-amber-700 dark:text-amber-400",
  quieto: "text-muted-foreground",
} as const;

export function RegistroDistinte({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const periodiPronti = useMemo(() => periodi(), []);
  const [periodo, setPeriodo] = useState("trimestre");
  const [stato, setStato] = useState<StatoDistinta | "tutti">("tutti");
  const [strumento, setStrumento] = useState<"tutti" | "riba" | "rid">("tutti");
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

  const righe = registro.data?.righe ?? [];
  const totali = registro.data?.totali;
  const voci = vociRiepilogo(totali);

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
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
            <span className="text-muted-foreground">
              {t("{n} distinte", { n: totali.distinte })} ·{" "}
              <span className="font-semibold tabular-nums text-foreground">{formatCurrency(totali.addebitato)}</span>{" "}
              {t("addebitati dalla banca")}
            </span>
            {scartoGrave(totali.scarto) && (
              <span className={cn("font-semibold tabular-nums", TONO.grave)}>
                {t("scarto")} {formatCurrency(totali.scarto)}
              </span>
            )}
            {voci.map((v) => (
              <span key={v.chiave} className={cn("text-xs", TONO[v.tono])}>{t(v.testo)}</span>
            ))}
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
              {t("Nessuna distinta in questo periodo.")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:py-2 [&_th]:py-2">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    <th>{t("Ritirata il")}</th>
                    <th>{t("Strumento")}</th>
                    <th className="text-right">{t("Addebitato")}</th>
                    <th className="text-right">{t("Nostre Ri.Ba.")}</th>
                    <th className="text-right">{t("Scarto")}</th>
                    <th>{t("Stato")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {righe.map((r) => (
                    <tr key={r.movimento_id} className="border-b last:border-0 hover:bg-muted/40">
                      <td className="font-medium">{formatDateIt(r.data)}</td>
                      <td className="text-xs uppercase text-muted-foreground">{r.strumento}</td>
                      <td className="text-right font-semibold tabular-nums">{formatCurrency(r.importo_banca)}</td>
                      <td className="text-right tabular-nums">
                        {senzaSpiegazione(r)
                          ? <span className={TONO.grave}>{t("nessuna")}</span>
                          : <>{formatCurrency(r.importo_nostro)} <span className="text-xs text-muted-foreground">({r.riba_nostre})</span></>}
                      </td>
                      <td className={cn("text-right font-semibold tabular-nums", scartoGrave(r.scarto) && TONO.grave)}>
                        {r.scarto == null ? "—" : formatCurrency(r.scarto)}
                        {r.scarto_pct != null && scartoGrave(r.scarto) ? ` (${r.scarto_pct > 0 ? "+" : ""}${r.scarto_pct}%)` : ""}
                      </td>
                      <td className={cn("text-xs", TONO[tonoStato(r.stato)])}>
                        {senzaSpiegazione(r) ? t("Nessuna Ri.Ba. nostra") : t(etichettaStato(r.stato))}
                      </td>
                      <td className="text-right">
                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAperta(r)}>
                          {t("Apri")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
              <p className="text-sm text-muted-foreground">
                {t("La banca ha addebitato")} <span className="font-semibold text-foreground">{formatCurrency(aperta.importo_banca)}</span>
                {" · "}{t("a noi risultano")} <span className="font-semibold text-foreground">{formatCurrency(aperta.importo_nostro)}</span>
                {scartoGrave(aperta.scarto) && (
                  <> · <span className={cn("font-semibold", TONO.grave)}>{t("scarto")} {formatCurrency(Number(aperta.scarto))}</span></>
                )}
              </p>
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
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-left text-xs [&_td]:px-2.5 [&_th]:px-2.5 [&_td]:py-1.5 [&_th]:py-1.5">
                      <thead className="bg-muted/50 text-[11px]">
                        <tr>
                          <th>{t("Fornitore")}</th>
                          <th>{t("Fattura")}</th>
                          <th>{t("Commessa")}</th>
                          <th className="text-right">{t("Importo")}</th>
                          <th>{t("Stato")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dettaglio.data.effetti.map((e) => (
                          <tr key={e.rata_id} className="border-t">
                            <td className="max-w-[220px] truncate">{e.fornitore ?? "—"}</td>
                            <td>{e.fattura ?? "—"}{e.data_fattura ? <span className="ml-1 text-muted-foreground">{formatDateIt(e.data_fattura)}</span> : null}</td>
                            <td className="max-w-[180px] truncate text-muted-foreground">{e.commessa ?? "—"}</td>
                            <td className="text-right tabular-nums">{formatCurrency(e.importo)}</td>
                            <td className="text-muted-foreground">{e.stato === "pagata" ? t("pagata") : t("da pagare")}</td>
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
                        <span>· {t("{n} effetti", { n: d.effetti })}</span>
                        {d.importo_totale != null && <span>· {formatCurrency(d.importo_totale)}</span>}
                        {d.via_lettura && <span>· {d.via_lettura}</span>}
                      </p>
                    ))}
                  </div>
                )}

                {dettaglio.data.correzioni.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold">{t("Correzioni fatte")}</p>
                    {dettaglio.data.correzioni.map((k) => (
                      <p key={k.id} className={cn("text-xs text-muted-foreground", k.disfatta_il && "line-through")}>
                        {formatDateIt(k.fatta_il)} · {k.famiglia} · {k.azione}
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
