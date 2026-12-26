/** Le voci che l'azienda usa nei rapportini: si attivano qui, con unità, costo e vendita già pronti. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { MessaggioPerUtente, motivoDelRifiuto, righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

interface Voce { id: string; nome: string; unita: string; costo_unitario: number | null; vendita_unitaria: number | null; attivo: boolean; ordine: number }
const db = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Vuoto = nessun prezzo (null). Ciò che non è un numero è `undefined`: prima diventava vuoto e il prezzo salvato spariva. */
function leggiPrezzo(testo: string): number | null | undefined {
  const v = testo.replace(/[€\s]/g, "");
  if (!v) return null;
  const n = Number((/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(v) ? v.replace(/\./g, "") : v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
const inTesto = (n: number | null) => n == null ? "" : String(n).replace(".", ",");

function CampoPrezzo({ nome, segnaposto, valore, disabled, onSalva }: { nome: string; segnaposto: string; valore: number | null; disabled: boolean; onSalva: (n: number | null) => void }) {
  const t = useT();
  const [testo, setTesto] = useState(inTesto(valore));
  const esci = () => {
    const n = leggiPrezzo(testo);
    if (n === undefined) { setTesto(inTesto(valore)); toast.error(t("Scrivi un prezzo valido"), { description: t("È rimasto il valore di prima.") }); return; }
    if (n !== valore) onSalva(n);
  };
  return <Input aria-label={nome} inputMode="decimal" placeholder={segnaposto} disabled={disabled} className="col-span-2 h-9 text-right tabular-nums sm:col-span-1" value={testo} onChange={(e) => setTesto(e.target.value)} onBlur={esci} />;
}

function RigaVoce({ voce, puoModificare, onSalva, onTogli }: { voce: Voce; puoModificare: boolean; onSalva: (c: Partial<Voce>) => void; onTogli: () => void }) {
  const t = useT();
  const [nome, setNome] = useState(voce.nome);
  const [unita, setUnita] = useState(voce.unita);
  return (
    <li className="grid grid-cols-6 items-center gap-1.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_6rem_auto_auto]">
      <Input aria-label={t("Nome voce")} disabled={!puoModificare} className="col-span-5 h-9 sm:col-span-1" value={nome} onChange={(e) => setNome(e.target.value)} onBlur={() => { if (!nome.trim()) setNome(voce.nome); else if (nome.trim() !== voce.nome) onSalva({ nome: nome.trim() }); }} />
      <Input aria-label={t("Unità")} disabled={!puoModificare} className="col-span-1 h-9 px-2" value={unita} onChange={(e) => setUnita(e.target.value)} onBlur={() => unita !== voce.unita && onSalva({ unita: unita.trim() || "cad" })} />
      <CampoPrezzo key={`c${voce.costo_unitario}`} nome={t("Costo")} segnaposto={t("Costo €")} valore={voce.costo_unitario} disabled={!puoModificare} onSalva={(n) => onSalva({ costo_unitario: n })} />
      <CampoPrezzo key={`v${voce.vendita_unitaria}`} nome={t("Vendita")} segnaposto={t("Vendita €")} valore={voce.vendita_unitaria} disabled={!puoModificare} onSalva={(n) => onSalva({ vendita_unitaria: n })} />
      <Switch aria-label={t("Attiva {nome}", { nome: String(voce.nome ?? "") })} disabled={!puoModificare} checked={voce.attivo} onCheckedChange={(v) => onSalva({ attivo: v })} />
      {puoModificare && <button type="button" aria-label={t("Elimina {nome}", { nome: String(voce.nome ?? "") })} onClick={onTogli} className="tap-compact col-start-6 row-start-1 inline-flex h-9 w-9 sm:col-start-auto sm:row-start-auto items-center justify-center justify-self-end rounded-md text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>}
    </li>
  );
}

export default function VociRapportinoConfig() {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const canEditSettingsOrders = permessi.canEditSettingsOrders && !azioneNegata(permessi, "can_view_settings_orders.5", false);
  const companyId = effectiveCompany?.id;
  const [nuovo, setNuovo] = useState("");
  /** Un salvataggio rifiutato fa ripartire le righe dai valori veri: il campo non resta con un prezzo mai salvato. */
  const [rifiuti, setRifiuti] = useState(0);
  const chiave = ["rapportino-voci-modello", companyId];
  const voci = useQuery({
    queryKey: chiave, enabled: !!companyId,
    queryFn: async (): Promise<{ voci: Voce[]; aMano: boolean }> => {
      const [a, b] = await Promise.all([
        db.from("rapportino_voci_modello").select("*").eq("company_id", companyId).order("ordine").order("created_at"),
        db.from("rapportino_voci_impostazioni").select("a_mano").eq("company_id", companyId).maybeSingle(),
      ]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      return { voci: a.data ?? [], aMano: b.data?.a_mano ?? true };
    },
  });
  const aggiorna = (): void => { void qc.invalidateQueries({ queryKey: chiave }); };
  const errore = (e: unknown) => { setRifiuti((n) => n + 1); toast.error(motivoDelRifiuto(e, t("Non sono riuscito a salvare: riprova."))); };
  const toccata = (righe: unknown) => { if (righeToccate(righe as never) === 0) throw new MessaggioPerUtente(t("Non hai il permesso di cambiare queste scelte: le cambia chi ha «Configurazione Ordini» in modifica.")); };
  const salva = useMutation({ mutationFn: async ({ id, campi }: { id: string; campi: Partial<Voce> }) => { const { data, error } = await db.from("rapportino_voci_modello").update(campi).eq("id", id).select("id"); if (error) throw error; toccata(data); }, onSuccess: aggiorna, onError: errore });
  const togli = useMutation({ mutationFn: async (id: string) => { const { data, error } = await db.from("rapportino_voci_modello").delete().eq("id", id).select("id"); if (error) throw error; toccata(data); }, onSuccess: aggiorna, onError: errore });
  const aggiungi = useMutation({
    mutationFn: async () => { const { error } = await db.from("rapportino_voci_modello").insert({ company_id: companyId, nome: nuovo.trim(), ordine: voci.data?.voci.length ?? 0 }); if (error) throw error; },
    onSuccess: () => { setNuovo(""); aggiorna(); }, onError: errore,
  });
  const aMano = useMutation({ mutationFn: async (v: boolean) => { const { error } = await db.from("rapportino_voci_impostazioni").upsert({ company_id: companyId, a_mano: v, updated_at: new Date().toISOString() }); if (error) throw error; }, onSuccess: aggiorna, onError: errore });

  return (
    <SezioneImpostazione id="voci-rapportino" titolo={t("Voci del rapportino")}
      descrizione={t("Trasporti, noli, smaltimenti: chi compila le sceglie, con costo e vendita già pronti. Si salva subito.")}>
      {voci.isError ? <ScelteNonLette onRiprova={() => void voci.refetch()} /> : <div className="space-y-2 px-4 py-3 text-sm">
        {(voci.data?.voci.length ?? 0) > 0 && <ul className="divide-y">{voci.data!.voci.map((v) => <RigaVoce key={`${v.id}-${rifiuti}`} voce={v} puoModificare={canEditSettingsOrders} onSalva={(campi) => salva.mutate({ id: v.id, campi })} onTogli={() => { if (window.confirm(t("Eliminare «{nome}» dalle voci del rapportino?", { nome: v.nome }))) togli.mutate(v.id); }} />)}</ul>}
        {canEditSettingsOrders && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (nuovo.trim()) aggiungi.mutate(); }}>
            <Input aria-label={t("Nuova voce")} placeholder={t("Nuova voce (es. Trasporto macerie)")} className="h-9 sm:max-w-sm" value={nuovo} onChange={(e) => setNuovo(e.target.value)} />
            <Button type="submit" size="sm" variant="outline" className="h-9 shrink-0" disabled={!nuovo.trim() || aggiungi.isPending}><Plus className="mr-1 h-3.5 w-3.5" />{t("Aggiungi")}</Button>
          </form>
        )}
        <label className="flex items-center justify-between gap-3 border-t pt-2">
          <span>{t("Permetti anche voci scritte a mano nel rapportino")}</span>
          <Switch disabled={!canEditSettingsOrders || !voci.data || aMano.isPending} checked={voci.data?.aMano ?? true} onCheckedChange={(v) => aMano.mutate(v)} />
        </label>
      </div>}
    </SezioneImpostazione>
  );
}
