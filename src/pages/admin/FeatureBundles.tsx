/**
 * /admin/feature-bundles — v8.6.55
 *
 * CRUD bundle riutilizzabili lato super_admin. Lista + dialog create/edit
 * + delete (soft via is_active).
 */
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Package, Pencil, Trash2, Search } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useFeatureBundles, useCreateFeatureBundle, useUpdateFeatureBundle, useDeleteFeatureBundle, type FeatureBundle, type FeatureBundleInput } from "@/hooks/useFeatureBundles";

interface FlagRow {
  key: string;
  name: string;
  category: string | null;
  price_per_month: number | null;
}

export default function FeatureBundles() {
  const { data: bundles = [], isLoading, isError, refetch } = useFeatureBundles();
  const createBundle = useCreateFeatureBundle();
  const updateBundle = useUpdateFeatureBundle();
  const deleteBundle = useDeleteFeatureBundle();

  const { data: flags = [], isError: funzioniNonLette, refetch: rileggiFunzioni } = useQuery<FlagRow[]>({
    queryKey: ["feature-bundles-flags"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select("key, name, category, price_per_month")
        .order("category")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as FlagRow[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<FeatureBundle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeatureBundle | null>(null);
  const [form, setForm] = useState<FeatureBundleInput>({
    name: "",
    description: "",
    feature_keys: [],
    price_monthly: null,
    category: "",
    is_template: true,
  });
  const [searchFlag, setSearchFlag] = useState("");

  const openCreate = () => {
    setEditTarget(null);
    setForm({ name: "", description: "", feature_keys: [], price_monthly: null, category: "", is_template: true });
    setDialogOpen(true);
  };

  const openEdit = (b: FeatureBundle) => {
    setEditTarget(b);
    setForm({
      name: b.name,
      description: b.description ?? "",
      feature_keys: [...b.feature_keys],
      price_monthly: b.price_monthly,
      price_yearly: b.price_yearly,
      category: b.category ?? "",
      icon: b.icon,
      is_template: b.is_template,
    });
    setDialogOpen(true);
  };

  const toggleFlag = (key: string) => {
    setForm((p) => ({
      ...p,
      feature_keys: p.feature_keys.includes(key)
        ? p.feature_keys.filter((k) => k !== key)
        : [...p.feature_keys, key],
    }));
  };

  const handleSubmit = () => {
    if (editTarget) {
      updateBundle.mutate({ id: editTarget.id, ...form }, {
        onSuccess: () => setDialogOpen(false),
      });
    } else {
      createBundle.mutate(form, {
        onSuccess: () => setDialogOpen(false),
      });
    }
  };

  const filteredFlags = useMemo(() => {
    const q = searchFlag.trim().toLowerCase();
    if (!q) return flags;
    return flags.filter(
      (f) => f.name.toLowerCase().includes(q) || f.key.toLowerCase().includes(q),
    );
  }, [flags, searchFlag]);

  const flagsByCategory = useMemo(() => {
    const groups: Record<string, FlagRow[]> = {};
    for (const f of filteredFlags) {
      const cat = f.category ?? "Altro";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(f);
    }
    return groups;
  }, [filteredFlags]);

  const formatEuro = (n: number | null | undefined) =>
    n == null ? "—" : new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);

  const azioni = (b: FeatureBundle) => (
    <span className="flex shrink-0 items-center justify-end">
      <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Modifica ${b.name}`} title="Modifica" onClick={() => openEdit(b)}><Pencil className="h-4 w-4" /></Button>
      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Elimina ${b.name}`} title="Elimina" onClick={() => setDeleteTarget(b)}><Trash2 className="h-4 w-4" /></Button>
    </span>
  );
  const nomi = (b: FeatureBundle) => b.feature_keys.map((k) => flags.find((f) => f.key === k)?.name ?? k).join(", ");

  return (
    <PaginaAzienda titolo="Pacchetti di funzioni" icona={Package} nuovo={{ etichetta: "Nuovo pacchetto", breve: "Pacchetto", onClick: openCreate }}>
        <p className="text-sm text-muted-foreground">Un pacchetto accende più funzioni insieme a un'azienda, dalla sua scheda. Cambiarlo qui non tocca le aziende che l'hanno già ricevuto.</p>
        <Card className="overflow-hidden"><CardContent className="p-0">
          {isLoading ? (
            <p className="py-12 text-center text-sm text-muted-foreground">Caricamento…</p>
          ) : isError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-destructive">I pacchetti non sono stati letti.<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button></div>
          ) : bundles.length === 0 ? (
            <StatoVuoto icona={Package} titolo="Nessun pacchetto"
              testo="Metti insieme le funzioni che dai spesso, per accenderle a un'azienda in un colpo solo."
              azione={<Button variant="outline" size="sm" onClick={openCreate}><Plus className="mr-1 h-4 w-4" />Crea il primo pacchetto</Button>} />
          ) : (
            <>
              <ul className="divide-y md:hidden">
                {bundles.map((b) => (
                  <li key={b.id} className="flex items-start gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{b.name}</p>
                      <p className="text-xs text-muted-foreground">{b.feature_keys.length} funzioni · {b.price_monthly == null ? "senza prezzo" : `${formatEuro(b.price_monthly)} al mese`}{b.category ? ` · ${b.category}` : ""}</p>
                      {b.description && <p className="line-clamp-2 text-xs text-muted-foreground">{b.description}</p>}
                      <p className="line-clamp-2 text-xs text-muted-foreground">{nomi(b)}</p>
                    </div>
                    {azioni(b)}
                  </li>
                ))}
              </ul>
              <Table wrapperClassName="hidden md:block">
                <TableHeader><TableRow className="whitespace-nowrap">
                  <TableHead>Pacchetto</TableHead>
                  <TableHead>Descrizione</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead className="text-right">Al mese</TableHead>
                  <TableHead className="text-right">Funzioni</TableHead>
                  <TableHead>Quali</TableHead>
                  <TableHead><span className="sr-only">Azioni</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {bundles.map((b) => (
                    <TableRow key={b.id} className="whitespace-nowrap">
                      <TableCell className="max-w-64 truncate font-medium max-lg:max-w-40" title={b.name}>{b.name}</TableCell>
                      <TableCell className="max-w-72 truncate text-muted-foreground max-lg:max-w-32" title={b.description ?? undefined}>{b.description || "—"}</TableCell>
                      <TableCell>{b.category || "—"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{formatEuro(b.price_monthly)}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.feature_keys.length}</TableCell>
                      <TableCell className="max-w-96 truncate text-muted-foreground max-lg:max-w-32" title={nomi(b)}>{nomi(b)}</TableCell>
                      <TableCell className="py-1">{azioni(b)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </CardContent></Card>

      {/* Dialog create/edit */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editTarget ? "Modifica pacchetto" : "Nuovo pacchetto"}</DialogTitle>
            <DialogDescription>
              {editTarget ? "Vale per chi lo riceve da adesso: le aziende che l'hanno già tengono le funzioni di prima." : "Scegli le funzioni da accendere insieme. Nessuna azienda cambia finché non glielo dai."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="b-name">Nome</Label>
                <Input
                  id="b-name"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Es. Solo render"
                  maxLength={100}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="b-desc">Descrizione</Label>
                <Textarea
                  id="b-desc"
                  value={form.description ?? ""}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  rows={2}
                  placeholder="Per che tipo di cliente è"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="b-cat">Categoria</Label>
                <Input
                  id="b-cat"
                  value={form.category ?? ""}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                  placeholder="Es. serramentisti"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="b-price">Prezzo al mese, €</Label>
                <Input
                  id="b-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price_monthly ?? ""}
                  onChange={(e) => setForm((p) => ({ ...p, price_monthly: e.target.value === "" ? null : Number(e.target.value) }))}
                  placeholder="49"
                />
              </div>
            </div>

            <div>
              <Label className="text-sm font-semibold mb-2 block">
                Funzioni incluse ({form.feature_keys.length})
              </Label>
              <div className="relative mb-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchFlag}
                  onChange={(e) => setSearchFlag(e.target.value)}
                  aria-label="Cerca una funzione" placeholder="Cerca una funzione"
                  className="pl-9 h-9 text-sm"
                />
              </div>
              {funzioniNonLette && <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void rileggiFunzioni()}>Riprova</Button>}>Le funzioni non sono state lette.</Avviso>}
              <div className="border rounded-md max-h-72 overflow-y-auto p-2 space-y-3">
                {Object.entries(flagsByCategory).map(([cat, items]) => (
                  <div key={cat}>
                    <p className="text-xs font-semibold text-muted-foreground mb-1">
                      {cat}
                    </p>
                    {items.map((f) => (
                      <label key={f.key} className="flex items-center gap-2 py-1 px-1.5 rounded hover:bg-muted/50 cursor-pointer text-sm">
                        <Checkbox
                          checked={form.feature_keys.includes(f.key)}
                          onCheckedChange={() => toggleFlag(f.key)}
                        />
                        <span className="flex-1 truncate" title={f.key}>{f.name}</span>
                        {f.price_per_month != null && (
                          <span className="text-xs text-muted-foreground shrink-0">{formatEuro(f.price_per_month)} al mese</span>
                        )}
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Annulla</Button>
            <Button
              onClick={handleSubmit}
              disabled={
                !form.name.trim() ||
                form.feature_keys.length === 0 ||
                createBundle.isPending ||
                updateBundle.isPending
              }
            >
              {editTarget ? "Salva" : "Crea pacchetto"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alert Delete */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare «{deleteTarget?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Non si potrà più dare ad altre aziende. Chi l'ha già ricevuto tiene le sue funzioni.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) deleteBundle.mutate(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PaginaAzienda>
  );
}
