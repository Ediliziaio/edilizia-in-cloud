/**
 * AdminArticleTemplates — la «Libreria listino» del super admin: quello che si
 * dà pronto alle aziende, in tre schede.
 *
 *  - Modelli di area (25/09/2026): un'area intera — tipologie, prodotti con
 *    foto e schede, varianti — presa dal listino di un'azienda e installabile
 *    in un'altra come copia sua (ModelliAreaTab, listino_modelli_area).
 *  - Prodotti singoli: la libreria GLOBALE dei template articoli
 *    (`article_family_templates`) che le aziende importano dal Listino con
 *    «Importa → Modelli pronti». Qui si vedono TUTTI (anche disattivati), si
 *    cercano, si modificano metadati e GRIGLIA PREZZI, si attivano, duplicano,
 *    eliminano, e si importano in blocco le librerie base e fornitore.
 *  - Marche e serie dei serramenti (LibreriaMarcheSerie).
 *
 * RLS: select/insert/update/delete riservati a super_admin (policy aft_*).
 */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  Boxes, Check, Plus, Pencil, Copy, Trash2, Download, Loader2, Grid3x3,
  Image as ImageIcon, X, Minus, ChevronRight, Layers, Library, Tags, MoreHorizontal,
} from "lucide-react";
import { GlobalPhotoLibraryPicker } from "@/components/admin/GlobalPhotoLibraryPicker";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { LibreriaMarcheSerie } from "@/components/admin/LibreriaMarcheSerie";
import { ImportaCatalogoProntoDialog } from "@/components/admin/listino/ImportaCatalogoProntoDialog";
import { ModelliAreaTab } from "@/components/admin/listino/ModelliAreaTab";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { InterruttoreConferma } from "@/components/admin/InterruttoreConferma";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FILTRO_VUOTO, MODALITA_PREZZO, categorieProdotti, etichettaModalita, etichettaSlug, filtraProdotti,
  gruppiProdotti, testoConteggio, type FiltroProdotti, type ProdottoLibreria,
} from "@/lib/listino/prodottiLibreria";
import { CATALOGHI_PRONTI, preparaModelloArea, preparaVoce, type CatalogoPronto, type VocePronta } from "@/lib/listino/cataloghiPronti";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import type { Json, TablesInsert } from "@/integrations/supabase/types";
import { useLibreriaMarche } from "@/hooks/useLibreriaMarche";
import { useModelliArea } from "@/hooks/useModelliArea";
import { useIsMobile } from "@/hooks/use-mobile";
import { VERTICALI_GALLERIA } from "@/lib/verticalMapping";
import { cn } from "@/lib/utils";
interface GridDefault { xs: number[]; ys: number[]; m: (number | null)[][] }

interface Template {
  id: string;
  nome: string;
  descrizione: string | null;
  vertical_slug: string;
  categoria_slug: string | null;
  tipologia: string | null;
  tags: string[] | null;
  modalita_prezzo_base: string | null;
  prezzo_base_vendita: number | null;
  vat_rate: number | null;
  unit_of_measure: string | null;
  griglia_asse_x_label: string | null;
  griglia_asse_y_label: string | null;
  griglia_unita: string | null;
  griglia_default: GridDefault | null;
  image_url: string | null;
  is_active: boolean;
  sort_order: number | null;
}

/** «serramenti» → «Serramenti», con l'etichetta che vede l'azienda. */
const etichettaVerticale = (slug: string) =>
  VERTICALI_GALLERIA.find((v) => v.value === slug)?.label ?? etichettaSlug(slug);

const SCHEDE = ["aree", "prodotti", "marche"] as const;
type Scheda = (typeof SCHEDE)[number];

/** Cosa c'è nella scheda aperta, su una riga: niente riquadri in più sopra gli elenchi. */
const SPIEGAZIONE: Record<Scheda, string> = {
  aree: "Le aziende possono importare e modificare una copia dei modelli di area.",
  prodotti: "I prodotti visibili sono disponibili alle aziende in «Importa → Modelli pronti».",
  marche: "Marche e serie di profilo disponibili per i serramenti.",
};

export default function AdminArticleTemplates() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const telefono = useIsMobile();
  // La scheda aperta sta nell'indirizzo: si ricarica e si linka.
  const [parametri, setParametri] = useSearchParams();
  const richiesta = parametri.get("scheda");
  const scheda: Scheda = SCHEDE.includes(richiesta as Scheda) ? (richiesta as Scheda) : "aree";
  const cambiaScheda = (v: string) =>
    setParametri(
      (prima) => {
        const dopo = new URLSearchParams(prima);
        if (v === "aree") dopo.delete("scheda");
        else dopo.set("scheda", v);
        return dopo;
      },
      { replace: true },
    );
  const [filtro, setFiltro] = useState<FiltroProdotti>(FILTRO_VUOTO);
  const cambiaFiltro = (patch: Partial<FiltroProdotti>) => setFiltro((f) => ({ ...f, ...patch }));
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [catalogo, setCatalogo] = useState<CatalogoPronto | null>(null);
  const modelloArea = scheda === "aree";
  // Le stesse letture delle schede: servono ai numeri in testata e a sapere quali cataloghi sono già modelli.
  const modelli = useModelliArea().data;
  const marche = useLibreriaMarche().data;

  // Lista LEGGERA: solo colonne necessarie, niente jsonb pesanti (griglia/assi).
  const { data: templates = [], isLoading, isFetching, isError, error: listError, refetch } = useQuery({
    queryKey: ["admin-article-templates"],
    queryFn: () => loadCatalogPages<ProdottoLibreria>((from, to) => supabase
      .from("article_family_templates")
      .select("id,nome,vertical_slug,categoria_slug,tipologia,tags,modalita_prezzo_base,image_url,is_active,sort_order")
      .order("vertical_slug")
      .order("sort_order")
      .order("nome")
      .order("id")
      .range(from, to)),
  });

  const settori = useMemo(() => [...new Set(templates.map((t) => t.vertical_slug))]
    .sort((a, b) => etichettaVerticale(a).localeCompare(etichettaVerticale(b), "it")), [templates]);
  const categorie = useMemo(() => categorieProdotti(
    filtro.settore ? templates.filter((t) => t.vertical_slug === filtro.settore) : templates,
  ), [templates, filtro.settore]);
  const nascosti = useMemo(() => templates.filter((t) => !t.is_active).length, [templates]);
  const filtered = useMemo(() => filtraProdotti(templates, filtro), [templates, filtro]);
  // Raggruppamento per verticale → categoria (collassabile): scala a centinaia di prodotti.
  const groups = useMemo(() => gruppiProdotti(filtered), [filtered]);
  const piuVerticali = new Set(groups.map((g) => g.verticale)).size > 1;
  const filtriAttivi = filtro.cerca.trim() !== "" || filtro.categoria !== null || filtro.tag !== null || filtro.soloSpenti || !!filtro.settore || !!filtro.modalita;

  const toggleGroup = (key: string) =>
    setCollapsed((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.chiave));
  const toggleAll = () => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.chiave)));

  const importLibrary = useMutation({
    mutationFn: async ({
      voci, visibili, conPrezzi, modello,
    }: { voci: VocePronta[]; visibili: boolean; conPrezzi: boolean; modello: CatalogoPronto | null }) => {
      if (modello) {
        const riga = await preparaModelloArea(modello, voci, visibili, conPrezzi);
        const { data, error } = await supabase
          .from("listino_modelli_area")
          .upsert(riga, { onConflict: "id", ignoreDuplicates: true })
          .select("id");
        if (error?.code === "23505") throw new Error(`Esiste già un modello «${modello.nome}».`);
        if (error) throw new Error(error.message);
        return { modello: modello.nome, aggiunte: data.length, giaPresenti: 0, visibili };
      }
      const righe: TablesInsert<"article_family_templates">[] = voci.map((voce) => {
        const { assi_default, ...riga } = preparaVoce(voce, visibili, conPrezzi);
        return { ...riga, assi_default: assi_default as unknown as Json };
      });
      const { data, error } = await supabase
        .from("article_family_templates")
        .upsert(righe, { onConflict: "id", ignoreDuplicates: true })
        .select("id");
      if (error) throw new Error(error.message);
      return { modello: null, aggiunte: data.length, giaPresenti: righe.length - data.length, visibili };
    },
    onSuccess: async ({ modello, aggiunte, giaPresenti, visibili }) => {
      if (modello) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["listino-modelli-area"] }),
          qc.invalidateQueries({ queryKey: ["listino-modelli-disponibili"] }),
        ]);
        if (aggiunte === 0) toast.info(`Il modello «${modello}» è già presente`);
        else toast.success(`Modello «${modello}» salvato`, { description: visibili ? "Visibile alle aziende." : "Salvato come nascosto." });
        setCatalogo(null);
        return;
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-article-templates"] }),
        qc.invalidateQueries({ queryKey: ["article-family-templates"] }),
      ]);
      toast.success(`${aggiunte} voci aggiunte`, {
        description: [
          aggiunte > 0 ? (visibili ? "Visibili alle aziende." : "Salvate come nascoste.") : null,
          giaPresenti > 0 ? `${giaPresenti} già in libreria.` : null,
        ].filter(Boolean).join(" "),
      });
      setCatalogo(null);
    },
    onError: (e: unknown) => {
      void qc.invalidateQueries({ queryKey: ["admin-article-templates"] });
      toast.error("Catalogo non aggiunto", { description: (e as Error).message });
    },
  });

  const del = useMutation({
    mutationFn: async (t: ProdottoLibreria) => {
      const { error } = await supabase.from("article_family_templates").delete().eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: (_d, t) => {
      toast.success(`«${t.nome}» eliminato`);
      qc.invalidateQueries({ queryKey: ["admin-article-templates"] });
    },
    onError: (e: unknown) => toast.error("Prodotto non eliminato", { description: (e as Error).message }),
  });

  // Le aziende importano una COPIA (import_article_family_template): nessun
  // legame col modello, quindi eliminarlo non tocca i loro listini.
  const eliminaProdotto = async (t: ProdottoLibreria) => {
    const ok = await confirm({
      title: `Eliminare «${t.nome}»?`,
      description:
        "Sparisce dalla libreria. Le aziende che l'hanno già preso tengono il loro prodotto: è una copia loro. Per toglierlo solo alla vista delle aziende basta spegnere «Visibile».",
      confirmLabel: "Elimina",
      variant: "destructive",
    });
    if (ok) del.mutate(t);
  };

  // Spento = le aziende non lo vedono (policy article_family_templates_lettura_authenticated).
  const toggleActive = useMutation({
    mutationFn: async (t: ProdottoLibreria) => {
      const { error } = await supabase
        .from("article_family_templates")
        .update({ is_active: !t.is_active })
        .eq("id", t.id);
      if (error) throw error;
    },
    onSuccess: (_d, t) => {
      toast.success(t.is_active ? `«${t.nome}» è nascosto alle aziende` : `«${t.nome}» è visibile alle aziende`);
      qc.invalidateQueries({ queryKey: ["admin-article-templates"] });
    },
    onError: (e: unknown) => toast.error("Non salvato", { description: (e as Error).message }),
  });

  const duplicate = useMutation({
    mutationFn: async (id: string) => {
      // Carica la riga COMPLETA (con griglia/assi) prima di duplicare.
      const { data: full, error: e1 } = await supabase
        .from("article_family_templates").select("*").eq("id", id).single();
      if (e1) throw e1;
      const { id: _id, sort_order: _so, created_at: _ca, updated_at: _ua, created_by: _cb, ...rest } =
        (full ?? {}) as Record<string, unknown>;
      void _id; void _so; void _ca; void _ua; void _cb;
      const { error } = await supabase
        .from("article_family_templates")
        .insert({ ...rest, nome: `${(rest as { nome?: string }).nome ?? "Prodotto"} (copia)`, is_active: false } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Copia creata, nascosta alle aziende", { description: "Accendi «Visibile» quando è pronta." });
      qc.invalidateQueries({ queryKey: ["admin-article-templates"] });
    },
    onError: (e: unknown) => toast.error("Copia non creata", { description: (e as Error).message }),
  });

  const azioniProdotto = (t: ProdottoLibreria) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Altre azioni per ${t.nome}`}><MoreHorizontal className="h-4 w-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setEditingId(t.id)}><Pencil className="mr-2 h-4 w-4" /> Modifica</DropdownMenuItem>
        <DropdownMenuItem disabled={duplicate.isPending} onSelect={() => duplicate.mutate(t.id)}><Copy className="mr-2 h-4 w-4" /> Duplica</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void eliminaProdotto(t)}><Trash2 className="mr-2 h-4 w-4" /> Elimina</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const visibile = (t: ProdottoLibreria) => (
    <InterruttoreConferma acceso={t.is_active} disabled={toggleActive.isPending} onConferma={() => toggleActive.mutate(t)} nome={`${t.nome}: visibile alle aziende`}
      testo={(mostra) => ({
        titolo: `${mostra ? "Mostrare" : "Nascondere"} «${t.nome}»?`,
        chi: "tutte le aziende.",
        effetto: mostra ? "lo trovano fra i modelli pronti da importare nel listino." : "non lo trovano più fra i modelli da importare. Chi l’ha già preso tiene il suo.",
        conferma: mostra ? "Mostra a tutte" : "Nascondi a tutte",
      })} />
  );
  const nomeProdotto = (t: ProdottoLibreria) => (
    <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setEditingId(t.id)} aria-label={`Modifica ${t.nome}`}>
      <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/40", !t.is_active && "opacity-60")}>
        {t.image_url ? <img src={t.image_url} alt="" className="h-full w-full object-contain" loading="lazy" /> : <ImageIcon className="h-4 w-4 text-muted-foreground/50" />}
      </span>
      <span className="min-w-0">
        <span className={cn("block text-sm font-medium max-md:line-clamp-2 max-md:break-words md:truncate", !t.is_active && "text-muted-foreground")}>{t.nome}</span>
        <span className="block text-xs text-muted-foreground md:hidden">
          {[t.tipologia, t.modalita_prezzo_base && etichettaModalita(t.modalita_prezzo_base), !t.is_active && "nascosto"].filter(Boolean).join(" · ")}
        </span>
      </span>
    </button>
  );
  const testataGruppo = (g: (typeof groups)[number]) => {
    const aperto = !collapsed.has(g.chiave);
    return (
      <button type="button" onClick={() => toggleGroup(g.chiave)} aria-expanded={aperto} className="flex w-full items-center gap-2 text-left text-xs font-semibold">
        <ChevronRight aria-hidden="true" className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", aperto && "rotate-90")} />
        {etichettaSlug(g.categoria)}{piuVerticali && ` · ${etichettaVerticale(g.verticale)}`} · {g.prodotti.length}
      </button>
    );
  };

  return (
    <PaginaAzienda titolo="Libreria listino" icona={Library} schede={{
      label: "Sezioni della libreria", scelta: scheda, onCambia: cambiaScheda,
      voci: [
        { id: "aree", label: "Modelli di area", icon: Layers },
        { id: "prodotti", label: "Prodotti singoli", icon: Boxes },
        { id: "marche", label: "Marche e serie", icon: Tags },
      ],
    }}>
      <NumeriPagina numeri={[
        { nome: "Modelli di area", valore: modelli?.length ?? "—" },
        { nome: "Prodotti singoli", valore: isLoading || isError ? "—" : templates.length },
        { nome: "Marche", valore: marche?.marche.length ?? "—" },
        { nome: "Serie", valore: marche?.serie.length ?? "—" },
      ]} />

      <TabsContent value={scheda} className="mt-0 space-y-3">
        <p className="text-xs text-muted-foreground max-sm:hidden">{SPIEGAZIONE[scheda]}</p>

        {scheda === "aree" && <>
          <ModelliAreaTab />
          <section aria-labelledby="cataloghi-pronti" className="space-y-1.5">
            <h2 id="cataloghi-pronti" className="text-sm font-semibold">Cataloghi pronti da trasformare in modello</h2>
            <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 xl:grid-cols-3">
              {CATALOGHI_PRONTI.filter((item) => item.fonte === "base").map((item) => {
                const pronto = modelli?.some((m) => m.nome === item.nome);
                return (
                  <li key={item.id} className="bg-card sm:max-xl:last:odd:col-span-2">
                    <button type="button" disabled={pronto} onClick={() => setCatalogo(item)}
                      className="flex h-full w-full items-center gap-3 px-3 py-2 text-left transition-colors enabled:hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm font-medium", pronto && "text-muted-foreground")}>{item.nome}</span>
                        <span className="block text-xs text-muted-foreground">{pronto ? "Già tra i modelli" : item.descrizione}</span>
                      </span>
                      {pronto
                        ? <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                        : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>}

        {/* Il livello sopra le tipologie: la marca e la serie di profilo, che è
            il modo in cui un serramentista descrive davvero il suo listino. */}
        {scheda === "marche" && <LibreriaMarcheSerie />}

        {scheda === "prodotti" && <>
          <ComandiPagina
            // I cataloghi interi si aggiungono dal computer.
            azioni={<Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={() => setCatalogo(CATALOGHI_PRONTI[0])}><Download aria-hidden="true" /> Aggiungi un catalogo</Button>}
            nuovo={{ etichetta: "Nuovo prodotto", breve: "Nuovo", onClick: () => setCreatingNew(true) }}
          />
          <BarraElenco label="Cerca e filtra i prodotti" classeFiltri={FILTRI_A_CAPO} destra={<>
            <p role="status" className="text-xs text-muted-foreground">{isLoading ? "Caricamento prodotti…" : isError ? "Prodotti" : testoConteggio(filtered.length, groups.length)}</p>
            {groups.length > 1 && <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={toggleAll}>{allCollapsed ? "Apri tutte" : "Chiudi tutte"}</Button>}
          </>}>
            <CampoRicerca rigaIntera etichetta="Cerca un prodotto" placeholder="Cerca per nome, codice, tag…" valore={filtro.cerca} onCambia={(cerca) => cambiaFiltro({ cerca })} />
            {(settori.length > 1 || filtro.settore) && (
              <Select value={filtro.settore ?? "tutti"} onValueChange={(value) => cambiaFiltro({ settore: value === "tutti" ? null : value, categoria: null })}>
                <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Settore del prodotto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">Tutti i settori</SelectItem>
                  {settori.map((settore) => <SelectItem key={settore} value={settore}>{etichettaVerticale(settore)}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {(categorie.length > 1 || filtro.categoria) && (
              <Select value={filtro.categoria ?? "tutte"} onValueChange={(value) => cambiaFiltro({ categoria: value === "tutte" ? null : value })}>
                <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Categoria del prodotto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutte">Tutte le categorie</SelectItem>
                  {categorie.map((c) => <SelectItem key={c.slug} value={c.slug}>{etichettaSlug(c.slug)} ({c.conta})</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={filtro.modalita ?? "tutte"} onValueChange={(value) => cambiaFiltro({ modalita: value === "tutte" ? null : value })}>
              <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Modalità prezzo del prodotto"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutte">Tutti i tipi di prezzo</SelectItem>
                {MODALITA_PREZZO.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {(nascosti > 0 || filtro.soloSpenti) && (
              <Select value={filtro.soloSpenti ? "nascosti" : "tutti"} onValueChange={(value) => cambiaFiltro({ soloSpenti: value === "nascosti" })}>
                <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Visibilità del prodotto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">Visibili e nascosti</SelectItem>
                  <SelectItem value="nascosti">Nascosti ({nascosti})</SelectItem>
                </SelectContent>
              </Select>
            )}
            {filtro.tag && (
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => cambiaFiltro({ tag: null })} aria-label={`Togli il filtro ${filtro.tag}`}>
                Tag «{filtro.tag}» <X aria-hidden="true" />
              </Button>
            )}
            {filtriAttivi && <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setFiltro(FILTRO_VUOTO)}>Togli i filtri</Button>}
          </BarraElenco>

          {(!isLoading || groups.length > 0) && <Card className="overflow-hidden">
            <CardContent className="p-0">
              {groups.length > 0 && (telefono ? groups.map((g) => (
                <section key={g.chiave}>
                  <div className="border-b bg-muted/40 px-3 py-2">{testataGruppo(g)}</div>
                  {!collapsed.has(g.chiave) && (
                    <ul className="divide-y">
                      {g.prodotti.map((t) => <li key={t.id} className="flex items-center gap-2 px-3 py-2">{nomeProdotto(t)}{visibile(t)}{azioniProdotto(t)}</li>)}
                    </ul>
                  )}
                </section>
              )) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Prodotto</TableHead>
                      <TableHead>Codice</TableHead>
                      <TableHead>Prezzo</TableHead>
                      <TableHead>Tag</TableHead>
                      <TableHead>Visibile</TableHead>
                      <TableHead className="sticky right-0 w-12 bg-slate-50 dark:bg-card"><span className="sr-only">Azioni</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  {groups.map((g) => (
                    <TableBody key={g.chiave}>
                      <TableRow className="bg-muted/40 hover:bg-muted/60"><TableCell colSpan={6} className="py-1.5">{testataGruppo(g)}</TableCell></TableRow>
                      {!collapsed.has(g.chiave) && g.prodotti.map((t) => (
                        <TableRow key={t.id} className="whitespace-nowrap">
                          <TableCell className="max-w-96 py-1.5" title={t.nome}>{nomeProdotto(t)}</TableCell>
                          <TableCell className="py-1.5 font-mono text-xs text-muted-foreground">{t.tipologia || "—"}</TableCell>
                          <TableCell className="py-1.5 text-muted-foreground">{etichettaModalita(t.modalita_prezzo_base) || "—"}</TableCell>
                          {/* I tag filtrano l'elenco: al posto della tendina con cinquanta voci. */}
                          <TableCell className="py-1.5">
                            <div className="flex gap-1">
                              {(t.tags ?? []).slice(0, 3).map((x) => (
                                <button key={x} type="button" onClick={() => cambiaFiltro({ tag: filtro.tag === x ? null : x })} title={`Solo i prodotti con «${x}»`} aria-pressed={filtro.tag === x}
                                  className={cn("rounded-full border px-2 py-0.5 text-[11px] transition-colors", filtro.tag === x ? "border-orange-200 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground")}>
                                  {x}
                                </button>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="py-1.5">{visibile(t)}</TableCell>
                          <TableCell className="sticky right-0 bg-card py-1.5">{azioniProdotto(t)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  ))}
                </Table>
              ))}
              {/* Errore di caricamento ONESTO: prima un fetch fallito al primo load
                  mostrava l'empty-state "Nessun template" (data=[], niente toast). */}
              {isError && (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <p className="text-sm text-destructive">
                    Non riesco a caricare i prodotti{listError instanceof Error ? `: ${listError.message}` : "."}
                  </p>
                  <Button size="sm" variant="outline" onClick={() => refetch()}>Riprova</Button>
                </div>
              )}
              {!isLoading && !isError && templates.length === 0 && (
                <StatoVuoto icona={Boxes} titolo="La libreria dei prodotti è vuota" testo="Parti da un catalogo base o crea il primo prodotto." />
              )}
              {!isLoading && !isError && templates.length > 0 && filtered.length === 0 && (
                <p className="py-10 text-center text-sm text-muted-foreground">Nessun prodotto con questi filtri.</p>
              )}
            </CardContent>
          </Card>}
        </>}
      </TabsContent>

      {catalogo && (
        <ImportaCatalogoProntoDialog
          key={catalogo.id}
          catalogo={catalogo}
          modelloArea={modelloArea}
          presenti={templates}
          inCorso={importLibrary.isPending}
          listaDisponibile={modelloArea || (!isFetching && !isError && !isLoading)}
          erroreLista={!modelloArea && isError}
          onRicarica={() => void refetch()}
          onCatalogo={setCatalogo}
          onChiudi={() => setCatalogo(null)}
          onImporta={(voci, visibili, conPrezzi) => importLibrary.mutate({ voci, visibili, conPrezzi, modello: modelloArea ? catalogo : null })}
        />
      )}

      {editingId && (
        <EditDialogLoader
          id={editingId}
          categorie={categorie.map((c) => c.slug)}
          onClose={() => setEditingId(null)}
          onSaved={() => {
            setEditingId(null);
            qc.invalidateQueries({ queryKey: ["admin-article-templates"] });
            // ATTENZIONE: la chiave del DETTAGLIO è al singolare ("…-template") —
            // NON è un prefisso della lista, quindi va invalidata a parte. Senza,
            // riaprire lo stesso template entro lo staleTime serviva la versione
            // vecchia e un secondo salvataggio poteva annullare le modifiche.
            qc.invalidateQueries({ queryKey: ["admin-article-template"] });
          }}
        />
      )}
      {creatingNew && (
        <EditDialog
          template={BLANK_TEMPLATE}
          categorie={categorie.map((c) => c.slug)}
          onClose={() => setCreatingNew(false)}
          onSaved={() => { setCreatingNew(false); qc.invalidateQueries({ queryKey: ["admin-article-templates"] }); }}
        />
      )}
    </PaginaAzienda>
  );
}

const BLANK_TEMPLATE: Template = {
  id: "", nome: "", descrizione: "", vertical_slug: "serramenti", categoria_slug: "",
  tipologia: "", tags: [], modalita_prezzo_base: "griglia", prezzo_base_vendita: 0,
  vat_rate: 22, unit_of_measure: "pz", griglia_asse_x_label: "Larghezza (mm)",
  griglia_asse_y_label: "Altezza (mm)", griglia_unita: "mm", griglia_default: null,
  image_url: null, is_active: true, sort_order: 0,
};

/** Carica la riga COMPLETA on-demand (con griglia_default/assi) e apre l'editor. */
function EditDialogLoader({ id, categorie, onClose, onSaved }: { id: string; categorie: string[]; onClose: () => void; onSaved: () => void }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin-article-template", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("article_family_templates").select("*").eq("id", id).single();
      if (error) throw error;
      return data as unknown as Template;
    },
  });
  if (isLoading || isError || !data) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>{isError ? "Errore" : "Carico il prodotto…"}</DialogTitle></DialogHeader>
          <div className="py-6 flex items-center justify-center">
            {isError
              ? <span className="text-sm text-destructive">Non riesco a caricare il prodotto.</span>
              : <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />}
          </div>
        </DialogContent>
      </Dialog>
    );
  }
  return <EditDialog template={data} categorie={categorie} onClose={onClose} onSaved={onSaved} />;
}

function EditDialog({ template, categorie, onClose, onSaved }: {
  template: Template; categorie: string[]; onClose: () => void; onSaved: () => void;
}) {
  const isNew = !template.id;
  const [f, setF] = useState<Template>(template);
  const set = <K extends keyof Template>(k: K, v: Template[K]) => setF((p) => ({ ...p, [k]: v }));
  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  // Un verticale salvato fuori elenco resta scelto, invece di sparire dalla tendina.
  const verticali = !f.vertical_slug || VERTICALI_GALLERIA.some((v) => v.value === f.vertical_slug)
    ? VERTICALI_GALLERIA
    : [...VERTICALI_GALLERIA, { value: f.vertical_slug, label: etichettaSlug(f.vertical_slug) }];

  const [griglia, setGriglia] = useState(() => {
    const xs = template.griglia_default?.xs ?? [];
    const ys = template.griglia_default?.ys ?? [];
    return {
      xs, ys,
      valori: ys.map((_, i) => xs.map((_, j) => String(template.griglia_default?.m?.[i]?.[j] ?? ""))),
    };
  });
  const { xs, ys, valori } = griglia;
  const setX = (j: number, v: number) => setGriglia((g) => ({ ...g, xs: g.xs.map((x, k) => k === j ? v : x) }));
  const setY = (i: number, v: number) => setGriglia((g) => ({ ...g, ys: g.ys.map((y, k) => k === i ? v : y) }));
  const addCol = () => setGriglia((g) => ({
    ...g,
    xs: [...g.xs, g.xs.length ? g.xs.at(-1)! + 50 : 1000],
    valori: g.valori.map((riga) => [...riga, ""]),
  }));
  const addRow = () => setGriglia((g) => ({
    ...g,
    ys: [...g.ys, g.ys.length ? g.ys.at(-1)! + 50 : 1000],
    valori: [...g.valori, g.xs.map(() => "")],
  }));
  const removeCol = (j: number) => setGriglia((g) => ({
    ...g, xs: g.xs.filter((_, k) => k !== j), valori: g.valori.map((riga) => riga.filter((_, k) => k !== j)),
  }));
  const removeRow = (i: number) => setGriglia((g) => ({
    ...g, ys: g.ys.filter((_, k) => k !== i), valori: g.valori.filter((_, k) => k !== i),
  }));
  const createGrid = () => setGriglia({ xs: [1000], ys: [1000], valori: [[""]] });
  const buildGrid = (): GridDefault | null => {
    if (f.modalita_prezzo_base !== "griglia" || !xs.length || !ys.length) return null;
    const m = valori.map((riga) => riga.map((valore) => {
      const prezzo = Number(valore.trim().replace(",", "."));
      return valore.trim() && Number.isFinite(prezzo) ? prezzo : null;
    }));
    return { xs, ys, m };
  };

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        nome: f.nome, descrizione: f.descrizione, vertical_slug: f.vertical_slug,
        categoria_slug: f.categoria_slug, tipologia: f.tipologia, tags: f.tags,
        modalita_prezzo_base: f.modalita_prezzo_base, prezzo_base_vendita: f.prezzo_base_vendita,
        vat_rate: f.vat_rate, unit_of_measure: f.unit_of_measure,
        griglia_asse_x_label: f.griglia_asse_x_label, griglia_asse_y_label: f.griglia_asse_y_label,
        griglia_unita: f.griglia_unita, griglia_default: buildGrid() as never, image_url: f.image_url, is_active: f.is_active,
      };
      if (isNew) {
        const { error } = await supabase.from("article_family_templates").insert(payload as never);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("article_family_templates").update(payload as never).eq("id", template.id);
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success(isNew ? `«${f.nome}» aggiunto alla libreria` : `«${f.nome}» salvato`); onSaved(); },
    onError: (e: unknown) => toast.error("Non salvato", { description: (e as Error).message }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      {/* minmax(0,1fr): senza, la riga della foto allargava il dialogo oltre lo schermo del telefono. */}
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>{isNew ? "Nuovo prodotto" : "Modifica prodotto"}</DialogTitle>
          <DialogDescription>
            Le aziende lo prendono con «Importa → Modelli pronti» e ne ricevono una copia loro: quello che cambi qui vale
            per chi lo prende dopo.
          </DialogDescription>
        </DialogHeader>

        {/* Foto */}
        <div className="flex items-start gap-4">
          <div className="h-24 w-24 rounded-lg border bg-muted/40 overflow-hidden flex items-center justify-center shrink-0">
            {f.image_url
              ? <img src={f.image_url} alt="Anteprima" className="w-full h-full object-contain" />
              : <ImageIcon className="h-8 w-8 text-muted-foreground" />}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <Label>Foto prodotto</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPhotoPickerOpen(true)}>
                <ImageIcon className="h-4 w-4 mr-2" /> Scegli dalla libreria
              </Button>
              {f.image_url && (
                <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => set("image_url", null)}>
                  <X className="h-4 w-4 mr-1" /> Rimuovi
                </Button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">Foto salvate nella libreria globale con un nome, riutilizzabili su altri articoli.</p>
          </div>
        </div>
        <GlobalPhotoLibraryPicker
          open={photoPickerOpen}
          onOpenChange={setPhotoPickerOpen}
          defaultVertical={f.vertical_slug}
          onSelect={(p) => set("image_url", p.url)}
        />

        {/* Verticale e modalità si scelgono da un elenco: la modalità ha un CHECK nel
            database, e un verticale fuori elenco l'azienda non lo trova nel filtro. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2"><Label htmlFor="prodotto-nome">Nome</Label><Input id="prodotto-nome" value={f.nome} onChange={(e) => set("nome", e.target.value)} /></div>
          <div><Label htmlFor="prodotto-codice">Codice / Tipologia</Label><Input id="prodotto-codice" value={f.tipologia ?? ""} onChange={(e) => set("tipologia", e.target.value)} /></div>
          <div>
            <Label htmlFor="prodotto-categoria">Categoria</Label>
            <Input id="prodotto-categoria" list="prodotto-categorie" placeholder="es. infissi" value={f.categoria_slug ?? ""} onChange={(e) => set("categoria_slug", e.target.value)} />
            <datalist id="prodotto-categorie">
              {categorie.map((c) => <option key={c} value={c}>{etichettaSlug(c)}</option>)}
            </datalist>
          </div>
          <div>
            <Label>Verticale</Label>
            <Select value={f.vertical_slug} onValueChange={(v) => set("vertical_slug", v)}>
              <SelectTrigger aria-label="Verticale"><SelectValue placeholder="Scegli il verticale" /></SelectTrigger>
              <SelectContent>
                {verticali.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div><Label htmlFor="prodotto-tag">Tag (separati da virgola)</Label><Input id="prodotto-tag" value={(f.tags ?? []).join(", ")} onChange={(e) => set("tags", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} /></div>
          <div className="sm:col-span-2"><Label htmlFor="prodotto-descrizione">Descrizione / note</Label><Textarea id="prodotto-descrizione" rows={2} value={f.descrizione ?? ""} onChange={(e) => set("descrizione", e.target.value)} /></div>
          <div>
            <Label>Modalità prezzo</Label>
            <Select value={f.modalita_prezzo_base ?? ""} onValueChange={(v) => set("modalita_prezzo_base", v)}>
              <SelectTrigger aria-label="Modalità prezzo"><SelectValue placeholder="Scegli come si prezza" /></SelectTrigger>
              <SelectContent>
                {MODALITA_PREZZO.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {f.modalita_prezzo_base !== "griglia" && (
            <div>
              {/* Senza griglia il prezzo è questo: prima non c'era modo di cambiarlo da qui. */}
              <Label htmlFor="prodotto-prezzo">Prezzo di vendita (€ / {f.unit_of_measure || "pz"})</Label>
              <Input
                id="prodotto-prezzo"
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={f.prezzo_base_vendita ?? ""}
                onChange={(e) => set("prezzo_base_vendita", e.target.value === "" ? null : Number(e.target.value))}
              />
            </div>
          )}
          <div><Label htmlFor="prodotto-iva">IVA %</Label><Input id="prodotto-iva" type="number" value={f.vat_rate ?? 22} onChange={(e) => set("vat_rate", Number(e.target.value))} /></div>
          <div>
            <Label htmlFor="prodotto-um">Unità di misura</Label>
            <Input id="prodotto-um" list="prodotto-unita" value={f.unit_of_measure ?? ""} onChange={(e) => set("unit_of_measure", e.target.value)} />
            <datalist id="prodotto-unita">
              {["pz", "mq", "ml", "kg", "h"].map((u) => <option key={u} value={u} />)}
            </datalist>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
            <Switch checked={f.is_active} onCheckedChange={(v) => set("is_active", v)} /> Visibile alle aziende
          </label>
        </div>

        {f.modalita_prezzo_base === "griglia" && (
          xs.length && ys.length ? (
            <div className="mt-1">
              <div className="flex items-center justify-between mb-1">
                <div className="text-sm font-medium flex items-center gap-2">
                  <Grid3x3 className="h-4 w-4" /> Griglia prezzi {xs.length}×{ys.length} — € (Larghezza × Altezza, mm)
                </div>
                <div className="flex gap-1">
                  <Button type="button" size="sm" variant="outline" className="h-7" onClick={addCol}><Plus className="h-3 w-3 mr-1" />Larghezza</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7" onClick={addRow}><Plus className="h-3 w-3 mr-1" />Altezza</Button>
                </div>
              </div>
              <div className="overflow-auto max-h-[45vh] border rounded-md">
                <table className="text-xs border-collapse">
                  <thead>
                    <tr>
                      <th className="sticky left-0 top-0 z-20 bg-muted border px-1 py-1 text-muted-foreground">A\L</th>
                      {xs.map((x, j) => (
                        <th key={j} className="sticky top-0 z-10 bg-muted border px-0.5 py-0.5">
                          <div className="flex flex-col items-center gap-0.5">
                            <input className="w-14 text-center bg-muted font-medium outline-none rounded" value={String(x)} onChange={(e) => setX(j, parseInt(e.target.value, 10) || 0)} />
                            <button type="button" className="text-destructive/70 hover:text-destructive" onClick={() => removeCol(j)} title="Rimuovi colonna"><Minus className="h-3 w-3" /></button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ys.map((y, i) => (
                      <tr key={i}>
                        <th className="sticky left-0 z-10 bg-muted border px-0.5">
                          <div className="flex items-center gap-0.5">
                            <input className="w-14 text-center bg-muted font-medium outline-none rounded" value={String(y)} onChange={(e) => setY(i, parseInt(e.target.value, 10) || 0)} />
                            <button type="button" className="text-destructive/70 hover:text-destructive" onClick={() => removeRow(i)} title="Rimuovi riga"><Minus className="h-3 w-3" /></button>
                          </div>
                        </th>
                        {xs.map((_, j) => (
                          <td key={j} className="border p-0">
                            <input
                              className="w-16 px-1 py-0.5 text-right bg-transparent focus:bg-primary/10 outline-none"
                              aria-label={`Prezzo ${xs[j]} × ${y} mm`}
                              value={valori[i]?.[j] ?? ""}
                              inputMode="decimal"
                              onChange={(e) => {
                                const v = e.target.value;
                                setGriglia((g) => {
                                  const righe = [...g.valori];
                                  righe[i] = righe[i].map((cella, k) => k === j ? v : cella);
                                  return { ...g, valori: righe };
                                });
                              }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">Celle vuote = misura non quotata. Modifica intestazioni Larghezza/Altezza o aggiungi/rimuovi con i pulsanti.</p>
            </div>
          ) : (
            <Button type="button" variant="outline" size="sm" className="mt-1 self-start" onClick={createGrid}>
              <Plus className="h-3 w-3 mr-1" /> Crea griglia prezzi L×H
            </Button>
          )
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || !f.nome.trim()}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {isNew ? "Crea" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
