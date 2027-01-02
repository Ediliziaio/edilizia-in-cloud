import { sincronizzazioneSpese } from "@/lib/costi/sincronizzazioneSpese";
import { refreshExpenseQueries } from "@/lib/orders/financialRefresh";
/**
 * Le mie spese (24/11/2026, richiesta del founder): carburante, pedaggio, parcheggio…
 * Foto dello scontrino (facoltativa, come ogni foto), importo, tipo e cantiere: un invio. L'ufficio la approva
 * o la rifiuta e l'operaio riceve l'avviso; qui vede lo stato e la nota dell'ufficio.
 */
import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Camera, CheckCircle2, Clock, Loader2, Receipt, Sparkles, Trash2, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCampoAssignments } from "@/hooks/campo/useCampoAssignments";
import { cn } from "@/lib/utils";
import { CHIP, RIQUADRO, TITOLO_RIQUADRO } from "@/lib/campo/stileCampo";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { senzaRete } from "@/lib/campo/timbra";
import { syncQueue } from "@/lib/campo/sync-queue";
import { compressImage } from "@/lib/campo/compressImage";
import { ScannerScontrino } from "@/components/campo/ScannerScontrino";
import { useScannerScontrino } from "@/lib/campo/useScannerScontrino";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import {
  COLONNE_SPESA, STATI_SPESA, TIPI_SPESA, euro, leggiImporto, leggiSpostamentoSpesa, percorsoScontrino, totaliSpese,
  type PagataCon, type Spesa, type SpesaInCoda, type TipoSpesa,
} from "@/lib/campo/spese";

const PILL = "min-h-11 rounded-full border px-4 text-sm font-semibold";
const PILL_ON = "border-primary bg-primary text-primary-foreground";

function AnteprimaScontrino({ file }: { file: File }) {
  // L'indirizzo della foto va sull'immagine direttamente: è un oggetto del browser da liberare.
  const foto = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    if (foto.current) foto.current.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return <img ref={foto} alt="" className="h-full w-full object-cover" />;
}

export default function CampoSpese({ condivisa }: { condivisa?: File }) {
  const t = useT();
  const qc = useQueryClient();
  const { user, profile } = useAuth();
  const companyId = profile?.company_id ?? null;
  const { data: assegnazioni = [] } = useCampoAssignments();
  const cantieri = useMemo(() => {
    const visti = new Map<string, { id: string; codice: string }>();
    for (const a of assegnazioni) if (a.order) visti.set(a.order.id, { id: a.order.id, codice: a.order.order_code ?? a.order.description ?? "" });
    return [...visti.values()];
  }, [assegnazioni]);


  const [tipo, setTipo] = useState<TipoSpesa | null>(null);
  const [importoTesto, setImportoTesto] = useState("");
  const [orderId, setOrderId] = useState("");
  const [partenzaId, setPartenzaId] = useState("");
  const [minuti, setMinuti] = useState("");
  const [km, setKm] = useState("");
  const tentativo = useRef<{ id: string; chiave: string; foto: File | null } | null>(null);
  const [pagataCon, setPagataCon] = useState<PagataCon | null>(null);
  const [nota, setNota] = useState("");
  const oggi = format(new Date(), "yyyy-MM-dd");
  const [giorno, setGiorno] = useState(oggi);
  // La foto dello scontrino compila la spesa (24/11): importo, data e tipo letti dall'AI, poi controlla l'operaio.
  const modificati = useRef(new Set<string>());
  const scanner = useScannerScontrino(oggi, dati => {
    const m = modificati.current;
    if (!m.has("importo")) setImportoTesto(dati?.importo ? dati.importo.toFixed(2).replace(".", ",") : "");
    if (!m.has("tipo")) setTipo(dati?.tipo ?? null);
    if (!m.has("giorno")) setGiorno(dati?.giorno ?? oggi);
    if (!m.has("nota")) setNota(dati?.esercente ?? "");
  });
  const { foto, lettura } = scanner;
  const iniziale = useRef(scanner.scegli);
  useEffect(() => {
    let attivo = true;
    // Un solo invio anche se React rimonta subito gli effetti.
    if (condivisa) queueMicrotask(() => { if (attivo) void iniziale.current(condivisa); });
    return () => { attivo = false; };
  }, [condivisa]);
  const importo = leggiImporto(importoTesto);
  const spostamento = leggiSpostamentoSpesa(minuti, km);
  const cantiereScelto = cantieri.some(c => c.id === orderId) ? orderId : "";

  const elenco = useQuery({
    ...sincronizzazioneSpese,
    queryKey: ["campo-mie-spese", user?.id, companyId],
    enabled: !!user?.id && !!companyId,
    queryFn: async (): Promise<Spesa[]> => {
      const { data, error } = await supabase.from("campo_spese").select(COLONNE_SPESA)
        .eq("company_id", companyId!).eq("user_id", user!.id).order("giorno", { ascending: false }).order("created_at", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []) as unknown as Spesa[];
    },
  });
  const spese = elenco.data ?? [];
  const totali = totaliSpese(spese);

  const invia = useMutation({
    mutationFn: async (): Promise<"inviata" | "in_coda"> => {
      if (!companyId || !user?.id) throw new Error(t("Azienda non disponibile, riprova tra un istante"));
      if (!importo) throw new Error(t("Scrivi l'importo dello scontrino"));
      if (!tipo || !pagataCon) throw new Error(t("Scegli categoria e pagamento"));
      if (!spostamento) throw new Error(t("Verifica durata e chilometri dello spostamento."));
      const dati = {
        company_id: companyId, user_id: user.id, order_id: cantiereScelto || null,
        order_id_partenza: partenzaId || null, ...spostamento,
        tipo, importo, descrizione: nota.trim() || null, pagata_con: pagataCon, giorno,
      };
      const chiave = JSON.stringify(dati);
      // Un retry con gli stessi dati mantiene l'identità della spesa e del suo allegato.
      if (!tentativo.current || tentativo.current.chiave !== chiave || tentativo.current.foto !== foto) {
        tentativo.current = { id: crypto.randomUUID(), chiave, foto };
      }
      const id = tentativo.current.id;
      const riga = { id, ...dati };
      // L'allegato resta a pagina intera anche dopo un ritaglio per l'OCR.
      const intera = foto ? await copiaLeggibileDocumento(foto).catch(() => foto) : null;
      const blob = intera ? await compressImage(intera, 1600, 0.8).catch(() => intera) : null;
      const allegato = blob && intera ? { path: percorsoScontrino(companyId, user.id, id, blob.type === "image/jpeg" ? "foto.jpg" : intera.name), blob, contentType: blob.type || "image/jpeg" } : undefined;
      // Senza rete la spesa va in coda sul telefono e parte da sola appena torna il segnale (piano 1.7).
      if (senzaRete()) {
        const payload: SpesaInCoda = { company_id: companyId, user_id: user.id, riga, foto: allegato };
        await syncQueue.enqueue<SpesaInCoda>({ type: "spesa", dedupKey: id, operationId: id, payload });
        return "in_coda";
      }
      if (allegato) {
        const { error: up } = await supabase.storage.from("campo-spese").upload(allegato.path, allegato.blob, { contentType: allegato.contentType });
        const giaCaricato = up && (String((up as { statusCode?: string }).statusCode) === "409" || up.message.toLowerCase().includes("already exists"));
        if (up && !giaCaricato) throw new Error(t("La foto non è partita. Riprova."));
      }
      const { error } = await supabase.from("campo_spese").insert({ ...riga, foto_path: allegato?.path ?? null });
      if (error?.code === "23505") {
        const { data: giaInviata } = await supabase.from("campo_spese").select("id").eq("id", id)
          .eq("company_id", companyId).eq("user_id", user.id).maybeSingle();
        if (giaInviata?.id === id) return "inviata";
      }
      if (error) throw error;
      return "inviata";
    },
    onSuccess: (esito) => {
      toast.success(esito === "in_coda" ? t("Sei senza rete: la spesa parte da sola appena torna il segnale.") : t("Spesa inviata all'ufficio"));
      modificati.current.clear(); scanner.rimuovi();
      setPagataCon(null); setOrderId(""); setPartenzaId(""); setMinuti(""); setKm(""); tentativo.current = null;
      if (esito !== "in_coda") void refreshExpenseQueries(qc);
    },
    onError: (e: unknown) => toast.error(e instanceof Error && e.message ? e.message : t("Non sono riuscito a inviare. Riprova.")),
  });

  const togli = useMutation({
    mutationFn: async (s: Spesa) => {
      const { data, error } = await supabase.from("campo_spese").delete().eq("id", s.id).eq("stato", "inviata").select("id").maybeSingle();
      if (error) throw error;
      if (data?.id !== s.id) {
        void qc.invalidateQueries({ queryKey: ["campo-mie-spese"] });
        throw new Error(t("Spesa già aggiornata"));
      }
      if (s.foto_path) await supabase.storage.from("campo-spese").remove([s.foto_path]);
    },
    onSuccess: () => void refreshExpenseQueries(qc),
    onError: () => toast.error(t("Impossibile ritirare la spesa. Verifica lo stato aggiornato.")),
  });

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div>
        <h1 className="text-lg font-bold tracking-tight">{t("Le mie spese")}</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("Scatta o scegli una foto. L’ufficio riceverà la richiesta in Costi → Spese e ricevute.")}</p>
      </div>

      <section className={cn(RIQUADRO, "space-y-3")} aria-label={t("Nuova spesa")}>
        <div className="flex gap-3">
          <label className={casellaCaricamento("relative flex size-24 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden text-xs font-semibold")}>
            <input type="file" accept="image/*" capture="environment" disabled={invia.isPending} aria-label={t("Foto dello scontrino")} className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void scanner.scegli(f); e.target.value = ""; }} />
            {foto ? <AnteprimaScontrino file={foto} /> : <><Camera className="size-6" aria-hidden="true" />{t("Scatta foto")}</>}
          </label>
          <div className="min-w-0 flex-1 space-y-1">
            <label htmlFor="importo-spesa" className="text-xs font-semibold text-muted-foreground">{t("Importo")}</label>
            <div className="flex min-h-14 items-center rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-primary/30">
              <span className="text-lg font-bold text-muted-foreground" aria-hidden="true">€</span>
              <input id="importo-spesa" inputMode="decimal" autoComplete="off" value={importoTesto}
                onChange={(e) => { modificati.current.add("importo"); setImportoTesto(e.target.value); }} placeholder="0,00"
                className="w-full min-w-0 flex-1 bg-transparent px-2 text-2xl font-bold outline-none" />
            </div>
            {foto && (
              <button type="button" disabled={invia.isPending} onClick={scanner.rimuovi} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-muted-foreground">
                <X className="size-3.5" aria-hidden="true" />{t("Togli la foto")}
              </button>
            )}
          </div>
        </div>

        {importoTesto.trim() && !importo && <p role="alert" className="text-sm text-destructive">{t("Verifica l’importo. Usa ad esempio 12,50.")}</p>}
        <ScannerScontrino scanner={scanner} disabled={invia.isPending} />
        {lettura !== "no" && (
          <p role="status" className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            {lettura === "leggo" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5 text-primary" aria-hidden="true" />}
            {lettura === "leggo" ? t("Leggo lo scontrino…") : lettura === "letto" ? t("Letto dallo scontrino: controlla e invia") : t("Non sono riuscito a leggerlo: scrivi l'importo")}
          </p>
        )}

        <label className="flex items-center justify-between gap-3 text-xs font-semibold text-muted-foreground">
          {t("Data dello scontrino")}
          <input type="date" value={giorno} max={oggi} onChange={(e) => { modificati.current.add("giorno"); setGiorno(e.target.value || oggi); }}
            className="min-h-11 min-w-0 max-w-[60%] rounded-xl border bg-background px-2 text-base text-foreground" />
        </label>

        <p className="text-sm font-semibold">{t("Che spesa è")}</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Che spesa è")}>
          {TIPI_SPESA.map(x => (
            <button key={x.value} type="button" aria-pressed={tipo === x.value} onClick={() => { modificati.current.add("tipo"); setTipo(x.value); }}
              className={cn(PILL, tipo === x.value ? PILL_ON : "bg-background")}>{t(x.label)}</button>
          ))}
        </div>

        <p className="text-sm font-semibold">{t("Dove va la spesa?")}</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Per quale cantiere")}>
            <button type="button" aria-pressed={!cantiereScelto} onClick={() => setOrderId("")} className={cn(PILL, !cantiereScelto ? PILL_ON : "bg-background")}>{t("Spese generali")}</button>
            {cantieri.map(c => (
              <button key={c.id} type="button" aria-pressed={orderId === c.id} onClick={() => setOrderId(orderId === c.id ? "" : c.id)}
                className={cn(PILL, "max-w-full truncate", orderId === c.id ? PILL_ON : "bg-background")}>{c.codice}</button>
            ))}
        </div>

        <details className="rounded-xl border px-3 py-2">
          <summary className="cursor-pointer text-sm font-semibold">{t("Dati dello spostamento (facoltativi)")}</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
              {t("Cantiere di partenza")}
              <select value={partenzaId} onChange={(e) => setPartenzaId(e.target.value)} className="min-h-11 rounded-xl border bg-background px-3 text-sm text-foreground">
                <option value="">{t("Nessun cantiere indicato")}</option>
                {cantieri.map(c => <option key={c.id} value={c.id}>{c.codice}</option>)}
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              {t("Cantiere di destinazione")} · {cantieri.find(c => c.id === cantiereScelto)?.codice || t("Nessun cantiere indicato")}
            </p>
            <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
              {t("Durata in minuti")}
              <input inputMode="numeric" value={minuti} onChange={(e) => setMinuti(e.target.value)} className="min-h-11 rounded-xl border bg-background px-3 text-sm text-foreground" />
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
              {t("Chilometri")}
              <input inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} className="min-h-11 rounded-xl border bg-background px-3 text-sm text-foreground" />
            </label>
          </div>
          {!spostamento && <p role="alert" className="mt-2 text-xs text-destructive">{t("Verifica durata e chilometri dello spostamento.")}</p>}
        </details>

        <p className="text-sm font-semibold">{t("Come hai pagato")}</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Come hai pagato")}>
          {([["soldi_miei", "Con i miei soldi"], ["carta_aziendale", "Con la carta dell'azienda"]] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={pagataCon === v} onClick={() => setPagataCon(v)}
              className={cn(PILL, pagataCon === v ? PILL_ON : "bg-background")}>{t(l)}</button>
          ))}
        </div>

        {pagataCon && <p className="text-sm text-muted-foreground" role="status">
          {pagataCon === "soldi_miei" ? t("Se approvata, la spesa entra nella tua nota spese per il rimborso.") : t("La spesa è a carico dell’azienda. Non è previsto un rimborso personale.")}
        </p>}
        <input value={nota} onChange={(e) => { modificati.current.add("nota"); setNota(e.target.value.slice(0, 500)); }} aria-label={t("Nota (facoltativa)")}
          placeholder={t("Nota (facoltativa)")} className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm" />

        <div>
          <button type="button" onClick={() => invia.mutate()} disabled={!tipo || !pagataCon || !importo || !spostamento || lettura === "leggo" || invia.isPending}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-base font-bold text-primary-foreground disabled:opacity-50">
            {invia.isPending && <Loader2 className="size-5 animate-spin" aria-hidden="true" />}
            {importo && !tipo ? t("Scegli la categoria") : importo && !pagataCon ? t("Scegli come hai pagato") : importo ? t("Invia {importo} all'ufficio", { importo: euro(importo) }) : t("Invia all'ufficio")}
          </button>
        </div>
      </section>

      {(totali.inAttesa > 0 || totali.daRimborsare > 0) && (
        <div className="grid grid-cols-2 gap-2">
          <div className={RIQUADRO}><p className="text-xs text-muted-foreground">{t("In attesa")}</p><p className="text-lg font-bold">{euro(totali.inAttesa)}</p></div>
          <div className={RIQUADRO}><p className="text-xs text-muted-foreground">{t("Da rimborsarti")}</p><p className="text-lg font-bold text-emerald-700">{euro(totali.daRimborsare)}</p></div>
        </div>
      )}

      <section className={RIQUADRO} aria-label={t("Spese inviate")}>
        <h2 className={TITOLO_RIQUADRO}>{t("Spese inviate")}</h2>
        {elenco.isLoading ? (
          <p className="py-4 text-sm text-muted-foreground"><Loader2 className="me-2 inline size-4 animate-spin" aria-hidden="true" />{t("Caricamento…")}</p>
        ) : elenco.isError ? (
          <button type="button" className={PILL} onClick={() => void elenco.refetch()}>{t("Spese non disponibili. Riprova")}</button>
        ) : spese.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{t("Nessuna spesa inviata")}</p>
        ) : (
          <ul className="mt-1 divide-y">
            {spese.map(s => {
              const Icona = s.stato === "inviata" ? Clock : s.stato === "rifiutata" ? XCircle : CheckCircle2;
              return (
                <li key={s.id} className="flex items-start gap-3 py-2.5">
                  <Receipt className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                      {euro(Number(s.importo))} · {t(TIPI_SPESA.find(x => x.value === s.tipo)?.label ?? "Altro")}
                      <span className={cn(CHIP, s.stato === "inviata" ? "bg-amber-100 text-amber-800" : s.stato === "rifiutata" ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800")}>
                        <Icona className="me-1 size-3" aria-hidden="true" />{t(STATI_SPESA[s.stato])}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(`${s.giorno}T12:00:00`), "d MMM", { locale: dateFnsCampo() })}
                      {s.pagata_con === "carta_aziendale" ? ` · ${t("carta dell'azienda")}` : ""}
                      {s.descrizione ? ` · ${s.descrizione}` : ""}
                      {s.minuti_spostamento != null ? ` · ${s.minuti_spostamento} min` : ""}
                      {s.km_spostamento != null ? ` · ${s.km_spostamento} km` : ""}
                    </p>
                    {s.nota_ufficio && <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-xs" dir="auto"><span className="font-semibold">{t("Ufficio:")}</span> {s.nota_ufficio}</p>}
                  </div>
                  {s.stato === "inviata" && (
                    <button type="button" aria-label={t("Togli questa spesa")} disabled={togli.isPending}
                      onClick={() => { if (window.confirm(t("Togliere questa spesa?"))) togli.mutate(s); }}
                      className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-muted">
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
