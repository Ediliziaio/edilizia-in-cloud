import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formattaMaggiorazione } from "@/lib/listino/maggiorazione";
import { numeroConSegno } from "@/lib/parseDecimalIT";
import type { AxisValue, MaggiorazioneTipo } from "@/types/articleFamily";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function BulkOpzioniDialog({ values, initialType, busy, onClose, onApply }: {
  values: AxisValue[]; initialType: "percentuale" | "fisso_pz"; busy: boolean;
  onClose: () => void;
  onApply: (tipo: MaggiorazioneTipo, vendita: number, acquisto?: number) => Promise<void>;
}) {
  const t = useT();
  const [tipo, setTipo] = useState<MaggiorazioneTipo>(initialType);
  const [vendita, setVendita] = useState("");
  const [acquisto, setAcquisto] = useState("");
  const sale = numeroConSegno(vendita);
  const cost = acquisto.trim() ? numeroConSegno(acquisto) : undefined;
  const cambioUnitaCosto = cost === undefined && values.some(v =>
    v.maggiorazione_tipo !== tipo && Number(v.maggiorazione_acquisto) !== 0);
  const valid = vendita.trim() && sale != null && Number.isFinite(sale) &&
    (cost === undefined || (cost != null && Number.isFinite(cost))) &&
    !cambioUnitaCosto && (tipo !== "percentuale" || (sale > -100 && (cost === undefined || (cost != null && cost > -100))));
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Modifica supplementi")}</DialogTitle>
        <DialogDescription>{t("Solo le {n} scelte selezionate di questo prodotto. Prezzi base e altri prodotti non cambiano.", { n: values.length })}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto">
        <p className="rounded-lg bg-muted p-3 text-sm max-h-24 overflow-y-auto">{values.map(v => v.label).join(" · ")}</p>
        <div>
          <label htmlFor="bulk-opzioni-tipo" className="block text-sm font-medium">{t("Come si applica")}</label>
          <Select disabled={busy} value={tipo} onValueChange={v => setTipo(v as MaggiorazioneTipo)}>
            <SelectTrigger id="bulk-opzioni-tipo" className="mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="percentuale">{t("Percentuale sul prezzo")}</SelectItem>
              <SelectItem value="fisso_pz">{t("Euro per pezzo")}</SelectItem>
              <SelectItem value="fisso_mq">{t("Euro per m²")}</SelectItem>
              <SelectItem value="fisso_ml">{t("Euro per metro lineare")}</SelectItem>
              <SelectItem value="fisso_mc">{t("Euro per m³")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="bulk-opzioni-vendita" className="text-sm font-medium">{t("Vendita")}</label>
            <CampoNumeroIT id="bulk-opzioni-vendita" leggi={numeroConSegno} disabled={busy} className="mt-1" testo={vendita} onTesto={setVendita} placeholder={t("Es. 10 oppure -8")} />
          </div>
          <div>
            <label htmlFor="bulk-opzioni-costo" className="text-sm font-medium">{t("Costo fornitore")}</label>
            <CampoNumeroIT id="bulk-opzioni-costo" leggi={numeroConSegno} disabled={busy} className="mt-1" testo={acquisto} onTesto={setAcquisto} placeholder={t("Vuoto: mantieni il costo")} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("Il costo non viene copiato dalla vendita. Puoi mantenere i costi esistenti oppure inserire un costo esplicito, anche zero.")}</p>
        {cambioUnitaCosto ? <p role="alert" className="text-xs text-destructive">{t("Stai cambiando l'unità del costo: inserisci esplicitamente il nuovo costo per non interpretare euro come percentuali o viceversa.")}</p> : null}
        {valid ? <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
          {t("Vendita:")} {formattaMaggiorazione(tipo, sale!) || "0"}<br />
          {t("Costo:")} {cost === undefined ? t("invariato") : formattaMaggiorazione(tipo, cost!) || "0"}
        </div> : <p className="text-xs text-muted-foreground">{t("Inserisci un importo valido. Una riduzione percentuale deve essere maggiore di −100%.")}</p>}
        {values.some(v => Number(v.prezzo_vendita) > 0) ? <p role="note" className="text-xs text-amber-800 rounded-lg bg-amber-50 p-3">{t("Alcune scelte hanno un prezzo sostitutivo. Fuori dalle griglie quel prezzo prevale sul supplemento: non viene modificato da questa operazione.")}</p> : null}
      </div>
      <DialogFooter className="shrink-0 gap-2 border-t pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>{t("Annulla")}</Button>
        <Button disabled={!valid || busy} onClick={() => onApply(tipo, sale!, cost ?? undefined)}>{busy ? t("Salvataggio…") : t("Applica a {n} scelte", { n: values.length })}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
