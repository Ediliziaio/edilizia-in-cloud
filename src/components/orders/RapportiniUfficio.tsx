import { casellaCaricamento } from "@/components/shared/caricamento/areaCaricamento";
import { useQuantitaSottofasi } from "@/hooks/campo/useQuantitaSottofasi";
import { stageCommercialUpload } from "@/lib/commercial/storage";
// src/components/orders/RapportiniUfficio.tsx
import { VociRapportinoUfficio } from "@/components/orders/VociRapportinoUfficio";
import { ArrivoRapportino } from "@/components/orders/ArrivoRapportino";
import { ARRIVI_VUOTI, mezzoStradale } from "@/lib/campo/arrivoRapportino";
import { usePermissions } from "@/hooks/usePermissions";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useCatalogoVociRapportino } from "@/hooks/useCatalogoVociRapportino";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarRange, Camera, FileUp, Loader2, Minus, NotebookPen, Plus, Sparkles, Trash2, Truck, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TipoRapportino } from "./TipoRapportino";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { CampiModulo } from "@/components/campo/CampiModulo";
import { useModuloRapportino } from "@/hooks/useModuliCantiere";
import { campiDelLivello, campiPerContesto } from "../../../supabase/functions/_shared/moduliCantiere";
import { etichettaProdottoCampo, materialeDaTesto, useListinoRapportino } from "@/lib/campo/listinoRapportino";
import { sorgenteAmmessa, unitaDelModulo } from "@/lib/campo/rapportinoMaterials";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useAuth } from "@/contexts/AuthContext";
import { useOrderWorkPhases } from "@/hooks/useOrderWorkPhases";
import { useSottofasi } from "@/hooks/useSottofasi";
import { useMezzi, useMezziDellaCommessa } from "@/hooks/useMezzi";
import { nomeAccesso, useAccessiCommessa } from "@/hooks/useAccessiCommessa";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { refreshRapportinoQueries } from "@/lib/orders/refreshRapportinoQueries";
import { messaggioErrore } from "@/lib/orders/sottofasi";
import { giornoLocale } from "@/lib/orders/cronoprogramma";
import { compressImage } from "@/lib/campo/compressImage";
import { riferimentoFile } from "@/lib/storage/fileRiservati";
import { applicaParti, commessaDeiTrasporti, fasiDelGiorno, senzaViaggiVuoti, voceViaggioNuova, type TipoRapportinoUfficio,
  METEO, caricoRapportini, erroriGiorni, giornoDaLetto, giorniDaPeriodo, giornoVuoto,
  type GiornoUfficio, type PersonaPresenza, type RapportinoLetto, type StatoSottofaseGiorno,
} from "@/lib/campo/rapportiniUfficio";
import type { DatoAvanzata } from "@/components/campo/SottofasiRapportino";
import { TabellaFasiLavorate } from "./TabellaFasiLavorate";
import { OfficeSelect } from "./OfficeSelect";
import { Blocco } from "./BloccoTitolato";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const TIPI_DOCUMENTO_ORIGINE: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12", csv: "text/csv", txt: "text/plain",
};

/** Un file in base64, senza il prefisso «data:…;base64,». */
const inBase64 = (b: Blob) => new Promise<string>((ok, ko) => {
  const fr = new FileReader();
  fr.onload = () => ok(String(fr.result).split(",")[1] ?? "");
  fr.onerror = () => ko(fr.error);
  fr.readAsDataURL(b);
});

/** Un foglio Excel in testo, riga per riga (le celle separate da « | »). */
async function excelInTesto(file: File): Promise<string> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const righe: string[] = [];
  wb.eachSheet((foglio) => {
    righe.push(`# ${foglio.name}`);
    foglio.eachRow((riga) => {
      const celle = (riga.values as unknown[]).slice(1).map((v) => {
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (v && typeof v === "object" && "result" in (v as object)) return String((v as { result: unknown }).result ?? "");
        if (v && typeof v === "object" && "text" in (v as object)) return String((v as { text: unknown }).text ?? "");
        return v == null ? "" : String(v);
      });
      if (celle.some((c) => c.trim())) righe.push(celle.join(" | "));
    });
  });
  return righe.join("\n");
}

/**
 * «Scrivi rapportini» dalla commessa (31/10/2026): l'ufficio scrive il rapportino
 * di uno o più giorni completo come quello del cantiere — cosa si è fatto, fasi
 * con l'avanzamento e le sottofasi, chi ha lavorato e quante ore, mezzi usati,
 * materiali, foto, meteo, note — a nome suo o di chi lavora in cantiere con
 * l'app. Entrano da approvare: all'approvazione le ore di ognuno diventano costo
 * col suo costo orario, come per il capocantiere.
 */
export function RapportiniUfficio({ orderId, className, aperta: apertaFuori, onApertaChange, senzaPulsante = false, giornoIniziale, tipo, nascondiScelta }: {
  orderId: string; className?: string;
  /** Il tipo scelto prima di arrivare qui (la finestra «Scrivi rapportini» lo chiede insieme alla commessa). */
  tipo?: TipoRapportinoUfficio;
  /** La scelta è già stata fatta fuori: non si ripete dentro la finestra. */
  nascondiScelta?: boolean;
  /** Il giorno da cui partire (29/11/2026): dal Giornale dei lavori si scrive il rapportino di QUEL giorno. */
  giornoIniziale?: string;
  /** Aperto da fuori: il menu «Silvio AI» della commessa porta qui per i rapportini dai documenti. */
  aperta?: boolean; onApertaChange?: (v: boolean) => void;
  /** Solo la finestra: i pulsanti stanno nell'elenco dei rapportini (NuoviRapportiniUfficio). */
  senzaPulsante?: boolean;
}) {
  const t = useT();
  const [apertaDentro, setApertaDentro] = useState(false);
  const aperta = apertaFuori ?? apertaDentro;
  const setAperta = (v: boolean) => { setApertaDentro(v); onApertaChange?.(v); };
  return (
    <>
      {!senzaPulsante && (
        <Button variant="ghost" size="sm" className={cn("h-8", className)} onClick={() => setAperta(true)}>
          <NotebookPen className="mr-1.5 h-4 w-4" />{t("Scrivi rapportini")}
        </Button>
      )}
      <FinestraRapportiniUfficio orderId={orderId} aperta={aperta} onApertaChange={setAperta} giornoIniziale={giornoIniziale}
        tipo={tipo} nascondiScelta={nascondiScelta} />
    </>
  );
}

/**
 * I due pulsanti in testa all'elenco dei rapportini della commessa (25/11/2026): si parte già dal tipo giusto,
 * senza cercare «Scrivi rapportini» e poi la scelta dentro.
 */
export function NuoviRapportiniUfficio({ orderId }: { orderId: string }) {
  const t = useT();
  const { canViewCosts } = usePermissions();
  const [tipo, setTipo] = useState<TipoRapportinoUfficio | null>(null);
  return (
    <>
      <Button size="sm" variant="outline" className="h-9" onClick={() => setTipo("trasporti")} disabled={!canViewCosts}
        title={canViewCosts ? undefined : t("Serve il permesso Costi o Acquisti")}>
        <Truck className="mr-1.5 h-4 w-4" />{t("Rapportino trasporti")}
      </Button>
      <Button size="sm" className="h-9" onClick={() => setTipo("lavori")}>
        <Plus className="mr-1.5 h-4 w-4" />{t("Rapportino lavori")}
      </Button>
      <FinestraRapportiniUfficio key={tipo ?? "chiusa"} orderId={orderId} aperta={!!tipo} tipo={tipo ?? undefined}
        onApertaChange={(v) => { if (!v) setTipo(null); }} />
    </>
  );
}

function FinestraRapportiniUfficio({ orderId, aperta, onApertaChange, tipo, giornoIniziale, nascondiScelta }: {
  orderId: string; aperta: boolean; onApertaChange: (v: boolean) => void; tipo?: TipoRapportinoUfficio; giornoIniziale?: string;
  nascondiScelta?: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={aperta} onOpenChange={onApertaChange}>
      {/* Un clic fuori non chiude: si perderebbe tutto quello che si è scritto. Restano la X e «Annulla». */}
      <DialogContent onInteractOutside={(e) => e.preventDefault()}
        className="flex max-h-[96dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1240px,96vw)] md:h-[92dvh] md:max-h-[900px]">
        <DialogHeader className="space-y-0.5 border-b px-4 py-3 pr-14 text-left sm:px-6 sm:pr-14">
          <DialogTitle className="text-lg font-bold text-[color:var(--blu)] dark:text-white">{t("Rapportini dall'ufficio")}</DialogTitle>
          <DialogDescription className="text-xs max-sm:sr-only sm:truncate">{t("Come quelli del cantiere, anche più giorni insieme. Entrano da approvare: all'approvazione le ore di ognuno diventano costo.")}</DialogDescription>
        </DialogHeader>
        {aperta && <Finestra orderId={orderId} tipoIniziale={tipo} giornoIniziale={giornoIniziale} nascondiScelta={nascondiScelta}
          onFatto={() => onApertaChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

const dbx = supabase as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any

function Finestra({ orderId, onFatto, tipoIniziale, giornoIniziale, nascondiScelta }: { orderId: string; onFatto: () => void; tipoIniziale?: TipoRapportinoUfficio; giornoIniziale?: string; nascondiScelta?: boolean }) {
  const tr = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { canViewCosts } = usePermissions();
  // Le parti e i campi che l'azienda usa: l'ufficio vede tutti i campi, anche quelli solo del capo.
  const { schema: moduloCantiere } = useModuloRapportino(orderId);
  const parti = moduloCantiere.blocchi;
  const campiModulo = useMemo(() => campiPerContesto(moduloCantiere, { ruolo: "ufficio", momento: "giornaliero", subappaltatore: false, soloOre: false }), [moduloCantiere]);
  const configMateriali = moduloCantiere.materiali;
  const ammetteLiberi = sorgenteAmmessa(configMateriali, "libero");
  const { data: listino = [] } = useListinoRapportino(companyId, parti.materiali && ammetteLiberi);
  const [testiMateriali, setTestiMateriali] = useState<Record<string, string>>({});
  const materialiDalComputo = sorgenteAmmessa(configMateriali, "computo");
  const campiDiRigaMateriale = useMemo(() => campiDelLivello(campiModulo, "riga_materiale"), [campiModulo]);
  const oggi = giornoLocale(new Date().toISOString());
  const { phases, unassigned, employees } = useOrderWorkPhases(orderId);
  const { perFase: sottofasiDi, isError: erroreFasi, isLoading: caricaFasi, refetch: rileggiFasi } = useSottofasi(orderId);
  // Quantità e unità delle sottofasi, come in cantiere: con un computo si dichiara quanto si è fatto
  // oggi, senza si dice la percentuale (SottofasiRapportino).
  const quantitaSottofasi = useQuantitaSottofasi(companyId, orderId);
  const { data: accessi = [] } = useAccessiCommessa(orderId);
  const mezziQuery = useMezzi();
  const tuttiMezzi = mezziQuery.data ?? [];
  const { data: mezziQui = [] } = useMezziDellaCommessa(orderId);
  const autori = accessi.filter((a) => a.role_type === "employee");

  // Ditte della commessa, come presenza (le ore delle ditte non sono costo orario).
  const ditte = useQuery({
    queryKey: ["rapportini-ufficio-ditte", companyId, orderId],
    enabled: !!companyId,
    queryFn: async (): Promise<PersonaPresenza[]> => {
      const { data, error } = await dbx.from("order_external_teams").select("team:external_teams(name, subappaltatore_id)").eq("order_id", orderId);
      if (error) throw error;
      const visti = new Set<string>();
      return ((data ?? []) as Array<{ team: { name: string; subappaltatore_id: string | null } | null }>)
        .filter((r) => r.team?.subappaltatore_id && !visti.has(r.team.subappaltatore_id) && visti.add(r.team.subappaltatore_id))
        .map((r) => ({ chiave: `s:${r.team!.subappaltatore_id}`, nome: r.team!.name, subappaltatore_id: r.team!.subappaltatore_id! }));
    },
  });
  const articoli = useQuery({
    queryKey: ["rapportini-ufficio-articoli", companyId, orderId],
    enabled: !!companyId && materialiDalComputo,
    queryFn: async () => {
      const { data, error } = await dbx.from("order_items").select("id, name, unita_misura").eq("order_id", orderId).order("name").limit(500);
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; name: string | null; unita_misura: string | null }>)
        .filter((a) => a.name?.trim())
        .map((a) => ({ id: a.id, nome: a.name!.trim(), unita: a.unita_misura }));
    },
  });

  // Prima chi è assegnato a questa commessa, poi tutti gli altri dipendenti.
  const assegnati = useMemo(() => new Set(
    [...phases.flatMap((p) => p.assignments), ...unassigned].map((a) => a.employee_id).filter((x): x is string => !!x),
  ), [phases, unassigned]);
  const persone: PersonaPresenza[] = useMemo(() => [
    ...employees.filter((e) => assegnati.has(e.id)).map((e) => ({ chiave: `e:${e.id}`, nome: e.label, employee_id: e.id })),
    ...(ditte.data ?? []),
    ...employees.filter((e) => !assegnati.has(e.id)).map((e) => ({ chiave: `e:${e.id}`, nome: e.label, employee_id: e.id })),
  ], [employees, assegnati, ditte.data]);
  const idQui = new Set(mezziQui.map((m) => m.mezzo_id));
  const mezzi = [...tuttiMezzi.filter((m) => idQui.has(m.id)), ...tuttiMezzi.filter((m) => !idQui.has(m.id))]
    .map((m) => ({ id: m.id, tipo: m.tipo, nome: `${m.nome}${m.targa ? ` · ${m.targa}` : ""}`, qui: idQui.has(m.id) }));

  // Dal Giornale dei lavori si parte dal giorno che si sta scrivendo, non da oggi (29/11/2026).
  const [giorni, setGiorni] = useState<GiornoUfficio[]>(() => {
    const g = giornoVuoto(oggi, "g0");
    return [giornoIniziale && /^\d{4}-\d{2}-\d{2}$/.test(giornoIniziale) && giornoIniziale <= oggi ? { ...g, data: giornoIniziale } : g];
  });
  // Commessa dei trasporti (24/11/2026): ogni giorno parte con la voce del viaggio, coi prezzi del catalogo.
  const commessa = useQuery({
    queryKey: ["rapportini-ufficio-commessa", orderId],
    queryFn: async () => {
      const { data, error } = await dbx.from("orders").select("order_code, description").eq("id", orderId).maybeSingle();
      if (error) throw error;
      return (data ?? null) as { order_code?: string | null; description: string | null } | null;
    },
  });
  const catalogoVoci = useCatalogoVociRapportino(companyId, canViewCosts);
  // Lavori o trasporti (25/11/2026): si sceglie su ogni commessa; sulle commesse «TRASPORTI…» parte già su trasporti.
  // Il viaggio è una voce del rapportino: serve chi vede i costi (Costi o Acquisti), come per le altre voci.
  const [tipoScelto, setTipoScelto] = useState<TipoRapportinoUfficio | null>(tipoIniziale ?? null);
  const tipo: TipoRapportinoUfficio = tipoScelto ?? (canViewCosts && commessaDeiTrasporti(commessa.data?.description) ? "trasporti" : "lavori");
  const pronto = canViewCosts && commessa.isFetched && (catalogoVoci.isFetched || catalogoVoci.isError);
  const trasporti = pronto && tipo === "trasporti";
  const conViaggio = (g: GiornoUfficio): GiornoUfficio =>
    trasporti && !(g.voci ?? []).some((v) => v.viaggio) ? { ...g, voci: [voceViaggioNuova(crypto.randomUUID(), catalogoVoci.data?.voci ?? []), ...(g.voci ?? [])] } : g;
  // A ogni cambio di tipo: con «trasporti» i giorni senza viaggio lo ricevono, con «lavori» si tolgono i viaggi vuoti.
  const [tipoApplicato, setTipoApplicato] = useState<TipoRapportinoUfficio>("lavori");
  const [tentato, setTentato] = useState(false);
  const [caricando, setCaricando] = useState<string | null>(null);
  if (pronto && tipoApplicato !== tipo) {
    setTipoApplicato(tipo);
    setGiorni((gs) => gs.map(tipo === "trasporti" ? conViaggio : senzaViaggiVuoti));
  }
  const [periodo, setPeriodo] = useState<{ dal: string; al: string; feriali: boolean } | null>(null);
  const [lettura, setLettura] = useState<{ stato: "legge" } | { stato: "letto"; n: number; avvisi: string[] } | null>(null);
  // Il primo giorno ancora vuoto si sostituisce, invece di restare lì in cima.
  const soloVuoto = giorni.length === 1 && !giorni[0].descrizione.trim() && !Object.keys(giorni[0].presenze ?? {}).length && !giorni[0].ore_aggregate?.length;
  const nomiFasi = useMemo(() => new Map(phases.map((p) => [p.id, p.name])), [phases]);
  const giorniDaSalvare = useMemo(() => giorni.map((g) => applicaParti(g, parti)), [giorni, parti]);
  const errori = erroriGiorni(giorniDaSalvare, oggi, campiModulo, nomiFasi, { config: configMateriali, articoli: articoli.data ?? [] });
  // Con più giorni se ne guarda uno alla volta: le linguette in alto dicono quale, e dove manca qualcosa.
  const [scelto, setScelto] = useState<string | null>(null);
  const attivo = giorni.find((g) => g.chiave === scelto)?.chiave ?? giorni[0]?.chiave;
  const conErrori = useMemo(() => new Set(giorniDaSalvare.filter((g) => erroriGiorni([g], oggi, campiModulo, nomiFasi, { config: configMateriali, articoli: articoli.data ?? [] }).length > 0).map((g) => g.chiave)),
    [giorniDaSalvare, oggi, campiModulo, nomiFasi, configMateriali, articoli.data]);
  const oreDi = (g: GiornoUfficio) => Object.values(g.presenze ?? {}).reduce((t, v) => t + (Number(v.replace(",", ".")) || 0), 0)
    + (g.ore_aggregate ?? []).reduce((t, x) => t + (Number(x.persone) * Number(x.ore.replace(",", ".")) || 0), 0);
  const oreInTutto = giorni.reduce((t, g) => t + oreDi(g), 0);
  const lavorazioniInTutto = giorni.reduce((t, g) => t + new Set([...Object.keys(g.sottofasi), ...Object.keys(g.sottofasiAvanzate ?? {})]).size, 0);
  const nomeGiorno = (data: string) => /^\d{4}-\d{2}-\d{2}$/.test(data)
    ? new Date(`${data}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" }) : tr("Giorno");
  const cambia = (chiave: string, patch: Partial<GiornoUfficio>) => setGiorni((gs) => gs.map((g) => (g.chiave === chiave ? { ...g, ...patch } : g)));

  async function caricaDocumentiOrigine(files: File[]) {
    const riferimenti: string[] = [];
    let falliti = 0;
    if (!companyId) return { riferimenti, falliti: files.length };
    const storage = supabase.storage.from("campo-rapportini");
    for (const file of files.slice(0, 5)) {
      const estensione = file.name.split(".").pop()?.toLowerCase() ?? "";
      const contentType = TIPI_DOCUMENTO_ORIGINE[estensione];
      if (!contentType || file.size > 15 * 1024 * 1024) { falliti++; continue; }
      const path = `${companyId}/${orderId}/originale-${crypto.randomUUID()}.${estensione}`;
      const { error } = await storage.upload(path, file, { contentType, upsert: false });
      if (error) falliti++;
      else riferimenti.push(riferimentoFile("campo-rapportini", path));
    }
    return { riferimenti, falliti };
  }

  async function allegaOriginali(g: GiornoUfficio, files: FileList | null) {
    if (!files?.length) return;
    setCaricando(g.chiave);
    try {
      const { riferimenti, falliti } = await caricaDocumentiOrigine(Array.from(files));
      setGiorni(current => current.map(day => day.chiave === g.chiave
        ? { ...day, documenti_origine: [...(day.documenti_origine ?? []), ...riferimenti].slice(0, 5) }
        : day));
      if (falliti) toast.error(tr("Alcuni documenti originali non sono stati caricati."));
    } catch {
      toast.error(tr("Impossibile caricare il documento originale."));
    } finally {
      setCaricando(null);
    }
  }

  const caricaFoto = async (g: GiornoUfficio, files: FileList | null) => {
    if (!files?.length || !companyId) return;
    setCaricando(g.chiave);
    const nuove: string[] = [];
    let falliti = 0;
    for (const file of Array.from(files).slice(0, 10)) {
      if (file.size > 15 * 1024 * 1024) { falliti++; continue; }
      try {
        const blob = (await compressImage(file).catch((): null => null)) ?? file;
        // La stessa cartella delle foto del cantiere: il database accetta solo queste.
        const path = `${companyId}/${orderId}/${crypto.randomUUID()}.jpg`;
        await stageCommercialUpload({companyId:companyId!,bucket:"campo-rapportini",path,sourceType:"order",sourceId:orderId});
        const { error } = await supabase.storage.from("campo-rapportini").upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
        nuove.push(supabase.storage.from("campo-rapportini").getPublicUrl(path).data.publicUrl);
      } catch {
        falliti++;
      }
    }
    setGiorni((gs) => gs.map((x) => (x.chiave === g.chiave ? { ...x, foto: [...(x.foto ?? []), ...nuove] } : x)));
    setCaricando(null);
    if (falliti) toast.error(falliti === 1 ? tr("Una foto non è stata caricata") : tr("{n} foto non caricate", { n: falliti }));
  };

  // Più giorni insieme: lo stesso lavoro dell'ultimo giorno, per ogni giorno del periodo.
  const daPeriodo = periodo ? giorniDaPeriodo(giorni[giorni.length - 1], periodo.dal, periodo.al, oggi, periodo.feriali,
    soloVuoto ? [] : giorni.map((g) => g.data)) : [];
  const creaPeriodo = () => {
    if (!daPeriodo.length) return;
    setGiorni((gs) => (soloVuoto ? daPeriodo : [...gs, ...daPeriodo]).slice(0, 31));
    setPeriodo(null);
    setScelto(daPeriodo[0].chiave);
  };

  // Leggi da documenti: foto e PDF al modello come file, Excel e testo come testo.
  const leggiDocumenti = async (files: FileList | null) => {
    if (!files?.length || !companyId) return;
    setLettura({ stato: "legge" });
    try {
      const allegati: Array<{ base64: string; mime: string; name: string }> = [];
      const testi: string[] = [];
      for (const f of Array.from(files).slice(0, 5)) {
        const nome = f.name.toLowerCase();
        if (/\.(xlsx|xlsm)$/.test(nome)) testi.push(`## ${f.name}\n${await excelInTesto(f)}`);
        else if (/\.(csv|txt)$/.test(nome) || f.type.startsWith("text/")) testi.push(`## ${f.name}\n${await f.text()}`);
        else if (f.type.startsWith("image/")) {
          const blob = (await compressImage(f, 2000, 0.8).catch((): null => null)) ?? f;
          allegati.push({ base64: await inBase64(blob), mime: blob === f ? f.type : "image/jpeg", name: f.name });
        } else allegati.push({ base64: await inBase64(f), mime: f.type || "application/pdf", name: f.name });
      }
      const { data, error } = await supabase.functions.invoke("ai-rapportini-da-documento", {
        body: { order_id: orderId, company_id: companyId, files: allegati, testo: testi.join("\n\n").slice(0, 60_000) },
      });
      if (error) {
        let messaggio = tr("Non sono riuscito a leggere i documenti. Riprova.");
        try {
          const corpo = await (error as { context?: Response }).context?.json?.();
          if (typeof corpo?.error === "string") messaggio = corpo.error;
        } catch { /* messaggio generico */ }
        throw new Error(messaggio);
      }
      const letti = ((data as { rapportini?: RapportinoLetto[] })?.rapportini ?? []);
      const avvisi = ((data as { avvisi?: string[] })?.avvisi ?? []);
      const nuovi = letti.map((r, i) => giornoDaLetto(r, `ai-${Date.now()}-${i}`, ammetteLiberi && parti.materiali));
      const conOrigineDaCollegare = nuovi.filter(g => g.ore_aggregate?.length || Object.keys(g.persone_a_mano ?? {}).length);
      // Con un solo documento la provenienza è univoca. Con più documenti la conferma la fa l'ufficio.
      if (conOrigineDaCollegare.length && files.length === 1) {
        const { riferimenti, falliti } = await caricaDocumentiOrigine(Array.from(files));
        for (const giorno of conOrigineDaCollegare) giorno.documenti_origine = riferimenti;
        if (falliti) avvisi.push(tr("Carica il documento originale delle ore senza nominativi prima di salvare."));
      } else if (conOrigineDaCollegare.length) {
        avvisi.push(tr("Allega il documento originale a ogni rapporto con ore senza nominativi."));
      }
      if (nuovi.length) setGiorni((gs) => (soloVuoto ? nuovi : [...gs, ...nuovi]).slice(0, 31));
      if (nuovi.length) setScelto(nuovi[0].chiave);
      setLettura({ stato: "letto", n: nuovi.length, avvisi });
    } catch (e) {
      setLettura(null);
      toast.error(e instanceof Error ? e.message : tr("Non sono riuscito a leggere i documenti."));
    }
  };

  const idRichieste = useRef(new Map<string, string>());
  const salva = useMutation({
    mutationFn: async () => {
      if ((erroreFasi || caricaFasi || quantitaSottofasi.isError || quantitaSottofasi.isLoading)
          && giorniDaSalvare.some(g => g.fasi.length > 0)) {
        throw new Error(tr("Ricarica le lavorazioni prima di salvare le fasi selezionate."));
      }
      const carico = caricoRapportini(giorniDaSalvare, phases.map((p) => ({ id: p.id, percentuale: p.percentuale })), sottofasiDi,
        { persone, mezzi, materiali: articoli.data ?? [], campi: campiModulo, nomiFasi });
      const { data, error } = await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)(
        "ufficio_crea_rapportini", { p_order_id: orderId, p_rapportini: carico.map((r, i) => {
          const chiave = giorniDaSalvare[i].chiave;
          if (!idRichieste.current.has(chiave)) idRichieste.current.set(chiave, crypto.randomUUID());
          return { ...r, id: idRichieste.current.get(chiave) };
        }) });
      if (error) throw error;
      return Number(data) || 0;
    },
    onSuccess: (n) => {
      refreshWorkQueries(qc, orderId);
      refreshRapportinoQueries(qc, orderId, companyId);
      void qc.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[0] === "string" && queryKey[0].includes("rapportini") });
      toast.success(n === 1 ? tr("Rapportino scritto: è da approvare") : tr("{n} rapportini scritti: sono da approvare", { n }));
      onFatto();
    },
    onError: (e) => toast.error(messaggioErrore(e, tr("Rapportini non salvati. Riprova."))),
  });

  const TITOLO = "text-[13px] font-bold text-[color:var(--blu)] dark:text-white";
  const aggiungiGiorno = () => {
    const chiave = `g${Date.now()}`;
    setGiorni((gs) => [...gs, conViaggio(giornoVuoto(oggi, chiave, gs[gs.length - 1]))]);
    setScelto(chiave);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col max-md:overflow-y-auto">
      <div className="shrink-0 space-y-2 border-b px-4 py-2.5 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
      {!nascondiScelta && <TipoRapportino tipo={tipo} onChange={setTipoScelto} trasporti={canViewCosts} />}
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 max-sm:h-11" aria-expanded={!!periodo}
          onClick={() => setPeriodo(periodo ? null : { dal: giorni[giorni.length - 1].data, al: oggi, feriali: true })}>
          <CalendarRange className="h-4 w-4" />{tr("Più giorni insieme")}
        </Button>
        <label title={tr("Foto di rapportini di carta, fogli presenze, PDF, Excel: fino a 5 file.")}
          className={cn("inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-sm font-medium hover:bg-slate-50 dark:hover:bg-white/10 max-sm:h-11", lettura?.stato === "legge" && "pointer-events-none opacity-60")}>
          {lettura?.stato === "legge" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4 text-orange-800 dark:text-orange-300" />}
          {lettura?.stato === "legge" ? tr("Leggo i documenti…") : tr("Leggi da documenti")}
          <input type="file" multiple className="sr-only" aria-label={tr("Documenti da leggere")}
            accept="image/*,application/pdf,.pdf,.xlsx,.xlsm,.csv,.txt"
            onChange={(e) => { void leggiDocumenti(e.target.files); e.target.value = ""; }} />
        </label>
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 max-sm:h-11" disabled={giorni.length >= 31} onClick={aggiungiGiorno}>
          <Plus className="h-4 w-4" />{tr("Aggiungi un altro giorno")}
        </Button>
      </div>
      {periodo && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
          <label className="grid gap-1 text-xs text-muted-foreground">{tr("Dal")}
            <Input type="date" max={oggi} value={periodo.dal} onChange={(e) => setPeriodo({ ...periodo, dal: e.target.value })} className="h-9 w-40" aria-label={tr("Periodo dal")} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">{tr("Al")}
            <Input type="date" max={oggi} value={periodo.al} onChange={(e) => setPeriodo({ ...periodo, al: e.target.value })} className="h-9 w-40" aria-label={tr("Periodo al")} />
          </label>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={periodo.feriali} onChange={(e) => setPeriodo({ ...periodo, feriali: e.target.checked })} />
            {tr("Senza sabato e domenica")}
          </label>
          <Button type="button" size="sm" className="h-9" disabled={!daPeriodo.length} onClick={creaPeriodo}>
            {daPeriodo.length ? tr(daPeriodo.length === 1 ? "Crea {n} giorno" : "Crea {n} giorni", { n: daPeriodo.length }) : tr("Nessun giorno nel periodo")}
          </Button>
          <p className="w-full text-xs text-muted-foreground">{tr("Ogni giorno prende lo stesso lavoro, le stesse fasi, persone e mezzi dell'ultimo rapportino qui sotto: poi correggi i giorni diversi.")}</p>
        </div>
      )}
      {lettura?.stato === "letto" && (
        <div role="status" className="space-y-1 rounded-lg border p-3 text-sm text-foreground">
          <p className="flex items-center gap-1.5 font-medium"><FileUp className="h-4 w-4" />
            {lettura.n ? tr(lettura.n === 1 ? "Letti {n} rapportino dai documenti: controllali prima di salvare." : "Letti {n} rapportini dai documenti: controllali prima di salvare.", { n: lettura.n }) : tr("Nei documenti non ho trovato rapportini da creare.")}
          </p>
          {lettura.avvisi.length > 0 && <ul className="list-disc pl-5 text-xs">{lettura.avvisi.map((a, i) => <li key={i}>{a}</li>)}</ul>}
        </div>
      )}
      {giorni.length > 1 && (
        <div role="group" aria-label={tr("Giorni")} className="flex gap-1.5 overflow-x-auto pb-1">
          {giorni.map((g) => (
            <button key={g.chiave} type="button" aria-pressed={g.chiave === attivo} onClick={() => setScelto(g.chiave)}
              className={cn("flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium max-sm:h-11",
                g.chiave === attivo ? "border-orange-200 bg-orange-50 font-semibold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white" : "bg-background text-muted-foreground hover:text-foreground")}>
              {nomeGiorno(g.data)}
              {conErrori.has(g.chiave) && <span role="img" aria-label={tr("Da completare")} className="h-1.5 w-1.5 rounded-full bg-orange-500" />}
            </button>
          ))}
        </div>
      )}
      </div>
      {giorni.map((g, i) => {
        const presenze = g.presenze ?? {};
        // Con le fasi scelte, si propone chi lavora su quelle; senza, chi è sulla commessa (31/10/2026).
        const sulleFasi = new Set(phases.filter((p) => g.fasi.includes(p.id)).flatMap((p) => p.assignments).map((a) => a.employee_id).filter((x): x is string => !!x));
        const proposti = persone.filter((p) => p.employee_id && (sulleFasi.size ? sulleFasi.has(p.employee_id) : assegnati.has(p.employee_id)) && !(p.chiave in presenze));
        const oreTotali = Object.values(presenze).reduce((t, v) => t + (Number(v.replace(",", ".")) || 0), 0);
        return (
          <section key={g.chiave} aria-label={tr("Rapportino {n}", { n: i + 1 })}
            className={cn("max-md:shrink-0 md:grid md:min-h-0 md:flex-1 md:grid-cols-[310px_minmax(0,1fr)]", g.chiave !== attivo && "hidden md:hidden")}>
            <aside className="min-w-0 space-y-5 border-b bg-muted/30 p-4 md:overflow-y-auto md:border-b-0 md:border-r md:p-5">
            <div className="space-y-2">
              <div className="flex min-h-7 items-center justify-between gap-2"><h3 className={cn(TITOLO, "min-w-0 truncate")} title={commessa.data?.description ?? undefined}>
                {[commessa.data?.order_code, commessa.data?.description].filter(Boolean).join(" · ") || tr("Quando")}</h3>
              {giorni.length > 1 && (
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-rose-600" aria-label={tr("Togli il rapportino {n}", { n: i + 1 })} onClick={() => setGiorni((gs) => gs.filter((x) => x.chiave !== g.chiave))}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}</div>
              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2">
              <label data-silvio-passo="rapportino-giorno" className="grid gap-1 text-xs text-muted-foreground">{tr("Giorno")}
                <Input type="date" max={oggi} value={g.data} onChange={(e) => cambia(g.chiave, { data: e.target.value })} className="h-9 w-full text-foreground" aria-label={tr("Giorno del rapportino {n}", { n: i + 1 })} />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("Meteo")}
                <OfficeSelect value={g.meteo ?? ""} onValueChange={(v) => cambia(g.chiave, { meteo: v })} label={tr("Meteo, rapportino {n}", { n: i + 1 })}
                  className="h-9 text-foreground"
                  options={[{ value: "", label: "—" }, ...METEO.map((m) => ({ value: m.value, label: tr(m.label) }))]} />
              </label>
              </div>
              <label className="grid gap-1 text-xs text-muted-foreground">{tr("A nome di")}
                <OfficeSelect value={g.autore} onValueChange={(v) => cambia(g.chiave, { autore: v })} label={tr("A nome di, rapportino {n}", { n: i + 1 })}
                  className="h-9 text-foreground"
                  options={[{ value: "", label: tr("Ufficio (chi scrive)") }, ...autori.map((a) => ({ value: a.user_id, label: `${nomeAccesso(a)}${a.is_capocantiere ? ` · ${tr("capocantiere")}` : ""}` }))]} />
              </label>
            </div>

            <div data-silvio-passo="rapportino-persone">
            <Blocco forte titolo={tr("Chi ha lavorato")} destra={oreTotali > 0 ? tr("{n} ore", { n: oreTotali.toLocaleString(intlCampo()) }) : undefined}>
              <RigheConValore
                etichetta={tr("persona")}
                voci={[
                  ...persone.map((p) => ({ id: p.chiave, nome: p.nome, gruppo: p.subappaltatore_id ? tr("Ditte") : p.employee_id && assegnati.has(p.employee_id) ? tr("Su questa commessa") : tr("Altri dipendenti") })),
                  // Chi è stato scritto a mano in questo giorno: la riga lo mostra come gli altri.
                  ...Object.entries(g.persone_a_mano ?? {}).map(([chiave, nome]) => ({ id: chiave, nome, gruppo: tr("Scritti a mano") })),
                ]}
                valori={presenze}
                segnaposto={tr("ore")}
                passo={0.5}
                valoreNuovo="8"
                onCambia={(v) => cambia(g.chiave, {
                  presenze: v,
                  // Chi è stato tolto dalle presenze non resta fra i nomi scritti a mano.
                  persone_a_mano: Object.fromEntries(Object.entries(g.persone_a_mano ?? {}).filter(([k]) => k in v)),
                })}
                // Il nome di chi è stato scritto a mano si corregge dalla riga stessa.
                nomeModificabile={(id) => id in (g.persone_a_mano ?? {})}
                onNome={(id, nome) => cambia(g.chiave, { persone_a_mano: { ...(g.persone_a_mano ?? {}), [id]: nome } })}
                extra={<>
                  {proposti.length > 0 && (
                    <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[13px] max-sm:h-11" onClick={() => cambia(g.chiave, {
                      presenze: { ...presenze, ...Object.fromEntries(proposti.map((p) => [p.chiave, "8"])) },
                    })}>
                      <Users className="h-3.5 w-3.5" />{sulleFasi.size ? tr("Chi lavora sulle fasi scelte") : tr("Tutti quelli della commessa")} ({proposti.length})
                    </Button>
                  )}
                  {/* Chi non è a registro (29/11/2026): interinale, operaio di una ditta, chi passa
                      per un giorno. Ore sì, costo no: non c'è un'anagrafica da cui prenderlo. */}
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[13px] max-sm:h-11" onClick={() => {
                    const chiave = `n:${crypto.randomUUID()}`;
                    cambia(g.chiave, {
                      presenze: { ...presenze, [chiave]: "8" },
                      persone_a_mano: { ...(g.persone_a_mano ?? {}), [chiave]: "" },
                    });
                  }}>
                    <Plus className="h-3.5 w-3.5" />{tr("Scrivi un nome")}
                  </Button>
                </>}
              />
              <div className="space-y-2">
                {(g.ore_aggregate ?? []).map(gruppo => (
                  <div key={gruppo.id} className="flex flex-wrap items-end gap-2 rounded-md border p-2 text-sm">
                    <label className="grid gap-1">{tr("Numero persone senza nominativo")}
                      <Input type="number" min={1} max={60} value={gruppo.persone} onChange={e => cambia(g.chiave, {
                        ore_aggregate: g.ore_aggregate?.map(item => item.id === gruppo.id ? { ...item, persone: e.target.value } : item),
                      })} />
                    </label>
                    <label className="grid gap-1">{tr("Ore per persona")}
                      <Input inputMode="decimal" value={gruppo.ore} onChange={e => cambia(g.chiave, {
                        ore_aggregate: g.ore_aggregate?.map(item => item.id === gruppo.id ? { ...item, ore: e.target.value } : item),
                      })} />
                    </label>
                    <span className="pb-2">{tr("{ore} h da attribuire", { ore: (Number(gruppo.persone) * Number(gruppo.ore.replace(",", ".")) || 0).toLocaleString(intlCampo()) })}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => cambia(g.chiave, { ore_aggregate: g.ore_aggregate?.filter(item => item.id !== gruppo.id) })}>{tr("Rimuovi gruppo")}</Button>
                  </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="-ml-2 h-8 gap-1.5 px-2 text-[13px] text-muted-foreground max-sm:h-11" onClick={() => cambia(g.chiave, {
                  ore_aggregate: [...(g.ore_aggregate ?? []), { id: crypto.randomUUID(), persone: "", ore: "" }],
                })}>{tr("Aggiungi ore senza nominativi")}</Button>
                {!!g.ore_aggregate?.length && <div>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-sm">
                    <FileUp className="h-4 w-4" />{caricando === g.chiave ? tr("Carico…") : tr("Allega documento originale")}
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xlsm,.csv,.txt" multiple className="sr-only"
                      disabled={caricando === g.chiave} onChange={e => { void allegaOriginali(g,e.target.files); e.target.value = ""; }} />
                  </label>
                  {(g.documenti_origine ?? []).map((documento, indice) => (
                    <div className="flex items-center gap-2 text-sm" key={documento}>
                      {tr("Documento originale {n}", { n: indice + 1 })}
                      <Button type="button" variant="ghost" size="sm" onClick={() => cambia(g.chiave, { documenti_origine: g.documenti_origine?.filter(item => item !== documento) })}>{tr("Rimuovi")}</Button>
                    </div>
                  ))}
                </div>}
              </div>
              {Object.keys(g.persone_a_mano ?? {}).length > 0 && (
                <p className="mt-1 text-[11px] text-muted-foreground">{tr("Di chi è scritto a mano si contano le ore, non il costo: non è in anagrafica.")}</p>
              )}
            </Blocco>
            </div>

            {parti.mezzi && <div className="space-y-2">
              <h3 className={TITOLO}>{tr("Mezzi e attrezzature")}</h3>
              <ArrivoRapportino compatto valore={g.arrivo ?? ARRIVI_VUOTI} onChange={arrivo => cambia(g.chiave, { arrivo })}
              mezzi={tuttiMezzi.filter(mezzoStradale)} suggeriti={tuttiMezzi.filter(m =>
                Object.hasOwn(g.mezzi ?? {}, m.id) || (g.data === oggi && idQui.has(m.id))).map(m => m.id)}
              caricamento={mezziQuery.isLoading} errore={mezziQuery.isError}
              riprova={() => void mezziQuery.refetch()} />
              {/* Mezzi e attrezzature sono due elenchi: chi cerca il martello non lo cerca fra i furgoni. */}
              {([["mezzo", tr("Mezzi usati"), tr("mezzo")], ["attrezzatura", tr("Attrezzature"), tr("attrezzatura")]] as const).map(([classe, titolo, nome]) => {
                const suoi = mezzi.filter((m) => (m.tipo === "attrezzatura") === (classe === "attrezzatura"));
                const usati = g.mezzi ?? {};
                const idSuoi = new Set(suoi.map((m) => m.id));
                // Un mezzo tolto dal parco non sta più in elenco: resta fra i mezzi, e resta scritto.
                const mio = (mezzoId: string) => idSuoi.has(mezzoId) || (classe === "mezzo" && !mezzi.some((m) => m.id === mezzoId));
                const valori = Object.fromEntries(Object.entries(usati).filter(([mezzoId]) => mio(mezzoId)));
                const altri = Object.fromEntries(Object.entries(usati).filter(([mezzoId]) => !mio(mezzoId)));
                if (!suoi.length && !Object.keys(valori).length) return null;
                return (
                  <Blocco key={classe} titolo={titolo}>
                    <RigheConValore etichetta={nome} voci={suoi.map((m) => ({ id: m.id, nome: m.nome, gruppo: m.qui ? tr("Su questo cantiere") : tr("Altri del parco") }))}
                      valori={valori} segnaposto={tr("ore")} valoreNuovo="" onCambia={(v) => cambia(g.chiave, { mezzi: { ...altri, ...v } })}
                      extra={suoi.filter((m) => m.qui && !(m.id in usati)).slice(0, 4).map((m) => (
                        <Button key={m.id} type="button" variant="outline" size="sm" className="h-8 min-w-0 max-w-full gap-1.5 px-2.5 text-[13px] max-sm:h-11" onClick={() => cambia(g.chiave, { mezzi: { ...usati, [m.id]: "" } })}>
                          <Plus className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate">{m.nome}</span>
                        </Button>
                      ))} />
                  </Blocco>
                );
              })}
              </div>}
            </aside>

            <div className="min-w-0 space-y-5 p-4 md:overflow-y-auto md:p-5">
            <label className="grid gap-1.5 text-xs text-muted-foreground"><span className={TITOLO}>{tr("Cosa si è fatto")} <span aria-hidden className="text-orange-600">*</span></span>
              <Textarea rows={2} className="min-h-[64px] text-foreground" maxLength={4000} value={g.descrizione} onChange={(e) => cambia(g.chiave, { descrizione: e.target.value })}
                data-silvio-passo="rapportino-lavoro" placeholder={tr("Es. smontaggio manto lato nord, posa guaina")} aria-label={tr("Cosa si è fatto, rapportino {n}", { n: i + 1 })} />
            </label>

            {parti.fasi && phases.length > 0 && (() => {
              // Aggiorna lo stato della SOTTOFASE, dalla versione più recente del giorno: la griglia
              // può chiamare onSpunta e poi onLavorata/onAvanzata per lo stesso clic, e i due
              // aggiornamenti non devono correre sulla stessa chiusura di `g` (altrimenti il secondo
              // cancella il primo).
              const cambiaStato = (sottofaseId: string, valore: StatoSottofaseGiorno | undefined) =>
                setGiorni((gs) => gs.map((x) => {
                  if (x.chiave !== g.chiave) return x;
                  const nuove = { ...x.sottofasi };
                  if (valore) nuove[sottofaseId] = valore; else delete nuove[sottofaseId];
                  return { ...x, sottofasi: nuove };
                }));
              const cambiaAvanzata = (sottofaseId: string, dato: DatoAvanzata | null) =>
                setGiorni((gs) => gs.map((x) => {
                  if (x.chiave !== g.chiave) return x;
                  const { [sottofaseId]: _via, ...resto } = x.sottofasiAvanzate ?? {};
                  return { ...x, sottofasiAvanzate: dato ? { ...resto, [sottofaseId]: dato } : resto };
                }));
              const spunte = Object.entries(g.sottofasi).filter(([, s]) => s === "finita").map(([sid]) => sid);
              const lavorate = Object.entries(g.sottofasi).filter(([, s]) => s === "lavorata").map(([sid]) => sid);
              const tutteLeFasi = phases.map((p) => ({ id: p.id, nome: p.name, percentuale: p.percentuale ?? 0, sottofasi: sottofasiDi.get(p.id) ?? [] }));
              return (
                <Blocco forte titolo={tr("Fasi lavorate")}>
                  {erroreFasi || quantitaSottofasi.isError ? (
                    <div role="alert" className="text-sm text-destructive">
                      {tr("Impossibile leggere le lavorazioni del computo.")}
                      <button type="button" className="ml-2 underline" onClick={() => {
                        if (erroreFasi) void rileggiFasi();
                        if (quantitaSottofasi.isError) void quantitaSottofasi.refetch();
                      }}>{tr("Riprova")}</button>
                    </div>
                  ) : caricaFasi || quantitaSottofasi.isLoading ? <p role="status">{tr("Caricamento lavorazioni…")}</p> :
                  <TabellaFasiLavorate
                    fasi={tutteLeFasi}
                    selezionate={g.fasi}
                    onSeleziona={(id, si) => setGiorni((gs) => gs.map((x) => x.chiave !== g.chiave ? x
                      : { ...x, fasi: si ? [...new Set([...x.fasi, id])] : x.fasi.filter((y) => y !== id) }))}
                    spunte={spunte} onSpunta={(sid, si) => cambiaStato(sid, si ? "finita" : undefined)}
                    lavorate={lavorate} onLavorata={(sid, si) => cambiaStato(sid, si ? "lavorata" : undefined)}
                    quantitaDi={quantitaSottofasi.data} avanzate={g.sottofasiAvanzate ?? {}}
                    onAvanzata={(sid, dato) => cambiaAvanzata(sid, dato)}
                    percentuali={g.percentuali ?? {}}
                    onPercentualeFase={(id, value) => cambia(g.chiave, { percentuali: { ...g.percentuali, [id]: value } })}
                  />}
                </Blocco>
              );
            })()}

            {campiModulo.some((c) => c.livello !== "riga_materiale") && <Blocco forte titolo={tr("Altre informazioni")}>
              <div className="space-y-3">
                <CampiModulo campi={campiModulo.filter((c) => c.livello === "rapportino" || (c.livello === "fase" && (!parti.fasi || g.fasi.length === 0)))} valori={g.campi ?? {}} mostraErrori={tentato}
                  onChange={(k, v) => cambia(g.chiave, { campi: { ...(g.campi ?? {}), [k]: v } })} />
                {campiModulo.some((c) => c.livello === "fase") && parti.fasi && fasiDelGiorno(applicaParti(g, parti), nomiFasi).map((f) => (
                  <div key={f.id} className="space-y-1.5 rounded-md border p-2">
                    <p className="text-xs font-medium">{f.nome}</p>
                    <CampiModulo campi={campiModulo.filter((c) => c.livello === "fase")} phaseId={f.id} valori={g.campi ?? {}} mostraErrori={tentato}
                      onChange={(k, v) => cambia(g.chiave, { campi: { ...(g.campi ?? {}), [k]: v } })} />
                  </div>
                ))}
              </div>
            </Blocco>}

            {parti.materiali && (ammetteLiberi || (materialiDalComputo && (articoli.data?.length ?? 0) > 0)) && (
              <Blocco forte titolo={tr("Materiali usati")}>
                <RigheConValore etichetta={tr("materiale")} voci={[
                  ...(materialiDalComputo ? articoli.data ?? [] : []).map(a => ({ id: a.id, nome: a.nome, coda: a.unita ?? undefined })),
                  ...Object.entries(g.materiali_liberi ?? {}).map(([id, m]) => ({ id, nome: m.nome })),
                ]}
                  valori={g.materiali ?? {}} segnaposto={tr("quantità")} valoreNuovo="1"
                  onCambia={(v) => cambia(g.chiave, { materiali: v,
                    // Una riga togliata porta via anche i suoi campi propri.
                    materiali_liberi: Object.fromEntries(Object.entries(g.materiali_liberi ?? {}).filter(([k]) => k in v)),
                    materiali_campi: Object.fromEntries(Object.entries(g.materiali_campi ?? {}).filter(([k]) => k in v)),
                    materiali_fase: Object.fromEntries(Object.entries(g.materiali_fase ?? {}).filter(([k]) => k in v)) })} />
                {ammetteLiberi && <>
                  <div className="mt-2 flex gap-2">
                    <Input className="h-9 min-w-0 max-sm:h-11" placeholder={tr("Listino o nuovo materiale")} aria-label={tr("Listino o nuovo materiale")}
                      list={"listino-" + g.chiave} value={testiMateriali[g.chiave] ?? ""}
                      onChange={e => setTestiMateriali({ ...testiMateriali, [g.chiave]: e.target.value })} />
                    <datalist id={"listino-" + g.chiave}>{listino.map(p => <option key={p.id} value={etichettaProdottoCampo(p)} />)}</datalist>
                    <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 max-sm:h-11" disabled={!testiMateriali[g.chiave]?.trim()} onClick={() => {
                      const id = "libero_" + crypto.randomUUID();
                      cambia(g.chiave, {
                        materiali: { ...g.materiali, [id]: "1" },
                        materiali_liberi: { ...g.materiali_liberi, [id]: materialeDaTesto(testiMateriali[g.chiave], listino) },
                      });
                      setTestiMateriali({ ...testiMateriali, [g.chiave]: "" });
                    }}>{tr("Aggiungi alla giornata")}</Button>
                  </div>
                  {Object.entries(g.materiali_liberi ?? {}).map(([id, m]) => (
                    <div className="mt-2 grid gap-2 sm:grid-cols-3" key={id}>
                      <span className="truncate text-sm">{m.nome}</span>
                      <UniformSelect aria-label={tr("Unità di {nome}", { nome: m.nome })} value={m.unita}
                        onChange={e => cambia(g.chiave, { materiali_liberi: { ...g.materiali_liberi, [id]: { ...m, unita: e.target.value } } })}>
                        <option value="">{tr("Scegli unità")}</option>
                        {unitaDelModulo(configMateriali, m.unita).map(u => <option key={u} value={u}>{u}</option>)}
                      </UniformSelect>
                      <UniformSelect aria-label={tr("Provenienza di {nome}", { nome: m.nome })} value={m.provenienza ?? ""}
                        onChange={e => cambia(g.chiave, { materiali_liberi: { ...g.materiali_liberi, [id]: { ...m, provenienza: e.target.value } } })}>
                        <option value="">{tr("Origine da verificare")}</option>
                        <option value="acquistato">{tr("Comprato direttamente")}</option>
                        <option value="fornitore">{tr("Consegnato dal fornitore")}</option>
                        <option value="cliente">{tr("Fornito dal cliente")}</option>
                        <option value="magazzino">{tr("Da magazzino")}</option>
                        <option value="cantiere">{tr("Già in cantiere")}</option>
                      </UniformSelect>
                    </div>
                  ))}
                </>}
                {/* La fase di ogni materiale (serve solo con più fasi scelte: con una sola va lì da sé) e i campi
                    propri che l'azienda chiede su ogni riga di materiale: stanno dentro la riga. */}
                {(campiDiRigaMateriale.length > 0 || g.fasi.length > 1) && Object.keys(g.materiali ?? {}).map((id) => (
                  <div key={id} className="mt-2 space-y-1.5 rounded-md border p-2">
                    <p className="text-xs font-medium">{g.materiali_liberi?.[id]?.nome ?? (articoli.data ?? []).find((a) => a.id === id)?.nome ?? tr("Materiale")}</p>
                    {g.fasi.length > 1 && (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">{tr("Fase")}
                        <UniformSelect aria-label={tr("Fase del materiale")} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                          value={g.materiali_fase?.[id] ?? ""}
                          onChange={(e) => cambia(g.chiave, { materiali_fase: { ...(g.materiali_fase ?? {}), [id]: e.target.value } })}>
                          <option value="">{tr("Nessuna fase")}</option>
                          {g.fasi.map((f) => <option key={f} value={f}>{nomiFasi.get(f) ?? tr("Lavorazione")}</option>)}
                        </UniformSelect>
                      </label>
                    )}
                    {campiDiRigaMateriale.length > 0 && <CampiModulo campi={campiDiRigaMateriale} valori={g.materiali_campi?.[id] ?? {}} mostraErrori={tentato}
                      onChange={(k, v) => cambia(g.chiave, { materiali_campi: { ...(g.materiali_campi ?? {}), [id]: { ...(g.materiali_campi?.[id] ?? {}), [k]: v } } })} />}
                  </div>
                ))}
              </Blocco>
            )}

            {canViewCosts && (
              <Blocco forte titolo={tr("Voci e costi")}>
                <VociRapportinoUfficio companyId={companyId} orderId={orderId} giorno={g.data} voci={g.voci ?? []} onCambia={(voci) => setGiorni((p) => p.map((x) => (x.chiave === g.chiave ? { ...x, voci } : x)))} />
              </Blocco>
            )}
            {parti.foto && <Blocco forte titolo={tr("Foto")}>
              <div className="flex flex-wrap items-center gap-2">
                {(g.foto ?? []).map((u) => (
                  <div key={u} className="relative h-16 w-16 overflow-hidden rounded-md border">
                    <img src={u} alt="" className="h-full w-full object-cover" />
                    <button type="button" aria-label={tr("Togli la foto")} onClick={() => cambia(g.chiave, { foto: (g.foto ?? []).filter((x) => x !== u) })}
                      className="absolute right-0.5 top-0.5 rounded-full bg-white/90 p-0.5 text-slate-700"><X className="h-3 w-3" /></button>
                  </div>
                ))}
                <label className={casellaCaricamento(`flex h-16 items-center gap-1.5 px-3 text-xs ${caricando === g.chiave ? "pointer-events-none opacity-60" : ""}`)}>
                  {caricando === g.chiave ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                  {caricando === g.chiave ? tr("Carico…") : tr("Aggiungi foto")}
                  <input type="file" accept="image/*" multiple className="sr-only" aria-label={tr("Foto, rapportino {n}", { n: i + 1 })}
                    onChange={(e) => { void caricaFoto(g, e.target.files); e.target.value = ""; }} />
                </label>
              </div>
            </Blocco>}

            <label className="grid gap-1 text-xs text-muted-foreground">{tr("Note (facoltative)")}
              <Input className="text-foreground" value={g.note} maxLength={4000} onChange={(e) => cambia(g.chiave, { note: e.target.value })} aria-label={tr("Note, rapportino {n}", { n: i + 1 })} />
            </label>
            </div>
          </section>
        );
      })}
      {tentato && errori.length > 0 && <ul role="alert" className="max-h-24 shrink-0 list-disc overflow-y-auto border-t bg-background py-2 pl-10 pr-4 text-xs text-rose-700 dark:text-rose-400 max-md:sticky max-md:bottom-[4.25rem]">{errori.map((e) => <li key={e}>{e}</li>)}</ul>}
      <DialogFooter className="shrink-0 items-center gap-2 border-t bg-background px-4 py-3 max-md:sticky max-md:bottom-0 max-md:z-10 max-sm:flex-row max-sm:justify-end sm:px-6">
        <p className="mr-auto min-w-0 truncate text-[13px] text-muted-foreground max-sm:hidden">
          <span className="font-semibold text-foreground">{`${tr("Totale")}: ${tr("{n} ore", { n: oreInTutto.toLocaleString(intlCampo()) })}`}{lavorazioniInTutto > 0 ? ` · ${lavorazioniInTutto === 1 ? tr("1 lavorazione compilata") : tr("{n} lavorazioni compilate", { n: lavorazioniInTutto })}` : ""}</span>
          {!tentato && errori.length > 0 && <span className="ml-3 font-medium text-orange-700 dark:text-orange-300">{errori[0]}</span>}
        </p>
        <Button variant="ghost" disabled={salva.isPending} onClick={onFatto}>{tr("Annulla")}</Button>
        <Button data-silvio-passo="rapportino-salva" disabled={salva.isPending || !!caricando} onClick={() => {
          setTentato(true);
          if (!errori.length) { salva.mutate(); return; }
          // Si porta davanti il primo giorno in cui manca qualcosa.
          if (!conErrori.has(attivo ?? "")) setScelto(giorni.find((g) => conErrori.has(g.chiave))?.chiave ?? attivo ?? null);
        }}>
          {salva.isPending ? tr("Salvo…") : giorni.length === 1 ? tr("Salva il rapportino") : tr("Salva {n} rapportini", { n: giorni.length })}
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Un elenco di righe «nome + valore»: si aggiunge da una tendina, si scrive il valore, si toglie. */
function RigheConValore({ etichetta, voci, valori, segnaposto, valoreNuovo, onCambia, extra, passo, nomeModificabile, onNome }: {
  etichetta: string;
  voci: Array<{ id: string; nome: string; gruppo?: string; coda?: string }>;
  valori: Record<string, string>;
  segnaposto: string;
  valoreNuovo: string;
  onCambia: (v: Record<string, string>) => void;
  extra?: ReactNode;
  /** Con un passo compaiono − e +: le ore si correggono senza scrivere. */
  passo?: number;
  /** Le righe scritte a mano (29/11/2026): il nome si corregge qui, non si sceglie da una tendina. */
  nomeModificabile?: (id: string) => boolean;
  onNome?: (id: string, nome: string) => void;
}) {
  const t = useT();
  const libere = voci.filter((v) => !(v.id in valori));
  const gruppi = [...new Set(libere.map((v) => v.gruppo ?? ""))];
  const sposta = (id: string, v: string, di: number) => {
    const n = Math.max(0, Math.min(24, (Number(v.replace(",", ".")) || 0) + di));
    onCambia({ ...valori, [id]: String(n).replace(".", ",") });
  };
  const PASSO = "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground hover:text-foreground max-sm:h-11 max-sm:w-11";
  return (
    <div className="space-y-1.5">
      {Object.keys(valori).length > 0 && (
        <ul className="divide-y rounded-lg border bg-background">
          {Object.entries(valori).map(([id, v]) => {
            const voce = voci.find((x) => x.id === id);
            return (
              <li key={id} className="flex min-h-8 items-center gap-1.5 px-2 py-0.5">
                {nomeModificabile?.(id) && onNome
                  ? <Input aria-label={t("Nome di chi ha lavorato")} placeholder={t("Nome e cognome")} className="h-7 min-w-0 flex-1 text-sm"
                      value={voce?.nome ?? ""} onChange={(e) => onNome(id, e.target.value)} />
                  : <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={voce?.nome}>{voce?.nome ?? "—"}</span>}
                {passo && <button type="button" className={PASSO} aria-label={t("{nome}: meno ore", { nome: voce?.nome ?? etichetta })} onClick={() => sposta(id, v, -passo)}><Minus className="h-3.5 w-3.5" /></button>}
                <Input value={v} inputMode="decimal" placeholder={segnaposto} aria-label={`${voce?.nome ?? etichetta}: ${segnaposto}`}
                  onChange={(e) => onCambia({ ...valori, [id]: e.target.value })} className={cn("h-7 text-[13px] tabular-nums max-sm:h-11", passo ? "w-11 px-1 text-center font-semibold" : "w-20 px-2 text-right")} />
                {passo && <button type="button" className={PASSO} aria-label={t("{nome}: più ore", { nome: voce?.nome ?? etichetta })} onClick={() => sposta(id, v, passo)}><Plus className="h-3.5 w-3.5" /></button>}
                {voce?.coda && <span className="w-8 text-xs text-muted-foreground">{voce.coda}</span>}
                <button type="button" aria-label={t("Togli {nome}", { nome: voce?.nome ?? etichetta })} className="text-muted-foreground hover:text-rose-600"
                  onClick={() => { const n = { ...valori }; delete n[id]; onCambia(n); }}><X className="h-4 w-4" /></button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {libere.length > 0 && (
          <OfficeSelect value="" label={t("Aggiungi {cosa}", { cosa: etichetta })} onValueChange={(v) => { if (v) onCambia({ ...valori, [v]: valoreNuovo }); }}
            className="h-8 min-w-[12rem] flex-1 text-muted-foreground"
            placeholder={t("+ Aggiungi {cosa}…", { cosa: etichetta })}
            options={gruppi.flatMap((gr) => gr
              ? libere.filter((v) => v.gruppo === gr).map((v) => ({ value: v.id, label: v.nome, group: gr }))
              : libere.filter((v) => !v.gruppo).map((v) => ({ value: v.id, label: v.nome })))}
          />
        )}
        {extra}
      </div>
    </div>
  );
}
