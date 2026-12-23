/**
 * Libreria listino → «Modelli di area»: le aree pronte da dare alle aziende.
 * Ogni riga dice cosa c'è dentro, da dove viene, se ha i prezzi, se le
 * aziende la vedono e dove è già stata installata.
 */
import { useMemo, useState } from "react";
import { Download, Eye, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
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

  return (
    <div className="space-y-3">
      {/* Cosa sono i modelli lo dice la testata della pagina: qui solo ricerca e azione. */}
      {modelli.length > 0 && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-9 pl-8" placeholder="Cerca un modello…" aria-label="Cerca un modello" value={cerca} onChange={(e) => setCerca(e.target.value)} />
            </div>
            <Button size="sm" onClick={() => setNuovo(true)} className="h-9 sm:ml-auto">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Modello da un&apos;azienda
            </Button>
          </div>
          {aree.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtra per area">
              <Button size="sm" variant={area === null ? "default" : "outline"} className="h-8" onClick={() => setArea(null)}>
                Tutte
              </Button>
              {aree.map((a) => (
                <Button key={a} size="sm" variant={area === a ? "default" : "outline"} className="h-8" onClick={() => setArea(a)}>
                  {nomeArea(a)}
                </Button>
              ))}
            </div>
          )}
        </>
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
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card px-4 py-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="font-medium">Ancora nessun modello</p>
            <p className="text-sm text-muted-foreground">Prendi un&apos;area fatta bene da un&apos;azienda, oppure parti da un catalogo qui sotto.</p>
          </div>
          <Button size="sm" className="h-9" onClick={() => setNuovo(true)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Modello da un&apos;azienda
          </Button>
        </div>
      )}
      {!isLoading && !isError && modelli.length > 0 && visibili.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">Nessun modello con questa ricerca.</p>
      )}

      {visibili.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {visibili.map((m) => {
            const Icona = iconaArea(m.area);
            const copertina = m.immagine_url ?? m.riepilogo?.copertina ?? null;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-muted/40 md:px-4">
                <button type="button" onClick={() => setInAnteprima(m)} className="flex min-w-0 flex-1 basis-60 items-center gap-3 text-left" aria-label={`Guarda cosa c'è in ${m.nome}`}>
                  <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border bg-muted/40">
                    {copertina
                      ? <img src={copertina} alt="" loading="lazy" className="h-full w-full object-contain" />
                      : <Icona className="h-5 w-5 text-muted-foreground" aria-hidden="true" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium leading-tight">
                      {m.nome} {m.nome !== nomeArea(m.area) && <span className="text-xs font-normal text-muted-foreground">{nomeArea(m.area)}</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">{testoContenuto(m.riepilogo)} · {m.con_prezzi_vendita ? "con prezzi" : "senza prezzi"}</span>
                    <span className="block text-xs text-muted-foreground" title={m.installazioni.map((i) => i.azienda).join(", ") || undefined}>
                      Da {m.origine_nome ?? "un'azienda"}, {data(m.fotografato_il)}
                      {m.installazioni.length > 0 && ` · installato in ${m.installazioni.length === 1 ? "1 azienda" : `${m.installazioni.length} aziende`}`}
                    </span>
                  </span>
                </button>
                <div className="ml-auto flex items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    {m.pubblicato ? "Visibile" : "Nascosto"}
                    <Switch
                      checked={m.pubblicato}
                      disabled={modifica.isPending}
                      onCheckedChange={(v) => pubblica(m, v)}
                      aria-label={`${m.nome}: visibile alle aziende`}
                    />
                  </label>
                  <Button size="sm" variant="outline" onClick={() => setDaInstallare(m)}>
                    <Download className="mr-1.5 h-4 w-4" aria-hidden="true" /> Installa
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Altre azioni per ${m.nome}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setInAnteprima(m)}>
                        <Eye className="mr-2 h-4 w-4" /> Guarda cosa c&apos;è dentro
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setDaModificare(m)}>
                        <Pencil className="mr-2 h-4 w-4" /> Nome e descrizione
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={!m.origine_company_id || rifaiFotografia.isPending} onSelect={() => void aggiornaDallAzienda(m)}>
                        <RefreshCw className="mr-2 h-4 w-4" /> Aggiorna dall&apos;azienda
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void eliminaModello(m)}>
                        <Trash2 className="mr-2 h-4 w-4" /> Elimina
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {nuovo && <NuovoModelloDialog nomiEsistenti={modelli.map((m) => m.nome)} onChiudi={() => setNuovo(false)} />}
      {daInstallare && <InstallaModelloDialog modello={daInstallare} onChiudi={() => setDaInstallare(null)} />}
      {inAnteprima && <AnteprimaModelloDialog modello={inAnteprima} onChiudi={() => setInAnteprima(null)} />}
      {daModificare && <ModificaModelloDialog modello={daModificare} onChiudi={() => setDaModificare(null)} />}
    </div>
  );
}
