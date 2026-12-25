/** I documenti che Silvio consulta per tutte le aziende (`ai_brain_documents`, ambito «universal»). */
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";

interface BrainDoc {
  id: string;
  category: string | null;
  title: string | null;
  source_type: string;
  content: string;
  metadata: Record<string, unknown>;
  ingested_at: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  "01-normativa-edilizia": "Normativa edilizia e sicurezza",
  "02-finanza-cashflow": "Finanza e cashflow",
  "03-controllo-gestione": "Controllo di gestione",
  "04-vendita-consulenziale": "Vendita consulenziale",
  "05-fiscale-compliance": "Fiscale e compliance",
  "06-hr-edile": "HR edilizia e CCNL",
  "07-strategia-imprenditoriale": "Strategia imprenditoriale",
  "08-marketing-edile": "Marketing edilizia",
  "09-tecnologie-digitalizzazione": "Tecnologie e digitalizzazione",
  "10-ai-act-governance": "AI Act e governance",
  "11-advisor-strategico": "Advisor strategico",
  normativa_sicurezza: "Normativa edilizia e sicurezza",
  normativa_fiscale: "Fiscale e compliance",
  business_finanza: "Finanza e cashflow",
  business_vendita: "Vendita consulenziale",
  business_operations: "Controllo di gestione",
  hr_ccnl: "HR edilizia e CCNL",
  uncategorized: "Senza categoria",
};

const CATEGORIES = [
  "01-normativa-edilizia",
  "02-finanza-cashflow",
  "03-controllo-gestione",
  "04-vendita-consulenziale",
  "05-fiscale-compliance",
  "06-hr-edile",
  "07-strategia-imprenditoriale",
  "08-marketing-edile",
  "09-tecnologie-digitalizzazione",
  "10-ai-act-governance",
  "11-advisor-strategico",
];

const LEGACY_CATEGORY_MAP: Record<string, string> = {
  normativa_sicurezza: "01-normativa-edilizia",
  normativa_fiscale: "05-fiscale-compliance",
  business_finanza: "02-finanza-cashflow",
  business_vendita: "04-vendita-consulenziale",
  business_operations: "03-controllo-gestione",
  hr_ccnl: "06-hr-edile",
};

const NORMATIVE_CATEGORIES = new Set(["01-normativa-edilizia", "05-fiscale-compliance", "normativa_sicurezza", "normativa_fiscale"]);
const BUSINESS_CATEGORIES = new Set([
  "02-finanza-cashflow",
  "03-controllo-gestione",
  "04-vendita-consulenziale",
  "06-hr-edile",
  "07-strategia-imprenditoriale",
  "08-marketing-edile",
  "09-tecnologie-digitalizzazione",
  "11-advisor-strategico",
  "business_finanza",
  "business_vendita",
  "business_operations",
  "hr_ccnl",
]);

function normalizeCategory(category: string | null | undefined): string {
  if (!category) return CATEGORIES[0];
  return LEGACY_CATEGORY_MAP[category] ?? (CATEGORIES.includes(category) ? category : CATEGORIES[0]);
}

export default function AdminSettingsAIKnowledge() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [search, setSearch] = useState("");
  const [categoria, setCategoria] = useState("all");
  const [editing, setEditing] = useState<BrainDoc | null>(null);
  const [creating, setCreating] = useState(false);

  const { data: docs, isLoading, error } = useQuery({
    queryKey: ["admin_brain_universal_docs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_brain_documents" as never)
        .select("id, category, title, source_type, content, metadata, ingested_at")
        .eq("scope", "universal")
        .order("category")
        .order("ingested_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as BrainDoc[];
    },
  });

  const visti = useMemo(() => {
    const q = search.toLowerCase();
    return (docs ?? []).filter((d) => (categoria === "all" || (d.category ?? "uncategorized") === categoria)
      && (!q || [d.title, d.category, d.content].some((t) => t?.toLowerCase().includes(q))));
  }, [docs, search, categoria]);

  const categorie = useMemo(() => {
    const n = new Map<string, number>();
    for (const d of docs ?? []) n.set(d.category ?? "uncategorized", (n.get(d.category ?? "uncategorized") ?? 0) + 1);
    return [...n].sort(([a], [b]) => a.localeCompare(b));
  }, [docs]);

  const reseedMut = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("ai-brain-seed-universal", { body: {} });
      if (error) throw error;
      return data;
    },
    onSuccess: (result) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = result as any;
      toast.success(`Documenti di base ricaricati: ${r.ingested} su ${r.total_corpus}`);
      qc.invalidateQueries({ queryKey: ["admin_brain_universal_docs"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("ai_brain_documents" as never).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Documento eliminato");
      qc.invalidateQueries({ queryKey: ["admin_brain_universal_docs"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <ComandiPagina
        altre={[{ etichetta: reseedMut.isPending ? "Ricarico…" : "Ricarica i documenti di base", icona: RefreshCw, onSelect: () => reseedMut.mutate(), disabled: reseedMut.isPending }]}
        nuovo={{ etichetta: "Nuovo documento", breve: "Nuovo", onClick: () => setCreating(true) }}
      />
      {error && <Avviso critico>Non riesco a leggere i documenti: {(error as Error).message}</Avviso>}
      {reseedMut.isPending && <Avviso>Ricarico i documenti di base: può volerci qualche minuto.</Avviso>}
      <NumeriPagina inAttesa={isLoading} numeri={[
        { nome: "Documenti", valore: docs?.length ?? "—" },
        { nome: "Categorie", valore: categorie.length },
        { nome: "Norme e fisco", valore: (docs ?? []).filter((d) => NORMATIVE_CATEGORIES.has(d.category ?? "")).length },
        { nome: "Gestione e vendite", valore: (docs ?? []).filter((d) => BUSINESS_CATEGORIES.has(d.category ?? "")).length },
      ]} />

      <BarraElenco label="Filtra i documenti" classeFiltri={FILTRI_A_CAPO} destra={!isLoading && <p className="flex h-8 items-center text-xs text-muted-foreground">{visti.length}{visti.length !== docs?.length ? ` di ${docs?.length ?? 0}` : ""} documenti</p>}>
        <CampoRicerca rigaIntera etichetta="Cerca nei documenti" placeholder="Titolo o testo…" valore={search} onCambia={setSearch} />
        <Select value={categoria} onValueChange={setCategoria}>
          <SelectTrigger aria-label="Categoria" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le categorie</SelectItem>
            {categorie.map(([c, n]) => <SelectItem key={c} value={c}>{CATEGORY_LABELS[c] ?? c} ({n})</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : visti.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{error ? "Elenco non disponibile." : docs?.length ? "Nessun documento con questi filtri." : "Nessun documento ancora: per partire, da «Altre azioni» ricarica i documenti di base."}</p>
          ) : (
            <ElencoTabella
              nome="Documenti per tutte le aziende"
              righe={visti}
              chiave={(d) => d.id}
              colonne={[
                { titolo: "Titolo", cella: (d) => d.title ?? "Senza titolo", classe: "max-w-80 truncate xl:max-w-md", suggerimento: (d) => d.title },
                { titolo: "Categoria", cella: (d) => CATEGORY_LABELS[d.category ?? "uncategorized"] ?? d.category },
                { titolo: "Testo", cella: (d) => <TestoLungo testo={d.content} className="md:max-w-56 xl:max-w-sm" />, telefono: "intera" },
                { titolo: "Caratteri", numero: true, cella: (d) => d.content.length.toLocaleString("it-IT") },
                { titolo: "Token", numero: true, cella: (d) => Math.round(d.content.length / 4).toLocaleString("it-IT") },
                { titolo: "Origine", cella: (d) => d.source_type },
                { titolo: "Aggiornato", cella: (d) => new Date(d.ingested_at).toLocaleDateString("it-IT") },
              ]}
              comandi={(doc) => (
                <>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${doc.title}`} onClick={() => setEditing(doc)}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button
                    size="icon" variant="ghost" className="h-7 w-7 text-destructive" aria-label={`Elimina ${doc.title}`}
                    onClick={async () => { if (await confirm({ title: `Eliminare "${doc.title}"?`, confirmLabel: "Elimina", variant: "destructive" })) deleteMut.mutate(doc.id); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            />
          )}
        </CardContent>
      </Card>

      {(creating || editing) && (
        <DocEditDialog
          doc={editing}
          onClose={() => { setEditing(null); setCreating(false); }}
        />
      )}
    </>
  );
}

function DocEditDialog({ doc, onClose }: { doc: BrainDoc | null; onClose: () => void }) {
  const qc = useQueryClient();
  const isNew = !doc;
  const [title, setTitle] = useState(doc?.title ?? "");
  const [category, setCategory] = useState(normalizeCategory(doc?.category));
  const [content, setContent] = useState(doc?.content ?? "");

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!title.trim() || !content.trim()) throw new Error("Titolo e contenuto obbligatori");

      // Genera embedding via edge function (passing the user's auth token)
      const { data: tokenData } = await supabase.auth.getSession();
      const accessToken = tokenData.session?.access_token;
      if (!accessToken) throw new Error("Non autenticato");

      // Call ingest endpoint (single doc mode)
      const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL ?? "https://rsbrguhkodgnqfomrevo.supabase.co"}/functions/v1/ai-brain-ingest`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "items",
          items: [{
            source_type: "knowledge",
            source_id: isNew ? null : doc?.id,
            scope: "universal",
            category,
            title: title.trim(),
            content: content.trim(),
            metadata: {
              title: title.trim(),
              scope: "universal",
              category,
              source: "admin_knowledge_editor",
              edited_from_id: isNew ? null : doc?.id,
            },
          }],
        }),
      });
      const result = await r.json();
      if (!result.ok) throw new Error(result.error ?? "Errore ingest");

      if (!isNew && doc?.id) {
        const newDocumentIds = Array.isArray(result.document_ids) ? result.document_ids : [];
        if (newDocumentIds.length > 0 && !newDocumentIds.includes(doc.id)) {
          const { error: cleanupError } = await supabase
            .from("ai_brain_documents" as never)
            .delete()
            .eq("id", doc.id);
          if (cleanupError) throw new Error(`Documento indicizzato, ma vecchia versione non rimossa: ${cleanupError.message}`);
        }
      }

      return result;
    },
    onSuccess: () => {
      toast.success(isNew ? "Documento aggiunto" : "Documento aggiornato");
      qc.invalidateQueries({ queryKey: ["admin_brain_universal_docs"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isNew ? "Nuovo documento" : "Modifica documento"}</DialogTitle>
          <DialogDescription>
            Silvio lo userà nelle risposte a tutte le aziende.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Titolo</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Es. CCNL Edilizia — Livelli e retribuzioni" />
          </div>
          <div>
            <Label>Categoria</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CATEGORIES.map(c => (
                  <SelectItem key={c} value={c}>{CATEGORY_LABELS[c]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Testo</Label>
            <Textarea
              rows={16}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="font-mono text-xs"
              placeholder="Scrivi o incolla il testo: viene diviso da solo in brani di 8.000 caratteri al massimo."
            />
            <p className="text-xs text-muted-foreground mt-1">
              {content.length.toLocaleString("it-IT")} caratteri, circa {Math.round(content.length / 4).toLocaleString("it-IT")} token
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
            {saveMut.isPending ? "Salvo…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
