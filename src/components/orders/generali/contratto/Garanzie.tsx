// src/components/orders/generali/contratto/Garanzie.tsx
// Le garanzie date al committente (cauzione definitiva, garanzia dell'anticipazione, CAR…), con
// scadenza e svincolo: quelle in scadenza compaiono anche in Panoramica.
import { useState } from "react";
import { FileText, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale as DialogContent } from "@/components/orders/generali/design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { openAttachmentInTab } from "@/components/orders/filePreviewUtils";
import { useEliminaGaranzia, useSalvaGaranzia, type GaranziaDaSalvare } from "@/hooks/useGeneraleContratto";
import { TIPI_GARANZIA, giorniTra, messaggioContratto, oggiIso, type Garanzia, type TipoGaranzia } from "@/lib/orders/generali/contratto";
import { Campo, CampoNumero } from "./campi";
import { dataIt, euro, haNumeriSbagliati } from "./formato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function StatoGaranzia({ g, oggi }: { g: Garanzia; oggi: string }) {
  const t = useT();
  if (g.svincolataIl) return <Badge variant="secondary" className="font-normal">{t("Svincolata il {data}", { data: dataIt(g.svincolataIl) })}</Badge>;
  if (!g.scadenza) return <Badge variant="outline" className="font-normal">{t("Senza scadenza")}</Badge>;
  const mancano = giorniTra(oggi, g.scadenza);
  if (mancano < 0) return <Badge variant="destructive" className="font-normal">{t("Scaduta il {data}", { data: dataIt(g.scadenza) })}</Badge>;
  if (mancano <= 30) return <Badge className="bg-orange-500 font-normal text-white hover:bg-orange-500">{t("Scade il {data}", { data: dataIt(g.scadenza) })}</Badge>;
  return <Badge variant="outline" className="font-normal">{t("Scade il {data}", { data: dataIt(g.scadenza) })}</Badge>;
}

export function Garanzie({ generaleId, garanzie, puoModificare }: { generaleId: string; garanzie: Garanzia[]; puoModificare: boolean }) {
  const t = useT();
  const [inModifica, setInModifica] = useState<Garanzia | "nuova" | null>(null);
  const elimina = useEliminaGaranzia(generaleId);
  const confirm = useConfirm();
  const oggi = oggiIso();
  const togli = async (g: Garanzia) => {
    if (!(await confirm({ title: t("Togliere {nome}?", { nome: t(TIPI_GARANZIA[g.tipo]).toLowerCase() }), description: t("Se è stata restituita, segna invece la data di svincolo. Il documento resta nell'archivio."), confirmLabel: t("Togli"), variant: "destructive" }))) return;
    elimina.mutate(g.id, {
      onSuccess: () => toast.success(t("Garanzia tolta")),
      onError: (e) => toast.error(messaggioContratto(e, "la garanzia")),
    });
  };

  return (
    <section aria-labelledby="garanzie-titolo" className="rounded-lg border bg-card">
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h3 id="garanzie-titolo" className="text-sm font-semibold">{t("Garanzie date al committente")}</h3>
        {puoModificare && (
          <Button size="sm" variant="outline" onClick={() => setInModifica("nuova")}><Plus className="mr-1.5 h-3.5 w-3.5" /> {t("Aggiungi")}</Button>
        )}
      </header>
      {garanzie.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">{t("Aggiungi la cauzione definitiva e le polizze: ti avvisiamo prima che scadano.")}</p>
      ) : (
        <ul className="divide-y">
          {garanzie.map((g) => (
            <li key={g.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t(TIPI_GARANZIA[g.tipo])}</p>
                <p className="text-xs text-muted-foreground">
                  {[g.garante, g.numero && `n. ${g.numero}`, g.dataEmissione && t("emessa il {data}", { data: dataIt(g.dataEmissione) })].filter(Boolean).join(" · ") || t("Garante non indicato")}
                </p>
                {g.allegato && (
                  <button type="button" onClick={() => void openAttachmentInTab(g.allegato!.percorso)} className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                    <FileText className="h-3 w-3" /> {g.allegato.nome}
                  </button>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {g.importo !== null && <span className="tabular-nums">{euro(g.importo)}</span>}
                <StatoGaranzia g={g} oggi={oggi} />
              </div>
              {puoModificare && (
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Modifica {nome}", { nome: t(TIPI_GARANZIA[g.tipo]) })} onClick={() => setInModifica(g)}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label={t("Togli {nome}", { nome: t(TIPI_GARANZIA[g.tipo]) })} onClick={() => void togli(g)} disabled={elimina.isPending}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={inModifica !== null} onOpenChange={(o) => { if (!o) setInModifica(null); }}>
        <DialogContent className="max-w-md">
          {inModifica !== null && (
            <ModuloGaranzia generaleId={generaleId} garanzia={inModifica === "nuova" ? null : inModifica} chiudi={() => setInModifica(null)} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ModuloGaranzia({ generaleId, garanzia, chiudi }: { generaleId: string; garanzia: Garanzia | null; chiudi: () => void }) {
  const tr = useT();
  const salva = useSalvaGaranzia(generaleId);
  const [g, setG] = useState<GaranziaDaSalvare>(() => garanzia
    ? { id: garanzia.id, tipo: garanzia.tipo, garante: garanzia.garante, numero: garanzia.numero, importo: garanzia.importo, dataEmissione: garanzia.dataEmissione, scadenza: garanzia.scadenza, svincolataIl: garanzia.svincolataIl, note: garanzia.note }
    : { tipo: "cauzione_definitiva", garante: null, numero: null, importo: null, dataEmissione: null, scadenza: null, svincolataIl: null, note: null });
  const [file, setFile] = useState<File | null>(null);
  const data = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const puoSalvare = !haNumeriSbagliati(g) && !salva.isPending;

  const conferma = () => {
    if (!puoSalvare) return;
    salva.mutate({ ...g, file }, {
      onSuccess: () => { toast.success(garanzia ? tr("Garanzia aggiornata") : tr("Garanzia aggiunta")); chiudi(); },
      onError: (e) => toast.error(messaggioContratto(e, "la garanzia")),
    });
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{garanzia ? tr("Modifica la garanzia") : tr("Nuova garanzia")}</DialogTitle>
        <DialogDescription>{tr("Con la scadenza ti avvisiamo in Panoramica 60 giorni prima.")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); conferma(); }}>
        <Campo etichetta={tr("Tipo")}>
          {(id) => (
            <Select value={g.tipo} onValueChange={(v) => setG((x) => ({ ...x, tipo: v as TipoGaranzia }))}>
              <SelectTrigger id={id}><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(TIPI_GARANZIA) as TipoGaranzia[]).map((t) => <SelectItem key={t} value={t}>{tr(TIPI_GARANZIA[t])}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </Campo>
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etichetta={tr("Banca o assicurazione")}>{(id) => <Input id={id} value={g.garante ?? ""} onChange={(e) => setG((x) => ({ ...x, garante: e.target.value.trim() ? e.target.value : null }))} />}</Campo>
          <Campo etichetta={tr("Numero della polizza")}>{(id) => <Input id={id} value={g.numero ?? ""} onChange={(e) => setG((x) => ({ ...x, numero: e.target.value.trim() || null }))} />}</Campo>
          <CampoNumero etichetta={tr("Importo garantito")} valore={g.importo} onChange={(v) => setG((x) => ({ ...x, importo: v }))} suffisso="€" />
          <Campo etichetta={tr("Emessa il")}>{(id) => <Input id={id} type="date" value={g.dataEmissione ?? ""} onChange={(e) => setG((x) => ({ ...x, dataEmissione: data(e.target.value) }))} />}</Campo>
          <Campo etichetta={tr("Scade il")}>{(id) => <Input id={id} type="date" value={g.scadenza ?? ""} onChange={(e) => setG((x) => ({ ...x, scadenza: data(e.target.value) }))} />}</Campo>
          <Campo etichetta={tr("Svincolata il")} aiuto={tr("Quando il committente la restituisce.")}>
            {(id) => <Input id={id} type="date" value={g.svincolataIl ?? ""} onChange={(e) => setG((x) => ({ ...x, svincolataIl: data(e.target.value) }))} />}
          </Campo>
        </div>
        <Campo etichetta={garanzia?.allegato ? tr("Documento (ora: {nome})", { nome: garanzia.allegato.nome }) : tr("Documento")} aiuto={tr("Va nell'archivio della commessa generale.")}>
          {(id) => <Input id={id} type="file" accept="application/pdf,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
        </Campo>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={chiudi}>{tr("Annulla")}</Button>
          <Button type="submit" disabled={!puoSalvare}>
            {salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {tr("Salva")}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
