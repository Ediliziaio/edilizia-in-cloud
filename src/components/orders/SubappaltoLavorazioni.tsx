import { ConfrontoPreventiviDitte } from "./ConfrontoPreventiviDitte";
/**
 * Il subappalto dentro «Organizza il lavoro»: richieste d'offerta, lavorazioni, contratti.
 *
 * Le offerte parziali richiedono almeno un prezzo. Una volta collegata al contratto
 * la richiesta è bloccata dal registro. Le voci residue si possono richiedere a parte.
 *
 * 2. **Se la ditta ha un listino, i prezzi vengono da lì.** L'ordine delle fonti è scritto
 *    e mostrato riga per riga: foglio Excel tornato dalla ditta → prezzo scritto a mano →
 *    listino della ditta → niente (da definire). Il costo aziendale non è una fonte: è una
 *    stima nostra, si mostra accanto e non riempie mai la casella. Il listino riempie solo
 *    le caselle vuote; il foglio della ditta può scavalcare un prezzo nostro, ma la riga lo
 *    dichiara («sostituito il nostro 18,00»). Lo scarto fra il prezzo offerto e quello del
 *    listino si segnala sempre. L'abbinamento voce↔listino è quello che c'è già
 *    (`affidamento_prezzi_proposti`, come nel contratto): non se ne scrive un secondo.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ClipboardList, FileSpreadsheet, FileText, Handshake, Mail, MoreHorizontal, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { nomeBreve } from "@/lib/acquisti/fabbisogno";
import { useAuth } from "@/contexts/AuthContext";
import { useRegistroSubappaltoLocale } from "@/hooks/useRegistroSubappaltoLocale";
import { useDatiAffidaContratto } from "@/hooks/useDatiAffidaContratto";
import { useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { supabase } from "@/integrations/supabase/client";
import { INTERA_COMMESSA, vociDelSubappalto, type AmbitoLavoro } from "@/lib/orders/previsionaleLavoro";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { formatCurrency } from "@/lib/formatters";
import { situazioneSubappalto, type RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";
import { prezziOfferta, riepilogoOfferta, type FontePrezzo } from "@/lib/subappaltatori/prezziOfferta";
import { useListinoDittaVoci } from "@/hooks/useListinoDittaVoci";
import type { RigaElencoLavori } from "@/lib/subappaltatori/contrattoSubappaltoHtml";
import type { ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
import { AffidaContrattoDaCommessa, type ComputoDaLavorazioni } from "./AffidaContrattoDialog";
import { useAffidamentiCommessa } from "@/hooks/useAffidamentiCommessa";
import { AffidaVociDialog } from "./AffidaVociDialog";
import { ComputoSubappaltoAnteprima } from "./ComputoSubappaltoAnteprima";
import { ContrattiSubappaltoCommessa } from "./ContrattiSubappaltoCommessa";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const EmailComposeDialog = lazy(() => import("@/pages/azienda/email/components/EmailComposeDialog")
  .then((modulo) => ({ default: modulo.EmailComposeDialog })));
const misura = { format: (n: number) => new Intl.NumberFormat(intlCampo(), { maximumFractionDigits: 3 }).format(n) };
const oggi = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
const dataIt = (data: string) => data.slice(0, 10).split("-").reverse().join("/");
const colori: Record<string, string> = {
  "Da quotare": "border-amber-200 bg-amber-50 text-amber-900",
  "In attesa di offerta": "border-blue-200 bg-blue-50 text-blue-900",
  "Offerta ricevuta": "border-teal-200 bg-teal-50 text-teal-900",
  "Offerta parziale": "border-amber-200 bg-amber-50 text-amber-900",
  "Prezzo da definire": "border-amber-200 bg-amber-50 text-amber-900",
  "A contratto": "border-emerald-200 bg-emerald-50 text-emerald-900",
  "Contratto collegato": "border-emerald-200 bg-emerald-50 text-emerald-900",
};
export type AperturaSubappalto = "lavorazioni" | "nuova-richiesta";
/** Un'azione del menu «⋯» di una richiesta. */
type AzioneRichiesta = { testo: string; disabilitata: boolean; esegui: () => void };
type SchedaSubappalto = "offerte" | "lavorazioni" | "contratti";

function RegistraOfferta({ richiesta, orderId, onSalva, onAnnulla, salvaInCorso }: {
  richiesta: RichiestaDaLavorazioni;
  orderId: string;
  onSalva: (offerta: NonNullable<RichiestaDaLavorazioni["offerta"]>) => void;
  salvaInCorso: boolean;
  onAnnulla: () => void;
}) {
  const t = useT();
  const [data, setData] = useState(richiesta.offerta?.data ?? oggi());
  const [riferimento, setRiferimento] = useState(richiesta.offerta?.riferimento ?? "");
  /** Solo quello che l'utente o il foglio della ditta hanno scritto: il listino NON sta qui. */
  const [testi, setTesti] = useState<Record<string, string>>(() => Object.fromEntries(
    Object.entries(richiesta.offerta?.prezzi ?? {}).map(([id, prezzo]) => [id, String(prezzo).replace(".", ",")]),
  ));
  /** Da dove viene un prezzo scritto: chi guarda non deve indovinarlo. Il listino si deduce. */
  const [fonti, setFonti] = useState<Record<string, "foglio" | "mano">>({});
  /** Quello che il foglio della ditta ha scavalcato: si dice riga per riga, non sparisce in silenzio. */
  const [sostituiti, setSostituiti] = useState<Record<string, string>>({});
  const [noteDitta, setNoteDitta] = useState<Record<string, string>>({});
  const [daFoglio, setDaFoglio] = useState<{ abbinate: number; scoperte: number; avvisi: string[]; sostituiti: number }>();
  const [leggoFoglio, setLeggoFoglio] = useState(false);
  const sceltaFile = useRef<HTMLInputElement>(null);
  const { prezzi: daListino, inCorso: leggoListino } = useListinoDittaVoci(orderId, richiesta.dittaId, richiesta.righe);
  /**
   * Il prezzo del listino della ditta si MOSTRA, non si copia nello stato (29/11/2026).
   * Prima lo scriveva un effetto che aveva `prezzi` fra le dipendenze e dentro chiamava
   * `setPrezzi`: si rincorreva da solo a ogni render, e su una richiesta con molte voci si
   * vedeva. Derivandolo, il precompilato arriva da sé quando il listino finisce di caricare,
   * e non c'è una seconda mappa di fonti da tenere in sincrono.
   * Quello che l'utente o il foglio scrivono vince sempre, anche quando è una casella
   * svuotata a mano: `??` cade solo su `undefined`, quindi una stringa vuota resta vuota e
   * la voce torna «da quotare».
   */
  const casella = (id: string) => {
    const scritto = testi[id];
    if (scritto != null) return scritto;
    const prezzo = daListino.listino.get(id);
    return prezzo == null ? "" : String(prezzo).replace(".", ",");
  };
  const fonteDi = (id: string): FontePrezzo =>
    fonti[id] ?? (testi[id] == null && daListino.listino.has(id) ? "listino" : "mano");
  /** Il foglio che abbiamo mandato, tornato compilato: i prezzi entrano nei campi senza ricopiarli. */
  const leggiFoglio = async (file: File) => {
    setLeggoFoglio(true);
    try {
      const { leggiOffertaDaFile } = await import("@/lib/subappaltatori/importaOffertaExcel");
      const esito = await leggiOffertaDaFile(file, richiesta);
      if (esito.errore) { setDaFoglio(undefined); toast.error(esito.errore); return; }
      const scritti = Object.entries(esito.prezzi).map(([id, prezzo]) => [id, String(prezzo).replace(".", ",")] as const);
      // Quello che la ditta scrive vince su quello che avevamo messo noi, ma la riga lo dichiara.
      const scavalcati = Object.fromEntries(scritti
        .filter(([id, testo]) => casella(id).trim() && casella(id).trim() !== testo)
        .map(([id]) => [id, casella(id).trim()]));
      setTesti((precedenti) => ({ ...precedenti, ...Object.fromEntries(scritti) }));
      setFonti((f) => ({ ...f, ...Object.fromEntries(scritti.map(([id]) => [id, "foglio" as const])) }));
      setSostituiti((s) => ({ ...s, ...scavalcati }));
      setNoteDitta(esito.note);
      setDaFoglio({ abbinate: esito.abbinate, scoperte: esito.scoperte, avvisi: esito.avvisi, sostituiti: Object.keys(scavalcati).length });
      toast.success(t(esito.abbinate === 1 ? "Letto 1 prezzo dal foglio della ditta." : "Letti {n} prezzi dal foglio della ditta.", { n: esito.abbinate }));
    } catch {
      toast.error(t("Non riesco a leggere il file: vanno bene Excel (.xlsx) e CSV."));
    } finally { setLeggoFoglio(false); }
  };
  const righePrezzo = richiesta.righe.filter((r) => casella(r.id).trim()).map((r) => [r.id, parseAssignmentAmount(casella(r.id), 2)] as const);
  const prezziValidi = Object.fromEntries(righePrezzo) as Record<string, number | null>;
  const fontiMostrate = Object.fromEntries(righePrezzo.map(([id]) => [id, fonteDi(id)])) as Record<string, FontePrezzo>;
  const dettaglio = prezziOfferta(richiesta.righe, prezziValidi, fontiMostrate, daListino.listino);
  const conto = riepilogoOfferta(richiesta.righe, dettaglio);
  const scritti = righePrezzo.filter(([, prezzo]) => prezzo != null && prezzo > 0);
  /**
   * Una casella scritta che non dà un prezzo ferma il salvataggio, e la riga dice perché:
   * altrimenti il bottone resta spento e nessuno sa quale riga lo tiene giù. Due cause diverse,
   * due frasi: un numero che non si legge si riscrive, uno zero quasi sempre vuol dire «incluso
   * in un'altra voce» e la via d'uscita è lasciare il campo in bianco.
   *
   * Qui lo zero FERMA, mentre dal foglio della ditta lo stesso zero passa con un avviso: sembra
   * un'incoerenza e non lo è. Le due strade finiscono uguali — in nessuna delle due uno zero
   * diventa un prezzo — e cambia solo come si dice. Il file si legge una volta sola e si può solo
   * avvisare; il campo lo stai guardando adesso, quindi fermarti qui ti fa correggere subito.
   */
  const bloccate = new Map(righePrezzo
    .filter(([, prezzo]) => prezzo == null || !(prezzo > 0))
    .map(([id, prezzo]) => [id, prezzo === 0 ? "zero" : "illeggibile"] as const));
  // Il registro accetta prezzi parziali purché almeno una voce sia quotata.
  const valida = scritti.length > 0 && !!data && data <= oggi() && bloccate.size === 0;
  const nomeFonte: Record<FontePrezzo, string> = {
    foglio: t("dal foglio della ditta"),
    listino: t("dal listino di {ditta}", { ditta: richiesta.ditta }),
    mano: t("scritto a mano"),
  };
  return <fieldset disabled={salvaInCorso} className="min-w-0 space-y-3 rounded-lg border bg-muted/25 p-3">
    <legend className="px-1 text-sm font-semibold">{richiesta.offerta ? t("Modifica offerta") : t("Registra offerta")}</legend>
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed bg-background p-2.5">
      <FileSpreadsheet className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
        {t("Scrivi i prezzi nelle righe oppure carica il foglio compilato dalla ditta.")}
      </p>
      <input ref={sceltaFile} type="file" accept=".xlsx,.xlsm,.csv,.tsv" className="sr-only" tabIndex={-1}
        aria-label={t("Foglio dell’offerta compilato dalla ditta")} onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void leggiFoglio(file);
      }} />
      <Button type="button" size="sm" variant="outline" disabled={leggoFoglio} onClick={() => sceltaFile.current?.click()}>
        <Upload className="size-4" aria-hidden="true" />{leggoFoglio ? t("Leggo il file…") : t("Carica il foglio della ditta")}
      </Button>
    </div>
    {daFoglio && <div role="status" className="space-y-1 rounded-md border border-teal-200 bg-teal-50 p-2.5 text-xs text-teal-900">
      <p className="font-medium">
        {t("{n} di {totale} voci prese dal foglio", { n: daFoglio.abbinate, totale: richiesta.righe.length })}
        {daFoglio.scoperte > 0 && ` · ${t("{n} da compilare a mano", { n: daFoglio.scoperte })}`}
      </p>
      {daFoglio.avvisi.length > 0 && <ul className="list-disc space-y-0.5 pl-4">
        {/* Per indice: due righe della stessa voce possono dare lo stesso avviso. */}
        {daFoglio.avvisi.map((avviso, indice) => <li key={indice}>{avviso}</li>)}
      </ul>}
      {daFoglio.sostituiti > 0 && <p>{t(daFoglio.sostituiti === 1
        ? "1 prezzo che avevamo già messo è stato sostituito da quello della ditta: la riga lo dice."
        : "{n} prezzi che avevamo già messo sono stati sostituiti da quelli della ditta: le righe lo dicono.", { n: daFoglio.sostituiti })}</p>}
      <p>{t("Controlla i prezzi qui sotto prima di salvare: quello che salvi è quello che vale.")}</p>
    </div>}
    <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
      <label className="space-y-1 text-sm">{t("Ricevuta il")}<Input type="date" value={data} max={oggi()} onChange={(e) => setData(e.target.value)} /></label>
      <label className="space-y-1 text-sm">{t("Riferimento dell’offerta")}<Input value={riferimento} maxLength={250} onChange={(e) => setRiferimento(e.target.value)} placeholder={t("Numero o riferimento della ditta")} /></label>
    </div>
    <p className="text-xs text-muted-foreground">
      {t("Prezzo unitario IVA esclusa. Le voci che la ditta non ha ancora quotato si lasciano vuote: restano da quotare e il prezzo si mette quando arriva.")}
      {leggoListino && ` · ${t("cerco i prezzi nel listino della ditta…")}`}
    </p>
    <div className="divide-y rounded-md border bg-white">
      {richiesta.righe.map((r) => {
        const riga = dettaglio.get(r.id);
        const stima = daListino.stima.get(r.id);
        return <label key={r.id} className="flex flex-wrap items-center justify-between gap-2 bg-background p-2.5 text-sm">
          <span className="min-w-0 flex-1 basis-40">
            <span className="line-clamp-2 break-words" title={r.descrizione}>{r.descrizione}</span>
            <span className="block text-xs text-muted-foreground">{misura.format(r.quantita)} {r.unita}</span>
            {noteDitta[r.id] && <span className="mt-0.5 block text-xs italic text-muted-foreground">{t("Nota della ditta")}: {noteDitta[r.id]}</span>}
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {bloccate.has(r.id)
                ? <span role="alert" className="text-destructive">{bloccate.get(r.id) === "zero"
                  ? t("Zero non è un prezzo: se il lavoro è compreso in un’altra voce lascia il campo in bianco, resta da quotare.")
                  : t("Questo prezzo non si legge: scrivilo come 12,50.")}</span>
                : riga?.valore == null
                ? <span className="text-amber-800">{t("Prezzo da definire")}{stima != null && ` · ${t("stima nostra {importo}", { importo: formatCurrency(stima) })}`}</span>
                : <>
                  {nomeFonte[riga.fonte ?? "mano"]}
                  {riga.scartoPct != null && riga.listino != null && <span className="text-amber-800">
                    {" · "}{t("a listino {importo}", { importo: formatCurrency(riga.listino) })}
                    {" "}({riga.scartoPct > 0 ? "+" : ""}{riga.scartoPct.toLocaleString(intlCampo())}%)
                  </span>}
                  {sostituiti[r.id] && <span className="text-amber-800">{" · "}{t("sostituito il nostro {prezzo}", { prezzo: sostituiti[r.id] })}</span>}
                </>}
            </span>
          </span>
          <Input className="w-28 text-right tabular-nums" aria-label={t("Prezzo offerto per {voce}", { voce: r.descrizione })} inputMode="decimal" value={casella(r.id)}
            aria-invalid={bloccate.has(r.id) || undefined}
            onChange={(e) => {
              setTesti((p) => ({ ...p, [r.id]: e.target.value }));
              setFonti((f) => ({ ...f, [r.id]: "mano" }));
            }} placeholder={`€ / ${r.unita || t("unità")}`} />
        </label>;
      })}
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2">
      <p className="mr-auto text-sm text-muted-foreground">
        {t("{n} di {totale} voci quotate", { n: conto.quotate, totale: richiesta.righe.length })}
        {" · "}<strong className="tabular-nums text-foreground">{formatCurrency(conto.totale)}</strong>{" "}
        {conto.parziale ? t("quotato finora, IVA esclusa") : t("IVA esclusa")}
        {conto.scoperte > 0 && <span className="block text-amber-800">
          {t(conto.scoperte === 1 ? "1 voce resta da quotare: il prezzo si può mettere dopo." : "{n} voci restano da quotare: i prezzi si possono mettere dopo.", { n: conto.scoperte })}
        </span>}
        {/* Perché il bottone è spento: la riga che blocca ha già l'avviso suo, qui si dice quante sono. */}
        {!scritti.length && !bloccate.size && <span className="block">{t("Inserisci almeno un prezzo per salvare l’offerta.")}</span>}
        {bloccate.size > 0 && <span role="alert" className="block text-destructive">
          {t(bloccate.size === 1 ? "1 prezzo da sistemare per salvare." : "{n} prezzi da sistemare per salvare.", { n: bloccate.size })}
        </span>}
        {!!data && data > oggi() && <span role="alert" className="block text-destructive">{t("La data di ricezione non può essere nel futuro.")}</span>}
        {!data && <span role="alert" className="block text-destructive">{t("Indica il giorno in cui è arrivata l’offerta.")}</span>}
      </p>
      <Button size="sm" variant="outline" onClick={onAnnulla}>{t("Annulla")}</Button>
      <Button size="sm" disabled={!valida || salvaInCorso} onClick={() => onSalva({
        data, riferimento: riferimento.trim(), prezzi: Object.fromEntries(scritti) as Record<string, number>,
      })}>{conto.parziale && conto.quotate > 0 ? t("Salva offerta parziale") : t("Salva offerta")}</Button>
    </div>
  </fieldset>;
}

export function SubappaltoLavorazioni({ orderId, companyId, ambiti, albero, apertura, onOccupato, apri, richiedi }: {
  orderId: string; companyId: string; ambiti: AmbitoLavoro[]; albero: readonly AmbitoLavoro[];
  apertura?: AperturaSubappalto;
  onOccupato?: (si: boolean) => void;
  apri?: () => void;
  richiedi?: () => void;
}) {
  const t = useT();
  const { user, effectiveCompany: azienda } = useAuth();
  const { registro, aggiorna, disponibile, carica, errore, riprova, salvaInCorso } = useRegistroSubappaltoLocale(companyId, orderId, user?.id);
  const misurate = useVociPrevisteFasi(orderId, true);
  const affidamenti = useAffidamentiCommessa(orderId);
  const [ripartisci, setRipartisci] = useState(false);
  const datiContratti = useDatiAffidaContratto(orderId, companyId);
  const [scheda, setScheda] = useState<SchedaSubappalto>(apertura === "lavorazioni" || !disponibile ? "lavorazioni" : "offerte");
  const [composizione, setEditor] = useState<ComputoDaLavorazioni | "dalla-selezione" | undefined>(
    apertura === "nuova-richiesta" ? "dalla-selezione" : undefined,
  );
  const [salvataggio, setSalvataggio] = useState(false);
  const segnalaSalvataggio = useCallback((si: boolean) => { setSalvataggio(si); onOccupato?.(si); }, [onOccupato]);
  const [ricerca, setRicerca] = useState("");
  const [statoFiltro, setStatoFiltro] = useState("");
  const [filtroSelezione, setFiltroSelezione] = useState(false);
  const [anteprima, setAnteprima] = useState<string>();
  const [manuale, setManuale] = useState(false);
  const [ultimaBozza, setUltimaBozza] = useState<string>();
  const titoloBozza = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (scheda === "offerte" && ultimaBozza) titoloBozza.current?.focus();
  }, [scheda, ultimaBozza]);
  const [contrattoAperto, setContrattoAperto] = useState<string>();
  const [offerta, setOfferta] = useState<RichiestaDaLavorazioni>();
  const [email, setEmail] = useState<{ richiesta: RichiestaDaLavorazioni; context: ComposeContext }>();
  const [caricaEmail, setCaricaEmail] = useState(false);

  const misure = new Map(misurate.data?.map((v) => [v.id, v]));
  const idsMisurati = new Set(vociDelSubappalto(ambiti, albero));
  const intera = ambiti.some((a) => a.id === INTERA_COMMESSA);
  const espansi = albero.filter((a) => ambiti.some((b) =>
    a.id === b.id || (a.faseId && (intera || a.faseId === b.id))));
  const inclusi = espansi.filter((a) => a.voceId ? idsMisurati.has(a.voceId)
    : a.sottofaseId || (a.faseId && !albero.some((b) => a.faseId === b.faseId && b.id !== a.id)));
  const contratti = datiContratti.data?.contratti as Array<{ id: string; stato: string; firmato_il: string | null; elenco_lavori: unknown }> | undefined;
  const bozze = new Set((contratti ?? []).filter((c) => c.stato === "bozza" && !c.firmato_il).map((c) => c.id));
  const lavoriAContratto = (contratti ?? []).filter((c) => c.stato !== "risolto").flatMap((c) =>
    Array.isArray(c.elenco_lavori) ? (c.elenco_lavori as RigaElencoLavori[]).map((r) => ({ ...r, bozza: c.stato === "bozza" && !c.firmato_il })) : []);
  const righe = inclusi.map((ambito) => {
    const misuraVoce = ambito.voceId ? misure.get(ambito.voceId) : undefined;
    const unita = misuraVoce?.unita ?? (ambito.voceId ? "" : "a corpo");
    const quantita = misuraVoce?.quantita ?? (ambito.voceId ? 0 : 1);
    const collegati = lavoriAContratto.filter((r) => ambito.voceId
      ? r.voce_id === ambito.voceId && !r.affidamento_id
      : !r.voce_id && r.unita === "a corpo" && (ambito.sottofaseId ? r.sottofase_id === ambito.sottofaseId : r.fase_id === ambito.faseId && !r.sottofase_id));
    const situazione = situazioneSubappalto(ambito.id, quantita, registro, affidamenti.data ?? [], {
      bozze,
      aCorpo: collegati.filter((r) => !r.bozza).reduce((tot, r) => tot + Number(r.quantita), 0),
      aCorpoInBozza: collegati.filter((r) => r.bozza).reduce((tot, r) => tot + Number(r.quantita), 0),
    });
    const importi = [
      situazione.contrattata > 0 && t("{q} {unita} a contratto", { q: misura.format(situazione.contrattata), unita }),
      situazione.inContrattoBozza > 0 && t("{q} {unita} in bozza di contratto", { q: misura.format(situazione.inContrattoBozza), unita }),
      situazione.inAffidamentoBozza > 0 && t("{q} {unita} assegnati in bozza", { q: misura.format(situazione.inAffidamentoBozza), unita }),
      situazione.residua > 0 && (unita === "a corpo" ? t("A corpo") : t(situazione.interna ? "{q} {unita} interni" : "{q} {unita} da affidare", { q: misura.format(situazione.residua), unita })),
    ].filter(Boolean).join(" · ");
    return { ambito, ...situazione, dettaglio: situazione.attivita.length ? situazione.attivita.join(" · ") : importi };
  });
  const chiavi = new Set(righe.map((r) => r.ambito.id));
  const fasiSelezionate = new Set(ambiti.filter((a) => a.id === a.faseId).map((a) => a.id));
  const richiesteSelezionate = registro.richieste.filter((r) => r.righe.some((v) =>
    intera || chiavi.has(v.ambito) || (v.faseId && fasiSelezionate.has(v.faseId))));
  const elencoRichieste = filtroSelezione ? richiesteSelezionate : registro.richieste;
  const parole = ricerca.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const richieste = elencoRichieste.filter(r => {
    if (r.id === offerta?.id) return true;
    const stato = r.offerta?.contrattoId || r.contrattoId ? "Con contratto"
      : r.offerta ? (riepilogoOfferta(r.righe, r.offerta.prezzi).parziale ? "Da completare" : "Pronte")
      : r.inviataIl ? "In attesa" : "Bozze";
    if (statoFiltro && statoFiltro !== stato) return false;
    if (!parole.length) return true;
    const testo = [r.ditta, r.offerta?.riferimento, ...r.righe.flatMap(v => [v.fase, v.descrizione])].join(" ").toLowerCase();
    return parole.every(p => testo.includes(p));
  });
  const azzeraFiltri = () => { setRicerca(""); setStatoFiltro(""); };
  const aperte = registro.richieste.filter((r) => !(r.offerta?.contrattoId ?? r.contrattoId));
  const inAttesa = aperte.filter((r) => r.inviataIl && !r.offerta).length;
  const daCompletare = aperte.filter((r) => r.offerta && riepilogoOfferta(r.righe, r.offerta.prezzi).scoperte > 0).length;
  const pianoQuote = useState<Record<string,string>>({});
  const quotabili = righe.filter(r => !r.interna && r.residua > 0);
  const coperte = righe.filter(r => !r.interna && !r.residua && r.contrattata + r.inContrattoBozza + r.inAffidamentoBozza > 0);
  const senzaMisura = righe.filter(r => !r.interna && !r.residua && !(r.contrattata + r.inContrattoBozza + r.inAffidamentoBozza));
  const computoSelezionato = (soloRichiesta: boolean, scelte: ReadonlyArray<{ ambito: AmbitoLavoro }>): ComputoDaLavorazioni => ({
    soloRichiesta,
    ambiti: scelte.length === 1 ? [scelte[0].ambito] : ambiti,
    voci: scelte.flatMap(({ ambito }) => ambito.voceId ? [ambito.voceId] : []),
    aCorpo: scelte.flatMap(({ ambito }) => ambito.voceId ? [] : [ambito]),
  });
  const prepara = (soloRichiesta: boolean, scelte: ReadonlyArray<{ ambito: AmbitoLavoro }>) => setEditor(computoSelezionato(soloRichiesta, scelte));
  const erroreLettura = misurate.isError || affidamenti.isError || datiContratti.isError || !!errore;
  const pronto = !!(misurate.data && affidamenti.data && datiContratti.data) && !carica && !erroreLettura;
  const editor = composizione === "dalla-selezione" ? undefined : composizione;
  if (composizione === "dalla-selezione" && pronto) {
    setEditor(disponibile && quotabili.length ? computoSelezionato(true, quotabili) : undefined);
  }
  const apriContratto = (id: string) => {
    setContrattoAperto(id);
    setScheda("contratti");
  };
  const usaComputo = (r: RichiestaDaLavorazioni, daOfferta: boolean) => setEditor({
    ambiti: albero.filter((a) => r.righe.some((v) => v.ambito === a.id)),
    voci: r.righe.filter((v) => v.ambito.startsWith("v:") && (!daOfferta || r.offerta?.prezzi[v.id] != null)).map((v) => v.ambito.slice(2)),
    ...(daOfferta ? { offerta: r } : { richiesta: r }),
  });
  const computoOrigine = editor?.offerta ?? editor?.richiesta;
  const apriEmail = async (richiesta: RichiestaDaLavorazioni) => {
    if (caricaEmail || !azienda || azienda.id !== companyId) return;
    setCaricaEmail(true);
    try {
      const [{ data, error }, { fileComputoRichiesta, documentoRichiestaSubappalto }, { fileFoglioRichiesta }, { corpoDocumento }] = await Promise.all([
        supabase.from("subappaltatori").select("email").eq("company_id", companyId).eq("id", richiesta.dittaId).single(),
        import("@/lib/subappaltatori/richiestaOffertaPdf"),
        import("@/lib/subappaltatori/richiestaOffertaExcel"),
        import("@/lib/documentiOperativi/modello"),
      ]);
      if (error) throw error;
      const documento = documentoRichiestaSubappalto(richiesta);
      // Due allegati: il PDF da leggere e il foglio da compilare, che ci torna coi prezzi esatti.
      const [pdf, foglio] = await Promise.all([fileComputoRichiesta(richiesta, azienda), fileFoglioRichiesta(richiesta, azienda)]);
      setEmail({ richiesta, context: {
        mode: "new", initialTo: data?.email ? [data.email] : [],
        initialSubject: ["Richiesta d’offerta " + documento.numero, richiesta.commessa].filter(Boolean).join(" · "),
        // La frase sul foglio va PRIMA della chiusura, non dopo «Cordiali saluti», e dà del Vi
        // come il resto della lettera.
        initialBodyHtml: corpoDocumento(documento, azienda, true,
          t("In allegato trovate anche il foglio Excel da compilare: scrivete i prezzi unitari nella colonna «Prezzo unitario €» e rimandatecelo, così li riportiamo senza ricopiarli. La colonna «Rif.» va lasciata com’è: serve a ritrovare le voci.")),
        documentiDaAllegare: [pdf, foglio],
      } });
    } catch { toast.error(t("Non riesco a preparare l’email. Riprova.")); }
    finally { setCaricaEmail(false); }
  };
  /** I due documenti della richiesta: il PDF da leggere e il foglio Excel da compilare. */
  const scarica = async (richiesta: RichiestaDaLavorazioni, tipo: "pdf" | "excel") => {
    if (!azienda || azienda.id !== companyId) return;
    try {
      if (tipo === "pdf") {
        const { scaricaComputoRichiesta } = await import("@/lib/subappaltatori/richiestaOffertaPdf");
        await scaricaComputoRichiesta(richiesta, azienda);
      } else {
        const { scaricaFoglioRichiesta } = await import("@/lib/subappaltatori/richiestaOffertaExcel");
        await scaricaFoglioRichiesta(richiesta, azienda);
      }
    } catch {
      toast.error(tipo === "pdf" ? t("Non riesco a scaricare il PDF.") : t("Non riesco a creare il foglio Excel."));
    }
  };

  if (editor) return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold">{manuale ? t("Offerta ricevuta · 1 di 2 · Ditta e lavorazioni") : editor.soloRichiesta ? t("Nuova richiesta di preventivo") : t("Prepara contratto di subappalto")}</h3>
      <Button variant="ghost" size="sm" disabled={salvataggio} onClick={() => { setManuale(false); setEditor(undefined); }}>
        <ArrowLeft className="size-4" aria-hidden="true" />{scheda === "offerte" ? t("Torna alle richieste") : t("Torna al subappalto")}
      </Button>
    </div>
    {editor.offerta && registro.richieste.find(r=>r.id===editor.offerta?.id)?.righe.some((v,i)=>v.quantita!==editor.offerta?.righe[i]?.quantita) &&
      <p role="status" className="rounded-md bg-muted p-2 text-sm">{t("La quantità è diversa dall’offerta iniziale. Verifica il prezzo unitario con la ditta prima di salvare.")}</p>}
    <AffidaContrattoDaCommessa key={computoOrigine ? `${editor.offerta ? "offerta" : "richiesta"}:${computoOrigine.id}` : "nuovo"} orderId={orderId} companyId={companyId} incorporato partenza={manuale ? {...editor,offertaManuale:true} : editor}
      onOccupato={segnalaSalvataggio}
      offerte={registro.richieste.filter((r) => r.offerta && !r.offerta.contrattoId && !r.contrattoId)} onCaricaOfferta={(r) => usaComputo(r, true)}
      dittaFissa={computoOrigine ? { id: computoOrigine.dittaId, nome: computoOrigine.ditta } : undefined}
      multiple
      suRichiesta={disponibile ? async (r, altre) => {
        await aggiorna(altre?.length ? {tipo:"multiple",richiesta:r,altre} : { tipo: "crea", richiesta: r });
        setScheda("offerte");
        setFiltroSelezione(false);
        azzeraFiltri();
        setUltimaBozza(r.id);
        setAnteprima(undefined);
        setEditor(undefined);
        if (manuale) { setOfferta(r); setManuale(false); toast.success(t("Bozza pronta. Inserisci i prezzi ricevuti.")); }
        else toast.success(altre?.length ? t("{n} bozze salvate. Nessun invio effettuato.",{n:altre.length+1}) : t("Richiesta salvata in bozza."));
      } : undefined}
      onChiudi={() => { setManuale(false); setEditor(undefined); }}
      onContrattoSalvato={(contrattoId) => {
        apriContratto(contrattoId);
        if (computoOrigine) void aggiorna({ tipo: "contratto", id: computoOrigine.id, contrattoId, daOfferta: !!editor.offerta })
          .catch(() => toast.warning(t("Contratto salvato. Aggiornamento del computo da riprovare.")));
      }} />
  </div>;
  if (erroreLettura) return <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
    <span>{errore?.message ?? t("Non riesco a leggere lo stato del subappalto.")}</span>
    <Button size="sm" variant="outline" onClick={() => { void misurate.refetch(); void affidamenti.refetch(); void datiContratti.refetch(); void riprova(); }}>{t("Riprova")}</Button>
  </div>;
  if (!misurate.data || !affidamenti.data || !datiContratti.data || carica || composizione === "dalla-selezione") return <p role="status" className="text-sm text-muted-foreground">{t("Carico il subappalto…")}</p>;

  const elenco = righe.length > 0 && <ul aria-label={t("Lavorazioni del subappalto")} className="divide-y overflow-hidden rounded-lg border bg-background">
    {(apri ? righe.slice(0, 4) : righe).map((r) => {
      const { nome } = r.ambito;
      const breve = nome.length > 85 ? nomeBreve(nome).titolo : nome;
      return <li key={r.ambito.id} className="grid items-start gap-2.5 px-3 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className="break-words font-medium">{breve}</p>
          {r.dettaglio && <p className="mt-0.5 text-xs text-muted-foreground">{r.dettaglio}</p>}
          {!apri && breve !== nome && <details className="group mt-1 text-xs text-muted-foreground">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 hover:text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronDown className="size-3.5 group-open:rotate-180" aria-hidden="true" />{t("Descrizione")}
            </summary>
            <p className="mt-1.5 break-words leading-relaxed">{nome}</p>
          </details>}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <Badge variant="outline" className={colori[r.stato]}>{t(r.stato)}</Badge>
          {!apri && disponibile && r.residua > 0 && <Button size="sm" variant="ghost" className="h-7" disabled={salvaInCorso} onClick={() => {
            void aggiorna({ tipo: "interno", interno: !r.interna, ambito: r.ambito.id }).catch((e: Error) => toast.error(e.message));
          }}>{r.interna ? t("Rimetti da quotare") : t("Lavoro interno")}</Button>}
          {!apri && disponibile && !r.interna && r.residua > 0 && <Button size="sm" variant="outline" className="h-7" disabled={salvaInCorso} onClick={() => prepara(true, [r])}>{t("Chiedi preventivo")}</Button>}
        </div>
      </li>;
    })}
    {apri && righe.length > 4 && <li className="px-3 py-2 text-xs text-muted-foreground">{t("Altre {n} lavorazioni in Subappalto", { n: righe.length - 4 })}</li>}
  </ul>;

  if (apri) return <section className="space-y-3" aria-label={t("Riepilogo subappalto")}>
    <header className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Handshake className="size-4 text-primary" aria-hidden="true" />{t("Subappalto")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{righe.length === 0 ? t("Nessuna lavorazione nella selezione")
          : quotabili.length === 0 ? t("Nessuna lavorazione da quotare")
          : t(quotabili.length === 1 ? "{n} voce da affidare" : "{n} voci da affidare", { n: quotabili.length })}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {richiedi && disponibile && quotabili.length>0 && <Button size="sm" onClick={richiedi}>{t("Chiedi preventivo")}</Button>}
        <Button size="sm" variant="outline" onClick={apri}>{t("Gestisci subappalto")}</Button>
      </div>
    </header>
    {elenco}
  </section>;

  const segnaInviata = async (id: string) => {
    await aggiorna({ tipo: "invia", id });
    toast.success(t("Richiesta segnata come inviata."));
  };

  const daRipartire = misurate.data.filter(v => idsMisurati.has(v.id));
  return <section className="space-y-3" aria-label={t("Subappalto")}>
        <Button size="sm" variant="outline" disabled={!daRipartire.length || salvaInCorso} onClick={() => setRipartisci(true)}>{t("Ripartisci tra più ditte")}</Button>
        <p className="text-xs text-muted-foreground">{t("Voci del computo nella selezione")} · {daRipartire.length} / {misurate.data.length}</p>
        {!!coperte.length && <p className="text-xs text-muted-foreground">{t("Quantità già coperte, escluse dalla nuova richiesta")} · {coperte.length}</p>}
        {!!senzaMisura.length && <p role="status" className="text-xs text-amber-700">{t("Completa le quantità nel riepilogo prima di chiedere un preventivo")} · {senzaMisura.length}</p>}
        {ripartisci && <AffidaVociDialog orderId={orderId} companyId={companyId} voci={daRipartire} fasi={datiContratti.data.fasi}
          onChiudi={() => setRipartisci(false)} onCambio={() => { void affidamenti.refetch(); void datiContratti.refetch(); }} />}

    <Tabs value={disponibile ? scheda : scheda === "offerte" ? "lavorazioni" : scheda}
      onValueChange={(valore) => { setUltimaBozza(undefined); setScheda(valore as SchedaSubappalto); }} activationMode="manual">
      <TabsList aria-label={t("Sezioni del subappalto")} className="h-auto w-full flex-wrap justify-start gap-1">
        {disponibile && <TabsTrigger value="offerte" className="gap-1.5"><Mail className="size-4 shrink-0" aria-hidden="true" />{t("Richieste d’offerta")}
          {registro.richieste.length > 0 && <span className="text-xs text-muted-foreground">{registro.richieste.length}</span>}</TabsTrigger>}
        <TabsTrigger value="lavorazioni" className="gap-1.5"><ClipboardList className="size-4 shrink-0" aria-hidden="true" />{t("Lavorazioni")}</TabsTrigger>
        <TabsTrigger value="contratti" className="gap-1.5"><FileText className="size-4 shrink-0" aria-hidden="true" />{t("Contratti")}</TabsTrigger>
      </TabsList>
      <TabsContent value="lavorazioni">{elenco || <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t("Seleziona una fase o una voce per vedere cosa affidare.")}</p>}</TabsContent>
      {disponibile && <TabsContent value="offerte" className="space-y-3">
        {/* Una riga sola con i numeri che contano: cosa resta da chiedere, cosa aspetta risposta,
            cosa è tornato senza prezzo. Prima diceva una cosa sola e occupava lo stesso spazio. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
          <p className="min-w-0 flex-1 basis-56 text-muted-foreground">
            {quotabili.length > 0
              ? t(quotabili.length === 1 ? "{n} voce selezionata da quotare" : "{n} voci selezionate da quotare", { n: quotabili.length })
              : t("Seleziona lavorazioni con quantità disponibili per chiedere un preventivo.")}
            {inAttesa > 0 && <> · <span className="text-blue-900">{t(inAttesa === 1 ? "1 richiesta in attesa di risposta" : "{n} richieste in attesa di risposta", { n: inAttesa })}</span></>}
            {daCompletare > 0 && <> · <span className="text-amber-800">{t(daCompletare === 1 ? "1 offerta con prezzi da completare" : "{n} offerte con prezzi da completare", { n: daCompletare })}</span></>}
          </p>
          <Button size="sm" variant="outline" disabled={!quotabili.length || salvaInCorso} onClick={() => { setManuale(true); prepara(true, quotabili); }}>{t("Inserisci offerta ricevuta")}</Button>
          <Button size="sm" variant={registro.richieste.length ? "outline" : "default"} disabled={!quotabili.length || salvaInCorso} onClick={() => prepara(true, quotabili)}>
            <Plus className="size-4" aria-hidden="true" />{t("Nuova richiesta")}
          </Button>
        </div>
        {!intera && (filtroSelezione || richiesteSelezionate.length < registro.richieste.length) && <label className="inline-flex items-center gap-2 px-1 text-sm text-muted-foreground">
          <input type="checkbox" className="accent-primary" checked={filtroSelezione} onChange={(e) => setFiltroSelezione(e.target.checked)} />
          {t("Solo le lavorazioni selezionate")}
        </label>}
        {(elencoRichieste.length > 1 || ricerca || statoFiltro) && <div className="flex flex-wrap items-center gap-2">
          <Input type="search" className="h-9 min-w-48 flex-1" aria-label={t("Cerca richieste")} placeholder={t("Ditta, fase, lavorazione o riferimento")} value={ricerca} onChange={e => setRicerca(e.target.value)} />
          {["Bozze", "In attesa", "Da completare", "Pronte", "Con contratto"].map(stato =>
            <Button key={stato} size="sm" variant={statoFiltro === stato ? "default" : "outline"} aria-pressed={statoFiltro === stato}
              onClick={() => setStatoFiltro(statoFiltro === stato ? "" : stato)}>{t(stato)}</Button>)}
          {(ricerca || statoFiltro) && <Button size="sm" variant="ghost" onClick={azzeraFiltri}>{t("Azzera filtri")}</Button>}
        </div>}
        <ConfrontoPreventiviDitte piano={pianoQuote} richieste={elencoRichieste} residui={new Map(righe.filter(r=>!r.interna).map(r=>[r.ambito.id,r.residua]))}
          archivio={user?.id ? `quote-sub:v1:${companyId}:${orderId}:${user.id}` : undefined}
          vendita={new Map([...misure.values()].flatMap(v=>v.importo!=null && v.quantita && v.quantita>0 ? [[`v:${v.id}`,v.importo/v.quantita] as const] : []))}
          crea={disponibile ? async piano=>{
            segnalaSalvataggio(true);
            try {
              const db=supabase as unknown as {rpc(nome:string,parametri:Record<string,unknown>):PromiseLike<{error:{message:string}|null}>};
              const {error}=await db.rpc("bozze_ripartizione",{p_azienda:companyId,p_commessa:orderId,p_piano:piano});
              if(error)throw new Error(error.message);
              await Promise.all([riprova(),affidamenti.refetch(),datiContratti.refetch()]);
              toast.success(t("Bozze create. Verifica condizioni e oneri prima della firma."));
              setScheda("contratti");
            }finally{segnalaSalvataggio(false);}
          }:undefined}
          occupato={salvaInCorso} apri={r=>usaComputo(r,true)}/>
        {/* Uno stato vuoto che dice la prima mossa, e la rende cliccabile. */}
        {!richieste.length && (ricerca || statoFiltro) && <p role="status">{t("Nessuna richiesta corrisponde ai filtri.")}</p>}
        {!elencoRichieste.length && !ricerca && !statoFiltro && <div className="space-y-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <p>{filtroSelezione ? t("Nessuna richiesta per le lavorazioni selezionate.") : t("Nessuna richiesta in questa commessa.")}</p>
          {filtroSelezione
            ? <Button size="sm" variant="outline" onClick={() => setFiltroSelezione(false)}>{t("Mostra tutte le richieste della commessa")}</Button>
            : quotabili.length > 0
              ? <Button size="sm" disabled={salvaInCorso} onClick={() => prepara(true, quotabili)}>
                <Plus className="size-4" aria-hidden="true" />{t(quotabili.length === 1 ? "Chiedi il preventivo per 1 voce" : "Chiedi il preventivo per {n} voci", { n: quotabili.length })}
              </Button>
              : <Button size="sm" variant="outline" onClick={() => setScheda("lavorazioni")}>{t("Scegli le lavorazioni da affidare")}</Button>}
        </div>}
        {richieste.map((r) => {
          const contrattoId = r.offerta?.contrattoId ?? r.contrattoId;
          const collegato = contrattoId ? datiContratti.data?.contratti.find(c=>c.id===contrattoId) : undefined;
          const singola = r.righe.length===1 && !r.attivita && r.righe[0].ambito.startsWith("v:") ? r.righe[0] : undefined;
          const disponibileVoce = singola ? righe.find(v=>v.ambito.id===singola.ambito)?.residua : undefined;
          const ridotta = singola && disponibileVoce != null && disponibileVoce < singola.quantita;
          const bozza = !r.inviataIl && !r.offerta && !contrattoId;
          const conto = r.offerta ? riepilogoOfferta(r.righe, r.offerta.prezzi) : null;
          const stato = contrattoId ? "Contratto collegato"
            : conto ? (conto.parziale ? "Offerta parziale" : "Offerta ricevuta")
            : r.inviataIl ? "In attesa di offerta" : "Bozza";
          const fasi = [...new Set(r.righe.map((v) => v.fase).filter(Boolean))];
          const inModifica = offerta?.id === r.id;
          const superata = inModifica && JSON.stringify(offerta?.offerta ?? null) !== JSON.stringify(r.offerta ?? null);
          const dettagli = anteprima === r.id;
          // Il grosso sta in vista; qui finisce solo quello che si usa di rado.
          const altreAzioni: AzioneRichiesta[] = [];
          if (bozza) altreAzioni.push({
            testo: t("Segna come inviata"), disabilitata: salvaInCorso || caricaEmail || !!email,
            esegui: (): void => void segnaInviata(r.id).catch((e: Error) => toast.error(e.message)),
          });
          if (!contrattoId && r.offerta && !conto?.parziale) altreAzioni.push({
            testo: r.offerta ? t("Modifica offerta") : t("Registra offerta"),
            disabilitata: salvaInCorso, esegui: (): void => setOfferta(r),
          });
          if (!r.offerta && !contrattoId) altreAzioni.push({
            testo: t("Prepara contratto dal computo"), disabilitata: salvaInCorso,
            esegui: (): void => usaComputo(r, false),
          });
          return <article key={r.id} className="space-y-3 rounded-lg border bg-background p-3 sm:p-4" aria-label={t("Richiesta per {ditta}", { ditta: r.ditta })}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="break-words text-sm font-semibold" tabIndex={r.id === ultimaBozza ? -1 : undefined}
                    ref={r.id === ultimaBozza ? titoloBozza : undefined}>{r.ditta}</h4>
                  <Badge variant="outline" className={colori[stato]}>{t(stato)}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(r.righe.length === 1 ? "{n} voce" : "{n} voci", { n: r.righe.length })}
                  {fasi.length > 0 && ` · ${fasi.slice(0, 2).join(" · ")}${fasi.length > 2 ? ` +${fasi.length - 2}` : ""}`}
                </p>
                {collegato && <p className="text-sm font-semibold">{t("Contratto")} {collegato.numero_contratto} · {formatCurrency(Number(collegato.importo_contrattuale)+Number(collegato.oneri_sicurezza??0))} {t("IVA esclusa")}</p>}
                {conto
                  ? <p className="text-sm">{contrattoId && t("Offerta iniziale")} <strong className="tabular-nums">{formatCurrency(conto.totale)}</strong>
                    <span className="text-xs text-muted-foreground"> {conto.parziale ? t("quotato finora, IVA esclusa") : t("IVA esclusa")} · {t("{n} di {totale} voci quotate", { n: conto.quotate, totale: r.righe.length })}</span>
                    {!contrattoId && conto.parziale && <span className="block text-xs">{t("Nel contratto entreranno solo le voci con prezzo.")}</span>}
                    {conto.scoperte > 0 && <span className="block text-xs text-amber-800">
                      {t(conto.scoperte === 1 ? "1 voce senza prezzo: resta da quotare." : "{n} voci senza prezzo: restano da quotare.", { n: conto.scoperte })}
                    </span>}</p>
                  : <p className="text-xs text-muted-foreground">
                    {r.inviataIl ? t("Inviata il {data}", { data: dataIt(r.inviataIl) }) : t("Salvata il {data}", { data: dataIt(r.creataIl) })}
                    {r.scadenza && ` · ${t("Risposta entro {data}", { data: dataIt(r.scadenza) })}`}
                  </p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {azienda?.id === companyId && <div className="flex items-center overflow-hidden rounded-md border bg-background">
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5 rounded-none px-2.5" title={t("Scarica la richiesta in PDF")} onClick={() => void scarica(r, "pdf")}>
                    <FileText className="size-3.5" aria-hidden="true" />{t("PDF")}
                  </Button>
                  <span className="h-5 w-px shrink-0 bg-border" aria-hidden="true" />
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5 rounded-none px-2.5" title={t("Scarica il foglio Excel da far compilare alla ditta")} onClick={() => void scarica(r, "excel")}>
                    <FileSpreadsheet className="size-3.5" aria-hidden="true" />{t("Excel")}
                  </Button>
                </div>}
                <Button size="sm" variant="outline" className="h-8" onClick={() => setAnteprima(dettagli ? undefined : r.id)} aria-expanded={dettagli}>
                  {dettagli ? t("Chiudi dettagli") : t("Dettagli")}
                </Button>
                {!inModifica && !contrattoId && !r.offerta && (r.pubblicata
                  ? <Badge variant="outline">{t("Sul portale")}</Badge>
                  : <Button size="sm" variant="outline" disabled={salvaInCorso} onClick={()=>{
                    if (window.confirm(t("Pubblicare il computo sul portale di {ditta}?",{ditta:r.ditta}))) {
                      void aggiorna({tipo:"pubblica",id:r.id}).then(()=>toast.success(t("Richiesta pubblicata sul portale."))).catch((e:Error)=>toast.error(e.message));
                    }
                  }}>{t("Pubblica sul portale")}</Button>)}
                {!inModifica && !contrattoId && (bozza || conto?.parziale) &&
                  <Button size="sm" variant="outline" className="h-8" disabled={salvaInCorso} onClick={() => setOfferta(r)}>
                    {r.offerta ? t("Completa i prezzi") : t("Registra offerta")}
                  </Button>}
                {!inModifica && (contrattoId
                  ? <Button size="sm" className="h-8" onClick={() => apriContratto(contrattoId)}>{t("Apri contratto")}</Button>
                  : r.offerta && ridotta && singola && disponibileVoce!=null ?
                    <Button size="sm" disabled={salvaInCorso || disponibileVoce<=0}
                      title={t("Verifica il prezzo con la ditta se la quantità cambia")}
                      onClick={()=>usaComputo({...r,righe:[{...singola,quantita:disponibileVoce}]},true)}>
                      {disponibileVoce>0 ? t("Rivedi residuo · {n} {um}",{n:disponibileVoce,um:singola.unita??""}) : t("Quantità già coperta")}
                    </Button>
                  : r.offerta ? conto?.quotate ? <Button size="sm" className="h-8" disabled={salvaInCorso} onClick={() => usaComputo(r, true)}>{t("Prepara contratto")}</Button> : null
                  : bozza ? <Button size="sm" className="h-8" disabled={caricaEmail || !!email || salvaInCorso} onClick={() => void apriEmail(r)}>
                    <Mail className="size-4" aria-hidden="true" />{t("Prepara email")}
                  </Button>
                  : <Button size="sm" className="h-8" disabled={salvaInCorso} onClick={() => setOfferta(r)}>
                    <Upload className="size-4" aria-hidden="true" />{t("Registra offerta")}
                  </Button>)}
                {!inModifica && altreAzioni.length > 0 && <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="ghost" className="size-8 p-0" aria-label={t("Altre azioni per {ditta}", { ditta: r.ditta })}>
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {altreAzioni.map((a) => <DropdownMenuItem key={a.testo} disabled={a.disabilitata} onSelect={a.esegui}>{a.testo}</DropdownMenuItem>)}
                  </DropdownMenuContent>
                </DropdownMenu>}
              </div>
            </div>
            {dettagli && <div className="space-y-3 border-t pt-3">
              {r.offerta && <p className="text-sm text-muted-foreground">{t("Offerta del {data}", { data: dataIt(r.offerta.data) })}{r.offerta.riferimento && ` · ${r.offerta.riferimento}`}</p>}
              <ComputoSubappaltoAnteprima dati={r} richiesta={r} />
            </div>}
            {inModifica && contrattoId && <p role="status">{t("Un altro operatore ha collegato il contratto. L’offerta è ora in sola lettura.")}</p>}
            {inModifica && contrattoId && <Button onClick={() => setOfferta(undefined)}>{t("Torna alla richiesta")}</Button>}
            {superata && !contrattoId && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
              {t("Un altro operatore ha aggiornato i prezzi. Copia eventuali modifiche prima di ricaricare.")}
              <Button size="sm" onClick={() => setOfferta(r)}>{t("Ricarica offerta")}</Button>
            </div>}
            {inModifica && !contrattoId && offerta && <RegistraOfferta key={r.id + JSON.stringify(offerta.offerta ?? null)} richiesta={offerta} orderId={orderId} salvaInCorso={salvaInCorso || superata} onAnnulla={() => setOfferta(undefined)} onSalva={(d) => {
              void aggiorna({ tipo: "offerta", id: r.id, offerta: d, precedente: offerta.offerta ?? null })
                .then(() => { azzeraFiltri(); setOfferta(undefined); setUltimaBozza(r.id); toast.success(t("Offerta registrata.")); })
                .catch((e: Error) => toast.error(e.message));
            }} />}
          </article>;
        })}
      </TabsContent>}
      <TabsContent value="contratti" className="space-y-3">
        <ContrattiSubappaltoCommessa companyId={companyId} orderId={orderId} dati={datiContratti.data} contrattoAperto={contrattoAperto}
          voci={misurate.data} affidamenti={affidamenti.data} inRicarica={datiContratti.isFetching || affidamenti.isFetching} />
      </TabsContent>
      {(scheda !== "offerte" || !disponibile) && <div className="mt-3 flex justify-end border-t pt-3">
        <Button size="sm" disabled={!quotabili.length || salvaInCorso} onClick={() => prepara(false, quotabili)}>{t("Prepara contratto")}</Button>
      </div>}
    </Tabs>
    {email && <Suspense fallback={<p role="status">{t("Apro l’email…")}</p>}>
      <EmailComposeDialog open context={email.context} companyIdOverride={companyId} onOpenChange={(open) => !open && setEmail(undefined)}
        documentSummary={{ title: t("Computo per la ditta"), mode: "pdf-excel", rows: email.richiesta.righe.length }}
        onSent={() => {
          void segnaInviata(email.richiesta.id)
            .catch(() => toast.warning(t("Email inviata. Non riesco ad aggiornare lo stato della richiesta.")));
        }} />
    </Suspense>}
  </section>;
}
