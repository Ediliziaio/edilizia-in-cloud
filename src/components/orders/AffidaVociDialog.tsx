/**
 * «Assegna lavorazioni» (nato il 10/11/2026 come «Affida le voci alle ditte», rifatto il 01/01/2027).
 *
 * Dal computo della commessa si sceglie chi fa cosa: fasi intere o singole voci, anche divise tra più
 * ditte. Ogni riga ha la sua ditta, la sua quantità e il suo prezzo, e in fondo si legge subito quanto
 * si impegna rispetto al costo previsto. Tre azioni ben distinte: la bozza resta su questo dispositivo e
 * non impegna niente; la richiesta di offerte apre il suo percorso; la conferma scrive tutte le righe
 * insieme, o nessuna (affida_righe). Nessuna delle tre avvisa la ditta.
 */
import { useContext, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AuthContext } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { useAffidamentiCommessa } from "@/hooks/useAffidamentiCommessa";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import {
  quoteAttivita, chiaveAffidamenti, riepilogoChiFaCosa, statoVoce, type AffidamentoChiFaCosa,
} from "@/lib/subappaltatori/affidamentiCommessa";
import {
  chiaveBozzaAssegnazione, controllaRighe, disponibile, ditteRecenti, importoRiga, leggiBozzaAssegnazione, leggiPrezzo, leggiQuantita,
  ricordaDitta, riepilogoAssegnazione, righeDaInviare, salvaBozzaAssegnazione, togliBozzaAssegnazione,
  type Comprende, type ErroreRiga, type RigaAssegnazione, type RigaInvio, type VoceDaAssegnare,
} from "@/lib/subappaltatori/assegnaRighe";
import { AttivitaAffidamento } from "./AttivitaAffidamento";
import { OfficeSelect } from "./OfficeSelect";
import { SceltaDitta, type DittaScelta } from "./SceltaDitta";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const ORIGINE: Record<AffidamentoChiFaCosa["origine_prezzo"], string> = {
  listino_ditta: "listino della ditta", costo_aziendale: "costo nostro, non della ditta", manuale: "a mano",
};
const qt = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 3 });
const scritto = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
const scrittoPrezzo = (n: number | null | undefined) => (n == null ? "" : n.toFixed(2).replace(".", ","));
type Errore = { message?: string; code?: string; details?: string | null };
type Proposta = { voce_id: string; prezzo: number | null; origine: string };

export function AffidaVociDialog({ orderId, companyId, voci, fasi, onChiudi, onCambio, dittaFissa, onAffidate, titolo, onRichiediOfferte }: {
  orderId: string; companyId: string;
  voci: VoceDaAssegnare[]; fasi: Array<{ id: string; name: string; position?: number | null }>;
  onChiudi: () => void; onCambio: () => void;
  dittaFissa?: { id: string; nome: string };
  onAffidate?: () => void;
  /** Codice e nome della commessa, nel titolo. */
  titolo?: string;
  /** Porta le voci scelte nel percorso delle richieste d'offerta; senza, il pulsante non c'è. */
  onRichiediOfferte?: (voci: string[]) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const utente = useContext(AuthContext)?.user?.id;
  const affidamenti = useAffidamentiCommessa(orderId);
  const ditte = useQuery({
    queryKey: ["subappaltatori-per-affidare", companyId],
    staleTime: 5 * 60_000,
    // A pagine: il server ne dà mille per volta, e la milleunesima ditta spariva senza dirlo.
    queryFn: () => tutteLePagine<{ id: string; ragione_sociale: string; is_active: boolean | null }>((da, a) =>
      db.from("subappaltatori").select("id, ragione_sociale, is_active").eq("company_id", companyId).order("ragione_sociale").order("id").range(da, a)),
  });
  const durc = useQuery({
    queryKey: ["durc-per-affidare", companyId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const righe = await tutteLePagine<{ campo_subappaltatore_id: string | null; durc_scadenza: string | null }>((da, a) =>
        db.from("subappaltatori_sicurezza").select("campo_subappaltatore_id, durc_scadenza").eq("company_id", companyId).order("id").range(da, a));
      const date = new Map<string, string>();
      for (const r of righe) if (r.campo_subappaltatore_id && r.durc_scadenza && r.durc_scadenza > (date.get(r.campo_subappaltatore_id) ?? "")) date.set(r.campo_subappaltatore_id, r.durc_scadenza);
      return date;
    },
  });

  const lista = useMemo(() => {
    const incluse = new Set(voci.map((v) => v.id));
    return (affidamenti.data ?? []).filter((a) => incluse.has(a.voce_id));
  }, [affidamenti.data, voci]);
  const quadro = useMemo(() => riepilogoChiFaCosa(voci, lista), [voci, lista]);
  const perId = useMemo(() => new Map(voci.map((v) => [v.id, v])), [voci]);
  const nome = (id: string) => ditte.data?.find((d) => d.id === id)?.ragione_sociale ?? (dittaFissa?.id === id ? dittaFissa.nome : t("Ditta"));
  const elencoDitte = useMemo<DittaScelta[]>(() => {
    const oggi = new Date().toLocaleDateString("en-CA");
    return (ditte.data ?? []).filter((d) => d.is_active !== false).map((d) => {
      const scade = durc.data?.get(d.id)?.slice(0, 10);
      const giorno = scade && new Date(`${scade}T12:00:00`).toLocaleDateString(intlCampo());
      return { id: d.id, nome: d.ragione_sociale, documenti: !scade ? { testo: t("DURC da verificare"), tono: "attenzione" }
        : scade < oggi ? { testo: t("DURC scaduto il {data}", { data: giorno! }), tono: "attenzione" } : { testo: t("DURC valido fino al {data}", { data: giorno! }), tono: "ok" } };
    });
  }, [ditte.data, durc.data, t]);
  const recenti = useMemo(() => [...new Set([...(affidamenti.data ?? []).map((a) => a.subappaltatore_id), ...ditteRecenti(companyId)])], [affidamenti.data, companyId]);

  // ── Righe nuove ──
  const chiave = chiaveBozzaAssegnazione(utente, companyId, orderId, dittaFissa?.id);
  const [bozza] = useState(() => {
    const b = leggiBozzaAssegnazione(chiave);
    // Una voce fuori da questa selezione qui non si vede, ma la sua riga resta nella bozza.
    const righe = b?.righe.filter((r) => perId.has(r.voce_id)) ?? [];
    return b && righe.length ? { ...b, righe, perse: b.righe.length - righe.length } : null;
  });
  const [scritte, setRighe] = useState<RigaAssegnazione[]>(bozza?.righe ?? []);
  const [attivita, setAttivita] = useState(bozza?.attivita ?? "");
  const [ditta, setDitta] = useState(dittaFissa?.id ?? "");
  const [comprende, setComprende] = useState<Comprende>("posa");
  const [modificato, setModificato] = useState(false);
  const [chiedeChiusura, setChiedeChiusura] = useState(false);
  const [mostraErrori, setMostraErrori] = useState(false);
  const [rifiuto, setRifiuto] = useState<{ voce?: string; ditta?: string; testo: string } | null>(null);
  const [cerca, setCerca] = useState("");
  const [soloSenza, setSoloSenza] = useState(false);
  const [inModifica, setInModifica] = useState<{ id: string; attivita?: string; quantita: string; prezzo: string; comprende: Comprende } | null>(null);
  /** L'ultimo invio senza risposta: si rimanda identico, e il database riconosce se era già passato. */
  const [sospeso, setSospeso] = useState<{ firma: string; righe: RigaInvio[] } | null>(null);
  const corpo = useRef<HTMLDivElement>(null);

  const listaAttivita = useMemo(() => quoteAttivita(lista, attivita), [lista, attivita]);
  const firma = JSON.stringify(scritte);
  const daRimandare = sospeso?.firma === firma;

  // Il prezzo di ogni ditta scelta: il listino riempie la riga, la nostra stima si propone soltanto.
  const ditteInUso = [...new Set([ditta, ...scritte.map((r) => r.ditta)].filter(Boolean))].sort();
  const idVoci = useMemo(() => voci.map((v) => v.id), [voci]);
  const proposte = useQueries({
    queries: ditteInUso.map((d) => ({
      queryKey: ["prezzi-per-affidare", orderId, d, idVoci.length, idVoci[0]],
      staleTime: 5 * 60_000,
      queryFn: async (): Promise<Proposta[]> => {
        const { data, error } = await db.rpc("affidamento_prezzi_proposti", { p_order: orderId, p_subappaltatore: d, p_voci: idVoci.map((voce_id) => ({ voce_id })) });
        if (error) throw error;
        return ((data ?? []) as Proposta[]).map((p) => ({ ...p, prezzo: Number(p.prezzo) > 0 ? Math.round(Number(p.prezzo) * 100) / 100 : null }));
      },
    })),
  });
  const proposta = (d: string, voce: string) => proposte[ditteInUso.indexOf(d)]?.data?.find((p) => p.voce_id === voce && p.prezzo != null);
  const conListino = (r: RigaAssegnazione): RigaAssegnazione => {
    if (r.origine === "mano") return r;
    const quota = quoteAttivita(lista.filter((a) => a.voce_id === r.voce_id && a.subappaltatore_id === r.ditta && a.stato === "bozza"), r.attivita)[0];
    if (quota) return { ...r, prezzo: scrittoPrezzo(quota.prezzo_unitario), comprende: quota.comprende, origine: "mano" };
    const p = r.attivita.trim() ? undefined : proposta(r.ditta, r.voce_id);
    return p?.origine === "listino_ditta" ? { ...r, prezzo: scrittoPrezzo(p.prezzo), origine: "listino" } : { ...r, prezzo: "", origine: "" };
  };
  const arrivati = proposte.map((p) => p.dataUpdatedAt).join();
  /** Le righe come si vedono: quelle scritte, col listino sotto finché nessuno ci mette un prezzo a mano. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const righe = useMemo(() => scritte.map(conListino), [scritte, arrivati, lista]);
  const errori = useMemo(() => controllaRighe(righe, voci, lista), [righe, voci, lista]);
  const conti = useMemo(() => riepilogoAssegnazione(righe, voci, lista), [righe, voci, lista]);
  const cercaPrezzi = proposte.some((p) => p.isLoading), senzaListino = proposte.some((p) => p.isError);

  const tocca = () => { setModificato(true); setChiedeChiusura(false); setRifiuto(null); };
  const nuova = (v: VoceDaAssegnare, d: string, quantita: number): RigaAssegnazione =>
    ({ id: crypto.randomUUID(), voce_id: v.id, attivita: attivita.trim(), ditta: d, quantita: scritto(quantita), prezzo: "", comprende, origine: "" });
  const scegli = (ids: string[], si: boolean) => {
    tocca();
    setRighe((prima) => {
      if (!si) return prima.filter((r) => !ids.includes(r.voce_id) || r.attivita !== attivita.trim());
      const gia = new Set(prima.filter((r) => r.attivita === attivita.trim()).map((r) => r.voce_id));
      return [...prima, ...ids.filter((id) => !gia.has(id)).map((id) => nuova(perId.get(id)!, ditta, disponibile(perId.get(id)!, attivita, lista)))];
    });
  };
  const cambia = (id: string, parte: Partial<RigaAssegnazione>) => { tocca(); const vista = righe.find((r) => r.id === id); if (vista) setRighe((p) => p.map((r) => (r.id === id ? { ...vista, ...parte } : r))); };
  const dividi = (v: VoceDaAssegnare) => {
    tocca();
    setRighe((prima) => {
      const sue = prima.filter((r) => r.voce_id === v.id && r.attivita === attivita.trim());
      const resto = Math.max(0, Math.round((disponibile(v, attivita, lista) - sue.reduce((s, r) => s + (leggiQuantita(r.quantita) ?? 0), 0)) * 1000) / 1000);
      return [...prima, { ...nuova(v, "", resto), quantita: resto ? scritto(resto) : "" }];
    });
  };
  const unaSola = voci.length === 1;
  const scegliDitta = (d: string) => {
    setDitta(d); ricordaDitta(companyId, d);
    // Aperta su una voce sola: scelta la ditta non c'è altro da spuntare.
    if (unaSola && !righe.length && affidamenti.data) {
      const libera = disponibile(voci[0], attivita, lista);
      if (libera > 0) { tocca(); setRighe([nuova(voci[0], d, libera)]); }
      return;
    }
    if (righe.some((r) => !r.ditta)) { tocca(); setRighe((p) => p.map((r) => (r.ditta ? r : { ...r, ditta: d }))); }
  };

  const gruppi = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return [...fasi].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((f) => ({
      fase: f,
      voci: voci.filter((v) => v.phase_id === f.id)
        .filter((v) => !q || v.descrizione.toLowerCase().includes(q) || f.name.toLowerCase().includes(q))
        .filter((v) => !soloSenza || !statoVoce(v, listaAttivita).piena),
    })).filter((g) => g.voci.length > 0);
  }, [fasi, voci, cerca, soloSenza, listaAttivita]);

  const aggiorna = () => { void qc.invalidateQueries({ queryKey: chiaveAffidamenti(orderId) }); refreshWorkQueries(qc, orderId, companyId); onCambio(); };
  const fuocoErrore = () => requestAnimationFrame(() => corpo.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());

  /** La bozza è una per commessa: aprendo una voce sola, le righe delle altre non si toccano. */
  const altrove = () => leggiBozzaAssegnazione(chiave)?.righe.filter((r) => !perId.has(r.voce_id)) ?? [];
  const conservaBozza = () => salvaBozzaAssegnazione(chiave, [...altrove(), ...righe], attivita);
  const scartaBozza = () => {
    const resto = altrove();
    if (resto.length) salvaBozzaAssegnazione(chiave, resto, ""); else togliBozzaAssegnazione(chiave);
  };

  const conferma = useMutation({
    mutationFn: async () => {
      const payload = daRimandare ? sospeso!.righe : righeDaInviare(righe, lista);
      const { data, error } = await db.rpc("affida_righe", { p_order: orderId, p_righe: payload }).then((r: unknown) => r, (e: Error) => ({ data: null as unknown, error: { message: e.message } }));
      // Nessun codice = nessuna risposta: si tiene da parte proprio questo invio.
      if (error && !error.code) setSospeso({ firma, righe: payload });
      if (error) throw error;
      return data as { affidate: number; gia_registrata: boolean };
    },
    onSuccess: (r) => {
      toast.success(`${t(r.affidate === 1 ? "{n} riga assegnata." : "{n} righe assegnate.", { n: r.affidate })} ${t("Alla ditta non è partito nessun avviso.")}`);
      scartaBozza(); setSospeso(null);
      setRighe([]); setModificato(false); setMostraErrori(false); setRifiuto(null); aggiorna();
      onAffidate?.();
    },
    onError: (e: Errore) => {
      if (e.code === "PGRST202") { setRifiuto({ testo: t("L’assegnazione a righe non è ancora attiva su questo server. Le righe restano qui: salva la bozza e riprova dopo l’aggiornamento.") }); return; }
      if (!e.code) { setRifiuto({ testo: t("Nessuna risposta dal server. Le righe sono ancora qui: riprova, non si registrano due volte.") }); return; }
      setSospeso(null);
      let d: { voce_id?: string; subappaltatore_id?: string } = {};
      try { d = JSON.parse(e.details ?? "{}") ?? {}; } catch { /* messaggio senza dettaglio */ }
      setRifiuto({ voce: d.voce_id, ditta: d.subappaltatore_id, testo: e.message || t("Affidamento non riuscito.") });
      void affidamenti.refetch().then(fuocoErrore);
    },
  });
  const provaConferma = () => {
    if (!daRimandare && errori.size) { setMostraErrori(true); setCerca(""); setSoloSenza(false); fuocoErrore(); return; }
    setRifiuto(null); conferma.mutate();
  };

  const modifica = useMutation({
    mutationFn: async () => {
      if (!inModifica) return;
      const q = parseAssignmentAmount(inModifica.quantita, 3);
      if (q == null || q <= 0) throw new Error(t("La quantità non si legge."));
      const vuoto = !inModifica.prezzo.trim();
      const p = vuoto ? null : parseAssignmentAmount(inModifica.prezzo, 4);
      if (!vuoto && p == null) throw new Error(t("Il prezzo non si legge."));
      // Il contratto è al centesimo: 12,345 qui e 12,35 nel contratto davano due totali diversi.
      if (p != null && Math.abs(Math.round(p * 100) - p * 100) > 1e-6) throw new Error(t("Il prezzo va al centesimo (es. 12,35, non 12,345)."));
      const { error } = await db.rpc("affidamento_modifica", {
        p_id: inModifica.id, p_quantita: q, p_prezzo: p, p_comprende: inModifica.comprende, p_togli_prezzo: vuoto,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Quota aggiornata.")); setInModifica(null); aggiorna(); },
    onError: (e: Error) => toast.error(e.message || t("Quota non aggiornata.")),
  });
  const togli = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await db.rpc("affidamento_togli", { p_ids: ids });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Affidamento rimosso. Le altre ditte restano assegnate.")); setInModifica(null); aggiorna(); },
    onError: (e: Error) => toast.error(e.message || t("Quota non tolta.")),
  });

  const occupato = conferma.isPending || modifica.isPending || togli.isPending;
  const salvaBozza = () => {
    if (!conservaBozza()) { toast.error(t("Il browser non riesce a conservare la bozza.")); return; }
    setModificato(false); toast.success(t("Bozza salvata su questo dispositivo. Non impegna quantità e nessuno viene avvisato."));
    onChiudi();
  };
  const provaChiusura = () => {
    if (occupato) return;
    if (righe.length && modificato) setChiedeChiusura(true); else onChiudi();
  };

  const testoErrore = (e: ErroreRiga, unita: string | null): string => ({
    ditta: t("Scegli la ditta."), doppia: t("Questa ditta è già su questa voce: unisci le quantità."), quantita: t("Scrivi una quantità maggiore di zero."),
    residuo: t("Superi il disponibile: ne restano {quantita}.", { quantita: `${qt(e.residuo ?? 0)} ${unita ?? ""}`.trim() }),
    prezzo: t("Il prezzo va al centesimo (es. 12,35, non 12,345)."),
    altro_prezzo: t("La ditta ha già una quota in bozza qui a {prezzo}: usa lo stesso prezzo o correggi quella quota.", { prezzo: e.prezzo == null ? t("prezzo da scrivere") : formatCurrency(e.prezzo) }),
  })[e.codice];

  return (
    <Dialog open onOpenChange={(o) => !o && provaChiusura()}>
      <DialogContent ampiezza="spazio" struttura="scorrevole"
        // Con l'elenco delle ditte aperto, Esc chiude l'elenco: la finestra lo sente per prima e chiuderebbe tutto.
        onEscapeKeyDown={(e) => { if ((e.target as HTMLElement | null)?.getAttribute?.("role") === "combobox") e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="pr-8">{dittaFissa ? t("Nuove voci per {ditta}", { ditta: dittaFissa.nome }) : `${t("Assegna lavorazioni")}${titolo ? ` · ${titolo}` : ""}`}</DialogTitle>
          <DialogDescription>{t("Scegli la ditta, spunta le voci e conferma. Quantità e prezzi si cambiano riga per riga.")}</DialogDescription>
        </DialogHeader>

        {affidamenti.isLoading || ditte.isLoading ? (
          <p role="status" className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" />{t("Caricamento…")}</p>
        ) : affidamenti.isError || ditte.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Non riesco a leggere affidamenti o ditte.")}{" "}
            <button type="button" className="underline" onClick={() => { void affidamenti.refetch(); void ditte.refetch(); }}>{t("Riprova")}</button>
          </p>
        ) : (
          <div ref={corpo} className="space-y-3">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border px-3 py-2 text-sm sm:grid-cols-4">
              <Cifra nome={t("Totale acquisito")} valore={formatCurrency(quadro.venduto)} />
              <Cifra nome={t("Alle ditte ({n})", { n: quadro.ditte })} valore={formatCurrency(quadro.costoDitte)}
                nota={quadro.quoteSenzaPrezzo ? t("{n} senza prezzo", { n: quadro.quoteSenzaPrezzo }) : quadro.materialiNostri ? t("+ materiali nostri {importo}", { importo: formatCurrency(quadro.materialiNostri) }) : undefined} />
              {!quadro.attivitaDistinte && <Cifra nome={t("Margine sull'affidato")} valore={formatCurrency(quadro.margine)} rosso={quadro.margine < 0}
                nota={quadro.quoteSenzaPrezzo ? t(quadro.quoteSenzaPrezzo === 1 ? "provvisorio: {n} quota senza prezzo" : "provvisorio: {n} quote senza prezzo", { n: quadro.quoteSenzaPrezzo }) : quadro.marginePct != null ? `${quadro.marginePct.toLocaleString(intlCampo())}%` : undefined} />}
              <Cifra nome={t("Senza ditta")} valore={formatCurrency(quadro.vendutoSenzaDitta)} nota={t(quadro.vociSenzaDitta === 1 ? "{n} voce su {totale}" : "{n} voci su {totale}", { n: quadro.vociSenzaDitta, totale: quadro.voci })} />
            </dl>
            {quadro.attivitaDistinte && <p className="text-xs text-muted-foreground">{t("L’importo acquisito resta unico. I costi delle attività si sommano; il ricavo e i materiali non vengono ripartiti automaticamente tra le ditte.")}</p>}
            {bozza && !modificato && righe.length > 0 && (
              <p role="status" className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-950">
                {t("Bozza ripresa, salvata il {data}.", { data: new Date(bozza.salvata).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" }) })}
                {errori.size > 0 && ` ${t("Alcune righe non tornano più con le quantità di adesso: sono segnate qui sotto.")}`}
                {bozza.perse > 0 && ` ${t("Altre {n} righe in bozza sono su voci fuori da questa selezione e restano salvate.", { n: bozza.perse })}`}{" "}
                <button type="button" className="underline" onClick={() => { scartaBozza(); setRighe([]); }}>{t("Scarta bozza")}</button>
              </p>
            )}
            <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {!dittaFissa && <div className="space-y-1">
                <p className="text-sm font-medium" aria-hidden="true">{unaSola ? t("Ditta") : t("Ditta per le voci che spunti")}</p>
                <SceltaDitta etichetta={t("Ditta")} ditte={elencoDitte} recenti={recenti} valore={ditta} onScegli={scegliDitta} disabilitata={occupato} />
              </div>}
              {!unaSola && <div className="space-y-1">
                <p className="text-sm font-medium" aria-hidden="true">{t("Cerca voce o fase")}</p>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                  <Input value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-10 pl-8" aria-label={t("Cerca voce o fase")} />
                </div>
              </div>}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {!unaSola && <label className="flex min-h-9 items-center gap-2 text-sm">
                <Switch checked={soloSenza} onCheckedChange={setSoloSenza} aria-label={t("Solo le voci senza ditta")} />{t("Solo senza ditta")}
              </label>}
              <details className="min-w-0 flex-1 text-sm" open={!!attivita || undefined}>
                <summary className="w-fit cursor-pointer py-1 text-primary">{t("Attività diverse o fornitura compresa")}</summary>
                <div className="mt-2 space-y-2">
                  <AttivitaAffidamento value={attivita} onChange={setAttivita} esistenti={lista.map((a) => a.attivita)} disabled={occupato} />
                  {!attivita.trim() && <OfficeSelect label={t("Cosa comprende il prezzo")} className="h-10 w-full sm:w-56" value={comprende}
                    onValueChange={(c) => { setComprende(c as Comprende); if (righe.length) { tocca(); setRighe((p) => p.map((r) => ({ ...r, comprende: c as Comprende }))); } }}
                    options={[{ value: "posa", label: t("Solo posa") }, { value: "fornitura_e_posa", label: t("Fornitura e posa") }]} />}
                </div>
              </details>
            </div>

            <div className="divide-y rounded-md border">
              {gruppi.map(({ fase, voci: vf }) => {
                const libere = vf.filter((v) => !statoVoce(v, listaAttivita).piena).map((v) => v.id);
                const scelte = new Set(righe.filter((r) => r.attivita === attivita.trim()).map((r) => r.voce_id));
                const tutte = libere.length > 0 && libere.every((id) => scelte.has(id));
                return (
                  <section key={fase.id} aria-label={fase.name}>
                    <label className="flex min-h-10 cursor-pointer items-center gap-2 bg-muted/50 px-3 py-1.5">
                      <Checkbox checked={tutte} disabled={!libere.length || occupato} aria-label={t("Scegli tutte le voci libere di {fase}", { fase: fase.name })}
                        onCheckedChange={(c) => scegli(libere, c === true)} />
                      <span className="text-sm font-medium">{fase.name}</span>
                      <span className="text-xs text-muted-foreground">{t(vf.length === 1 ? "{n} voce" : "{n} voci", { n: vf.length })}{libere.length < vf.length ? ` · ${t(vf.length - libere.length === 1 ? "{n} già affidata" : "{n} già affidate", { n: vf.length - libere.length })}` : ""}</span>
                    </label>
                    <ul className="divide-y">
                      {vf.map((v) => {
                        const s = statoVoce(v, listaAttivita);
                        const sue = righe.filter((r) => r.voce_id === v.id);
                        const quote = lista.filter((a) => a.voce_id === v.id);
                        return (
                          <li key={v.id} className="space-y-2 px-3 py-2">
                            <div className="flex items-start gap-2">
                              <Checkbox className="mt-0.5" checked={scelte.has(v.id)} disabled={(s.piena && !scelte.has(v.id)) || occupato} aria-label={t("Scegli {voce}", { voce: v.descrizione })}
                                onCheckedChange={(c) => scegli([v.id], c === true)} />
                              <div className="min-w-0 flex-1">
                                <p className="break-words text-sm font-medium">{v.descrizione}</p>
                                <p className="text-xs tabular-nums text-muted-foreground">
                                  {t("Totale")} {qt(Number(v.quantita))} {v.unita ?? ""} · {t("Già affidato")} {qt(s.affidata)} · <span className={s.piena ? "" : "font-medium text-foreground"}>{t("Ancora da assegnare")} {qt(s.residua)}</span>
                                  {" · "}{t("acquisito {importo}", { importo: formatCurrency(Number(v.importo) || 0) })}
                                  {Number(v.costo_manodopera) > 0 && <> · {t("Costo previsto {prezzo}", { prezzo: `${formatCurrency(Number(v.costo_manodopera))}/${v.unita ?? ""}` })}</>}
                                </p>
                                {s.oltre > 0.0005 && <p className="text-xs font-medium text-red-700">{t("Affidati {quantita} più della voce: da rivedere (togli una quota, o registra un lavoro extra sul contratto)", { quantita: `${qt(s.oltre)} ${v.unita ?? ""}` })}</p>}
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {quote.length === 0 && !sue.length && <Badge variant="outline" className="h-5 px-1.5 text-xs font-normal">{t("Senza ditta")}</Badge>}
                                  {quote.map((a) => (
                                    <button key={a.id} type="button" disabled={a.stato === "a_contratto" || occupato}
                                      className="min-h-8 rounded-md border bg-background px-2 py-1 text-left text-xs hover:bg-muted disabled:opacity-80"
                                      title={a.stato === "a_contratto" ? t("In un contratto: si cambia con un lavoro extra") : t("Prezzo: {origine}", { origine: t(ORIGINE[a.origine_prezzo]) })}
                                      aria-label={`${t("Quota di {ditta} su {voce}", { ditta: nome(a.subappaltatore_id), voce: v.descrizione })}${a.attivita ? ` · ${a.attivita}` : ""}`}
                                      onClick={() => setInModifica({ id: a.id, attivita: a.attivita, quantita: scritto(a.quantita), prezzo: scritto(a.prezzo_unitario), comprende: a.comprende })}>
                                      <span className="font-medium">{nome(a.subappaltatore_id)}</span>{a.attivita && <span> · {a.attivita}</span>} · {qt(a.quantita)} {v.unita ?? ""} × {a.prezzo_unitario == null ? <span className="text-destructive">{t("prezzo da scrivere")}</span> : formatCurrency(a.prezzo_unitario)}
                                      {!a.attivita && a.comprende === "posa" ? ` · ${t("solo posa")}` : ""}{a.stato === "a_contratto" ? ` · ${t("a contratto")}` : ""}
                                    </button>
                                  ))}
                                </div>
                                {inModifica && quote.some((a) => a.id === inModifica.id) && (
                                  <div className="mt-2 flex w-full flex-wrap items-end gap-2 rounded-md border bg-muted/30 p-2">
                                    <label className="text-xs">{t("Quantità")}
                                      <Input value={inModifica.quantita} onChange={(e) => setInModifica({ ...inModifica, quantita: e.target.value })} inputMode="decimal" className="h-9 w-24 text-right" />
                                    </label>
                                    <label className="text-xs">{t("Prezzo")}
                                      <Input value={inModifica.prezzo} onChange={(e) => setInModifica({ ...inModifica, prezzo: e.target.value })} inputMode="decimal" placeholder="—" className="h-9 w-24 text-right" />
                                    </label>
                                    {!inModifica.attivita && <OfficeSelect label={t("Cosa comprende la quota")} className="h-9 w-40" value={inModifica.comprende}
                                      onValueChange={(c) => setInModifica({ ...inModifica, comprende: c as Comprende })}
                                      options={[{ value: "posa", label: t("Solo posa") }, { value: "fornitura_e_posa", label: t("Fornitura e posa") }]} />}
                                    <Button size="sm" disabled={occupato} onClick={() => modifica.mutate()}>{modifica.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{t("Salva")}</Button>
                                    <Button size="sm" variant="ghost" disabled={occupato} onClick={() => togli.mutate([inModifica.id])}><X className="mr-1 h-3.5 w-3.5" />{t("Togli")}</Button>
                                    <Button size="sm" variant="ghost" disabled={occupato} onClick={() => setInModifica(null)}>{t("Annulla")}</Button>
                                  </div>
                                )}
                              </div>
                            </div>
                            {sue.length > 0 && <div className="space-y-2 sm:pl-6">
                              {sue.map((r, i) => {
                                const e = errori.get(r.id);
                                // Il residuo superato si dice subito; il resto quando si conferma, per non sgridare mentre si scrive.
                                const visto = e && (mostraErrori || e.codice === "residuo" || e.codice === "doppia" || (e.codice === "altro_prezzo" && r.prezzo.trim())) ? e : undefined;
                                const dalServer = rifiuto?.voce === v.id && (!rifiuto.ditta || rifiuto.ditta === r.ditta);
                                const idErrore = `errore-${r.id}`;
                                const importo = importoRiga(leggiQuantita(r.quantita), leggiPrezzo(r.prezzo));
                                const p = r.origine !== "listino" && !r.attivita ? proposta(r.ditta, v.id) : undefined;
                                const chi = `${v.descrizione}${sue.length > 1 ? `, ${t("riga {n}", { n: i + 1 })}` : ""}`;
                                return (
                                  <div key={r.id} role="group" aria-label={`${t("Assegnazione")}: ${chi}`} className="rounded-lg border bg-blue-50/40 p-2 dark:bg-muted/30">
                                    <div className="grid grid-cols-2 items-start gap-2 md:grid-cols-[minmax(12rem,2fr)_8.5rem_8.5rem_minmax(7rem,1fr)_2.5rem]">
                                      {dittaFissa ? <p className="col-span-2 self-center text-sm font-medium md:col-span-1">{dittaFissa.nome}</p>
                                        : <SceltaDitta className="col-span-2 md:col-span-1" etichetta={`${t("Ditta")}, ${chi}`} ditte={elencoDitte} recenti={recenti} valore={r.ditta}
                                          disabilitata={occupato} errore={visto?.campo === "ditta"} descrittoDa={idErrore} onScegli={(d) => { ricordaDitta(companyId, d); /* Il prezzo di una ditta non passa a un’altra. */ cambia(r.id, r.ditta && r.ditta !== d ? { ditta: d, prezzo: "", origine: "" } : { ditta: d }); }} />}
                                      <label className="text-xs text-muted-foreground">{t("Quantità")}{v.unita ? ` (${v.unita})` : ""}
                                        <Input value={r.quantita} inputMode="decimal" disabled={occupato} aria-label={`${t("Quantità")}, ${chi}`} aria-invalid={visto?.campo === "quantita" || (dalServer && !visto) || undefined} aria-describedby={idErrore}
                                          onFocus={(ev) => ev.target.select()} onChange={(ev) => cambia(r.id, { quantita: ev.target.value })} className={`h-10 text-right tabular-nums text-foreground ${visto?.campo === "quantita" ? "border-destructive" : ""}`} />
                                      </label>
                                      <label className="text-xs text-muted-foreground">{t("Prezzo")}{v.unita ? ` (€/${v.unita})` : " (€)"}
                                        <Input value={r.prezzo} inputMode="decimal" disabled={occupato} placeholder={t("da definire")} aria-label={`${t("Prezzo")}, ${chi}`} aria-invalid={visto?.campo === "prezzo" || undefined} aria-describedby={idErrore}
                                          onFocus={(ev) => ev.target.select()} onChange={(ev) => cambia(r.id, { prezzo: ev.target.value, origine: "mano" })} className={`h-10 text-right tabular-nums text-foreground ${visto?.campo === "prezzo" ? "border-destructive" : ""}`} />
                                      </label>
                                      <p className="self-center text-xs text-muted-foreground md:text-right">{t("Importo")}
                                        <span className="block text-sm font-semibold tabular-nums text-foreground">{importo == null ? t("da definire") : formatCurrency(importo)}</span></p>
                                      <Button type="button" size="icon" variant="ghost" className="justify-self-end self-center" disabled={occupato} aria-label={`${t("Togli riga")}, ${chi}`}
                                        onClick={() => { tocca(); setRighe((x) => x.filter((y) => y.id !== r.id)); }}><Trash2 className="size-4" /></Button>
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                                      {r.attivita && <span>{r.attivita}</span>}
                                      {r.origine === "listino" && <span>{t("Prezzo dal listino della ditta")}</span>}
                                      {p && p.origine === "listino_ditta" && p.prezzo !== leggiPrezzo(r.prezzo) && <button type="button" className="min-h-8 text-primary underline" disabled={occupato} onClick={() => cambia(r.id, { origine: "" })}>{t("Usa il listino della ditta: {prezzo}", { prezzo: formatCurrency(p.prezzo) })}</button>}
                                      {p && p.origine !== "listino_ditta" && !r.prezzo.trim() && <button type="button" className="min-h-8 text-primary underline" disabled={occupato} onClick={() => cambia(r.id, { prezzo: scrittoPrezzo(p.prezzo), origine: "mano" })}>{t("Usa il nostro costo previsto: {prezzo}", { prezzo: formatCurrency(p.prezzo) })}</button>}
                                    </div>
                                    <p id={idErrore} role={visto || dalServer ? "alert" : undefined} className="text-xs font-medium text-destructive">{visto ? testoErrore(visto, v.unita) : dalServer ? rifiuto!.testo : ""}</p>
                                  </div>
                                );
                              })}
                              {!dittaFissa && <Button type="button" size="sm" variant="ghost" disabled={occupato} onClick={() => dividi(v)} aria-label={`${t("Dividi con un’altra ditta")}, ${v.descrizione}`}><Plus className="mr-1 size-4" />{t("Dividi con un’altra ditta")}</Button>}
                            </div>}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {gruppi.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">{voci.length ? t("Nessuna voce con questi filtri.") : t("La commessa non ha voci: si affidano le voci del computo o del preventivo.")}</p>}
            </div>
          </div>
        )}

        <DialogFooter className="!flex-col !items-stretch !gap-2 max-sm:!pt-2">
          {righe.length > 0 && <dl aria-label={t("Riepilogo dell’assegnazione")} aria-live="polite" className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-5">
            <Cifra nome={t("Costo previsto")} valore={conti.budget == null ? t("Budget non disponibile") : formatCurrency(conti.budget)} />
            <Cifra nome={t("Nuovo impegno")} valore={formatCurrency(conti.nuovo)} nota={conti.senzaPrezzo ? t("{n} senza prezzo", { n: conti.senzaPrezzo }) : undefined} forte />
            <Cifra className="max-sm:hidden" nome={t("Impegno complessivo")} valore={formatCurrency(conti.complessivo)} />
            <Cifra className="max-sm:hidden" nome={t("Residuo del previsto")} valore={conti.residuo == null ? "—" : formatCurrency(conti.residuo)} rosso={(conti.residuo ?? 0) < 0} />
            <Cifra className="max-sm:col-span-2" nome={t("Scostamento")} rosso={(conti.scostamento ?? 0) > 0}
              valore={conti.scostamento == null ? "—" : `${conti.scostamento > 0 ? "+" : ""}${formatCurrency(conti.scostamento)}${conti.scostamentoPct == null ? "" : ` (${conti.scostamentoPct > 0 ? "+" : ""}${conti.scostamentoPct.toLocaleString(intlCampo())}%)`}`}
              nota={conti.motivo === "prezzo" ? t("manca un prezzo") : conti.motivo === "attivita" ? t("non confrontabile per attività") : conti.scostamento == null ? undefined : conti.scostamento > 0 ? t("più del previsto") : conti.scostamento < 0 ? t("meno del previsto") : undefined} />
          </dl>}
          {rifiuto && !(rifiuto.voce && righe.some((r) => r.voce_id === rifiuto.voce && (!rifiuto.ditta || rifiuto.ditta === r.ditta))) && <p role="alert" className="text-sm font-medium text-destructive">{rifiuto.testo}</p>}
          {senzaListino && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{t("Il listino della ditta non si è letto: i prezzi vanno scritti a mano.")}</p>}
          {mostraErrori && errori.size > 0 && !daRimandare && <p role="alert" className="text-sm font-medium text-destructive">{t(errori.size === 1 ? "{n} riga da completare." : "{n} righe da completare.", { n: errori.size })}</p>}
          {chiedeChiusura ? (
            <div role="alertdialog" aria-label={t("Righe non confermate")} className="flex flex-wrap items-center justify-end gap-2">
              <p className="min-w-40 flex-1 text-sm font-medium">{t("Hai righe non confermate. Cosa ne fai?")}</p>
              <Button autoFocus variant="outline" onClick={() => setChiedeChiusura(false)}>{t("Continua a scrivere")}</Button>
              <Button variant="outline" onClick={() => { scartaBozza(); onChiudi(); }}>{t("Scarta")}</Button>
              {chiave && <Button onClick={salvaBozza}>{t("Salva bozza")}</Button>}
            </div>
          ) : righe.length > 0 ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {chiave && <Button variant="ghost" disabled={occupato} onClick={salvaBozza}>{t("Salva bozza")}</Button>}
              {onRichiediOfferte && !dittaFissa && <Button variant="outline" disabled={occupato} onClick={() => { if (chiave) conservaBozza(); onRichiediOfferte([...new Set(righe.map((r) => r.voce_id))]); }}>{t("Richiedi offerte")}</Button>}
              <Button className="max-sm:flex-1" disabled={occupato || cercaPrezzi} onClick={provaConferma}>
                {conferma.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{daRimandare ? t("Riprova l’invio") : t("Conferma assegnazione")}
              </Button>
            </div>
          ) : <div className="flex justify-end"><Button variant="outline" onClick={provaChiusura}>{t("Chiudi")}</Button></div>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Cifra({ nome, valore, nota, forte, rosso, className = "" }: { nome: string; valore: string; nota?: string; forte?: boolean; rosso?: boolean; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs text-muted-foreground">{nome}</dt>
      <dd className={`break-words tabular-nums ${forte ? "font-semibold" : "font-medium"} ${rosso ? "text-destructive" : ""}`}>{valore}{nota && <>{" "}<span className="whitespace-nowrap text-xs font-normal text-muted-foreground max-sm:inline-block sm:block">{nota}</span></>}</dd>
    </div>
  );
}
