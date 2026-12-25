/**
 * La distinta della banca chiude le sue Ri.Ba., in un comando (30/11/2026).
 *
 * Si parte dall'addebito: la banca ha ritirato 94.198,27 € il 2 novembre, e qui
 * ci sono le 55 Ri.Ba. che risultano per quella scadenza. Accanto all'addebito
 * c'è la somma delle rate scelte, e la differenza. Quando la differenza è zero
 * il comando si accende: segna pagate quelle rate, registra il pagamento e
 * abbina il movimento, tutto insieme.
 *
 * Quando non è zero NON si chiude niente. La proposta resta lì e si lascia
 * scegliere: si tolgono le righe che non c'entrano, o se ne aggiungono, finché
 * la somma torna. Indovinare quale rata manca sarebbe peggio di non fare nulla
 * — su Vulcano la distinta di agosto ha uno scarto di 19.087 €, e il motivo va
 * trovato, non coperto.
 *
 * La via di ritorno è nella stessa finestra: «Disfà l'abbinamento» riapre le
 * rate e rimette il movimento da abbinare. Chi e quando resta scritto nelle
 * righe di riconciliazione, che non si cancellano.
 *
 * 01/12/2026 — IL BANCO DI LAVORO. Sotto l'elenco si caricano i documenti: la
 * distinta che l'ufficio tiene in Excel, la contabile della banca, l'avviso di
 * insoluto (`DistintaDocumentiArea`). Appena c'è un documento l'elenco delle
 * rate lascia il posto al confronto effetto per effetto — nostro, loro, scarto
 * — e il comando di chiusura passa da `distinta_chiudi`, che pretende che non
 * resti niente da decidere e poi richiama `distinta_abbina`: la somma al
 * centesimo resta la regola, e le correzioni servono a farla tornare davvero.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Landmark, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import {
  differenza, giaCollegato, impedimento, rateDaMostrare, sceltePredefinite, sommaScelte,
  type PropostaDistinta,
} from "@/lib/finance/distintaRiba";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DistintaDocumentiArea } from "./DistintaDocumentiArea";

// Le tre funzioni sono del 30/11/2026 e in `types.ts` non ci sono: su questo
// progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function DistintaRibaDialog({
  companyId,
  movimentoId,
  onClose,
}: {
  companyId: string;
  movimentoId: string;
  onClose: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  // Di partenza sono scelte TUTTE le rate abbinabili, e si tiene solo quello
  // che la persona ha togliato: così la scelta non va ricalcolata quando la
  // proposta si ricarica, e la modifica umana resta quella che vince.
  const [togliate, setTogliate] = useState<Set<string>>(new Set());
  const [confermaDisfa, setConfermaDisfa] = useState(false);

  const proposta = useQuery<PropostaDistinta>({
    queryKey: ["distinta-proposta", movimentoId],
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_proposta", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as PropostaDistinta;
    },
    staleTime: 0,
  });
  const p = proposta.data;
  const collegato = giaCollegato(p);
  const rate = rateDaMostrare(p);

  // Quanti documenti ci sono su questo addebito: con almeno uno, l'elenco delle
  // rate diventa il confronto a tre colonne, che dice la stessa cosa e di più.
  const documenti = useQuery<number>({
    queryKey: ["distinta-documenti", movimentoId],
    queryFn: async () => {
      const { data, error } = await db
        .from("distinta_documenti").select("id")
        .eq("movimento_id", movimentoId).is("rimosso_il", null);
      if (error) throw new Error(error.message);
      return (data ?? []).length;
    },
    staleTime: 0,
  });
  const conDocumenti = (documenti.data ?? 0) > 0;

  const scelte = useMemo(
    () => new Set(sceltePredefinite(p).filter((id) => !togliate.has(id))),
    [p, togliate],
  );
  const somma = sommaScelte(p, scelte);
  const diff = differenza(p, scelte);
  const blocco = impedimento(p, scelte);

  const SPIEGAZIONE: Record<NonNullable<typeof blocco>, string> = {
    non_e_una_distinta: t("Questo movimento non è una distinta Ri.Ba. né un addebito RID."),
    gia_abbinata: t("Questo addebito è già abbinato per intero."),
    nessuna_scelta: t("Scegli le rate che la banca ha ritirato con questo addebito."),
    non_quadra: diff > 0
      ? t("Mancano {importo} per arrivare all'addebito: finché la somma non coincide al centesimo non si chiude niente.", { importo: formatCurrency(diff) })
      : t("Le rate scelte superano l'addebito di {importo}: togline qualcuna.", { importo: formatCurrency(-diff) }),
  };

  function aggiorna() {
    refreshFinancialQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["distinta-proposta", movimentoId] });
    void queryClient.invalidateQueries({ queryKey: ["distinta-documenti", movimentoId] });
    void queryClient.invalidateQueries({ queryKey: ["distinta-confronto", movimentoId] });
    void queryClient.invalidateQueries({ queryKey: ["riba-fornitori", companyId] });
    void queryClient.invalidateQueries({ queryKey: ["distinte-da-abbinare", companyId] });
    void queryClient.invalidateQueries({ queryKey: ["scadenzario", "quadratura", companyId] });
    void queryClient.invalidateQueries({ queryKey: ["scadenzario", "quadratura-distinte", companyId] });
  }

  const abbina = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("distinta_abbina", {
        p_movimento: movimentoId,
        p_rate: [...scelte],
      });
      if (error) throw new Error(error.message);
      return data as { rate: number; importo: number };
    },
    onSuccess: (r) => {
      toast.success(
        r.rate === 1
          ? t("Una rata chiusa e movimento abbinato")
          : t("{n} rate chiuse per {importo}, movimento abbinato", {
              n: String(r.rate ?? ""), importo: formatCurrency(r.importo),
            }),
      );
      aggiorna();
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || t("Abbinamento non riuscito")),
  });

  const disfa = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("distinta_disfa", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as { righe: number };
    },
    onSuccess: (r) => {
      toast.success(t("{n} righe scollegate: le rate sono di nuovo da pagare", { n: String(r.righe ?? "") }));
      setConfermaDisfa(false);
      aggiorna();
    },
    onError: (e: Error) => toast.error(e.message || t("Non si è potuto disfare l'abbinamento")),
  });

  const occupato = abbina.isPending || disfa.isPending;
  const strumento = p?.strumento === "rid" ? t("Addebito RID") : t("Distinta Ri.Ba.");

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !occupato) onClose(); }}>
      <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Landmark aria-hidden="true" className="h-4 w-4 text-primary" />
            {p?.data
              ? t("{strumento} del {data}", { strumento, data: formatDateIt(p.data) })
              : t("Addebito della banca")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("Le rate che la banca ha ritirato con questo addebito. Si chiudono tutte insieme solo quando la somma coincide al centesimo.")}
          </DialogDescription>
        </DialogHeader>

        {proposta.isLoading ? (
          <p className="p-4 text-sm">{t("Caricamento…")}</p>
        ) : proposta.isError ? (
          <p role="alert" className="p-4 text-sm text-destructive">
            {t("Proposta non disponibile.")}{" "}
            <Button variant="link" size="sm" onClick={() => void proposta.refetch()}>{t("Riprova")}</Button>
          </p>
        ) : !p?.strumento ? (
          <p className="p-4 text-sm">{SPIEGAZIONE.non_e_una_distinta}</p>
        ) : (
          <>
            {/* Con un documento il confronto qui sotto ha i suoi numeri: sopra resta solo
                quanto ha addebitato la banca, per non mostrare due differenze diverse. */}
            {conDocumenti ? (
              <div className="flex shrink-0 items-baseline justify-between gap-2 border-b bg-card px-4 py-2">
                <span className="text-xs text-muted-foreground">{t("La banca ha addebitato")}</span>
                <span className="text-base font-semibold tabular-nums">{formatCurrency(p.importo_banca)}</span>
              </div>
            ) : (
            <div className="grid shrink-0 grid-cols-3 gap-px border-b bg-border text-center">
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">{collegato > 0 ? t("Resta da collegare") : t("La banca ha addebitato")}</p>
                <p className="text-base font-semibold tabular-nums">{formatCurrency(p.residuo)}</p>
              </div>
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">
                  {t("Rate scelte ({n})", { n: String(scelte.size) })}
                </p>
                <p className="text-base font-semibold tabular-nums">{formatCurrency(somma)}</p>
              </div>
              <div className="bg-card px-2 py-2">
                <p className="text-[11px] text-muted-foreground">{t("Differenza")}</p>
                <p className={cn("text-base font-semibold tabular-nums",
                  diff === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
                  {formatCurrency(diff)}
                </p>
              </div>
            </div>
            )}

            {collegato > 0 && (
              <p className="shrink-0 border-b bg-muted/20 px-4 py-1.5 text-[11px] text-muted-foreground">
                {t("La banca ha addebitato {totale}: {importo} sono già collegati e non vanno riscelti.", { totale: formatCurrency(p.importo_banca), importo: formatCurrency(collegato) })}
              </p>
            )}

            {p.altri_addebiti_quel_giorno > 0 && (
              <p className="flex shrink-0 items-start gap-1.5 border-b bg-orange-50/60 px-4 py-2 text-[11px] text-orange-900 dark:bg-orange-500/10 dark:text-orange-200">
                <AlertTriangle aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
                {t("Quel giorno la banca ha fatto altri {n} addebiti dello stesso tipo: le rate qui sotto sono di tutti, va scelto a mano quali appartengono a questo.", { n: String(p.altri_addebiti_quel_giorno) })}
              </p>
            )}

            {/* Il PDF della banca è il primo passo: senza documenti l'area è una barra in cima,
                con i documenti diventa il confronto e occupa il posto dell'elenco. */}
            <div className={conDocumenti ? "flex min-h-0 flex-1 flex-col" : "shrink-0"}>
              <DistintaDocumentiArea
                companyId={companyId}
                movimentoId={movimentoId}
                dataDistinta={p.data ?? null}
                onChiusa={onClose}
              />
            </div>

            {!conDocumenti && (
            <>
            <p className="shrink-0 border-b bg-muted/20 px-4 py-1.5 text-[11px] font-medium text-muted-foreground">
              {t("Oppure scegli a mano le rate che la banca ha ritirato")}
            </p>
            <div className="min-h-0 flex-1 divide-y overflow-y-auto">
              {rate.length === 0 && p.residuo > 0 && (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {collegato > 0
                    ? t("Nessuna rata libera per la parte che resta: manca una fattura, o è stata chiusa con un altro movimento.")
                    : t("Nessuna rata risulta per questa scadenza: è tutto da capire prima di abbinare.")}
                </p>
              )}
              {rate.map((r) => {
                const puo = r.via !== null && r.importo_proposto != null;
                const presa = scelte.has(r.rata_id);
                return (
                  <label
                    key={r.rata_id}
                    className={cn("flex cursor-pointer items-center gap-2.5 px-4 py-1.5 text-sm",
                      !puo && "cursor-default bg-muted/40")}
                  >
                    <Checkbox
                      checked={presa}
                      disabled={!puo || occupato}
                      aria-label={t("Scegli la rata di {fornitore}", { fornitore: r.fornitore ?? t("fornitore") })}
                      onCheckedChange={(v) =>
                        setTogliate((old) => {
                          const next = new Set(old);
                          if (v) next.delete(r.rata_id); else next.add(r.rata_id);
                          return next;
                        })}
                    />
                    <span className="w-[72px] shrink-0 tabular-nums text-xs text-muted-foreground">
                      {r.scadenza ? formatDateIt(r.scadenza) : "—"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.fornitore ?? t("Fornitore")}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {r.numero_fattura
                          ? t("Fattura {numero}", { numero: r.numero_fattura })
                          : t("Senza fattura")}
                        {r.numero_rata ? ` · ${t("rata {n}", { n: String(r.numero_rata) })}` : ""}
                        {r.motivo ? ` · ` : ""}
                        {r.motivo && (
                          <span className={puo ? "" : "text-destructive"}>{r.motivo}</span>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block font-medium">
                        {formatCurrency(r.importo_proposto ?? r.importo)}
                      </span>
                      {r.via === "prova" && (
                        <span className="block text-[11px] text-muted-foreground">{t("prova")}</span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            </>
            )}

            <div className="shrink-0 space-y-2 border-t bg-background px-4 py-3">
              {blocco && !conDocumenti && (
                <p className="text-xs text-muted-foreground">{SPIEGAZIONE[blocco]}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {!conDocumenti && (
                <Button
                  size="sm"
                  disabled={!!blocco || occupato}
                  onClick={() => abbina.mutate()}
                >
                  {t("Chiudi {n} rate e abbina il movimento", { n: String(scelte.size) })}
                </Button>
                )}
                {!conDocumenti && togliate.size > 0 && (
                  <Button size="sm" variant="ghost" disabled={occupato}
                    onClick={() => setTogliate(new Set())}>
                    {t("Riprendi tutte quelle possibili")}
                  </Button>
                )}
                <span className="ml-auto" />
                {!p.riconciliato ? null : confermaDisfa ? (
                  <>
                    <span className="text-xs text-muted-foreground">
                      {t("Riapri le rate e rimetti il movimento da abbinare?")}
                    </span>
                    <Button size="sm" variant="destructive" disabled={occupato}
                      onClick={() => disfa.mutate()}>
                      {t("Sì, disfà")}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={occupato}
                      onClick={() => setConfermaDisfa(false)}>
                      {t("Annulla")}
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="outline" className="gap-1.5" disabled={occupato}
                    onClick={() => setConfermaDisfa(true)}>
                    <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
                    {t("Disfà l'abbinamento")}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
