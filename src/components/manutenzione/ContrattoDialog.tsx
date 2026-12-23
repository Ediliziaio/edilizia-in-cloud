// src/components/manutenzione/ContrattoDialog.tsx
// Il contratto di manutenzione, uguale da Commesse e da Assistenza: nuovo o da modificare.
import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/usePermissions";
import { useSalvaContratto, type DatiContratto } from "@/hooks/useContrattoManutenzione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { FATTURAZIONE, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { numeroScritto } from "@/lib/parseDecimalIT";

const TUTTE = "__tutte__";

interface Props {
  contratto: ContrattoManutenzione | null;
  clienteId: string;
  /** La commessa «Manutenzioni» del cliente: senza, il contratto vale solo per la cosa. */
  macroId: string | null;
  /** Le manutenzioni tra cui si può scegliere. */
  cose: { id: string; nome: string }[];
  /** Quante manutenzioni hanno già un contratto loro: con uno per tutte i canoni si sommano. */
  altri?: number;
  onClose: () => void;
}

export function ContrattoDialog({ contratto: c, clienteId, macroId, cose, altri = 0, onClose }: Props) {
  const t = useT();
  const id = useId();
  const permissions = usePermissions();
  const salva = useSalvaContratto();
  const [f, setF] = useState({
    nome: c?.nome_contratto ?? t("Contratto di manutenzione"),
    canone: c?.importo_canone != null ? String(c.importo_canone).replace(".", ",") : "",
    ogni: c?.tipo_fatturazione ?? "annuale",
    inizio: c?.data_inizio ?? new Date().toLocaleDateString("en-CA"),
    scadenza: c?.data_scadenza ?? "",
    stato: c?.stato ?? "attivo",
    visite: c?.visite_comprese != null ? String(c.visite_comprese) : "",
    vale: c ? (c.commessa_generale_id ? TUTTE : c.impianto_id ?? TUTTE) : macroId ? TUTTE : cose[0]?.id ?? TUTTE,
    rinnovo: c?.rinnovo_automatico === true,
    note: c?.note ?? "",
  });
  const metti = (campo: Partial<typeof f>) => setF((x) => ({ ...x, ...campo }));
  const vediCanone = permissions.canViewCosts || !c;
  // «Visite comprese» c'è dove il database la conosce: su un contratto letto, o con la commessa.
  const conVisite = !!macroId || (!!c && "visite_comprese" in c);

  const canone = numeroScritto(f.canone) ?? 0;

  const conferma = () => {
    const visite = f.visite.trim() === "" ? null : Number(f.visite);
    const errore = !f.nome.trim() ? t("Il nome del contratto è obbligatorio")
      : !f.inizio ? t("La data di inizio è obbligatoria")
      : f.scadenza && f.scadenza <= f.inizio ? t("La scadenza deve venire dopo l'inizio")
      : vediCanone && Number.isNaN(canone) ? t("Il canone non è un importo valido")
      : visite !== null && (!Number.isInteger(visite) || visite < 0 || visite > 1000) ? t("Le visite comprese sono un numero intero") : null;
    if (errore) { toast.error(errore); return; }
    const tutte = f.vale === TUTTE;
    const dati: DatiContratto = {
      nome_contratto: f.nome.trim(), tipo_fatturazione: f.ogni, data_inizio: f.inizio, data_scadenza: f.scadenza || null,
      stato: f.stato, rinnovo_automatico: f.rinnovo, note: f.note.trim() || null,
      ...(vediCanone && { importo_canone: canone }),
      ...(conVisite && { visite_comprese: visite }),
      ...(!c && { customer_id: clienteId }),
      ...(macroId ? { commessa_generale_id: tutte ? macroId : null } : {}),
      ...(!tutte ? { impianto_id: f.vale } : c?.impianto_id ? { impianto_id: null } : {}),
    };
    salva.mutate({ id: c?.id ?? null, dati }, {
      onSuccess: () => { toast.success(c ? t("Contratto aggiornato") : t("Contratto aggiunto")); onClose(); },
      onError: (e: Error & { code?: string }) => toast.error(e.code === "23505" ? t("Questa commessa ha già un contratto attivo.") : e.message || t("Salvataggio non riuscito")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !salva.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader><DialogTitle>{c ? t("Modifica contratto") : t("Nuovo contratto")}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-nome`}>{t("Nome contratto *")}</Label>
            <Input id={`${id}-nome`} value={f.nome} onChange={(e) => metti({ nome: e.target.value })} />
          </div>
          {macroId && (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-vale`}>{t("Vale per")}</Label>
              <Select value={f.vale} onValueChange={(vale) => metti({ vale })}>
                <SelectTrigger id={`${id}-vale`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={TUTTE}>{t("Tutte le manutenzioni della commessa")}</SelectItem>
                  {cose.map((x) => <SelectItem key={x.id} value={x.id}>{t("Solo {nome}", { nome: x.nome })}</SelectItem>)}
                </SelectContent>
              </Select>
              {f.vale === TUTTE && altri > 0 && <p className="text-xs text-amber-700">{altri === 1 ? t("Una manutenzione ha già un contratto suo: i canoni si sommano.") : t("{n} manutenzioni hanno già un contratto loro: i canoni si sommano.", { n: altri })}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            {vediCanone && (
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-canone`}>{t("Canone (€)")}</Label>
                <CampoNumeroIT id={`${id}-canone`} placeholder="0,00" testo={f.canone} onTesto={(canone) => metti({ canone })} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-ogni`}>{t("Si fattura")}</Label>
              <Select value={f.ogni} onValueChange={(ogni) => metti({ ogni })}>
                <SelectTrigger id={`${id}-ogni`}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(FATTURAZIONE).map(([k, v]) => <SelectItem key={k} value={k}>{t(v.nome)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-inizio`}>{t("Data inizio *")}</Label>
              <Input id={`${id}-inizio`} type="date" value={f.inizio} onChange={(e) => metti({ inizio: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-scadenza`}>{t("Data scadenza")}</Label>
              <Input id={`${id}-scadenza`} type="date" min={f.inizio || undefined} value={f.scadenza} onChange={(e) => metti({ scadenza: e.target.value })} />
            </div>
            {conVisite && (
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-visite`}>{t("Visite comprese all'anno")}</Label>
                <Input id={`${id}-visite`} inputMode="numeric" placeholder={t("Tutte")} value={f.visite} onChange={(e) => metti({ visite: e.target.value })} />
              </div>
            )}
            {c && (
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-stato`}>{t("Stato")}</Label>
                <Select value={f.stato} onValueChange={(stato) => metti({ stato })}>
                  <SelectTrigger id={`${id}-stato`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="attivo">{t("Attivo")}</SelectItem>
                    <SelectItem value="sospeso">{t("Sospeso")}</SelectItem>
                    <SelectItem value="terminato">{t("Cessato")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {c?.stato === "attivo" && (f.ogni !== (c.tipo_fatturazione ?? "annuale") || (vediCanone && canone !== Number(c.importo_canone ?? 0))) && (
            <p className="text-xs text-amber-700">{t("Vale anche per i canoni non ancora fatturati.")}</p>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 rounded border-border" checked={f.rinnovo} onChange={(e) => metti({ rinnovo: e.target.checked })} />
            {t("Il contratto prevede il rinnovo")}
          </label>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-note`}>{t("Note")}</Label>
            <Textarea id={`${id}-note`} rows={2} value={f.note} onChange={(e) => metti({ note: e.target.value })} />
          </div>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" className="max-sm:hidden" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button className="w-full sm:w-auto" onClick={conferma} disabled={permissions.solaLettura || salva.isPending}>
            {salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Salva")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
