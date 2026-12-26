/** Dividi la fattura: si sceglie la fattura del mese, si vede se torna col file, e con un clic va sulle commesse. */
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDividiFatture } from "@/hooks/useFattureMezzi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { confrontaTotale, fattureProposte, fornitoreTipico, quoteFattura, statoDivisione, type FatturaMezzi } from "@/lib/mezzi/fatturaMovimenti";
import type { riepilogo, TipoMovimento } from "@/lib/mezzi/pedaggi";
import { formatData } from "@/types/mezzi";

export function DividiFatturaDialog({ tipo, conti, commesse, fatture, onClose }: {
  tipo: TipoMovimento; conti: ReturnType<typeof riepilogo>; commesse: Record<string, string>; fatture: FatturaMezzi[]; onClose: () => void;
}) {
  const t = useT();
  const dividi = useDividiFatture();
  const [scelte, setScelte] = useState(() => new Set(fattureProposte(fatture, tipo, conti.totale, conti.commesse)));
  const tipiche = fatture.filter((f) => fornitoreTipico(f.fornitore, tipo) || scelte.has(f.id));
  const [tutte, setTutte] = useState(tipiche.length === 0);
  const elenco = tutte ? fatture : tipiche;
  const prese = fatture.filter((f) => scelte.has(f.id));
  const confronto = confrontaTotale(conti.totale, prese);
  const lavori = prese.map((fattura) => { const quote = quoteFattura(conti.commesse, conti.totale, fattura.imponibile); return { fattura, quote, stato: statoDivisione(fattura, quote) }; });
  const daFare = lavori.filter((l) => l.stato !== "divisa" && l.quote.length > 0);
  const perCommessa = conti.commesse.map((c) => ({ ...c, quota: lavori.reduce((s, l) => s + (l.quote.find((q) => q.order_id === c.order_id)?.importo ?? 0), 0) }));
  const generali = lavori.reduce((s, l) => s + l.fattura.imponibile, 0) - perCommessa.reduce((s, c) => s + c.quota, 0);

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !dividi.isPending) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Dividi la fattura")}</DialogTitle>
          <DialogDescription>{t("Scegli la fattura di questo mese: il suo costo va sulle commesse come nel file.")}</DialogDescription>
        </DialogHeader>
        {elenco.length === 0 ? <p className="text-sm">{t("Nessuna fattura ricevuta in questo periodo.")}</p> : (
          <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border text-sm">
            {elenco.map((f) => (
              <li key={f.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                  <Checkbox checked={scelte.has(f.id)} disabled={f.suOrdine || dividi.isPending}
                    onCheckedChange={(v) => setScelte((s) => { const n = new Set(s); if (v === true) n.add(f.id); else n.delete(f.id); return n; })} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{f.fornitore}</span>
                    <span className="block truncate text-xs text-muted-foreground">{f.numero}{f.data && ` · ${formatData(f.data)}`}{f.suOrdine && ` · ${t("Collegata a un ordine")}`}</span></span>
                  <span className="tabular-nums">{formatCurrency(f.totale)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {!tutte && tipiche.length < fatture.length && <button type="button" className="tap-compact w-fit text-xs font-medium text-primary underline-offset-2 hover:underline" onClick={() => setTutte(true)}>{t("Mostra anche le altre fatture")}</button>}

        {prese.length > 0 && (
          <>
            <p role="status" className={confronto.torna ? "flex items-start gap-2 text-sm text-emerald-700 dark:text-emerald-400" : "flex items-start gap-2 rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:bg-orange-950/40 dark:text-orange-200"}>
              {confronto.torna ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
              <span>{confronto.torna ? t("I conti tornano: file e fattura sono uguali.")
                : confronto.differenza > 0 ? t("La fattura è più alta del file di {n}: può mancare un file, o esserci il canone.", { n: formatCurrency(confronto.differenza) })
                : t("Il file è più alto della fattura di {n}: può mancare una fattura.", { n: formatCurrency(-confronto.differenza) })}</span>
            </p>
            <dl className="space-y-1 text-sm">
              {perCommessa.filter((c) => c.quota > 0).map((c) => (
                <div key={c.order_id} className="flex justify-between gap-3"><dt className="min-w-0 truncate">{commesse[c.order_id] ?? t("Commessa non visibile")}</dt><dd className="tabular-nums">{formatCurrency(c.quota)}</dd></div>
              ))}
              {generali > 0.004 && <div className="flex justify-between gap-3 text-muted-foreground"><dt>{t("Spese generali")}</dt><dd className="tabular-nums">{formatCurrency(generali)}</dd></div>}
            </dl>
            <p className="text-xs text-muted-foreground">{t("Importi senza IVA. Il costo resta uno solo: quello della fattura.")}</p>
            {lavori.some((l) => l.stato === "diversa") && <p className="text-sm text-orange-800 dark:text-orange-300">{t("Questa fattura è già su altre commesse: la nuova divisione la sostituisce.")}</p>}
          </>
        )}
        {conti.daDecidere !== 0 && <p className="text-sm text-orange-800 dark:text-orange-300">{t("Prima decidi i {n} rimasti senza commessa.", { n: formatCurrency(conti.daDecidere) })}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={dividi.isPending} onClick={onClose}>{t("Chiudi")}</Button>
          <Button disabled={!daFare.length || conti.daDecidere !== 0 || dividi.isPending}
            onClick={() => dividi.mutate(daFare, { onSuccess: () => { toast.success(t("Fattura divisa sulle commesse")); onClose(); }, onError: (e) => toast.error(t("Divisione non completata"), { description: t(messaggioErrore(e)) }) })}>
            {dividi.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {prese.length > 0 && !daFare.length ? t("Già divisa") : confronto.torna || !prese.length ? t("Dividi") : t("Dividi lo stesso")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
