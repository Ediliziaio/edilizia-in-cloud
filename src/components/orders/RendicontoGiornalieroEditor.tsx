import { conImpieghi, colonneImpieghi, type Impiego } from "../../../supabase/functions/_shared/mezziGiornale";
import { datoDichiarato } from "@/lib/rendiconti/datoDichiarato";
import { notaSconto, senzaNotaSconto } from "@/lib/rendiconti/notaSconto";
import { possibiliDuplicati } from "@/lib/rendiconti/controlliRighe";
import { ScontoRigaRendiconto } from "./ScontoRigaRendiconto";
/**
 * Editor del rendiconto giornaliero (27/11/2026): data, lavori del giorno, righe per categoria coi prezzi.
 * Stessa veste del rapportino dell'ufficio (RapportiniUfficio): stessa finestra, stessi blocchi titolati,
 * stessa riga «nome + valore»; in più le colonne del prezzo e dell'importo.
 * Il prezzo lo decide il database: dopo ogni salvataggio si rilegge. Chi scrive un prezzo a mano lo segna
 * (prezzo_a_mano) e il listino non lo riscrive più. Conferma rifiuta le righe senza prezzo.
 */
import { refreshRendicontoQueries } from "@/lib/orders/refreshRendicontoQueries";
import { PrelievoRendiconto } from "./PrelievoRendiconto";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Copy, Loader2, Plus, RefreshCw, Save, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { Blocco } from "@/components/orders/BloccoTitolato";
import { supabase } from "@/integrations/supabase/client";
import { useOrderWorkPhases } from "@/hooks/useOrderWorkPhases";
import { useMezzi } from "@/hooks/useMezzi";
import { ConfermatoDa } from "@/components/orders/ConfermatoDa";
import { PulsantePdfRendiconto } from "@/components/orders/PulsantePdfRendiconto";
import { CercaVoceRendiconto } from "@/components/orders/CercaVoceRendiconto";
import { AvanzamentoDelGiorno } from "@/components/orders/AvanzamentoDelGiorno";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { leggiLavorazioniDelGiorno } from "@/lib/rendiconti/avanzamentoDelGiorno";
import { siMisuraSulComputo } from "@/lib/orders/modalitaLavoro";
import { avvisoUnita } from "@/components/orders/CercaNelListino";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiDestinatarioRapporto } from "@/lib/documentiOperativi/destinatarioRapporto";
import { formatCurrency } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { VoceListino } from "@/lib/campo/prezzoVoceRapportino";
import {
  CAMPI_VIAGGIO_RENDICONTO, CATEGORIE, ETICHETTA_FONTE, annullaRendiconto, campiDaPredefinita, tariffaOreIniziale, vociPredefinite, chiaveRiga, confermaRendiconto, elencoRendiconti, importoRiga, leggiRendiconto,
  prezzoDaComputo, puoCopiare, rendicontoCopia, rendicontoDelGiorno, riapriRendiconto, salvaPrezzoPerCommittente, salvaRendiconto, senzaPrezzo,
  mezzoCollegaVoce, vociSuggeriteMezzo, leggiIvaRendiconto, salvaIvaRendiconto, totaleConIva,
  vociListinoSimili, commessaVoceManodopera, avvisoUnitaVoce, type VoceSimile,
  type CampoNumericoRiga, type CategoriaRiga, type RigaRendiconto, type StatoRendiconto, type ViaggioRendiconto, type VoceListinoCommittente,
} from "@/lib/rendiconti/rendicontiGiornalieri";

const oggi = () => new Date().toLocaleDateString("en-CA");

/** Cosa diventa la riga col numero scritto nel campo; `null` è un campo vuoto. */
const RIGA_DAL_NUMERO: Record<CampoNumericoRiga, (n: number | null) => Partial<RigaRendiconto>> = {
  quantita: (n) => ({ quantita: n ?? 0 }),
  // Vuoto non è zero: il prezzo a mano non c'è più, e al salvataggio torna quello del listino o resta da definire.
  prezzo_unitario: (n) => n == null
    ? { prezzo_unitario: null, prezzo_a_mano: false, prezzo_fonte: null }
    : { prezzo_unitario: n, prezzo_a_mano: true, prezzo_fonte: "manuale" },
  maggiorazione_pct: (n) => ({ maggiorazione_pct: n ?? 0 }),
};

/** Un pulsante di una scelta a segmenti: quello premuto è bianco, come nel rapportino. */
const SEGMENTO = "h-8 rounded-md px-1.5 text-[13px] font-medium text-muted-foreground tabular-nums disabled:cursor-default aria-pressed:bg-background aria-pressed:font-semibold aria-pressed:text-foreground aria-pressed:shadow-sm";

/** La riga di un viaggio appena aggiunto: prezzo da scrivere, i campi del viaggio pronti. */
function rigaViaggioNuova(descrizione: string): RigaRendiconto {
  return {
    chiave: chiaveRiga(), categoria: "trasporto", descrizione, unita: "viaggio", quantita: 1,
    prezzo_unitario: null, prezzo_a_mano: false, prezzo_fonte: null, listino_voce_id: null,
    appalto_tariffa_id: null, employee_id: null, subappaltatore_id: null, mezzo_id: null, fase_id: null,
    da_rapportino_id: null, maggiorazione_pct: 0, note: null,
    voce_computo_id: null, extra_contratto: false, viaggio: {},
  };
}

interface Props {
  orderId: string;
  /** null: rendiconto nuovo. */
  rendicontoId: string | null;
  puoModificare: boolean;
  /** «Rendiconto trasporti»: il foglio nasce con un viaggio già pronto da compilare. */
  partiDaTrasporti?: boolean;
  onClose: () => void;
  /** Dopo la conferma: il prossimo rendiconto da confermare, quando si sta facendo il controllo. */
  prossimo?: { etichetta: string; vai: () => void } | null;
  /** Il giro degli arretrati: a che punto si è, e cosa fare dopo la conferma o il ricontrollo già salvati. */
  giro?: { testata: ReactNode; onFatto: () => void } | null;
}

export function RendicontoGiornalieroEditor({ orderId, rendicontoId, puoModificare, partiDaTrasporti = false, onClose, prossimo, giro }: Props) {
  const tr = useT();
  const qc = useQueryClient();
  // La conferma dell'app, non quella del browser: `window.confirm` è un dialogo di sistema, fuori
  // stile e bloccato dentro i pannelli e le webview, dove il pulsante sembrava non fare niente.
  const chiediConferma = useConfirm();
  const [id, setId] = useState<string | null>(rendicontoId);
  const [richiestaId] = useState(() => crypto.randomUUID());
  const [stato, setStato] = useState<StatoRendiconto>("bozza");
  const [numero, setNumero] = useState<number | null>(null);
  const [data, setData] = useState(oggi());
  const [lavori, setLavori] = useState("");
  const [note, setNote] = useState("");
  const [righe, setRighe] = useState<RigaRendiconto[]>([]);
  // Il giorno è dentro un rendiconto del periodo: sigillato solo se quel periodo è già uscito.
  // In bozza si corregge ancora, e il totale del periodo si rifà (28/11/2026).
  const [salSigillato, setSalSigillato] = useState(false);
  const [salInBozza, setSalInBozza] = useState(false);
  const [aggiungendo, setAggiungendo] = useState<CategoriaRiga | null>(null);
  const [rapportiniNuovi, setRapportiniNuovi] = useState(0);

  const permessi = usePermissions();
  const puoSalvarePrezzo = (permessi.isAdmin || permessi.canEditCustomers) && permessi.canViewOrderAmounts;
  const [conStraord, setConStraord] = useState<Set<string>>(new Set());
  // La riga senza prezzo per cui stiamo cercando la voce di listino (28/11/2026).
  const [rigaDaPrezzare, setRigaDaPrezzare] = useState<string | null>(null);
  // Le righe a cui abbiamo appena trovato il prezzo nel listino: solo lì si propone di fissare la
  // voce per tutta la commessa, così la proposta non resta addosso alle righe già a posto.
  const [prezzateOra, setPrezzateOra] = useState<string[]>([]);
  const [voceOreCommessa, setVoceOreCommessa] = useState<string | null>(null);
  // La riga «mezzo» senza prezzo per cui stiamo cercando la voce di listino (28/11/2026).
  const [mezzoDaCollegare, setMezzoDaCollegare] = useState<string | null>(null);
  const [copiando, setCopiando] = useState(false);
  const [origineCopia, setOrigineCopia] = useState("");
  const sezione = useRef<HTMLElement>(null);
  const { employees } = useOrderWorkPhases(orderId);
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const fonti = [...new Set(righe.flatMap(r=>r.da_rapportino_id ? [r.da_rapportino_id] : []))].sort();
  const origine = useQuery({
    queryKey:["rendiconto-fonti",companyId,orderId,fonti],
    enabled:!!companyId && permessi.canViewOrderAmounts && fonti.length>0,
    queryFn:async()=>{
      const {data,error}=await supabase.from("campo_rapportini").select("id,data_lavoro,stato,presenze,mezzi_usati,ore_lavorate,ore_straordinario,materiali_usati").eq("company_id",companyId!).eq("order_id",orderId).in("id",fonti);
      if(error) throw error;
      const impieghi=await supabase.from("mezzi_giornate").select(colonneImpieghi).eq("company_id",companyId!).eq("order_id",orderId).eq("usato",true).in("rapportino_id",fonti);
      if(impieghi.error) throw impieghi.error;
      return new Map(conImpieghi(data??[],(impieghi.data??[]) as unknown as Impiego[]).map(r=>[r.id,r]));
    },
  });
  const margini = useQuery({
    queryKey:["appalto-rendiconto",orderId,"margine-salvato",companyId,id,permessi.canViewMargins],
    enabled:!!companyId && !!id && permessi.canViewMargins && permessi.canViewOrderAmounts,
    queryFn:async()=>{
      const {data,error,count}=await supabase.from("appalto_rendiconto_righe_visibili").select("margine",{count:"exact"}).eq("company_id",companyId!).eq("order_id",orderId).eq("rendiconto_giornaliero_id",id!);
      if(error) throw error;
      return data?.length && count===data.length && data.every(x=>x.margine!=null) ? data.reduce((s,x)=>s+Number(x.margine),0) : null;
    },
  });
  // Le ditte della commessa in testa, poi le altre dell'azienda: al committente si
  // rendiconta anche la ditta chiamata per un giorno, che nessuno ha assegnato al
  // cantiere. Stessi due gruppi dei mezzi nel rapportino dell'ufficio (27/11/2026).
  const ditte = useQuery({
    queryKey: ["rendiconto-giornaliero-ditte", companyId, orderId],
    enabled: !!companyId,
    queryFn: async () => {
      const cliente = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const [assegnate, tutte] = await Promise.all([
        cliente.from("order_external_teams").select("team:external_teams(name, subappaltatore_id)").eq("order_id", orderId),
        cliente.from("subappaltatori").select("id, ragione_sociale").eq("company_id", companyId).eq("is_active", true).order("ragione_sociale"),
      ]);
      if (assegnate.error) throw assegnate.error;
      if (tutte.error) throw tutte.error;
      const qui = new Set(
        ((assegnate.data ?? []) as Array<{ team: { name: string; subappaltatore_id: string | null } | null }>)
          .map((r) => r.team?.subappaltatore_id).filter((x): x is string => !!x),
      );
      return ((tutte.data ?? []) as Array<{ id: string; ragione_sociale: string }>)
        .map((d) => ({ id: d.id, nome: d.ragione_sociale, qui: qui.has(d.id) }))
        .sort((a, b) => Number(b.qui) - Number(a.qui) || a.nome.localeCompare(b.nome));
    },
  });
  const committente = useQuery({
    queryKey: ["rendiconto-giornaliero-committente", companyId, orderId],
    enabled: !!companyId && puoSalvarePrezzo,
    queryFn: async () => (await leggiDestinatarioRapporto(companyId!, orderId)).nome,
  });
  const elenco = useQuery({
    queryKey: ["rendiconti-giornalieri", orderId],
    enabled: copiando,
    queryFn: () => elencoRendiconti(orderId),
  });
  // Come si misura la commessa (28/11/2026): se si misura sul computo compare «Avanzamento del
  // giorno» e ogni voce a prezzo deve dire se è del computo o un extra — lo impone il database.
  const commessa = useQuery({
    queryKey: ["rendiconto-giornaliero-modalita", orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("modalita_lavoro").eq("id", orderId).maybeSingle();
      if (error) throw error;
      return (data as { modalita_lavoro?: string | null } | null)?.modalita_lavoro ?? "semplice";
    },
  });
  // Di quale lavoro è il foglio, come in testa al rapportino. Se non si legge, la finestra funziona uguale.
  const intestazione = useQuery({
    queryKey: ["rendiconto-giornaliero-intestazione", orderId],
    queryFn: async () => {
      const { data, error } = await supabase.from("orders").select("order_code, description").eq("id", orderId).maybeSingle();
      if (error) throw error;
      return data as { order_code?: string | null; description?: string | null } | null;
    },
  });
  const commessaTesto = [intestazione.data?.order_code, intestazione.data?.description].filter(Boolean).join(" · ");
  const sulComputo = siMisuraSulComputo(commessa.data);
  const lavorazioniComputo = useQuery({
    queryKey: ["avanzamento-del-giorno-voci", orderId],
    enabled: sulComputo,
    queryFn: () => leggiLavorazioniDelGiorno(orderId, "rendiconto", null),
  });
  const vociScelte = [...new Set(righe.flatMap(r => r.voce_computo_id && !r.extra_contratto ? [r.voce_computo_id] : []))].sort();
  const leggiPrezzi = !!companyId && sulComputo && permessi.canViewOrderAmounts && vociScelte.length > 0;
  const prezziComputo = useQuery({
    queryKey: ["prezzi-computo-rendiconto", orderId, companyId, vociScelte],
    enabled: leggiPrezzi,
    queryFn: async () => {
      const {data, error} = await supabase.from("order_work_phase_voci")
        .select("id, quantita, importo, unita").eq("company_id", companyId!).eq("order_id", orderId).in("id", vociScelte);
      if (error) throw error;
      return new Map(data.map(v => [v.id, v]));
    },
  });
  const { data: mezzi = [] } = useMezzi();
  // Voce, unità e prezzo delle righe aggiunte a mano: una lettura per apertura, rifatta se cambia il giorno.
  const predefinite = useQuery({
    queryKey: ["rendiconto-giornaliero-predefinite", orderId, data, companyId],
    enabled: !!data,
    queryFn: () => vociPredefinite(orderId, data),
  });

  const ore = predefinite.data?.manodopera;
  const alternativa = useQuery({
    queryKey: ["tariffa-ore-iniziale", companyId, orderId, data],
    enabled: permessi.canViewOrderAmounts && !!data && predefinite.isSuccess && !ore?.listino_voce_id && !ore?.appalto_tariffa_id && puoModificare,
    queryFn: () => tariffaOreIniziale(orderId, data),
    retry: false,
  });
  const tariffa = ore?.listino_voce_id || ore?.appalto_tariffa_id ? ore : alternativa.data;
  const inCaricamento = predefinite.isLoading || alternativa.isLoading;
  const viste = useRef<string[]>([]);
  const [versione, setVersione] = useState<string | null>(null);
  const conPrelievi = useRef(false);
  const caricato = useRef<string | null>(null);
  const applica = (d: Awaited<ReturnType<typeof leggiRendiconto>>, conViaggio = false) => {
    viste.current = d.righe.flatMap(r => r.id_riga ? [r.id_riga] : []);
    conPrelievi.current = d.righe.some(r => r.consumo_id);
    setVersione(d.testata.updated_at ?? null);
    setId(d.testata.id); setStato(d.testata.stato); setNumero(d.testata.numero); setData(d.testata.data);
    setLavori(d.testata.descrizione_lavori ?? ""); setNote(d.testata.note ?? "");
    // «Rendiconto trasporti» su un foglio ancora vuoto: il primo viaggio è già lì da compilare,
    // come il rapportino trasporti che parte dal viaggio.
    setRighe(conViaggio && d.righe.length === 0 ? [rigaViaggioNuova(tr("Trasporto"))] : d.righe);
    setSalSigillato(!!d.testata.sal_id && d.testata.sal_stato !== "bozza");
    setSalInBozza(!!d.testata.sal_id && d.testata.sal_stato === "bozza");
    setRapportiniNuovi(d.testata.rapportini_nuovi);
  };
  const lettura = useQuery({
    queryKey: ["rendiconto-giornaliero", rendicontoId, orderId, companyId],
    enabled: !!rendicontoId,
    // Sempre fresco: dalla copia in memoria si vedeva la versione di prima della correzione di un collega (28/12/2026).
    gcTime: 0,
    staleTime: 0,
    queryFn: () => leggiRendiconto(rendicontoId!),
  });
  useEffect(() => {
    if (!lettura.data) return;
    if (caricato.current !== rendicontoId) {
      caricato.current = rendicontoId;
      applica(lettura.data, partiDaTrasporti);
    } else {
      // Un evento di cantiere aggiorna l'avviso senza sovrascrivere il lavoro in corso.
      setRapportiniNuovi(lettura.data.testata.rapportini_nuovi);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lettura.data, rendicontoId, partiDaTrasporti]);

  // «Il rendiconto può essere sempre modificato: non ha ancora completato il lavoro» (28/11/2026).
  // Anche confermato: si corregge e resta confermato. Si ferma solo quando è dentro il rendiconto
  // del periodo, perché quel documento è già partito.
  const modificabile = puoModificare && stato !== "annullato" && !salSigillato;
  // L'IVA del rendiconto: la scelta è della commessa, non del singolo giorno (28/11/2026), così il
  // documento del giorno e quello del periodo dicono la stessa cosa.
  const ivaCommessa = useQuery({
    queryKey: ["rendiconto-iva", orderId],
    staleTime: 60_000,
    queryFn: () => leggiIvaRendiconto(orderId),
  });
  // Appena si tocca un'aliquota si vede già quella, coi conti rifatti; se il server rifiuta torna com'era.
  const [ivaScelta, setIvaScelta] = useState<{ pct: number | null; compresa: boolean } | null>(null);
  const ivaSalvata = ivaCommessa.data ?? null;
  const iva = useMemo(() => ivaScelta && !ivaSalvata?.inversione ? { inversione: false, iva_pct: ivaScelta.pct, iva_compresa: ivaScelta.compresa } : ivaSalvata, [ivaScelta, ivaSalvata]);
  const totale = useMemo(() => righe.reduce((s, r) => s + importoRiga(r), 0), [righe]);
  // Quello che il committente legge: somma delle righe, poi la scelta dell'IVA della commessa.
  const conIva = useMemo(() => totaleConIva(totale, iva), [totale, iva]);
  const duplicati = useMemo(() => possibiliDuplicati(righe), [righe]);
  const senza = righe.filter(senzaPrezzo).length;
  const orePersona = new Map<string, number>();
  for (const r of righe) {
    if (r.employee_id && r.categoria === "manodopera" && !avvisoUnitaVoce(r.unita, "ora"))
      orePersona.set(r.employee_id, (orePersona.get(r.employee_id) ?? 0) + Number(r.quantita));
  }
  const recuperabili = righe.filter(r => r.categoria === "manodopera" && r.employee_id && senzaPrezzo(r)
    && !r.listino_voce_id && !r.appalto_tariffa_id && !r.subappaltatore_id && !(Number(r.prezzo_unitario) > 0)
    && tariffa?.unita && Number(tariffa.prezzo) > 0 && !avvisoUnitaVoce(r.unita, tariffa.unita));

  const aggiorna = (chiave: string, patch: Partial<RigaRendiconto>) =>
    setRighe((rs) => rs.map((r) => (r.chiave === chiave ? { ...r, ...("prezzo_unitario" in patch ? {note: senzaNotaSconto(r.note)} : {}),
      // Un numero che arriva da fuori (listino, tariffa, sconto) prende il posto di quello battuto nel campo.
      testi: Object.fromEntries(Object.entries(r.testi ?? {}).filter(([campo]) => !(campo in patch))), ...patch } : r)));
  // La riga tiene il testo com'è stato battuto e il numero che se ne legge: se non si legge non ne resta
  // uno vecchio in silenzio, e il salvataggio si ferma (`rigaIllegibile`).
  const scriviNumero = (r: RigaRendiconto, campo: CampoNumericoRiga, testo: string) => {
    const n = numeroScritto(testo);
    aggiorna(r.chiave, { ...RIGA_DAL_NUMERO[campo](Number.isNaN(n) ? null : n), testi: { ...r.testi, [campo]: testo } });
  };
  const campoNumero = (r: RigaRendiconto, campo: CampoNumericoRiga, etichetta: string, larghezza: string) => (
    <span className={`grid grid-cols-1 ${larghezza}`}>
      <CampoNumeroIT aria-label={etichetta} className="h-7 text-right" disabled={!modificabile}
        testo={r.testi?.[campo] ?? testoDelNumero(r[campo])} onTesto={(testo) => scriviNumero(r, campo, testo)} />
    </span>
  );
  const aggiungi = (r: Partial<RigaRendiconto> & { categoria: CategoriaRiga }) => {
    const cat = CATEGORIE.find((c) => c.valore === r.categoria)!;
    setRighe((rs) => [...rs, {
      chiave: chiaveRiga(), descrizione: "", unita: cat.unita, quantita: 1, prezzo_unitario: null, prezzo_a_mano: false,
      prezzo_fonte: null, listino_voce_id: null, appalto_tariffa_id: null, employee_id: null, subappaltatore_id: null,
      mezzo_id: null, fase_id: null, da_rapportino_id: null, maggiorazione_pct: 0, note: null,
      voce_computo_id: null, extra_contratto: false, viaggio: null, ...r,
    }]);
  };
  const daListino = (categoria: CategoriaRiga, v: VoceListino) => {
    const prodotto = !v.tariffa_id;
    aggiungi({
      categoria, descrizione: v.descrizione, unita: v.unita || "cad",
      listino_voce_id: v.tariffa_id ?? null,
      prezzo_unitario: v.prezzo ?? null,
      // Un prodotto del listino prodotti non ha una voce di listino voci: il suo prezzo si scrive.
      prezzo_a_mano: prodotto && v.prezzo != null,
      prezzo_fonte: prodotto ? (v.prezzo != null ? "manuale" : "mancante") : v.fonte,
      avviso_unita: avvisoUnita(v),
    });
  };
  // Voce del listino del committente (anche non collegata al generale): il prezzo viene da lì.
  const daCommittente = (categoria: CategoriaRiga, v: VoceListinoCommittente) =>
    aggiungi({
      categoria, descrizione: v.descrizione, unita: v.unita || "cad", appalto_tariffa_id: v.appalto_tariffa_id,
      listino_voce_id: v.tariffa_id ?? null, prezzo_unitario: v.prezzo ?? null, prezzo_a_mano: false,
      prezzo_fonte: v.prezzo == null ? "mancante" : v.fonte === "cantiere" ? "cantiere" : "committente",
    });

  const rigaIllegibile = righe.find((r) => Object.values(r.testi ?? {}).some((testo) => Number.isNaN(numeroScritto(testo))));
  /** Quello che si salva, da qualunque pulsante: con un numero che non si legge non si salva niente. */
  const bozza = () => {
    if (rigaIllegibile) throw new Error(`${rigaIllegibile.descrizione || tr("senza nome")} · ${tr("Numero non valido")}`);
    return { id, righe_viste: viste.current, versione_vista: versione, ...(!id ? { richiesta_id: richiestaId } : {}), order_id: orderId, data, descrizione_lavori: lavori, note, righe };
  };
  const [daRileggere, setDaRileggere] = useState<string | null>(null);
  const dopo = async (idSalvato: string) => {
    if (conPrelievi.current || righe.some(r => r.consumo_id)) {
      refreshMaterialQueries(qc);
    }
    // La scrittura è confermata anche se la rilettura di dettaglio fallisce.
    refreshRendicontoQueries(qc, orderId, companyId);
    // Il prezzo lo ha deciso il server: si rilegge.
    applica(await leggiRendiconto(idSalvato));
    caricato.current = rendicontoId ?? idSalvato;
  };
  const rileggiSalvato = async (salvato: string, messaggio: string) => {
    setId(salvato);
    try {
      await dopo(salvato);
      setDaRileggere(null);
      toast.success(messaggio);
    } catch {
      setDaRileggere(salvato);
    }
  };
  // Un altro ha salvato mentre la scheda era aperta: non si sovrascrive, e quello che si è scritto resta a schermo.
  const [superato, setSuperato] = useState(false);
  // Ogni errore ha già qui il suo avviso (`avvisoProprio`): quello generico dell'app sarebbe un secondo messaggio.
  const errore = (e: unknown) => (e as { code?: string } | null)?.code === "PT409" ? setSuperato(true) : toast.error(messaggioErrore(e, tr("Operazione non riuscita")));
  const caricaAggiornato = useMutation({ meta: { avvisoProprio: true },
    mutationFn: () => dopo(id!),
    onSuccess: () => setSuperato(false),
    onError: errore,
  });
  const cambiaIva = useMutation({ meta: { avvisoProprio: true },
    mutationFn: ({ pct, compresa }: { pct: number | null; compresa: boolean }) => salvaIvaRendiconto(orderId, pct, compresa),
    onMutate: setIvaScelta,
    onSettled: () => setIvaScelta(null),
    onSuccess: (nuova) => {
      qc.setQueryData(["rendiconto-iva", orderId], nuova);
      void qc.invalidateQueries({ queryKey: ["rendiconti-giornalieri", orderId] });
      void qc.invalidateQueries({ queryKey: ["hr-commessa-ore", orderId] });
      toast.success(nuova.iva_pct == null
        ? tr("Rendiconti di questa commessa: importi IVA esclusa")
        : nuova.iva_compresa
          ? tr("Rendiconti di questa commessa: prezzi IVA {pct}% compresa", { pct: nuova.iva_pct })
          : tr("Rendiconti di questa commessa: IVA {pct}% aggiunta al totale", { pct: nuova.iva_pct }));
    },
    onError: errore,
  });
  const senzaQuantita = righe.find((r) => !(r.quantita > 0));
  // Su una commessa che si misura sul computo il database rifiuta una voce a prezzo che non dica
  // se è del computo o un extra: lo diciamo qui, con il nome della riga, prima di provarci.
  const voceMuta = sulComputo
    ? righe.find((r) => r.categoria === "voce" && !r.voce_computo_id && !r.extra_contratto)
    : undefined;
  const salvaBozza = () => {
      if (commessa.isError || commessa.isLoading) throw new Error(tr("Verifica la modalità della commessa prima di salvare."));
      const daSalvare = bozza(); // prima della quantità 0: un testo che non si legge non è uno zero
      if (senzaQuantita) throw new Error(tr("La riga «{nome}» ha quantità 0: scrivila o toglila", { nome: senzaQuantita.descrizione || tr("senza nome") }));
      if (voceMuta) throw new Error(tr("La riga «{nome}»: di' se è una voce del computo o un lavoro extra", { nome: voceMuta.descrizione || tr("senza nome") }));
      return salvaRendiconto(daSalvare);
  };
  const salva = useMutation({ meta: { avvisoProprio: true },
    mutationFn: salvaBozza,
    onSuccess: (nuovo) => rileggiSalvato(nuovo, tr("Rendiconto salvato")),
    onError: errore,
  });
  const conferma = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async () => {
      const nuovo = await salvaBozza();
      setId(nuovo);
      try {
        await confermaRendiconto(nuovo);
      } catch (e) {
        // Si può rileggere il documento solo se la bozza è stata salvata.
        await dopo(nuovo).catch((): void => undefined);
        throw e;
      }
      return nuovo;
    },
    onSuccess: async (nuovo) => { giro?.onFatto(); await rileggiSalvato(nuovo, tr("Rendiconto confermato")); },
    onError: (e) => {
      errore(e);
      // Righe senza prezzo: si scorre alla prima, col bordo ambra.
      setTimeout(() => sezione.current?.querySelector('[data-senza-prezzo="true"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
    },
  });
  // Una riga senza prezzo: si cerca la voce nel listino partendo da quello che c'è scritto
  // (28/11/2026). Per i mezzi resta il legame sul mezzo, che vale anche per i giorni dopo.
  const rigaCercata = righe.find((r) => r.chiave === rigaDaPrezzare) ?? null;
  const suggerimentiRiga = useQuery({
    queryKey: ["voci-listino-simili", orderId, rigaCercata?.categoria, rigaCercata?.descrizione, rigaCercata?.employee_id],
    enabled: !!rigaCercata?.descrizione?.trim(),
    queryFn: () => vociListinoSimili(orderId, rigaCercata!.employee_id ? "manodopera" : rigaCercata!.descrizione, rigaCercata!.categoria),
  });
  const applicaVoce = (r: RigaRendiconto, v: VoceSimile) => {
    aggiorna(r.chiave, {
      listino_voce_id: v.listino_voce_id, appalto_tariffa_id: v.appalto_tariffa_id,
      prezzo_unitario: v.prezzo == null ? null : Number(v.prezzo), prezzo_a_mano: false,
      prezzo_fonte: v.prezzo == null ? "mancante" : (v.fonte === "cantiere" || v.fonte === "committente" ? v.fonte : "generale"),
      avviso_unita: avvisoUnitaVoce(r.unita, v.unita)
        ? tr("La voce è a {unita}: controlla la quantità", { unita: v.unita ?? "" })
        : null,
    });
    setRigaDaPrezzare(null);
    setPrezzateOra((x) => (x.includes(r.chiave) ? x : [...x, r.chiave]));
  };
  // Le ore della commessa: la voce si sceglie una volta e vale per ogni rendiconto e rapportino.
  const voceManodoperaCommessa = useMutation({ meta: { avvisoProprio: true },
    mutationFn: (voce: string) => commessaVoceManodopera(orderId, voce),
    onSuccess: (esito) => { setVoceOreCommessa(esito.tariffa_manodopera_id); void qc.invalidateQueries({ queryKey: ["rendiconto-giornaliero-predefinite", orderId] }); toast.success(esito.descrizione
      ? tr("Le ore di questa commessa si prezzano con «{nome}»", { nome: esito.descrizione })
      : tr("Voce delle ore aggiornata")); },
    onError: errore,
  });
  // Il mezzo senza voce di listino: si collega una volta e il prezzo arriva da sé, qui e dopo.
  const suggerimentiMezzo = useQuery({
    queryKey: ["mezzo-voci-suggerite", orderId, mezzoDaCollegare],
    enabled: !!mezzoDaCollegare,
    queryFn: () => vociSuggeriteMezzo(orderId, mezzoDaCollegare!),
  });
  const collegaMezzo = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async ({ mezzo, voce }: { mezzo: string; voce: string }) => {
      const daSalvare = id ? bozza() : null; // prima di collegare: se si ferma, si ferma tutto
      await mezzoCollegaVoce(mezzo, voce);
      if (daSalvare) await salvaRendiconto(daSalvare);
      return id;
    },
    onSuccess: async () => {
      setMezzoDaCollegare(null);
      toast.success(tr("Mezzo collegato al listino: il prezzo arriva da sé"));
      if (id) await dopo(id);
    },
    onError: errore,
  });
  const salvaPrezzoCommittente = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (r: RigaRendiconto) => ({
      r, esito: await salvaPrezzoPerCommittente(orderId, r.listino_voce_id!, r.prezzo_unitario ?? 0, r.unita, r.descrizione),
    }),
    onSuccess: ({ r, esito }) => {
      aggiorna(r.chiave, { appalto_tariffa_id: esito.appalto_tariffa_id, prezzo_a_mano: false, prezzo_fonte: "committente" });
      const nome = committente.data || tr("committente");
      toast.success(esito.contratto_creato
        ? tr("Salvato nel listino di {nome}: ho creato l'accordo con le condizioni predefinite", { nome })
        : tr("Salvato nel listino di {nome}", { nome }));
      void qc.invalidateQueries({ queryKey: ["appalto-tariffe"] });
    },
    onError: errore,
  });
  const copiaGiorno = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async () => {
      // Con un rendiconto già salvato si salva prima, così la data scelta qui è quella a cui si copia.
      const destinazione = await salvaRendiconto(bozza());
      return rendicontoCopia(origineCopia, data, destinazione);
    },
    onSuccess: async (r) => {
      setCopiando(false); setOrigineCopia("");
      await dopo(r.id);
      caricato.current = rendicontoId ?? r.id;
      toast.success(tr(r.copiate === 1 ? "Copiata {n} riga" : "Copiate {n} righe", { n: r.copiate }));
    },
    onError: errore,
  });
  const cambiaStato = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (azione: "riapri" | "annulla") => {
      if (!id) return null;
      await (azione === "riapri" ? riapriRendiconto(id) : annullaRendiconto(id));
      return id;
    },
    onSuccess: async (v) => { if (v) await dopo(v); },
    onError: errore,
  });


  const nomeStato: Record<StatoRendiconto, string> = { bozza: tr("Bozza"), confermato: tr("Confermato"), annullato: tr("Annullato") };

  const aggiungiPersona = (idPersona: string) => {
    const p = employees.find((e) => e.id === idPersona);
    if (!p) return;
    aggiungi({ categoria: "manodopera", descrizione: p.label, employee_id: p.id, ...campiDaPredefinita(tariffa) });
  };
  const aggiungiDitta = (idDitta: string) => {
    const d = ditte.data?.find((x) => x.id === idDitta);
    if (!d) return;
    const v = predefinite.data?.ditte?.find((x) => x.subappaltatore_id === d.id);
    // Senza voce la ditta prende la tariffa sua al salvataggio: resta «ora», senza «prezzo da definire».
    aggiungi({ categoria: "manodopera", descrizione: d.nome, subappaltatore_id: d.id,
      ...(v?.listino_voce_id ? campiDaPredefinita(v) : { unita: "ora", quantita: 8 }) });
  };
  const aggiungiMezzo = (idMezzo: string) => {
    const m = mezzi.find((x) => x.id === idMezzo);
    if (!m) return;
    const v = predefinite.data?.mezzi?.find((x) => x.mezzo_id === m.id);
    aggiungi({ categoria: "mezzo", descrizione: `${m.nome}${m.targa ? ` · ${m.targa}` : ""}`, mezzo_id: m.id, ...campiDaPredefinita(v) });
  };
  /** Un viaggio: riga di trasporto a prezzo da scrivere, coi campi carico/scarico/mezzo/DDT/km. */
  const aggiungiViaggio = () => setRighe((rs) => [...rs, rigaViaggioNuova(tr("Trasporto"))]);
  const cambiaViaggio = (r: RigaRendiconto, campo: keyof ViaggioRendiconto, valore: string) =>
    aggiorna(r.chiave, { viaggio: { ...(r.viaggio ?? {}), [campo]: valore } });

  // Rapportini scritti dopo: si salva quello che c'è, poi il database aggiunge le loro voci e si rilegge.
  const prendiNuovi = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async () => {
      const idSalvato = await salvaBozza();
      setId(idSalvato);
      const r = await rendicontoDelGiorno(orderId, data, idSalvato);
      return { idSalvato, r };
    },
    onSuccess: async ({ idSalvato, r }) => {
      await dopo(r.id ?? idSalvato);
      if (r.aggiunti > 0) toast.success(tr("Prese le voci di {n} rapportini", { n: r.rapportini }));
    },
    onError: errore,
  });

  const occupato = salva.isPending || conferma.isPending || cambiaStato.isPending || copiaGiorno.isPending || prendiNuovi.isPending || caricaAggiornato.isPending;

  const fonteRiga = (r: RigaRendiconto) => {
    if (senzaPrezzo(r)) return <span className="text-amber-700">{tr("prezzo da definire")}</span>;
    if (r.prezzo_fonte) return <span className="text-muted-foreground">{tr(ETICHETTA_FONTE[r.prezzo_fonte])}</span>;
    return <span className="text-muted-foreground">{tr("prezzo al salvataggio")}</span>;
  };

  if (daRileggere || (lettura.isError && !lettura.data)) {
    return <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{daRileggere ? tr("Rendiconto salvato") : tr("Rendiconto")}</DialogTitle>
          <DialogDescription role="alert">{tr("Impossibile rileggere il rendiconto. Riprova per caricare le righe.")}</DialogDescription>
        </DialogHeader>
        <Button type="button" disabled={lettura.isFetching} onClick={() => {
          if (daRileggere) void rileggiSalvato(daRileggere, tr("Rendiconto salvato"));
          else void lettura.refetch();
        }}>{tr("Riprova")}</Button>
      </DialogContent>
    </Dialog>;
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}
        className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 max-md:overflow-y-auto sm:max-w-[min(1240px,96vw)] md:h-[92dvh] md:max-h-[900px]">
        <DialogHeader className="shrink-0 space-y-0.5 border-b px-4 py-3 pr-14 text-left sm:px-6 sm:pr-14">
          {giro?.testata}
          <DialogTitle className="flex items-center gap-2 text-lg text-[color:var(--blu)] dark:text-white">
            {id && numero != null ? tr("Rendiconto n. {n}", { n: numero }) : rendicontoId ? tr("Rendiconto") : tr("Nuovo rendiconto del giorno")}
            {id && !lettura.isLoading && <span className="rounded border px-1.5 py-0 text-[11px] font-normal">{nomeStato[stato]}</span>}
          </DialogTitle>
          {commessa.isError && <p role="alert">{tr("Modalità commessa non disponibile.")} <button type="button" onClick={() => void commessa.refetch()}>{tr("Riprova")}</button></p>}
          {sulComputo && lavorazioniComputo.isError && <p role="alert">{tr("Lavorazioni non disponibili.")} <button type="button" onClick={() => void lavorazioniComputo.refetch()}>{tr("Riprova")}</button></p>}
          {leggiPrezzi && prezziComputo.isError && <p role="alert">{tr("Prezzi del computo non disponibili.")} <button type="button" onClick={() => void prezziComputo.refetch()}>{tr("Riprova")}</button></p>}
          <DialogDescription className="text-xs max-sm:sr-only sm:truncate">{tr("Il foglio per il committente: le voci del giorno, con quantità e prezzo. Il rapportino resta il diario interno.")}</DialogDescription>
        </DialogHeader>
        <div className="shrink-0 space-y-2 border-b px-4 py-2.5 empty:hidden sm:px-6">
        {Array.from(orePersona).map(([idPersona, oreTotali]) =>
          (oreTotali > 24 || righe.filter(r => r.employee_id === idPersona && !avvisoUnitaVoce(r.unita, "ora")).length > 1) &&
          <p role="status" key={idPersona} className="text-xs text-amber-800">{tr("Verifica le ore di manodopera")} · {righe.find(r => r.employee_id === idPersona)?.descrizione} · {oreTotali} h</p>)}
        {modificabile && recuperabili.length > 1 && tariffa && <Button type="button" variant="outline" onClick={() => {
          for (const r of recuperabili) aggiorna(r.chiave, {
            listino_voce_id: tariffa.listino_voce_id, appalto_tariffa_id: tariffa.appalto_tariffa_id ?? null,
            prezzo_unitario: tariffa.prezzo, prezzo_fonte: tariffa.fonte,
          });
        }}>{tr("Recupera prezzi mancanti")} · {recuperabili.length} × {formatCurrency(Number(tariffa.prezzo))} / {tariffa.unita}</Button>}
        {salSigillato && <p className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900">{tr("È già nel rendiconto del periodo, che è uscito: per modificarlo annulla quello.")}</p>}
        {salInBozza && <p className="rounded-md border px-2 py-1 text-xs text-muted-foreground">{tr("È in un rendiconto del periodo ancora in bozza: se lo correggi, il totale del periodo si rifà.")}</p>}
        {/* Confermato non vuol dire chiuso: il lavoro va avanti e il foglio si corregge fino al
            rendiconto del periodo. Quello che si salva resta confermato (28/11/2026). */}
        {stato === "confermato" && !salSigillato && modificabile && (
          <p className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs text-emerald-900">
            {tr("Confermato, ma si corregge ancora: quello che salvi resta confermato, finché il giorno non entra nel rendiconto del periodo.")}
          </p>
        )}
        {stato === "confermato" && id && <ConfermatoDa rendicontoId={id} orderId={orderId} companyId={companyId} puoModificare={puoModificare} versioneVista={versione} onFatto={giro?.onFatto} />}
        {rapportiniNuovi > 0 && !salSigillato && stato !== "annullato" && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
            <span>
              {tr(rapportiniNuovi === 1
                ? "C'è {n} rapportino nuovo di questo giorno: le sue voci non sono ancora qui."
                : "Ci sono {n} rapportini nuovi di questo giorno: le loro voci non sono ancora qui.", { n: rapportiniNuovi })}
            </span>
            {modificabile && (
              <Button type="button" size="sm" variant="outline" className="h-7 gap-1 bg-background text-xs" disabled={occupato} onClick={() => prendiNuovi.mutate()}>
                {prendiNuovi.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{tr("Aggiungi le voci dei rapportini nuovi")}
              </Button>
            )}
          </div>
        )}
        </div>
        {lettura.isLoading ? <p className="flex-1 py-6 text-center text-sm text-muted-foreground">{tr("Caricamento…")}</p> : (
          <section ref={sezione} aria-label={tr("Rendiconto del giorno")} className="md:grid md:min-h-0 md:flex-1 md:grid-cols-[264px_minmax(0,1fr)] lg:grid-cols-[310px_minmax(0,1fr)]">
            <aside className="min-w-0 space-y-4 border-b bg-muted/30 p-4 md:overflow-y-auto md:border-b-0 md:border-r md:p-5">
            {commessaTesto && <h3 className="truncate text-[13px] font-bold text-[color:var(--blu)] dark:text-white" title={commessaTesto}>{commessaTesto}</h3>}
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("Giorno")}
                <Input type="date" aria-label={tr("Data")} className="h-9 w-40 text-foreground" value={data} disabled={!modificabile} onChange={(e) => setData(e.target.value)} />
              </label>
            </div>
            {modificabile && puoCopiare(stato, righe.length) && (
              <div className="space-y-1">
                <Button type="button" variant="outline" size="sm" className="h-8 gap-1" disabled={occupato} onClick={() => setCopiando((c) => !c)}>
                  <Copy className="h-3.5 w-3.5" />{tr("Copia da un altro giorno")}
                </Button>
                {copiando && (
                  <div className="flex flex-wrap items-center gap-2">
                    <OfficeSelect value={origineCopia} label={tr("Rendiconto da copiare")} className="h-8 min-w-[14rem] flex-1" placeholder={tr("Scegli il giorno da copiare…")}
                      onValueChange={setOrigineCopia}
                      options={(elenco.data ?? []).filter((x) => x.id !== id && x.stato !== "annullato" && x.righe > 0)
                        .map((x) => ({ value: x.id, label: `${x.data} · n. ${x.numero} · ${x.righe} ${tr("righe")}` }))} />
                    <Button type="button" size="sm" className="h-8" disabled={!origineCopia || occupato} onClick={() => copiaGiorno.mutate()}>
                      {copiaGiorno.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{tr("Copia le righe")}
                    </Button>
                  </div>
                )}
              </div>
            )}
            <label className="grid gap-1 text-xs text-muted-foreground">{tr("Cosa si è fatto")}
              <Textarea rows={2} maxLength={4000} aria-label={tr("Lavori del giorno")} className="text-foreground" value={lavori} disabled={!modificabile}
                onChange={(e) => setLavori(e.target.value)} placeholder={tr("Cosa si è fatto, per il committente")} />
            </label>

            <div className="grid gap-1 text-xs text-muted-foreground">{tr("IVA")}
                {/* La scelta vale per tutti i rendiconti della commessa: lo dice l'etichetta. */}
                {iva?.inversione ? (
                  <span className="text-xs text-muted-foreground">{tr("Inversione contabile: fattura senza IVA")}</span>
                ) : (
                  <>
                    <div role="group" aria-label={tr("IVA dei rendiconti di questa commessa")} className="flex rounded-lg bg-muted p-0.5">
                      {[null, 0, 4, 10, 22].map((p) => (
                        <button key={p ?? "esclusa"} type="button" aria-pressed={(iva?.iva_pct ?? null) === p} disabled={!puoModificare || cambiaIva.isPending}
                          className={`${SEGMENTO} ${p === null ? "flex-[1.5]" : "flex-1"}`}
                          onClick={() => cambiaIva.mutate({ pct: p, compresa: !!p && !!iva?.iva_compresa })}>{p === null ? tr("Esclusa") : `${p}%`}</button>
                      ))}
                    </div>
                    {!!iva?.iva_pct && (
                      <div role="group" aria-label={tr("Come sono i prezzi")} className="flex rounded-lg bg-muted p-0.5">
                        {[false, true].map((c) => (
                          <button key={String(c)} type="button" aria-pressed={iva.iva_compresa === c} disabled={!puoModificare || cambiaIva.isPending}
                            className={`${SEGMENTO} flex-1`} onClick={() => cambiaIva.mutate({ pct: iva.iva_pct, compresa: c })}>{c ? tr("Già compresa") : tr("Da aggiungere")}</button>
                        ))}
                      </div>
                    )}
                    <span className="text-[11px]">{iva?.iva_pct == null ? tr("La mette la fattura. Vale per tutti i rendiconti della commessa.") : tr("Vale per tutti i rendiconti della commessa.")}</span>
                  </>
                )}
            </div>
            <label className="grid gap-1 text-xs text-muted-foreground">{tr("Note (facoltative)")}
              <Input aria-label={tr("Note")} maxLength={4000} className="text-foreground" value={note} disabled={!modificabile} onChange={(e) => setNote(e.target.value)} />
            </label>
            {righe.length > 0 && (
              <dl className="space-y-1 border-t pt-3 text-[13px]">
                {CATEGORIE.map((c) => ({ c, somma: righe.filter((r) => r.categoria === c.valore).reduce((t, r) => t + importoRiga(r), 0), n: righe.filter((r) => r.categoria === c.valore).length }))
                  .filter((x) => x.n > 0).map(({ c, somma }) => (
                    <div key={c.valore} className="flex justify-between gap-2"><dt className="text-muted-foreground">{tr(c.valore === "mezzo" ? "Mezzi e attrezzature" : c.titolo)}</dt><dd className="tabular-nums">{formatCurrency(somma)}</dd></div>
                  ))}
                {iva?.iva_pct != null && !iva.inversione && <>
                  <div className="flex justify-between gap-2 border-t pt-1"><dt className="text-muted-foreground">{tr("Imponibile")}</dt><dd className="tabular-nums">{formatCurrency(conIva.imponibile)}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tr("IVA {pct}%", { pct: iva.iva_pct })}</dt><dd className="tabular-nums">{formatCurrency(conIva.iva)}</dd></div>
                </>}
              </dl>
            )}
            </aside>

            <div className="min-w-0 space-y-4 p-4 md:overflow-y-auto md:p-5">
            {CATEGORIE.map((c) => {
              const dentro = righe.filter((r) => r.categoria === c.valore);
              const subtotale = dentro.reduce((t, r) => t + importoRiga(r), 0);
              return (
                <Blocco forte key={c.valore} titolo={tr(c.valore === "mezzo" ? "Mezzi e attrezzature" : c.titolo)} destra={dentro.length > 0 ? `${dentro.length} · ${formatCurrency(subtotale)}` : undefined}>
                  {dentro.length > 0 && (
                    <div className="overflow-hidden rounded-lg border">
                    <div aria-hidden className="flex items-center gap-2 md:max-lg:gap-1 border-b bg-muted/60 px-2 py-1.5 text-xs font-medium text-muted-foreground max-md:hidden">
                      <span className="flex-1">{tr("Voce")}</span><span className="w-20 text-right md:max-lg:w-14">{tr("Quantità")}</span><span className="w-[4.75rem] md:max-lg:w-[3.25rem]">{tr("Unità")}</span>
                      <span className="w-24 text-right md:max-lg:w-[4.5rem]">{tr("Prezzo")}</span><span className="w-24 text-right md:max-lg:w-[4.75rem]">{tr("Importo")}</span>{modificabile && <span className="w-14" />}
                    </div>
                    <ul aria-label={tr(c.titolo)} className="divide-y">
                      {dentro.map((r) => {
                        const legata = !!(r.employee_id || r.mezzo_id || r.subappaltatore_id);
                        const voce = leggiPrezzi && !prezziComputo.isError && r.voce_computo_id ? prezziComputo.data?.get(r.voce_computo_id) : undefined;
                        const contratto = voce ? prezzoDaComputo(voce, r.unita) : null;
                        const mancante = senzaPrezzo(r);
                        const conVoce = !!(r.listino_voce_id || r.appalto_tariffa_id);
                        const mostraStraord = c.valore === "manodopera" && (r.maggiorazione_pct > 0 || conStraord.has(r.chiave) || r.testi?.maggiorazione_pct != null);
                        const salvabile = puoSalvarePrezzo && modificabile && r.prezzo_a_mano && !!r.listino_voce_id && !r.appalto_tariffa_id && (r.prezzo_unitario ?? 0) > 0;
                        return (
                          <li key={r.chiave} data-senza-prezzo={mancante ? "true" : undefined}
                            className={`flex flex-wrap items-center gap-2 px-2 py-1 md:max-lg:gap-x-1 ${mancante ? "border-l-2 border-amber-400 bg-amber-50/40" : ""}`}>
                            <div className="min-w-[8rem] flex-1 md:max-lg:min-w-[5rem]">
                              {legata
                                ? <span className="block truncate text-sm">{r.descrizione}</span>
                                : <Input aria-label={tr("Descrizione")} className="h-7 text-sm" value={r.descrizione} disabled={!modificabile}
                                    onChange={(e) => aggiorna(r.chiave, { descrizione: e.target.value })} />}
                              <span className="flex flex-wrap items-center gap-x-2 text-[11px]">{fonteRiga(r)}
                                {mostraStraord ? (
                                  <span className="flex items-center gap-1 text-muted-foreground">
                                    {campoNumero(r, "maggiorazione_pct", tr("Maggiorazione straordinario %"), "w-14")}{tr("% straord.")}
                                  </span>
                                ) : modificabile && c.valore === "manodopera" && (
                                  <button type="button" className="text-muted-foreground underline-offset-2 hover:underline"
                                    onClick={() => setConStraord((x) => new Set(x).add(r.chiave))}>{tr("+% straord.")}</button>
                                )}
                              </span>
                              {r.da_rapportino_id && <details className="group/fonte mt-1 text-xs text-muted-foreground">
                                <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1 font-semibold text-[color:var(--blu)] dark:text-white [&::-webkit-details-marker]:hidden"><ChevronDown aria-hidden className="size-4 shrink-0 text-orange-600 group-open/fonte:rotate-180" />{tr("Confronta col rapportino")}</summary>
                                {(() => {
                                  const fonte=origine.data?.get(r.da_rapportino_id);
                                  if(!fonte) return <p>{tr(origine.isLoading ? "Caricamento…" : "Fonte non disponibile")}</p>;
                                  const q=datoDichiarato(r,fonte);
                                  return <div className="my-2 space-y-1 rounded-lg bg-muted p-2">
                                    <a className="underline" target="_blank" rel="noopener noreferrer" href={`/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=${fonte.data_lavoro.slice(0,7)}&rap_id=${encodeURIComponent(fonte.id)}`}>{tr("Apri il rapportino")} · {fonte.stato}</a>
                                    <p>{tr("Dichiarato")} {q ?? "—"} · {tr("Addebitato")} {r.quantita} {r.unita}</p>
                                    {modificabile && <label className="block">{tr("Motivo della differenza · nota visibile nel documento")}
                                      <Input value={r.note??""} onChange={e=>aggiorna(r.chiave,{note:e.target.value})}/></label>}
                                  </div>;
                                })()}
                              </details>}
                              {duplicati.has(r.chiave) && <span className="text-xs font-medium text-amber-700">{tr("Possibile duplicato")}</span>}
                              {r.categoria === "materiale" && companyId && (
                                <PrelievoRendiconto riga={r} azienda={companyId} confermato={stato === "confermato"}
                                  abilitato={permessi.canEditWarehouse && modificabile && !occupato}
                                  aggiorna={patch => aggiorna(r.chiave, patch)} />
                              )}
                              {r.avviso_unita && <span role="alert" className="block text-[11px] text-amber-700">{r.avviso_unita}</span>}
                              {salvabile && (
                                <button type="button" disabled={salvaPrezzoCommittente.isPending} onClick={() => salvaPrezzoCommittente.mutate(r)}
                                  className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-blue-800 underline-offset-2 hover:underline">
                                  <Save className="h-3 w-3" />{tr("Salva questo prezzo per il committente")}
                                </button>
                              )}
                            </div>
                            {campoNumero(r, "quantita", tr("Quantità"), "w-20 md:max-lg:w-14")}
                            {legata || conVoce
                              ? <span className="w-[4.75rem] truncate md:max-lg:w-[3.25rem] text-xs text-muted-foreground" title={r.unita}>{r.unita}</span>
                              : <Input aria-label={tr("Unità")} className="h-7 w-[4.75rem] px-1.5 text-xs md:max-lg:w-[3.25rem]" value={r.unita} disabled={!modificabile}
                                  onChange={(e) => aggiorna(r.chiave, { unita: e.target.value })} />}
                            {campoNumero(r, "prezzo_unitario", tr("Prezzo"), "w-24 md:max-lg:w-[4.5rem]")}
                            <span className="w-24 text-right text-sm font-medium tabular-nums md:max-lg:w-[4.75rem] md:max-lg:text-[13px]">{r.prezzo_unitario == null ? "—" : formatCurrency(importoRiga(r))}</span>
                            <span className="flex items-center justify-end gap-1.5 max-md:ml-auto md:w-14">
                            {modificabile && !occupato && r.prezzo_unitario != null && r.prezzo_unitario > 0 && (
                              <ScontoRigaRendiconto key={r.prezzo_unitario} prezzo={r.prezzo_unitario}
                                applica={(n, pct) => aggiorna(r.chiave, {
                                  prezzo_unitario: n, prezzo_a_mano: true, prezzo_fonte: "manuale",
                                  ...(pct && r.prezzo_unitario ? {note: notaSconto(r.note, r.prezzo_unitario, pct, n)} : {}),
                                })} />
                            )}
                            {modificabile && (
                              <button type="button" aria-label={tr("Togli la riga")} className="text-muted-foreground hover:text-rose-600"
                                onClick={() => setRighe((rs) => rs.filter((x) => x.chiave !== r.chiave))}><X className="h-4 w-4" /></button>
                            )}
                            </span>
                            {modificabile && recuperabili.includes(r) && tariffa?.prezzo != null && (
                              <Button type="button" size="sm" variant="outline" onClick={() => aggiorna(r.chiave, {
                                listino_voce_id: tariffa.listino_voce_id, appalto_tariffa_id: tariffa.appalto_tariffa_id ?? null,
                                prezzo_unitario: tariffa.prezzo, prezzo_fonte: tariffa.fonte,
                              })}>{tr("Applica tariffa")} {formatCurrency(tariffa.prezzo)} / {tariffa.unita}</Button>
                            )}
                            {/* Mezzo senza prezzo: il legame col listino si fa qui, una volta
                                (28/11/2026). Dopo, ogni rendiconto trova il prezzo da sé. */}
                            {modificabile && c.valore === "mezzo" && mancante && r.mezzo_id && (
                              <div className="flex w-full flex-wrap items-center gap-1.5 pb-1 pl-0.5">
                                {mezzoDaCollegare === r.mezzo_id ? (
                                  <>
                                    <OfficeSelect value="" label={tr("Voce di listino per questo mezzo")}
                                      className="h-7 min-w-[16rem] flex-1 text-xs"
                                      placeholder={suggerimentiMezzo.isLoading ? tr("Cerco nel listino…") : tr("Scegli la voce del listino…")}
                                      onValueChange={(v) => { if (v && r.mezzo_id) collegaMezzo.mutate({ mezzo: r.mezzo_id, voce: v }); }}
                                      options={(suggerimentiMezzo.data ?? [])
                                        .filter((v) => !!v.listino_voce_id)
                                        .map((v) => ({
                                          value: v.listino_voce_id!,
                                          label: `${v.descrizione}${v.prezzo != null ? ` · ${formatCurrency(v.prezzo)}/${v.unita ?? ""}` : ""}`,
                                          group: v.fonte === "cantiere" ? tr("Prezzo di cantiere") : v.fonte === "committente" ? tr("Listino del committente") : tr("Listino generale"),
                                        }))} />
                                    <button type="button" className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                                      onClick={() => setMezzoDaCollegare(null)}>{tr("Annulla")}</button>
                                  </>
                                ) : (
                                  <button type="button" className="text-[11px] text-blue-800 underline-offset-2 hover:underline"
                                    onClick={() => setMezzoDaCollegare(r.mezzo_id!)}>
                                    {tr("Questo mezzo non ha una voce di listino: collegala")}
                                  </button>
                                )}
                              </div>
                            )}
                            {/* Una riga senza prezzo, qualunque sia: si cerca la voce nel listino
                                partendo da quello che c'è scritto (28/11/2026). Per i mezzi la
                                strada è il legame qui sopra, che vale anche domani. */}
                            {modificabile && mancante && !(c.valore === "mezzo" && r.mezzo_id) && r.descrizione.trim() && (
                              <div className="flex w-full flex-wrap items-center gap-1.5 pb-1 pl-0.5">
                                {rigaDaPrezzare === r.chiave ? (
                                  <>
                                    <OfficeSelect value="" label={tr("Voce di listino per questa riga")}
                                      className="h-7 min-w-[16rem] flex-1 text-xs"
                                      placeholder={suggerimentiRiga.isLoading ? tr("Cerco nel listino…") : tr("Scegli la voce del listino…")}
                                      onValueChange={(v) => {
                                        const scelta = (suggerimentiRiga.data ?? [])[Number(v)];
                                        if (scelta) applicaVoce(r, scelta);
                                      }}
                                      options={(suggerimentiRiga.data ?? []).map((v, i) => ({
                                        value: String(i),
                                        label: `${v.descrizione}${v.prezzo != null ? ` · ${formatCurrency(Number(v.prezzo))}/${v.unita ?? ""}` : ""}`,
                                        group: v.fonte === "cantiere" ? tr("Prezzo di cantiere") : v.fonte === "committente" ? tr("Listino del committente") : tr("Listino generale"),
                                      }))} />
                                    <button type="button" className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                                      onClick={() => setRigaDaPrezzare(null)}>{tr("Annulla")}</button>
                                    {!suggerimentiRiga.isLoading && (suggerimentiRiga.data ?? []).length === 0 && (
                                      <span className="text-[11px] text-muted-foreground">{tr("Niente di simile nel listino: scrivi il prezzo a mano")}</span>
                                    )}
                                  </>
                                ) : (
                                  <button type="button" className="text-[11px] text-blue-800 underline-offset-2 hover:underline"
                                    onClick={() => setRigaDaPrezzare(r.chiave)}>{tr("Cerca il prezzo nel listino")}</button>
                                )}
                              </div>
                            )}
                            {/* Le ore di questa commessa: finché nessuno sceglie la voce, ogni
                                rendiconto riparte da capo. Si sceglie una volta, da qui. */}
                            {modificabile && c.valore === "manodopera" && r.listino_voce_id && prezzateOra.includes(r.chiave) && voceOreCommessa !== r.listino_voce_id && (
                              <div className="flex w-full flex-wrap items-center gap-1.5 pb-1 pl-0.5">
                                <button type="button" disabled={voceManodoperaCommessa.isPending}
                                  className="text-[11px] text-blue-800 underline-offset-2 hover:underline"
                                  onClick={() => voceManodoperaCommessa.mutate(r.listino_voce_id!)}>
                                  {tr("Usa questa voce per tutte le ore di questa commessa")}
                                </button>
                              </div>
                            )}
                            {/* Commessa a computo: ogni voce a prezzo dice se è del computo o un extra
                                (28/11/2026). Senza la scelta il database la rifiuta. */}
                            {sulComputo && c.valore === "voce" && (
                              <div className="flex w-full flex-wrap items-center gap-1.5 pb-1 pl-0.5">
                                <OfficeSelect
                                  value={r.extra_contratto ? "extra" : (r.voce_computo_id ?? "")}
                                  label={tr("Voce del computo o lavoro extra")}
                                  className={`h-7 min-w-[16rem] flex-1 text-xs ${!r.voce_computo_id && !r.extra_contratto ? "border-amber-400" : ""}`}
                                  placeholder={tr("Scegli: voce del computo o extra…")}
                                  disabled={!modificabile}
                                  onValueChange={(v) => aggiorna(r.chiave, v === "extra"
                                    ? { extra_contratto: true, voce_computo_id: null }
                                    : { extra_contratto: false, voce_computo_id: v || null })}
                                  options={[
                                    { value: "extra", label: tr("Lavoro extra, fuori contratto") },
                                    ...(lavorazioniComputo.data ?? [])
                                      .filter((l) => !!l.voce_computo_id)
                                      .map((l) => ({ value: l.voce_computo_id!, label: `${l.fase} · ${l.lavorazione}`, group: tr("Voci del computo") })),
                                  ]} />
                                {voce && contratto == null && <span className="text-xs text-amber-700">{tr("Verifica unità, quantità e importo del computo.")}</span>}
                                {contratto != null && <span className="text-xs">
                                  {tr("Computo")} · {formatCurrency(contratto)} / {r.unita}
                                  {modificabile && (r.prezzo_unitario !== contratto || mancante) &&
                                    <button type="button" className="ml-2 underline" onClick={() => aggiorna(r.chiave, {
                                      prezzo_unitario: contratto, prezzo_a_mano: true, prezzo_fonte: "manuale",
                                    })}>{tr("Usa come prezzo manuale")}</button>}
                                </span>}
                                {!r.voce_computo_id && !r.extra_contratto && (
                                  <span role="alert" className="text-[11px] text-amber-700">{tr("Serve la scelta")}</span>
                                )}
                              </div>
                            )}
                            {/* Il viaggio: carico, scarico, mezzo o targa, DDT, km. Gli stessi campi del
                                rapportino trasporti, così il committente legge la tratta e non «Trasporto». */}
                            {r.viaggio && (
                              <div className="flex w-full flex-wrap items-center gap-1.5 pb-1 pl-0.5">
                                {CAMPI_VIAGGIO_RENDICONTO.map((campo) => (
                                  <Input key={campo.chiave} aria-label={tr(campo.etichetta)} placeholder={tr(campo.etichetta)} disabled={!modificabile}
                                    className={`h-7 text-xs ${campo.larghezza}`} value={r.viaggio?.[campo.chiave] ?? ""}
                                    onChange={(e) => cambiaViaggio(r, campo.chiave, e.target.value)} />
                                ))}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    </div>
                  )}
                  {modificabile && (
                    <div className="flex flex-wrap items-center gap-2">
                      {c.valore === "manodopera" && (
                        <OfficeSelect disabled={inCaricamento} value="" label={tr("Aggiungi persona")} className="h-8 min-w-[12rem] flex-1 text-muted-foreground max-sm:basis-full"
                          placeholder={inCaricamento ? tr("Carico le tariffe…") : tr("+ Aggiungi persona…")} onValueChange={(v) => { if (v) aggiungiPersona(v); }}
                          options={employees.map((e) => ({ value: e.id, label: e.label }))} />
                      )}
                      {c.valore === "manodopera" && (predefinite.isError || alternativa.isError) && (
                        <Button size="sm" variant="outline" type="button" onClick={() => void (predefinite.isError ? predefinite.refetch() : alternativa.refetch())}>
                          {tr("Tariffe non caricate. Riprova")}
                        </Button>
                      )}
                      {c.valore === "manodopera" && (ditte.data ?? []).length > 0 && (
                        <OfficeSelect value="" label={tr("Aggiungi ditta")} className="h-8 min-w-[10rem] flex-1 text-muted-foreground max-sm:basis-full"
                          placeholder={tr("+ Aggiungi ditta…")} onValueChange={(v) => { if (v) aggiungiDitta(v); }}
                          options={(ditte.data ?? []).map((d) => ({ value: d.id, label: d.nome, group: d.qui ? tr("Su questo cantiere") : tr("Altre ditte") }))} />
                      )}
                      {c.valore === "mezzo" && (
                        <OfficeSelect value="" label={tr("Aggiungi mezzo")} className="h-8 min-w-[12rem] flex-1 text-muted-foreground max-sm:basis-full"
                          placeholder={tr("+ Aggiungi mezzo o attrezzatura…")} onValueChange={(v) => { if (v) aggiungiMezzo(v); }}
                          options={[...mezzi].sort((a, b) => Number(a.tipo === "attrezzatura") - Number(b.tipo === "attrezzatura"))
                            .map((m) => ({ value: m.id, label: `${m.nome}${m.targa ? ` · ${m.targa}` : ""}`, group: m.tipo === "attrezzatura" ? tr("Attrezzature") : tr("Mezzi") }))} />
                      )}
                      {c.valore === "trasporto" && (
                        <Button type="button" variant="outline" size="sm" className="h-8" onClick={aggiungiViaggio}>
                          <Truck className="mr-1 h-3.5 w-3.5" />{tr("Aggiungi viaggio")}
                        </Button>
                      )}
                      {c.valore !== "manodopera" && c.valore !== "mezzo" && (
                        <Button type="button" variant="outline" size="sm" className="h-8" aria-label={`${tr("Aggiungi")} ${tr(c.titolo)}`}
                          onClick={() => setAggiungendo(aggiungendo === c.valore ? null : c.valore)}>
                          <Plus className="mr-1 h-3.5 w-3.5" />{tr("Aggiungi")}
                        </Button>
                      )}
                      <Button type="button" variant="ghost" size="sm" className="h-8 text-muted-foreground"
                        onClick={() => { aggiungi({ categoria: c.valore }); setAggiungendo(null); }}>{tr("Riga libera, prezzo a mano")}</Button>
                    </div>
                  )}
                  {modificabile && aggiungendo === c.valore && c.valore !== "manodopera" && c.valore !== "mezzo" && (
                    <CercaVoceRendiconto orderId={orderId} data={data} conProdotti={c.valore === "materiale"}
                      onScegliCommittente={(v) => { daCommittente(c.valore, v); setAggiungendo(null); }}
                      onScegliGenerale={(v) => { daListino(c.valore, v); setAggiungendo(null); }} />
                  )}
                </Blocco>
              );
            })}

            {/* L'altra faccia del giorno (28/11/2026): non quanto si è speso, ma quanto si è fatto
                delle lavorazioni già pattuite nel computo. Scrive i movimenti dell'avanzamento, e da
                lì nasce il SAL. Compare solo dove la commessa si misura sul computo. */}
            {sulComputo && (
              <Blocco forte titolo={tr("Avanzamento del giorno")} destra={tr("dal computo")}>
                <AvanzamentoDelGiorno orderId={orderId} documentoId={id} data={data} origine="rendiconto"
                  puoModificare={puoModificare} chiuso={stato !== "bozza"} />
              </Blocco>
            )}

            </div>
          </section>
        )}
        {!lettura.isLoading && <DialogFooter className="max-sm:!mx-0 max-sm:!mb-0 max-sm:!bottom-0 shrink-0 flex-wrap items-center gap-2 max-sm:justify-between max-sm:[&_button]:px-3 border-t bg-background px-4 py-3 max-md:sticky max-md:bottom-0 max-md:z-10 max-sm:flex-row sm:px-6">
          {superato && id && (
            <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
              <span className="min-w-0 flex-1 basis-60">{tr("Non salvato: qualcuno ha cambiato questo rendiconto dopo che l'hai aperto. Annota le tue modifiche, poi carica la versione aggiornata.")}</span>
              <Button type="button" size="sm" disabled={occupato} onClick={() => caricaAggiornato.mutate()}>{tr("Carica la versione aggiornata")}</Button>
            </div>
          )}
          <p className="mr-auto min-w-0 text-sm max-sm:!flex-none max-sm:w-full">
            {permessi.canViewMargins && margini.data!=null && <span className="text-xs">{tr("Margine salvato")} {formatCurrency(margini.data)}</span>}
            <span className="font-semibold">{tr("Totale")} <span className="tabular-nums">{formatCurrency(conIva.totale)}</span></span>
            {senza > 0 && <span className="ml-3 text-[13px] font-medium text-orange-700 dark:text-orange-300">{tr("{n} senza prezzo", { n: senza })}</span>}
          </p>
          <div className="flex flex-wrap gap-1.5 max-sm:!flex-none max-sm:w-full">
            {/* Annullare un confermato vuol dire prima riportarlo in bozza: il database non lo butta via
                con un comando solo, e qui non si finge il contrario. */}
            {puoModificare && id && stato === "bozza" && !salSigillato && (
              <Button type="button" variant="outline" disabled={occupato}
                onClick={() => { void (async () => {
                  const ok = await chiediConferma({
                    title: tr("Annullare questo rendiconto?"),
                    description: tr("Le righe restano, ma il rendiconto non vale più per il committente."),
                    confirmLabel: tr("Annulla il rendiconto"),
                    cancelLabel: tr("Lascialo com'è"),
                    variant: "destructive",
                  });
                  if (ok) cambiaStato.mutate("annulla");
                })(); }}>{tr("Annulla rendiconto")}</Button>
            )}
            {id && stato !== "annullato" && <PulsantePdfRendiconto rendicontoId={id} className="h-10 px-4 text-sm" />}
            {puoModificare && id && stato === "confermato" && !salSigillato && (
              <Button type="button" variant="outline" disabled={occupato} onClick={() => cambiaStato.mutate("riapri")}>{tr("Riporta in bozza")}</Button>
            )}
          </div>
          <div className="flex gap-1.5 max-sm:!flex-none max-sm:w-full max-sm:[&_button:last-child]:flex-1">
            <Button type="button" variant="ghost" onClick={onClose}>{tr("Chiudi")}</Button>
            {stato === "confermato" && prossimo && <Button type="button" disabled={occupato} title={prossimo.etichetta} onClick={prossimo.vai}>{tr("Prossimo da confermare")}</Button>}
            {modificabile && (
              <>
                <Button type="button" variant="outline" disabled={occupato || commessa.isLoading} onClick={() => salva.mutate()}>
                  {salva.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{tr("Salva")}
                </Button>
                {stato === "bozza" && (
                  <Button type="button" disabled={occupato || commessa.isLoading || righe.length === 0} onClick={async () => {
                    const avvisi = [
                      duplicati.size ? tr("Possibile duplicato") + " (" + duplicati.size + ")" : "",
                      rapportiniNuovi > 0 ? tr("Aggiungi le voci dei rapportini nuovi") + " (" + rapportiniNuovi + ")" : "",
                    ].filter(Boolean);
                    if (avvisi.length && !await chiediConferma({
                      title: tr("Verifica i dati prima di salvare."),
                      description: avvisi.join(" · "),
                      confirmLabel: tr("Conferma"),
                    })) return;
                    conferma.mutate();
                  }}>
                    {conferma.isPending && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{giro ? tr("Controlla e continua") : tr("Conferma")}
                  </Button>
                )}
              </>
            )}
          </div>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
