/**
 * Uffici → chi non sta in nessun ufficio. Prima era un numero in un riquadro, senza dire chi: qui si vedono i nomi e se ne
 * mettono anche più d'uno insieme in un ufficio, con un salvataggio solo.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FuoriDagliUffici({ persone, uffici, puoModificare, inCorso, onAggiungi, onClose }: {
  persone: Array<{ id: string; nome: string }>;
  uffici: Array<{ id: string; nome: string }>;
  puoModificare: boolean;
  inCorso: boolean;
  onAggiungi: (ufficioId: string, persone: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [scelte, setScelte] = useState<string[]>([]);
  const [ufficio, setUfficio] = useState(uffici.length === 1 ? uffici[0].id : "");
  const presenti = scelte.filter((id) => persone.some((p) => p.id === id));
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto && !inCorso) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("Fuori da ogni ufficio")}</DialogTitle>
          <DialogDescription>{t("Non è un errore: chi lavora in cantiere di solito non ha un ufficio.")}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
          {persone.map((p) => (
            <li key={p.id}>
              {puoModificare ? (
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                  <Checkbox
                    checked={scelte.includes(p.id)}
                    disabled={inCorso}
                    onCheckedChange={(si) => setScelte((prima) => (si === true ? [...prima, p.id] : prima.filter((id) => id !== p.id)))}
                  />
                  {p.nome}
                </label>
              ) : <span className="block px-3 py-2 text-sm">{p.nome}</span>}
            </li>
          ))}
        </ul>
        {puoModificare && uffici.length > 0 && (
          <DialogFooter className="items-center gap-2 sm:space-x-0">
            <Select value={ufficio} onValueChange={setUfficio} disabled={inCorso}>
              <SelectTrigger className="h-9 sm:mr-auto sm:w-48" aria-label={t("Ufficio")}><SelectValue placeholder={t("Scegli l'ufficio")} /></SelectTrigger>
              <SelectContent>{uffici.map((u) => <SelectItem key={u.id} value={u.id}>{u.nome}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="sm" className="h-9" disabled={inCorso || !ufficio || presenti.length === 0} onClick={() => onAggiungi(ufficio, presenti)}>
              {inCorso ? t("Salvataggio…") : presenti.length > 1 ? t("Aggiungi {n} persone", { n: presenti.length }) : t("Aggiungi")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
