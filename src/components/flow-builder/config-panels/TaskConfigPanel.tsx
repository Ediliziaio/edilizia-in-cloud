import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { CampoConDati } from "./CampoConDati";
import { VariablePicker } from "./VariablePicker";
import { EvidenzaObbligatoria, campoVuoto } from "./EvidenzaObbligatoria";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskConfigPanelProps {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  companyId?: string;
  triggerItemId?: string;
}

export function TaskConfigPanel({ config, onChange, companyId, triggerItemId }: TaskConfigPanelProps) {
  const t = useT();
  const { data: persone = [] } = useCompanyStaffUsers(companyId);
  const aggiorna = config.item_id === "aggiorna_task" || config.itemId === "aggiorna_task";
  const chi: string = config.assegnato_a || "contatto_owner";
  const dati = (inserisci: (tag: string) => void) => <VariablePicker companyId={companyId} triggerItemId={triggerItemId} onInsert={inserisci} />;
  return (
    <div className="space-y-4">
      {aggiorna && (
        <EvidenzaObbligatoria mostra={campoVuoto(config.task_id)}>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("Quale attività")}</Label>
            <CampoConDati etichetta={t("Quale attività")} value={String(config.task_id ?? "")} onChange={(v) => onChange("task_id", v)} />
            <button type="button" className="text-xs text-primary underline underline-offset-2" onClick={() => onChange("task_id", "{{task.id}}")}>{t("Usa l'attività che ha fatto partire l'automazione")}</button>
          </div>
        </EvidenzaObbligatoria>
      )}
      <EvidenzaObbligatoria mostra={!aggiorna && campoVuoto(config.titolo)}>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Titolo attività")}</Label>
          <CampoConDati etichetta={t("Titolo attività")} value={String(config.titolo ?? "")} onChange={(v) => onChange("titolo", v)} segnaposto={t("Es: Richiamare il cliente")} dati={dati} />
        </div>
      </EvidenzaObbligatoria>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("Assegna a")}</Label>
        <Select value={chi} onValueChange={(v) => onChange("assegnato_a", v)}>
          <SelectTrigger aria-label={t("Assegna a")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="contatto_owner">{t("Chi segue il contatto")}</SelectItem>
            {/* Scelte di prima che non indicano una persona: si leggono e si cambiano, non si propongono più. */}
            {chi === "utente_corrente" && <SelectItem value="utente_corrente">{t("Utente corrente")}</SelectItem>}
            {chi === "specifico" && <SelectItem value="specifico" disabled>{t("Scegli la persona")}</SelectItem>}
            {!["contatto_owner", "utente_corrente", "specifico"].includes(chi) && !persone.some((p) => p.id === chi) && <SelectItem value={chi}>{t("Utente salvato non disponibile")}</SelectItem>}
            {persone.map((p) => <SelectItem key={p.id} value={p.id}>{[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || t("Senza nome")}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Scadenza (giorni)")}</Label>
          <Input type="number" min={0} aria-label={t("Scadenza (giorni)")} value={config.scadenza_giorni || 1} onChange={(e) => onChange("scadenza_giorni", parseInt(e.target.value) || 1)} className="h-9 text-sm" />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Priorità")}</Label>
          <Select value={config.priorita || "media"} onValueChange={(v) => onChange("priorita", v)}>
            <SelectTrigger aria-label={t("Priorità")} className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="bassa">{t("Bassa")}</SelectItem>
              <SelectItem value="media">{t("Media")}</SelectItem>
              <SelectItem value="alta">{t("Alta")}</SelectItem>
              <SelectItem value="urgente">{t("Urgente")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("Descrizione")}</Label>
        <CampoConDati etichetta={t("Descrizione")} righe={3} value={String(config.descrizione ?? "")} onChange={(v) => onChange("descrizione", v)} dati={dati} />
      </div>
    </div>
  );
}
