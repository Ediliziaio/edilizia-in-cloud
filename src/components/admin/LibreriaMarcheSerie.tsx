import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * La libreria di piattaforma delle marche e delle serie di profilo.
 *
 * È il livello che mancava sopra le tipologie: un serramentista che entra dice
 * «monto Aluplast Ideal 5000», e da qui quella frase diventa un listino. Il
 * superadmin tiene in ordine l'elenco; l'azienda poi la importa dal suo Listino
 * con "Aggiungi una serie".
 *
 * I dati tecnici (profondità, camere, Uw) si compilano dalla scheda del
 * fornitore: restano vuoti finché qualcuno non li ha sotto gli occhi, perché un
 * numero sbagliato qui finisce su ogni preventivo di ogni azienda.
 */
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Loader2, Pencil, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLibreriaMarche, type Marca, type Serie } from "@/hooks/useLibreriaMarche";
import { formatDateShort } from "@/lib/formatters";
import { ETICHETTA_FASCIA, ETICHETTA_MATERIALE, type FasciaSerie } from "@/hooks/useSerieSerramenti";

/** Il nome diventa uno slug stabile: è la chiave della linea nel listino. */
function slugifica(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const MATERIALI = ["pvc", "alluminio", "legno", "legno_alluminio", "acciaio"] as const;
const FASCE: FasciaSerie[] = ["basic", "medium", "top"];
const cercaSenzaAccenti = (s: string) => s.toLocaleLowerCase("it").normalize("NFD").replace(/\p{M}/gu, "");

export function LibreriaMarcheSerie() {
  const qc = useQueryClient();
  const telefono = useIsMobile();
  const [cerca, setCerca] = useState("");
  const [materiale, setMateriale] = useState("tutti");
  const [chiuseFiltrate, setChiuseFiltrate] = useState<Set<string>>(new Set());
  const [visibilita, setVisibilita] = useState("tutte");
  const [aperte, setAperte] = useState<Set<string>>(new Set());
  const [marcaInModifica, setMarcaInModifica] = useState<Partial<Marca> | null>(null);
  const [serieInModifica, setSerieInModifica] = useState<Partial<Serie> | null>(null);

  const { data, isLoading, isError, refetch } = useLibreriaMarche();

  const seriePerMarca = useMemo(() => {
    const mappa = new Map<string, Serie[]>();
    for (const s of data?.serie ?? []) {
      const elenco = mappa.get(s.marca_id);
      if (elenco) elenco.push(s);
      else mappa.set(s.marca_id, [s]);
    }
    return mappa;
  }, [data]);

  const ricerca = cercaSenzaAccenti(cerca.trim());
  const filtriAttivi = !!ricerca || materiale !== "tutti" || visibilita !== "tutte";
  const risultati = (data?.marche ?? []).flatMap((marca) => {
    const tutteLeSerie = seriePerMarca.get(marca.id) ?? [];
    const cercaMarca = cercaSenzaAccenti(marca.nome).includes(ricerca);
    const serie = tutteLeSerie.filter((voce) => {
      const attiva = marca.is_active && voce.is_active;
      return (cercaMarca || cercaSenzaAccenti(voce.nome).includes(ricerca))
        && (materiale === "tutti" || voce.materiale === materiale)
        && (visibilita === "tutte" || attiva === (visibilita === "visibili"));
    });
    const marcaCorrisponde = cercaMarca
      && (materiale === "tutti" || marca.materiali.includes(materiale))
      && (visibilita === "tutte" || marca.is_active === (visibilita === "visibili"));
    return serie.length || marcaCorrisponde ? [{ marca, serie, tutteLeSerie }] : [];
  });

  const salva = useMutation({
    mutationFn: async (p: { tabella: "serramenti_marche" | "serramenti_serie"; riga: Record<string, unknown> }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const { id, ...campi } = p.riga as { id?: string };
      const q = id
        ? db.from(p.tabella).update(campi).eq("id", id)
        : db.from(p.tabella).insert(p.riga);
      const { error } = await q;
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-serramenti-libreria"] });
      void qc.invalidateQueries({ queryKey: ["serramenti-libreria"] });
      toast.success("Libreria aggiornata");
      setMarcaInModifica(null);
      setSerieInModifica(null);
    },
    onError: (e: Error) => toast.error("Non sono riuscito a salvare", { description: e.message }),
  });

  const apriChiudi = (id: string) =>
    (filtriAttivi ? setChiuseFiltrate : setAperte)((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const nuovaSerie = (m: Marca, tutteLeSerie: Serie[]) => setSerieInModifica({
    marca_id: m.id, nome: "", materiale: m.materiali[0] ?? "pvc", fascia: "medium", differenza_pct: 0,
    is_active: true, sort_order: (tutteLeSerie.at(-1)?.sort_order ?? 0) + 1,
  });
  const materiali = (m: Marca) => m.materiali.map((x) => ETICHETTA_MATERIALE[x] ?? x).join(" · ");
  const scostamento = (s: Serie) => `${s.differenza_pct > 0 ? "+" : ""}${s.differenza_pct}%`;
  const matita = (nome: string, onClick: () => void) => (
    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClick} aria-label={`Modifica ${nome}`} title="Modifica"><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button>
  );
  const azioniMarca = (m: Marca, tutteLeSerie: Serie[]) => (
    <div className="flex items-center justify-end gap-1">
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={`Aggiungi una serie a ${m.nome}`} onClick={() => nuovaSerie(m, tutteLeSerie)}><Plus aria-hidden="true" /> <span className="max-sm:hidden">Serie</span></Button>
      {matita(m.nome, () => setMarcaInModifica(m))}
    </div>
  );
  const nomeMarca = (m: Marca, aperta: boolean) => (
    <button type="button" onClick={() => apriChiudi(m.id)} aria-expanded={aperta} className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium">
      <ChevronRight aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", aperta && "rotate-90")} />{m.nome}
    </button>
  );
  const righe = risultati.map((r) => ({ ...r, aperta: filtriAttivi ? !chiuseFiltrate.has(r.marca.id) && r.serie.length > 0 : aperte.has(r.marca.id) }));
  const senzaSerie = "Nessuna serie: aggiungine una con il pulsante qui sopra.";

  return (
    <div className="space-y-3">
      <ComandiPagina nuovo={{ etichetta: "Nuova marca", breve: "Nuova", onClick: () => setMarcaInModifica({ nome: "", materiali: ["pvc"], is_active: true, sort_order: 50 }) }} />
      <BarraElenco label="Cerca e filtra marche e serie" classeFiltri={FILTRI_A_CAPO} destra={data && filtriAttivi && (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          {risultati.length === 1 ? "1 marca" : `${risultati.length} marche`} · {risultati.reduce((totale, { serie }) => totale + serie.length, 0)} serie
        </p>
      )}>
        <CampoRicerca rigaIntera etichetta="Cerca marca o serie" placeholder="Cerca marca o serie…" valore={cerca} onCambia={setCerca} />
        <Select value={materiale} onValueChange={setMateriale}>
          <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Materiale delle serie"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutti i materiali</SelectItem>
            {MATERIALI.map((voce) => <SelectItem key={voce} value={voce}>{ETICHETTA_MATERIALE[voce] ?? voce}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={visibilita} onValueChange={setVisibilita}>
          <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Visibilità delle serie"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">Tutti gli stati</SelectItem>
            <SelectItem value="visibili">Visibili</SelectItem>
            <SelectItem value="nascoste">Nascosti</SelectItem>
          </SelectContent>
        </Select>
        {filtriAttivi && (
          <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { setCerca(""); setMateriale("tutti"); setVisibilita("tutte"); }}>Togli i filtri</Button>
        )}
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isError && (
            <div role="alert" className="flex items-center gap-3 p-3 text-sm text-destructive">
              Impossibile caricare marche e serie.
              <Button variant="outline" size="sm" onClick={() => void refetch()}>Riprova</Button>
            </div>
          )}
          {data && risultati.length === 0 && (
            <p className="px-3 py-6 text-sm text-muted-foreground">
              {filtriAttivi ? "Nessuna marca o serie con questi filtri." : "Nessuna marca in libreria."}
            </p>
          )}
          {isLoading && (
            <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carico la libreria…
            </p>
          )}
          {righe.length > 0 && (telefono ? (
            <ul className="divide-y">
              {righe.map(({ marca: m, serie, tutteLeSerie, aperta }) => (
                <li key={m.id}>
                  <div className="flex items-center gap-2 px-3 py-1.5">
                    <div className="min-w-0 flex-1">
                      {nomeMarca(m, aperta)}
                      <p className="pl-6 text-xs text-muted-foreground">{[m.paese, materiali(m), `${serie.length} serie`, !m.is_active && "nascosta"].filter(Boolean).join(" · ")}</p>
                    </div>
                    {azioniMarca(m, tutteLeSerie)}
                  </div>
                  {aperta && (
                    <ul className="divide-y border-t bg-muted/30">
                      {serie.map((s) => (
                        <li key={s.id} className="flex items-center gap-2 py-1.5 pl-9 pr-3 text-sm">
                          <span className="min-w-0 flex-1">
                            {s.nome}
                            <span className="block text-xs text-muted-foreground">
                              {[
                                ETICHETTA_MATERIALE[s.materiale] ?? s.materiale, s.fascia && ETICHETTA_FASCIA[s.fascia], scostamento(s),
                                s.profondita_mm && `${s.profondita_mm} mm`, s.camere && `${s.camere} camere`, s.uw_min && `Uw ${s.uw_min}`,
                                !s.is_active && "nascosta", s.updated_at && `Aggiornata il ${formatDateShort(s.updated_at)}`,
                              ].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          {matita(s.nome, () => setSerieInModifica(s))}
                        </li>
                      ))}
                      {serie.length === 0 && <li className="py-3 pl-9 pr-3 text-sm text-muted-foreground">{senzaSerie}</li>}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Marca e serie</TableHead>
                  <TableHead>Paese</TableHead>
                  <TableHead className="text-right">Serie</TableHead>
                  <TableHead>Materiale</TableHead>
                  <TableHead>Fascia</TableHead>
                  <TableHead className="text-right">Scostamento</TableHead>
                  <TableHead className="text-right">Profondità</TableHead>
                  <TableHead className="text-right">Camere</TableHead>
                  <TableHead className="text-right">Uw</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead>Aggiornata il</TableHead>
                  <TableHead className="sticky right-0 bg-slate-50 dark:bg-card"><span className="sr-only">Azioni</span></TableHead>
                </TableRow>
              </TableHeader>
              {righe.map(({ marca: m, serie, tutteLeSerie, aperta }) => (
                <TableBody key={m.id}>
                  <TableRow className="whitespace-nowrap">
                    <TableCell className="py-1.5">{nomeMarca(m, aperta)}</TableCell>
                    <TableCell className="py-1.5">{m.paese || "—"}</TableCell>
                    <TableCell className="py-1.5 text-right tabular-nums">{serie.length}</TableCell>
                    <TableCell className="py-1.5">{materiali(m)}</TableCell>
                    <TableCell colSpan={5} className="py-1.5" />
                    <TableCell className="py-1.5">{m.is_active ? "Visibile" : "Nascosta"}</TableCell>
                    <TableCell className="py-1.5" />
                    <TableCell className="sticky right-0 bg-card py-1.5">{azioniMarca(m, tutteLeSerie)}</TableCell>
                  </TableRow>
                  {aperta && serie.map((s) => (
                    <TableRow key={s.id} className="whitespace-nowrap">
                      <TableCell className="py-1.5 pl-12">{s.nome}</TableCell>
                      <TableCell colSpan={2} className="py-1.5" />
                      <TableCell className="py-1.5">{ETICHETTA_MATERIALE[s.materiale] ?? s.materiale}</TableCell>
                      <TableCell className="py-1.5">{s.fascia ? ETICHETTA_FASCIA[s.fascia] : "—"}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{scostamento(s)}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{s.profondita_mm ? `${s.profondita_mm} mm` : "—"}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{s.camere || "—"}</TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums">{s.uw_min || "—"}</TableCell>
                      <TableCell className="py-1.5">{s.is_active ? "Visibile" : "Nascosta"}</TableCell>
                      <TableCell className="py-1.5 tabular-nums">{s.updated_at ? formatDateShort(s.updated_at) : "—"}</TableCell>
                      <TableCell className="sticky right-0 bg-card py-1.5 text-right">{matita(s.nome, () => setSerieInModifica(s))}</TableCell>
                    </TableRow>
                  ))}
                  {aperta && serie.length === 0 && <TableRow><TableCell colSpan={12} className="py-2 pl-12 text-muted-foreground">{senzaSerie}</TableCell></TableRow>}
                </TableBody>
              ))}
            </Table>
          ))}
        </CardContent>
      </Card>

      {/* Marca */}
      <Dialog open={marcaInModifica !== null} onOpenChange={(o) => !o && setMarcaInModifica(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{marcaInModifica?.id ? "Modifica marca" : "Nuova marca"}</DialogTitle>
            <DialogDescription>Il nome è quello che vedrà il serramentista.</DialogDescription>
          </DialogHeader>
          {marcaInModifica && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="marca-nome">Nome</Label>
                <Input
                  id="marca-nome"
                  value={marcaInModifica.nome ?? ""}
                  onChange={(e) => setMarcaInModifica({ ...marcaInModifica, nome: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="marca-paese">Paese</Label>
                <Input
                  id="marca-paese"
                  value={marcaInModifica.paese ?? ""}
                  onChange={(e) => setMarcaInModifica({ ...marcaInModifica, paese: e.target.value })}
                  placeholder="DE, IT, BE…"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Materiali</Label>
                <div className="flex flex-wrap gap-1.5">
                  {MATERIALI.map((mat) => {
                    const scelti = marcaInModifica.materiali ?? [];
                    const dentro = scelti.includes(mat);
                    return (
                      <button
                        key={mat}
                        type="button"
                        onClick={() =>
                          setMarcaInModifica({
                            ...marcaInModifica,
                            materiali: dentro ? scelti.filter((x) => x !== mat) : [...scelti, mat],
                          })
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs ${
                          dentro ? "border-orange-200 bg-orange-50 text-orange-800" : "border-border"
                        }`}
                      >
                        {ETICHETTA_MATERIALE[mat]}
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={marcaInModifica.is_active ?? true}
                  onCheckedChange={(v) => setMarcaInModifica({ ...marcaInModifica, is_active: v })}
                />
                Visibile alle aziende
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMarcaInModifica(null)}>
              Annulla
            </Button>
            <Button
              disabled={!marcaInModifica?.nome?.trim() || salva.isPending}
              onClick={() =>
                marcaInModifica &&
                salva.mutate({
                  tabella: "serramenti_marche",
                  riga: {
                    ...(marcaInModifica.id ? { id: marcaInModifica.id } : {}),
                    nome: marcaInModifica.nome?.trim(),
                    slug: marcaInModifica.slug ?? slugifica(marcaInModifica.nome ?? ""),
                    paese: marcaInModifica.paese?.trim() || null,
                    materiali: marcaInModifica.materiali ?? [],
                    is_active: marcaInModifica.is_active ?? true,
                    sort_order: marcaInModifica.sort_order ?? 50,
                  },
                })
              }
            >
              Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Serie */}
      <Dialog open={serieInModifica !== null} onOpenChange={(o) => !o && setSerieInModifica(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{serieInModifica?.id ? "Modifica serie" : "Nuova serie"}</DialogTitle>
            <DialogDescription>
              Profondità, camere e Uw si copiano dalla scheda del fornitore: lasciali
              vuoti finché non li hai davanti.
            </DialogDescription>
          </DialogHeader>
          {serieInModifica && (
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="serie-nome">Nome</Label>
                  <Input
                    id="serie-nome"
                    value={serieInModifica.nome ?? ""}
                    onChange={(e) => setSerieInModifica({ ...serieInModifica, nome: e.target.value })}
                    placeholder="Ideal 5000"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="serie-mat">Materiale</Label>
                  <UniformSelect
                    id="serie-mat"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={serieInModifica.materiale ?? "pvc"}
                    onChange={(e) => setSerieInModifica({ ...serieInModifica, materiale: e.target.value })}
                  >
                    {MATERIALI.map((mat) => (
                      <option key={mat} value={mat}>
                        {ETICHETTA_MATERIALE[mat]}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="serie-fascia">Fascia</Label>
                  <UniformSelect
                    id="serie-fascia"
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={serieInModifica.fascia ?? "medium"}
                    onChange={(e) =>
                      setSerieInModifica({ ...serieInModifica, fascia: e.target.value as FasciaSerie })
                    }
                  >
                    {FASCE.map((f) => (
                      <option key={f} value={f}>
                        {ETICHETTA_FASCIA[f]}
                      </option>
                    ))}
                  </UniformSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="serie-diff-admin">Scostamento suggerito (%)</Label>
                  <Input
                    id="serie-diff-admin"
                    className="text-right"
                    inputMode="decimal"
                    value={String(serieInModifica.differenza_pct ?? 0)}
                    onChange={(e) =>
                      setSerieInModifica({
                        ...serieInModifica,
                        differenza_pct: Number(e.target.value.replace(",", ".")) || 0,
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                {([
                  ["profondita_mm", "Profondità (mm)"],
                  ["camere", "Camere"],
                  ["guarnizioni", "Guarnizioni"],
                  ["uw_min", "Uw minimo"],
                ] as const).map(([campo, etichetta]) => (
                  <div key={campo} className="space-y-1.5">
                    <Label htmlFor={`serie-${campo}`} className="text-xs">
                      {etichetta}
                    </Label>
                    <Input
                      id={`serie-${campo}`}
                      className="text-right"
                      inputMode="decimal"
                      value={serieInModifica[campo] == null ? "" : String(serieInModifica[campo])}
                      onChange={(e) => {
                        const grezzo = e.target.value.trim().replace(",", ".");
                        setSerieInModifica({
                          ...serieInModifica,
                          [campo]: grezzo === "" ? null : Number(grezzo),
                        });
                      }}
                    />
                  </div>
                ))}
              </div>

              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={serieInModifica.is_active ?? true}
                  onCheckedChange={(v) => setSerieInModifica({ ...serieInModifica, is_active: v })}
                />
                Visibile alle aziende
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSerieInModifica(null)}>
              Annulla
            </Button>
            <Button
              disabled={!serieInModifica?.nome?.trim() || salva.isPending}
              onClick={() =>
                serieInModifica &&
                salva.mutate({
                  tabella: "serramenti_serie",
                  riga: {
                    ...(serieInModifica.id ? { id: serieInModifica.id } : {}),
                    marca_id: serieInModifica.marca_id,
                    nome: serieInModifica.nome?.trim(),
                    slug: serieInModifica.slug ?? slugifica(serieInModifica.nome ?? ""),
                    materiale: serieInModifica.materiale ?? "pvc",
                    fascia: serieInModifica.fascia ?? "medium",
                    differenza_pct: serieInModifica.differenza_pct ?? 0,
                    profondita_mm: serieInModifica.profondita_mm ?? null,
                    camere: serieInModifica.camere ?? null,
                    guarnizioni: serieInModifica.guarnizioni ?? null,
                    uw_min: serieInModifica.uw_min ?? null,
                    is_active: serieInModifica.is_active ?? true,
                    sort_order: serieInModifica.sort_order ?? 50,
                  },
                })
              }
            >
              Salva
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
