// src/components/orders/generali/ModificaGeneraleDialog.tsx
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale as DialogContent } from "@/components/orders/generali/design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  messaggioGenerale, useAggiornaGenerale, useCriterioRipartizione, useImpostazioniCommesseGenerali, useSalvaCriterioRipartizione,
  type CriterioRipartizioneScelto,
} from "@/hooks/useCommesseGenerali";
import { useDatiContratto } from "@/hooks/useGeneraleContratto";
import { leggiImporto } from "@/lib/controlloGestione/formatCG";
import { DEFINIZIONI_MODELLI, isModelloGenerale, modelliAMano, type ModelloGenerale, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const testoImporto = (n: number | null) => (n === null ? "" : new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n));

export function ModificaGeneraleDialog({ open, onOpenChange, riepilogo }: { open: boolean; onOpenChange: (o: boolean) => void; riepilogo: RiepilogoGenerale }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        {/* Il modulo nasce a ogni apertura con i valori di adesso. */}
        <Modulo onOpenChange={onOpenChange} riepilogo={riepilogo} />
      </DialogContent>
    </Dialog>
  );
}

function Modulo({ onOpenChange, riepilogo }: { onOpenChange: (o: boolean) => void; riepilogo: RiepilogoGenerale }) {
  const t = useT();
  const g = riepilogo.generale;
  const aggiorna = useAggiornaGenerale(g.id);
  const { modelli: accesi } = useImpostazioniCommesseGenerali();
  const [iniziale] = useState(g);
  const [originale, setOriginale] = useState(g.codice);
  const [codice, setCodice] = useState(g.codice ?? "");
  const cambiaCodice = codice.trim() !== (originale ?? "");
  const [nome, setNome] = useState(g.nome);
  const [modello, setModello] = useState<ModelloGenerale>(g.modello);
  const [valoreTesto, setValoreTesto] = useState(testoImporto(g.valore));
  // Come si dividono i costi registrati sulla generale sulle commesse dentro (piano, unità, panoramica).
  const criterioAttuale = useCriterioRipartizione(g.id);
  const salvaCriterio = useSalvaCriterioRipartizione(g.id);
  const [criterio, setCriterio] = useState<CriterioRipartizioneScelto | null>(null);
  const criterioScelto = criterio ?? criterioAttuale.data?.criterio ?? "auto";
  const criterioDisponibile = !!criterioAttuale.data?.disponibile && riepilogo.permessi.costi;

  // Si può tenere il tipo attuale anche se nel frattempo è stato spento; cambiare solo verso un tipo acceso.
  // Un condominio resta un condominio: ha proprietari e quote che gli altri tipi non hanno.
  const condominio = g.modello === "condominio";
  const scelte = condominio ? [g.modello] : Array.from(new Set<ModelloGenerale>([g.modello, ...modelliAMano(accesi)]));
  const def = DEFINIZIONI_MODELLI[modello];
  const valore = valoreTesto.trim() === "" ? null : leggiImporto(valoreTesto);
  const valoreSbagliato = valoreTesto.trim() !== "" && (valore === null || valore < 0);
  // Chi non vede gli importi non deve poter cancellare il valore senza saperlo.
  const importiVisibili = riepilogo.permessi.importi;
  // Negli appalti col contratto compilato il valore lo calcola il contratto (base, ribasso, atti aggiuntivi):
  // qui non si scrive, si cambia nella scheda «Contratto e SAL».
  const contratto = useDatiContratto(g.id, g.modello === "appalto");
  const valoreDalContratto = !!contratto.data?.contratto;
  const puoSalvare = nome.trim().length > 0 && (valoreDalContratto || !valoreSbagliato) && (!cambiaCodice || !!codice.trim()) && !aggiorna.isPending && !salvaCriterio.isPending;

  const salva = () => {
    if (!puoSalvare) return;
    const soloCodice = nome === iniziale.nome && modello === iniziale.modello && valoreTesto === testoImporto(iniziale.valore);
    aggiorna.mutate(
      {
        ...(cambiaCodice ? { codice: codice.trim(), codicePrecedente: originale, soloCodice } : {}),
        nome: nome.trim(), modello, valore: importiVisibili && !valoreDalContratto ? valore : g.valore,
      },
      {
        onSuccess: async () => {
          if (cambiaCodice) setOriginale(codice.trim());
          if (criterioDisponibile && criterio && criterio !== criterioAttuale.data?.criterio) {
            try {
              await salvaCriterio.mutateAsync(criterio);
            } catch (e) {
              toast.error(t("Commessa salvata. ") + messaggioGenerale(e, "il criterio dei costi comuni"));
              return;
            }
          }
          toast.success(t("Commessa generale aggiornata"));
          onOpenChange(false);
        },
        onError: (e) => toast.error(messaggioGenerale(e, "le modifiche")),
      },
    );
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>{condominio ? t("Modifica condominio") : t("Modifica commessa generale")}</DialogTitle>
          <DialogDescription>{condominio ? t("Codice e nome. I lavori dentro non cambiano.") : t("Codice, nome, tipo, valore e come si dividono i costi comuni. Le commesse dentro non cambiano.")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); salva(); }}>
          <div className="space-y-1.5">
            <Label htmlFor="mod-generale-codice">{t("Codice commessa")}</Label>
            <Input id="mod-generale-codice" value={codice} onChange={(e) => setCodice(e.target.value)} />
            {cambiaCodice && !codice.trim() && <p role="alert" className="text-sm text-destructive">{t("Inserisci il nuovo codice oppure mantieni quello attuale.")}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mod-generale-nome">{t("Nome")}</Label>
            <Input id="mod-generale-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          {scelte.length > 1 && (
            <div className="space-y-1.5">
              <Label htmlFor="mod-generale-tipo">{t("Tipo")}</Label>
              <Select value={modello} onValueChange={(v) => { if (isModelloGenerale(v)) setModello(v); }}>
                <SelectTrigger id="mod-generale-tipo"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {scelte.map((m) => <SelectItem key={m} value={m}>{t(DEFINIZIONI_MODELLI[m].nome)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {importiVisibili && valoreDalContratto && (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
              {t("Il valore viene dal contratto: si cambia nella scheda «Contratto e SAL» (importo, ribasso, atti aggiuntivi).")}
            </p>
          )}
          {importiVisibili && !valoreDalContratto && !condominio && (
            <div className="space-y-1.5">
              <Label htmlFor="mod-generale-valore">
                {t(def.valore.etichetta)} <span className="font-normal text-muted-foreground">{t("(al netto dell'IVA)")}</span>
              </Label>
              <Input id="mod-generale-valore" inputMode="decimal" value={valoreTesto} onChange={(e) => setValoreTesto(e.target.value)} aria-invalid={valoreSbagliato || undefined} />
              <p className={cn("text-xs", valoreSbagliato ? "text-destructive" : "text-muted-foreground")}>
                {valoreSbagliato ? t("Scrivi un importo, ad esempio 3.000.000 o 2500,50.") : t("Lascia vuoto se non lo sai ancora.")}
              </p>
            </div>
          )}
          {riepilogo.permessi.costi && !condominio && (
            <div className="space-y-1.5">
              <Label htmlFor="mod-generale-criterio">{t("Ripartizione dei costi comuni")}</Label>
              {criterioDisponibile ? (
                <Select value={criterioScelto} onValueChange={(v) => setCriterio(v as CriterioRipartizioneScelto)}>
                  <SelectTrigger id="mod-generale-criterio"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t("Automatica (millesimi, poi m², poi importo)")}</SelectItem>
                    <SelectItem value="millesimi">{t("Per millesimi")}</SelectItem>
                    <SelectItem value="mq">{t("Per m² commerciali")}</SelectItem>
                    <SelectItem value="importo">{t("In proporzione all'importo")}</SelectItem>
                    <SelectItem value="parti_uguali">{t("In parti uguali")}</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {criterioDisponibile
                  ? t("I costi registrati sulla generale (terreno, oneri, costi di cantiere) si dividono così sulle commesse dentro: piano economico, unità e margini.")
                  : t("Automatica: per millesimi, altrimenti per m², altrimenti in proporzione all'importo. Per sceglierla a mano serve il permesso di vedere i costi.")}
              </p>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t("Annulla")}</Button>
            <Button type="submit" disabled={!puoSalvare}>
              {(aggiorna.isPending || salvaCriterio.isPending) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("Salva")}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}
