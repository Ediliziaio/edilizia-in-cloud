/**
 * Cosa resta da controllare nei mesi prima di quello aperto, mese per mese (28/12/2026): si apre dal numero «Mesi
 * precedenti». Le due colonne restano due controlli separati: ogni numero apre il suo elenco, su quel mese.
 */
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useArretratiPerMese } from "@/hooks/useArretratiControllo";
import { nomeMeseDocumenti } from "@/hooks/usePeriodoDocumenti";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export type SezioneControllo = "rapportini" | "rendiconti";

export function ArretratiPerMese({ companyId, primaDi, soloDi, conRendiconti, onMese, onTutti, onChiudi }: {
  companyId: string | null | undefined;
  primaDi: string;
  soloDi?: string | null;
  /** I rendiconti hanno i prezzi: senza il permesso la colonna non c'è. */
  conRendiconti: boolean;
  onMese: (sezione: SezioneControllo, mese: string) => void;
  /** Tutti insieme, nella scheda da cui si è aperto. */
  onTutti: () => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const { data, isLoading, isError, refetch } = useArretratiPerMese({ companyId, primaDi, soloDi, conRendiconti });
  const numero = (sezione: SezioneControllo, mese: string, n: number, nome: string) => (
    <td className="px-2 py-1 text-right">
      {n > 0
        ? <Button type="button" variant="link" size="sm" className="h-8 px-1 font-semibold tabular-nums text-blue-700" aria-label={`${nome}, ${nomeMeseDocumenti(mese)}: ${n}`} onClick={() => onMese(sezione, mese)}>{n.toLocaleString(intlCampo())}</Button>
        : <span className="px-1 text-slate-400">—</span>}
    </td>
  );
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle>{t("Da controllare nei mesi precedenti")}</DialogTitle>
          <DialogDescription>{t("Tocca un numero per aprire quel mese.")}</DialogDescription>
        </DialogHeader>
        {isLoading ? <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("Caricamento…")}</p>
          : isError ? <p role="alert" className="text-sm text-red-700">{t("Non riesco a contarli.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button></p>
          : (
            <table className="w-full text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr><th scope="col" className="py-1.5 text-left font-medium">{t("Mese")}</th><th scope="col" className="px-2 text-right font-medium">{t("Rapportini")}</th>
                  {conRendiconti && <th scope="col" className="px-2 text-right font-medium">{t("Rendiconti")}</th>}</tr>
              </thead>
              <tbody className="divide-y">
                {(data ?? []).map((m) => (
                  <tr key={m.mese}>
                    <th scope="row" className="py-1 text-left font-medium">{nomeMeseDocumenti(m.mese)}</th>
                    {numero("rapportini", m.mese, m.rapportini, t("Rapportini"))}
                    {conRendiconti && numero("rendiconti", m.mese, m.rendiconti, t("Rendiconti"))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        <Button type="button" variant="outline" className="w-full" onClick={onTutti}>{t("Aprili tutti insieme")}</Button>
      </DialogContent>
    </Dialog>
  );
}
