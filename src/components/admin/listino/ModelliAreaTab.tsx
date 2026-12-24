/**
 * Libreria listino → «Modelli di area»: le aree pronte da dare alle aziende.
 * Ogni riga dice cosa c'è dentro, da dove viene, se ha i prezzi, se le
 * aziende la vedono e dove è già stata installata.
 */
import { useMemo, useState } from "react";
import { Download, Eye, Loader2, MoreHorizontal, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { Switch } from "@/components/ui/switch";
import { AnteprimaModelloDialog } from "@/components/admin/listino/AnteprimaModelloDialog";
import { InstallaModelloDialog } from "@/components/admin/listino/InstallaModelloDialog";
import { ModificaModelloDialog } from "@/components/admin/listino/ModificaModelloDialog";
import { NuovoModelloDialog } from "@/components/admin/listino/NuovoModelloDialog";
import { iconaArea } from "@/components/listino/iconaArea";
import { useModelliArea, useModelliAreaMutations, type ModelloConInstallazioni } from "@/hooks/useModelliArea";
import { nomeArea } from "@/lib/listino/areeStandard";
import { filtraModelli, testoContenuto } from "@/lib/listino/modelliArea";

const data = (iso: string) => new Date(iso).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });

export function ModelliAreaTab() {
  const { data: modelli = [], isLoading, isError, error, refetch } = useModelliArea();
  const { rifaiFotografia, modifica, elimina } = useModelliAreaMutations();
  const confirm = useConfirm();
  const telefono = useIsMobile();
  const [cerca, setCerca] = useState("");
  const [area, setArea] = useState<string | null>(null);
  const [nuovo, setNuovo] = useState(false);
  const [daInstallare, setDaInstallare] = useState<ModelloConInstallazioni | null>(null);
  const [inAnteprima, setInAnteprima] = useState<ModelloConInstallazioni | null>(null);
  const [daModificare, setDaModificare] = useState<ModelloConInstallazioni | null>(null);

  const aree = useMemo(() => [...new Set(modelli.map((m) => m.area))].sort((a, b) => nomeArea(a).localeCompare(nomeArea(b))), [modelli]);
  const visibili = filtraModelli(modelli, cerca, area);

  const pubblica = (m: ModelloConInstallazioni, si: boolean) =>
    modifica.mutate(
      { id: m.id, patch: { pubblicato: si } },
      {
        onSuccess: () => toast.success(si ? `«${m.nome}» è visibile alle aziende` : `«${m.nome}» è nascosto alle aziende`),
        onError: (e) => toast.error("Non salvato", { description: (e as Error).message }),
      },
    );

  const aggiornaDallAzienda = async (m: ModelloConInstallazioni) => {
    const ok = await confirm({
      title: `Aggiornare «${m.nome}»?`,
      description: `Rifà la fotografia dal listino di ${m.origine_nome ?? "dell'azienda di origine"}: il modello prende tipologie e prodotti come sono oggi. Le aziende che l'hanno già installato non cambiano.`,
      confirmLabel: "Aggiorna",
    });
    if (!ok) return;
    rifaiFotografia.mutate(m.id, {
      onSuccess: (r) => toast.success(`«${m.nome}» aggiornato`, { description: testoContenuto(r) }),
      onError: (e) => toast.error("Modello non aggiornato", { description: (e as Error).message }),
    });
  };

  const eliminaModello = async (m: ModelloConInstallazioni) => {
    const ok = await confirm({
      title: `Eliminare «${m.nome}»?`,
      description:
        m.installazioni.length > 0
          ? `Le ${m.installazioni.length === 1 ? "azienda" : `${m.installazioni.length} aziende`} che l'hanno installato tengono i loro prodotti: sono copie loro.`
          : "Nessuna azienda l'ha installato.",
      confirmLabel: "Elimina",
      variant: "destructive",
    });
    if (!ok) return;
    elimina.mutate(m.id, {
      onSuccess: () => toast.success(`«${m.nome}» eliminato`),
      onError: (e) => toast.error("Modello non eliminato", { description: (e as Error).message }),
    });
  };

  const copertina = (m: ModelloConInstallazioni) => {
    const Icona = iconaArea(m.area);
    const foto = m.immagine_url ?? m.riepilogo?.copertina ?? null;
    return (
      <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded border bg-muted/40">
        {foto ? <img src={foto} alt="" loading="lazy" className="h-full w-full object-contain" /> : <Icona className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
      </span>
    );
  };
  const installato = (m: ModelloConInstallazioni) => (m.installazioni.length === 1 ? "1 azienda" : `${m.installazioni.length} aziende`);
  const aziende = (m: ModelloConInstallazioni) => m.installazioni.map((i) => i.azienda).join(", ") || undefined;
  const visibile = (m: ModelloConInstallazioni) => (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      <Switch checked={m.pubblicato} disabled={modifica.isPending} onCheckedChange={(v) => pubblica(m, v)} aria-label={`${m.nome}: visibile alle aziende`} />
      {m.pubblicato ? "Visibile" : "Nascosto"}
    </label>
  );
  const azioni = (m: ModelloConInstallazioni) => (
    <div className="flex items-center justify-end gap-1">
      <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setDaInstallare(m)}><Download aria-hidden="true" /> Installa</Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Altre azioni per ${m.nome}`}><MoreHorizontal className="h-4 w-4" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setInAnteprima(m)}><Eye className="mr-2 h-4 w-4" /> Guarda cosa c&apos;è dentro</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDaModificare(m)}><Pencil className="mr-2 h-4 w-4" /> Nome e descrizione</DropdownMenuItem>
          <DropdownMenuItem disabled={!m.origine_company_id || rifaiFotografia.isPending} onSelect={() => void aggiornaDallAzienda(m)}><RefreshCw className="mr-2 h-4 w-4" /> Aggiorna dall&apos;azienda</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void eliminaModello(m)}><Trash2 className="mr-2 h-4 w-4" /> Elimina</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div className="space-y-3">
      <ComandiPagina nuovo={{ etichetta: "Modello da un'azienda", breve: "Nuovo", onClick: () => setNuovo(true) }} />
      {/* Cosa sono i modelli lo dice la testata della pagina: qui solo ricerca e area. */}
      {modelli.length > 0 && (
        <BarraElenco label="Cerca e filtra i modelli">
          <CampoRicerca etichetta="Cerca un modello" placeholder="Cerca un modello…" valore={cerca} onCambia={setCerca} />
          {aree.length > 1 && (
            <Select value={area ?? "tutte"} onValueChange={(v) => setArea(v === "tutte" ? null : v)}>
              <SelectTrigger aria-label="Area dei modelli" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutte">Tutte le aree</SelectItem>
                {aree.map((a) => <SelectItem key={a} value={a}>{nomeArea(a)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </BarraElenco>
      )}

      {isLoading && (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carico i modelli…
        </p>
      )}
      {isError && (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="text-sm text-destructive">
            Non riesco a caricare i modelli{error instanceof Error ? `: ${error.message}` : "."}
          </p>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Riprova
          </Button>
        </div>
      )}
      {!isLoading && !isError && modelli.length === 0 && (
        <div className="rounded-xl border bg-card px-3 py-2.5">
          <p className="text-sm font-medium">Ancora nessun modello</p>
          <p className="text-sm text-muted-foreground">Prendi un&apos;area fatta bene da un&apos;azienda, oppure parti da un catalogo qui sotto.</p>
        </div>
      )}
      {!isLoading && !isError && modelli.length > 0 && visibili.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">Nessun modello con questa ricerca.</p>
      )}

      {visibili.length > 0 && (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {telefono ? (
              <ul className="divide-y">
                {visibili.map((m) => (
                  <li key={m.id} className="space-y-1.5 px-3 py-2.5">
                    <button type="button" onClick={() => setInAnteprima(m)} className="flex w-full min-w-0 items-center gap-3 text-left" aria-label={`Guarda cosa c'è in ${m.nome}`}>
                      {copertina(m)}
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-tight">{m.nome}{m.nome !== nomeArea(m.area) && <span className="text-xs font-normal text-muted-foreground"> {nomeArea(m.area)}</span>}</span>
                        <span className="block text-xs text-muted-foreground">{testoContenuto(m.riepilogo)} · {m.con_prezzi_vendita ? "con prezzi" : "senza prezzi"}</span>
                        <span className="block text-xs text-muted-foreground" title={aziende(m)}>Da {m.origine_nome ?? "un'azienda"}, {data(m.fotografato_il)}{m.installazioni.length > 0 && ` · installato in ${installato(m)}`}</span>
                      </span>
                    </button>
                    <div className="flex items-center justify-between gap-2">{visibile(m)}{azioni(m)}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Modello</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead>Contenuto</TableHead>
                    <TableHead>Prezzi</TableHead>
                    <TableHead>Visibile</TableHead>
                    <TableHead>Origine</TableHead>
                    <TableHead>Del</TableHead>
                    <TableHead>Installato in</TableHead>
                    <TableHead className="sticky right-0 bg-slate-50 dark:bg-card"><span className="sr-only">Azioni</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibili.map((m) => (
                    <TableRow key={m.id} className="whitespace-nowrap">
                      <TableCell className="max-w-80 py-1.5" title={m.nome}>
                        <button type="button" onClick={() => setInAnteprima(m)} className="flex max-w-full items-center gap-3 text-left font-medium" aria-label={`Guarda cosa c'è in ${m.nome}`}>
                          {copertina(m)}<span className="truncate">{m.nome}</span>
                        </button>
                      </TableCell>
                      <TableCell className="py-1.5">{nomeArea(m.area)}</TableCell>
                      <TableCell className="py-1.5">{testoContenuto(m.riepilogo)}</TableCell>
                      <TableCell className="py-1.5">{m.con_prezzi_vendita ? "con prezzi" : "senza prezzi"}</TableCell>
                      <TableCell className="py-1.5">{visibile(m)}</TableCell>
                      <TableCell className="max-w-60 truncate py-1.5" title={m.origine_nome ?? undefined}>{m.origine_nome ?? "un'azienda"}</TableCell>
                      <TableCell className="py-1.5 tabular-nums">{data(m.fotografato_il)}</TableCell>
                      <TableCell className="py-1.5" title={aziende(m)}>{m.installazioni.length > 0 ? installato(m) : "—"}</TableCell>
                      <TableCell className="sticky right-0 bg-card py-1.5">{azioni(m)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {nuovo && <NuovoModelloDialog nomiEsistenti={modelli.map((m) => m.nome)} onChiudi={() => setNuovo(false)} />}
      {daInstallare && <InstallaModelloDialog modello={daInstallare} onChiudi={() => setDaInstallare(null)} />}
      {inAnteprima && <AnteprimaModelloDialog modello={inAnteprima} onChiudi={() => setInAnteprima(null)} />}
      {daModificare && <ModificaModelloDialog modello={daModificare} onChiudi={() => setDaModificare(null)} />}
    </div>
  );
}
