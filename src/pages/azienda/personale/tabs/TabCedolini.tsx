import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useIsMobile } from "@/hooks/use-mobile";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { bloccaContestoBozza, verificaCollegamentoPaghe } from "@/lib/personale/bozzaPaghe";
import { BusteSospese } from "@/components/personale/BusteSospese";
import { PrimaNotaMese } from "@/components/personale/PrimaNotaMese";
import { useState } from "react";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { HrPager } from "@/components/hr/HrPager";
import { readAllPages } from "@/lib/personale/readAllPages";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { parseDecimalIT } from "@/lib/parseDecimalIT";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { annoCorrente, SelettorePeriodo, type PeriodoPaghe } from "@/components/personale/PeriodoPaghe";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Banknote, Plus, Download, Loader2, FileText, Send, Search, Building2, CheckCircle2, Clock } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { CaricaBustePagaDialog } from "./CaricaBustePagaDialog";
import { F24Consulente } from "./F24Consulente";
import { CassaEdileVersamenti } from "./CassaEdileVersamenti";
import { apriDocumentoPaghe } from "@/lib/paghe/apriDocumentoPaghe";
import { f24SoloArchivio } from "@/lib/paghe/f24Presenti";
import { TIPI_DOCUMENTO, type TipoDocumentoPaghe } from "@/lib/paghe/lettoreBustePaga";
import { PagheWorkspace } from "@/components/personale/PagheWorkspace";
import { payrollAmount,optionalPayrollAmount } from "@/lib/paghe/registri";
import { etichettaMensilita } from "@/lib/paghe/mensilita";
import { usePaymentsAuthorization } from "@/hooks/usePaymentsAuthorization";
import MarkPaidDialog from "@/components/scadenzario/MarkPaidDialog";
import { usePagamentoScadenza, type Scadenza } from "@/hooks/useScadenzario";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Un documento ricavato dal PDF del consulente (hr_paghe_documenti). */
interface DocumentoPaghe {
  dati?:unknown;
  id: string;
  tipo: TipoDocumentoPaghe;
  per_dipendente: boolean;
  cedolino_id: string | null;
  caricamento_id: string | null;
  titolo: string;
  anno: number | null;
  mese: number | null;
  pubblicato_at: string | null;
  visto_at: string | null;
  employee_id?: string | null;
  hr_profilo_id?: string | null;
  nome_letto?: string | null;
  mensilita?: string | null;
}

const dataBreve = (iso: string) => new Date(iso).toLocaleDateString(intlCampo(), { day: "2-digit", month: "2-digit", year: "2-digit" });

const MESI = [
  "Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
  "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre",
];

const STATO_COLORS: Record<string, string> = {
  bozza: "bg-muted text-muted-foreground",
  emesso: "bg-blue-100 text-blue-800",
  pagato: "bg-green-100 text-green-800",
};

const STATO_LABELS: Record<string, string> = {
  bozza: "Bozza",
  emesso: "Da pagare",
  pagato: "Pagato",
};

interface CedolinoForm {
  profilo_id: string;
  employee_id: string;
  employee_name: string;
  mese: string;
  anno: string;
  lordo: string;
  contributi_dipendente: string;
  contributi_datore: string;
  ritenute_irpef: string;
  stato: "bozza" | "emesso" | "pagato";
  note: string;
}

const emptyForm = (): CedolinoForm => ({
  profilo_id: "",
  employee_id: "",
  employee_name: "",
  mese: String(new Date().getMonth() + 1),
  anno: String(new Date().getFullYear()),
  lordo: "",
  contributi_dipendente: "",
  contributi_datore: "",
  ritenute_irpef: "",
  stato: "bozza",
  note: "",
});

function useCedoliniAnno(companyId: string | undefined, filterYear: string, isRestricted: boolean) {
  return useQuery({
    queryKey: ["cedolini", companyId, filterYear],
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase
        .from("cedolini")
        .select("*")
        .eq("company_id", companyId!)
        .eq("anno", parseInt(filterYear))
        .order("mese", { ascending: false }).order("id").range(from, to).abortSignal(signal));
      return data || [];
    },
    enabled: !!companyId && !isRestricted,
  });
}
function useDocumentiAnno(companyId: string | undefined, filterYear: string, isRestricted: boolean) {
  return useQuery({
    queryKey: ["paghe-documenti", companyId, filterYear],
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase
        .from("hr_paghe_documenti" as never)
        .select("id, tipo, per_dipendente, cedolino_id, caricamento_id, titolo, anno, mese, pubblicato_at, visto_at, employee_id, hr_profilo_id, nome_letto, dati, mensilita")
        .eq("company_id", companyId!)
        .eq("anno", parseInt(filterYear))
        .is("sostituito_da", null)
        .order("mese", { ascending: false }).order("id").range(from, to).abortSignal(signal));
      return (data ?? []) as unknown as DocumentoPaghe[];
    },
    enabled: !!companyId && !isRestricted,
  });
}
type PeriodoIniziale = { annoIniziale?: string | null; meseIniziale?: string | null };

export function TabCedolini(periodo: PeriodoIniziale = {}) {
  const t = useT();
  const [view,setView]=useState<'primaNota'|'cedolini'|'versamenti'|'benefit'|'registers'>('cedolini');
  const permissions=usePermissions();
  const { effectiveCompany } = useAuth();
  const [per, setPer] = useState<PeriodoPaghe>(() => ({
    anno: periodo.annoIniziale && /^\d{4}$/.test(periodo.annoIniziale) ? periodo.annoIniziale : annoCorrente(),
    mese: periodo.meseIniziale && /^(?:0?[1-9]|1[0-2])$/.test(periodo.meseIniziale) ? String(Number(periodo.meseIniziale)) : String(new Date().getMonth() + 1),
  }));
  const [ultimoMese, setUltimoMese] = useState(per.mese);
  const riservato = permissions.isLoading || (!permissions.isAdmin && !permissions.canViewBilling);
  const paghe = useCedoliniAnno(effectiveCompany?.id, per.anno, riservato);
  const documenti = useDocumentiAnno(effectiveCompany?.id, per.anno, riservato);
  const conTutti = view === 'cedolini' || view === 'versamenti';
  const cambiaScheda = (key: typeof view) => {
    setView(key);
    if (per.mese === 'tutti' && key !== 'cedolini' && key !== 'versamenti') setPer({ ...per, mese: ultimoMese });
  };
  return <div className="space-y-3">
  <AccantoPagina>
    <VisteElenco label={t("Sezioni paghe")} valore={view} onCambia={cambiaScheda} viste={([['cedolini','Cedolini'],['versamenti','F24 e Cassa Edile'],['primaNota','Prima nota paghe'],['benefit','Benefit e rimborsi'],['registers','TFR e welfare']] as const)
      // Le ultime tre sono del titolare: a chi non lo è non si mostrano spente.
      .filter(([key]) => key === 'cedolini' || key === 'versamenti' || (permissions.isAdmin && !permissions.isLoading))
      .map(([id, nome]) => ({ id, nome: t(nome) }))} />
  </AccantoPagina>
  {!riservato && effectiveCompany?.id && <SelettorePeriodo periodo={per} onChange={p => {
    if (p.mese !== "tutti") setUltimoMese(p.mese);
    setPer(p);
  }} conTutti={conTutti} paghe={paghe.data} documenti={documenti.data} errore={paghe.isError || documenti.isError} />}
  {view==='primaNota' ? (effectiveCompany?.id && permissions.isAdmin && !permissions.isLoading && <PrimaNotaMese key={[effectiveCompany.id,per.anno,per.mese].join("-")} company={effectiveCompany.id} anno={Number(per.anno)} mese={Number(per.mese)} />) : view==='cedolini'?<CedoliniArchivio key={effectiveCompany?.id} anno={per.anno} mese={per.mese} />:view==='versamenti'?<VersamentiPaghe anno={per.anno} mese={per.mese} />:<PagheWorkspace key={view} area={view} month={`${per.anno}-${per.mese.padStart(2,'0')}`}/>}</div>;
}

/** F24 del consulente e Cassa Edile: i versamenti che nascono dalle paghe, in una scheda a parte. */
function VersamentiPaghe({ anno, mese }: PeriodoPaghe) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const ristretto = !permissions.isAdmin && !permissions.canViewBilling;
  const canEdit = !permissions.isLoading && !permissions.solaLettura && !ristretto;
  if (!companyId || ristretto) return null;
  return <div className="space-y-3"><F24Consulente companyId={companyId} anno={anno} mese={mese} puoTogliere={canEdit && permissions.isAdmin} /><CassaEdileVersamenti companyId={companyId} canEdit={canEdit} anno={anno} mese={mese} /></div>;
}

type PuntoMese = "bozza" | "emesso" | "pagato" | "senza";
const PUNTI: { id: PuntoMese; nome: string; fare?: boolean }[] = [
  { id: "senza", nome: "Senza cedolino", fare: true }, { id: "bozza", nome: "In bozza" }, { id: "emesso", nome: "Da pagare", fare: true }, { id: "pagato", nome: "Pagati" },
];

function CedoliniArchivio({ anno: filterYear, mese: filterMese }: PeriodoPaghe) {

  const t = useT();
  const { effectiveCompany,userRoles } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const permissions = usePermissions();

  // Guard finanziario: cedolini contengono lordo/IRPEF/netto — riservati a chi
  // ha accesso ai dati di fatturazione/payroll. Calcolato come FLAG (NON
  // early-return): così TUTTI gli hook sotto girano sempre (Rules of Hooks).
  // La query sensibile è disabilitata per i ristretti + render gated più sotto.
  const isRestricted = !permissions.isAdmin && !permissions.canViewBilling;
  const telefono = useIsMobile(640);
  const canEdit = !permissions.isLoading && !permissions.solaLettura && !isRestricted;
  const [paging, setPaging] = useState({ key: "", page: 0 });
  const [dialogOpen, setDialogOpen] = useState(false);
  const nuovoModulo = () => ({
    ...emptyForm(), anno: filterYear,
    mese: filterMese === "tutti" ? String(new Date().getMonth()+1) : filterMese,
  });
  const [form, setForm] = useState<CedolinoForm>(nuovoModulo);
  const [scartaAperto, setScartaAperto] = useState(false);
  const [pubblicaAperto, setPubblicaAperto] = useState(false);
  function apriModulo() {
    if (form.anno !== filterYear || (filterMese !== "tutti" && form.mese !== filterMese)) {
      const vuoto = { ...emptyForm(), anno: form.anno, mese: form.mese };
      if (JSON.stringify(form) !== JSON.stringify(vuoto)) { setScartaAperto(true); return; }
      setForm(nuovoModulo());
    }
    setDialogOpen(true);
  }
  const [isExporting, setIsExporting] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [printTitle, setPrintTitle] = useState("");
  const [caricaOpen, setCaricaOpen] = useState(false);
  const [cerca, setCerca] = useState("");
  const [puntoScelto, setPunto] = useState<PuntoMese | null>(null);
  // «Senza cedolino» richiede un mese. Nel totale annuale il relativo pulsante è nascosto.
  const punto = filterMese === "tutti" && puntoScelto === "senza" ? null : puntoScelto;

  // I documenti caricati dal consulente nell'anno: il PDF vero di ogni busta,
  // la consegna (pubblicata / aperta) e i documenti che restano all'azienda.
  const { data: documenti = [], isError: documentsError, refetch: retryDocuments } = useDocumentiAnno(companyId,filterYear,isRestricted);
  // I nomi: sulla riga del cedolino può mancare (la lettura del PDF non lo scrive), l'anagrafica no.
  const { data: profiliNomi = [] } = useQuery({
    queryKey: ["paghe-profili-nomi", companyId],
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase.from("hr_profili").select("id,employee_id,nome,cognome,attivo,tipo_contratto,data_assunzione")
        .eq("company_id", companyId!).order("id").range(from, to).abortSignal(signal));
      return (data ?? []) as { id: string; employee_id: string | null; nome: string | null; cognome: string | null; attivo?: boolean | null; tipo_contratto?: string | null; data_assunzione?: string | null }[];
    },
    enabled: !!companyId && !isRestricted,
  });
  const docPerCedolino = new Map(documenti.filter((d) => d.cedolino_id).map((d) => [d.cedolino_id!, d]));
  const pubblicaMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      if (!companyId || !canEdit || !permissions.isAdmin || documentsError || !ids.length) throw new Error();
      const { data, error } = await supabase.rpc("hr_pubblica_selezione_paghe" as never, {
        p_company: companyId, p_anno: Number(filterYear),
        p_mese: filterMese === "tutti" ? null : Number(filterMese), p_documenti: ids,
      } as never);
      if (error || data !== ids.length) throw new Error();
    },
    onSuccess: () => toast.success(t("Documenti pubblicati")),
    onError: () => toast.error(t("Pubblicazione non riuscita. Riprova tra poco.")),
    onSettled: () => {
      for (const queryKey of [["order-labor-cedolini", companyId], ["paghe-documenti", companyId], ["cedolini", companyId], ["my-cedolini"], ["my-documenti-paghe"]]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  const apri = async (documentoId: string) => {
    try { await apriDocumentoPaghe(documentoId); } catch { toast.error(t("Non riesco ad aprire il documento. Riprova tra poco.")); }
  };

  const { data: cedolini = [], isLoading, isError, refetch } = useCedoliniAnno(companyId,filterYear,isRestricted);

  const peopleQuery = useQuery({
    queryKey: ["hr-payroll-people", companyId], enabled: !!companyId && canEdit && dialogOpen,
    queryFn: async ({ signal }) => {
      const data = await readAllPages((from, to) => supabase.from("hr_profili").select("id,employee_id,nome,cognome,matricola,attivo")
        .eq("company_id", companyId!).not("employee_id", "is", null).order("cognome").order("id").range(from, to).abortSignal(signal));
      return data || [];
    },
  });
  const filterKey = JSON.stringify([companyId, filterYear, filterMese, cerca, punto]);
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (value: number) => setPaging({ key: filterKey, page: value });

  const computedNetto = () => {
    // 2026-05-27 (Form UX audit): parseDecimalIT — prima parseFloat
    // su "2.350,00" (lordo CCNL stampato) ritornava 2.35 → netto
    // calcolato sbagliato di migliaia di euro. Critico per HR.
    const lordo = parseDecimalIT(form.lordo);
    const contrib = parseDecimalIT(form.contributi_dipendente);
    const irpef = parseDecimalIT(form.ritenute_irpef);
    return lordo - contrib - irpef;
  };

  const [isFetchingOre, setIsFetchingOre] = useState(false);

  const autoFetchOre = async () => {
    if (!canEdit || isFetchingOre || bloccaContestoBozza(form)) return;
    if (!companyId) {
      toast.error(t("Azienda non disponibile"));
      return;
    }
    if (!form.profilo_id) {
      toast.error(t("Seleziona prima il dipendente"));
      return;
    }
    setIsFetchingOre(true);
    try {
      const mese = parseInt(form.mese);
      const anno = parseInt(form.anno);
      const inizioMese = `${anno}-${String(mese).padStart(2, "0")}-01`;
      // Ultimo giorno del mese SENZA passare da toISOString (UTC): a
      // mezzanotte locale la data UTC è il giorno prima e il 30/31 spariva.
      const ultimoGiorno = new Date(anno, mese, 0).getDate();
      const fineMese = `${anno}-${String(mese).padStart(2, "0")}-${String(ultimoGiorno).padStart(2, "0")}`;

      // Fonte VERA: hr_giornate (consolidate dalle timbrature). La vecchia
      // query interrogava una tabella `presenze` che non è mai esistita nel
      // database: il bottone falliva dal primo giorno.
      const { data: profili, error: profErr } = await supabase
        .from("hr_profili")
        .select("id, nome, cognome, employee_id")
        .eq("company_id", companyId!)
        .eq("id", form.profilo_id);
      if (profErr) { toast.error(t("Errore nel recupero dei profili")); return; }
      const match = profili || [];
      if (match.length === 0) {
        toast.info(t("Nessun profilo HR trovato per \"{employee_name}\"", { employee_name: String(form.employee_name ?? "") }));
        return;
      }
      if (match.length > 1) {
        toast.error(t("Più profili corrispondono a \"{employee_name}\": scrivi nome e cognome completi", { employee_name: String(form.employee_name ?? "") }));
        return;
      }

      const { data, error } = await supabase
        .from("hr_giornate")
        .select("ore_lavorate, ore_straordinario")
        .eq("company_id", companyId!)
        .eq("profilo_id", match[0].id)
        .gte("data", inizioMese)
        .lte("data", fineMese);

      if (error) { toast.error(t("Errore nel recupero delle giornate")); return; }
      if (!data || data.length === 0) {
        toast.info(t("Nessuna giornata registrata per {employee_name} nel {valore} {anno}", { employee_name: String(form.employee_name ?? ""), valore: String(MESI[mese - 1] ?? ""), anno: String(anno ?? "") }));
        return;
      }

      const totalOre = data.reduce((sum: number, p: any) => sum + (Number(p.ore_lavorate) || 0), 0);
      const oreStraordinario = data.reduce((sum: number, p: any) => sum + (Number(p.ore_straordinario) || 0), 0);

      const oreLine = `Ore lavorate ${MESI[mese - 1]} ${anno}: ${totalOre.toFixed(1)} h (di cui ${oreStraordinario.toFixed(1)} h straordinario)`;

      // Fino a qui si recuperavano le ore e si scriveva "inserisci il lordo a
      // mano": il motore CCNL esisteva sul database e non lo chiamava nessuno.
      // Ora lo si chiama. Restituisce lordo, contributi e ritenute, ma anche
      // gli avvisi (timbrature spaiate, dipendente non attivo) e le ipotesi su
      // cui ha calcolato: vanno nelle note, perché un cedolino che non dice su
      // cosa è stato calcolato non è verificabile da nessuno.
      const employeeId = match[0].employee_id;
      verificaCollegamentoPaghe(form.employee_id, employeeId);
      const { data: calcolo, error: calcErr } = await supabase.rpc("cedolino_calcola" as never, {
        p_employee_id: employeeId,
        p_anno: anno,
        p_mese: mese,
      } as never);

      const esito = calcolo as Record<string, unknown> | null;
      if (calcErr || !esito || esito.calcolabile !== true || esito.tipo_risultato !== 'stima_non_validata') {
        const motivo = (esito?.motivo as string | undefined) ?? calcErr?.message;
        setForm((f) => ({ ...f, note: f.note ? `${f.note}\n${oreLine}` : oreLine }));
        toast.warning(t("Recuperate {totalOre} ore, ma il lordo non si può calcolare", { totalOre: totalOre.toFixed(1) }), {
          description: motivo ? t("{motivo}. Inseriscilo a mano.", { motivo: String(motivo ?? "") }) : t("Inserisci il lordo a mano."),
        });
        return;
      }

      const avvisi = (esito.avvisi as Array<{ testo?: string }> | undefined) ?? [];
      const ipotesi = (esito.ipotesi as string[] | undefined) ?? [];
      const righeNote = [
        oreLine,
        `Lordo calcolato: ${Number(esito.lordo ?? 0).toLocaleString("it-IT", { minimumFractionDigits: 2 })} € — netto ${Number(esito.netto ?? 0).toLocaleString("it-IT", { minimumFractionDigits: 2 })} €`,
        ...avvisi.map((a) => `⚠ ${a.testo ?? ""}`).filter((r) => r.length > 2),
        ...(ipotesi.length ? ["Calcolato assumendo:", ...ipotesi.map((i) => `· ${i}`)] : []),
        esito.da_rivedere_da_un_consulente === true
          ? "Da far verificare al consulente del lavoro prima dell'emissione."
          : "",
      ].filter(Boolean);

      setForm((f) => ({
        ...f,
        lordo: String(esito.lordo ?? ""),
        contributi_dipendente: String(esito.contributi_dipendente ?? ""),
        contributi_datore: String(esito.contributi_datore ?? ""),
        // cedolino_calcola restituisce anche l'IRPEF del mese: prima restava
        // fuori e il cedolino salvato aveva IRPEF 0 (netto gonfiato) se nessuno
        // la scriveva a mano.
        ritenute_irpef: String(esito.ritenute_irpef ?? ""),
        note: [f.note, ...righeNote].filter(Boolean).join("\n"),
      }));

      toast.success(
        t("Stima non validata: lordo {valore} €", { valore: Number(esito.lordo ?? 0).toLocaleString(intlCampo(), { minimumFractionDigits: 2 }) }),
        {
          description: avvisi.length
            ? `${avvisi.length} ${avvisi.length === 1 ? "avviso" : "avvisi"} nelle note — controlla prima di salvare.`
            : t("Ipotesi e ore nelle note. Da far verificare al consulente."),
        },
      );
    } catch {
      toast.error(t("Errore nel recupero dei profili"));
    } finally {
      setIsFetchingOre(false);
    }
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("Azienda non disponibile");
      if (!canEdit) throw new Error("Operazione non consentita");
      if (!form.profilo_id) throw new Error("Seleziona il dipendente");
      const lordo = payrollAmount(form.lordo, "Lordo");
      const contributiDipendente = optionalPayrollAmount(form.contributi_dipendente, "Contributi dipendente");
      const contributiDatore = optionalPayrollAmount(form.contributi_datore, "Contributi datore");
      const ritenuteIrpef = optionalPayrollAmount(form.ritenute_irpef, "Ritenute IRPEF");

      if ((contributiDipendente ?? 0) + (ritenuteIrpef ?? 0) > lordo) {
        throw new Error("Contributi dipendente e IRPEF non possono superare il lordo");
      }

      // Il cedolino si aggancia al dipendente VERO, e senza di quello non si
      // scrive. Prima il nome era testo libero e l'aggancio facoltativo: un
      // cedolino senza employee_id non arrivava mai nell'area personale del
      // dipendente (che filtra proprio su employee_id), cioè non serviva a
      // nessuno. Ora l'archivio è uno solo, `hr_cedolini`, dove il legame è
      // obbligatorio: il nome lo prende dall'anagrafica.
      const { data: profiliMatch, error: peopleError } = await supabase
        .from("hr_profili")
        .select("employee_id, nome, cognome")
        .eq("company_id", companyId)
        .not("employee_id", "is", null).eq("id", form.profilo_id);
      if (peopleError) throw peopleError;
      const trovati = profiliMatch || [];
      if (trovati.length === 0) {
        throw new Error(
          `"${form.employee_name.trim()}" non corrisponde a nessun dipendente in anagrafica. `
          + "Scrivi nome e cognome come sono registrati: il cedolino va agganciato a una persona, "
          + "altrimenti non arriva nella sua area personale.",
        );
      }
      if (trovati.length > 1) {
        throw new Error(`Più dipendenti corrispondono a "${form.employee_name.trim()}": scrivi nome e cognome completi.`);
      }
      const employeeId = verificaCollegamentoPaghe(form.employee_id, trovati[0].employee_id);

      const { error } = await supabase.rpc("hr_bozza_paghe" as never, {
        p_company: companyId, p_profilo: form.profilo_id, p_employee: employeeId,
        p_mese: Number(form.mese), p_anno: Number(form.anno), p_lordo: lordo,
        p_dipendente: contributiDipendente, p_datore: contributiDatore,
        p_irpef: ritenuteIrpef, p_note: form.note.trim() || null,
      } as never);
      if (error) throw new Error(t("Verifica il dipendente e i cedolini già presenti nel periodo."));
    },
    onSuccess: () => {
      toast.success(t("Prospetto interno salvato in bozza: non è una busta paga validata"));
      queryClient.invalidateQueries({ queryKey: ["cedolini", companyId] });
      queryClient.invalidateQueries({ queryKey: ["order-labor-cedolini", companyId] });
      setDialogOpen(false);
      setForm(nuovoModulo());
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const [rata, setRata] = useState<Scadenza | null>(null);
  const pagamento = usePagamentoScadenza(companyId, rata ? [rata] : []);
  const pagamenti = usePaymentsAuthorization();
  const puoPagare = canEdit && permissions.canViewScadenzario && pagamenti.spend &&
    (!permissions.studioDelegato || permissions.studioOperativo);
  const updateStatoMutation = useMutation({
    mutationFn: async ({ id, stato, registra }: { id: string; stato: string; registra?: boolean }) => {
      if (!canEdit) throw new Error("Operazione non consentita");
      if (!companyId) throw new Error("Azienda non disponibile");
      const current = cedolini.find(row => row.id === id);
      const doc = docPerCedolino.get(id);
      if (!current || !doc || documentsError || current.documento_id !== doc.id ||
          current.employee_id !== doc.employee_id || doc.tipo !== "cedolino" || !doc.per_dipendente) {
        throw new Error(t("Verifica il dipendente e i cedolini già presenti nel periodo."));
      }
      // «Pagato» con la scadenza ancora aperta lascerebbe aperto anche il debito in contabilità (13.30):
      // il pagamento si registra nello Scadenzario, con data e conto, e il cedolino lo segue da solo.
      if (stato === "pagato") {
        const { data: riga, error } = await supabase.from("hr_cedolini")
          .select("scadenza_id, stato, netto").eq("company_id", companyId).eq("id", id)
          .eq("employee_id", current.employee_id).eq("documento_id", doc.id).maybeSingle();
        if (error || !riga || riga.stato !== current.stato) throw new Error(t("Aggiorna i cedolini e riprova."));
        if (riga.scadenza_id) {
          if (!puoPagare || riga.stato !== "emesso") throw new Error(t("Verifica lo stato e i permessi nello Scadenzario."));
          const { data: scadenza, error: errore } = await supabase.from("scadenze").select("*")
            .eq("company_id", companyId).eq("id", riga.scadenza_id).eq("auto_source", "stipendio_cedolino")
            .in("status", ["da_pagare", "parziale"]).maybeSingle();
          if (errore || !scadenza || scadenza.direction === "entrata" || scadenza.amount !== riga.netto ||
              !(Number(scadenza.amount) > (scadenza.paid_amount ?? 0))) {
            throw new Error(t("Controlla i pagamenti nello scadenzario prima di cambiare lo stato."));
          }
          return { ...scadenza, direction: "uscita", paid_amount: scadenza.paid_amount ?? 0 } as Scadenza;
        }
        if (registra) throw new Error(t("Cedolino senza scadenza individuale. Verifica le impostazioni delle paghe e lo Scadenzario."));
      }
      const { data, error } = await supabase.from("hr_cedolini").update({ stato })
        .eq("company_id", companyId).eq("id", id).eq("stato", current.stato!)
        .eq("documento_id", doc.id).select("id").maybeSingle();
      if (error?.code === "P0001" && /Acconto presente|Storna il pagamento|Scadenza stipendiale/.test(error.message)) {
        throw new Error(t("Controlla i pagamenti nello scadenzario prima di cambiare lo stato."));
      }
      if (error || !data) throw new Error(t("Verifica il dipendente e i cedolini già presenti nel periodo."));
      return null;
    },
    onSuccess: (daPagare) => {
      if (daPagare) setRata(daPagare);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["cedolini", companyId] });
      queryClient.invalidateQueries({ queryKey: ["order-labor-cedolini", companyId] });
      // Il ritorno in bozza ritira anche il PDF.
      queryClient.invalidateQueries({ queryKey: ["paghe-documenti", companyId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleExportPdf = async (cedolino: any) => {
    setIsExporting(true);
    setExportingId(cedolino.id);
    try {
      const { data, error } = await supabase.functions.invoke("generate-cedolino-pdf", {
        body: { cedolino_id: cedolino.id, company_id: companyId },
      });
      if (error) {
        const detail = error.context ? await error.context.json?.().catch((): null => null) : null;
        throw new Error(detail?.error || error.message || "Errore nella generazione del PDF");
      }
      if (!data?.html) throw new Error("Nessun contenuto generato");
      const mese = MESI[(cedolino.mese ?? 1) - 1] ?? "";
      setPrintTitle(`Cedolino ${mese} ${cedolino.anno ?? ""}`);
      setPrintHtml(data.html);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("Errore nell'esportazione"));
    } finally {
      setIsExporting(false);
      setExportingId(null);
    }
  };

  const years = [...new Set([filterYear, ...Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i))])].sort().reverse();
  const testoCerca = cerca.trim().toLowerCase();
  // Una riga per dipendente e mese: importi (se il cedolino è leggibile) e tutti i suoi documenti.
  const perProfilo = new Map(profiliNomi.map(p => [p.id, p]));
  const perDipendente = new Map<string, typeof profiliNomi[number] | null>();
  for (const p of profiliNomi) {
    if (p.employee_id) perDipendente.set(p.employee_id, perDipendente.has(p.employee_id) ? null : p);
  }
  const nomeDi = (employeeId?: string | null, profiloId?: string | null) => {
    const p = profiloId ? perProfilo.get(profiloId) : employeeId ? perDipendente.get(employeeId) : null;
    return p ? `${p.cognome ?? ""} ${p.nome ?? ""}`.trim() : "";
  };
  const chiaveRiga = (persona: string | null, mese: number | null, mensilita?: string | null) => `${persona}|${mese}|${mensilita ?? "ordinaria"}`;
  const mappaRighe = new Map<string, { key: string; nome: string; mese: number | null; anno: number | null; cedolino: any | null; docs: DocumentoPaghe[] }>();
  for (const c of cedolini as any[]) {
    const key = chiaveRiga(c.employee_id, c.mese, c.mensilita);
    mappaRighe.set(key, { key, nome: c.employee_name || nomeDi(c.employee_id) || "—", mese: c.mese, anno: c.anno, cedolino: c, docs: [] });
  }
  const documentiAzienda: DocumentoPaghe[] = [];
  for (const d of documenti) {
    const persona = d.employee_id ?? d.hr_profilo_id;
    if (!persona) { documentiAzienda.push(d); continue; }
    const propria = chiaveRiga(d.employee_id ?? persona, d.mese, d.mensilita);
    // Presenze e altri documenti non hanno mensilità: stanno con lo stipendio, o con l'unica busta del mese.
    const key = mappaRighe.has(propria) || d.tipo === "cedolino" ? propria
      : [...mappaRighe.keys()].find((k) => k.startsWith(`${d.employee_id ?? persona}|${d.mese}|`)) ?? propria;
    const riga = mappaRighe.get(key) ?? { key, nome: nomeDi(d.employee_id, d.hr_profilo_id) || d.nome_letto || "—", mese: d.mese, anno: d.anno, cedolino: null, docs: [] };
    riga.docs.push(d);
    mappaRighe.set(key, riga);
  }
  const righeMese = [...mappaRighe.values()].filter((r) => filterMese === "tutti" || r.mese === Number(filterMese));
  // Chi non ha ancora il cedolino del mese: solo dipendenti attivi, già assunti a fine mese. Chi ha partita IVA fattura.
  const conCedolino = new Set(righeMese.filter((r) => r.cedolino).map((r) => r.cedolino.employee_id));
  const fineMese = filterMese === "tutti" ? "" : new Date(Date.UTC(Number(filterYear), Number(filterMese), 0)).toISOString().slice(0, 10);
  const senzaCedolino = !fineMese || fineMese.slice(0, 7) > new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }).slice(0, 7) ? [] : profiliNomi
    .filter((p) => p.attivo && p.employee_id && !conCedolino.has(p.employee_id) && !["partita_iva", "collaborazione"].includes(p.tipo_contratto ?? "") && (!p.data_assunzione || p.data_assunzione <= fineMese))
    .map((p) => righeMese.find((r) => !r.cedolino && r.key.startsWith(`${p.employee_id}|`))
      ?? { key: `${p.employee_id}|${filterMese}|ordinaria`, nome: `${p.cognome ?? ""} ${p.nome ?? ""}`.trim(), mese: Number(filterMese), anno: Number(filterYear), cedolino: null as any, docs: [] as DocumentoPaghe[] });
  const nelloStato = (stato: string) => righeMese.filter((r) => r.cedolino?.stato === stato).length;
  const conteggi: Record<PuntoMese, number> = { bozza: nelloStato("bozza"), emesso: nelloStato("emesso"), pagato: nelloStato("pagato"), senza: senzaCedolino.length };
  const righePaghe = (punto === "senza" ? senzaCedolino : righeMese)
    .filter((r) => (!punto || punto === "senza" || r.cedolino?.stato === punto) && (!testoCerca || r.nome.toLowerCase().includes(testoCerca)))
    .sort((a, b) => (b.mese ?? 0) - (a.mese ?? 0) || a.nome.localeCompare(b.nome));
  const inizio = Math.min(page, Math.max(0, Math.ceil(righePaghe.length / 20) - 1)) * 20;
  const pagina = righePaghe.slice(inizio, inizio + 20);
  const altri = (d: DocumentoPaghe) => d.tipo !== "cedolino" && d.tipo !== "presenze";
  const mostraAltri = righePaghe.some(r => r.docs.some(altri));
  const selezione = pagina.flatMap(r => r.docs)
    .filter(d => d.per_dipendente && d.hr_profilo_id && !d.pubblicato_at && d.caricamento_id);
  const daPubblicare = selezione.length;
  const aChi = pagina.filter(r => r.docs.some(d => selezione.includes(d))).map(r => r.nome);
  const sospese=documenti.filter(d=>d.tipo==="cedolino"&&!d.cedolino_id&&(filterMese==="tutti"||d.mese===Number(filterMese))).map(d=>({...d,anno:d.anno??Number(filterYear),mese:d.mese??0,employee_id:d.employee_id??null,hr_profilo_id:d.hr_profilo_id??null,cedolino_id:d.cedolino_id,dati:d.dati,nome_letto:d.nome_letto??null}));
  const documentiAziendaVisibili = documentiAzienda.filter((d) => filterMese === "tutti" || d.mese === Number(filterMese));

  // Render gated DOPO tutti gli hook → Rules of Hooks rispettate (i ristretti
  // non vedono i dati e la query sensibile sopra è già disabilitata per loro).
  if (isRestricted) {
    return (
      <div className="p-6 text-center text-muted-foreground">
        {t("Sezione riservata agli amministratori.")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ComandiPagina
        azioni={daPubblicare > 0 && !isLoading && !isError && canEdit && permissions.isAdmin && !documentsError ? (
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setPubblicaAperto(true)} disabled={pubblicaMutation.isPending}>
            {pubblicaMutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}{t("Pubblica ora")} ({daPubblicare})
          </Button>
        ) : undefined}
        altre={canEdit ? [{ etichetta: t("Nuovo prospetto"), icona: Plus, onSelect: apriModulo }] : undefined}
        // Caricare e pubblicare è del titolare (così le regole del database).
        nuovo={canEdit && permissions.isAdmin ? { etichetta: t("Carica dal consulente"), breve: t("Carica"), onClick: () => setCaricaOpen(true) } : undefined}
      />

      {documentsError && <HrQueryError label={t("Documenti e stato di consegna non disponibili")} onRetry={retryDocuments} />}
      {!isLoading && !isError && (telefono ? <KpiMobili voci={PUNTI.filter((p) => p.id !== "senza" || filterMese !== "tutti").map((p) => ({ label: t(p.nome), valore: conteggi[p.id], attivo: punto === p.id, onClick: () => setPunto(punto === p.id ? null : p.id),
        tono: p.fare && conteggi[p.id] > 0 ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]" }))} />
        : <OperationalSummary label={t("A che punto è il mese")} title={t("Stipendi")} icon={Banknote}>
          {PUNTI.filter((p) => p.id !== "senza" || filterMese !== "tutti").map((p) => <OperationalSummaryMetric key={p.id} label={t(p.nome)} value={conteggi[p.id]} tone={p.fare && conteggi[p.id] > 0 ? "orange" : "blue"}
            active={punto === p.id} onClick={() => setPunto(punto === p.id ? null : p.id)} />)}
        </OperationalSummary>)}
      <BarraElenco label={t("Filtri")}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca dipendente")} aria-label={t("Cerca dipendente")} className="h-8 pl-8 text-xs" />
        </div>
      </BarraElenco>

      {companyId&&!documentsError&&sospese.length>0&&<BusteSospese docs={sospese} company={companyId} edit={canEdit&&permissions.isAdmin&&!userRoles?.includes("super_admin")}/>}
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
        </div>
      ) : isError ? <HrQueryError label={t("Cedolini non disponibili")} onRetry={refetch} /> : righePaghe.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <FileText className="h-10 w-10 text-muted-foreground/40 mx-auto" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              {cedolini.length === 0 && documenti.length === 0 ? t("Nessun cedolino per il {filterYear}", { filterYear: String(filterYear ?? "") }) : t("Nessun cedolino con questi filtri")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-white">
          <Table className="whitespace-nowrap tabular-nums [&_td]:py-1.5 [&_td]:px-2 [&_th]:px-2 [&_th]:h-9 [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
            <TableHeader>
              <TableRow>
                <TableHead className="md:sticky md:left-0 bg-white">{t("Dipendente")}</TableHead>
                {filterMese === "tutti" && <TableHead>{t("Periodo")}</TableHead>}
                <TableHead className="text-right">{t("Lordo")}</TableHead>
                <TableHead className="text-right">{t("Contributi")}</TableHead>
                <TableHead className="text-right">IRPEF</TableHead>
                <TableHead className="text-right">{t("Netto")}</TableHead>
                <TableHead>{t("Busta paga")}</TableHead>
                <TableHead>{t("Presenze")}</TableHead>
                {mostraAltri && <TableHead>{t("Altri documenti")}</TableHead>}
                <TableHead>{t("Consegna")}</TableHead>
                <TableHead>{t("Stato")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagina.map((r) => {
                const c = r.cedolino;
                const doc = (c ? docPerCedolino.get(c.id) : undefined) ?? r.docs.find((d) => d.tipo === "cedolino");
                const importo = (v: number | null | undefined) => (v == null ? <span className="text-muted-foreground">—</span> : formatCurrency(v));
                const documentiRiga = (files: DocumentoPaghe[], prospetto = false) => (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {!files.length && !prospetto && <span className="text-muted-foreground">—</span>}
                      {files.map((d, index) => {
                        const label = t(TIPI_DOCUMENTO[d.tipo]?.label ?? d.tipo);
                        const titolo = [t("Scarica"), label, r.nome, files.length > 1 ? index + 1 : null].filter(Boolean).join(" · ");
                        return (
                          <Button key={d.id} variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => apri(d.id)} disabled={documentsError} title={titolo} aria-label={titolo}>
                            <Download className="h-3 w-3" aria-hidden="true" />{altri(d) ? label : "PDF"}{files.length > 1 && " " + (index + 1)}
                          </Button>
                        );
                      })}
                      {prospetto && c && (
                        <Button variant="ghost" title={t("Prospetto interno · non validato")} aria-label={`${t("Prospetto interno · non validato")} · ${r.nome}`} size="sm" className="h-7 gap-1 px-2 text-xs" onClick={() => handleExportPdf(c)} disabled={isExporting && exportingId === c.id}>
                          {isExporting && exportingId === c.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" aria-hidden="true" />}{t("Prospetto")}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                );
                return (
                  <TableRow key={r.key}>
                    <TableCell className="font-medium bg-white md:sticky md:left-0">{r.nome}{etichettaMensilita(r.key.split("|")[2]) && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">{t(etichettaMensilita(r.key.split("|")[2])!)}</span>}</TableCell>
                    {filterMese === "tutti" && <TableCell className="text-xs text-muted-foreground">{r.mese ? t(MESI[r.mese - 1]) : "—"} {r.anno}</TableCell>}
                    <TableCell className="text-right text-sm">{importo(c?.lordo)}</TableCell>
                    <TableCell className="text-right text-sm">{importo(c?.contributi_dipendente)}</TableCell>
                    <TableCell className="text-right text-sm">{importo(c?.ritenute_irpef)}</TableCell>
                    <TableCell className="text-right font-semibold text-primary">{importo(c?.netto)}</TableCell>
                    {documentiRiga(r.docs.filter(d => d.tipo === "cedolino"), !!c && !doc)}
                    {documentiRiga(r.docs.filter(d => d.tipo === "presenze"))}
                    {mostraAltri && documentiRiga(r.docs.filter(altri))}
                    <TableCell className="text-xs">
                      {!doc ? <span className="text-muted-foreground">—</span>
                        : !doc.pubblicato_at ? <span className="text-slate-600">{t("Non pubblicata")}</span>
                        : doc.visto_at ? <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 className="h-3.5 w-3.5" />{t("Aperta il")} {dataBreve(doc.visto_at)}</span>
                        : <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="h-3.5 w-3.5" />{t("Non ancora aperta")}</span>}
                    </TableCell>
                    <TableCell>
                      {c && (canEdit && !!doc && doc.id === c.documento_id && doc.cedolino_id === c.id && doc.per_dipendente ? (
                        <div className="flex flex-col items-start gap-1">
                        <Select disabled={updateStatoMutation.isPending || documentsError} value={c.stato} onValueChange={(v) => updateStatoMutation.mutate({ id: c.id, stato: v })}>
                          <SelectTrigger className="h-9 text-base md:h-7 md:text-xs w-24 p-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(["bozza", "emesso", "pagato"] as const).map((st) => (
                              <SelectItem key={st} value={st} className="text-xs">{t(STATO_LABELS[st])}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {puoPagare && c.stato === "emesso" && (
                          <Button type="button" className="h-8 px-2 text-xs" variant="outline"
                            disabled={documentsError || updateStatoMutation.isPending || pagamento.isPending}
                            aria-label={t("Registra pagamento per {nome}", { nome: r.nome })}
                            onClick={() => updateStatoMutation.mutate({ id: c.id, stato: "pagato", registra: true })}>
                            {t("Registra pagamento")}
                          </Button>
                        )}
                        </div>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATO_COLORS[c.stato] || "bg-muted text-muted-foreground"}`}>{t(STATO_LABELS[c.stato] || c.stato)}</span>
                      ))}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {pagina.some((r) => r.cedolino && !docPerCedolino.has(r.cedolino.id) && !r.docs.some((d) => d.tipo === "cedolino")) && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">{t("«Prospetto» è un calcolo interno da verificare, non la busta paga del consulente.")}</p>
          )}
        </div>
      )}

      {/* I documenti dell'azienda (riepilogo, F24, Cassa Edile…): una riga sola, non arrivano mai ai dipendenti. */}
      {documentiAziendaVisibili.length > 0 && (
        <div className="flex overflow-x-auto whitespace-nowrap items-center gap-2 rounded-lg border bg-white px-3 py-2">
          <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-medium">{t("Documenti dell'azienda")}</span>
          {documentiAziendaVisibili.map((d) => {
            const solo = d.tipo === "f24" ? f24SoloArchivio(d.dati) : null;
            const perche = !solo ? null : solo.tolto ? [t("Tolto il {data}", { data: dataBreve(solo.tolto.il) }), solo.tolto.nome].filter(Boolean).join(" · ")
              : t("Non è nello Scadenzario: se serve, caricalo di nuovo.");
            return (
              <Button key={d.id} variant="outline" size="sm" className={`h-7 gap-1 px-2 text-xs ${solo ? "text-muted-foreground" : ""}`} onClick={() => apri(d.id)} disabled={documentsError} title={perche ? `${d.titolo} · ${perche}` : d.titolo}>
                <Download className="h-3 w-3" aria-hidden="true" />{t(TIPI_DOCUMENTO[d.tipo]?.label ?? d.tipo)}{d.mese ? ` · ${t(MESI[d.mese - 1])}` : ""}{solo && ` · ${solo.tolto ? t("tolto") : t("non registrato")}`}
              </Button>
            );
          })}
        </div>
      )}

      {!isError && <HrPager total={righePaghe.length} page={page} onPage={setPage} />}
      {puoPagare && rata && rata.company_id === companyId && (
        <MarkPaidDialog scadenza={rata} open isPending={pagamento.isPending}
          onOpenChange={open => { if (!open && !pagamento.isPending) setRata(null); }}
          onConfirm={valori => pagamento.mutate(valori, { onSuccess: () => setRata(null) })} />
      )}
      {companyId && canEdit && <CaricaBustePagaDialog companyId={companyId} open={caricaOpen} onOpenChange={setCaricaOpen} />}

      <AlertDialog open={pubblicaAperto} onOpenChange={setPubblicaAperto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{daPubblicare === 1 ? t("Pubblicare 1 documento?") : t("Pubblicare {n} documenti?", { n: daPubblicare })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Ognuno vedrà i suoi nella propria area personale:")} {[...new Set(aChi)].join(", ")}.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => pubblicaMutation.mutate(selezione.map(d => d.id))}>{t("Pubblica")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={scartaAperto} onOpenChange={setScartaAperto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("C'è un prospetto non salvato")}</AlertDialogTitle>
            <AlertDialogDescription>{t("È di {periodo}. Puoi riprenderlo o cominciarne uno nuovo.", { periodo: `${t(MESI[Number(form.mese) - 1])} ${form.anno}${form.employee_name ? ` · ${form.employee_name}` : ""}` })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setForm(nuovoModulo()); setDialogOpen(true); }}>{t("Comincia da capo")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => setDialogOpen(true)}>{t("Riprendi")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Nuovo prospetto interno · bozza")}</DialogTitle>
            <DialogDescription>{t("Non è una busta paga. Gli importi mancanti restano da verificare; per emissione e consegna carica il PDF originale del consulente.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label>{t("Dipendente *")}</Label>
              <Select disabled={peopleQuery.isLoading || peopleQuery.isError || bloccaContestoBozza(form) || isFetchingOre || createMutation.isPending} value={form.profilo_id} onValueChange={(id) => {
                const person = peopleQuery.data?.find((p) => p.id === id);
                if (person?.employee_id) setForm((p) => ({ ...p, profilo_id: id, employee_id: person.employee_id!, employee_name: `${person.nome} ${person.cognome}` }));
              }}><SelectTrigger aria-label={t("Dipendente del cedolino")}><SelectValue placeholder={t("Seleziona dipendente")} /></SelectTrigger>
                <SelectContent>{(peopleQuery.data || []).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome} {p.cognome} · {p.matricola || p.id.slice(0, 8)}{!p.attivo ? ` ${t("· Storico")}` : ""}</SelectItem>)}</SelectContent>
              </Select>
              {peopleQuery.isError && <HrQueryError label={t("Anagrafica non disponibile")} onRetry={peopleQuery.refetch} />}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("Mese")}</Label>
                <Select disabled={bloccaContestoBozza(form) || isFetchingOre || createMutation.isPending} value={form.mese} onValueChange={(v) => setForm((p) => ({ ...p, mese: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {MESI.map((m, i) => (
                      <SelectItem key={i + 1} value={String(i + 1)}>{t(m)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("Anno")}</Label>
                <Select disabled={bloccaContestoBozza(form) || isFetchingOre || createMutation.isPending} value={form.anno} onValueChange={(v) => setForm((p) => ({ ...p, anno: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {/* Carica ore da timbrature */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full text-xs"
              onClick={autoFetchOre}
              disabled={!canEdit || isFetchingOre || createMutation.isPending || bloccaContestoBozza(form)}
            >
              {isFetchingOre ? (
                <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 mr-2" aria-hidden="true" />
              )}
              {isFetchingOre ? t("Verifica in corso…") : t("Verifica ore e prepara una stima")}
            </Button>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("Lordo (€) *")}</Label>
                <Input disabled={!form.employee_id || isFetchingOre || createMutation.isPending} type="number" min="0" step="0.01" value={form.lordo} onChange={(e) => setForm((p) => ({ ...p, lordo: e.target.value }))} placeholder="0.00" />
              </div>
              <div className="space-y-1">
                <Label>{t("Contributi dip. (€)")}</Label>
                <Input disabled={!form.employee_id || isFetchingOre || createMutation.isPending} type="number" min="0" step="0.01" value={form.contributi_dipendente} onChange={(e) => setForm((p) => ({ ...p, contributi_dipendente: e.target.value }))} placeholder="0.00" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{t("Ritenute IRPEF (€)")}</Label>
                <Input disabled={!form.employee_id || isFetchingOre || createMutation.isPending} type="number" min="0" step="0.01" value={form.ritenute_irpef} onChange={(e) => setForm((p) => ({ ...p, ritenute_irpef: e.target.value }))} placeholder="0.00" />
              </div>
              <div className="space-y-1">
                <Label>{t("Contributi datore (€)")}</Label>
                <Input disabled={!form.employee_id || isFetchingOre || createMutation.isPending} type="number" min="0" step="0.01" value={form.contributi_datore} onChange={(e) => setForm((p) => ({ ...p, contributi_datore: e.target.value }))} placeholder="0.00" />
              </div>
            </div>
            <div className="flex items-center justify-between bg-muted/50 rounded-lg p-3">
              <span className="text-sm font-medium">{t("Risultato aritmetico non validato")}</span>
              <span className="text-primary font-bold">{[form.lordo,form.contributi_dipendente,form.ritenute_irpef].every(v=>v.trim())?formatCurrency(computedNetto()):t("Dati incompleti")}</span>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">{t("Salvataggio solo in bozza. Per emissione e consegna importa il documento originale validato dal consulente. Compila anche gli importi pari a zero: un dato vuoto non è uno zero verificato.")}</p>
            </div>
            {form.note&&<details className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm"><summary className="cursor-pointer font-medium">{t("Ipotesi e avvisi della stima · da verificare")}</summary><p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed">{form.note}</p></details>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>{t("Annulla")}</Button>
            <Button variant="outline" disabled={isFetchingOre || createMutation.isPending} onClick={() => setForm(nuovoModulo())}>{t("Azzera")}</Button>
            <Button onClick={() => createMutation.mutate()} disabled={!canEdit || isFetchingOre || createMutation.isPending}>
              {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Salva prospetto in bozza")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {printHtml && (
        <PrintPreviewModal
          htmlContent={printHtml}
          fileName={printTitle}
          title={printTitle}
          open={!!printHtml}
          onOpenChange={(open) => { if (!open) setPrintHtml(null); }}
        />
      )}
    </div>
  );
}
