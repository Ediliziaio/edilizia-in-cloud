/**
 * Le distinte Ri.Ba. e gli addebiti RID che nessuno ha abbinato (30/11/2026).
 *
 * Una Ri.Ba. non la paghi tu: la banca la addebita da sola, in blocco. Finché
 * nessuno abbina quel blocco alle sue rate, le rate restano aperte nello
 * scadenzario anche quando i soldi sono usciti mesi prima — su Impresa Vulcano
 * quattro distinte per 386.663,68 € ferme, e un arretrato che risultava di 893
 * mila euro senza esserlo.
 *
 * Qui stanno in Tesoreria, accanto al saldo, perché è lì che si guarda
 * l'estratto conto. Ogni riga dice quanto ha preso la banca, quanto risulta a
 * noi e lo scarto: le righe a scarto zero si chiudono con un comando, le altre
 * si aprono per capire. Se non c'è niente da abbinare il riquadro non c'è.
 *
 * Una riga Ri.Ba. è la distinta di un giorno (il blocco che la banca ritira);
 * una riga RID è un singolo addebito, accoppiato alla sua rata per importo. Per
 * questo un giorno può avere una riga Ri.Ba. e quattro righe RID.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Landmark } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { scartoGrave, type RigaDistinta } from "@/lib/finance/quadraturaScadenzario";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// La funzione è del 30/11/2026 e in `types.ts` non c'è: su questo progetto i
// tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Quante righe si mostrano: le più recenti, che sono quelle che si ricordano. */
const QUANTE = 10;

export function DistinteDaAbbinareCard({ companyId }: { companyId: string }) {
  const t = useT();
  const [aperta, setAperta] = useState<string | null>(null);

  const { data: righe = [], isError, refetch } = useQuery<RigaDistinta[]>({
    queryKey: ["distinte-da-abbinare", companyId],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("riba_quadratura_distinte", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return ((data ?? []) as RigaDistinta[])
        .filter((r) => r.riga === "distinta" && !r.riconciliata)
        .sort((a, b) => String(b.data_distinta).localeCompare(String(a.data_distinta)));
    },
  });

  if (isError)
    return (
      <div role="alert" className="rounded-xl border p-4 text-sm xl:col-span-2">
        {t("Distinte della banca non disponibili.")}{" "}
        <button className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
      </div>
    );
  if (righe.length === 0) return null;

  const mostrate = righe.slice(0, QUANTE);
  const totale = righe.reduce((s, r) => s + Number(r.importo_banca ?? 0), 0);

  return (
    <Card className="rounded-2xl shadow-sm xl:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
          <Landmark className="h-4 w-4 text-primary" />
          {t("Distinte e addebiti da abbinare")}
          <Badge variant="secondary" className="text-xs">{righe.length}</Badge>
        </CardTitle>
        <span className="text-sm font-semibold tabular-nums">{formatCurrency(totale)}</span>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-[11px] text-muted-foreground">
          {t("La banca ha addebitato questi importi in blocco. Finché non sono abbinati, le rate restano aperte nello scadenzario anche se i soldi sono usciti.")}
        </p>
        <div className="divide-y rounded-xl border">
          {mostrate.map((r, i) => {
            const grave = scartoGrave(r.scarto);
            // Un giorno può avere più addebiti RID: la chiave è il movimento.
            return (
              <div key={r.movimento_id ?? `${r.strumento}-${r.data_distinta}-${i}`}
                className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-20 shrink-0 tabular-nums text-xs text-muted-foreground">
                  {r.data_distinta ? formatDateIt(r.data_distinta) : "—"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {r.strumento === "rid" ? t("Addebito RID") : t("Distinta Ri.Ba.")}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      {r.riba_nostre === 0
                      ? t("nessuna rata nostra")
                      : t("{n} rate a noi", { n: String(r.riba_nostre) })}
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {/* Senza nessuna rata accanto, l'unica cosa utile è sapere
                        CHE COSA la banca ha addebitato: le sue parole, quelle
                        che il titolare ha sull'estratto conto. */}
                    {r.riba_nostre === 0 && r.causale
                      ? r.causale
                      : t("banca {banca} · a noi {nostre}", {
                          banca: formatCurrency(r.importo_banca ?? 0),
                          nostre: formatCurrency(r.importo_nostro),
                        })}
                  </p>
                </div>
                <span className={cn("shrink-0 text-right tabular-nums text-xs font-semibold",
                  grave ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>
                  {grave ? (
                    <>
                      <AlertTriangle aria-hidden="true" className="mr-1 inline h-3 w-3" />
                      {formatCurrency(r.scarto ?? 0)}
                    </>
                  ) : (
                    t("quadra")
                  )}
                </span>
                {r.movimento_id ? (
                  <Button size="sm" variant={grave ? "outline" : "default"} className="h-7 shrink-0 text-xs"
                    onClick={() => setAperta(r.movimento_id!)}>
                    {grave ? t("Guarda") : t("Abbina")}
                  </Button>
                ) : (
                  // Due distinte Ri.Ba. nello stesso giorno: il confronto è sul
                  // totale della giornata e non si sa da quale movimento
                  // partire, quindi si abbina dalla riconciliazione. Per i RID
                  // non capita: ogni addebito è una riga sua.
                  <span className="w-[72px] shrink-0 text-right text-[11px] text-muted-foreground">
                    {t("più distinte")}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {righe.length > mostrate.length && (
          <p className="text-[11px] text-muted-foreground">
            {t("E altri {n}: nello scadenzario, nel confronto con la banca.", { n: String(righe.length - mostrate.length) })}
          </p>
        )}
      </CardContent>
      {aperta && (
        <DistintaRibaDialog companyId={companyId} movimentoId={aperta} onClose={() => setAperta(null)} />
      )}
    </Card>
  );
}
