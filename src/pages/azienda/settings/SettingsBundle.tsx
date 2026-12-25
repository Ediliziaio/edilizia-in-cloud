/**
 * Preventivatore Verticalizzato Serramentisti — FASE 10.2
 *
 * Gestione bundle/pacchetti chiavi-in-mano con CRUD completo.
 * Ogni bundle = nome + metadati + N voci (famiglia con config | prodotto legacy | tariffa).
 * Per famiglie si può preimpostare vano_label, misure default (L×H), selezioni assi.
 *
 * 10/10/2026: a chi usa la pagina si dice «pacchetto» (non «bundle», «template», «wizard FV»), e le tre
 * voci hanno il nome che hanno nel resto delle impostazioni: «Prodotto del listino» (nel codice family),
 * «Articolo» (product: il vecchio catalogo article_templates), «Manodopera e servizi» (tariff). Il titolo
 * della pagina lo mette il layout (scheda «Kit e pacchetti» del Listino): qui nessun secondo titolo.
 * Nel codice, nelle rotte e nelle tabelle resta «bundle».
 */

import { useId, useMemo, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Plus, Pencil, Trash2, Copy, Package, Box, Wrench, Home, Sparkles, Search, X,
  ArrowDown, ArrowUp, ArrowUpDown,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Card, CardContent,
} from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useVertical } from "@/hooks/useVertical";
import { useFamilies } from "@/hooks/useFamilies";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useKitAuthorization } from "@/hooks/useKitAuthorization";
import { usePermissions } from "@/hooks/usePermissions";
import {
  useBundlesList,
  useUpsertBundle,
  useDeleteBundle,
  useToggleBundleAttivo,
  type Bundle,
  type BundleVoceInput,
  type BundleTipoLavoro,
} from "@/hooks/useBundles";
import type { AxisSelection } from "@/types/articleFamily";
import { unitaTariffa } from "@/lib/listino/costoTariffa";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { SceltaVoce } from "@/components/listino/SceltaVoce";
import { AMBITI_KIT, ambitoKit, etichettaAmbitoKit, type AmbitoKit } from "@/lib/listino/ambitoKit";

type VoceType = "family" | "product" | "tariff";

interface DraftVoce {
  _key: string;
  type: VoceType;
  family_id: string | null;
  prodotto_id: string | null;
  tariffa_id: string | null;
  vano_label: string;
  larghezza_mm: number | null;
  altezza_mm: number | null;
  axis_selections: AxisSelection;
  quantita: number;
  immagine_url: string | null;
}

interface DraftBundle {
  id?: string;
  nome: string;
  descrizione: string;
  sconto_bundle_pct: number;
  attivo: boolean;
  tipo_lavoro: BundleTipoLavoro | null;
  /** Dove si propone il kit (vedi lib/listino/ambitoKit): nel database è la colonna `vertical`. */
  ambito: AmbitoKit;
  // FV (solo vertical fotovoltaico): taglia kit + prezzo offerta fisso + copertina PDF
  fv_kwp: number | null;
  fv_accumulo_kwh: number | null;
  prezzo_offerta: number | null;
  cover_image_url: string | null;
  voci: DraftVoce[];
}

const TIPO_LAVORO_OPTIONS: { value: BundleTipoLavoro; label: string }[] = [
  { value: "sostituzione", label: "Sostituzione" },
  { value: "nuova", label: "Nuova installazione" },
  { value: "ristrutturazione", label: "Ristrutturazione" },
];

/** «nuova» → «Nuova installazione»: nella tabella si legge il nome italiano, non la chiave del database. */
function etichettaTipoLavoro(tipo: BundleTipoLavoro | null): string {
  return TIPO_LAVORO_OPTIONS.find((o) => o.value === tipo)?.label ?? tipo ?? "";
}

/**
 * I tre tipi di voce hanno il nome che hanno nel resto delle impostazioni, non quello interno del codice:
 * family = un prodotto del Listino, product = un articolo del vecchio catalogo (article_templates),
 * tariff = una voce di «Manodopera e servizi».
 */
const TIPI_VOCE: Record<VoceType, { nome: string; scegli: string }> = {
  family: { nome: "Prodotto del listino", scegli: "Scegli il prodotto del listino" },
  product: { nome: "Articolo", scegli: "Scegli l'articolo" },
  tariff: { nome: "Manodopera e servizi", scegli: "Scegli la voce di manodopera o servizi" },
};

// ── Ordine dell'elenco: un clic sull'intestazione ordina, il secondo inverte, il terzo torna all'ordine per nome.
type ChiaveOrdine = "potenza" | "prezzo";
interface Ordine {
  chiave: ChiaveOrdine;
  verso: "asc" | "desc";
}

/** I pacchetti senza il valore (non sono kit fotovoltaici) restano in fondo, in tutti e due i versi. */
function ordinaPacchetti(lista: Bundle[], ordine: Ordine | null): Bundle[] {
  if (!ordine) return lista;
  const { chiave, verso } = ordine;
  const valore = (b: Bundle): number | null => {
    const v = chiave === "potenza" ? b.fv_kwp : b.prezzo_offerta;
    return v == null ? null : Number(v);
  };
  const segno = verso === "asc" ? 1 : -1;
  return [...lista].sort((a, z) => {
    const va = valore(a);
    const vz = valore(z);
    if (va == null && vz == null) return a.nome.localeCompare(z.nome, "it");
    if (va == null) return 1;
    if (vz == null) return -1;
    return va === vz ? a.nome.localeCompare(z.nome, "it") : (va - vz) * segno;
  });
}

function IntestazioneOrdinabile({
  etichetta, chiave, ordine, onOrdina,
}: {
  etichetta: string;
  chiave: ChiaveOrdine;
  ordine: Ordine | null;
  onOrdina: (chiave: ChiaveOrdine) => void;
}) {
  const verso = ordine?.chiave === chiave ? ordine.verso : null;
  const Icona = verso === "asc" ? ArrowUp : verso === "desc" ? ArrowDown : ArrowUpDown;
  const t = useT();
  const suggerimento =
    verso === "asc" ? (chiave === "potenza" ? t("Ordinati dalla più piccola. Tocca per invertire.") : t("Ordinati dal più basso. Tocca per invertire."))
    : verso === "desc" ? (chiave === "potenza" ? t("Ordinati dalla più grande. Tocca per tornare all'ordine per nome.") : t("Ordinati dal più alto. Tocca per tornare all'ordine per nome."))
    : t("Ordina per {campo}", { campo: etichetta.toLowerCase() });
  return (
    <TableHead aria-sort={verso === "asc" ? "ascending" : verso === "desc" ? "descending" : "none"}>
      <button
        type="button"
        onClick={() => onOrdina(chiave)}
        title={suggerimento}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          verso && "font-semibold text-foreground",
        )}
      >
        {etichetta}
        <Icona className={cn("h-3.5 w-3.5", !verso && "opacity-40")} aria-hidden="true" />
      </button>
    </TableHead>
  );
}

/**
 * Le frasi che il client Supabase mette al posto dei messaggi inglesi del database (vedi traduciErrorePostgrest): gli hook
 * dei pacchetti rilanciano `new Error(error.message)`, quindi un permesso negato o un valore non valido arriva qui già in
 * italiano, e `userErrorMessage` (che riconosce l'inglese) non lo riconoscerebbe più e direbbe solo «riprova».
 * Si ricavano dalla libreria, non si riscrivono: così non possono divergere.
 */
const FRASI_DEL_DATABASE = new Set(
  [
    "row-level security", "duplicate key value", "violates foreign key", "null value in column",
    "violates check constraint", "value too long for type", "invalid input syntax", "deadlock detected",
  ].map((messaggio) => userErrorMessage({ message: messaggio }, "")),
);

/**
 * Perché un'azione sui pacchetti non è riuscita, in italiano. Le frasi dell'app (rete, timeout, sessione scaduta, permessi,
 * vincoli) e quelle già tradotte dal client si leggono com'erano; tutto il resto — testi di Postgres o del browser che
 * nessuno ha tradotto — no: si dice `generico`.
 */
function motivoErrore(errore: unknown, generico: string): string {
  const noto = userErrorMessage(errore, "");
  if (noto) return noto;
  const testo = errore instanceof Error ? errore.message : "";
  return FRASI_DEL_DATABASE.has(testo) ? testo : generico;
}

/** «7.900 €»: l'italiano non raggruppa i numeri a quattro cifre da solo, e in tabella servono i punti dei migliaia. */
// `useGrouping: "always"` è dei browser di oggi ma non è ancora nei tipi della libreria di TypeScript usata qui.
const euroOfferta = (n: number) => new Intl.NumberFormat(intlCampo(), {
  style: "currency", currency: "EUR", maximumFractionDigits: 2, useGrouping: "always",
} as unknown as Intl.NumberFormatOptions).format(n);

/** «a_corpo» → «a corpo»: l'unità come si legge, non come sta nel database. */
const unitaLeggibile = (u: string | null | undefined) => (u ? u.replace(/_/g, " ") : null);

type ArticoloPrezzo = { id: string; prezzo_vendita?: number | null; unit_price?: number | null; unit_of_measure: string | null };
type TariffaPrezzo = { id: string; prezzo_vendita?: number | null; unita: string | null };

/**
 * Quanto vale una voce a listino: manodopera dal suo prezzo di vendita, articolo dal suo prezzo; i prodotti su misura
 * non hanno un prezzo finché non hanno le misure, e restano fuori dal totale (lo si dice accanto al totale).
 */
function prezzoDiListino(
  v: { family_id: string | null; prodotto_id: string | null; tariffa_id: string | null },
  articoli: readonly ArticoloPrezzo[],
  tariffe: readonly TariffaPrezzo[],
): { prezzo: number | null; unita: string | null } {
  if (v.family_id) return { prezzo: null, unita: null };
  if (v.prodotto_id) {
    const a = articoli.find((x) => x.id === v.prodotto_id);
    const p = a ? Number(a.prezzo_vendita ?? a.unit_price ?? 0) : 0;
    return { prezzo: p > 0 ? p : null, unita: unitaLeggibile(a?.unit_of_measure) };
  }
  if (v.tariffa_id) {
    const t = tariffe.find((x) => x.id === v.tariffa_id);
    const p = t ? Number(t.prezzo_vendita ?? 0) : 0;
    return { prezzo: p > 0 ? p : null, unita: unitaLeggibile(t?.unita) };
  }
  return { prezzo: null, unita: null };
}

/** Il valore del pacchetto a listino: somma delle voci con prezzo, meno lo sconto; quante voci restano fuori. */
export function valorePacchetto(
  voci: ReadonlyArray<{ family_id: string | null; prodotto_id: string | null; tariffa_id: string | null; quantita: number | string | null }>,
  scontoPct: number,
  articoli: readonly ArticoloPrezzo[],
  tariffe: readonly TariffaPrezzo[],
): { lordo: number; netto: number; senzaPrezzo: number } {
  let lordo = 0; let senzaPrezzo = 0;
  for (const v of voci) {
    const { prezzo } = prezzoDiListino(v, articoli, tariffe);
    if (prezzo == null) { senzaPrezzo++; continue; }
    lordo += prezzo * (Number(v.quantita) || 0);
  }
  const netto = lordo * (1 - Math.min(Math.max(scontoPct || 0, 0), 100) / 100);
  return { lordo: Math.round(lordo * 100) / 100, netto: Math.round(netto * 100) / 100, senzaPrezzo };
}

function emptyDraft(ambito: AmbitoKit = "generico"): DraftBundle {
  return {
    ambito,
    nome: "",
    descrizione: "",
    sconto_bundle_pct: 0,
    attivo: true,
    tipo_lavoro: null,
    fv_kwp: null,
    fv_accumulo_kwh: null,
    prezzo_offerta: null,
    cover_image_url: null,
    voci: [],
  };
}

function newKey(): string {
  return `v-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function bundleToDraft(b: Bundle): DraftBundle {
  return {
    id: b.id,
    nome: b.nome,
    descrizione: b.descrizione ?? "",
    sconto_bundle_pct: Number(b.sconto_bundle_pct ?? 0),
    attivo: b.attivo,
    tipo_lavoro: b.tipo_lavoro,
    ambito: ambitoKit(b.vertical),
    fv_kwp: b.fv_kwp != null ? Number(b.fv_kwp) : null,
    fv_accumulo_kwh: b.fv_accumulo_kwh != null ? Number(b.fv_accumulo_kwh) : null,
    prezzo_offerta: b.prezzo_offerta != null ? Number(b.prezzo_offerta) : null,
    cover_image_url: b.cover_image_url ?? null,
    voci: (b.voci ?? [])
      .slice()
      .sort((a, z) => a.sort_order - z.sort_order)
      .map((v): DraftVoce => ({
        _key: v.id,
        type: v.family_id
          ? "family"
          : v.prodotto_id
            ? "product"
            : "tariff",
        family_id: v.family_id,
        prodotto_id: v.prodotto_id,
        tariffa_id: v.tariffa_id,
        vano_label: v.vano_label ?? "",
        larghezza_mm: v.larghezza_mm_default,
        altezza_mm: v.altezza_mm_default,
        axis_selections: (v.axis_selections ?? {}) as AxisSelection,
        quantita: Number(v.quantita ?? 1),
        immagine_url: v.immagine_url ?? null,
      })),
  };
}

export default function SettingsBundle() {
  const tr = useT();
  const companyId = useEffectiveCompanyId();
  const { vertical } = useVertical();
  // Mostra i campi "Kit FV" se l'azienda ha il vertical fotovoltaico OPPURE il modulo
  // FV attivo (aziende "generico" multi-business possono comunque vendere kit FV).
  const { isEnabled: fvModuloAttivo } = useFeatureAccess("modulo_fotovoltaico_attivo");
  const { families } = useFamilies();
  // Il permesso «Kit e pacchetti → modifica» esisteva ma nessuno lo leggeva:
  // chi vedeva la pagina poteva creare, cambiare ed eliminare i kit.
  const permissions = usePermissions();
  const nativoModifica = permissions.isAdmin || permissions.canEditSettingsBundle;
  // Sopra il permesso, i «nega» dei Kit (20290914200000): creare, modificare, archiviare.
  const kit = useKitAuthorization();
  const puoCreare = nativoModifica && kit.crea;
  const puoCambiare = nativoModifica && kit.modifica;
  const puoArchiviare = nativoModifica && kit.archivia;
  const puoModificare = puoCreare || puoCambiare || puoArchiviare;
  const senzaPermesso = tr("Serve il permesso di modificare i pacchetti");
  // I 5 pacchetti di esempio sono di infissi (le voci cercano prodotti come «Finestra 1 anta»):
  // il pulsante compare solo per chi ha Serramenti come settore. Prima restava, spento, per tutti gli altri.
  const puoInstallareEsempi = vertical === "serramentista";

  const { bundles, isLoading, isError, refetch } = useBundlesList();
  const upsertMut = useUpsertBundle();
  const deleteMut = useDeleteBundle();
  const toggleMut = useToggleBundleAttivo();

  const installTemplatesMut = useMutation({
    // L'esito lo dice questa pagina: senza `silent` si aggiungeva l'avviso generico di App.tsx.
    meta: { silent: true },
    mutationFn: async () => {
      if (!companyId) throw new Error(tr("Company non identificata"));
      const { data, error } = await supabase.functions.invoke(
        "installa-bundle-template",
        { body: { company_id: companyId, vertical } },
      );
      if (error) throw new Error(error.message);
      return data as { bundles_creati: number; voci_create: number; saltati: string[] };
    },
    onSuccess: (res) => {
      const creati = res.bundles_creati;
      const saltati = res.saltati.length;
      toast.success(
        creati === 0
          ? tr("I pacchetti di esempio c'erano già: non ho aggiunto niente.")
          : tr("Installati {pacchetti} di esempio ({voci}).", {
              pacchetti: creati === 1 ? tr("1 pacchetto") : tr("{n} pacchetti", { n: creati }),
              voci: res.voci_create === 1 ? tr("1 voce") : tr("{n} voci", { n: res.voci_create }),
            }) +
            (saltati > 0 ? ` ${saltati === 1 ? tr("1 saltato: già presenti o senza il prodotto nel listino.") : tr("{n} saltati: già presenti o senza il prodotto nel listino.", { n: saltati })}` : ""),
      );
      refetch();
    },
    onError: (e) => {
      toast.error(tr("Installazione non riuscita"), { description: userErrorMessage(e, tr("Riprova tra poco.")) });
    },
  });

  // Articoli e tariffe per i dropdown delle voci
  const { data: articoli = [] } = useQuery({
    queryKey: ["bundle-editor-articoli", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("article_templates")
        .select("id, name, unit_of_measure, unit_price, prezzo_vendita, immagine_url")
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .order("name")
        .limit(500);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        name: string;
        unit_of_measure: string | null;
        unit_price: number | null;
        prezzo_vendita: number | null;
        immagine_url: string | null;
      }>;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: tariffe = [] } = useQuery({
    queryKey: ["bundle-editor-tariffe", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("tariffe_aziendali" as never)
        .select("id, nome, prezzo_vendita, unita, unita_fatturazione")
        .eq("company_id", companyId!)
        .eq("attivo", true)
        .order("nome");
      if (error) throw error;
      // L'unità vera (05/10/2026): la colonna legacy scrive «h» per le
      // giornate e «pz» per i chili. Vedi unitaTariffa.
      return ((data ?? []) as Array<{
        id: string;
        nome: string;
        prezzo_vendita: number | null;
        unita: string | null;
        unita_fatturazione: string | null;
      }>).map((t) => ({ ...t, unita: t.unita || t.unita_fatturazione ? unitaTariffa(t) : null }));
    },
    staleTime: 5 * 60 * 1000,
  });

  // ── UI state
  const [prodottoRichiesto, setProdottoRichiesto] = useState(() => new URLSearchParams(window.location.search).get("prodotto"));
  const daListino = families.find(f => f.id === prodottoRichiesto && f.company_id === companyId && f.attivo);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<DraftBundle>(emptyDraft());
  // Un pacchetto nuovo si salva con «crea», uno esistente con «modifica».
  const puoSalvareDraft = draft.id ? puoCambiare : puoCreare;
  const [deleteTarget, setDeleteTarget] = useState<Bundle | null>(null);
  const [search, setSearch] = useState("");
  const [filterAttivi, setFilterAttivi] = useState<"all" | "active" | "inactive">("all");
  const [ordine, setOrdine] = useState<Ordine | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [uploadingVoceKey, setUploadingVoceKey] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  // ── Filtered list
  const filteredBundles = useMemo(() => {
    let list = bundles;
    if (filterAttivi === "active") list = list.filter((b) => b.attivo);
    if (filterAttivi === "inactive") list = list.filter((b) => !b.attivo);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((b) =>
        b.nome.toLowerCase().includes(q) ||
        (b.descrizione ?? "").toLowerCase().includes(q) ||
        (b.tipo_lavoro ?? "").toLowerCase().includes(q) ||
        // si cerca anche col nome che si legge in tabella («installazione» trova «Nuova installazione»)
        etichettaTipoLavoro(b.tipo_lavoro).toLowerCase().includes(q) ||
        etichettaAmbitoKit(b.vertical).toLowerCase().includes(q),
      );
    }
    return ordinaPacchetti(list, ordine);
  }, [bundles, search, filterAttivi, ordine]);

  const cambiaOrdine = (chiave: ChiaveOrdine) =>
    setOrdine((prec) =>
      !prec || prec.chiave !== chiave ? { chiave, verso: "asc" }
      : prec.verso === "asc" ? { chiave, verso: "desc" }
      : null,
    );

  // ── Contatori dei tre pulsanti Tutti / Attivi / Disattivi
  const stats = useMemo(() => {
    const attivi = bundles.filter((b) => b.attivo).length;
    return { totali: bundles.length, attivi, disattivi: bundles.length - attivi };
  }, [bundles]);

  // Il blocco del kit fotovoltaico si apre solo per un kit fotovoltaico: chi fa anche altro (bagni,
  // infissi) non deve trovarsi potenza e accumulo in ogni pacchetto. Aperto da sé se il kit ha già
  // potenza, prezzo o copertina, e sempre per chi fa solo fotovoltaico.
  const [kitFv, setKitFv] = useState(false);
  const eKitFv = (d: DraftBundle) => vertical === "fotovoltaico" || d.fv_kwp != null || d.prezzo_offerta != null || !!d.cover_image_url;

  const openNew = () => {
    const d = emptyDraft(vertical === "fotovoltaico" ? "fotovoltaico" : "generico");
    setDraft(d);
    setKitFv(eKitFv(d));
    setDialogOpen(true);
  };

  const openEdit = (b: Bundle) => {
    const d = bundleToDraft(b);
    setDraft(d);
    setKitFv(eKitFv(d));
    setDialogOpen(true);
  };

  const openDuplicate = (b: Bundle) => {
    const d = bundleToDraft(b);
    setDraft({
      ...d,
      id: undefined,
      nome: `${d.nome} (copia)`,
      voci: d.voci.map((v) => ({ ...v, _key: newKey() })),
    });
    setKitFv(eKitFv(d));
    setDialogOpen(true);
  };

  const addVoce = (type: VoceType, familyId: string | null = null) => {
    setDraft((prev) => ({
      ...prev,
      voci: [
        ...prev.voci,
        {
          _key: newKey(),
          type,
          family_id: familyId,
          prodotto_id: null,
          tariffa_id: null,
          vano_label: "",
          larghezza_mm: null,
          altezza_mm: null,
          axis_selections: {},
          quantita: 1,
          immagine_url: null,
        },
      ],
    }));
  };

  const updateVoce = (key: string, patch: Partial<DraftVoce>) => {
    setDraft((prev) => ({
      ...prev,
      voci: prev.voci.map((v) => (v._key === key ? { ...v, ...patch } : v)),
    }));
  };

  const removeVoce = (key: string) => {
    setDraft((prev) => ({
      ...prev,
      voci: prev.voci.filter((v) => v._key !== key),
    }));
  };

  const isFvVertical = vertical === "fotovoltaico" || fvModuloAttivo;
  // Potenza e prezzo d'offerta nell'elenco solo se c'è almeno un kit fotovoltaico: un elenco di bagni
  // e infissi non porta due colonne vuote.
  const colonneFv = isFvVertical && (vertical === "fotovoltaico" || bundles.some((b) => b.fv_kwp != null || b.prezzo_offerta != null));
  // Perché «Crea pacchetto» / «Salva modifiche» è spento (null = si può salvare). Le regole sono quelle di sempre;
  // in più si dice quale manca, invece di lasciare un pulsante spento senza una parola.
  const motivoNonSalvabile = useMemo((): string | null => {
    if (!draft.nome.trim()) return tr("Scrivi il nome del pacchetto.");
    // Un kit FV (ha la taglia in kWp) senza prezzo finiva nel preventivatore a 0 €.
    if (isFvVertical && draft.fv_kwp != null && !(Number(draft.prezzo_offerta) > 0)) {
      return tr("Scrivi il prezzo d'offerta del kit: senza, nel preventivo andrebbe a 0 €.");
    }
    if (draft.voci.length === 0) {
      // Kit FV: può bastare la taglia (kWp) + prezzo offerta, voci opzionali.
      return isFvVertical && draft.fv_kwp != null && draft.prezzo_offerta != null
        ? null
        : isFvVertical
          ? tr("Aggiungi almeno una voce, oppure indica potenza e prezzo del kit.")
          : tr("Aggiungi almeno una voce.");
    }
    const completa = draft.voci.every((v) => {
      if (v.type === "family") return !!v.family_id;
      if (v.type === "product") return !!v.prodotto_id;
      if (v.type === "tariff") return !!v.tariffa_id;
      return false;
    });
    return completa ? null : tr("Scegli cosa va in ogni voce.");
  }, [draft, isFvVertical, tr]);
  const canSave = motivoNonSalvabile === null;

  const handleCoverUpload = async (file: File) => {
    if (!companyId) return;
    setCoverUploading(true);
    try {
      const ext = file.name.split(".").pop() ?? "jpg";
      // Link pubblico, senza scadenza: quello firmato durava un anno e poi la
      // copertina spariva dal PDF. La prima cartella è l'azienda (regola del bucket).
      const path = `${companyId}/bundle-covers/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("article-images")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data: pubblico } = supabase.storage.from("article-images").getPublicUrl(path);
      setDraft((d) => ({ ...d, cover_image_url: pubblico.publicUrl }));
      toast.success(tr("Immagine caricata"));
    } catch (e) {
      toast.error(tr("Caricamento non riuscito"), { description: userErrorMessage(e, tr("Riprova con un'altra immagine.")) });
    } finally {
      setCoverUploading(false);
    }
  };

  // Foto della singola voce del pacchetto: nel PDF del preventivo fotovoltaico compare fra i «Componenti inclusi».
  const handleVoceImageUpload = async (key: string, file: File) => {
    if (!companyId) return;
    if (!file.type.startsWith("image/")) return toast.error(tr("Carica un file immagine"));
    setUploadingVoceKey(key);
    try {
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `${companyId}/bundle-voci/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("article-images")
        .upload(path, file, { upsert: true, contentType: file.type });
      if (upErr) throw upErr;
      const { data: pubblico } = supabase.storage.from("article-images").getPublicUrl(path);
      updateVoce(key, { immagine_url: pubblico.publicUrl });
      toast.success(tr("Foto prodotto caricata"));
    } catch (e) {
      toast.error(tr("Caricamento non riuscito"), { description: userErrorMessage(e, tr("Riprova con un'altra immagine.")) });
    } finally {
      setUploadingVoceKey(null);
    }
  };

  const handleSave = async () => {
    if (draft.id ? !puoCambiare : !puoCreare) {
      toast.error(senzaPermesso);
      return;
    }
    try {
      const voci: BundleVoceInput[] = draft.voci.map((v, idx) => ({
        prodotto_id: v.type === "product" ? v.prodotto_id : null,
        tariffa_id: v.type === "tariff" ? v.tariffa_id : null,
        family_id: v.type === "family" ? v.family_id : null,
        axis_selections: v.axis_selections,
        larghezza_mm_default: v.type === "family" ? v.larghezza_mm : null,
        altezza_mm_default: v.type === "family" ? v.altezza_mm : null,
        vano_label: v.vano_label.trim() || null,
        quantita: v.quantita,
        sort_order: idx,
        immagine_url: v.immagine_url ?? null,
      }));
      await upsertMut.mutateAsync({
        id: draft.id,
        nome: draft.nome.trim(),
        descrizione: draft.descrizione.trim() || null,
        sconto_bundle_pct: draft.sconto_bundle_pct,
        attivo: draft.attivo,
        vertical: draft.ambito,
        tipo_lavoro: draft.tipo_lavoro,
        // Si tengono sempre i dati del kit: se l'azienda non vedeva più i campi
        // FV, salvare un kit gli cancellava taglia, prezzo e copertina.
        fv_kwp: draft.fv_kwp,
        fv_accumulo_kwh: draft.fv_accumulo_kwh,
        prezzo_offerta: draft.prezzo_offerta,
        cover_image_url: draft.cover_image_url,
        voci,
      });
      toast.success(draft.id ? tr("Pacchetto aggiornato") : tr("Pacchetto creato"));
      setDialogOpen(false);
      refetch();
    } catch (e) {
      toast.error(tr("Salvataggio non riuscito"), { description: motivoErrore(e, tr("Controlla i dati e riprova tra poco.")) });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (!puoArchiviare) {
      toast.error(senzaPermesso);
      return;
    }
    try {
      await deleteMut.mutateAsync(deleteTarget.id);
      toast.success(tr("Pacchetto eliminato"));
      setDeleteTarget(null);
      refetch();
    } catch (e) {
      toast.error(tr("Eliminazione non riuscita"), { description: motivoErrore(e, tr("Riprova tra poco.")) });
    }
  };

  const handleToggle = async (b: Bundle) => {
    if (!puoArchiviare) {
      toast.error(senzaPermesso);
      return;
    }
    try {
      await toggleMut.mutateAsync({ id: b.id, attivo: !b.attivo });
      refetch();
    } catch (e) {
      toast.error(tr("Cambio di stato non riuscito"), { description: motivoErrore(e, tr("Riprova tra poco.")) });
    }
  };

  return (
    <div className="space-y-4">
      {daListino && puoModificare && <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
        <span><strong>{daListino.nome}</strong> · Apri un kit o creane uno per aggiungere il prodotto. Verifica quantità, varianti e prezzo prima di salvare.</span>
        <Button size="sm" variant="ghost" onClick={()=>setProdottoRichiesto(null)}>Chiudi</Button>
      </div>}
      {/* Il titolo della pagina lo mette il layout (Listino › scheda «Kit e pacchetti»): qui solo a cosa serve, e i pulsanti. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="min-w-0 max-w-2xl text-sm text-muted-foreground">
          {tr("Gruppi di voci già pronti, da aggiungere a un preventivo con un clic, per partire da una configurazione standard.")}
          {isFvVertical && ` ${tr("I kit fotovoltaici portano la loro potenza e il loro prezzo: si scelgono nel preventivo fotovoltaico.")}`}
        </p>
        {/* Da telefono il «+» e il «⋯» della testata, come in ogni altra pagina. */}
        <NuovoInTestata dati={{ etichetta: tr("Nuovo pacchetto"), onClick: openNew, disabled: !puoModificare, title: puoModificare ? undefined : senzaPermesso }}
          altre={puoInstallareEsempi && puoModificare ? [{ etichetta: tr("Installa 5 pacchetti di esempio"), icona: Sparkles, onSelect: () => installTemplatesMut.mutate(), disabled: installTemplatesMut.isPending }] : undefined}>
        <div className="flex flex-wrap items-center gap-2">
          {puoInstallareEsempi && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => installTemplatesMut.mutate()}
              disabled={installTemplatesMut.isPending || !puoCreare}
              title={!puoCreare ? senzaPermesso : undefined}
            >
              <Sparkles className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {installTemplatesMut.isPending ? tr("Installazione…") : tr("Installa 5 pacchetti di esempio")}
            </Button>
          )}
          <Button size="sm" onClick={openNew} disabled={!puoCreare} title={!puoCreare ? senzaPermesso : undefined}>
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
            {tr("Nuovo pacchetto")}
          </Button>
        </div>
        </NuovoInTestata>
      </div>

      {!kit.loading && !kit.read && (
        <Alert>
          <AlertDescription>{tr("La consultazione dei kit e dei pacchetti non ti è consentita.")}</AlertDescription>
        </Alert>
      )}

      {!puoModificare && (
        <Alert>
          <AlertDescription>
            {tr("Stai consultando i pacchetti: li crea e li cambia chi ha in modifica il permesso «Listino · Kit e pacchetti» (o «Listino & Prezzi (tutto)»).")}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="pt-5 space-y-4">
          {/* Ricerca + Tutti / Attivi / Disattivi (i numeri stanno nei pulsanti) */}
          {bundles.length > 0 && (
            <div className="flex flex-col sm:flex-row gap-3 items-stretch">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr("Cerca per nome, descrizione o tipo di lavoro…")}
                  aria-label={tr("Cerca un pacchetto")}
                  className="pl-8 pr-8 h-9 text-sm"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted"
                    aria-label={tr("Cancella la ricerca")}
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Mostra")}>
                <Button
                  variant={filterAttivi === "all" ? "scelta" : "outline"}
                  size="sm"
                  aria-pressed={filterAttivi === "all"}
                  onClick={() => setFilterAttivi("all")}
                >{tr("Tutti ({totali})", { totali: String(stats.totali ?? "") })}</Button>
                <Button
                  variant={filterAttivi === "active" ? "scelta" : "outline"}
                  size="sm"
                  aria-pressed={filterAttivi === "active"}
                  onClick={() => setFilterAttivi("active")}
                >{tr("Attivi ({attivi})", { attivi: String(stats.attivi ?? "") })}</Button>
                <Button
                  variant={filterAttivi === "inactive" ? "scelta" : "outline"}
                  size="sm"
                  aria-pressed={filterAttivi === "inactive"}
                  onClick={() => setFilterAttivi("inactive")}
                >{tr("Disattivi ({disattivi})", { disattivi: String(stats.disattivi ?? "") })}</Button>
              </div>
            </div>
          )}

          {isLoading ? (
            <div className="text-sm text-muted-foreground py-6 text-center">{tr("Caricamento…")}</div>
          ) : isError && bundles.length === 0 ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-wrap items-center gap-3">
                {tr("Non riesco a leggere i pacchetti. Riprova tra poco.")}
                <Button size="sm" variant="outline" onClick={() => refetch()}>{tr("Riprova")}</Button>
              </AlertDescription>
            </Alert>
          ) : bundles.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Package className="h-12 w-12 mx-auto mb-3 opacity-40" aria-hidden="true" />
              <p className="font-medium">{tr("Nessun pacchetto ancora creato.")}</p>
              <p className="text-xs mt-1 max-w-sm mx-auto">
                {puoInstallareEsempi
                  ? tr("Crea un pacchetto a mano oppure installa i 5 pacchetti di esempio.")
                  : tr("Crea un pacchetto a mano.")}
              </p>
              <Button
                variant="outline"
                className="mt-4"
                onClick={openNew}
                disabled={!puoCreare}
                title={!puoCreare ? senzaPermesso : undefined}
              >
                <Plus className="h-4 w-4 mr-2" aria-hidden="true" /> {tr("Crea il primo pacchetto")}
              </Button>
            </div>
          ) : filteredBundles.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">
              <p className="text-sm">{tr("Nessun pacchetto corrisponde ai filtri attuali.")}</p>
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setSearch(""); setFilterAttivi("all"); }}>
                {tr("Azzera filtri")}
              </Button>
            </div>
          ) : (
            // La tabella scorre di lato dentro il suo contenitore (Table): a 375 px le colonne non si schiacciano.
            <Table aria-label={tr("Elenco dei pacchetti")} className={colonneFv ? "min-w-[960px]" : "min-w-[800px]"}>
              <TableHeader>
                <TableRow>
                  <TableHead>{tr("Nome")}</TableHead>
                  <TableHead>{tr("Si usa in")}</TableHead>
                  <TableHead>{tr("Tipo di lavoro")}</TableHead>
                  <TableHead>{tr("Voci")}</TableHead>
                  {colonneFv && (
                    <>
                      <IntestazioneOrdinabile etichetta={tr("Potenza")} chiave="potenza" ordine={ordine} onOrdina={cambiaOrdine} />
                      <IntestazioneOrdinabile etichetta={tr("Prezzo offerta")} chiave="prezzo" ordine={ordine} onOrdina={cambiaOrdine} />
                    </>
                  )}
                  <TableHead>{tr("Sconto")}</TableHead>
                  <TableHead className="text-right">{tr("Valore a listino")}</TableHead>
                  <TableHead>{tr("Stato")}</TableHead>
                  <TableHead className="text-right">{tr("Azioni")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredBundles.map((b) => (
                  <TableRow key={b.id} className={!b.attivo ? "opacity-60" : ""}>
                    <TableCell className="font-medium">
                      <div>{b.nome}</div>
                      {daListino && b.voci?.some(v => v.family_id === daListino.id) && <span className="text-xs text-emerald-700">Prodotto già incluso</span>}
                      {b.descrizione && (
                        <div className="text-xs text-muted-foreground line-clamp-1">{b.descrizione}</div>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{tr(etichettaAmbitoKit(b.vertical))}</TableCell>
                    <TableCell>
                      {b.tipo_lavoro ? (
                        <Badge variant="outline">{tr(etichettaTipoLavoro(b.tipo_lavoro))}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>{b.voci == null ? "—" : b.voci.length || <span className="text-amber-700">{tr("Nessuna voce")}</span>}</TableCell>
                    {colonneFv && (
                      <>
                        <TableCell className="whitespace-nowrap tabular-nums">
                          {b.fv_kwp != null ? `${Number(b.fv_kwp).toLocaleString(intlCampo())} kWp` : "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">
                          {b.prezzo_offerta != null ? tr("{prezzo} + IVA", { prezzo: euroOfferta(Number(b.prezzo_offerta)) }) : "—"}
                        </TableCell>
                      </>
                    )}
                    <TableCell>
                      {Number(b.sconto_bundle_pct) > 0 ? `${b.sconto_bundle_pct}%` : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {(() => {
                        const val = valorePacchetto(b.voci ?? [], Number(b.sconto_bundle_pct ?? 0), articoli, tariffe);
                        if (!b.voci?.length || (val.netto === 0 && val.senzaPrezzo > 0)) return <span className="text-muted-foreground">—</span>;
                        return (
                          <span title={val.senzaPrezzo > 0 ? tr("{n} voci su misura o senza prezzo non sono nel totale", { n: val.senzaPrezzo }) : undefined}>
                            {euroOfferta(val.netto)}{val.senzaPrezzo > 0 && <span className="text-muted-foreground"> +</span>}
                          </span>
                        );
                      })()}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={b.attivo}
                        disabled={!puoArchiviare}
                        onCheckedChange={() => handleToggle(b)}
                        aria-label={tr("Attivo: {nome}", { nome: String(b.nome ?? "") })}
                        title={!puoArchiviare ? senzaPermesso : undefined}
                        // Da telefono l'area di tocco supera i 44 px (l'interruttore da solo è alto 24).
                        className="max-md:relative max-md:before:absolute max-md:before:-inset-x-1 max-md:before:-inset-y-3 max-md:before:content-['']"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => openDuplicate(b)}
                          title={puoCreare ? tr("Duplica") : senzaPermesso}
                          aria-label={tr("Duplica il pacchetto {nome}", { nome: String(b.nome ?? "") })}
                          disabled={!puoCreare}
                        >
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => openEdit(b)}
                          title={puoCambiare ? tr("Modifica") : tr("Apri (sola lettura)")}
                          aria-label={puoCambiare ? tr("Modifica il pacchetto {nome}", { nome: String(b.nome ?? "") }) : tr("Apri il pacchetto {nome}", { nome: String(b.nome ?? "") })}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={!puoArchiviare}
                          onClick={() => setDeleteTarget(b)}
                          title={puoArchiviare ? tr("Elimina") : senzaPermesso}
                          aria-label={tr("Elimina il pacchetto {nome}", { nome: String(b.nome ?? "") })}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Finestra del pacchetto ─────────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        {/* Altezza massima e scorrimento li dà già DialogContent (90dvh): `90vh` copriva la barra di Safari su telefono. */}
        <DialogContent
          className="max-w-4xl"
          onEscapeKeyDown={(e) => {
            const attivo = document.activeElement;
            if (attivo instanceof HTMLElement && attivo.getAttribute("role") === "combobox" && attivo.getAttribute("aria-expanded") === "true") e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{!puoSalvareDraft ? tr("Pacchetto") : draft.id ? tr("Modifica pacchetto") : tr("Nuovo pacchetto")}</DialogTitle>
            <DialogDescription>
              {tr("Un pacchetto è un gruppo di voci già pronte, da aggiungere a un preventivo con un clic.")}
            </DialogDescription>
          </DialogHeader>

          {!puoSalvareDraft && (
            <Alert>
              <AlertDescription>
                {tr("Stai consultando questo pacchetto: per cambiarlo serve il permesso di modificare i pacchetti.")}
              </AlertDescription>
            </Alert>
          )}

          {/* In sola lettura il fieldset spegne ogni campo e ogni pulsante che contiene. */}
          <fieldset disabled={!puoSalvareDraft} className="m-0 min-w-0 space-y-4 border-0 p-0">
            {/* Dati del pacchetto */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
              <div className="col-span-2 md:col-span-6">
                <Label htmlFor="pacchetto-nome" className="mb-1 block">{tr("Nome")} <span aria-hidden="true">*</span></Label>
                <Input
                  id="pacchetto-nome"
                  aria-required="true"
                  value={draft.nome}
                  onChange={(e) => setDraft((d) => ({ ...d, nome: e.target.value }))}
                  placeholder={tr("Es. Bilocale standard — sostituzione 3 finestre + 1 portafinestra")}
                />
              </div>
              <div className="md:col-span-3">
                <Label htmlFor="pacchetto-tipo-lavoro" className="mb-1 block">{tr("Tipo di lavoro")}</Label>
                <Select
                  value={draft.tipo_lavoro ?? ""}
                  onValueChange={(v) =>
                    setDraft((d) => ({ ...d, tipo_lavoro: (v || null) as BundleTipoLavoro | null }))
                  }
                >
                  <SelectTrigger id="pacchetto-tipo-lavoro">
                    <SelectValue placeholder={tr("Scegli (facoltativo)")} />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPO_LAVORO_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-3">
                <Label htmlFor="pacchetto-sconto" className="mb-1 block">{tr("Sconto del pacchetto (%)")}</Label>
                <Input
                  id="pacchetto-sconto"
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={draft.sconto_bundle_pct}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, sconto_bundle_pct: Number(e.target.value) || 0 }))
                  }
                />
              </div>
              <div className="col-span-2 md:col-span-3">
                <Label htmlFor="pacchetto-ambito" className="mb-1 block">{tr("Si usa in")}</Label>
                <Select value={draft.ambito} onValueChange={(v) => setDraft((d) => ({ ...d, ambito: v as AmbitoKit }))}>
                  <SelectTrigger id="pacchetto-ambito" aria-describedby="pacchetto-ambito-aiuto">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AMBITI_KIT.map((a) => (
                      <SelectItem key={a.chiave} value={a.chiave}>{tr(a.etichetta)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p id="pacchetto-ambito-aiuto" className="mt-1 text-xs text-muted-foreground">{tr("Il preventivo in cui il kit si propone.")}</p>
              </div>
              <div className="col-span-2 md:col-span-9">
                <Label htmlFor="pacchetto-descrizione" className="mb-1 block">{tr("Descrizione")}</Label>
                <Textarea
                  id="pacchetto-descrizione"
                  value={draft.descrizione}
                  onChange={(e) => setDraft((d) => ({ ...d, descrizione: e.target.value }))}
                  rows={2}
                  placeholder={tr("Facoltativa: cosa comprende, per chi lo sceglie nel preventivo")}
                />
              </div>
            </div>

            {/* Voci */}
            <div className="border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-semibold">{tr("Voci del pacchetto")}</h3>
                <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby="pacchetto-aggiungi-voce">
                  <span id="pacchetto-aggiungi-voce" className="text-sm text-muted-foreground">{tr("Aggiungi:")}</span>
                  {daListino && puoModificare && <Button type="button" size="sm"
                    disabled={draft.voci.some(v => v.family_id === daListino.id)}
                    onClick={() => addVoce("family", daListino.id)}>
                    <span className="max-w-60 truncate">{draft.voci.some(v => v.family_id === daListino.id) ? "Già incluso" : "Aggiungi"} · {daListino.nome}</span>
                  </Button>}
                  <Button type="button" size="sm" variant="outline" onClick={() => addVoce("family")}>
                    <Home className="h-4 w-4 mr-1" aria-hidden="true" /> {tr(TIPI_VOCE.family.nome)}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => addVoce("product")}>
                    <Box className="h-4 w-4 mr-1" aria-hidden="true" /> {tr(TIPI_VOCE.product.nome)}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => addVoce("tariff")}>
                    <Wrench className="h-4 w-4 mr-1" aria-hidden="true" /> {tr(TIPI_VOCE.tariff.nome)}
                  </Button>
                </div>
              </div>

              {draft.voci.length === 0 ? (
                <div className="text-sm text-muted-foreground text-center py-6 border rounded-md">
                  {tr("Nessuna voce. Aggiungi un prodotto del listino, un articolo o una voce di manodopera e servizi.")}
                </div>
              ) : (
                <div className="space-y-2">
                  {draft.voci.map((v, idx) => (
                    <VoceRow
                      key={v._key}
                      index={idx}
                      voce={v}
                      families={families}
                      articoli={articoli}
                      tariffe={tariffe}
                      prezzo={prezzoDiListino(v, articoli, tariffe)}
                      onUpdate={(patch) => updateVoce(v._key, patch)}
                      onRemove={() => removeVoce(v._key)}
                      uploadingImage={uploadingVoceKey === v._key}
                      onUploadImage={(f) => handleVoceImageUpload(v._key, f)}
                    />
                  ))}
                  <RiepilogoPacchetto valore={valorePacchetto(draft.voci, draft.sconto_bundle_pct, articoli, tariffe)} sconto={draft.sconto_bundle_pct} />
                </div>
              )}
            </div>

            {/* Kit fotovoltaico: potenza + prezzo d'offerta (li usa il preventivatore fotovoltaico: FotovoltaicoWizard, passo del kit) */}
            {isFvVertical && vertical !== "fotovoltaico" && (
              <div className="flex items-center gap-2 border-t pt-4">
                <Switch
                  id="pacchetto-kit-fv"
                  checked={kitFv}
                  onCheckedChange={(on) => {
                    setKitFv(on);
                    setDraft((d) => ({ ...d, ambito: on ? "fotovoltaico" : d.ambito === "fotovoltaico" ? "generico" : d.ambito }));
                    // Spento: potenza, prezzo e copertina non restano nascosti dentro il pacchetto.
                    if (!on) setDraft((d) => ({ ...d, fv_kwp: null, fv_accumulo_kwh: null, prezzo_offerta: null, cover_image_url: null }));
                  }}
                />
                <Label htmlFor="pacchetto-kit-fv" className="cursor-pointer">
                  {tr("È un kit fotovoltaico")}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">{tr("(potenza, prezzo d'offerta, copertina)")}</span>
                </Label>
              </div>
            )}
            {isFvVertical && kitFv && (
              <div className={cn(vertical === "fotovoltaico" ? "border-t pt-4" : "pt-0")}>
                <h3 className="font-semibold mb-1">{tr("Kit fotovoltaico")}</h3>
                <p className="text-xs text-muted-foreground mb-3">
                  {tr("Taglia e prezzo d'offerta del kit: il preventivatore fotovoltaico li usa quando scegli questo kit. Le voci qui sotto sono facoltative: se le aggiungi, compaiono fra i «Componenti inclusi» nel PDF.")}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="pacchetto-fv-kwp" className="mb-1 block">{tr("Potenza (kWp)")}</Label>
                    <Input
                      id="pacchetto-fv-kwp"
                      type="number" min={0} step={0.1} inputMode="decimal"
                      value={draft.fv_kwp ?? ""}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, fv_kwp: e.target.value === "" ? null : Number(e.target.value) }))
                      }
                      placeholder={tr("es. 6")}
                    />
                  </div>
                  <div>
                    <Label htmlFor="pacchetto-fv-accumulo" className="mb-1 block">{tr("Accumulo (kWh)")}</Label>
                    <Input
                      id="pacchetto-fv-accumulo"
                      type="number" min={0} step={0.1} inputMode="decimal"
                      value={draft.fv_accumulo_kwh ?? ""}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, fv_accumulo_kwh: e.target.value === "" ? null : Number(e.target.value) }))
                      }
                      placeholder={tr("0 = senza accumulo")}
                    />
                  </div>
                  <div>
                    <Label htmlFor="pacchetto-fv-prezzo" className="mb-1 block">{tr("Prezzo offerta (€, IVA esclusa)")}</Label>
                    <Input
                      id="pacchetto-fv-prezzo"
                      type="number" min={0} step={0.01} inputMode="decimal"
                      value={draft.prezzo_offerta ?? ""}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, prezzo_offerta: e.target.value === "" ? null : Number(e.target.value) }))
                      }
                      placeholder={tr("chiavi in mano, + IVA")}
                    />
                  </div>
                </div>

                {/* Immagine di copertina del kit (usata nel PDF del preventivo fotovoltaico) */}
                <div className="mt-3" role="group" aria-labelledby="pacchetto-copertina-titolo">
                  <p id="pacchetto-copertina-titolo" className="mb-1 text-sm font-medium leading-none">{tr("Immagine di copertina del kit")}</p>
                  <p className="text-xs text-muted-foreground mb-2">
                    {tr("Compare nella pagina del kit, nel PDF del preventivo fotovoltaico.")}
                  </p>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCoverUpload(f);
                      e.target.value = "";
                    }}
                  />
                  {draft.cover_image_url ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={draft.cover_image_url}
                        alt={tr("Copertina kit")}
                        className="h-20 w-32 object-cover rounded border"
                      />
                      <div className="flex flex-col gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => coverInputRef.current?.click()}
                          disabled={coverUploading}
                          aria-label={coverUploading ? tr("Caricamento dell'immagine di copertina…") : tr("Sostituisci l'immagine di copertina")}
                        >
                          {coverUploading ? tr("Caricamento…") : tr("Sostituisci")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => setDraft((d) => ({ ...d, cover_image_url: null }))}
                          aria-label={tr("Rimuovi l'immagine di copertina")}
                        >
                          {tr("Rimuovi")}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => coverInputRef.current?.click()}
                      disabled={coverUploading}
                    >
                      {coverUploading ? tr("Caricamento…") : tr("Carica immagine")}
                    </Button>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <Switch
                checked={draft.attivo}
                onCheckedChange={(v) => setDraft((d) => ({ ...d, attivo: v }))}
                id="bundle-attivo"
              />
              <Label htmlFor="bundle-attivo">{tr("Attivo: si può scegliere nel preventivo")}</Label>
            </div>
          </fieldset>

          {/* Il pulsante di salvataggio resta in vista anche con molte voci; se è spento dice perché. */}
          <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 space-y-2 sm:-bottom-6 border-t bg-background px-4 pb-4 pt-3 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
            {puoSalvareDraft && motivoNonSalvabile && (
              <p id="pacchetto-motivo" className="text-xs text-muted-foreground">{motivoNonSalvabile}</p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                {puoSalvareDraft ? tr("Annulla") : tr("Torna all'elenco")}
              </Button>
              <Button
                onClick={handleSave}
                disabled={!canSave || upsertMut.isPending || !puoSalvareDraft}
                aria-describedby={puoSalvareDraft && motivoNonSalvabile ? "pacchetto-motivo" : undefined}
                title={!puoSalvareDraft ? senzaPermesso : undefined}
              >
                {upsertMut.isPending ? tr("Salvataggio…") : draft.id ? tr("Salva modifiche") : tr("Crea pacchetto")}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Conferma di eliminazione ───────────────────────────────────────── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Elimina pacchetto")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Vuoi eliminare il pacchetto “{nome}”? Non si può annullare. Se vuoi solo metterlo da parte, disattivalo.", { nome: String(deleteTarget?.nome ?? "") })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Riepilogo ───────────────────────────────────────────────────────────────

/** Sotto le voci: quanto vale il pacchetto a listino, con lo sconto, e cosa resta fuori dal conto. */
function RiepilogoPacchetto({ valore, sconto }: { valore: ReturnType<typeof valorePacchetto>; sconto: number }) {
  const tr = useT();
  return (
    <div className="flex flex-wrap items-baseline justify-end gap-x-4 gap-y-1 rounded-md bg-muted/40 px-3 py-2 text-sm" aria-live="polite">
      {valore.senzaPrezzo > 0 && (
        <span className="mr-auto text-xs text-muted-foreground">
          {valore.senzaPrezzo === 1
            ? tr("1 voce senza prezzo di listino (su misura o da completare): non è nel totale.")
            : tr("{n} voci senza prezzo di listino (su misura o da completare): non sono nel totale.", { n: valore.senzaPrezzo })}
        </span>
      )}
      {sconto > 0 && (
        <span className="text-muted-foreground">
          {tr("Listino")} <span className="tabular-nums">{euroOfferta(valore.lordo)}</span> · {tr("sconto")} {sconto}%
        </span>
      )}
      <span>
        {tr("Totale pacchetto")} <span className="text-base font-semibold tabular-nums">{euroOfferta(valore.netto)}</span>{" "}
        <span className="text-xs text-muted-foreground">{tr("+ IVA")}</span>
      </span>
    </div>
  );
}

// ─── VoceRow ─────────────────────────────────────────────────────────────────

/** Il prezzo di listino di una voce (null per i prodotti su misura: si prezzano nel preventivo, con le misure). */
export interface PrezzoVoce { prezzo: number | null; unita: string | null }

interface VoceRowProps {
  index: number;
  voce: DraftVoce;
  families: ReturnType<typeof useFamilies>["families"];
  articoli: Array<{ id: string; name: string; unit_of_measure: string | null; immagine_url?: string | null; prezzo_vendita?: number | null; unit_price?: number | null }>;
  tariffe: Array<{ id: string; nome: string; unita: string | null; prezzo_vendita?: number | null }>;
  prezzo: PrezzoVoce;
  onUpdate: (patch: Partial<DraftVoce>) => void;
  onRemove: () => void;
  uploadingImage: boolean;
  onUploadImage: (file: File) => void;
}

const ICONA_VOCE = { family: Home, product: Box, tariff: Wrench } as const;

/**
 * Una voce del pacchetto su una riga: cosa (con ricerca), quantità, prezzo di listino e totale della riga.
 * Sotto, piccoli: il vano, la foto e (per i prodotti su misura) misure e scelte di partenza.
 */
function VoceRow({ index, voce, families, articoli, tariffe, prezzo, onUpdate, onRemove, uploadingImage, onUploadImage }: VoceRowProps) {
  const tr = useT();
  const uid = useId();
  const tipo = TIPI_VOCE[voce.type];
  const Icona = ICONA_VOCE[voce.type];
  const selectedFamily = families.find((f) => f.id === voce.family_id) ?? null;
  // La foto caricata sulla riga e' un'eccezione: se manca si usa quella del
  // prodotto di listino collegato, cosi' la si carica una volta sola nel
  // listino e la mostrano tutti i kit che contengono quel prodotto.
  const fotoDalListino: string | null =
    voce.type === "family"
      ? (selectedFamily?.immagine_url ?? null)
      : voce.type === "product"
        ? (articoli.find((a) => a.id === voce.prodotto_id)?.immagine_url ?? null)
        : null;
  const fotoMostrata = voce.immagine_url ?? fotoDalListino;
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const testoPulsanteFoto = uploadingImage
    ? tr("Caricamento…")
    : voce.immagine_url
      ? tr("Cambia foto")
      : fotoDalListino
        ? tr("Usa un'altra foto")
        : tr("Carica foto prodotto");

  const opzioni = useMemo(() => {
    const dettaglio = (p: number | null | undefined, u: string | null | undefined) =>
      p != null && Number(p) > 0 ? `${euroOfferta(Number(p))}${u ? ` / ${unitaLeggibile(u)}` : ""}` : null;
    if (voce.type === "family") return families.map((f) => ({ id: f.id, nome: f.nome }));
    if (voce.type === "product") return articoli.map((a) => ({ id: a.id, nome: a.name, dettaglio: dettaglio(a.prezzo_vendita ?? a.unit_price, a.unit_of_measure) }));
    return tariffe.map((t) => ({ id: t.id, nome: t.nome, dettaglio: dettaglio(t.prezzo_vendita, t.unita) }));
  }, [voce.type, families, articoli, tariffe]);
  const valore = voce.type === "family" ? voce.family_id : voce.type === "product" ? voce.prodotto_id : voce.tariffa_id;
  const scegli = (id: string) =>
    onUpdate(voce.type === "family" ? { family_id: id, axis_selections: {} } : voce.type === "product" ? { prodotto_id: id } : { tariffa_id: id });
  const totaleRiga = prezzo.prezzo != null ? prezzo.prezzo * (voce.quantita || 0) : null;

  return (
    // Il gruppo dà il numero della voce ai campi: «Quantità» ripetuto per ogni riga si legge «Voce 2: …, Quantità».
    <div role="group" aria-label={tr("Voce {index}: {nome}", { index: index + 1, nome: tr(tipo.nome) })} className="rounded-md border bg-card px-3 py-2">
      <div className="grid grid-cols-12 items-end gap-2">
        <div className="col-span-12 md:col-span-6">
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="tabular-nums" aria-hidden="true">#{index + 1}</span>
            <Icona className="h-3.5 w-3.5" aria-hidden="true" />
            <Label htmlFor={`${uid}-voce`} className="text-xs font-normal text-muted-foreground">{tr(tipo.nome)}</Label>
          </div>
          <SceltaVoce
            id={`${uid}-voce`}
            value={valore}
            onChange={scegli}
            opzioni={opzioni}
            placeholder={tr(tipo.scegli)}
            etichettaElenco={tr(tipo.nome)}
            className="h-9"
          />
        </div>
        <div className="col-span-3 md:col-span-2">
          <Label htmlFor={`${uid}-quantita`} className="mb-1 block text-xs text-muted-foreground">{tr("Quantità")}</Label>
          <Input
            id={`${uid}-quantita`}
            type="number"
            min={0.01}
            step={0.5}
            value={voce.quantita}
            onChange={(e) => onUpdate({ quantita: Number(e.target.value) || 1 })}
            className="h-9 tabular-nums"
          />
        </div>
        <div className="col-span-4 md:col-span-2">
          <p className="mb-1 text-xs text-muted-foreground">{tr("Prezzo di listino")}</p>
          <p className="flex h-9 items-center whitespace-nowrap text-sm tabular-nums text-muted-foreground">
            {prezzo.prezzo != null ? `${euroOfferta(prezzo.prezzo)}${prezzo.unita ? ` / ${prezzo.unita}` : ""}` : voce.type === "family" ? tr("Su misura") : "—"}
          </p>
        </div>
        <div className="col-span-4 md:col-span-1 text-right">
          <p className="mb-1 text-xs text-muted-foreground">{tr("Totale")}</p>
          <p className="flex h-9 items-center justify-end whitespace-nowrap text-sm font-semibold tabular-nums">
            {totaleRiga != null ? euroOfferta(totaleRiga) : "—"}
          </p>
        </div>
        <div className="col-span-1 flex justify-end">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-9 w-9"
            onClick={onRemove}
            title={tr("Elimina la voce")}
            aria-label={tr("Elimina la voce {index}", { index: index + 1 })}
          >
            <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Sotto, piccoli: vano, misure e scelte di partenza, foto. */}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="w-40">
          <Label htmlFor={`${uid}-vano`} className="mb-1 block text-xs text-muted-foreground">{tr("Vano (facoltativo)")}</Label>
          <Input
            id={`${uid}-vano`}
            value={voce.vano_label}
            onChange={(e) => onUpdate({ vano_label: e.target.value })}
            placeholder={tr("Es. Cucina")}
            className="h-8 text-sm"
          />
        </div>

        {/* Misure di partenza solo per i prodotti del listino */}
        {voce.type === "family" && (
          <>
            <div className="w-36">
              <Label htmlFor={`${uid}-larghezza`} className="mb-1 block text-xs text-muted-foreground">{tr("Larghezza di partenza (mm)")}</Label>
              <Input
                id={`${uid}-larghezza`}
                type="number"
                min={0}
                value={voce.larghezza_mm ?? ""}
                onChange={(e) => onUpdate({ larghezza_mm: e.target.value === "" ? null : Number(e.target.value) })}
                className="h-8 text-sm"
              />
            </div>
            <div className="w-36">
              <Label htmlFor={`${uid}-altezza`} className="mb-1 block text-xs text-muted-foreground">{tr("Altezza di partenza (mm)")}</Label>
              <Input
                id={`${uid}-altezza`}
                type="number"
                min={0}
                value={voce.altezza_mm ?? ""}
                onChange={(e) => onUpdate({ altezza_mm: e.target.value === "" ? null : Number(e.target.value) })}
                className="h-8 text-sm"
              />
            </div>
          </>
        )}

        {/* Scelte (colore, apertura…) solo per il prodotto del listino selezionato */}
        {voce.type === "family" && selectedFamily && selectedFamily.axes.length > 0 && selectedFamily.axes.map((axis) => (
          <div key={axis.id} className="w-40">
            <Label htmlFor={`${uid}-asse-${axis.codice}`} className="mb-1 block text-xs text-muted-foreground">{axis.nome}</Label>
            <Select
              value={voce.axis_selections[axis.codice] ?? ""}
              onValueChange={(val) => onUpdate({ axis_selections: { ...voce.axis_selections, [axis.codice]: val } })}
            >
              <SelectTrigger id={`${uid}-asse-${axis.codice}`} className="h-8 text-sm">
                <SelectValue placeholder={tr("Facoltativo")} />
              </SelectTrigger>
              <SelectContent>
                {axis.values.map((val) => (
                  <SelectItem key={val.id} value={val.valore}>{val.label || val.valore}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}

        {/* Foto della voce (nel PDF del preventivo fotovoltaico, fra i «Componenti inclusi») */}
        <div className="ml-auto flex items-center gap-2">
          {fotoMostrata ? (
            <img
              src={fotoMostrata}
              alt={tr("Foto della voce {index}", { index: index + 1 })}
              className="h-8 w-11 rounded border border-slate-200 object-cover"
            />
          ) : (
            <div className="h-8 w-11 rounded border border-dashed border-slate-300 bg-muted" aria-hidden="true" />
          )}
          <input
            ref={imgInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadImage(f);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs"
            disabled={uploadingImage}
            onClick={() => imgInputRef.current?.click()}
            title={voce.immagine_url ? tr("Foto scelta per questa voce") : fotoDalListino ? tr("Foto presa dal listino") : tr("Nessuna foto")}
            aria-label={tr("{testoPulsanteFoto} (voce {index})", { testoPulsanteFoto: String(testoPulsanteFoto ?? ""), index: index + 1 })}
          >
            {testoPulsanteFoto}
          </Button>
          {voce.immagine_url && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs text-destructive"
              onClick={() => onUpdate({ immagine_url: null })}
              aria-label={tr("Rimuovi la foto della voce {index}", { index: index + 1 })}
            >
              {tr("Rimuovi")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
