// Revisione di un documento di commessa: etichetta e finestra per segnarla.
// Il salvataggio passa da documento_commessa_revisione (migrazione 20281222220000),
// che rende «superata» la revisione approvata di prima con lo stesso codice.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  STATI_REVISIONE, TIPI_DOCUMENTO, etichettaStato, haRevisione, linkDopoApprovazione, proponiDopoApprovazione, testoRevisione,
  type DatiRevisione,
} from "@/lib/commesse/revisioniDocumenti";
import { messaggioErrore } from "@/lib/messaggioErrore";

// La funzione è nuova e non è ancora nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const COLORE_STATO: Record<string, string> = {
  approvato: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  in_lavorazione: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  superato: "bg-slate-100 text-slate-500 line-through dark:bg-slate-800 dark:text-slate-400",
};

export function EtichettaRevisione({ doc }: { doc: DatiRevisione }) {
  const t = useT();
  if (!haRevisione(doc)) return null;
  const testo = testoRevisione(doc);
  const stato = etichettaStato(doc.stato_revisione);
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-[11px]">
      {testo && <span className="text-foreground/80">{testo}</span>}
      {stato && <span className={cn("rounded px-1.5 py-0.5 font-medium", COLORE_STATO[doc.stato_revisione ?? ""])}>{t(stato)}</span>}
    </span>
  );
}

const NESSUNO = "_nessuno";

export function RevisioneDocumentoDialog({ open, onOpenChange, doc }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: DatiRevisione & { id: string; order_id: string; file_name: string };
}) {
  const tr = useT();
  const qc = useQueryClient();
  const [tipo, setTipo] = useState(doc.tipo_documento ?? NESSUNO);
  const [codice, setCodice] = useState(doc.codice_elaborato ?? "");
  const [revisione, setRevisione] = useState(doc.revisione ?? "");
  const [stato, setStato] = useState(doc.stato_revisione ?? NESSUNO);
  // Approvata una nuova revisione di computo o tavola: la finestra resta aperta e dice cosa fare.
  const [approvata, setApprovata] = useState(false);
  const navigate = useNavigate();
  const link = linkDopoApprovazione(doc.order_id);
  const chiudi = (o: boolean) => { if (!o) setApprovata(false); onOpenChange(o); };

  const salva = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("documento_commessa_revisione", {
        p_id: doc.id,
        p_tipo: tipo === NESSUNO ? null : tipo,
        p_codice: codice.trim() || null,
        p_revisione: revisione.trim() || null,
        p_stato: stato === NESSUNO ? null : stato,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(stato === "approvato" && codice.trim()
        ? tr("Revisione approvata: quella di prima con lo stesso codice è ora superata")
        : tr("Revisione salvata"));
      qc.invalidateQueries({ queryKey: ["order-attachments", doc.order_id] });
      qc.invalidateQueries({ queryKey: ["campo-scheda-cantiere", doc.order_id] });
      if (proponiDopoApprovazione(tipo === NESSUNO ? null : tipo, stato === NESSUNO ? null : stato, doc.stato_revisione ?? null)) {
        setApprovata(true);
        return;
      }
      onOpenChange(false);
    },
    onError: (e: unknown) => toast.error(tr("Non riesco a salvare la revisione"), { description: messaggioErrore(e) }),
  });

  return (
    <Dialog open={open} onOpenChange={chiudi}>
      <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
        {approvata ? (
          <>
            <DialogHeader>
              <DialogTitle>{tipo === "computo" ? tr("Computo approvato: e la commessa?") : tr("Tavola approvata: e la commessa?")}</DialogTitle>
              <DialogDescription>
                {tr("Lavorazioni e materiali della commessa vengono dalla revisione di prima e non si aggiornano da soli.")}{" "}
                {tr("Se cambiano le quantità o le lavorazioni, apri un lavoro extra; poi ricontrolla i materiali da ordinare.")}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="ghost" onClick={() => chiudi(false)}>{tr("Non cambia niente")}</Button>
              <Button variant="outline" onClick={() => { chiudi(false); navigate(link.materiali); }}>{tr("Vedi i materiali")}</Button>
              <Button onClick={() => { chiudi(false); navigate(link.varianti); }}>{tr("Apri un lavoro extra")}</Button>
            </DialogFooter>
          </>
        ) : (<>
        <DialogHeader>
          <DialogTitle>{tr("Revisione del documento")}</DialogTitle>
          <DialogDescription className="break-words">
            {tr("«{nome}». Approvando una revisione, quella approvata prima con lo stesso codice diventa superata: resta consultabile, ma si vede quale vale.", { nome: doc.file_name })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="revisione-tipo">{tr("Tipo")}</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger id="revisione-tipo"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NESSUNO}>—</SelectItem>
                {TIPI_DOCUMENTO.map((t) => <SelectItem key={t.valore} value={t.valore}>{tr(t.etichetta)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="revisione-codice">{tr("Codice elaborato")}</Label>
            <Input id="revisione-codice" value={codice} onChange={(e) => setCodice(e.target.value)} placeholder={tr("Es. A-01")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="revisione-numero">{tr("Revisione")}</Label>
            <Input id="revisione-numero" value={revisione} onChange={(e) => setRevisione(e.target.value)} placeholder={tr("Es. B o 02")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="revisione-stato">{tr("Stato")}</Label>
            <Select value={stato} onValueChange={setStato}>
              <SelectTrigger id="revisione-stato"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NESSUNO}>—</SelectItem>
                {STATI_REVISIONE.map((s) => <SelectItem key={s.valore} value={s.valore}>{tr(s.etichetta)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        {stato === "approvato" && !codice.trim() && (
          <p className="text-xs text-muted-foreground">{tr("Senza codice elaborato le altre revisioni non diventano superate da sole.")}</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => chiudi(false)}>{tr("Annulla")}</Button>
          <Button onClick={() => salva.mutate()} disabled={salva.isPending}>
            {salva.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}{tr("Salva")}
          </Button>
        </DialogFooter>
        </>)}
      </DialogContent>
    </Dialog>
  );
}
