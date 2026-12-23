// src/components/orders/generali/condominio/VersamentiDialog.tsx
// Quanto ha versato un proprietario al condominio. Non è un incasso: quello resta la fattura pagata.
import { useId, useState } from "react";
import { format } from "date-fns";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useEliminaVersamento, useSalvaVersamento } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";
import { formatCurrency } from "@/lib/formatters";
import { dataIt } from "@/lib/manutenzione/contratto";
import type { RigaRiparto, Versamento } from "@/lib/orders/generali/condominio";

export function VersamentiDialog({ generaleId, riga, versamenti, puoModificare, onClose }: {
  generaleId: string; riga: RigaRiparto; versamenti: Versamento[]; puoModificare: boolean; onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const salva = useSalvaVersamento(generaleId);
  const elimina = useEliminaVersamento(generaleId);
  const [testo, setTesto] = useState(riga.manca > 0 ? String(riga.manca).replace(".", ",") : "");
  const [data, setData] = useState(format(new Date(), "yyyy-MM-dd"));
  const [nota, setNota] = useState("");
  const [daTogliere, setDaTogliere] = useState<string | null>(null);
  const importo = leggiImporto(testo);
  const puo = importo !== null && importo > 0 && !!data && !salva.isPending;
  const { proprieta: p } = riga;

  const registra = () => {
    if (!puo || importo === null) return;
    salva.mutate({ proprieta: p.id, importo, data, nota }, {
      onSuccess: () => { toast.success(t("Versamento segnato")); onClose(); },
      onError: (e) => toast.error(messaggioGenerale(e, "il versamento")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !salva.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{p.nome}</DialogTitle>
          <DialogDescription>
            {[p.unita, t("quota {importo}", { importo: formatCurrency(riga.quota) }),
              riga.manca > 0 ? t("mancano {importo}", { importo: formatCurrency(riga.manca) }) : riga.manca < 0 ? t("{importo} in più", { importo: formatCurrency(-riga.manca) }) : t("a posto")].filter(Boolean).join(" · ")}
          </DialogDescription>
        </DialogHeader>
        {versamenti.length > 0 && (
          <ul className="divide-y rounded-lg border text-sm">
            {versamenti.map((v) => (
              <li key={v.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">{dataIt(v.data)}{v.nota && <span className="text-muted-foreground"> · {v.nota}</span>}</span>
                <span className="tabular-nums">{formatCurrency(v.importo)}</span>
                {puoModificare && daTogliere === v.id && (
                  <Button type="button" variant="destructive" size="sm" autoFocus className="h-7 px-2 text-xs" disabled={elimina.isPending} onBlur={() => setDaTogliere(null)}
                    onClick={() => elimina.mutate(v.id, { onSuccess: () => toast.success(t("Versamento tolto")), onError: (e) => toast.error(messaggioGenerale(e, "il versamento")) })}>{t("Togli")}</Button>
                )}
                {puoModificare && daTogliere !== v.id && (
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" disabled={elimina.isPending} aria-label={t("Togli il versamento di {importo}", { importo: formatCurrency(v.importo) })}
                    onClick={() => setDaTogliere(v.id)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {puoModificare && (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); registra(); }}>
            <div className="grid grid-cols-2 gap-2">
              <div className="grid gap-1.5"><Label htmlFor={`${id}-importo`}>{t("Ha versato")}</Label><Input id={`${id}-importo`} className="h-9" inputMode="decimal" placeholder="€" value={testo} aria-invalid={testo.trim() !== "" && !(importo !== null && importo > 0)} onChange={(e) => setTesto(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label htmlFor={`${id}-data`}>{t("Data")}</Label><Input id={`${id}-data`} className="h-9" type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
            </div>
            <Input className="h-9" maxLength={300} aria-label={t("Nota")} placeholder={t("Nota (facoltativa)")} value={nota} onChange={(e) => setNota(e.target.value)} />
            <Button type="submit" className="justify-self-end" disabled={!puo}>{salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Segna versamento")}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
