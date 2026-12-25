/**
 * Scomposizioni: come una voce di computo (o un simbolo di tavola) diventa
 * materiali da comprare. Es. 1 «punto presa» = 1 scatola 503, 1 frutto,
 * 1 placca, 18 m di cavo, 15 m di corrugato. Le proposte dell'AI arrivano
 * spente: le approva chi valida i materiali.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, BookOpen, CheckCircle2, Plus, Sparkles, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBomAuthorization } from "@/hooks/useBomAuthorization";
import { bomCommand,bomDecompositions } from "@/lib/authorization/bomCommands";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ETICHETTA_AMBITO, SCOMPOSIZIONI_STANDARD, vociPerImport, type AmbitoStandard } from "@/lib/distinta/scomposizioniStandard";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { isTemporarySnapshotError } from "@/lib/authorization/snapshotError";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Componente {
  id?: string;
  descrizione: string;
  specifiche: string | null;
  unita_misura: string;
  quantita_per_unita: number;
  sfrido_percentuale: number;
  categoria: string | null;
  ordine?: number;
  /** Costo indicativo per unità del materiale: ultima fonte del prezzo proposto. */
  prezzo_unitario?: number | null;
}
interface Scomp {
  id?: string;
  nome: string;
  codice_prezzario: string | null;
  parole_chiave: string[];
  unita_misura: string | null;
  categoria: string | null;
  attiva: boolean;
  origine: "manuale" | "ai" | "standard";
  note: string | null;
  approvata_il?: string | null;
  updated_at?: string | null;
  componenti: Componente[];
}

const vuota = (): Scomp => ({
  nome: "", codice_prezzario: null, parole_chiave: [], unita_misura: "cad", categoria: null, attiva: true, origine: "manuale", note: null,
  componenti: [{ descrizione: "", specifiche: null, unita_misura: "pz", quantita_per_unita: 1, sfrido_percentuale: 0, categoria: null }],
});

export default function ScomposizioniVoce() {
  const tr = useT();
  const telefono = useIsMobile();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? "";
  const { canEditOrders, canValidateBom, canViewCosts } = usePermissions();
  const authorization = useBomAuthorization();
  const puoScrivere = !!(canEditOrders || canValidateBom);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [filtro, setFiltro] = useState<"tutte" | "da_approvare">("tutte");
  const [cerca, setCerca] = useState("");
  const [modifica, setModifica] = useState<Scomp | null>(null);
  const [libreria, setLibreria] = useState(false);
  const [ambiti, setAmbiti] = useState<Set<AmbitoStandard>>(new Set(["elettrico", "antincendio", "climatizzazione", "fotovoltaico", "edile"]));

  const elenco = useQuery({
    queryKey: ["scomposizioni", companyId,authorization.explicit("approveDecomposition")],
    enabled: !!companyId,
    queryFn: async () => {
      if(authorization.explicit("approveDecomposition"))return await bomDecompositions(companyId) as unknown as Scomp[];
      const { data, error } = await supabase
        .from("scomposizioni_voce")
        .select("id, nome, codice_prezzario, parole_chiave, unita_misura, categoria, attiva, origine, note, approvata_il, updated_at, componenti:scomposizioni_voce_componenti(id, descrizione, specifiche, unita_misura, quantita_per_unita, sfrido_percentuale, categoria, ordine, prezzo_unitario)")
        .eq("company_id", companyId)
        .order("nome");
      if (error) throw error;
      return (data ?? []).map((s) => ({
        ...s,
        componenti: [...((s as { componenti?: Componente[] }).componenti ?? [])].sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0)),
      })) as Scomp[];
    },
  });

  // Le proposte (AI o libreria standard) mai approvate: si accendono solo con l'ok del tecnico.
  const proposta = (s: Scomp) => (s.origine === "ai" || s.origine === "standard") && !s.approvata_il;
  const sourceDenied=elenco.isError&&!isTemporarySnapshotError(elenco.error);
  const library=sourceDenied?[]:elenco.data??[];
  const knownApproval=authorization.approveDecomposition||authorization.explicit("approveDecomposition");
  const daApprovare = library.filter((s) => proposta(s) && !s.attiva);
  const visibili = useMemo(() => {
    const t = cerca.trim().toLowerCase();
    return (filtro === "da_approvare" ? daApprovare : library).filter((s) =>
      !t || s.nome.toLowerCase().includes(t) || (s.codice_prezzario ?? "").toLowerCase().includes(t) || s.parole_chiave.some((p) => p.toLowerCase().includes(t)));
  }, [library, filtro, cerca, daApprovare]);

  const salva = useMutation({
    mutationFn: async (s: Scomp) => {
      const testata = {
        company_id: companyId, nome: s.nome.trim(), codice_prezzario: s.codice_prezzario?.trim() || null,
        parole_chiave: s.parole_chiave.map((p) => p.trim()).filter(Boolean), unita_misura: s.unita_misura || null,
        categoria: s.categoria || null, attiva: s.attiva, note: s.note,
      };
      let id = s.id;
      if (id) {
        const { error } = await supabase.from("scomposizioni_voce").update(testata).eq("id", id);
        if (error) throw error;
        const { error: e2 } = await supabase.from("scomposizioni_voce_componenti").delete().eq("scomposizione_id", id);
        if (e2) throw e2;
      } else {
        const { data, error } = await supabase.from("scomposizioni_voce").insert(testata).select("id").single();
        if (error) throw error;
        id = data.id;
      }
      const componenti = s.componenti.filter((c) => c.descrizione.trim() && Number(c.quantita_per_unita) > 0);
      if (componenti.length) {
        const { error } = await supabase.from("scomposizioni_voce_componenti").insert(componenti.map((c, i) => ({
          scomposizione_id: id!, company_id: companyId, ordine: i, descrizione: c.descrizione.trim(), specifiche: c.specifiche || null,
          unita_misura: c.unita_misura || "pz", quantita_per_unita: Number(c.quantita_per_unita), sfrido_percentuale: Number(c.sfrido_percentuale) || 0,
          categoria: c.categoria || null,
          prezzo_unitario: c.prezzo_unitario != null && Number(c.prezzo_unitario) > 0 ? Number(c.prezzo_unitario) : null,
        })));
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success(tr("Scomposizione salvata")); setModifica(null); qc.invalidateQueries({ queryKey: ["scomposizioni"] }); },
    onError: (e) => toast.error(tr("Non salvata"), { description: messaggioErrore(e) }),
  });

  const attiva = useMutation({
    mutationFn: async (p: { id: string; attiva: boolean }) => {
      const existing = elenco.data?.find(s => s.id === p.id);
      if (p.attiva && existing && proposta(existing)) {
        if (!authorization.approveDecomposition) throw Error("Approvazione della scomposizione non autorizzata.");
        if (authorization.explicit("approveDecomposition")) { await bomCommand("decomposition",p.id,"approva",existing.updated_at??null); return; }
      }
      const { error } = await supabase.from("scomposizioni_voce").update({ attiva: p.attiva }).eq("id", p.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["scomposizioni"] }),
    onError: (e) => toast.error(messaggioErrore(e)),
  });
  const approvaTutte = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!authorization.approveDecomposition) throw Error("Approvazione della scomposizione non autorizzata.");
      if (authorization.explicit("approveDecomposition")) {
        for (const id of ids) await bomCommand("decomposition",id,"approva",elenco.data?.find(s=>s.id===id)?.updated_at??null);
        return;
      }
      const { error } = await supabase.from("scomposizioni_voce").update({ attiva: true }).in("id", ids);
      if (error) throw error;
    },
    onSuccess: (_d, ids) => { toast.success(tr("{n} scomposizioni approvate: da ora si usano per generare i materiali", { n: ids.length })); qc.invalidateQueries({ queryKey: ["scomposizioni"] }); },
    onError: (e) => toast.error(tr("Non approvate"), { description: messaggioErrore(e) }),
  });
  const importa = useMutation({
    mutationFn: async (scelti: AmbitoStandard[]) => {
      const { data, error } = await supabase.rpc("scomposizioni_importa_standard", { p_company: companyId, p_voci: vociPerImport(scelti) as never });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (n) => {
      setLibreria(false);
      qc.invalidateQueries({ queryKey: ["scomposizioni"] });
      if (n === 0) toast.info(tr("La libreria standard c'è già tutta: niente da aggiungere"));
      else toast.success(tr("{n} scomposizioni aggiunte dalla libreria standard", { n: String(n ?? "") }), { description: tr("Sono spente: il tecnico le controlla e le approva una per una o tutte insieme.") });
      setFiltro("da_approvare");
    },
    onError: (e) => toast.error(tr("Libreria non aggiunta"), { description: messaggioErrore(e) }),
  });
  const elimina = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("scomposizioni_voce").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["scomposizioni"] }),
  });

  const aggiornaComp = (i: number, patch: Partial<Componente>) =>
    modifica && setModifica({ ...modifica, componenti: modifica.componenti.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-3 max-md:space-y-3 max-md:p-0 sm:p-6">
      {telefono ? <TestataScheda titolo={tr("Scomposizioni in materiali")} icona={BookOpen}
        altre={puoScrivere ? [{ etichetta: tr("Aggiungi la libreria standard"), icona: BookOpen, onSelect: () => setLibreria(true) }] : []}
        nuovo={puoScrivere ? { etichetta: tr("Nuova scomposizione"), onClick: () => setModifica(vuota()) } : undefined} /> : <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <button type="button" onClick={() => navigate(-1)} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:underline"><ArrowLeft className="h-3 w-3" /> {tr("Indietro")}</button>
          <h1 className="text-xl font-semibold">{tr("Scomposizioni in materiali")}</h1>
          <p className="text-sm text-slate-600">{tr("Per ogni lavorazione del computo (o simbolo delle tavole), i materiali da comprare per una unità.")}</p>
        </div>
        {puoScrivere && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setLibreria(true)}><BookOpen className="mr-1.5 h-4 w-4" /> {tr("Aggiungi la libreria standard")}</Button>
            <Button onClick={() => setModifica(vuota())}><Plus className="mr-1.5 h-4 w-4" /> {tr("Nuova scomposizione")}</Button>
          </div>
        )}
      </div>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border bg-white p-0.5 text-sm">
          <button type="button" className={`rounded px-3 py-1 ${filtro === "tutte" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : ""}`} onClick={() => setFiltro("tutte")}>{tr("Tutte")}</button>
          <button type="button" className={`rounded px-3 py-1 ${filtro === "da_approvare" ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300" : ""}`} onClick={() => setFiltro("da_approvare")}>{tr("Da approvare ({n})", { n: daApprovare.length })}</button>
        </div>
        {filtro === "da_approvare" && knownApproval && daApprovare.length > 1 && (
          <Button size="sm" className="h-9" disabled={approvaTutte.isPending || !authorization.approveDecomposition} onClick={() => approvaTutte.mutate(daApprovare.map((s) => s.id!))}>
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> {tr("Approva tutte ({n})", { n: daApprovare.length })}
          </Button>
        )}
        <Input className="h-9 w-64" placeholder={tr("Cerca per nome, codice, parola")} value={cerca} onChange={(e) => setCerca(e.target.value)} />
      </div>

      {elenco.isLoading ? <p className="text-sm text-slate-500">{tr("Carico…")}</p> : sourceDenied ? <p role="alert" className="text-sm text-destructive">{messaggioErrore(elenco.error)}</p> : visibili.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-white p-6 text-center text-sm text-slate-500">
          {filtro === "da_approvare" ? tr("Nessuna proposta da approvare.") : tr("Nessuna scomposizione. Creane una, o falle proporre all'AI da «Genera dal computo e dalle tavole» in una commessa.")}
        </p>
      ) : (
        <ul className="space-y-2">
          {visibili.map((s) => (
            <li key={s.id} className="rounded-lg border bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    {s.nome}
                    {s.origine === "ai" && <span className="ml-2 inline-flex items-center gap-1 rounded bg-violet-50 px-1.5 text-[11px] text-violet-800"><Sparkles className="h-3 w-3" /> AI</span>}
                    {s.origine === "standard" && <span className="ml-2 inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 text-[11px] text-sky-800"><BookOpen className="h-3 w-3" /> {tr("Libreria standard")}</span>}
                    {!s.attiva && <span className="ml-2 rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">{proposta(s) ? tr("Da approvare") : tr("Spenta")}</span>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {s.codice_prezzario ? tr("Codice {codice}", { codice: String(s.codice_prezzario ?? "") }) : tr("Parole: {parole_chiave}", { parole_chiave: s.parole_chiave.join(", ") })} {tr("· per 1")} {s.unita_misura ?? tr("unità")}
                  </p>
                  <p className="mt-1 text-xs text-slate-700">
                    {s.componenti.map((c) => `${c.quantita_per_unita.toLocaleString(intlCampo())} ${c.unita_misura} ${c.descrizione}${c.sfrido_percentuale ? ` (+${c.sfrido_percentuale}%)` : ""}`).join(" · ") || tr("Nessun componente")}
                  </p>
                  {s.note && <p className="mt-1 whitespace-pre-line text-xs text-slate-500">{s.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {proposta(s) && !s.attiva && knownApproval && (
                    <Button size="sm" className="h-8" disabled={!authorization.approveDecomposition || attiva.isPending} onClick={() => attiva.mutate({ id: s.id!, attiva: true })}><CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> {tr("Approva")}</Button>
                  )}
                  {puoScrivere && !proposta(s) && (
                    <Switch checked={s.attiva} onCheckedChange={(v) => attiva.mutate({ id: s.id!, attiva: v })} aria-label={tr("Usa {importo}", { importo: String(s.nome ?? "") })} />
                  )}
                  {puoScrivere && <Button size="sm" variant="outline" className="h-8" onClick={() => setModifica(s)}>{tr("Modifica")}</Button>}
                  {puoScrivere && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr("Elimina {nome}", { nome: String(s.nome ?? "") })} onClick={() => elimina.mutate(s.id!)}><Trash2 className="h-4 w-4" /></Button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={libreria} onOpenChange={setLibreria}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Aggiungi la libreria standard")}</DialogTitle>
            <DialogDescription>
              {tr("Scomposizioni già pronte con materiali, quantità medie, sfridi e specifiche da capitolato. Entrano spente: valgono solo dopo l'approvazione del tecnico, e puoi correggerle. Quelle già aggiunte non si duplicano.")}
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-medium">{tr("Impianti")}</legend>
            {(Object.keys(ETICHETTA_AMBITO) as AmbitoStandard[]).map((a) => (
              <label key={a} className="flex items-center gap-2">
                <Checkbox checked={ambiti.has(a)} onCheckedChange={(v) => { const n = new Set(ambiti); if (v) n.add(a); else n.delete(a); setAmbiti(n); }} />
                {tr(ETICHETTA_AMBITO[a])} <span className="text-xs text-slate-500">{tr("({n} voci)", { n: SCOMPOSIZIONI_STANDARD.filter((s) => s.ambito === a).length })}</span>
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setLibreria(false)}>{tr("Annulla")}</Button>
            <Button disabled={!ambiti.size || importa.isPending} onClick={() => importa.mutate([...ambiti])}>
              {importa.isPending ? tr("Aggiungo…") : tr("Aggiungi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!modifica} onOpenChange={(o) => !o && setModifica(null)}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{modifica?.id ? tr("Modifica scomposizione") : tr("Nuova scomposizione")}</DialogTitle></DialogHeader>
          {modifica && (
            <div className="space-y-3 text-sm">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1"><span className="font-medium">{tr("Nome")}</span>
                  <Input value={modifica.nome} onChange={(e) => setModifica({ ...modifica, nome: e.target.value })} placeholder="Punto presa 10/16 A" /></label>
                <label className="space-y-1"><span className="font-medium">{tr("Codice di prezzario (esatto)")}</span>
                  <Input value={modifica.codice_prezzario ?? ""} onChange={(e) => setModifica({ ...modifica, codice_prezzario: e.target.value })} placeholder="es. EL.05.010" /></label>
                <label className="space-y-1"><span className="font-medium">{tr("Parole chiave (separate da virgola)")}</span>
                  <Input value={modifica.parole_chiave.join(", ")} onChange={(e) => setModifica({ ...modifica, parole_chiave: e.target.value.split(",") })} placeholder="punto presa" /></label>
                <label className="space-y-1"><span className="font-medium">{tr("Unità della voce")}</span>
                  <Input value={modifica.unita_misura ?? ""} onChange={(e) => setModifica({ ...modifica, unita_misura: e.target.value })} placeholder="cad, m, mq" /></label>
              </div>
              <div>
                <p className="mb-1 font-medium">{tr("Materiali per 1")} {modifica.unita_misura || tr("unità")}</p>
                <div className="space-y-1.5">
                  {modifica.componenti.map((c, i) => (
                    <div key={i} className="grid grid-cols-[1fr_5rem_4rem_4rem_auto] gap-1.5 sm:grid-cols-[2fr_1.5fr_5rem_4rem_4rem_auto]">
                      <Input aria-label={tr("Materiale")} value={c.descrizione} onChange={(e) => aggiornaComp(i, { descrizione: e.target.value })} placeholder="Scatola 503" />
                      <Input aria-label={tr("Specifiche")} className="hidden sm:block" value={c.specifiche ?? ""} onChange={(e) => aggiornaComp(i, { specifiche: e.target.value })} placeholder={tr("Specifiche")} />
                      <Input aria-label={tr("Quantità per unità")} inputMode="decimal" value={String(c.quantita_per_unita)} onChange={(e) => aggiornaComp(i, { quantita_per_unita: Number(e.target.value.replace(",", ".")) || 0 })} />
                      <Input aria-label={tr("Unità")} value={c.unita_misura} onChange={(e) => aggiornaComp(i, { unita_misura: e.target.value })} />
                      <Input aria-label={tr("Sfrido %")} inputMode="decimal" value={String(c.sfrido_percentuale)} onChange={(e) => aggiornaComp(i, { sfrido_percentuale: Number(e.target.value.replace(",", ".")) || 0 })} title={tr("Sfrido %")} />
                      <Button size="icon" variant="ghost" aria-label={tr("Togli")} onClick={() => setModifica({ ...modifica, componenti: modifica.componenti.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
                      {canViewCosts && (
                        <label className="col-span-full flex items-center gap-2 text-xs text-slate-600">
                          {tr("Costo indicativo € per")} {c.unita_misura || tr("unità")}
                          <Input aria-label={tr("Costo indicativo")} inputMode="decimal" className="h-7 w-24" value={c.prezzo_unitario != null ? String(c.prezzo_unitario) : ""}
                            onChange={(e) => { const v = e.target.value.replace(",", ".").trim(); aggiornaComp(i, { prezzo_unitario: v ? Number(v) || null : null }); }} placeholder={tr("facoltativo")} />
                        </label>
                      )}
                    </div>
                  ))}
                </div>
                <Button size="sm" variant="outline" className="mt-2" onClick={() => setModifica({ ...modifica, componenti: [...modifica.componenti, { ...vuota().componenti[0] }] })}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> {tr("Aggiungi materiale")}
                </Button>
                <p className="mt-1 text-xs text-slate-500">{tr("Colonne: materiale · specifiche · quantità per unità · unità · sfrido %.")}</p>
              </div>
              <label className="block space-y-1"><span className="font-medium">{tr("Note")}</span>
                <Textarea rows={2} value={modifica.note ?? ""} onChange={(e) => setModifica({ ...modifica, note: e.target.value })} /></label>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setModifica(null)}>{tr("Annulla")}</Button>
            <Button disabled={!modifica?.nome.trim() || salva.isPending || (!modifica?.codice_prezzario?.trim() && !modifica?.parole_chiave.some((p) => p.trim()))}
              onClick={() => modifica && salva.mutate(modifica)}>{tr("Salva")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
