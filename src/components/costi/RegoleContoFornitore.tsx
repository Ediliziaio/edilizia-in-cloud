import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { etichettaCategoria } from "@/lib/fatturazione/contoPerRiga";
import { corrispondeRicercaRicevute, terminiRicercaRicevute } from "@/lib/fatturazione/ricercaRicevute";
import { normalizeVatNumber } from "@/lib/suppliers/anagraficaFornitore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Categoria = { id: string; name: string };

export function RegoleContoFornitore({ companyId, categorie, modifica, onClose, pianoAttivo = false }: {
  companyId: string; categorie: Categoria[]; modifica: boolean; onClose: () => void; pianoAttivo?: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [cerca, setCerca] = useState("");
  const [fornitore, setFornitore] = useState("");
  const [categoria, setCategoria] = useState<{ attesa: string; scelta: string } | null>(null);
  // «Costo generale»: dichiarato da una persona, i costi di questo fornitore sono spese generali e
  // non vanno su una commessa. Serve alla registrazione automatica delle fatture ricevute: senza la
  // dichiarazione, una fattura senza commessa resta a mano (docs/automazioni-acquisti.md, lotto 7).
  const [generaleScelto, setGeneraleScelto] = useState<boolean | null>(null);
  const [regolaCambiata, setRegolaCambiata] = useState(false);
  const chiave = ["fornitori-conti-costo", companyId];
  const archivio = () => supabase.from("fornitori_conti_costo");
  const regole = useQuery({
    queryKey: chiave,
    queryFn: () => tutteLePagine((da, a) => archivio().select("fornitore_id,categoria_id,costo_generale")
      .eq("company_id", companyId).order("fornitore_id").range(da, a)),
  });
  const fornitori = useQuery({
    queryKey: ["fornitori-regole-costi", companyId],
    queryFn: () => tutteLePagine((da, a) => supabase.from("suppliers")
      .select("id,name,vat_number,fiscal_code").eq("company_id", companyId).order("name").order("id").range(da, a)),
  });
  const rigaCorrente = regole.data?.find(r => r.fornitore_id === fornitore);
  const corrente = rigaCorrente?.categoria_id ?? "";
  const generaleCorrente = rigaCorrente?.costo_generale === true;
  const assegnata = categoria?.scelta ?? corrente;
  const generale = generaleScelto ?? generaleCorrente;
  const salva = useMutation({
    mutationFn: async ({ attesa, selezionata, generale: spese }: { attesa: string; selezionata: string | null; generale: boolean }) => {
      if (!attesa && selezionata) {
        const { error } = await archivio().insert({ company_id: companyId, fornitore_id: fornitore, categoria_id: selezionata, costo_generale: spese });
        if (error?.code === "23505") return false;
        if (error) throw error;
        return true;
      }
      const modificaRegola = selezionata ? archivio().update({ categoria_id: selezionata, costo_generale: spese }) : archivio().delete();
      const { data, error } = await modificaRegola.eq("company_id", companyId).eq("fornitore_id", fornitore)
        .eq("categoria_id", attesa).select("fornitore_id").maybeSingle();
      if (error) throw error;
      return !!data;
    },
    onSuccess: async (applicata, { selezionata }) => {
      await qc.invalidateQueries({ queryKey: chiave });
      setCategoria(null);
      setGeneraleScelto(null);
      setRegolaCambiata(!applicata);
      if (applicata) toast.success(selezionata ? t("Conto predefinito salvato") : t("Regola rimossa"));
    },
    onError: () => toast.error(t("Regola non salvata. Verifica i permessi e riprova.")),
  });
  const scegli = (id: string) => { setFornitore(id); setCategoria(null); setGeneraleScelto(null); setRegolaCambiata(false); };
  const termini = terminiRicercaRicevute(cerca);
  const numeroFiscale = /\d/.test(cerca) ? normalizeVatNumber(cerca) : "";
  const numeroCorrisponde = (valore: string | null) => !!valore && !!numeroFiscale
    && normalizeVatNumber(valore).replace(/^IT(?=\d)/, "").includes(numeroFiscale.replace(/^IT(?=\d)/, ""));
  const filtrati = (fornitori.data ?? []).filter(f =>
    f.id === fornitore || corrispondeRicercaRicevute(termini, [f.name, f.vat_number, f.fiscal_code])
    || numeroCorrisponde(f.vat_number) || numeroCorrisponde(f.fiscal_code));
  const stati = new Map((regole.data ?? []).map(r => [r.fornitore_id, r.categoria_id]));
  const generali = new Set((regole.data ?? []).filter(r => r.costo_generale).map(r => r.fornitore_id));
  const attive = (fornitori.data ?? []).filter(f => stati.has(f.id));
  const carica = fornitori.isLoading || regole.isLoading;
  const errore = fornitori.isError || regole.isError;
  const bloccato = !modifica || salva.isPending;
  return <Dialog open onOpenChange={open => { if (!open && !salva.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{t("Conto predefinito per fornitore")}</DialogTitle>
        <DialogDescription>{pianoAttivo ? t("Con il piano dei conti, scegli il conto su una fattura e conferma che vale anche per le prossime del fornitore. Le categorie precedenti restano conservate.") : t("Il conto si applica alle nuove fatture del fornitore e alle ricevute appena collegate, se sono ancora da contabilizzare e senza conto.")}</DialogDescription>
      </DialogHeader>
      {carica && <p role="status" className="text-sm">{t("Carico fornitori e regole…")}</p>}
      {errore && <p role="alert" className="text-sm">{t("Fornitori o regole non disponibili.")} <button type="button" className="underline" onClick={() => { void fornitori.refetch(); void regole.refetch(); }}>{t("Riprova")}</button></p>}
      {pianoAttivo && <a className="text-sm text-primary underline" href="/azienda/documenti/fatture-ricevute">{t("Apri fatture ricevute")}</a>}
      {!errore && !carica && <>
        {modifica && !pianoAttivo && <div className="grid gap-3 rounded-md border p-3">
          <div className="space-y-1">
            <Label htmlFor="regola-cerca-fornitore">{t("Cerca fornitore")}</Label>
            <Input id="regola-cerca-fornitore" placeholder={t("Nome, partita IVA o codice fiscale")} value={cerca} onChange={e => setCerca(e.target.value)} disabled={bloccato} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="regola-fornitore">{t("Fornitore")}</Label>
              <UniformSelect id="regola-fornitore" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={fornitore} onChange={e => scegli(e.target.value)} disabled={bloccato}>
                <option value="">{filtrati.length ? t("Seleziona fornitore") : t("Nessun fornitore trovato")}</option>
                {filtrati.map(f => <option key={f.id} value={f.id}>{f.name}{f.vat_number ? ` · ${f.vat_number}` : ""}</option>)}
              </UniformSelect>
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="regola-categoria">{t("Conto di costo")}</Label>
              <UniformSelect id="regola-categoria" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={assegnata}
                onChange={e => setCategoria({ attesa: categoria?.attesa ?? corrente, scelta: e.target.value })} disabled={bloccato || !fornitore}>
                <option value="">{t("Seleziona conto")}</option>
                {categorie.map(c => <option key={c.id} value={c.id}>{etichettaCategoria(c.name)}</option>)}
              </UniformSelect>
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox id="regola-costo-generale" checked={generale} disabled={bloccato || !fornitore}
              onCheckedChange={v => setGeneraleScelto(v === true)} />
            <span>
              {t("I costi di questo fornitore sono spese generali: non vanno su una commessa.")}
              <span className="block text-xs text-muted-foreground">
                {t("Serve alla registrazione automatica: una sua fattura senza commessa si registra da sé solo se questo è dichiarato.")}
              </span>
            </span>
          </label>
          {!categorie.length && <p className="text-sm text-muted-foreground">{t("Aggiungi il conto in Categorie costi per poterlo selezionare.")}</p>}
          {regolaCambiata && <p role="alert" className="text-sm text-destructive">
            {t("La regola è cambiata o non è più modificabile. Controlla il conto attuale prima di riprovare.")}
          </p>}
          <div className="flex justify-end gap-2">
            {corrente && <Button variant="outline" size="sm" disabled={bloccato} onClick={() => salva.mutate({ attesa: categoria?.attesa ?? corrente, selezionata: null, generale: false })}>{t("Rimuovi regola")}</Button>}
            <Button size="sm" disabled={bloccato || !fornitore || !assegnata || (assegnata === corrente && generale === generaleCorrente)}
              onClick={() => salva.mutate({ attesa: categoria?.attesa ?? corrente, selezionata: assegnata, generale })}>{t("Salva regola")}</Button>
          </div>
        </div>}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{pianoAttivo ? t("Regole storiche conservate") : t("Regole attive")}</h3>
          {attive.length ? <ul className="divide-y rounded-md border">
            {attive.map(f => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>{f.name}</span>
              <span className="text-muted-foreground">
                {etichettaCategoria(categorie.find(c => c.id === stati.get(f.id))?.name ?? "—")}
                {generali.has(f.id) && <span className="ml-2 text-xs">{t("· spese generali")}</span>}
              </span>
              {modifica && !pianoAttivo && <Button variant="ghost" size="sm" disabled={bloccato} onClick={() => scegli(f.id)}>{t("Modifica")}</Button>}
            </li>)}
          </ul> : <p className="text-sm text-muted-foreground">{t("Nessuna regola visibile per i fornitori di questa azienda.")}</p>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
