import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * Distinte e addebiti: il posto solo dove la banca si incontra con le rate (11/12/2026).
 *
 * Una Ri.Ba. non la paghi tu: la banca la ritira in blocco con UN addebito.
 * Prima c'erano tre riquadri sullo stesso fatto (uscite senza documento,
 * distinte da abbinare, RiBa ai fornitori); qui c'è una riga per addebito, con
 * il suo stato, e da ogni riga si apre la distinta:
 *   · da abbinare / con differenze → il banco di lavoro (`DistintaRibaDialog`);
 *   · abbinata → la lettura delle rate che ha chiuso (`DistintaLetturaDialog`).
 * I numeri vengono da `distinte_registro`, la stessa fonte della quadratura e
 * del rapporto del mattino. Senza distinte il riquadro non c'è.
 */
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Landmark, Loader2, Repeat, Search, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  FILTRO_VUOTO, abbinabiInBlocco, addebitiPerImporto, classeDi, conteggiPerStato, filtraRegistro, gruppiSenzaFattura, ordinaRegistro,
  type ClasseDistinta, type FiltroRegistro, type Registro, type RigaRegistro,
} from "@/lib/finance/distinteRegistro";
import { impedimento, sceltePredefinite, type PropostaDistinta } from "@/lib/finance/distintaRiba";
import { genereDalNome, impronta, leggiEffettiDaFile, type LetturaDocumento } from "@/lib/finance/distintaLeggiFile";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { DistintaLetturaDialog } from "./DistintaLetturaDialog";

// `distinte_registro` è del 07/12/2026 e in `types.ts` non c'è.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const PAGINA = 20;

export function DistinteAddebitiCard({ companyId }: { companyId: string }) {
  const t = useT();
  const [filtro, setFiltro] = useState<FiltroRegistro>(FILTRO_VUOTO);
  const [quante, setQuante] = useState(PAGINA);
  const [aperta, setAperta] = useState<RigaRegistro | null>(null);
  // L'esito dell'ultima chiusura in blocco resta sullo schermo finché non lo si nasconde:
  // un avviso che passa in tre secondi non basta per sapere cosa è successo.
  // Il PDF della banca: si legge, e dalla somma dei suoi effetti si capisce a quale
  // addebito appartiene. Se la somma non indica un addebito solo, si sceglie a mano.
  const fileRef = useRef<HTMLInputElement>(null);
  const [leggendo, setLeggendo] = useState<string | null>(null);
  const [daScegliere, setDaScegliere] = useState<{
    file: File; lettura: LetturaDocumento; totale: number; candidati: RigaRegistro[]; esatti: boolean;
  } | null>(null);
  const [esitoBlocco, setEsitoBlocco] = useState<{ chiuse: string[]; rimaste: number } | null>(null);

  const registro = useQuery<Registro>({
    queryKey: ["distinte-registro", companyId],
    enabled: !!companyId,
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_registro", { p_company_id: companyId });
      if (error) throw new Error(error.message);
      return data as Registro;
    },
  });

  const righe = useMemo(() => registro.data?.righe ?? [], [registro.data]);
  const queryClient = useQueryClient();
  const [confermaBlocco, setConfermaBlocco] = useState(false);

  // Il registro non dice su che conto è l'addebito: lo si chiede ai movimenti.
  const idMovimenti = useMemo(() => righe.map((r) => r.movimento_id).filter((x): x is string => !!x), [righe]);
  const conti = useQuery<{ perMovimento: Map<string, string>; nomi: Map<string, string> }>({
    queryKey: ["distinte-conti", companyId, idMovimenti.length],
    enabled: idMovimenti.length > 0,
    staleTime: 300_000,
    queryFn: async () => {
      const perMovimento = new Map<string, string>();
      for (let i = 0; i < idMovimenti.length; i += 150) {
        const { data, error } = await db.from("bank_transactions").select("id, account_id").in("id", idMovimenti.slice(i, i + 150));
        if (error) throw new Error(error.message);
        for (const x of (data ?? []) as Array<{ id: string; account_id: string | null }>) if (x.account_id) perMovimento.set(x.id, x.account_id);
      }
      const nomi = new Map<string, string>();
      const { data } = await db.from("bank_accounts_operativi").select("id, display_name, account_name, iban").eq("company_id", companyId);
      for (const a of (data ?? []) as Array<{ id: string; display_name: string | null; account_name: string | null; iban: string | null }>)
        nomi.set(a.id, a.display_name || a.account_name || (a.iban ? `…${a.iban.slice(-6)}` : a.id.slice(0, 6)));
      return { perMovimento, nomi };
    },
  });
  const contoDi = conti.data?.perMovimento;
  const contiUsati = useMemo(
    () => [...new Set(contoDi?.values() ?? [])].filter((id) => conti.data?.nomi.has(id)),
    [contoDi, conti.data],
  );
  // I chip contano sull'elenco filtrato per tutto TRANNE lo stato, così il numero
  // sul chip è quello che si vedrà cliccandolo.
  const senzaStato = useMemo(
    () => filtraRegistro(righe, { ...filtro, stato: "tutte" }, contoDi),
    [righe, filtro, contoDi],
  );
  const conteggi = useMemo(() => conteggiPerStato(senzaStato), [senzaStato]);
  const visibili = useMemo(() => ordinaRegistro(filtraRegistro(righe, filtro, contoDi)), [righe, filtro, contoDi]);
  const quadrano = useMemo(() => abbinabiInBlocco(visibili), [visibili]);

  // Ogni distinta è riprovata sulla proposta fresca: si abbina solo se la somma
  // delle rate torna al centesimo. Le altre restano da guardare a mano.
  const abbinaBlocco = useMutation({
    mutationFn: async () => {
      const chiuse: string[] = []; let rimaste = 0;
      for (const r of quadrano) {
        const { data: p, error: e1 } = await db.rpc("distinta_proposta", { p_movimento: r.movimento_id });
        if (e1) { rimaste += 1; continue; }
        const prop = p as PropostaDistinta;
        const scelte = sceltePredefinite(prop);
        if (impedimento(prop, new Set(scelte)) !== null) { rimaste += 1; continue; }
        const { error } = await db.rpc("distinta_abbina", { p_movimento: r.movimento_id, p_rate: scelte });
        if (error) rimaste += 1; else chiuse.push(r.movimento_id as string);
      }
      return { chiuse, rimaste };
    },
    onSuccess: ({ chiuse, rimaste }) => {
      setEsitoBlocco({ chiuse, rimaste });
      setConfermaBlocco(false);
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["distinte-registro", companyId] });
    },
    onError: (e: Error) => toast.error(e.message || t("Abbinamento non riuscito")),
  });

  // Annullare la chiusura in blocco: ogni distinta chiusa torna da abbinare.
  const annullaBlocco = useMutation({
    mutationFn: async (ids: string[]) => {
      let riaperte = 0;
      for (const id of ids) {
        const { error } = await db.rpc("distinta_disfa", { p_movimento: id });
        if (!error) riaperte += 1;
      }
      return riaperte;
    },
    onSuccess: (riaperte) => {
      toast.success(t("{n} distinte riaperte", { n: String(riaperte) }));
      setEsitoBlocco(null);
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["distinte-registro", companyId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function registraDocumento(riga: RigaRegistro, file: File, lettura: LetturaDocumento) {
    setLeggendo(file.name);
    try {
      const { data, error } = await db.rpc("distinta_documento_registra", {
        p_movimento: riga.movimento_id,
        p_nome_file: file.name,
        p_via_lettura: lettura.via,
        p_effetti: lettura.effetti,
        p_genere: genereDalNome(file.name),
        p_impronta: await impronta(await file.arrayBuffer()),
      });
      if (error) throw new Error(error.message);
      if (data?.gia_caricato) toast.info(t("{nome} era già caricato su questo addebito.", { nome: file.name }));
      else toast.success(t("{nome}: abbinato all'addebito del {data}", { nome: file.name, data: riga.data ? formatDateIt(riga.data) : "—" }));
      setDaScegliere(null);
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["distinte-registro", companyId] });
      void queryClient.invalidateQueries({ queryKey: ["distinta-documenti", riga.movimento_id] });
      void queryClient.invalidateQueries({ queryKey: ["distinta-confronto", riga.movimento_id] });
      setAperta(riga);
    } catch (e) {
      toast.error(t("{nome}: non si è potuto leggere", { nome: file.name }), { description: (e as Error).message });
    } finally {
      setLeggendo(null);
    }
  }

  async function caricaPdf(file: File) {
    setLeggendo(file.name);
    setDaScegliere(null);
    try {
      const lettura = await leggiEffettiDaFile(file, companyId, null, t);
      const totale = Math.round(lettura.effetti.reduce((a, e) => a + Number(e.importo ?? 0), 0) * 100) / 100;
      const { esatti, vicini } = addebitiPerImporto(righe, totale);
      if (esatti.length === 1) {
        setLeggendo(null);
        await registraDocumento(esatti[0], file, lettura);
        return;
      }
      setDaScegliere({ file, lettura, totale, candidati: esatti.length > 1 ? esatti : vicini, esatti: esatti.length > 1 });
    } catch (e) {
      toast.error(t("{nome}: non si è potuto leggere", { nome: file.name }), { description: (e as Error).message });
    } finally {
      setLeggendo(null);
    }
  }

  if (registro.isError)
    return (
      <div role="alert" className="rounded-xl border p-4 text-sm xl:col-span-2">
        {t("Distinte della banca non disponibili.")}{" "}
        <button className="underline" onClick={() => void registro.refetch()}>{t("Riprova")}</button>
      </div>
    );
  if (!registro.data || registro.data.permesso === false || righe.length === 0) return null;

  const CHIP: Array<{ chiave: ClasseDistinta | "tutte"; etichetta: string }> = [
    { chiave: "da_abbinare", etichetta: t("Da chiudere") },
    { chiave: "con_scarto", etichetta: t("Con differenze") },
    { chiave: "senza_rate", etichetta: t("Senza fattura") },
    { chiave: "abbinata", etichetta: t("Chiuse") },
    { chiave: "tutte", etichetta: t("Tutte") },
  ];
  const STRUMENTI: Array<{ chiave: FiltroRegistro["strumento"]; etichetta: string }> = [
    { chiave: "tutti", etichetta: t("Tutti") },
    { chiave: "riba", etichetta: t("Ri.Ba.") },
    { chiave: "rid", etichetta: t("RID") },
  ];
  // Gli addebiti senza rate nostre sono spese: non si elencano uno per uno tra le
  // distinte, ma in gruppi (per causale) sotto il chip «Senza fattura».
  const righeElenco = visibili.filter((r) => classeDi(r) !== "senza_rate");
  const gruppi = gruppiSenzaFattura(visibili);
  const senzaFatturaTot = gruppi.reduce((a, g) => a + g.totale, 0);
  const senzaFatturaN = gruppi.reduce((a, g) => a + g.quanti, 0);
  const soloGruppi = filtro.stato === "senza_rate";
  const mostrate = righeElenco.slice(0, quante);
  const aperteTutte = righe.filter((r) => classeDi(r) !== "abbinata").length;
  const ultimoAddebito = righe.map((r) => r.data).filter((d): d is string => !!d).sort().pop() ?? null;
  const vaAlleUscite = () => document.getElementById("uscite-senza-documento")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const daSpiegare = conteggi.da_abbinare.importo + conteggi.con_scarto.importo + conteggi.senza_rate.importo;
  const imposta = (p: Partial<FiltroRegistro>) => { setFiltro((f) => ({ ...f, ...p })); setQuante(PAGINA); };

  return (
    <Card className="rounded-2xl shadow-sm xl:col-span-2" id="distinte-addebiti">
      <CardHeader className="flex flex-col items-start justify-between gap-2 pb-2 sm:flex-row sm:gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
            <Landmark aria-hidden="true" className="h-4 w-4 text-primary" />
            {t("Distinte e addebiti")}
            <Badge variant="secondary" className="text-xs">{righe.length}</Badge>
          </CardTitle>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t("La banca addebita le Ri.Ba. e i RID in blocco. Carica il PDF della banca e lo abbino all'addebito giusto, oppure apri un addebito.")}
          </p>
        </div>
        <div className="flex shrink-0 flex-col gap-2 sm:items-end">
          <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={!!leggendo} onClick={() => fileRef.current?.click()}>
            {leggendo ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <Upload aria-hidden="true" className="h-3.5 w-3.5" />}
            {t("Carica il PDF della banca")}
          </Button>
          <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xlsm,.xls,.csv,.tsv,.txt,image/*" className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void caricaPdf(f);
            }} />
        {daSpiegare > 0 && (
          <div className="shrink-0 sm:text-right">
            <p className="text-sm font-semibold tabular-nums">{formatCurrency(daSpiegare)}</p>
            <p className="text-[11px] text-muted-foreground">{t("ancora da spiegare")}</p>
          </div>
        )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {CHIP.map((c) => (
            <button key={c.chiave} type="button" aria-pressed={filtro.stato === c.chiave}
              onClick={() => imposta({ stato: c.chiave })}
              className={cn("rounded-full border px-2.5 py-1 text-xs",
                filtro.stato === c.chiave && "border-primary bg-primary/10 font-medium text-primary")}>
              {c.etichetta} · {conteggi[c.chiave].quante}
              {c.chiave !== "tutte" && c.chiave !== "abbinata" && c.chiave !== "senza_rate" && conteggi[c.chiave].importo > 0
                ? ` · ${formatCurrency(conteggi[c.chiave].importo)}` : ""}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:min-w-[220px] sm:flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input value={filtro.cerca} onChange={(e) => imposta({ cerca: e.target.value })}
              placeholder={t("Cerca nella causale o per importo")} className="h-8 pl-8 text-xs"
              aria-label={t("Cerca nella causale o per importo")} />
          </div>
          <div className="flex gap-1">
            {STRUMENTI.map((s) => (
              <button key={s.chiave} type="button" aria-pressed={filtro.strumento === s.chiave}
                onClick={() => imposta({ strumento: s.chiave })}
                className={cn("rounded-md border px-2 py-1 text-xs",
                  filtro.strumento === s.chiave && "border-primary bg-primary/10 font-medium text-primary")}>
                {s.etichetta}
              </button>
            ))}
          </div>
          {contiUsati.length > 1 && (
            <UniformSelect value={filtro.conto} onChange={(e) => imposta({ conto: e.target.value })}
              aria-label={t("Tutti i conti")} className="h-8 rounded-md border bg-background px-2 text-xs">
              <option value="">{t("Tutti i conti")}</option>
              {contiUsati.map((id) => <option key={id} value={id}>{conti.data?.nomi.get(id)}</option>)}
            </UniformSelect>
          )}
          <div className="flex w-full gap-2 sm:w-auto">
          <label className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground sm:flex-none">
            {t("Dal")}
            <Input type="date" value={filtro.dal} onChange={(e) => imposta({ dal: e.target.value })} className="h-8 min-w-0 flex-1 text-xs sm:w-[130px] sm:flex-none" />
          </label>
          <label className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground sm:flex-none">
            {t("Al")}
            <Input type="date" value={filtro.al} onChange={(e) => imposta({ al: e.target.value })} className="h-8 min-w-0 flex-1 text-xs sm:w-[130px] sm:flex-none" />
          </label>
          </div>
        </div>

        {leggendo && (
          <p role="status" className="flex items-center gap-2 rounded-xl border bg-muted/40 px-3 py-2 text-xs">
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            {t("Leggo {nome}…", { nome: leggendo })}
          </p>
        )}

        {daScegliere && (
          <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-xs dark:border-sky-900/50 dark:bg-sky-950/20">
            <p className="font-medium">
              {t("{nome}: {n} effetti per {totale}", {
                nome: daScegliere.file.name, n: String(daScegliere.lettura.effetti.length), totale: formatCurrency(daScegliere.totale),
              })}
            </p>
            <p className="text-muted-foreground">
              {daScegliere.esatti
                ? t("Più addebiti hanno questo importo: scegli quello giusto.")
                : t("Nessun addebito ha questo importo: scegli a quale appartiene.")}
            </p>
            {daScegliere.candidati.length === 0 && (
              <p>{t("Non ci sono addebiti Ri.Ba. aperti.")}</p>
            )}
            <div className="space-y-1">
              {daScegliere.candidati.map((c) => (
                <div key={c.movimento_id} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 tabular-nums">{c.data ? formatDateIt(c.data) : "—"}</span>
                  <span className="min-w-0 flex-1 tabular-nums font-medium">{formatCurrency(c.importo_banca ?? 0)}</span>
                  <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!leggendo}
                    onClick={() => void registraDocumento(c, daScegliere.file, daScegliere.lettura)}>
                    {t("Scegli")}
                  </Button>
                </div>
              ))}
            </div>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setDaScegliere(null)}>{t("Annulla")}</Button>
          </div>
        )}

        {aperteTutte === 0 && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
            {t("Tutto spiegato: nessun addebito aspetta di essere chiuso.")}
            {ultimoAddebito && <span className="text-muted-foreground">{t("Ultimo addebito del {data}", { data: formatDateIt(ultimoAddebito) })}</span>}
          </p>
        )}

        {esitoBlocco && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>{t("{ok} chiuse, {ko} da guardare a mano", { ok: String(esitoBlocco.chiuse.length), ko: String(esitoBlocco.rimaste) })}</span>
            {esitoBlocco.chiuse.length > 0 && (
              <Button size="sm" variant="outline" className="h-7 text-xs" disabled={annullaBlocco.isPending}
                onClick={() => annullaBlocco.mutate(esitoBlocco.chiuse)}>
                {t("Annulla le chiusure")}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEsitoBlocco(null)}>{t("Nascondi")}</Button>
          </div>
        )}

        {quadrano.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/20">
            {confermaBlocco ? (
              <>
                <span>{t("Chiudo {n} distinte: ognuna solo se la somma delle sue rate torna al centesimo.", { n: String(quadrano.length) })}</span>
                <Button size="sm" className="h-7 text-xs" disabled={abbinaBlocco.isPending} onClick={() => abbinaBlocco.mutate()}>
                  {t("Sì, chiudi")}
                </Button>
                <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={abbinaBlocco.isPending} onClick={() => setConfermaBlocco(false)}>
                  {t("Annulla")}
                </Button>
              </>
            ) : (
              <>
                <span>{t("{n} distinte tornano al centesimo: si chiudono in un colpo.", { n: String(quadrano.length) })}</span>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setConfermaBlocco(true)}>
                  {t("Chiudile tutte")}
                </Button>
              </>
            )}
          </div>
        )}

        {soloGruppi && gruppi.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {t("Si collegano alle fatture nel riquadro «Uscite in banca senza documento», qui sotto.")}
          </p>
        )}

        {visibili.length === 0 ? (
          <p className="rounded-xl border px-3 py-6 text-center text-sm text-muted-foreground">
            {t("Nessuna distinta con questi filtri.")}
          </p>
        ) : (
          <>
            {!soloGruppi && righeElenco.length > 0 && (
              <div className="divide-y rounded-xl border">
                {mostrate.map((r, i) => (
                  <RigaAddebito key={r.movimento_id ?? `${r.strumento}-${r.data}-${i}`} r={r} onApri={() => setAperta(r)} />
                ))}
              </div>
            )}
            {!soloGruppi && righeElenco.length > mostrate.length && (
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setQuante((q) => q + PAGINA)}>
                {t("Mostra altre {n}", { n: String(righeElenco.length - mostrate.length) })}
              </Button>
            )}
            {!soloGruppi && gruppi.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
                <span className="min-w-0 flex-1">
                  {t("{n} addebiti per {totale} senza fattura collegata", { n: String(senzaFatturaN), totale: formatCurrency(senzaFatturaTot) })}
                </span>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => imposta({ stato: "senza_rate" })}>
                  {t("Vedi")}
                </Button>
              </div>
            )}
            {soloGruppi && (
              <div className="divide-y rounded-xl border">
                {gruppi.map((g) => (
                  <div key={g.chiave} className="flex flex-col gap-1.5 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-3 sm:py-2">
                    <div className="min-w-0 sm:flex-1">
                      <p className="flex items-center gap-1.5 font-medium">
                        {g.quanti > 1 && <Repeat aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                        <span className="truncate">{g.etichetta || t("senza nome")}</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {g.quanti === 1
                          ? (g.dal ? formatDateIt(g.dal) : "")
                          : (g.importo !== null
                              ? t("{quanti} addebiti da {importo}", { quanti: String(g.quanti), importo: formatCurrency(g.importo) })
                              : t("{quanti} addebiti", { quanti: String(g.quanti) }))
                            + (g.dal && g.al && g.dal !== g.al ? ` · ${formatDateIt(g.dal)} → ${formatDateIt(g.al)}` : "")}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:shrink-0">
                      <span className="shrink-0 tabular-nums font-medium sm:min-w-[92px] sm:text-right">{formatCurrency(g.totale)}</span>
                      <Button size="sm" variant="outline" className="h-7 w-[72px] shrink-0 text-xs" onClick={vaAlleUscite}>
                        {t("Collega")}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>

      {aperta?.movimento_id && aperta.stato === "abbinata" && (
        <DistintaLetturaDialog companyId={companyId} movimentoId={aperta.movimento_id} onClose={() => setAperta(null)} />
      )}
      {aperta?.movimento_id && aperta.stato !== "abbinata" && (
        <DistintaRibaDialog companyId={companyId} movimentoId={aperta.movimento_id} onClose={() => setAperta(null)} />
      )}
    </Card>
  );
}

function RigaAddebito({ r, onApri }: { r: RigaRegistro; onApri: () => void }) {
  const t = useT();
  const strumento = r.strumento === "rid" ? t("Addebito RID") : t("Distinta Ri.Ba.");
  const classe = classeDi(r);
  const differenza = Number(r.scarto ?? 0);
  const esito =
    classe === "abbinata" ? (
      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />{t("Chiusa")}
      </span>
    ) : classe === "con_scarto" ? (
      <span className="inline-flex items-center gap-1 text-destructive">
        <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
        {differenza < 0
          ? t("Mancano {x}", { x: formatCurrency(Math.abs(differenza)) })
          : t("In più {x}", { x: formatCurrency(Math.abs(differenza)) })}
      </span>
    ) : (
      <span className="text-emerald-700 dark:text-emerald-400">{t("Le rate tornano")}</span>
    );
  const daAbbinare = classe === "da_abbinare";
  const azione = classe === "abbinata" ? t("Apri") : daAbbinare ? t("Chiudi") : t("Controlla");
  const dataTesto = r.data ? formatDateIt(r.data) : "—";
  return (
    <div className="flex flex-col gap-1.5 px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-3 sm:py-2">
      <span className="hidden w-20 shrink-0 tabular-nums text-xs text-muted-foreground sm:block">{dataTesto}</span>
      <div className="min-w-0 sm:flex-1">
        <p className="font-medium">
          {strumento}
          <span className="ml-1.5 whitespace-nowrap text-xs font-normal text-muted-foreground">
            {r.riba_nostre === 0 ? "" : t("{n} rate a noi", { n: String(r.riba_nostre) })}
          </span>
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          <span className="tabular-nums sm:hidden">{dataTesto} · </span>
          {r.causale || t("banca {banca} · a noi {nostre}", {
            banca: formatCurrency(r.importo_banca ?? 0), nostre: formatCurrency(r.importo_nostro),
          })}
        </p>
      </div>
      <div className="flex items-center gap-3 sm:shrink-0">
        <span className="shrink-0 tabular-nums font-medium sm:min-w-[92px] sm:text-right">{formatCurrency(r.importo_banca ?? 0)}</span>
        <span className="min-w-0 flex-1 text-right text-xs font-semibold tabular-nums sm:w-28 sm:flex-none">{esito}</span>
        {r.movimento_id ? (
          <Button size="sm" variant={daAbbinare ? "default" : "outline"}
            className="h-7 w-[64px] shrink-0 text-xs" onClick={onApri}>
            {azione}
          </Button>
        ) : (
          <span className="w-[64px] shrink-0 text-right text-[11px] text-muted-foreground">{t("più distinte")}</span>
        )}
      </div>
    </div>
  );
}
