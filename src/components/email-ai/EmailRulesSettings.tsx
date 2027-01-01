import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * EmailRulesSettings — MP-EMAIL-AI-05 · UI gestione regole instradamento
 *
 * Lista regole + editor (condizioni AND/OR → azioni multiple).
 * Le regole girano in L1 (costo zero) PRIMA di mittenti_noti e regex.
 * Da montare in una tab delle impostazioni email.
 */

import { useState } from "react";
import {
  useEmailRegole, useSaveEmailRegola, useDeleteEmailRegola, useToggleEmailRegola,
  type EmailRegola,
} from "@/lib/email-ai/hooks";
import type { Condizione, Azione, CampoCondizione, OperatoreCondizione, TipoAzione } from "@/lib/email-ai/rules-engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, Pencil, Zap, GitBranch } from "lucide-react";
import { CATEGORIA_LABELS, type EmailCategoria } from "@/lib/email-ai/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { NuovoInTestata } from "@/components/orders/TestataScheda";

const CAMPI: { value: CampoCondizione; label: string }[] = [
  { value: "indirizzo", label: "Indirizzo mittente" },
  { value: "dominio", label: "Dominio mittente" },
  { value: "destinatario", label: "Destinatario (a/cc)" },
  { value: "oggetto", label: "Oggetto" },
  { value: "corpo", label: "Corpo" },
  { value: "allegato", label: "Ha allegato" },
  { value: "casella", label: "Casella ricevente" },
];
const OPERATORI: { value: OperatoreCondizione; label: string }[] = [
  { value: "e", label: "è" },
  { value: "contiene", label: "contiene" },
  { value: "termina_con", label: "termina con" },
  { value: "inizia_con", label: "inizia con" },
  { value: "regex", label: "regex" },
];
// Le esegue il server (email-ai-cascade.ts, applicaEffettiRegola): silenzia =
// letta, marca da fare = stella, priorità = ai_priority che l'AI non cambia.
const TIPI_AZIONE: { value: TipoAzione; label: string }[] = [
  { value: "categoria", label: "Assegna categoria" },
  { value: "priorita", label: "Imposta priorità" },
  { value: "silenzia", label: "Silenzia (segna come letta)" },
  { value: "marca_da_fare", label: "Marca da fare (stella)" },
];

const emptyRegola = (): Partial<EmailRegola> => ({
  nome: "", priorita: 100, combinatore: "AND",
  condizioni: [{ campo: "indirizzo", operatore: "e", valore: "" }],
  azioni: [{ tipo: "categoria", valore: "fornitore" }],
  stato: "attiva",
});

export function EmailRulesSettings() {
  const t = useT();
  const canManage = useNativeEmailAction("email_operativa.11");
  const { data: regole, isLoading } = useEmailRegole();
  const save = useSaveEmailRegola();
  const del = useDeleteEmailRegola();
  const toggle = useToggleEmailRegola();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Partial<EmailRegola> | null>(null);
  const [open, setOpen] = useState(false);

  const openEditor = (r?: EmailRegola) => {
    setEditing(r ? { ...r } : emptyRegola());
    setOpen(true);
  };

  const handleSave = async () => {
    if (!editing || !editing.nome?.trim()) return;
    try {
      await save.mutateAsync(editing);
    } catch {
      return; // l'errore lo mostra il toast di useSaveEmailRegola; il dialogo resta aperto
    }
    setOpen(false);
    setEditing(null);
  };

  if (!canManage) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-violet-500" />
            {t("Regole di smistamento")}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("Quando un'email corrisponde alle condizioni, applica le azioni. Girano a costo zero (Livello 1).")}
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          {/* Da telefono sale nel «+» della testata. */}
          <NuovoInTestata dati={{ etichetta: t("Nuova regola"), onClick: () => openEditor() }}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={() => openEditor()} className="shrink-0 gap-1.5">
                <Plus className="h-4 w-4" /> {t("Nuova regola")}
              </Button>
            </DialogTrigger>
          </NuovoInTestata>
          <RuleEditorDialog editing={editing} setEditing={setEditing} onSave={handleSave} saving={save.isPending} />
        </Dialog>
      </div>

      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}</div>
      ) : !regole || regole.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
          {t("Nessuna regola. Creane una per smistare automaticamente le email (es. fornitore con più indirizzi).")}
        </CardContent></Card>
      ) : (
        <div className="space-y-2">
          {regole.map((r) => (
            <Card key={r.id}>
              <CardContent className="p-3 flex items-center gap-3">
                <Switch
                  checked={r.stato === "attiva"}
                  onCheckedChange={(c) => toggle.mutate({ id: r.id, stato: c ? "attiva" : "disattivata" })}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm truncate">{r.nome}</span>
                    {r.origine === "auto" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">{t("auto")}</span>
                    )}
                    <span className="text-[10px] text-muted-foreground">{t("priorità {priorita}", { priorita: String(r.priorita ?? "") })}</span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {t(r.condizioni.length === 1 ? "{n} condizione" : "{n} condizioni", { n: r.condizioni.length })} ({r.combinatore}) → {t(r.azioni.length === 1 ? "{n} azione" : "{n} azioni", { n: r.azioni.length })}
                    {r.match_count > 0 && <span className="ml-1 text-emerald-600">{t("· {match_count} match", { match_count: String(r.match_count ?? "") })}</span>}
                  </p>
                </div>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditor(r)} aria-label={t("Modifica")}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive"
                  onClick={async () => {
                    if (
                      await confirm({
                        title: t("Eliminare la regola email?"),
                        description: t("La regola \"{nome}\" verrà rimossa definitivamente e non verrà più applicata alle email in arrivo.", { nome: String(r.nome ?? "") }),
                        confirmLabel: t("Elimina"),
                        variant: "destructive",
                      })
                    ) {
                      del.mutate(r.id);
                    }
                  }}
                  aria-label={t("Elimina regola {nome}", { nome: String(r.nome ?? "") })}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function RuleEditorDialog({
  editing, setEditing, onSave, saving,
}: {
  editing: Partial<EmailRegola> | null;
  setEditing: (r: Partial<EmailRegola>) => void;
  onSave: () => void;
  saving: boolean;
}) {
  const tr = useT();
  if (!editing) return null;
  const condizioni = editing.condizioni ?? [];
  const azioni = editing.azioni ?? [];

  const upd = (patch: Partial<EmailRegola>) => setEditing({ ...editing, ...patch });
  const updCond = (i: number, patch: Partial<Condizione>) =>
    upd({ condizioni: condizioni.map((c, idx) => idx === i ? { ...c, ...patch } : c) });
  const updAz = (i: number, patch: Partial<Azione>) =>
    upd({ azioni: azioni.map((a, idx) => idx === i ? { ...a, ...patch } : a) });

  return (
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Zap className="h-5 w-5 text-violet-500" />
          {editing.id ? tr("Modifica regola") : tr("Nuova regola")}
        </DialogTitle>
      </DialogHeader>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="text-xs font-medium text-muted-foreground">{tr("Nome regola")}</label>
            <Input value={editing.nome ?? ""} onChange={(e) => upd({ nome: e.target.value })}
              placeholder={tr("es. Preventivi Edil Forniture")} className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">{tr("Priorità (basso = prima)")}</label>
            <Input type="number" value={editing.priorita ?? 100} onChange={(e) => upd({ priorita: Number(e.target.value) })} className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">{tr("Combinatore condizioni")}</label>
            <Select value={editing.combinatore ?? "AND"} onValueChange={(v) => upd({ combinatore: v as "AND" | "OR" })}>
              <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="AND">{tr("Tutte (AND)")}</SelectItem>
                <SelectItem value="OR">{tr("Almeno una (OR)")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Condizioni */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Se l'email…")}</label>
            <Button variant="ghost" size="sm" className="h-7 gap-1"
              onClick={() => upd({ condizioni: [...condizioni, { campo: "oggetto", operatore: "contiene", valore: "" }] })}>
              <Plus className="h-3.5 w-3.5" /> {tr("Condizione")}
            </Button>
          </div>
          <div className="space-y-2">
            {condizioni.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select value={c.campo} onValueChange={(v) => updCond(i, { campo: v as CampoCondizione })}>
                  <SelectTrigger className="h-9 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{CAMPI.map((f) => <SelectItem key={f.value} value={f.value}>{tr(f.label)}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={c.operatore} onValueChange={(v) => updCond(i, { operatore: v as OperatoreCondizione })}>
                  <SelectTrigger className="h-9 w-32"><SelectValue /></SelectTrigger>
                  <SelectContent>{OPERATORI.map((o) => <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>)}</SelectContent>
                </Select>
                <Input value={c.valore} onChange={(e) => updCond(i, { valore: e.target.value })} placeholder={tr("valore")} className="h-9 flex-1" />
                {condizioni.length > 1 && (
                  <Button aria-label={tr("Elimina")} variant="ghost" size="icon" className="h-9 w-9 text-destructive shrink-0"
                    onClick={() => upd({ condizioni: condizioni.filter((_, idx) => idx !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Azioni */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("…allora fai")}</label>
              <p className="text-[11px] text-muted-foreground">{tr("Senza «Assegna categoria» la categoria la sceglie la classificazione automatica.")}</p>
            </div>
            <Button variant="ghost" size="sm" className="h-7 gap-1"
              onClick={() => upd({ azioni: [...azioni, { tipo: "priorita", valore: "alta" }] })}>
              <Plus className="h-3.5 w-3.5" /> {tr("Azione")}
            </Button>
          </div>
          <div className="space-y-2">
            {azioni.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select value={a.tipo} onValueChange={(v) => updAz(i, { tipo: v as TipoAzione, valore: defaultAzValue(v as TipoAzione) })}>
                  <SelectTrigger className="h-9 flex-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{TIPI_AZIONE.map((t) => <SelectItem key={t.value} value={t.value}>{tr(t.label)}</SelectItem>)}</SelectContent>
                </Select>
                {a.tipo === "categoria" ? (
                  <Select value={String(a.valore ?? "fornitore")} onValueChange={(v) => updAz(i, { valore: v })}>
                    <SelectTrigger className="h-9 flex-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(Object.keys(CATEGORIA_LABELS) as EmailCategoria[]).map((cat) =>
                        <SelectItem key={cat} value={cat}>{tr(CATEGORIA_LABELS[cat])}</SelectItem>)}
                    </SelectContent>
                  </Select>
                ) : a.tipo === "priorita" ? (
                  <Select value={String(a.valore ?? "alta")} onValueChange={(v) => updAz(i, { valore: v })}>
                    <SelectTrigger className="h-9 flex-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="alta">{tr("Alta")}</SelectItem>
                      <SelectItem value="media">{tr("Media")}</SelectItem>
                      <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="flex-1 text-xs text-muted-foreground px-2">{tr("nessun parametro")}</span>
                )}
                {azioni.length > 1 && (
                  <Button aria-label={tr("Elimina")} variant="ghost" size="icon" className="h-9 w-9 text-destructive shrink-0"
                    onClick={() => upd({ azioni: azioni.filter((_, idx) => idx !== i) })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button onClick={onSave} disabled={saving || !editing.nome?.trim()}>
          {saving ? tr("Salvataggio…") : tr("Salva regola")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function defaultAzValue(tipo: TipoAzione): unknown {
  switch (tipo) {
    case "categoria": return "fornitore";
    case "priorita": return "alta";
    default: return undefined;
  }
}
