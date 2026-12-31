import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Printer } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useMagazzinoAuthorization } from "@/hooks/useMagazzinoAuthorization";
import { useWarehouseOperation } from "@/hooks/warehouse/useWarehouseOperations";
import { useWarehouseSections } from "@/hooks/useWarehouseSections";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { movementOutcomeUnknown, warehouseRpc } from "@/lib/magazzino/protocolloMovimenti";
import { formattaQuantitaMovimento as fmt, quantitaScrittaOZero } from "@/lib/magazzino/quantitaMovimento";
import { giornoIt, pdfTavola, tavolaFoglioConta } from "@/lib/magazzino/stampaRimanenze";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { cn } from "@/lib/utils";

type StatoRiga = "da_contare" | "contata" | "da_ricontare" | "applicata";
interface RigaConta {
  id: string; stock_item_id: string; nome: string; codice: string | null; barcode: string | null; zona: string | null; unita: string | null;
  matricole: boolean; impronta: string; stato: StatoRiga; contata: number | null; matricole_contate: string[] | null;
  attesa: number | null; matricole_attese: string[] | null; differenza: number | null; valore: number | null; data_applicabile: boolean | null;
}
interface Conta {
  id: string; warehouse_id: string; magazzino: string; ambito: string | null; data_competenza: string | null; nascondi_attesa: boolean;
  stato: "aperta" | "applicata" | "annullata"; created_at: string; costi_visibili: boolean; righe: RigaConta[];
}
interface VoceElenco { id: string; magazzino: string; ambito: string | null; data_competenza: string | null; stato: "aperta" | "applicata"; created_at: string; chiusa_il: string | null; righe: number; contate: number }
interface Props { companyId: string; magazzini: { id: string; name: string }[]; magazzinoIniziale?: string | null; onClose: () => void }

const CAMPO = "mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const chiave = (companyId: string, ...resto: unknown[]) => ["warehouse", "conta", companyId, ...resto];
async function leggi<T>(rpc: string, parametri: Record<string, unknown>): Promise<T> {
  const r = await warehouseRpc(rpc, parametri);
  if (r.error) throw r.error;
  return r.data as T;
}

/** Contare un magazzino, una zona o una categoria: una finestra sola con tre passi (scelta, conta, riepilogo). */
export default function ContaMagazzino({ companyId, magazzini, magazzinoIniziale, onClose }: Props) {
  const t = useT();
  const [conta, setConta] = useState<string | null>(null);
  const [riepilogo, setRiepilogo] = useState(false);
  const indietro = () => { if (riepilogo) setRiepilogo(false); else setConta(null); };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent struttura="contenuta" className="flex flex-col sm:max-w-3xl">
        {!conta ? <Scelta companyId={companyId} magazzini={magazzini} magazzinoIniziale={magazzinoIniziale} onApri={(id, chiusa) => { setConta(id); setRiepilogo(chiusa); }} />
          : riepilogo ? <Riepilogo companyId={companyId} id={conta} onIndietro={indietro} onFine={() => { setConta(null); setRiepilogo(false); }} />
          : <Lista companyId={companyId} id={conta} onIndietro={indietro} onRiepilogo={() => setRiepilogo(true)} />}
        <span className="sr-only">{t("Conta del magazzino")}</span>
      </DialogContent>
    </Dialog>
  );
}

function Scelta({ companyId, magazzini, magazzinoIniziale, onApri }: Omit<Props, "onClose"> & { onApri: (id: string, chiusa: boolean) => void }) {
  const t = useT();
  const oggi = oggiRoma();
  const puo = useMagazzinoAuthorization().rettifica;
  const [magazzino, setMagazzino] = useState(magazzinoIniziale ?? (magazzini.length === 1 ? magazzini[0].id : ""));
  const [zona, setZona] = useState("");
  const [categoria, setCategoria] = useState("");
  const [data, setData] = useState(oggi);
  const [nascondi, setNascondi] = useState(false);
  const [esauriti, setEsauriti] = useState(false);
  const { sections } = useWarehouseSections();
  const zone = (sections as unknown as { id: string; name: string; warehouse_id: string | null }[]).filter((z) => z.warehouse_id === magazzino);
  const categorie = useQuery({
    queryKey: chiave(companyId, "categorie", magazzino), enabled: !!magazzino,
    queryFn: async () => {
      const r = await supabase.from("warehouse_stock").select("famiglia:article_families(id, nome)").eq("company_id", companyId).eq("warehouse_id", magazzino).not("article_family_id", "is", null);
      if (r.error) throw r.error;
      const nomi = new Map((r.data as unknown as { famiglia: { id: string; nome: string } | null }[]).flatMap((x) => (x.famiglia ? [[x.famiglia.id, x.famiglia.nome] as const] : [])));
      return [...nomi].sort((a, b) => a[1].localeCompare(b[1], "it"));
    },
  });
  const elenco = useQuery({ queryKey: chiave(companyId, "elenco"), staleTime: 0, retry: false, queryFn: () => leggi<VoceElenco[]>("magazzino_conte_elenco", { p_company: companyId }) });
  const apri = useWarehouseOperation("inventory-session-open");
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= oggi;
  async function inizia() {
    try {
      const r = await apri.mutateAsync({ rpc: "magazzino_conta_apri", payload: { p_company: companyId, p_warehouse: magazzino, p_section: zona || null, p_family: categoria || null, p_data: data === oggi ? null : data, p_nascondi: nascondi, p_con_esauriti: esauriti } }) as { id: string; ripresa: boolean };
      if (r.ripresa) toast.info(t("C'era già una conta aperta: la riprendi da dove era."));
      onApri(r.id, false);
    } catch (e) { toast.error(t("Conta non aperta"), { description: (e as Error).message }); }
  }
  return <>
    <DialogHeader><DialogTitle>{t("Conta del magazzino")}</DialogTitle><DialogDescription>{t("Conta quando vuoi, anche in più persone: la giacenza cambia solo quando applichi il riepilogo.")}</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
      {puo && <div className="space-y-3 rounded-lg border p-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="text-sm font-medium">{t("Magazzino")}
            <select className={CAMPO} value={magazzino} onChange={(e) => { setMagazzino(e.target.value); setZona(""); setCategoria(""); }}>
              <option value="">{t("Scegli")}</option>{magazzini.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></label>
          <label className="text-sm font-medium">{t("Vale per il giorno")}<Input type="date" max={oggi} className="mt-1 h-9" value={data} onChange={(e) => setData(e.target.value)} /></label>
          {zone.length > 0 && <label className="text-sm font-medium">{t("Zona")}
            <select className={CAMPO} value={zona} onChange={(e) => setZona(e.target.value)}><option value="">{t("Tutte")}</option>{zone.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>}
          {(categorie.data?.length ?? 0) > 0 && <label className="text-sm font-medium">{t("Categoria")}
            <select className={CAMPO} value={categoria} onChange={(e) => setCategoria(e.target.value)}><option value="">{t("Tutte")}</option>{categorie.data!.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label>}
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><Checkbox checked={nascondi} onCheckedChange={(v) => setNascondi(v === true)} />{t("Nascondi la quantità attesa")}</label>
          <label className="flex items-center gap-2"><Checkbox checked={esauriti} onCheckedChange={(v) => setEsauriti(v === true)} />{t("Conta anche gli articoli a zero")}</label>
          <Button size="sm" className="ml-auto" disabled={!magazzino || !dataValida || apri.isPending} onClick={() => void inizia()}>{t("Inizia la conta")}</Button>
        </div>
        {dataValida && data < oggi && <p className="text-xs text-muted-foreground">{t("Le differenze correggeranno le rimanenze dal {data}. Conta quello che c'è adesso: i movimenti fatti dopo restano come sono.", { data: giornoIt(data) })}</p>}
      </div>}
      {elenco.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Carico le conte…")}</p>
        : elenco.isError ? <p role="alert" className="text-sm text-destructive">{t("Conte non lette.")} <Button size="sm" variant="outline" onClick={() => void elenco.refetch()}>{t("Riprova")}</Button></p>
        : !elenco.data?.length ? <p className="text-sm text-muted-foreground">{t("Nessuna conta fatta finora.")}</p>
        : <ul className="divide-y rounded-lg border">{elenco.data.map((c) => <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{[c.magazzino, c.ambito].filter(Boolean).join(" · ")}</p>
            <p className="text-xs text-muted-foreground">{c.stato === "aperta" ? t("Aperta il {data}", { data: new Date(c.created_at).toLocaleDateString(intlCampo()) }) : t("Applicata il {data}", { data: new Date(c.chiusa_il ?? c.created_at).toLocaleDateString(intlCampo()) })}
              {" · "}{t("{contate} di {totale} contati", { contate: c.contate, totale: c.righe })}{c.data_competenza ? ` · ${t("vale per il {data}", { data: giornoIt(c.data_competenza) })}` : ""}</p></div>
          <Button size="sm" variant="outline" onClick={() => onApri(c.id, c.stato !== "aperta")}>{c.stato === "aperta" ? t("Riprendi") : t("Vedi")}</Button>
        </li>)}</ul>}
    </div>
  </>;
}

function Titolo({ c, onIndietro, sotto }: { c?: Conta; onIndietro: () => void; sotto: string }) {
  const t = useT();
  return <DialogHeader>
    <DialogTitle className="flex items-center gap-1 pr-8"><Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={t("Indietro")} onClick={onIndietro}><ArrowLeft aria-hidden="true" /></Button>
      <span className="truncate">{c ? [c.magazzino, c.ambito].filter(Boolean).join(" · ") : t("Conta del magazzino")}</span></DialogTitle>
    <DialogDescription>{sotto}</DialogDescription>
  </DialogHeader>;
}

function Lista({ companyId, id, onIndietro, onRiepilogo }: { companyId: string; id: string; onIndietro: () => void; onRiepilogo: () => void }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const puo = useMagazzinoAuthorization().rettifica;
  const qc = useQueryClient();
  const chiaveLista = chiave(companyId, id, "lista");
  const q = useQuery({ queryKey: chiaveLista, staleTime: 0, retry: false, queryFn: () => leggi<Conta>("magazzino_conta_leggi", { p_conta: id, p_riepilogo: false }) });
  const [cerca, setCerca] = useState("");
  const [soloDaContare, setSoloDaContare] = useState(false);
  const [scritte, setScritte] = useState<Record<string, string>>({});
  const [errori, setErrori] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(0);
  const inCorso = useRef(new Map<string, { testo: string; esito: Promise<boolean> }>());
  const campi = useRef(new Map<string, HTMLElement>());
  // Se la rete cade a metà, lo stesso salvataggio riparte con la stessa chiave.
  const richieste = useRef(new Map<string, { dati: string; chiave: string }>());
  const righe = useMemo(() => q.data?.righe ?? [], [q.data]);
  const contate = righe.filter((r) => r.stato === "contata").length;
  const visibili = righe.filter((r) => {
    const testo = cerca.trim().toLowerCase();
    if (testo) return [r.nome, r.codice, r.barcode, r.zona].some((v) => v?.toLowerCase().includes(testo));
    return !soloDaContare || r.stato !== "contata" || scritte[r.id] !== undefined;
  });
  const elencoMatricole = (testo: string) => [...new Set(testo.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))];

  /** Salva la riga se è cambiata. `false` se la cifra non è arrivata al server: resta scritta, con l'errore. */
  async function salva(r: RigaConta, testo: string | undefined = scritte[r.id], vaiAvanti = false): Promise<boolean> {
    if (testo === undefined || !puo) return true;
    // Due salvataggi della stessa riga vanno in fila: vale l'ultimo.
    const primo = inCorso.current.get(r.id);
    if (primo?.testo === testo) return primo.esito;
    if (primo) await primo.esito;
    const esito = invia(r, testo);
    inCorso.current.set(r.id, { testo, esito });
    setSalvando((n) => n + 1);
    const riuscito = await esito;
    if (inCorso.current.get(r.id)?.esito === esito) inCorso.current.delete(r.id);
    setSalvando((n) => n - 1);
    if (riuscito && vaiAvanti) {
      const prossima = visibili[visibili.findIndex((x) => x.id === r.id) + 1];
      if (prossima) setTimeout(() => campi.current.get(prossima.id)?.focus(), 0);
    }
    return riuscito;
  }
  async function invia(r: RigaConta, testo: string): Promise<boolean> {
    const matricole = r.matricole ? elencoMatricole(testo) : null;
    const quantita = matricole ? matricole.length : quantitaScrittaOZero(testo);
    if (quantita === null) { setErrori((e) => ({ ...e, [r.id]: t("Scrivi una quantità, anche zero.") })); return false; }
    const parametri = { p_riga: r.id, p_quantita: quantita, p_matricole: matricole, p_note: null as string | null, p_impronta: r.impronta };
    const dati = JSON.stringify(parametri);
    const precedente = richieste.current.get(r.id);
    const richiesta = precedente?.dati === dati ? precedente.chiave : crypto.randomUUID();
    richieste.current.set(r.id, { dati, chiave: richiesta });
    try {
      await leggi("magazzino_conta_salva", { ...parametri, p_request_id: richiesta });
      richieste.current.delete(r.id);
      setErrori(({ [r.id]: _tolto, ...e }) => e);
      // Se nel frattempo ha scritto altro, quello resta da salvare.
      setScritte((s) => { if (s[r.id] !== testo) return s; const { [r.id]: _tolta, ...resto } = s; return resto; });
      qc.setQueryData<Conta>(chiaveLista, (c) => c && { ...c, righe: c.righe.map((x) => (x.id === r.id ? { ...x, stato: "contata", contata: quantita, matricole_contate: matricole } : x)) });
      return true;
    } catch (e) {
      if (!movementOutcomeUnknown(e)) richieste.current.delete(r.id);
      setErrori((x) => ({ ...x, [r.id]: (e as Error).message }));
      if ((e as { code?: string }).code === "PT409") void q.refetch();
      return false;
    }
  }
  /** All'uscita dal campo. Un campo svuotato non è uno zero: si torna a com'era. */
  function esci(r: RigaConta) {
    const testo = scritte[r.id];
    if (testo === undefined) return;
    if (!testo.trim()) { setScritte(({ [r.id]: _tolta, ...s }) => s); setErrori(({ [r.id]: _tolto, ...e }) => e); }
    else void salva(r);
  }
  /** Il riepilogo si apre solo quando ogni cifra scritta è arrivata. */
  async function vaiAlRiepilogo() {
    const daSalvare = righe.filter((r) => scritte[r.id]?.trim());
    const esiti = await Promise.all(daSalvare.map((r) => salva(r)));
    if (esiti.every(Boolean)) onRiepilogo();
    else { setCerca(""); setSoloDaContare(true); }
  }
  /** Il lettore di codici scrive il codice e preme Invio: si va dritti alla casella dell'articolo. */
  function vaiAlCodice() {
    const testo = cerca.trim().toLowerCase();
    const r = righe.find((x) => [x.barcode, x.codice].some((v) => v?.toLowerCase() === testo)) ?? (visibili.length === 1 ? visibili[0] : undefined);
    if (r) { setCerca(r.codice ?? r.nome); setTimeout(() => campi.current.get(r.id)?.focus(), 0); }
  }
  async function stampa() {
    const c = q.data;
    if (!c) return;
    try {
      const doc = await pdfTavola(tavolaFoglioConta(c.righe, { azienda: effectiveCompany?.name ?? "", magazzino: c.magazzino, ambito: c.ambito, data: c.data_competenza, stampato: new Date().toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) }));
      doc.save(`Foglio_conta_${oggiRoma()}.pdf`);
    } catch { toast.error(t("File non creato. Riprova.")); }
  }
  return <>
    <Titolo c={q.data} onIndietro={onIndietro} sotto={q.data?.data_competenza ? t("Vale per il {data}. Ogni riga si salva da sola: puoi chiudere e riprendere.", { data: giornoIt(q.data.data_competenza) }) : t("Ogni riga si salva da sola: puoi chiudere e riprendere.")} />
    {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Carico gli articoli…")}</p>
      : q.isError ? <p role="alert" className="text-sm text-destructive">{t("Articoli non letti.")} <Button size="sm" variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button></p>
      : <>
        <div className="space-y-2">
          <div className="flex items-center gap-3 text-sm"><span className="shrink-0 font-medium tabular-nums">{t("{contate} di {totale} contati", { contate, totale: righe.length })}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={righe.length} aria-valuenow={contate}><div className="h-full bg-primary" style={{ width: `${righe.length ? (contate / righe.length) * 100 : 0}%` }} /></div></div>
          <div className="flex items-center gap-2">
            <Input className="h-9 min-w-0 flex-1" placeholder={t("Cerca o leggi il codice")} aria-label={t("Cerca o leggi il codice")} value={cerca} onChange={(e) => setCerca(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); vaiAlCodice(); } }} />
            <label className="flex shrink-0 items-center gap-2 text-sm"><Checkbox checked={soloDaContare} onCheckedChange={(v) => setSoloDaContare(v === true)} />{t("Da contare")}</label>
            <Button size="icon" variant="outline" className="h-9 w-9 shrink-0" aria-label={t("Stampa il foglio di conta")} title={t("Stampa il foglio di conta")} onClick={() => void stampa()}><Printer aria-hidden="true" /></Button>
          </div>
        </div>
        <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-lg border">
          {visibili.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">{righe.length ? t("Nessun articolo da mostrare.") : t("Qui non ci sono articoli da contare.")}</li>}
          {visibili.map((r) => {
            const testo = scritte[r.id] ?? (r.matricole ? (r.matricole_contate ?? []).join("\n") : r.contata === null ? "" : fmt(Number(r.contata)));
            const cambiata = scritte[r.id] !== undefined;
            const scrivi = (v: string) => setScritte((s) => ({ ...s, [r.id]: v }));
            const registra = (el: HTMLElement | null) => { if (el) campi.current.set(r.id, el); else campi.current.delete(r.id); };
            return <li key={r.id} className={cn("px-3 py-1.5 text-sm", r.stato === "contata" && !cambiata && "bg-emerald-50/60 dark:bg-emerald-950/20")}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1"><p className="line-clamp-2 break-words font-medium leading-tight" title={r.nome}>{r.nome}</p>
                  <p className="text-xs text-muted-foreground">{[r.codice, r.zona, r.attesa !== null ? t("attesa {n}", { n: fmt(Number(r.attesa)) }) : null].filter(Boolean).join(" · ")}
                    {r.stato === "da_ricontare" && <span className="font-medium text-orange-700 dark:text-orange-400"> · {t("è cambiata: riconta")}</span>}</p></div>
                {!r.matricole && <Input ref={registra} className="h-9 w-20 shrink-0 text-right tabular-nums sm:w-24" inputMode="decimal" disabled={!puo} aria-label={t("Quantità contata di {nome}", { nome: r.nome })} value={testo} onChange={(e) => scrivi(e.target.value)} onBlur={() => esci(r)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void salva(r, undefined, true); } }} />}
                <span className="w-6 shrink-0 truncate text-xs sm:w-8 text-muted-foreground">{r.unita ?? ""}</span>
                <Button size="icon" variant={cambiata ? "default" : "ghost"} className="h-9 w-9 shrink-0" disabled={!cambiata} aria-label={t("Salva {nome}", { nome: r.nome })} onClick={() => void salva(r)}>{(cambiata || r.stato === "contata") && <Check aria-hidden="true" />}</Button>
              </div>
              {r.matricole && <div className="mt-1 flex flex-wrap items-start gap-2">
                <Textarea ref={registra} rows={2} className="min-h-0 basis-full font-mono text-xs sm:flex-1 sm:basis-0" disabled={!puo} placeholder={t("Una matricola per riga")} aria-label={t("Matricole trovate di {nome}", { nome: r.nome })} value={testo} onChange={(e) => scrivi(e.target.value)} onBlur={() => esci(r)} />
                {puo && r.matricole_attese && r.matricole_attese.length > 0 && <Button size="sm" variant="outline" onClick={() => { const tutte = r.matricole_attese!.join("\n"); scrivi(tutte); void salva(r, tutte); }}>{t("Ci sono tutte")}</Button>}
                {puo && <Button size="sm" variant="outline" onClick={() => { scrivi(""); void salva(r, ""); }}>{t("Nessuna")}</Button>}
              </div>}
              {errori[r.id] && <p role="alert" className="mt-1 text-xs text-destructive">{errori[r.id]}</p>}
            </li>;
          })}
        </ul>
        <DialogFooter><Button disabled={!puo || salvando > 0 || (contate === 0 && Object.keys(scritte).length === 0)} onClick={() => void vaiAlRiepilogo()}>{t("Vedi il riepilogo")}</Button></DialogFooter>
      </>}
  </>;
}

function Riepilogo({ companyId, id, onIndietro, onFine }: { companyId: string; id: string; onIndietro: () => void; onFine: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const puo = useMagazzinoAuthorization().rettifica;
  const q = useQuery({ queryKey: chiave(companyId, id, "riepilogo"), staleTime: 0, retry: false, queryFn: () => leggi<Conta>("magazzino_conta_leggi", { p_conta: id, p_riepilogo: true }) });
  const applica = useWarehouseOperation("inventory-session-apply");
  const [parziale, setParziale] = useState(false);
  const [annulla, setAnnulla] = useState(false);
  const [lavora, setLavora] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const c = q.data;
  const righe = c?.righe ?? [];
  const mancano = righe.filter((r) => r.stato === "da_contare").length;
  const cambiate = righe.filter((r) => r.stato === "da_ricontare");
  const diverse = righe.filter((r) => r.differenza !== null && Number(r.differenza) !== 0 && r.stato !== "da_ricontare");
  const nonAllaData = diverse.filter((r) => r.data_applicabile === false).length;
  const valore = c?.costi_visibili ? diverse.reduce((s, r) => s + Number(r.valore ?? 0), 0) : null;
  const aperta = c?.stato === "aperta";
  async function conferma() {
    setErrore(null);
    try {
      const r = await applica.mutateAsync({ rpc: "magazzino_conta_applica", payload: { p_conta: id, p_anche_parziale: parziale } }) as { rettifiche: number };
      toast.success(t("Conta applicata. Articoli corretti: {n}", { n: r.rettifiche }));
      onFine();
    } catch (e) { setErrore((e as Error).message); void q.refetch(); }
  }
  async function butta() {
    setLavora(true); setErrore(null);
    try {
      await leggi("magazzino_conta_annulla", { p_conta: id });
      await qc.invalidateQueries({ queryKey: ["warehouse", "conta", companyId] });
      toast.success(t("Conta annullata: la giacenza non è cambiata."));
      onFine();
    } catch (e) { setErrore((e as Error).message); } finally { setLavora(false); }
  }
  return <>
    <Titolo c={c} onIndietro={aperta ? onIndietro : onFine} sotto={aperta ? t("Controlla le differenze, poi applica. Si applica una volta sola.") : t("Conta già applicata.")} />
    {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Preparo il riepilogo…")}</p>
      : q.isError || !c ? <p role="alert" className="text-sm text-destructive">{t("Riepilogo non letto.")} <Button size="sm" variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button></p>
      : <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          {[[t("Contati"), String(righe.length - mancano)], [t("Da contare"), String(mancano)], [t("Con differenze"), String(diverse.length)], [t("Valore delle differenze"), valore === null ? "—" : formatCurrency(valore)]].map(([k, v]) =>
            <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
        </dl>
        {aperta && cambiate.length > 0 && <p role="alert" className="rounded-lg border border-orange-200 px-3 py-2 text-sm">{t("Da ricontare, perché la giacenza è cambiata dopo la conta: {nomi}", { nomi: cambiate.slice(0, 8).map((r) => r.nome).join(", ") + (cambiate.length > 8 ? "…" : "") })}</p>}
        {aperta && nonAllaData > 0 && <p className="rounded-lg border border-orange-200 px-3 py-2 text-sm">{t("Articoli che al {data} non avevano abbastanza merce: {n}. La loro differenza varrà da oggi.", { data: giornoIt(c.data_competenza ?? ""), n: nonAllaData })}</p>}
        {diverse.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">{t("Nessuna differenza: quello che hai contato corrisponde.")}</p>
          : <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground"><tr><th className="px-3 py-1.5 text-left font-medium">{t("Articolo")}</th><th className="px-3 py-1.5 text-right font-medium max-sm:hidden">{t("Attesa")}</th><th className="px-3 py-1.5 text-right font-medium max-sm:hidden">{t("Contata")}</th><th className="px-3 py-1.5 text-right font-medium">{t("Differenza")}</th>{c.costi_visibili && <th className="px-3 py-1.5 text-right font-medium">{t("Valore")}</th>}</tr></thead>
            <tbody>{diverse.map((r) => <tr key={r.id} className="border-t">
              <td className="px-3 py-1"><span className="font-medium">{r.nome}</span>{r.data_applicabile === false && <span className="text-xs text-orange-700 dark:text-orange-400"> · {t("vale da oggi")}</span>}
                <span className="block text-xs text-muted-foreground sm:hidden">{t("Attesa")} {fmt(Number(r.attesa))} · {t("Contata")} {fmt(Number(r.contata))}</span></td>
              <td className="px-3 py-1 text-right tabular-nums max-sm:hidden">{fmt(Number(r.attesa))}</td><td className="px-3 py-1 text-right tabular-nums max-sm:hidden">{fmt(Number(r.contata))}</td>
              <td className="whitespace-nowrap px-3 py-1 text-right font-semibold tabular-nums">{Number(r.differenza) > 0 ? "+" : ""}{fmt(Number(r.differenza))} {r.unita ?? ""}</td>
              {c.costi_visibili && <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums">{r.valore === null ? "—" : formatCurrency(r.valore)}</td>}</tr>)}</tbody>
          </table></div>}
        {aperta && mancano > 0 && <label className="flex items-center gap-2 text-sm"><Checkbox checked={parziale} onCheckedChange={(v) => setParziale(v === true)} />{t("Applica solo gli articoli contati: gli altri {n} restano come sono", { n: mancano })}</label>}
        {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
      </div>}
    {aperta && puo && <DialogFooter>
      {annulla ? <><span className="self-center text-sm">{t("Butto via questa conta?")}</span><Button variant="outline" disabled={lavora} onClick={() => setAnnulla(false)}>{t("No")}</Button><Button variant="destructive" disabled={lavora} onClick={() => void butta()}>{t("Sì, annullala")}</Button></>
        : <><Button variant="ghost" disabled={applica.isPending} onClick={() => setAnnulla(true)}>{t("Annulla la conta")}</Button>
          <Button disabled={applica.isPending || cambiate.length > 0 || (mancano > 0 && !parziale)} onClick={() => void conferma()}>{applica.isPending ? t("Applico…") : t("Applica la conta")}</Button></>}
    </DialogFooter>}
  </>;
}
