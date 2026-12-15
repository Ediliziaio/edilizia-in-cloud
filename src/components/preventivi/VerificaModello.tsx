import { ClipboardCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { verificaModello } from "./verificaImpostazioniPdf";

export function VerificaModello({ modello }: { modello: object }) {
  const t = useT();
  const avvisi = verificaModello(modello);
  const numero = Object.values(avvisi).filter(Boolean).length;
  return <Dialog>
    <DialogTrigger asChild>
      <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-medium hover:bg-slate-50">
        <ClipboardCheck size={16} aria-hidden="true" />{t("Verifica modello")}
        {numero > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{numero}</span>}
      </button>
    </DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("Prima di usare il modello")}</DialogTitle>
        <DialogDescription>{t("Il controllo riguarda le impostazioni del modello. Verifica gli importi e gli accordi nel singolo preventivo.")}</DialogDescription>
      </DialogHeader>
      {numero > 0 && <ul className="space-y-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-950">
        {avvisi.documenti && <li>{t("Documenti attivi. Specifica quali documenti consegni e quando. Se la pagina non serve, disattivala in Ordine e pagine.")}</li>}
        {avvisi.diario && <li>{t("Diario fotografico attivo. Concorda chi raccoglie le foto e quando le consegna, oppure disattiva la pagina.")}</li>}
        {avvisi.condizioni && <li>{t("Le condizioni sono attive ma il testo è vuoto. Compila la sezione o disattivala.")}</li>}
      </ul>}
      <dl className="space-y-3 text-sm">
        <div><dt className="font-semibold">{t("Tempi")}</dt><dd>{t("Distingui i giorni di lavoro dall’attesa dei materiali. Indica una data solo se concordata.")}</dd></div>
        <div><dt className="font-semibold">{t("Garanzie")}</dt><dd>{t("Separa la copertura del produttore dall’assistenza offerta dalla tua impresa.")}</dd></div>
        <div><dt className="font-semibold">{t("Prezzo e alternative")}</dt><dd>{t("Controlla quantità e prezzi unitari. Per ogni opzione indica se è inclusa nel totale e quanto cambia il prezzo.")}</dd></div>
      </dl>
    </DialogContent>
  </Dialog>;
}
