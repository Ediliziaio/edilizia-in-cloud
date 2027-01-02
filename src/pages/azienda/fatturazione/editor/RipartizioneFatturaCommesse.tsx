import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useOrdiniByFattura, useSearchOrders } from "@/hooks/billing/useFatturaOrdineLink";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Quota = { ordine_id: string; importo: number };
type Snapshot = { versione: string; totale: number; configurata: boolean; quote: Quota[] };
type Riga = { ordine_id: string; importo: string };

/** Importi espliciti in euro, senza interpretare migliaia come decimali. */
function leggiQuota(testo: string): number | null {
  const s = testo.trim().replace(/\s/g, "");
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isSafeInteger(Math.round(n * 100)) && n > 0 ? Math.round(n * 100) : null;
}
function snapshotValido(value: unknown): Snapshot {
  if (!value || typeof value !== "object") throw new Error("Ripartizione non disponibile");
  const s = value as Snapshot;
  if (typeof s.versione !== "string" || !s.versione || typeof s.configurata !== "boolean" || !Number.isFinite(Number(s.totale)) || Number(s.totale) < 0 || !Array.isArray(s.quote)) throw new Error("Ripartizione non disponibile");
  const ids = new Set<string>();
  const quote = s.quote.map(q => {
    if (!q || typeof q.ordine_id !== "string" || !q.ordine_id || ids.has(q.ordine_id) || !Number.isFinite(Number(q.importo)) || Number(q.importo) <= 0) throw new Error("Ripartizione non disponibile");
    ids.add(q.ordine_id);
    return { ordine_id: q.ordine_id, importo: Number(q.importo) };
  });
  if (!s.configurata && quote.length > 0) throw new Error("Ripartizione non disponibile");
  return { versione: s.versione, totale: Number(s.totale), configurata: s.configurata, quote };
}

/** Ripartizione economica distinta dai riferimenti fiscali/PA del documento. */
export function RipartizioneFatturaCommesse({ fatturaId, ordineId, sospesa = false }: { fatturaId?: string; ordineId?: string | null; sospesa?: boolean }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const [ricerca, setRicerca] = useState("");
  const [righe, setRighe] = useState<Riga[]>([]);
  const [iniziale, setIniziale] = useState<Snapshot | null>(null);
  const [errore, setErrore] = useState(false);
  const [confermaVuota, setConfermaVuota] = useState(false);
  // Il nome della commessa scelta: la ricerca si svuota subito dopo, e con lei i suoi risultati.
  const [scelti, setScelti] = useState<Record<string, string>>({});
  const inSalvataggio = useRef(false);
  const { data: riferimenti = [], isLoading: riferimentiInCaricamento, isError: riferimentiFalliti, refetch: rileggiRiferimenti } = useOrdiniByFattura(fatturaId);
  const { data: risultati = [], isPending: cercaInCorso, isPaused: ricercaSospesa, isError: ricercaFallita } = useSearchOrders(companyId, ricerca);
  const query = useQuery({
    queryKey: ["fattura-quote-economiche", companyId, fatturaId],
    enabled: !!companyId && !!fatturaId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fattura_quote_leggi" as never, { p_company: companyId, p_fattura: fatturaId } as never);
      if (error) throw error;
      return snapshotValido(data);
    },
  });
  // Il totale letto è quello salvato: finito il salvataggio della bozza va riletto, altrimenti resta quello di prima
  // (una bozza appena compilata chiedeva ancora «un totale positivo»).
  const eraSospesa = useRef(sospesa);
  const { refetch: rileggiQuote } = query;
  useEffect(() => {
    if (eraSospesa.current && !sospesa && companyId && fatturaId) void rileggiQuote();
    eraSospesa.current = sospesa;
  }, [sospesa, companyId, fatturaId, rileggiQuote]);
  const salvataggio = useMutation({
    mutationFn: async ({ versione, quote }: { versione: string; quote: Quota[] }) => {
      const { data, error } = await supabase.rpc("fattura_quote_salva" as never, { p_company: companyId, p_fattura: fatturaId, p_versione: versione, p_quote: quote } as never);
      if (error) throw error;
      return snapshotValido(data);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["fattura-quote-economiche", companyId, fatturaId] }),
        qc.invalidateQueries({ queryKey: ["ordine-fatture"] }),
        qc.invalidateQueries({ queryKey: ["fattura-ordini"] }),
        qc.invalidateQueries({ queryKey: ["fattura-ordini-pa"] }),
        qc.invalidateQueries({ queryKey: ["order-documenti-for-invoice"] }),
        qc.invalidateQueries({ queryKey: ["contabilita-lp"] }),
        qc.invalidateQueries({ queryKey: ["order-economics-canonical"] }),
        qc.invalidateQueries({ queryKey: ["order-supplier-payments"] }),
        qc.invalidateQueries({ queryKey: ["ritenute-bonifici"] }),
        qc.invalidateQueries({ queryKey: ["scheda-commessa"] }),
        qc.invalidateQueries({ queryKey: ["commessa-importi-finanziari"] }),
      ]);
      setAperto(false);
      toast.success(t("Ripartizione salvata"));
    },
    onError: () => setErrore(true),
    onSettled: () => { inSalvataggio.current = false; },
  });
  // Le quote già salvate su commesse che non sono tra i riferimenti né nell'ultima ricerca: il nome si rilegge per id.
  const daNominare = righe.map(r => r.ordine_id).filter(id => !scelti[id] && !riferimenti.some(l => l.ordine_id === id && l.ordine) && !risultati.some(o => o.id === id)).sort();
  const { data: riletti = [] } = useQuery({
    queryKey: ["fattura-quote-nomi", companyId, daNominare],
    enabled: aperto && !!companyId && daNominare.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("id, order_code, description").in("id", daNominare).eq("company_id", companyId!);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!fatturaId) return null;
  const riferimentiDiversi = new Set([ordineId, ...riferimenti.map(r => r.ordine_id)].filter(Boolean)).size;
  const nomi = new Map<string, string>();
  for (const link of riferimenti) if (link.ordine) nomi.set(link.ordine_id, [link.ordine.order_code, link.ordine.description].filter(Boolean).join(" · "));
  for (const ordine of risultati) nomi.set(ordine.id, [ordine.order_code, ordine.description].filter(Boolean).join(" · "));
  if (ordineId && !nomi.has(ordineId)) nomi.set(ordineId, t("Commessa principale"));
  const nomeRiga = (id: string) => {
    const letta = riletti.find(o => o.id === id);
    return scelti[id] || (letta ? [letta.order_code, letta.description].filter(Boolean).join(" · ") : "") || nomi.get(id) || `${t("Commessa collegata")} · ${id.slice(0, 8)}`;
  };
  const candidati = [...nomi.entries()].filter(([id, nome]) => !righe.some(r => r.ordine_id === id) && (!ricerca || nome.toLocaleLowerCase().includes(ricerca.toLocaleLowerCase())));
  const importi = righe.map(r => leggiQuota(r.importo));
  const somma = importi.reduce<number>((s, n) => s + (n ?? 0), 0);
  const totale = Math.round((iniziale?.totale ?? 0) * 100);
  const valida = !sospesa && !!iniziale && (righe.length > 0 || confermaVuota) && righe.every((r, i) => !!r.ordine_id && importi[i] != null) && new Set(righe.map(r => r.ordine_id)).size === righe.length && somma <= totale;
  const scegli = (id: string, nome: string) => {
    if (!id || righe.some(r => r.ordine_id === id)) return;
    setScelti(s => ({ ...s, [id]: nome }));
    setRighe(r => [...r, { ordine_id: id, importo: "" }]); setConfermaVuota(false); setRicerca("");
  };
  const apri = () => {
    if (!query.data) return;
    setIniziale(query.data);
    setRighe(query.data.configurata ? query.data.quote.map(q => ({ ordine_id: q.ordine_id, importo: String(q.importo).replace(".", ",") })) : ordineId ? [{ ordine_id: ordineId, importo: "" }] : []);
    setConfermaVuota(false); setRicerca(""); setErrore(false); setAperto(true);
  };
  const conferma = () => {
    if (!valida || !iniziale || inSalvataggio.current) return;
    inSalvataggio.current = true; setErrore(false);
    salvataggio.mutate({ versione: iniziale.versione, quote: righe.map((r, i) => ({ ordine_id: r.ordine_id, importo: importi[i]! / 100 })) });
  };
  return <section className="space-y-1 px-4 py-2.5" aria-label={t("Ripartizione economica della fattura")}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-sm font-medium">{t("Ripartizione economica")}</p><p className="text-xs text-muted-foreground">{t("Attribuisci il totale della fattura alle commesse, senza modificare i riferimenti fiscali.")}</p></div>
      <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={sospesa || !query.data || query.data.totale <= 0 || query.isError || riferimentiInCaricamento || riferimentiFalliti || !companyId} onClick={apri}>{t("Gestisci ripartizione")}</Button>
    </div>
    {sospesa && <p className="text-xs text-muted-foreground">{t("Salva prima le modifiche alla fattura.")}</p>}
    {query.data && query.data.totale <= 0 && <p className="text-xs text-muted-foreground">{t("Inserisci un totale positivo nella fattura prima di ripartirla.")}</p>}
    {query.isError && <p role="alert" className="text-sm text-destructive">{t("Ripartizione non disponibile. Riprova.")} <Button type="button" variant="link" onClick={() => void query.refetch()}>{t("Riprova")}</Button></p>}
    {riferimentiFalliti && <p role="alert" className="text-sm text-destructive">{t("Impossibile leggere i riferimenti alle commesse. Riprova.")} <Button type="button" variant="link" onClick={() => void rileggiRiferimenti()}>{t("Riprova")}</Button></p>}
    {query.data && !query.data.configurata && riferimentiDiversi > 1 && <p role="status" className="text-sm text-orange-700 dark:text-orange-300">{t("Questa fattura ha più commesse di riferimento, ma nessuna ripartizione economica confermata. Verifica gli importi.")}</p>}
    {query.data?.configurata && query.data.quote.length === 0 && <p className="text-sm text-muted-foreground">{t("Nessun importo è attribuito alle commesse.")}</p>}
    {query.data && query.data.quote.length > 0 && <p className="text-xs text-muted-foreground">{t("Attribuito {attribuito} su {totale}", { attribuito: formatCurrency(query.data.quote.reduce((s, q) => s + q.importo, 0)), totale: formatCurrency(query.data.totale) })}</p>}
    <Dialog open={aperto} onOpenChange={v => { if (!salvataggio.isPending) setAperto(v); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{t("Ripartisci la fattura tra commesse")}</DialogTitle><DialogDescription>{t("Inserisci gli importi IVA inclusa. Puoi lasciare una parte non attribuita; i riferimenti fiscali rimangono invariati.")}</DialogDescription></DialogHeader>
        <p className="text-sm">{t("Totale fattura")}: <strong>{formatCurrency(iniziale?.totale ?? 0)}</strong></p>
        {righe.length === 0 && <p className="text-sm text-muted-foreground">{t("Aggiungi una commessa e inserisci la sua quota.")}</p>}
        <div className="space-y-2">{righe.map((r, i) => <div key={r.ordine_id} className="flex items-center gap-2 rounded-md border p-2">
          <span className="min-w-0 flex-1 truncate text-sm">{nomeRiga(r.ordine_id)}</span>
          <Input className="w-32 text-right" inputMode="decimal" aria-label={t("Quota commessa {n}", { n: i + 1 })} value={r.importo} onChange={e => setRighe(rs => rs.map((x, k) => k === i ? { ...x, importo: e.target.value } : x))} />
          <Button type="button" variant="ghost" size="sm" aria-label={t("Rimuovi commessa {n}", { n: i + 1 })} onClick={() => { setRighe(rs => rs.filter((_, k) => k !== i)); setConfermaVuota(false); }}>×</Button>
        </div>)}</div>
        <Input aria-label={t("Cerca una commessa")} placeholder={t("Cerca per codice o descrizione...")} value={ricerca} onChange={e => setRicerca(e.target.value)} />
        {ricercaSospesa ? <p role="status">{t("Ricerca sospesa. Controlla la connessione.")}</p> : cercaInCorso && <p role="status" className="text-xs text-muted-foreground">{t("Ricerca commesse in corso...")}</p>}
        {ricercaFallita && <p role="alert" className="text-xs text-destructive">{t("Ricerca delle commesse non disponibile. Riprova.")}</p>}
        {!ricercaSospesa && !cercaInCorso && !ricercaFallita && candidati.length === 0 && <p className="text-xs text-muted-foreground">{t("Nessuna commessa trovata.")}</p>}
        <div className="max-h-36 overflow-y-auto space-y-1">{!ricercaSospesa && !cercaInCorso && !ricercaFallita && candidati.map(([id, nome]) => <button key={id} type="button" onClick={() => scegli(id, nome)} className="w-full rounded-md p-2 text-left text-sm hover:bg-muted">{nome || t("Commessa senza nome")}</button>)}</div>
        <p className={somma > totale ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{t("Attribuito {attribuito} · Da attribuire {residuo}", { attribuito: formatCurrency(somma / 100), residuo: formatCurrency(Math.max(0, totale - somma) / 100) })}</p>
        {righe.length === 0 && <label className="flex items-start gap-2 rounded-md border segno-avviso border-orange-300 bg-orange-50 p-3 text-sm text-orange-800"><input type="checkbox" checked={confermaVuota} onChange={e => setConfermaVuota(e.target.checked)} /><span>{t("Confermo che nessun importo della fattura sarà attribuito alle commesse. I riferimenti fiscali non cambiano.")}</span></label>}
        {sospesa && <p role="status" className="text-sm text-destructive">{t("Salva prima le modifiche alla fattura.")}</p>}
        {righe.length > 0 && !valida && !sospesa && <p role="status" className="text-sm text-destructive">{t("Inserisci importi positivi con al massimo due decimali, senza superare il totale.")}</p>}
        {errore && <p role="alert" className="text-sm text-destructive">{t("Ripartizione non salvata. Potrebbe essere cambiata: chiudi, ricarica e riprova.")}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={salvataggio.isPending} onClick={() => setAperto(false)}>{t("Annulla")}</Button><Button type="button" disabled={!valida || salvataggio.isPending} onClick={conferma}>{salvataggio.isPending ? t("Salvataggio...") : t("Salva ripartizione")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
