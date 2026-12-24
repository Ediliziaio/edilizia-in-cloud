/**
 * ListinoManutenzione — ListinoDialog (un prezzo di manutenzione: impianto + intervento)
 * Estratto da ListinoManutenzione.tsx (MP-IMP-001 Fase 5).
 * Etichette collegate ai campi; una modifica che il database ignora senza errore non si annuncia più come «aggiornata».
 */
import { useId, useState, useRef } from "react";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { testoErrore } from "@/lib/impostazioni/testoErrore";
import { UNITA_OPTIONS, IVA_MANUTENZIONE_PCT, IVA_OPTIONS, UNITA_LABEL } from "../constants";
import type { ListinoPrezzo, TipoImpianto, TipoIntervento } from "../types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ListinoDialog({
  open, onClose, editing, companyId, tipiImpianto, tipiIntervento, onSaved, incrocio, onDelete,
}: {
  open: boolean; onClose: () => void; editing: ListinoPrezzo | null;
  /** Dalla griglia: impianto e intervento dell'incrocio cliccato, già scelti. */
  incrocio?: { impiantoId: string; interventoId: string };
  /** Se c'è, la finestra di un prezzo esistente ha anche «Elimina». */
  onDelete?: () => void;
  companyId: string;
  tipiImpianto: TipoImpianto[];
  tipiIntervento: TipoIntervento[];
  onSaved: () => void;
}) {
  const tr = useT();
  const idBase = useId();
  const focusReturn = useDialogFocusReturn();
  const pendingRef = useRef(false);
  const handleClose = () => { if (!pendingRef.current) onClose(); };
  const [impiantoId, setImpiantoId] = useState(editing?.tipo_impianto_id ?? incrocio?.impiantoId ?? "");
  const [interventoId, setInterventoId] = useState(editing?.tipo_intervento_id ?? incrocio?.interventoId ?? "");
  const [prezzo, setPrezzo] = useState(String(editing?.prezzo_base ?? ""));
  const [iva, setIva] = useState(String(editing?.iva_percentuale ?? IVA_MANUTENZIONE_PCT));
  const [unita, setUnita] = useState(editing?.unita ?? "intervento");
  const [attivo, setAttivo] = useState(editing?.attivo ?? true);
  const [note, setNote] = useState(editing?.note ?? "");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (pendingRef.current) return;
    if (!impiantoId) { toast.error(tr("Scegli un tipo di impianto")); return; }
    if (!interventoId) { toast.error(tr("Scegli un tipo di intervento")); return; }
    if (!prezzo.trim() || isNaN(parseFloat(prezzo))) { toast.error(tr("Inserisci un prezzo valido")); return; }
    pendingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        company_id: companyId,
        tipo_impianto_id: impiantoId,
        tipo_intervento_id: interventoId,
        prezzo_base: parseFloat(prezzo),
        iva_percentuale: parseInt(iva, 10),
        unita,
        attivo,
        note: note.trim() || null,
      };
      if (editing) {
        // .select("id"): un UPDATE che il database filtra (permesso mancante) non dà errore, risponde con zero righe.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase.from("listino_prezzi") as any)
          .update(payload).eq("id", editing.id).eq("company_id", companyId).select("id");
        if (error) throw error;
        if (!data || data.length === 0) throw new Error(tr("Modifica non salvata: verifica i permessi e riprova."));
      } else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase.from("listino_prezzi") as any).insert(payload);
        if (error) throw error;
      }
      toast.success(editing ? tr("Prezzo aggiornato") : tr("Prezzo creato"));
      pendingRef.current = false;
      onSaved(); onClose();
    } catch (err: unknown) {
      toast.error(testoErrore(err, tr("Prezzo non salvato.")));
    } finally {
      pendingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value) handleClose(); }}>
      <DialogContent {...focusReturn} className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? tr("Modifica prezzo di manutenzione") : tr("Nuovo prezzo di manutenzione")}</DialogTitle>
          <DialogDescription>
            {tr("Il prezzo di un intervento su un impianto (per esempio Manutenzione ordinaria su una Caldaia).")}
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <div>
            <Label htmlFor={`${idBase}-impianto`}>{tr("Tipo di impianto *")}</Label>
            <Select value={impiantoId} onValueChange={setImpiantoId} disabled={!!editing}>
              <SelectTrigger id={`${idBase}-impianto`} className="mt-1.5 max-md:h-11"><SelectValue placeholder={tr("Scegli l'impianto…")} /></SelectTrigger>
              <SelectContent>
                {tipiImpianto.filter((t) => t.attivo || t.id === impiantoId).map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.icona ? `${t.icona} ` : ""}{t.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor={`${idBase}-intervento`}>{tr("Tipo di intervento *")}</Label>
            <Select value={interventoId} onValueChange={setInterventoId} disabled={!!editing}>
              <SelectTrigger id={`${idBase}-intervento`} className="mt-1.5 max-md:h-11"><SelectValue placeholder={tr("Scegli l'intervento…")} /></SelectTrigger>
              <SelectContent>
                {tipiIntervento.filter((t) => t.attivo || t.id === interventoId).map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor={`${idBase}-prezzo`}>{tr("Prezzo €")}</Label>
              <Input
                id={`${idBase}-prezzo`}
                type="number" min="0" step="0.01"
                value={prezzo}
                onChange={(e) => setPrezzo(e.target.value)}
                placeholder="0.00"
                className="mt-1.5 max-md:h-11"
              />
            </div>
            <div>
              <Label htmlFor={`${idBase}-iva`}>{tr("IVA %")}</Label>
              <Select value={iva} onValueChange={setIva}>
                <SelectTrigger id={`${idBase}-iva`} className="mt-1.5 max-md:h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {IVA_OPTIONS.map((v) => (
                    <SelectItem key={v} value={String(v)}>{v}%</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor={`${idBase}-unita`}>{tr("Unità")}</Label>
              <Select value={unita} onValueChange={setUnita}>
                <SelectTrigger id={`${idBase}-unita`} className="mt-1.5 max-md:h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {UNITA_OPTIONS.map((u) => (
                    <SelectItem key={u} value={u}>{tr(UNITA_LABEL[u])}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor={`${idBase}-note`}>{tr("Note (opzionale)")}</Label>
            <Input
              id={`${idBase}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("Es. prezzo valido solo fuori orario")}
              className="mt-1.5 max-md:h-11"
            />
          </div>
          <div className="flex items-center gap-3">
            <Label htmlFor={`${idBase}-attivo`}>{tr("Prezzo attivo")}</Label>
            <Switch id={`${idBase}-attivo`} aria-describedby={`${idBase}-attivo-testo`} checked={attivo} onCheckedChange={setAttivo} />
            <span id={`${idBase}-attivo-testo`} className="text-xs text-muted-foreground">
              {attivo ? tr("Visibile in preventivi e interventi") : tr("Nascosto (bozza)")}
            </span>
          </div>
        </fieldset>
        <DialogFooter>
          {editing && onDelete && (
            <Button variant="ghost" disabled={saving} onClick={onDelete} className="text-destructive hover:text-destructive sm:mr-auto">
              {tr("Elimina prezzo")}
            </Button>
          )}
          <Button variant="outline" disabled={saving} onClick={handleClose}>{tr("Annulla")}</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? tr("Salvataggio...") : tr("Salva")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
