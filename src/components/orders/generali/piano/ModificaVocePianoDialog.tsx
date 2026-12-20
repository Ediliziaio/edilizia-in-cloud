import { ALIQUOTE_IVA, lordoDi, nettoDaLordo } from "@/lib/orders/generali/pianoIva";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale } from "../design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { messaggioPiano, type ModificaVoce } from "@/hooks/useGeneralePiano";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";
import { stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { categorieDelTipo, type CategoriaPiano } from "@/lib/orders/generali/pianoCategorie";
import type { VocePiano } from "@/lib/orders/generali/pianoConti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const testo = (n: number | null) => n == null ? "" : n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
function importo(s: string) {
  if (!/^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(s.trim())) return null;
  return leggiImporto(s);
}

export function ModificaVocePianoDialog({ voce: v, chiudi, salva, conIva = false }: {
  voce: VocePiano;
  conIva?: boolean;
  chiudi: () => void;
  salva: (modifica: ModificaVoce) => Promise<unknown>;
}) {
  const t = useT();
  const [descrizione, descrivi] = useState(v.descrizione);
  const [categoria, sposta] = useState(v.categoria);
  const [mese, inizio] = useState(v.mese ?? "");
  const [mesi, durata] = useState(String(v.durataMesi));
  const [iva, setIva] = useState(v.aliquotaIva ?? null);
  const mostra = (x: number | null) => x === null || !conIva ? x : lordoDi(x, iva);
  const leggi = (s: string) => {
    const x = importo(s);
    return x === null || !conIva ? x : nettoDaLordo(x, iva);
  };
  const [previsto, prevedi] = useState(stimaMancante(v) ? "" : testo(mostra(v.importo)));
  const [residuo, aggiorna] = useState(testo(mostra(v.aFinire)));
  const [attesa, attendi] = useState(false);
  const n = leggi(previsto);
  const a = leggi(residuo);
  const errore = conIva && iva === null ? t("Scegli l’aliquota IVA") : (n === null && !(stimaMancante(v) && !previsto.trim())) || (residuo.trim() && a === null)
    ? t("Inserisci importi positivi o zero, con al massimo due decimali.")
    : !Number.isInteger(+mesi) || +mesi < 1 || +mesi > 120 ? t("La durata va da 1 a 120 mesi.") : null;
  const patch: ModificaVoce = {};
  if (iva !== (v.aliquotaIva ?? null)) patch.aliquotaIva = iva;
  if (descrizione.trim() !== v.descrizione) patch.descrizione = descrizione.trim();
  if (categoria !== v.categoria) patch.categoria = categoria;
  if ((mese || null) !== v.mese) patch.mese = mese || null;
  if (+mesi !== v.durataMesi) patch.durataMesi = +mesi;
  if (n !== null && (stimaMancante(v) || n !== v.importo)) patch.importo = n;
  if (a !== v.aFinire) patch.aFinire = a;
  const pronto = !attesa && !errore && Object.keys(patch).length > 0;
  return <Dialog open onOpenChange={open => { if (!open && !attesa) chiudi(); }}>
    <DialogContentGenerale className="max-w-lg">
      <DialogHeader>
        <DialogTitle>{t("Modifica voce del piano")}</DialogTitle>
        <DialogDescription>{t("Stima finale")} = {t("Registrato")} + {t("A finire")}</DialogDescription>
      </DialogHeader>
      <form className="grid gap-4 text-sm" onSubmit={async e => {
        e.preventDefault();
        if (!pronto) return;
        attendi(true);
        try {
          await salva(patch);
          chiudi();
        } catch (error) {
          attendi(false);
          toast.error(messaggioPiano(error, "la voce"));
        }
      }}>
        <label>{t("Descrizione")}<Input value={descrizione} onChange={e => descrivi(e.target.value)} /></label>
        <label>{t("Categoria")}
          <select className="block h-10 w-full rounded-md border bg-background px-2" value={categoria} onChange={e => sposta(e.target.value as CategoriaPiano)}>
            {categorieDelTipo(v.tipo).map(c => <option key={c.id} value={c.id}>{t(c.nome)}</option>)}
          </select>
        </label>
        <label>{t("Aliquota IVA")} · {conIva ? t("Con IVA") : t("Senza IVA")}
          <select className="block h-10 w-full rounded-md border bg-background px-2" value={iva ?? ""} onChange={e => {
            const nuova = Number(e.target.value);
            if (conIva) {
              if (n !== null) prevedi(testo(lordoDi(n, nuova)));
              if (a !== null) aggiorna(testo(lordoDi(a, nuova)));
            }
            setIva(nuova);
          }}>
            <option disabled value="">{t("Non indicata")}</option>
            {[...new Set([...ALIQUOTE_IVA, ...(iva === null ? [] : [iva])])].map(x => <option key={x} value={x}>{x}%</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>{t("Mese di inizio")}<Input type="month" value={mese} onChange={e => inizio(e.target.value)} /></label>
          <label>{t("Durata in mesi")}<Input type="number" min={1} max={120} value={mesi} onChange={e => durata(e.target.value)} /></label>
          <label>{t("Previsto (€)")}<Input disabled={conIva && iva === null} inputMode="decimal" placeholder={t("Da stimare")} value={previsto} onChange={e => prevedi(e.target.value)} /></label>
          <label>{t("A finire (€)")}<Input disabled={conIva && iva === null} inputMode="decimal" placeholder={t("Automatico")} value={residuo} onChange={e => aggiorna(e.target.value)} /></label>
        </div>
        <p className="text-xs text-muted-foreground">{t("Lascia vuoto «A finire» per calcolare il residuo in automatico. Scrivi 0 se la voce è conclusa.")}</p>
        {errore && <p role="alert" className="text-destructive">{errore}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={attesa} onClick={chiudi}>{t("Annulla")}</Button>
          <Button disabled={!pronto} type="submit">{t("Salva voce")}</Button>
        </DialogFooter>
      </form>
    </DialogContentGenerale>
  </Dialog>;
}
