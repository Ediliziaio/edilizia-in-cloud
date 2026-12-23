import { RICERCA_BARRA, TENDINA_STATO_BARRA, BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { useState, useMemo } from 'react';
import { useTabellaAScelta } from '@/components/tabelle/useTabellaAScelta';
import { SceltaColonne } from '@/components/tabelle/SceltaColonne';
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CampoIndirizzo } from '@/components/shared/CampoIndirizzo';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from '@/components/ui/table';
import {
  Tooltip, TooltipTrigger, TooltipContent,
} from '@/components/ui/tooltip';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  HardHat, Plus, Search, FileText, FileX2, AlertTriangle, ExternalLink, Loader2, Trash2, CheckCircle2, XCircle, X, Building2,
} from 'lucide-react';
import type { SubappaltatoreConDashboard } from '@/types/subappaltatori';
import { formatCurrency } from '@/lib/formatters';
import { BarraScorrimentoOrizzontale } from '@/components/common/BarraScorrimentoOrizzontale';
import { RiquadroNumero } from "@/components/manodopera/RiquadroNumero";
import { CercaConFiltri, KpiMobili, PannelloFiltri, PilloleFiltro } from '@/components/mobile/FiltriMobile';
import { DATA_MASSIMA, dataPlausibile } from '@/lib/dataPlausibile';
import { useIsMobile } from '@/hooks/use-mobile';
import { usePermissions } from '@/hooks/usePermissions';
import { useContrattiDitte } from '@/hooks/useContrattiDitte';
import {
  CATEGORIE_SUGGERITE, durcDaGuardare, mancanzeDitta, numeroWhatsApp, richiestaDocumenti, type VistaDitte,
} from '@/lib/subappaltatori/gruppi';
import { DurcPastiglia, VistaCantieri, VistaPerLavoro, VistaPerZona, type InfoDitta } from '@/components/subappaltatori/VisteDitte';
import { cn } from '@/lib/utils';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Le viste disponibili su computer e telefono. */
const VISTE: Array<{ v: VistaDitte; etichetta: string }> = [
  { v: 'elenco', etichetta: 'Elenco' },
  { v: 'lavoro', etichetta: 'Per lavoro' },
  { v: 'zona', etichetta: 'Per zona' },
  { v: 'cantieri', etichetta: 'Cantieri' },
];
const VISTE_TELEFONO: ReadonlySet<VistaDitte> = new Set(['elenco', 'lavoro', 'zona']);

/** Oggi, «yyyy-MM-dd», nel fuso di chi guarda. */
function oggiLocale() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function AttivoBadge({ attivo }: { attivo: boolean | null }) {
  const t = useT();
  return attivo
    ? <Badge className="whitespace-nowrap text-xs bg-green-600 text-white">{t("Attivo")}</Badge>
    : <Badge variant="secondary" className="whitespace-nowrap text-xs">{t("Non attivo")}</Badge>;
}

function isMissingCampoLinkColumn(error: unknown) {
  const message = String((error as { message?: string })?.message ?? error ?? '').toLowerCase();
  return message.includes('campo_subappaltatore_id') && (
    message.includes('column') ||
    message.includes('schema cache') ||
    message.includes('could not find')
  );
}

/**
 * `incorporata`: dentro Manodopera e Mezzi il titolo lo dà la pagina che la
 * contiene; qui restano la frase e il bottone.
 */
export default function SubappaltatoriPage({ incorporata = false }: { incorporata?: boolean } = {}) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? '';
  const queryClient = useQueryClient();
  const { isScopriPlan } = useSubscriptionLimits();

  const isMobile = useIsMobile();
  const { canViewCosts } = usePermissions();
  const oggi = oggiLocale();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [contenitore, setContenitore] = useState<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  // Ditte con un contratto attivo: il riquadro «Al lavoro».
  const [soloAlLavoro, setSoloAlLavoro] = useState(false);
  const [filtroDoc, setFiltroDoc] = useState('__all__');
  const [filtroStato, setFiltroStato] = useState('__all__');
  // DURC scaduto, entro 30 giorni o mancante: il riquadro «DURC da controllare».
  const [soloDurcInScadenza, setSoloDurcInScadenza] = useState(false);
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Selezione multipla (id = id scheda sicurezza, come le righe del view).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confermaEliminaBulk, setConfermaEliminaBulk] = useState(false);

  // Form nuovo subappaltatore
  const [form, setForm] = useState({
    ragione_sociale: '',
    tipo_lavori: '',
    responsabile: '',
    telefono: '',
    piva: '',
    email: '',
    pec: '',
    codice_fiscale: '',
    indirizzo: '',
    durc_scadenza: '',
    ordine_id: '',
    note: '',
  });

  const findOrCreateCampoSubappaltatore = async () => {
    const ragioneSociale = form.ragione_sociale.trim();
    const piva = form.piva.trim();
    const email = form.email.trim() || form.pec.trim();

    let query = (supabase as any)
      .from('subappaltatori')
      .select('id')
      .eq('company_id', companyId)
      .limit(1);

    if (piva) {
      query = query.eq('piva', piva);
    } else if (email) {
      query = query.or(`email.eq.${email},user_email.eq.${email}`);
    } else {
      query = query.ilike('ragione_sociale', ragioneSociale);
    }

    const { data: existing, error: findError } = await query.maybeSingle();
    if (findError) throw findError;
    if (existing?.id) return existing.id as string;

    const { data: created, error: createError } = await (supabase as any)
      .from('subappaltatori')
      .insert({
        company_id: companyId,
        ragione_sociale: ragioneSociale,
        responsabile: form.responsabile.trim() || null,
        telefono: form.telefono.trim() || null,
        email: form.email.trim() || null,
        piva: piva || null,
        indirizzo: form.indirizzo.trim() || null,
        user_email: email || null,
        notes: form.note.trim() || null,
        is_active: true,
      })
      .select('id')
      .single();
    if (createError) throw createError;
    return created.id as string;
  };

  // ── Fetch view dashboard ──────────────────────────────────────────────────
  const { data: subappaltatori = [], isLoading } = useQuery({
    queryKey: ['subappaltatori-page', companyId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('v_subappaltatori_dashboard')
        .select('*')
        .eq('company_id', companyId)
        .limit(500); // cap di sicurezza: evita di scaricare l'intera vista
      if (error) throw error;
      return (data ?? []) as SubappaltatoreConDashboard[];
    },
    enabled: !!companyId,
    staleTime: 3 * 60 * 1000,
  });

  // ── Fascicolo (documenti) per subappaltatore ─────────────────────────────
  // Anagrafica_id → quanti documenti attivi (subappaltatori_documenti) e di
  // che tipo: serve a dire cosa manca (visura, DVR, POS, polizza RC).
  const { data: fascicoli = {} } = useQuery({
    queryKey: ['sub-fascicoli', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('subappaltatori_documenti')
        .select('subappaltatore_id, tipo')
        .eq('company_id', companyId)
        .neq('status', 'superseded');
      if (error) throw error;
      const m: Record<string, { n: number; tipi: string[] }> = {};
      for (const r of (data ?? []) as Array<{ subappaltatore_id: string | null; tipo: string | null }>) {
        if (!r.subappaltatore_id) continue;
        const f = (m[r.subappaltatore_id] ??= { n: 0, tipi: [] });
        f.n += 1;
        if (r.tipo && !f.tipi.includes(r.tipo)) f.tipi.push(r.tipo);
      }
      return m;
    },
  });
  // Anche i documenti caricati dalla scheda (documenti_subappaltatore): prima non contavano e l'elenco
  // continuava a dire «manca la visura» dopo averla caricata. Stessa ditta = tutte le sue schede.
  const { data: docSchede = [] } = useQuery({
    queryKey: ['sub-documenti-schede', companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('documenti_subappaltatore').select('subappaltatore_id, tipo').eq('company_id', companyId).limit(5000);
      if (error) throw error;
      return (data ?? []) as Array<{ subappaltatore_id: string | null; tipo: string | null }>;
    },
  });
  const fascicoloPer = useMemo(() => {
    const tipoUnico = (t: string) => (t === 'visura_camerale' ? 'visura' : t);
    const campoDi = new Map(subappaltatori.map((s) => [s.id, s.campo_subappaltatore_id ?? s.id]));
    const perDitta = new Map<string, { n: number; tipi: Set<string> }>();
    const aggiungi = (chiave: string, tipo: string | null) => {
      const f = perDitta.get(chiave) ?? { n: 0, tipi: new Set<string>() };
      f.n += 1;
      if (tipo) f.tipi.add(tipoUnico(tipo));
      perDitta.set(chiave, f);
    };
    for (const [campo, f] of Object.entries(fascicoli)) for (const t of f.tipi) { aggiungi(campo, t); }
    for (const [campo, f] of Object.entries(fascicoli)) { const x = perDitta.get(campo); if (x) x.n = f.n; }
    for (const d of docSchede) if (d.subappaltatore_id) aggiungi(campoDi.get(d.subappaltatore_id) ?? d.subappaltatore_id, d.tipo);
    return new Map(subappaltatori.map((s) => {
      const f = perDitta.get(s.campo_subappaltatore_id ?? s.id);
      return [s.id, { n: f?.n ?? 0, tipi: new Set(f?.tipi ?? []) }] as const;
    }));
  }, [subappaltatori, fascicoli, docSchede]);
  const docCountFor = (s: SubappaltatoreConDashboard) => fascicoloPer.get(s.id)?.n ?? 0;

  // Ordini per il selettore "Cantiere / Ordine" nel dialog di creazione.
  const { data: ordini = [] } = useQuery({
    queryKey: ['ordini-select', companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orders')
        .select('id, order_code, description')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId,
  });

  // ── Contratti: su quali cantieri lavora ogni ditta ──────────────────────
  const { data: contratti = [], isLoading: caricaContratti, isError: erroreContratti, refetch: rileggiContratti } = useContrattiDitte(canViewCosts);
  const totaliDitte = useMemo(() => {
    const totali = new Map<string, { commesse: Set<string>; pagato: number; daPagare: number }>();
    for (const s of subappaltatori) {
      const chiave = s.campo_subappaltatore_id ?? s.id;
      const r = totali.get(chiave) ?? { commesse: new Set<string>(), pagato: 0, daPagare: 0 };
      if (s.order_id) r.commesse.add(s.order_id);
      totali.set(chiave, r);
    }
    const perScheda = new Map(subappaltatori.map(s => [s.id, totali.get(s.campo_subappaltatore_id ?? s.id)!]));
    for (const c of contratti) {
      const r = perScheda.get(c.schedaId);
      if (!r) continue;
      if (c.orderId) r.commesse.add(c.orderId);
      r.pagato += c.pagato ?? 0;
      r.daPagare += c.daPagare ?? 0;
    }
    return perScheda;
  }, [subappaltatori, contratti]);
  const { alLavoroIds, cantieriPer } = useMemo(() => {
    const alLavoro = new Set<string>();
    const cantieri = new Map<string, Set<string>>();
    for (const c of contratti) {
      if (c.stato === 'attivo') alLavoro.add(c.schedaId);
      if ((c.stato === 'attivo' || c.stato === 'sospeso') && c.orderId) {
        const set = cantieri.get(c.schedaId) ?? new Set<string>();
        set.add(c.orderId);
        cantieri.set(c.schedaId, set);
      }
    }
    return { alLavoroIds: alLavoro, cantieriPer: cantieri };
  }, [contratti]);
  const nomeAzienda = effectiveCompany?.name ?? 'la nostra impresa';
  const mancanzePer = useMemo(() => new Map(subappaltatori.map((s) => [
    s.id,
    mancanzeDitta(s, fascicoloPer.get(s.id) ?? { n: 0, tipi: new Set<string>() }, cantieriPer.get(s.id)?.size ?? 0, oggi),
  ] as const)), [subappaltatori, fascicoloPer, cantieriPer, oggi]);
  const mancanzeDi = (s: SubappaltatoreConDashboard) => mancanzePer.get(s.id) ?? [];

  const info = (s: SubappaltatoreConDashboard): InfoDitta => {
    const mancanze = mancanzeDi(s);
    const daChiedere = mancanze.filter((m) => m.chiave !== 'piva');
    let richiesta: InfoDitta['richiesta'] = null;
    if (daChiedere.length > 0) {
      const { oggetto, testo } = richiestaDocumenti(s, daChiedere, nomeAzienda);
      const email = s.email?.trim() || s.pec?.trim();
      const wa = numeroWhatsApp(s.telefono);
      if (email) richiesta = { canale: 'email', href: `mailto:${email}?subject=${encodeURIComponent(oggetto)}&body=${encodeURIComponent(testo)}` };
      else if (wa) richiesta = { canale: 'whatsapp', href: `https://wa.me/${wa}?text=${encodeURIComponent(testo)}` };
    }
    return {
      cantieriInCorso: cantieriPer.get(s.id)?.size ?? 0,
      alLavoro: alLavoroIds.has(s.id),
      documenti: docCountFor(s),
      mancanze,
      richiesta,
    };
  };

  // ── Stats ─────────────────────────────────────────────────────────────────
  const stats = useMemo(() => {
    const senzaDocumenti = subappaltatori.filter(s => (mancanzePer.get(s.id) ?? []).some(m => m.chiave !== 'piva')).length;
    const durcScaduti = subappaltatori.filter(s => durcDaGuardare(s.durc_scadenza, oggi)).length;
    const alLavoro = subappaltatori.filter(s => alLavoroIds.has(s.id)).length;
    return { ditte: subappaltatori.length, alLavoro, senzaDocumenti, durcScaduti };
  }, [subappaltatori, mancanzePer, oggi, alLavoroIds]);

  // ── Vista richiesta, con elenco iniziale ─
  const visteDisponibili = isMobile ? VISTE.filter(x => VISTE_TELEFONO.has(x.v)) : VISTE;
  const richiesta = searchParams.get('vista') as VistaDitte | null;
  const vista: VistaDitte = richiesta && visteDisponibili.some(x => x.v === richiesta)
    ? richiesta
    : 'elenco';
  const cambiaVista = (v: VistaDitte) => {
    const next = new URLSearchParams(searchParams);
    next.set('vista', v);
    setSearchParams(next, { replace: true });
  };

  // ── Filtro locale ─────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    return subappaltatori.filter(s => {
      const term = search.toLowerCase();
      if (search && !s.ragione_sociale.toLowerCase().includes(term) &&
          !(s.tipo_lavori ?? '').toLowerCase().includes(term) &&
          !(s.piva ?? '').toLowerCase().includes(term) &&
          ![s.email, s.pec, s.telefono, s.responsabile].some(v => v?.toLowerCase().includes(term))) return false;
      if (filtroDoc === '__con__' && (fascicoloPer.get(s.id)?.n ?? 0) === 0) return false;
      if (filtroDoc === '__senza__' && !(mancanzePer.get(s.id) ?? []).some(m => m.chiave !== 'piva')) return false;
      if (filtroStato === '__active__' && !s.campo_is_active) return false;
      if (filtroStato === '__inactive__' && s.campo_is_active) return false;
      if (filtroStato !== '__all__' && filtroStato !== '__active__' && filtroStato !== '__inactive__'
          && s.stato_contratto !== filtroStato) return false;
      if (soloDurcInScadenza && !durcDaGuardare(s.durc_scadenza, oggi)) return false;
      if (soloAlLavoro && !alLavoroIds.has(s.id)) return false;
      return true;
    });
  }, [subappaltatori, search, filtroDoc, filtroStato, soloDurcInScadenza, soloAlLavoro, alLavoroIds, oggi, fascicoloPer, mancanzePer]);
  const nFiltriMobile = [filtroDoc !== '__all__', filtroStato !== '__all__', soloDurcInScadenza].filter(Boolean).length;
  const togliFiltri = () => { setSearch(''); setFiltroDoc('__all__'); setFiltroStato('__all__'); setSoloDurcInScadenza(false); setSoloAlLavoro(false); };

  // ── Mutation nuovo subappaltatore ────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!form.ragione_sociale.trim()) throw new Error(tr("Ragione sociale obbligatoria"));
      if (!dataPlausibile(form.durc_scadenza)) throw new Error(tr("Scadenza DURC non valida: controlla l'anno"));
      const campoSubappaltatoreId = await findOrCreateCampoSubappaltatore();
      const payload: Record<string, unknown> = {
          company_id: companyId,
          campo_subappaltatore_id: campoSubappaltatoreId,
          order_id: (form.ordine_id && form.ordine_id !== 'none') ? form.ordine_id : null,
          ragione_sociale: form.ragione_sociale.trim(),
          tipo_lavori: form.tipo_lavori.trim() || null,
          responsabile: form.responsabile.trim() || null,
          telefono: form.telefono.trim() || null,
          piva: form.piva.trim() || null,
          email: form.email.trim() || null,
          pec: form.pec.trim() || null,
          codice_fiscale: form.codice_fiscale.trim() || null,
          indirizzo: form.indirizzo.trim() || null,
          durc_scadenza: form.durc_scadenza || null,
          note: form.note.trim() || null,
      };
      const { error } = await (supabase as any)
        .from('subappaltatori_sicurezza')
        .insert(payload);
      if (error && isMissingCampoLinkColumn(error)) {
        delete payload.campo_subappaltatore_id;
        const { error: retryError } = await (supabase as any)
          .from('subappaltatori_sicurezza')
          .insert(payload);
        if (retryError) throw new Error(retryError.message || retryError.details || retryError.hint || "Errore");
        return;
      }
      if (error) throw new Error(error.message || error.details || error.hint || "Errore");
    },
    onSuccess: () => {
      toast.success(tr("Subappaltatore aggiunto con successo"));
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
      setDialogOpen(false);
      setForm({
        ragione_sociale: '',
        tipo_lavori: '',
        responsabile: '',
        telefono: '',
        piva: '',
        email: '',
        pec: '',
        codice_fiscale: '',
        indirizzo: '',
        durc_scadenza: '',
        ordine_id: '',
        note: '',
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // ── Mutation toggle Attivo/Inattivo (anagrafica app cantiere) ─────────────
  const toggleAttivoMutation = useMutation({
    mutationFn: async ({ subappaltatoreId, attivo }: { subappaltatoreId: string; attivo: boolean }) => {
      const { data, error } = await (supabase as any)
        .from('subappaltatori')
        .update({ is_active: attivo })
        .eq('id', subappaltatoreId)
        .select('id');
      if (error) throw new Error(error.message || error.details || error.hint || 'Errore');
      if (!data?.length) throw new Error(tr("Stato non cambiato: non hai il permesso o il subappaltatore non esiste più."));
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.attivo ? tr("Subappaltatore attivato") : tr("Subappaltatore disattivato"));
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  // ── Selezione multipla + azioni in blocco ────────────────────────────────
  const visibleIds = filtered.map(s => s.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selected.has(id));
  const toggleOne = (id: string) => setSelected(prev => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const toggleAllVisible = () => setSelected(prev => {
    const n = new Set(prev);
    if (allVisibleSelected) visibleIds.forEach(id => n.delete(id));
    else visibleIds.forEach(id => n.add(id));
    return n;
  });
  const clearSelezione = () => setSelected(new Set());
  // id scheda selezionati → id anagrafica (campo) per le azioni su `subappaltatori`.
  const campoIdsForSelected = () => subappaltatori
    .filter(s => selected.has(s.id) && s.campo_subappaltatore_id)
    .map(s => s.campo_subappaltatore_id as string);

  const bulkAttivoMutation = useMutation({
    mutationFn: async (attivo: boolean) => {
      const campoIds = campoIdsForSelected();
      if (campoIds.length === 0) return 0;
      const { data, error } = await (supabase as any)
        .from('subappaltatori').update({ is_active: attivo }).in('id', campoIds).select('id');
      if (error) throw new Error(error.message || 'Errore');
      if (!data?.length) throw new Error(tr("Nessun subappaltatore aggiornato: non hai il permesso."));
      return data.length as number;
    },
    onSuccess: (n, attivo) => {
      toast.success(`${n} ${n === 1 ? 'subappaltatore' : 'subappaltatori'} ${attivo ? 'attivati' : 'disattivati'}`);
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
      clearSelezione();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const bulkDeleteMutation = useMutation({
    // Elimina la SCHEDA (subappaltatori_sicurezza). L'anagrafica non viene
    // toccata, ma contratti_subappalto e documenti_subappaltatore sono ON
    // DELETE CASCADE: il commento di prima ("no cascade") era falso, e 26
    // contratti sarebbero spariti in silenzio. I contratti bloccano; i
    // documenti della scheda vengono eliminati con lei, e il dialog lo dice.
    mutationFn: async () => {
      const schedaIds = Array.from(selected);
      if (schedaIds.length === 0) return 0;
      const { count: contratti, error: errContratti } = await (supabase as any)
        .from('contratti_subappalto').select('id', { count: 'exact', head: true }).in('subappaltatore_id', schedaIds);
      if (errContratti) throw new Error(errContratti.message || 'Errore');
      const nContratti = (contratti as number | null) ?? 0;
      if (nContratti > 0) {
        throw new Error(
          nContratti === 1 ? tr("C'è 1 contratto di subappalto collegato: eliminarlo cancellerebbe anche i contratti. Chiudili o eliminali prima.") : tr("Ci sono {n} contratti di subappalto collegati: eliminarlo cancellerebbe anche i contratti. Chiudili o eliminali prima.", { n: nContratti })
        );
      }
      const { data, error } = await (supabase as any)
        .from('subappaltatori_sicurezza').delete().in('id', schedaIds).select('id');
      if (error) {
        // Contratti (guardia del database) oppure operai e incarichi registrati: messaggio leggibile, non quello tecnico.
        if (error.code === '23503') throw new Error(/contratt/i.test(error.message ?? '') ? error.message : tr("Ci sono operai o incarichi registrati su questa ditta: non si elimina. Disattivala invece."));
        throw new Error(error.message || 'Errore');
      }
      if (!data?.length) throw new Error(tr("Nessuna scheda eliminata: non hai il permesso."));
      return data.length as number;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? tr("{n} subappaltatore rimosso dalla lista", { n }) : tr("{n} subappaltatori rimossi dalla lista", { n }));
      queryClient.invalidateQueries({ queryKey: ['subappaltatori-page', companyId] });
      clearSelezione();
      setConfermaEliminaBulk(false);
    },
    onError: (err: Error) => { toast.error(err.message); setConfermaEliminaBulk(false); },
  });

  // Toggle riutilizzabile (tabella desktop + card mobile).
  function AttivoToggle({ sub }: { sub: SubappaltatoreConDashboard }) {
  const t = useT();
    const linkId = sub.campo_subappaltatore_id;
    const pending = toggleAttivoMutation.isPending
      && toggleAttivoMutation.variables?.subappaltatoreId === linkId;
    const sw = (
      <Switch
        checked={!!sub.campo_is_active}
        disabled={!linkId || pending}
        onCheckedChange={(v) => {
          if (!linkId) return;
          toggleAttivoMutation.mutate({ subappaltatoreId: linkId, attivo: v });
        }}
        aria-label={sub.campo_is_active ? t("Disattiva subappaltatore") : t("Attiva subappaltatore")}
      />
    );
    if (linkId) return sw;
    // Anagrafica non collegata: switch disabilitato + spiegazione.
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {/* span wrapper: un elemento disabled non emette eventi hover */}
          <span data-row-control className="inline-flex cursor-not-allowed">{sw}</span>
        </TooltipTrigger>
        <TooltipContent>{t("Collega prima l'anagrafica")}</TooltipContent>
      </Tooltip>
    );
  }

  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026).
  const TESTA = "h-12 px-3 align-middle font-medium text-muted-foreground";
  const colonneSub = useTabellaAScelta<SubappaltatoreConDashboard>("subappaltatori", [
    { chiave: "ditta", titolo: tr("Ditta"), prima: true, valore: (s) => s.ragione_sociale, classe: TESTA },
    { chiave: "commesse", titolo: tr("Commesse"), valore: (s) => totaliDitte.get(s.id)?.commesse.size ?? 0, classe: TESTA },
    ...(canViewCosts ? [
      { chiave: "pagato", titolo: tr("SAL pagati (€)"), destra: true, valore: (s: SubappaltatoreConDashboard) => totaliDitte.get(s.id)?.pagato ?? 0, classe: TESTA },
      { chiave: "daPagare", titolo: tr("SAL da pagare (€)"), destra: true, valore: (s: SubappaltatoreConDashboard) => totaliDitte.get(s.id)?.daPagare ?? 0, classe: TESTA },
    ] : []),
    { chiave: "referente", titolo: tr("Referente"), valore: (s) => s.responsabile || null, classe: TESTA },
    { chiave: "telefono", titolo: tr("Telefono"), valore: (s) => s.telefono || null, classe: TESTA },
    { chiave: "email", titolo: tr("Email"), valore: (s) => s.email || null, classe: TESTA },
    { chiave: "pec", titolo: tr("PEC"), valore: (s) => s.pec || null, classe: TESTA },
    { chiave: "tipo", titolo: tr("Tipo lavori"), valore: (s) => s.tipo_lavori || null, classe: TESTA },
    { chiave: "piva", titolo: tr("P.IVA"), valore: (s) => s.piva || null, classe: TESTA },
    { chiave: "cf", titolo: tr("Codice fiscale"), valore: (s) => s.codice_fiscale || null, classe: TESTA },
    { chiave: "sede", titolo: tr("Sede"), valore: (s) => s.indirizzo || null, classe: TESTA },
    { chiave: "durc", titolo: "DURC", valore: (s) => s.durc_scadenza || null, classe: TESTA },
    { chiave: "documenti", titolo: tr("Documenti"), valore: (s) => docCountFor(s), classe: `${TESTA} hidden lg:table-cell` },
    { chiave: "app", titolo: tr("App cantiere"), aiuto: tr("Accesso della ditta all'app di cantiere"), valore: (s) => (s.campo_is_active ? 1 : 0), classe: TESTA },
    { chiave: "azioni", titolo: tr("Azioni"), ultima: true, destra: true, classe: TESTA },
  ]);

  if (isScopriPlan) return <UpgradeScopriWall type="generic" inline />;

  return (
    <div className="space-y-6 max-sm:space-y-3">
      {/* Header */}
      {incorporata ? (
        <div className="flex items-center justify-between gap-3">
          {/* Le ditte divise per lavoro, zona o cantiere, come gli operai nelle squadre (06/10/2026) */}
          <div role="group" aria-label={tr("Vista")} className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm max-sm:gap-1.5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none dark:border-border dark:bg-card">
            {visteDisponibili.map(({ v, etichetta }) => (
              <button
                key={v}
                type="button"
                aria-pressed={vista === v}
                onClick={() => cambiaVista(v)}
                className={cn(
                  'tap-compact rounded-md px-3 py-1.5 text-sm font-medium transition-colors max-sm:h-9 max-sm:rounded-full max-sm:border max-sm:px-3.5 max-sm:py-0',
                  vista === v ? 'bg-orange-50 text-orange-700 max-sm:border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:max-sm:border-orange-500/30' : 'text-slate-600 hover:text-slate-900 max-sm:border-border max-sm:bg-background dark:text-muted-foreground dark:hover:text-foreground',
                )}
              >
                {tr(etichetta)}
              </button>
            ))}
          </div>
          <Button
            size="sm"
            onClick={() => setDialogOpen(true)}
            className={cn(BOTTONE_NUOVO, "ml-auto max-sm:h-9 max-sm:w-9 max-sm:rounded-full max-sm:p-0")}
            aria-label={tr("Nuovo subappaltatore")}
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{tr("Nuovo subappaltatore")}</span>
          </Button>
        </div>
      ) : (
      <div className="testata-pagina rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/40 px-4 py-5 shadow-sm sm:px-6 dark:border-border">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
              <HardHat className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-900 sm:text-2xl dark:text-foreground">{tr("Subappaltatori")}</h1>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-muted-foreground">{tr("Gestione contratti, SAL, DURC e ritenute operative.")}</p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => setDialogOpen(true)}
            className="self-start gap-1.5 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm hover:from-orange-600 hover:to-amber-600 sm:self-auto"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">{tr("Nuovo Subappaltatore")}</span>
            <span className="sm:hidden">{tr("Nuovo")}</span>
          </Button>
        </div>
      </div>
      )}

      {/* Mobile: solo i due numeri che chiedono di fare qualcosa, e fanno da filtro. */}
      {!incorporata && (
        <div role="group" aria-label={tr("Vista")} className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm max-sm:gap-1.5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none dark:border-border dark:bg-card">
          {visteDisponibili.map(({ v, etichetta }) => (
            <button key={v} type="button" aria-pressed={vista === v} onClick={() => cambiaVista(v)}
              className={cn('tap-compact rounded-md px-3 py-1.5 text-sm font-medium transition-colors max-sm:h-9 max-sm:rounded-full max-sm:border max-sm:px-3.5 max-sm:py-0', vista === v ? 'bg-orange-50 text-orange-700 max-sm:border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:max-sm:border-orange-500/30' : 'text-slate-600 hover:text-slate-900 max-sm:border-border max-sm:bg-background dark:text-muted-foreground dark:hover:text-foreground')}>
              {tr(etichetta)}
            </button>
          ))}
        </div>
      )}
      <KpiMobili
        className="sm:hidden"
        voci={[
          {
            label: tr("Fascicolo da completare"),
            valore: String(stats.senzaDocumenti),
            tono: stats.senzaDocumenti > 0 ? 'text-amber-600 dark:text-amber-300' : undefined,
            onClick: () => setFiltroDoc(filtroDoc === '__senza__' ? '__all__' : '__senza__'),
            attivo: filtroDoc === '__senza__',
          },
          {
            label: tr("DURC da controllare"),
            valore: String(stats.durcScaduti),
            tono: stats.durcScaduti > 0 ? 'text-red-600 dark:text-red-300' : undefined,
            onClick: () => setSoloDurcInScadenza(v => !v),
            attivo: soloDurcInScadenza,
          },
        ]}
      />

      {/* Stats */}
      {/* I riquadri fanno da filtro, come negli operai: «Attivi» (l'app di cantiere
          accesa) non diceva niente a chi guarda le ditte, e stava quasi sempre a 0. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 max-sm:hidden">
        <RiquadroNumero icon={Building2} label={tr("Ditte")} value={stats.ditte} hint={tr("in subappalto")} isLoading={isLoading}
          active={!soloAlLavoro && !soloDurcInScadenza && filtroDoc === '__all__'} onClick={togliFiltri} />
        <RiquadroNumero icon={HardHat} label={tr("Al lavoro")} value={stats.alLavoro} hint={tr("con un contratto in corso")} isLoading={isLoading}
          active={soloAlLavoro} onClick={() => setSoloAlLavoro(v => !v)} />
        <RiquadroNumero icon={AlertTriangle} label={tr("DURC da controllare")} value={stats.durcScaduti} hint={stats.durcScaduti > 0 ? tr("scaduti, in scadenza o mancanti") : tr("tutti in regola")} attenzione={stats.durcScaduti > 0} isLoading={isLoading}
          active={soloDurcInScadenza} onClick={() => setSoloDurcInScadenza(v => !v)} />
        <RiquadroNumero icon={FileX2} label={tr("Fascicolo da completare")} value={stats.senzaDocumenti} hint={stats.senzaDocumenti > 0 ? tr("manca almeno un documento") : tr("tutti in regola")} attenzione={stats.senzaDocumenti > 0} isLoading={isLoading}
          active={filtroDoc === '__senza__'} onClick={() => setFiltroDoc(filtroDoc === '__senza__' ? '__all__' : '__senza__')} />
      </div>

      <CercaConFiltri
        className="sm:hidden"
        valore={search}
        onCambia={setSearch}
        filtriAttivi={nFiltriMobile}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />

      {/* Filtri */}
      {/* Filtri sullo sfondo, senza riquadro, come nelle altre liste. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center max-sm:hidden">
        <div className={RICERCA_BARRA}>
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            className="h-8 pl-8 text-xs"
            placeholder={tr("Cerca ditta, referente, contatto o tipo lavori…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={filtroDoc} onValueChange={setFiltroDoc}>
          <SelectTrigger className={TENDINA_STATO_BARRA}>
            <SelectValue placeholder={tr("Documenti")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">{tr("Tutti i documenti")}</SelectItem>
            <SelectItem value="__con__">{tr("Con documenti")}</SelectItem>
            <SelectItem value="__senza__">{tr("Fascicolo da completare")}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filtroStato} onValueChange={setFiltroStato}>
          <SelectTrigger className={TENDINA_STATO_BARRA}>
            <SelectValue placeholder={tr("Tutti gli stati")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">{tr("Tutti gli stati")}</SelectItem>
            <SelectItem value="__active__">{tr("Solo attivi")}</SelectItem>
            <SelectItem value="__inactive__">{tr("Solo non attivi")}</SelectItem>
            <SelectItem value="bozza">{tr("Bozza")}</SelectItem>
            <SelectItem value="attivo">{tr("Contratto attivo")}</SelectItem>
            <SelectItem value="completato">{tr("Completato")}</SelectItem>
            <SelectItem value="risolto">{tr("Risolto")}</SelectItem>
            <SelectItem value="sospeso">{tr("Sospeso")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Barra azioni in blocco */}
      {vista === 'elenco' && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 dark:border-orange-500/30 dark:bg-orange-500/10">
          <span className="text-sm font-semibold text-orange-800 dark:text-orange-200">{tr("{size} selezionati", { size: String(selected.size ?? "") })}</span>
          <div className="flex-1" />
          <Button size="sm" variant="outline" onClick={() => bulkAttivoMutation.mutate(true)} disabled={bulkAttivoMutation.isPending}>
            <CheckCircle2 className="h-4 w-4 mr-1.5" />{tr("Attiva")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => bulkAttivoMutation.mutate(false)} disabled={bulkAttivoMutation.isPending}>
            <XCircle className="h-4 w-4 mr-1.5" />{tr("Disattiva")}
          </Button>
          <Button size="sm" variant="outline" className="text-destructive border-destructive/30 hover:bg-destructive/10" onClick={() => setConfermaEliminaBulk(true)} disabled={bulkDeleteMutation.isPending}>
            <Trash2 className="h-4 w-4 mr-1.5" />{tr("Elimina")}
          </Button>
          <Button size="sm" variant="ghost" onClick={clearSelezione}>
            <X className="h-4 w-4 mr-1.5" />{tr("Deseleziona")}
          </Button>
        </div>
      )}

      {/* Lista */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4 max-sm:space-y-2 max-sm:py-8">
            <HardHat className="h-16 w-16 text-muted-foreground/40 max-sm:h-10 max-sm:w-10" />
            <div>
              <p className="font-semibold text-lg max-sm:text-sm">{tr("Nessun subappaltatore")}</p>
              <p className="text-sm text-muted-foreground mt-1">
                {search || filtroDoc !== '__all__' || filtroStato !== '__all__' || soloAlLavoro || soloDurcInScadenza
                  ? tr("Nessun risultato per i filtri selezionati.")
                  : tr("Aggiungi il primo subappaltatore con il pulsante in alto.")}
              </p>
              {(search || filtroDoc !== '__all__' || filtroStato !== '__all__' || soloAlLavoro || soloDurcInScadenza) && (
                <button type="button" className="mt-2 text-sm font-medium text-orange-700 hover:underline dark:text-orange-300" onClick={togliFiltri}>{tr("Togli i filtri")}</button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : vista === 'lavoro' ? (
        <VistaPerLavoro ditte={filtered} info={info} oggi={oggi} />
      ) : vista === 'zona' ? (
        <VistaPerZona ditte={filtered} info={info} oggi={oggi} />
      ) : vista === 'cantieri' ? (
        <VistaCantieri ditte={filtered} contratti={contratti} oggi={oggi} vedeImporti={canViewCosts} />
      ) : (
        <>
        {/* Elenco consultabile anche da telefono. */}
        <Card>
          <CardContent className="p-0">
            {erroreContratti && <div role="alert" className="p-2 text-sm">{tr("Commesse e importi non disponibili.")} <Button variant="link" onClick={() => void rileggiContratti()}>{tr("Riprova")}</Button></div>}
            <div className="flex justify-end px-3 pt-2"><SceltaColonne colonne={colonneSub.scelta} compatto /></div>
            <BarraScorrimentoOrizzontale contenitore={contenitore} className="mx-3" />
            <div>
              <Table wrapperRef={setContenitore} className="whitespace-nowrap [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allVisibleSelected}
                        onCheckedChange={toggleAllVisible}
                        aria-label={tr("Seleziona tutti")}
                      />
                    </TableHead>
                    {colonneSub.teste("h-12 px-4 align-middle font-medium text-muted-foreground")}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {colonneSub.ordina(filtered).map((sub) => (
                    <TableRow key={sub.id} className="cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-muted"
                      data-state={selected.has(sub.id) ? 'selected' : undefined}
                      onClick={(event) => {
                        if (event.target instanceof Element && event.target.closest('a, button, input, [data-row-control]')) return;
                        navigate(`/azienda/subappaltatori/${sub.id}`);
                      }}>
                      <TableCell className="w-10">
                        <Checkbox
                          checked={selected.has(sub.id)}
                          onCheckedChange={() => toggleOne(sub.id)}
                          aria-label={tr("Seleziona {ragione_sociale}", { ragione_sociale: String(sub.ragione_sociale ?? "") })}
                        />
                      </TableCell>
                      {colonneSub.celle({
                        ditta: (
                      <TableCell className="max-w-[220px]">
                        <Link to={`/azienda/subappaltatori/${sub.id}`} title={sub.ragione_sociale} className="block truncate font-semibold hover:underline">{sub.ragione_sociale}</Link>
                      </TableCell>
                        ),
                        commesse: <TableCell className="tabular-nums">{erroreContratti ? "—" : caricaContratti ? "…" : totaliDitte.get(sub.id)?.commesse.size ?? 0}</TableCell>,
                        pagato: <TableCell className="text-right tabular-nums">{erroreContratti ? "—" : caricaContratti ? "…" : formatCurrency(totaliDitte.get(sub.id)?.pagato ?? 0)}</TableCell>,
                        daPagare: <TableCell className="text-right tabular-nums">{erroreContratti ? "—" : caricaContratti ? "…" : formatCurrency(totaliDitte.get(sub.id)?.daPagare ?? 0)}</TableCell>,
                        referente: <TableCell>{sub.responsabile || "—"}</TableCell>,
                        telefono: <TableCell>{sub.telefono ? <a className="text-primary hover:underline" href={`tel:${sub.telefono}`}>{sub.telefono}</a> : "—"}</TableCell>,
                        email: <TableCell>{sub.email ? <a className="text-primary hover:underline" href={`mailto:${sub.email}`}>{sub.email}</a> : "—"}</TableCell>,
                        pec: <TableCell>{sub.pec ? <a className="text-primary hover:underline" href={`mailto:${sub.pec}`}>{sub.pec}</a> : "—"}</TableCell>,
                        tipo: <TableCell>{sub.tipo_lavori || "—"}</TableCell>,
                        piva: <TableCell>{sub.piva || "—"}</TableCell>,
                        cf: <TableCell>{sub.codice_fiscale || "—"}</TableCell>,
                        sede: <TableCell>{sub.indirizzo || "—"}</TableCell>,
                        durc: <TableCell><DurcPastiglia scadenza={sub.durc_scadenza} oggi={oggi} /></TableCell>,
                        documenti: (
                      <TableCell className="hidden lg:table-cell">
                        {docCountFor(sub) > 0 ? (
                          <Badge className="text-xs bg-green-600 text-white">
                            <FileText className="h-3 w-3 mr-1" />{docCountFor(sub)}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs text-amber-700 border-amber-200 dark:text-amber-300 dark:border-amber-500/30">
                            <FileX2 className="h-3 w-3 mr-1" />{tr("Nessuno")}
                          </Badge>
                        )}
                      </TableCell>
                        ),
                        app: (
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <AttivoToggle sub={sub} />
                          <AttivoBadge attivo={sub.campo_is_active} />
                        </div>
                      </TableCell>
                        ),
                        azioni: (
                      <TableCell className="text-right">
                        {/* Icona: il bottone «Dettaglio» con la scritta, uguale su
                            ogni riga, era la colonna più larga dopo la ditta. */}
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8" title={tr("Apri il dettaglio")}>
                          <Link to={`/azienda/subappaltatori/${sub.id}`} aria-label={tr("Apri {ragione_sociale}", { ragione_sociale: String(sub.ragione_sociale ?? "") })}>
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                        ),
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        </>
      )}

      {/* Dialog nuovo subappaltatore */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HardHat className="h-5 w-5 text-orange-500 max-sm:hidden" />
              {tr("Nuovo Subappaltatore")}
            </DialogTitle>
          </DialogHeader>

          {/* Mobile: i campi per iniziare, a due colonne; codice fiscale, PEC, sede,
              cantiere e note si completano dal dettaglio. */}
          <div className="space-y-4 max-sm:space-y-3">
            <div className="grid gap-4 sm:grid-cols-2 max-sm:grid-cols-2 max-sm:gap-3">
              <div className="space-y-1.5 sm:col-span-2 max-sm:col-span-2">
              <Label>{tr("Ragione sociale")} <span className="text-destructive">*</span></Label>
              <Input
                value={form.ragione_sociale}
                onChange={(e) => setForm(f => ({ ...f, ragione_sociale: e.target.value }))}
                placeholder={tr("Es. Rossi Costruzioni S.r.l.")}
              />
              </div>
              <div className="space-y-1.5">
                <Label>{tr("P.IVA / Codice fiscale")}</Label>
                <Input
                  value={form.piva}
                  onChange={(e) => setForm(f => ({ ...f, piva: e.target.value }))}
                  placeholder="01234567890"
                />
              </div>
              <div className="space-y-1.5">
              <Label>{tr("Tipo lavori")}</Label>
              {/* I suggerimenti tengono insieme le ditte dello stesso lavoro nella vista «Per lavoro» */}
              <Input
                list="tipi-lavoro-suggeriti"
                value={form.tipo_lavori}
                onChange={(e) => setForm(f => ({ ...f, tipo_lavori: e.target.value }))}
                placeholder={tr("Es. Impianti elettrici")}
              />
              <datalist id="tipi-lavoro-suggeriti">
                {CATEGORIE_SUGGERITE.map((c) => <option key={c} value={c} />)}
              </datalist>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tr("Responsabile")}</Label>
                <Input
                  value={form.responsabile}
                  onChange={(e) => setForm(f => ({ ...f, responsabile: e.target.value }))}
                  placeholder={tr("Nome cognome")}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{tr("Telefono")}</Label>
                <Input
                  value={form.telefono}
                  onChange={(e) => setForm(f => ({ ...f, telefono: e.target.value }))}
                  placeholder="+39 ..."
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm(f => ({ ...f, email: e.target.value }))}
                  placeholder="amministrazione@azienda.it"
                />
              </div>
              <div className="space-y-1.5 max-sm:hidden">
                <Label>PEC</Label>
                <Input
                  type="email"
                  value={form.pec}
                  onChange={(e) => setForm(f => ({ ...f, pec: e.target.value }))}
                  placeholder="azienda@pec.it"
                />
              </div>
              <div className="space-y-1.5 sm:hidden">
                <Label>{tr("Scadenza DURC")}</Label>
                <Input
                  type="date"
                  max={DATA_MASSIMA}
                  value={form.durc_scadenza}
                  onChange={(e) => setForm(f => ({ ...f, durc_scadenza: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Codice Fiscale")}</Label>
              <Input
                value={form.codice_fiscale}
                onChange={(e) => setForm(f => ({ ...f, codice_fiscale: e.target.value }))}
                placeholder={tr("Es. RSSMRA80A01H501U (utile per ditte individuali)")}
              />
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label htmlFor="subappaltatore-indirizzo">{tr("Indirizzo sede")}</Label>
              <CampoIndirizzo
                id="subappaltatore-indirizzo"
                value={form.indirizzo}
                onChange={(v) => setForm(f => ({ ...f, indirizzo: v }))}
                placeholder={tr("Via Roma 1, 35100 Padova (PD)")}
              />
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Scadenza DURC")}</Label>
              <Input
                type="date"
                max={DATA_MASSIMA}
                value={form.durc_scadenza}
                onChange={(e) => setForm(f => ({ ...f, durc_scadenza: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Cantiere / Ordine")}</Label>
              <Select
                value={form.ordine_id || 'none'}
                onValueChange={(v) => setForm(f => ({ ...f, ordine_id: v === 'none' ? '' : v }))}
              >
                <SelectTrigger><SelectValue placeholder={tr("Nessun ordine")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{tr("Nessun ordine")}</SelectItem>
                  {ordini.map((o: any) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.order_code ? `#${o.order_code} — ` : ''}{o.description?.substring(0, 40)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 max-sm:hidden">
              <Label>{tr("Note")}</Label>
              <Input
                value={form.note}
                onChange={(e) => setForm(f => ({ ...f, note: e.target.value }))}
                placeholder={tr("Note operative, condizioni, referente amministrativo...")}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" className="max-sm:hidden" onClick={() => setDialogOpen(false)} disabled={createMutation.isPending}>
              {tr("Annulla")}
            </Button>
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !form.ragione_sociale.trim()}
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tr("Aggiungi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Filtri su telefono: documenti, stato e DURC a pillole. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={nFiltriMobile}
        onAzzera={() => { setFiltroDoc('__all__'); setFiltroStato('__all__'); setSoloDurcInScadenza(false); }}
        risultati={filtered.length}
      >
        <PilloleFiltro
          titolo={tr("Documenti")}
          valore={filtroDoc}
          onScegli={setFiltroDoc}
          scelte={[
            { value: '__all__', label: tr("Tutti") },
            { value: '__con__', label: tr("Con documenti") },
            { value: '__senza__', label: tr("Da completare") },
          ]}
        />
        <PilloleFiltro
          titolo="DURC"
          valore={soloDurcInScadenza ? 'scadenza' : 'tutti'}
          onScegli={(v) => setSoloDurcInScadenza(v === 'scadenza')}
          scelte={[
            { value: 'tutti', label: tr("Tutti") },
            { value: 'scadenza', label: tr("Scaduto o in scadenza") },
          ]}
        />
        <PilloleFiltro
          titolo={tr("Stato")}
          valore={filtroStato}
          onScegli={setFiltroStato}
          scelte={[
            { value: '__all__', label: tr("Tutti") },
            { value: '__active__', label: tr("Attivi") },
            { value: '__inactive__', label: tr("Non attivi") },
            { value: 'attivo', label: tr("Contratto attivo") },
            { value: 'sospeso', label: tr("Sospeso") },
            { value: 'completato', label: tr("Completato") },
          ]}
        />
      </PannelloFiltri>

      {/* Conferma eliminazione in blocco */}
      <Dialog open={confermaEliminaBulk} onOpenChange={setConfermaEliminaBulk}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Eliminare {size} subappaltatori?", { size: String(selected.size ?? "") })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {tr("Verranno rimossi dalla lista subappaltatori. L'anagrafica resta salvata; i documenti caricati sulla scheda vengono eliminati con lei. Se ci sono contratti di subappalto collegati la cancellazione si ferma. L'azione non è annullabile.")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfermaEliminaBulk(false)}>{tr("Annulla")}</Button>
            <Button
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => bulkDeleteMutation.mutate()}
              disabled={bulkDeleteMutation.isPending}
            >
              {bulkDeleteMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Trash2 className="h-4 w-4 mr-1.5" />{tr("Elimina")}</>}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
