import { useId, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { statoPresenzaHr } from "@/lib/personale/presenze";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import type { CellaMensile } from "@/lib/personale/hrMensile";

export function HrMensileRettifica({ profiloId, giorno, cella, inizialmenteAperto = false, onSaved, onCancel, onPendingChange }: {
  profiloId: string; giorno: string; cella?: CellaMensile; inizialmenteAperto?: boolean;
  onSaved?: () => void; onCancel?: () => void; onPendingChange?: (pending: boolean) => void;
}) {
  const t = useT();
  const id = useId();
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(inizialmenteAperto);
  const g = cella?.giornata;
  const [stato, setStato] = useState<string>(g?.stato ?? "presente");
  // Senza giornata consolidata si parte dalle ore già approvate sui cantieri: l'ufficio
  // conferma quello che il cantiere ha registrato invece di ribatterlo a mano.
  const oreDaCantiere = (cella?.oreCantiere ?? []).filter(r => !r.pending)
    .reduce((n, r) => (Math.round(n * 100) + Math.round(r.hours * 100)) / 100, 0);
  const [ore, setOre] = useState(g?.ore_lavorate != null ? String(g.ore_lavorate)
    : oreDaCantiere > 0 ? String(oreDaCantiere) : "");
  const [straordinario, setStraordinario] = useState(String(g?.ore_straordinario ?? 0));
  const [entrata, setEntrata] = useState(g?.prima_entrata?.slice(0, 5) ??
    cella?.timbrature.find(p => p.tipo === "entrata")?.ora_evento?.slice(0, 5) ?? "");
  const [uscita, setUscita] = useState(g?.ultima_uscita?.slice(0, 5) ??
    cella?.timbrature.filter(p => p.tipo === "uscita").at(-1)?.ora_evento?.slice(0, 5) ?? "");
  const [motivo, setMotivo] = useState("");
  const azione = useMutation({
    onMutate: () => { onPendingChange?.(true); },
    onSettled: () => { onPendingChange?.(false); },
    mutationFn: async () => {
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      const { error } = await supabase.rpc("hr_rettifica_giornata" as never, {
        p_company: companyId, p_profilo: profiloId, p_data: giorno,
        p_versione: g?.updated_at ?? null, p_stato: stato,
        p_ore: Number(ore), p_straordinario: Number(straordinario),
        p_entrata: entrata || null, p_uscita: uscita || null, p_motivo: motivo.trim(),
      } as never);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await Promise.all(["hr-giornate", "hr-month-closure", "hr-labor-reconciliation"].map(key =>
        qc.invalidateQueries({ queryKey: [key] })));
      setAperto(false);
      toast.success(t("Giornata HR aggiornata"));
      onSaved?.();
    },
  });
  const registra = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    azione.mutate();
  };

  if (!aperto) return <Button size="sm" variant="outline" onClick={() => setAperto(true)}>
    {g ? t("Rettifica giornata HR") : oreDaCantiere > 0 ? t("Consolida le ore del cantiere") : t("Registra giornata HR")}
  </Button>;
  const stati = [...new Set([g?.stato ?? "presente", "presente", "assente"])];
  return <form className="space-y-3 rounded-lg border p-3" onSubmit={registra}>
    <h4 className="font-medium">{t("Aggiorna giornata HR")}</h4>
    <p className="text-muted-foreground">{t("Il motivo e i valori precedenti sono registrati nello storico. Per ferie e permessi usa la relativa sezione nelle Presenze.")}</p>
    <fieldset className="grid gap-3 sm:grid-cols-2" disabled={azione.isPending}>
      <div className="space-y-1">
        <Label htmlFor={`${id}-stato`}>{t("Stato della giornata")}</Label>
        <UniformSelect id={`${id}-stato`} value={stato} onChange={event => setStato(event.target.value)}>
          {stati.map(s => <option value={s} key={s}>{t(statoPresenzaHr(s).label)}</option>)}
        </UniformSelect>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-ore`}>{t("Ore lavorate totali")}</Label>
        <Input id={`${id}-ore`} type="number" step=".01" min="0" max="24" required value={ore} onChange={event => setOre(event.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-straordinario`}>{t("Ore straordinarie incluse")}</Label>
        <Input id={`${id}-straordinario`} type="number" step=".01" min="0" max={ore || "24"} required value={straordinario}
          onChange={event => setStraordinario(event.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-entrata`}>{t("Entrata consolidata")}</Label>
        <Input id={`${id}-entrata`} type="time" value={entrata} onChange={event => setEntrata(event.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-uscita`}>{t("Uscita consolidata")}</Label>
        <Input id={`${id}-uscita`} type="time" value={uscita} onChange={event => setUscita(event.target.value)} />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-motivo`}>{t("Motivo della rettifica")}</Label>
        <Textarea id={`${id}-motivo`} value={motivo} onChange={event => setMotivo(event.target.value)} required minLength={5} maxLength={500} />
      </div>
    </fieldset>
    {azione.isError && <p role="alert" className="text-destructive">{azione.error.message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" size="sm" disabled={azione.isPending || motivo.trim().length < 5}>{t("Salva giornata HR")}</Button>
      <Button type="button" size="sm" variant="ghost" disabled={azione.isPending} onClick={() => { setAperto(false); onCancel?.(); }}>{t("Annulla")}</Button>
    </div>
  </form>;
}
