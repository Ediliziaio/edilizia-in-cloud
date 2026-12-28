/**
 * A quale commessa va una fattura. Il caso normale è un clic: si sceglie la commessa e si salva. L'importo compare solo
 * se la si divide, ed è sempre col totale della fattura, IVA compresa. Sul costo le quote si salvano sull'imponibile,
 * dove margine e pagamenti le leggono già.
 *
 * La terza destinazione è «A magazzino»: la merce che avanza e resta in giacenza. Non è costo di nessuna commessa
 * (lo diventa quando esce, col costo medio della scheda) e non è nemmeno spesa generale: senza questa casella quella
 * quota finiva addosso a una commessa che non l'ha usata, e all'uscita la stessa spesa veniva contata due volte.
 * La regola che il riquadro fa rispettare: commesse + magazzino + spese generali = imponibile.
 *
 * Macro-commesse (18/11/2026): chi ha un'operazione con più unità (sviluppo immobiliare, appalto con lotti) non deve
 * collegare unità per unità le spese che riguardano tutto. In cima c'è «Su tutta l'operazione» e, se si sceglie
 * un'unità, si può spostare il costo sulla sua generale con un clic. Sulla generale il costo è un costo comune:
 * il piano dell'operazione lo divide tra le unità quando legge (millesimi, m², importo), senza scriverlo.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2, Package, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { OrderSelectCombobox } from "@/components/warehouse/OrderSelectCombobox";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { leggiImporto } from "@/lib/fatturazione/quoteOrdini";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { leggiXmlRicevuta } from "@/lib/fatturazione/originaleRicevuta";
import { leggiRiferimentiFattura } from "../../../shared/acquisti/riferimentiFattura";
import { avvisoMerceVoce, vociMerce, type AvvisoMerce, type MerceVoce } from "@/lib/fatturazione/ripartizioneFattura";
import { tipoRigaFattura } from "../../../supabase/functions/_shared/tipoRigaFattura";
import { aperturaDallaCommessa, bolleDellaFattura, DESTINAZIONE_MAGAZZINO, magazzinoDaVoci, magazzinoInNetto, problemaRipartizione, quotaMagazzinoDelCosto, righeMagazzinoDelCosto, quoteDaVoci, quoteDelCosto, quoteLordeInNette, residuoDaAssegnare, vociFattura, type QuotaCommessa, type RigaFatturaXml } from "@/lib/fatturazione/ripartizioneFattura";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { CommessaDellOrdine, type OrdineDellaFattura } from "./CommessaDellOrdine";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface FatturaDaCollegare {
  id: string; numero: string | null; fornitore: string | null; imponibile: number | null; totale: number | null;
  companyCostId: string | null; purchaseOrderId?: string | null; suOrdini?: boolean;
}

type Riga = { chiave: number; order_id: string; importo: string };
const testoImporto = (n: number) => (Math.round(n * 100) / 100).toString().replace(".", ",");

export function CollegaFatturaCommesseDialog({ fattura, companyId, onChiudi, speseGenerali, onScegliOrdine, commessaIniziale, suImponibile = false, incorporata = false, ordini, onModificata }: {
  /** Dentro il riepilogo della fattura (28/12/2026): niente seconda finestra, si divide lì dove si legge «Commessa». */
  incorporata?: boolean;
  /** Gli ordini d'acquisto della fattura, per dare la commessa a quelli che non ce l'hanno. */
  ordini?: OrdineDellaFattura[];
  /** Dice a chi la contiene se c'è una ripartizione cominciata e non salvata. */
  onModificata?: (modificata: boolean) => void;
  speseGenerali?: { sigla:string; assegnata:boolean; scegli:()=>void };
  fattura: FatturaDaCollegare; companyId: string; onChiudi: () => void; onScegliOrdine?: () => void; commessaIniziale?: string; suImponibile?: boolean;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const imponibile = Math.abs(Number(fattura.imponibile ?? fattura.totale ?? 0));
  const [percentuali, setPercentuali] = useState(false);
  /** Mentre si scrive una percentuale resta il testo battuto; quella che non si legge resta anche uscendo. */
  const [percentualiScritte, setPercentualiScritte] = useState<Record<number, string>>({});
  const suOrdine = !!fattura.purchaseOrderId || !!fattura.suOrdini;
  const { data, isLoading, isError } = useQuery({
    queryKey: ["fattura-collega-commesse", companyId, fattura.id, fattura.companyCostId],
    staleTime: 0,
    queryFn: async () => {
      const [{ data: f, error: e1 }, costo, altreFatture] = await Promise.all([
        db.from("fatture_ricevute").select("righe, xml_raw, xml_url, indice_corpo").eq("id", fattura.id).eq("company_id", companyId).maybeSingle(),
        fattura.companyCostId
          ? db.from("company_costs").select("amount, order_id, allocations, quota_magazzino, quota_magazzino_righe, order_external_team_id, purchase_order_id").eq("id", fattura.companyCostId).eq("company_id", companyId).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        fattura.companyCostId
          ? db.from("fatture_ricevute").select("id, tipo_documento").eq("company_id", companyId).eq("company_cost_id", fattura.companyCostId).neq("id", fattura.id)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (altreFatture.error) throw altreFatture.error;
      if (e1) throw e1;
      if (costo.error) throw costo.error;
      // Le bolle che la fattura cita, con le voci di ciascuna: per dividerla bolla per bolla.
      // Se l'XML non si legge si divide come prima, per importi o voce per voce.
      let bolle: ReturnType<typeof bolleDellaFattura> = { bolle: [], vociSenzaBolla: [] };
      try {
        const xml = f ? await leggiXmlRicevuta(f) : null;
        const ddt = xml ? leggiRiferimentiFattura(xml, f?.indice_corpo ?? 0).ddt : [];
        if (ddt.some((d) => d.righe.length > 0)) {
          const { data: legami } = await db.from("fattura_ddt").select("numero_ddt, data_ddt, ddt_ricezione_id, ddt_ricezione(order_id)")
            .eq("company_id", companyId).eq("fattura_ricevuta_id", fattura.id);
          bolle = bolleDellaFattura(vociFattura(f?.righe), ddt, ((legami ?? []) as Array<{ numero_ddt: string; data_ddt: string | null; ddt_ricezione_id: string | null; ddt_ricezione: { order_id: string | null } | null }>)
            .map((l) => ({ numero_ddt: l.numero_ddt, data_ddt: l.data_ddt, ddt_ricezione_id: l.ddt_ricezione_id, order_id: l.ddt_ricezione?.order_id ?? null })));
        }
      } catch {
        /* resta la divisione per importi o voce per voce */
      }
      const linkNote = fattura.companyCostId
        ? await db.from("note_credito_storni").select("nota_id").eq("company_id", companyId).eq("fattura_id", fattura.id).eq("company_cost_id", fattura.companyCostId)
        : { data: [], error: null };
      if (linkNote.error) throw linkNote.error;
      const noteCollegate = new Set((linkNote.data ?? []).map((x: { nota_id: string }) => x.nota_id));
      const soloNoteCollegate = !!altreFatture.data?.length && altreFatture.data.every((x: { id: string; tipo_documento?: string | null }) => noteCollegate.has(x.id) && /^(TD04|TD08)$/i.test(x.tipo_documento ?? ""));
      return { righe: f?.righe ?? null, costo: costo.data, condiviso: !!altreFatture.data?.length && !soloNoteCollegate, soloNoteCollegate, bolle };
    },
  });
  // Se una nota di credito collegata ha già ridotto il costo condiviso, la ripartizione
  // deve lavorare sul residuo contabile effettivo, non sull'imponibile originario.
  const totale = data?.soloNoteCollegate
    ? Math.abs(Number(data.costo?.amount ?? 0))
    : suImponibile ? imponibile : Math.abs(Number(fattura.totale) || imponibile); // totale a zero con l'imponibile: le quote verrebbero tutte zero
  const baseQuote = data?.soloNoteCollegate ? totale : imponibile;
  // Le operazioni dell'azienda (commesse generali): la scelta rapida in cima e il nome nell'avviso.
  const { data: generali = [] } = useQuery({
    queryKey: ["collega-fattura-generali", companyId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data: g, error } = await db.from("orders").select("id, order_code, description")
        .eq("company_id", companyId).eq("workflow_kind", "generale").is("deleted_at", null)
        .order("order_code", { ascending: true }).limit(20);
      if (error) throw error;
      return (g ?? []) as Array<{ id: string; order_code: string | null; description: string | null }>;
    },
  });
  // Quello che il server rifiuterebbe al salvataggio si dice subito, col rimedio (28/12/2026).
  const motivoBlocco = suOrdine || !data ? null
    : data.costo?.order_external_team_id ? t("Il costo di questa fattura è di una ditta esterna: la commessa si cambia dalla scheda della ditta nella commessa.")
    : data.costo?.purchase_order_id ? t("Il costo di questa fattura viene da un ordine d’acquisto: la commessa si cambia dall’ordine.")
    // La base è quella del server: imponibile, o il totale se manca. Con quote già salvate resta «Scollega».
    : !imponibile && !data.soloNoteCollegate && !quoteDelCosto(data.costo).length && !quotaMagazzinoDelCosto(data.costo) ? t("Manca l’imponibile: la fattura è arrivata senza importi completi e il costo sarebbe zero. Importa il file della fattura, poi collegala alla commessa.")
    : null;
  const voci = useMemo(() => vociFattura(data?.righe), [data?.righe]);
  const rigaUnica = voci.length === 1 && !data?.soloNoteCollegate && Math.abs(voci[0].imponibile) === baseQuote;
  const salvate = useMemo(() => quoteDelCosto(data?.costo), [data?.costo]);
  // Voce per voce, che fine ha fatto la merce: di quale bolla è e se la bolla l'ha messa in
  // magazzino o in cantiere. Per la merce comanda la bolla (FR4): qui lo si dice, non lo si decide.
  const { data: merceGrezza } = useQuery({
    queryKey: ["fattura-voci-merce", fattura.id],
    enabled: !suOrdine,
    staleTime: 0,
    queryFn: async () => {
      const { data: m, error } = await db.rpc("fattura_voci_merce", { p_fattura: fattura.id });
      if (error) throw error;
      return m as { voci?: MerceVoce[]; bolle?: number } | null;
    },
  });
  const merce = useMemo(() => vociMerce(data?.righe, merceGrezza, (r) => tipoRigaFattura({
    descrizione: r.descrizione as string | null, quantita: r.quantita as number | null, unita_misura: r.unita_misura as string | null,
    prezzo_unitario: r.prezzo_unitario as number | null, imponibile: (r.prezzo_totale ?? r.imponibile) as number | null,
  })), [data?.righe, merceGrezza]);
  const nessunaBolla = merceGrezza?.bolle === 0;
  const [perVoci, setPerVoci] = useState(false);
  const [vistaBolle, setVistaBolle] = useState(true);
  const gruppi = data?.bolle ?? { bolle: [], vociSenzaBolla: [] };
  const perBolla = perVoci && vistaBolle && gruppi.bolle.length > 0;
  // Bolla per bolla: le bolle caricate propongono la loro commessa, solo dove non c'è già una scelta.
  const apriPerBolla = () => {
    const proposte: Record<number, string> = {};
    for (const b of gruppi.bolle) if (b.commessaProposta) for (const n of b.voci) proposte[n] = b.commessaProposta;
    setScelte((prima) => ({ ...proposte, ...Object.fromEntries(Object.entries(prima).filter(([, v]) => v)) }));
    setVistaBolle(true);
    setPerVoci(true);
  };
  const [righe, setRighe] = useState<Riga[]>([{ chiave: 0, order_id: commessaIniziale ?? "", importo: testoImporto(totale) }]);
  const [soloUnaParte, setSoloUnaParte] = useState(false);
  const [magazzino, setMagazzino] = useState("");
  const [scelte, setScelte] = useState<Record<number, string | undefined>>({});
  const [salvataggio, setSalvataggio] = useState(false);
  // Bolla per bolla: le bolle citate e mai caricate si possono registrare dalla fattura (23/11/2026).
  const [registraBolle, setRegistraBolle] = useState(true);
  const bolleDaRegistrare = perBolla ? gruppi.bolle.flatMap((b) => {
    if (b.ddtId) return [];
    const dest = [...new Set(b.voci.map((n) => scelte[n] ?? ""))];
    return dest.length === 1 && dest[0] && dest[0] !== DESTINAZIONE_MAGAZZINO ? [{ numero: b.numero, data: b.data, order_id: dest[0] }] : [];
  }) : [];
  const [letto, setLetto] = useState(false);
  const [apertura, setApertura] = useState<"come_sempre" | "aggiungi_riga" | "per_bolla">("come_sempre");

  // Si riparte da come è ora: cambiare una quota non deve voler dire riscriverle tutte.
  if (data && !letto) {
    setLetto(true);
    const giaInMagazzino = quotaMagazzinoDelCosto(data.costo);
    const righeInMagazzino = righeMagazzinoDelCosto(data.costo);
    if (giaInMagazzino > 0) setMagazzino(testoImporto(baseQuote ? (giaInMagazzino * totale) / baseQuote : giaInMagazzino));
    // Aperta dalla commessa: la fattura arriva già impostata per lei (lotto 3, vedi aperturaDallaCommessa).
    const apertura = aperturaDallaCommessa(commessaIniziale, data.bolle, salvate, vociFattura(data.righe));
    setApertura(apertura.modo);
    if (apertura.modo === "per_bolla") {
      setScelte(apertura.scelte);
      setVistaBolle(true);
      setPerVoci(true);
    } else if (salvate.length > 0 || righeInMagazzino.length > 0) {
      const giaSalvate = salvate.map((q, i) => ({ chiave: i, order_id: q.order_id, importo: testoImporto(suImponibile && q.importo != null ? q.importo : (totale * q.pct) / 100) }));
      if (apertura.modo === "aggiungi_riga" && commessaIniziale) {
        // Il resto della fattura, tolto quello già sulle altre commesse e a magazzino, va proposto a questa.
        const gia = giaSalvate.reduce((somma, r) => somma + (leggiImporto(r.importo) || 0), 0)
          + (baseQuote ? (giaInMagazzino * totale) / baseQuote : giaInMagazzino);
        giaSalvate.push({ chiave: giaSalvate.length, order_id: commessaIniziale, importo: testoImporto(Math.max(0, Math.round((totale - gia) * 100) / 100)) });
      }
      setRighe(giaSalvate.length ? giaSalvate : [{ chiave: 0, order_id: "", importo: "" }]);
      if (salvate.length === 1 && salvate[0].pct < 99.99) setSoloUnaParte(true);
      if (!(rigaUnica && salvate.length > 1) && !data.soloNoteCollegate && (salvate.some((q) => q.righe?.length) || righeInMagazzino.length > 0)) {
        setPerVoci(true);
        setScelte({
          ...Object.fromEntries(salvate.flatMap((q) => (q.righe ?? []).map((n) => [n, q.order_id]))),
          ...Object.fromEntries(righeInMagazzino.map((n) => [n, DESTINAZIONE_MAGAZZINO])),
        });
      }
    }
  }

  // `leggiImporto` dà NaN per la casella vuota o scritta a metà: senza questo filtro
  // il NaN si propagherebbe negli importi delle commesse e le svuoterebbe.
  const scrittoAMagazzino = leggiImporto(magazzino);
  const magazzinoLordo = Number.isFinite(scrittoAMagazzino) && scrittoAMagazzino > 0 ? scrittoAMagazzino : 0;
  const magazzinoIlleggibile = Number.isNaN(numeroScritto(magazzino));
  // Voce per voce la quota a magazzino è la somma delle voci mandate lì; dividendo per
  // importi è la casella «A magazzino», che si scrive col lordo come tutte le altre.
  const magazzinoNetto = perVoci ? magazzinoDaVoci(voci, scelte) : magazzinoInNetto(magazzinoLordo, totale, baseQuote);
  const lorde: QuotaCommessa[] = righe.map((r) => ({ order_id: r.order_id, importo: leggiImporto(r.importo) }));
  const nette = quoteLordeInNette(lorde, totale, baseQuote, magazzinoLordo);
  const dasalvare = perVoci ? quoteDaVoci(voci, scelte)
    : rigaUnica && nette.length > 1 ? nette.map(q => ({...q, righe:[voci[0].numero]})) : nette;
  const problema = perVoci
    ? problemaRipartizione(dasalvare, baseQuote, magazzinoNetto)
    : problemaRipartizione(lorde, totale, magazzinoLordo);
  const residuo = perVoci
    ? residuoDaAssegnare(dasalvare, baseQuote, magazzinoNetto) * (baseQuote ? totale / baseQuote : 1)
    : residuoDaAssegnare(lorde, totale, magazzinoLordo);
  const mostraImporti = righe.length > 1 || soloUnaParte || magazzinoLordo > 0 || magazzinoIlleggibile;
  // B16: merce mandata a magazzino senza una bolla che la porti. Il costo va dove dici, ma in
  // giacenza non entra niente finché non c'è una bolla confermata: la si crea dalla fattura.
  const vociMerceSenzaBolla = voci.filter((v) => merce.get(v.numero)?.stato === "senza_bolla");
  const magazzinoSenzaBolla = nessunaBolla && vociMerceSenzaBolla.length > 0 && bolleDaRegistrare.length === 0 && (perVoci
    ? vociMerceSenzaBolla.some((v) => scelte[v.numero] === DESTINAZIONE_MAGAZZINO)
    : magazzinoLordo > 0);
  const { canEditOrders, canManagePurchasing, solaLettura } = usePermissions();
  const [creaBollaMagazzino, setCreaBollaMagazzino] = useState(false);
  const [ricezioni, setRicezioni] = useState<{ fattura: string; documenti: { id: string; numero: string }[] }>();
  const documentiPronti = ricezioni?.fattura === fattura.id ? ricezioni.documenti : [];
  const puoPreparare = canManagePurchasing && !solaLettura && !suOrdine && !motivoBlocco && data && !data.condiviso &&
    !data.soloNoteCollegate && nessunaBolla && vociMerceSenzaBolla.length > 0 &&
    bolleDaRegistrare.length === 0 && !documentiPronti.length;
  const occupato = useRef(false);
  // Le quote come sono state aperte: chi chiude senza averle toccate non deve confermare niente.
  const bozza = JSON.stringify([righe.map((r) => [r.order_id, r.importo]), magazzino, perVoci ? scelte : null]);
  const [bozzaIniziale, setBozzaIniziale] = useState<string | null>(null);
  if (letto && bozzaIniziale === null) setBozzaIniziale(bozza);
  const [ordineScelto, segnaOrdine] = useState(false);
  const modificata = ordineScelto || (bozzaIniziale !== null && bozza !== bozzaIniziale);
  useEffect(() => { onModificata?.(modificata); }, [modificata, onModificata]);
  useEffect(() => () => onModificata?.(false), [onModificata]);
  const linkConsegna = (id: string) => `/azienda/ddt/${encodeURIComponent(id)}?conferma=1`;

  // Prepara il documento interno una sola volta. Solo ddt_conferma_consegna movimenta la merce.
  async function preparaRicezione() {
    const { data: esito, error } = await db.rpc("fattura_crea_bolle", { p_fattura: fattura.id });
    if (error) throw error;
    const e = esito as { creati?: { id: string; numero: string }[]; collegati?: { id: string; numero: string }[] } | null;
    const documenti = [...(e?.creati ?? []), ...(e?.collegati ?? [])].filter(d => d.id);
    for (const k of ["ddt-ricezione", "fattura-ddt-riepilogo", "fattura-voci-merce"]) {
      void queryClient.invalidateQueries({ queryKey: [k] });
    }
    if (!documenti.length) throw new Error(t("Verifica i documenti collegati prima di riprovare."));
    return documenti;
  }

  async function ricevi() {
    if (occupato.current || !puoPreparare) return;
    occupato.current = true;
    setSalvataggio(true);
    try {
      setRicezioni({ fattura: fattura.id, documenti: await preparaRicezione() });
    } catch (e) {
      toast.error(t("Ricezione da verificare"), { description: messaggioErrore(e) });
    } finally {
      occupato.current = false;
      setSalvataggio(false);
    }
  }

  // Di quale operazione fa parte ogni commessa scelta: per proporre di spostare il costo su tutta l'operazione.
  const scelteIds = righe.map((r) => r.order_id).filter(Boolean).sort();
  const { data: gerarchia = [] } = useQuery({
    queryKey: ["collega-fattura-gerarchia", companyId, scelteIds.join(",")],
    enabled: generali.length > 0 && scelteIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: o, error } = await db.from("orders").select("id, workflow_kind, commessa_generale_id").in("id", scelteIds).eq("company_id", companyId);
      if (error) throw error;
      return (o ?? []) as Array<{ id: string; workflow_kind: string | null; commessa_generale_id: string | null }>;
    },
  });
  const nomeGenerale = (id: string | null | undefined) => {
    const g = generali.find((x) => x.id === id);
    return g ? [g.order_code, g.description].filter(Boolean).join(" · ") : null;
  };
  const scegliCommessa = (chiave: number, id: string) => setRighe((prima) => prima.map((x) => (x.chiave === chiave ? { ...x, order_id: id } : x)));

  const cambiaImporto = (chiave: number, testo: string) => setRighe((prima) => {
    const dopo = prima.map((x) => (x.chiave === chiave ? { ...x, importo: testo } : x));
    // In due, l'altra prende il resto: non c'è da fare conti.
    if (dopo.length !== 2 || !Number.isFinite(leggiImporto(testo))) return dopo;
    const resto = totale - magazzinoLordo - leggiImporto(testo);
    return dopo.map((x) => (x.chiave === chiave || resto < 0 ? x : { ...x, importo: testoImporto(resto) }));
  });
  const inPercento = (importo: string) => {
    const n = leggiImporto(importo);
    return baseQuote && Number.isFinite(n) ? testoImporto(n * 100 / baseQuote) : "";
  };
  const cambiaPercentuale = (chiave: number, testo: string) => {
    // In due, l'altra prende il resto: quello che c'era scritto lì non vale più.
    setPercentualiScritte((prima) => ({ ...(righe.length > 2 ? prima : {}), [chiave]: testo }));
    const pct = leggiImporto(testo);
    cambiaImporto(chiave, Number.isFinite(pct) && pct >= 0 && pct <= 100 ? testoImporto(baseQuote * pct / 100) : "");
  };
  const lasciaPercentuale = (chiave: number) => setPercentualiScritte(({ [chiave]: testo, ...altre }) =>
    Number.isNaN(numeroScritto(testo ?? "")) ? { ...altre, [chiave]: testo } : altre);
  const aggiungi = () => setRighe((prima) => {
    const chiave = Math.max(...prima.map((x) => x.chiave)) + 1;
    if (prima.length === 1) {
      const daDividere = totale - magazzinoLordo;
      const meta = Math.round((daDividere / 2) * 100) / 100;
      return [{ ...prima[0], importo: testoImporto(meta) }, { chiave, order_id: "", importo: testoImporto(daDividere - meta) }];
    }
    return [...prima, { chiave, order_id: "", importo: residuo > 0 ? testoImporto(residuo) : "" }];
  });
  // «Una parte resta in magazzino» si comporta come «Dividi su un'altra commessa»: se c'è
  // un residuo lo prende, altrimenti si fa spazio dimezzando l'ultima commessa.
  const apriMagazzino = () => {
    if (residuo > 0.009) { setMagazzino(testoImporto(residuo)); return; }
    const ultima = righe[righe.length - 1];
    const suo = leggiImporto(ultima?.importo ?? "");
    if (!Number.isFinite(suo) || suo <= 0) { setMagazzino(testoImporto(totale)); return; }
    const meta = Math.round((suo / 2) * 100) / 100;
    setRighe(righe.map((x) => (x.chiave === ultima.chiave ? { ...x, importo: testoImporto(meta) } : x)));
    setMagazzino(testoImporto(suo - meta));
  };
  const togli = (chiave: number) => setRighe((prima) => {
    const dopo = prima.filter((x) => x.chiave !== chiave);
    return dopo.length === 1 ? [{ ...dopo[0], importo: testoImporto(totale - magazzinoLordo) }] : dopo;
  });

  const salva = async (quote: QuotaCommessa[], inMagazzino = 0) => {
    if (occupato.current) return;
    occupato.current = true;
    setSalvataggio(true);
    try {
      const righeMagazzino = perVoci ? voci.filter((v) => scelte[v.numero] === DESTINAZIONE_MAGAZZINO).map((v) => v.numero) : [];
      const { error } = await db.rpc("fattura_collega_commesse", {
        p_fattura_id: fattura.id, p_quote: quote, p_magazzino: inMagazzino,
        p_magazzino_righe: righeMagazzino.length ? righeMagazzino : null,
      });
      if (error) throw error;
      if (puoPreparare && magazzinoSenzaBolla && creaBollaMagazzino) {
        try {
          const documenti = await preparaRicezione();
          toast.success(t("Ricezione da confermare"), {
            description: t("Controlla quantità e destinazione per ogni riga prima di confermare la consegna."),
            action: <div>{documenti.map(d => <a className="block underline" key={d.id} href={linkConsegna(d.id)}>{t("Verifica consegna")} {d.numero}</a>)}</div>,
          });
        } catch (e) {
          toast.error(t("Costo salvato. Verifica la ricezione dalla fattura."), { description: messaggioErrore(e) });
        }
      }
      if (registraBolle && !documentiPronti.length && bolleDaRegistrare.length > 0) {
        const { data: esito, error: errBolle } = await db.rpc("fattura_crea_bolle", { p_fattura: fattura.id, p_bolle: bolleDaRegistrare });
        if (errBolle) toast.error(t("Bolle non registrate"), { description: errBolle.message });
        else {
          const e = (esito ?? {}) as { create?: number; saltate?: Array<{ motivo: string }> };
          const giaCi = (e.saltate ?? []).filter((x) => x.motivo === "esiste_gia").length;
          if (e.create) toast.success(e.create === 1 ? t("1 bolla registrata dalla fattura") : t("{create} bolle registrate dalla fattura", { create: String(e.create ?? "") }),
            { description: giaCi ? t("{giaCi} c'erano già: collegale dalla fattura.", { giaCi: String(giaCi ?? "") }) : t("L'originale di ogni bolla è da allegare.") });
          for (const k of ["ddt-ricezione", "fattura-ddt-riepilogo", "commessa-fatture-fornitori"]) void queryClient.invalidateQueries({ queryKey: [k] });
        }
      }
      toast.success(
        quote.length === 0 && inMagazzino === 0 ? t("Fattura scollegata dalle commesse")
        : quote.length === 0 ? t("Fattura messa tutta a magazzino")
        : quote.length === 1 && inMagazzino === 0 ? t("Fattura collegata alla commessa")
        : quote.length === 1 ? t("Fattura divisa fra una commessa e il magazzino")
        : inMagazzino > 0 ? t("Fattura divisa su {n} commesse e il magazzino", { n: quote.length })
        : t("Fattura divisa su {n} commesse", { n: quote.length }),
      );
      refreshFinancialQueries(queryClient);
      for (const k of ["fattura-collega-commesse", "fattura-voci-merce", "fatture-ricevute", "fatture-costi-commesse", "fattura-ricevuta-riepilogo", "margin"]) void queryClient.invalidateQueries({ queryKey: [k] });
      onChiudi();
    } catch (e) {
      toast.error(t("Collegamento non salvato"), { description: messaggioErrore(e) });
    } finally {
      occupato.current = false;
      setSalvataggio(false);
    }
  };

  const tonoAvviso: Record<AvvisoMerce["tono"], string> = {
    ok: "text-emerald-700 dark:text-emerald-400",
    attesa: "text-sky-700 dark:text-sky-400",
    attenzione: "text-amber-700 dark:text-amber-400",
    neutro: "text-muted-foreground",
  };
  const avvisoVoce = (numeri: number[], aMagazzino: boolean) => {
    const avvisi = numeri.map((n) => avvisoMerceVoce(merce.get(n), aMagazzino)).filter((a): a is AvvisoMerce => !!a);
    if (!avvisi.length) return null;
    // In una bolla le voci dicono quasi sempre la stessa cosa: una riga per testo.
    const unici = [...new Map(avvisi.map((a) => [t(a.testo, a.valori), a])).entries()];
    return unici.map(([testo, a]) => (
      <p key={testo} className={`flex items-center gap-1 text-xs ${tonoAvviso[a.tono]}`} data-avviso-merce={a.tono}>
        <Package className="h-3 w-3 shrink-0" aria-hidden="true" />{testo}
      </p>
    ));
  };
  const rigaVoce = (v: RigaFatturaXml) => (
                <li key={v.numero} className="space-y-1.5 p-2 text-sm">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0">{v.descrizione}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatCurrency(v.imponibile * (imponibile ? totale / imponibile : 1))}</span>
                  </div>
                  {avvisoVoce([v.numero], scelte[v.numero] === DESTINAZIONE_MAGAZZINO)}
                  {scelte[v.numero] === DESTINAZIONE_MAGAZZINO ? (
                    <div className="flex items-center gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-sm">
                        <Package className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 truncate">{t("Resta a magazzino")}</span>
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="shrink-0"
                        onClick={() => setScelte({ ...scelte, [v.numero]: undefined })}>{t("Scegli una commessa")}</Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <OrderSelectCombobox filtroIniziale="all" generaliSempre companyId={companyId} value={scelte[v.numero]} placeholder={t("Commessa…")} onChange={(id: string) => setScelte({ ...scelte, [v.numero]: id })} />
                      </div>
                      <Button type="button" variant="ghost" size="sm" className="shrink-0" aria-label={t("Manda a magazzino: {descrizione}", { descrizione: v.descrizione ?? "" })}
                        onClick={() => setScelte({ ...scelte, [v.numero]: DESTINAZIONE_MAGAZZINO })}>{t("A magazzino")}</Button>
                    </div>
                  )}
                </li>
  );
  const linkDiscreto = "text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50";
  const importoDaDividere = <><span className="font-medium text-foreground">{formatCurrency(totale)}</span> {data?.soloNoteCollegate ? t("imponibile netto dopo la nota di credito") : suImponibile ? t("imponibile") : t("IVA inclusa")}</>;
  const corpo = (
    <>
        {speseGenerali && !suOrdine && !motivoBlocco && !isLoading && !isError && data && !data.condiviso && !salvate.length && !quotaMagazzinoDelCosto(data.costo) && (
          <div className="space-y-1 rounded-md border p-3 text-sm">
            <Button type="button" variant="outline" disabled={salvataggio || speseGenerali.assegnata} onClick={speseGenerali.scegli}>
              {speseGenerali.sigla} · Spese generali
            </Button>
            <p className="text-xs text-muted-foreground">{speseGenerali.assegnata ? "Già archiviata nelle spese generali. Non serve collegare un cantiere." : "Archivia nel protocollo delle spese generali senza assegnare il costo a un cantiere."}</p>
          </div>
        )}
        {!suOrdine && !motivoBlocco && apertura !== "come_sempre" && (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
            {apertura === "per_bolla"
              ? t("Solo alcune bolle di questa fattura sono della commessa: le righe delle bolle caricate sono già assegnate alla loro commessa, le altre scegli tu. Quello che non assegni resta da collegare.")
              : t("La fattura è già in parte su altre commesse: qui sotto c’è anche questa, col resto da assegnare. Correggi l’importo se è solo una parte.")}
          </p>
        )}
        {suOrdine && ordini?.length ? (
          <CommessaDellOrdine companyId={companyId} fatturaId={fattura.id} ordini={ordini} contabilizzata={!!fattura.companyCostId} puoModificareOrdine={!!canEditOrders && !solaLettura} onFatto={onChiudi} onModificata={segnaOrdine} />
        ) : suOrdine ? (
          <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {t("È su un ordine d’acquisto: la commessa viene da lì. Per sceglierla qui, scollegala prima dall’ordine.")}
          </p>
        ) : motivoBlocco ? (
          <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">{motivoBlocco}</p>
        ) : data?.condiviso ? (
          <p role="status">{t("Il costo contabilizzato raggruppa più fatture. Una ripartizione su questo costo coinvolgerebbe anche gli altri documenti.")}</p>
        ) : isError ? (
          <p role="alert">{t("Impossibile caricare le quote salvate. Riapri il dettaglio per riprovare.")}</p>
        ) : isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
        ) : perVoci ? (
          <div className="space-y-2">
            {perBolla ? (
              <>
                <ul className="divide-y rounded-md border" aria-label={t("Bolle della fattura")}>
                  {gruppi.bolle.map((b) => {
                    const scelteBolla = [...new Set(b.voci.map((n) => scelte[n] ?? ""))];
                    const unica = scelteBolla.length === 1 ? scelteBolla[0] || undefined : undefined;
                    const assegna = (id: string | undefined) => setScelte({ ...scelte, ...Object.fromEntries(b.voci.map((n) => [n, id])) });
                    return (
                      <li key={b.chiave} className="space-y-1.5 p-2 text-sm">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0">
                            <span className="font-medium">DDT {b.numero}</span>
                            <span className="text-muted-foreground">{b.data ? ` · ${b.data.split("-").reverse().join("/")}` : ""} · {t(b.voci.length === 1 ? "{n} voce" : "{n} voci", { n: b.voci.length })}</span>
                            {b.ddtId && b.commessaProposta && unica === b.commessaProposta && <span className="ml-1 text-xs text-emerald-700 dark:text-emerald-400">{t("dalla bolla caricata")}</span>}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">{formatCurrency(b.imponibile * (imponibile ? totale / imponibile : 1))}</span>
                        </div>
                        {scelteBolla.length === 1 && avvisoVoce(b.voci, unica === DESTINAZIONE_MAGAZZINO)}
                        {scelteBolla.length > 1 ? (
                          <p className="text-xs text-muted-foreground">{t("Voci divise su più destinazioni.")} <button type="button" className="underline" onClick={() => assegna(undefined)}>{t("Ricomincia")}</button></p>
                        ) : unica === DESTINAZIONE_MAGAZZINO ? (
                          <div className="flex items-center gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-sm">
                              <Package className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                              <span className="min-w-0 truncate">{t("Resta a magazzino")}</span>
                            </div>
                            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => assegna(undefined)}>{t("Scegli una commessa")}</Button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <OrderSelectCombobox filtroIniziale="all" generaliSempre companyId={companyId} value={unica} placeholder={t("Commessa…")} onChange={(id: string) => assegna(id)} />
                            </div>
                            <Button type="button" variant="ghost" size="sm" className="shrink-0" aria-label={t("Manda a magazzino: DDT {numero}", { numero: b.numero ?? "" })}
                              onClick={() => assegna(DESTINAZIONE_MAGAZZINO)}>{t("A magazzino")}</Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {gruppi.vociSenzaBolla.length > 0 && (
                  <>
                    <p className="pt-1 text-xs text-muted-foreground">{t("Voci senza bolla, o citate da più bolle:")}</p>
                    <ul className="divide-y rounded-md border" aria-label={t("Voci senza bolla")}>
                      {voci.filter((v) => gruppi.vociSenzaBolla.includes(v.numero)).map(rigaVoce)}
                    </ul>
                  </>
                )}
                {!documentiPronti.length && bolleDaRegistrare.length > 0 && (
                  <label className="flex items-start gap-2 rounded-md bg-muted/40 p-2 text-xs">
                    <input type="checkbox" className="mt-0.5" checked={registraBolle} onChange={(e) => setRegistraBolle(e.target.checked)} />
                    <span>{bolleDaRegistrare.length === 1 ? t("Registra anche la bolla mancante sulla commessa scelta, con righe e prezzi della fattura. L’originale si allega dopo.") : t("Registra anche le {n} bolle mancanti sulla commessa scelta, con righe e prezzi della fattura. L’originale si allega dopo.", { n: bolleDaRegistrare.length })}</span>
                  </label>
                )}
                <button type="button" className={linkDiscreto} onClick={() => setVistaBolle(false)}>{t("Voce per voce")}</button>
              </>
            ) : (
              <>
            <ul className="divide-y rounded-md border" aria-label={t("Voci della fattura")}>
              {voci.map(rigaVoce)}
            </ul>
            {gruppi.bolle.length > 0 && <button type="button" className={linkDiscreto} onClick={apriPerBolla}>{t("Bolla per bolla")}</button>}
              </>
            )}
            <button type="button" className={linkDiscreto} onClick={() => setPerVoci(false)}>{t("Torna a dividere per importi")}</button>
          </div>
        ) : (
          <div className="space-y-2">
            {rigaUnica && righe.length > 1 && <p className="text-sm text-muted-foreground">{t("La stessa voce sarà ripartita tra le commesse secondo gli importi indicati.")}</p>}
            {suImponibile && <div className="flex items-center gap-1" role="group" aria-label={t("Unità delle quote")}>
              {(["Importi", "Percentuali"] as const).map((label) => <Button key={label} type="button" size="sm"
                variant={percentuali === (label === "Percentuali") ? "secondary" : "ghost"}
                aria-pressed={percentuali === (label === "Percentuali")} onClick={() => {
                  setPercentuali(label === "Percentuali"); setSoloUnaParte(true); setPercentualiScritte({});
                }}>{t(label)}</Button>)}
            </div>}
            {generali.length > 0 && righe.length === 1 && !righe[0].order_id && (
              <div className="space-y-1.5 rounded-md border bg-muted/30 p-2.5">
                <p className="text-xs font-medium text-muted-foreground">{t("Su tutta l’operazione (costo comune, si divide tra le unità)")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {generali.map((g) => (
                    <Button key={g.id} type="button" variant="outline" size="sm" className="h-auto max-w-full justify-start gap-1.5 py-1 text-left"
                      onClick={() => scegliCommessa(righe[0].chiave, g.id)}>
                      <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{[g.order_code, g.description].filter(Boolean).join(" · ")}</span>
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">{t("Oppure scegli qui sotto una singola commessa o unità.")}</p>
              </div>
            )}
            {righe.map((r, i) => (
              <div key={r.chiave} className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <OrderSelectCombobox filtroIniziale="all" generaliSempre companyId={companyId} value={r.order_id || undefined} placeholder={t("Cerca la commessa…")}
                    esclusi={righe.filter((x) => x.chiave !== r.chiave).map((x) => x.order_id).filter(Boolean)}
                    onChange={(id: string) => scegliCommessa(r.chiave, id)} />
                </div>
                {mostraImporti && (
                  <div className="relative w-28 shrink-0">
                    <span className="pointer-events-none absolute left-2.5 top-5 -translate-y-1/2 text-sm text-muted-foreground">{percentuali ? "%" : "€"}</span>
                    <CampoNumeroIT aria-label={percentuali ? t("Percentuale della commessa {i}", { i: i + 1 }) : t("Importo della commessa {i}", { i: i + 1 })} className="pl-6 text-right"
                      testo={percentuali ? percentualiScritte[r.chiave] ?? inPercento(r.importo) : r.importo}
                      onTesto={(testo) => (percentuali ? cambiaPercentuale : cambiaImporto)(r.chiave, testo)}
                      onBlur={() => lasciaPercentuale(r.chiave)} />
                  </div>
                )}
                {righe.length > 1 && (
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={t("Togli la commessa {i}", { i: i + 1 })} onClick={() => togli(r.chiave)}><X className="h-4 w-4" /></Button>
                )}
              </div>
              {(() => {
                const o = gerarchia.find((x) => x.id === r.order_id);
                if (!o) return null;
                if (o.workflow_kind === "generale") {
                  return <p className="text-xs text-muted-foreground">{t("Costo comune di tutta l’operazione: il piano lo divide tra le unità (millesimi, m² o importo).")}</p>;
                }
                const g = o.commessa_generale_id && !righe.some((x) => x.order_id === o.commessa_generale_id) ? nomeGenerale(o.commessa_generale_id) : null;
                return g ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Fa parte di {gruppo}.", { gruppo: g })}{" "}
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => scegliCommessa(r.chiave, o.commessa_generale_id!)}>
                      {t("Mettila su tutta l’operazione")}
                    </button>
                  </p>
                ) : null;
              })()}
              </div>
            ))}
            {magazzino !== "" && (
              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm">
                  <Package className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 truncate">{t("A magazzino")}</span>
                </div>
                <div className="relative w-28 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-5 -translate-y-1/2 text-sm text-muted-foreground">€</span>
                  <CampoNumeroIT aria-label={t("Importo che resta a magazzino")} className="pl-6 text-right" testo={magazzino} onTesto={setMagazzino} />
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={t("Togli la quota a magazzino")} onClick={() => setMagazzino("")}><X className="h-4 w-4" /></Button>
              </div>
            )}
            {magazzino !== "" && (
              <p className="text-xs text-muted-foreground">
                {t("Non è costo di nessuna commessa: lo diventa quando la merce esce dal magazzino, col suo costo medio.")}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
              <button type="button" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline" onClick={aggiungi}>
                <Plus className="h-4 w-4" />{t("Dividi su un’altra commessa")}
              </button>
              {magazzino === "" && (
                <button type="button" className={linkDiscreto} onClick={apriMagazzino}>
                  {t("Una parte resta in magazzino")}
                </button>
              )}
              {!data?.soloNoteCollegate && gruppi.bolle.length > 0 && <button type="button" className={linkDiscreto} onClick={apriPerBolla}>{t("Bolla per bolla ({n})", { n: gruppi.bolle.length })}</button>}
              {!data?.soloNoteCollegate && voci.length > 1 && <button type="button" className={linkDiscreto} onClick={() => { setVistaBolle(false); setPerVoci(true); }}>{t("Voce per voce")}</button>}
              {righe.length === 1 && !soloUnaParte && <button type="button" className={linkDiscreto} onClick={() => setSoloUnaParte(true)}>{t("Solo una parte")}</button>}
            </div>
          </div>
        )}
        {!suOrdine && !motivoBlocco && !isLoading && Math.abs(residuo) > 0.009 && (perVoci || mostraImporti) && (
          <p className={residuo < 0 ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {residuo > 0
              ? (magazzinoNetto > 0 ? t("Restano {valore} fuori dalle commesse e dal magazzino: vanno nelle spese generali.", { valore: formatCurrency(residuo) }) : t("Restano {valore} fuori dalle commesse: vanno nelle spese generali.", { valore: formatCurrency(residuo) }))
              : t("Hai assegnato {valore} di troppo.", { valore: formatCurrency(-residuo) })}
          </p>
        )}
        {documentiPronti.length > 0 && <div role="status" className="space-y-2 rounded-md border p-3 text-sm">
          <p>{t("Verifica le quantità ricevute e scegli magazzino o cantiere. La giacenza cambia solo alla conferma.")}</p>
          {documentiPronti.map(d => <a key={d.id} href={linkConsegna(d.id)} target="_blank" rel="noopener noreferrer"
            className="block font-medium text-primary underline">{t("Verifica consegna")} {d.numero}</a>)}
        </div>}
        {puoPreparare && !magazzinoSenzaBolla && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
            <Button type="button" variant="outline" disabled={salvataggio} onClick={() => void ricevi()}>{t("Ricevi merce")}</Button>
            <p className="min-w-40 flex-1 text-xs">{t("Prepara la bolla dalle righe della fattura. Potrai verificare la consegna in magazzino o in cantiere. Le quote economiche restano da salvare.")}</p>
          </div>
        )}
        {puoPreparare && magazzinoSenzaBolla && (
          <label className="flex items-start gap-2 rounded-md bg-muted/40 p-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={creaBollaMagazzino} onChange={(e) => setCreaBollaMagazzino(e.target.checked)} />
            <span>{t("Crea anche la bolla dalla fattura. Verifica tutte le righe e le destinazioni prima di confermare la consegna. Senza spunta salvi solo il costo.")}</span>
          </label>
        )}
        {/* Una riga ancora vuota non è un errore: basta che «Salva» aspetti. */}
        {!motivoBlocco && problema && dasalvare.every((q) => q.order_id) && <p role="alert" className="text-sm text-destructive">{problema}</p>}
    </>
  );
  const piede = (
    <>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {onScegliOrdine && <button type="button" className={linkDiscreto} onClick={onScegliOrdine}>{suOrdine ? t("Cambia ordine d’acquisto") : t("Va su un ordine d’acquisto")}</button>}
            {!suOrdine && !motivoBlocco && !data?.condiviso && (salvate.length > 0 || quotaMagazzinoDelCosto(data?.costo) > 0) && <button type="button" className={linkDiscreto} disabled={salvataggio} onClick={() => void salva([], 0)}>{t("Scollega")}</button>}
          </div>
          {!suOrdine && !motivoBlocco && !data?.condiviso && (
            <Button type="button" disabled={salvataggio || isLoading || isError || !!problema || (!perVoci && magazzinoIlleggibile) || residuo < 0 || (dasalvare.length === 0 && magazzinoNetto === 0)} onClick={() => void salva(dasalvare, magazzinoNetto)}>
              {salvataggio && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Salva")}
            </Button>
          )}
    </>
  );
  if (incorporata) {
    return (
      <section aria-label={t("A quale commessa va?")} className="space-y-3 rounded-lg border border-primary/30 bg-muted/20 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-sm font-semibold">{t("A quale commessa va?")}</h4>
            {!suOrdine && !motivoBlocco && <p className="text-xs text-muted-foreground">{importoDaDividere}</p>}
          </div>
          <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 text-xs" disabled={salvataggio} onClick={onChiudi}>{(suOrdine && !ordineScelto) || motivoBlocco ? t("Chiudi") : t("Annulla")}</Button>
        </div>
        {corpo}
        {!suOrdine && !motivoBlocco && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">{piede}</div>}
      </section>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      {/* «conferma» (640 px): questa finestra chiede una cosa sola, la commessa. Di serie il contenitore
          operativo è «spazio», cioè 1.280 px, e la regola del foglio di stile batte `max-w-lg`: su un
          portatile la finestra riempiva lo schermo e «Salva» finiva a destra, fuori vista (19/11/2026).
          «Voce per voce» mostra una riga per voce e resta comodo anche così. */}
      <DialogContent ampiezza="conferma" struttura="scorrevole" className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("A quale commessa va?")}</DialogTitle>
          <DialogDescription>{fattura.fornitore ?? t("Fornitore")} · n. {fattura.numero ?? "—"} · {importoDaDividere}</DialogDescription>
        </DialogHeader>
        {corpo}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          {piede}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
