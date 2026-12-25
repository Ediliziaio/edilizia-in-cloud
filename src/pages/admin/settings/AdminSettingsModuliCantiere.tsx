/**
 * Area superadmin → Impostazioni → Modelli di cantiere: la libreria di settore che le aziende trovano
 * nell'editor del loro modulo (Impostazioni → Rapportini e presenze).
 *
 * Perché sta nel database e non nel codice: i modelli sono testo che cambia col mestiere, non col
 * programma. Qui si corregge un'etichetta, si aggiunge un campo o un modello nuovo («Movimento terra»)
 * senza un rilascio. Nel codice resta solo la copia di scorta (src/lib/campo/moduliPreset.ts), che vale
 * se questa tabella non si legge.
 *
 * Un modello di sistema non si cancella: si spegne, così chi lo ha già adottato sa da dove veniva.
 */
import { useMemo, useState } from "react";
import { ClipboardList, Plus, Save, Power, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EditorCampi } from "@/components/settings/ModuliCantiereConfig";
import { AnteprimaModuloDialog } from "@/components/settings/AnteprimaModuloDialog";
import { useLibreriaCompleta, useSalvaLibreria, type ModelloLibreria } from "@/hooks/useLibreriaModuli";
import { SETTORI_AZIENDA } from "@/lib/campo/moduliPreset";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { SCHEMA_COME_OGGI, chiaveDaEtichetta, validaSchema, type ModuloSchema } from "../../../../supabase/functions/_shared/moduliCantiere";

const vuoto = (tipo: ModelloLibreria["tipo"]): ModelloLibreria => ({
  id: "", nome: "", tipo, settori: [], ordine: 100, attivo: true, diSistema: false,
  schema: tipo === "verbale" ? { ...SCHEMA_COME_OGGI, voci: [""], dal_cantiere: true } : SCHEMA_COME_OGGI,
});

/** Le chiavi dei campi nuovi nascono dal nome, come nell'editor dell'azienda. */
function fissaChiavi(s: ModuloSchema): ModuloSchema {
  const usate = s.campi.filter(c => !c.chiave.startsWith("nuovo_")).map(c => c.chiave);
  return {
    ...s,
    campi: s.campi.map(c => {
      const etichetta = c.etichetta.trim();
      if (!c.chiave.startsWith("nuovo_")) return { ...c, etichetta };
      const chiave = chiaveDaEtichetta(etichetta, usate);
      usate.push(chiave);
      return { ...c, etichetta, chiave };
    }),
  };
}

export default function AdminSettingsModuliCantiere() {
  const { data: libreria = [], isLoading, isError, refetch } = useLibreriaCompleta();
  const salva = useSalvaLibreria();
  const [bozza, setBozza] = useState<ModelloLibreria | null>(null);
  const aperto = bozza;

  const gruppi = useMemo(() => ({
    rapportino: libreria.filter(m => m.tipo === "rapportino"),
    verbale: libreria.filter(m => m.tipo === "verbale"),
  }), [libreria]);

  const conferma = async () => {
    if (!aperto) return;
    const schema = fissaChiavi(aperto.schema);
    const errori = [
      ...(/^[a-z0-9_]{2,40}$/.test(aperto.id) ? [] : ["Il codice è minuscolo, con lettere, numeri e trattini bassi (2-40 caratteri)."]),
      ...(aperto.nome.trim() ? [] : ["Dai un nome al modello."]),
      ...validaSchema(schema),
    ];
    if (errori.length) { toast.error(errori[0]); return; }
    try {
      await salva.mutateAsync({ ...aperto, schema });
      toast.success("Modello salvato");
      setBozza(null);
    } catch (e) { toast.error(messaggioErrore(e)); }
  };

  const elimina = async (m: ModelloLibreria) => {
    if (!m.rigaId) return;
    const domanda = m.diSistema
      ? `«${m.nome}» è un modello di sistema: si spegne, non si cancella. Continuare?`
      : `Eliminare «${m.nome}» dalla libreria?`;
    if (!window.confirm(domanda)) return;
    try {
      await salva.mutateAsync({ ...m, eliminare: true });
      toast.success(m.diSistema ? "Modello spento" : "Modello eliminato");
      if (bozza?.rigaId === m.rigaId) setBozza(null);
    } catch (e) { toast.error(messaggioErrore(e)); }
  };

  return (
    <PaginaAzienda titolo="Modelli di cantiere" icona={ClipboardList}>
      <p className="text-xs text-muted-foreground">
        I modelli di partenza che le aziende trovano in Impostazioni → Rapportini e presenze, per settore.
        Si correggono qui, senza un rilascio.
      </p>

      {isError && <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-3">
        Non riesco a leggere la libreria.<Button size="sm" variant="outline" onClick={() => refetch()}>Riprova</Button>
      </AlertDescription></Alert>}

      {(["rapportino", "verbale"] as const).map(tipo => (
        <Card key={tipo} role="region" className="overflow-hidden" aria-label={tipo === "rapportino" ? "Modelli di rapportino" : "Modelli di verbale"}>
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <h2 className="text-sm font-semibold">{tipo === "rapportino" ? "Rapportino" : "Verbale di collaudo"}</h2>
            <Button type="button" size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setBozza(vuoto(tipo))}>
              <Plus />Nuovo modello
            </Button>
          </div>
          <CardContent className="p-0">
            {isLoading ? <p className="p-3 text-sm text-muted-foreground">Carico…</p> : (
              <Table>
                <caption className="sr-only">Modelli di {tipo}</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nome</TableHead>
                    <TableHead>Codice</TableHead>
                    <TableHead>Settori</TableHead>
                    <TableHead className="text-right">Campi</TableHead>
                    <TableHead className="text-right">Ordine</TableHead>
                    <TableHead><span className="sr-only">Azioni</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {gruppi[tipo].map(m => {
                    const settori = (m.settori ?? []).join(", ") || "—";
                    return (
                      <TableRow key={m.rigaId ?? m.id} className={cn("whitespace-nowrap", !m.attivo && "text-muted-foreground")}>
                        <TableCell className="font-medium">{m.nome}{m.attivo ? "" : " · spento"}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{m.id}</TableCell>
                        <TableCell className="max-w-72 truncate text-muted-foreground" title={settori}>{settori}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.schema.campi.filter(c => !c.archiviato).length}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{m.ordine}</TableCell>
                        <TableCell className="py-1">
                          <div className="flex justify-end gap-1">
                            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setBozza(m)}>Apri</Button>
                            <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-destructive"
                              aria-label={m.diSistema ? `Spegni ${m.nome}` : `Elimina ${m.nome}`} onClick={() => void elimina(m)}>
                              {m.diSistema ? <Power className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {gruppi[tipo].length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nessun modello.</TableCell></TableRow>}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ))}

      {aperto && (
        <Card role="region" className="space-y-3 p-3" aria-label="Modello aperto">
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid min-w-56 flex-1 gap-1 text-xs text-muted-foreground">Nome
              <Input value={aperto.nome} maxLength={80} aria-label="Nome del modello"
                onChange={e => setBozza({ ...aperto, nome: e.target.value })} className="h-9" />
            </label>
            <label className="grid w-48 gap-1 text-xs text-muted-foreground">Codice
              <Input value={aperto.id} maxLength={40} aria-label="Codice del modello" disabled={!!aperto.rigaId}
                onChange={e => setBozza({ ...aperto, id: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} className="h-9 font-mono" />
            </label>
            <label className="grid w-24 gap-1 text-xs text-muted-foreground">Ordine
              <Input type="number" value={aperto.ordine} aria-label="Ordine"
                onChange={e => setBozza({ ...aperto, ordine: Number(e.target.value) || 0 })} className="h-9" />
            </label>
            <label className="flex h-9 items-center gap-2 text-xs">Acceso
              <Switch aria-label="Acceso" checked={aperto.attivo} onCheckedChange={attivo => setBozza({ ...aperto, attivo })} />
            </label>
            <AnteprimaModuloDialog schema={aperto.schema} nome={aperto.nome} />
          </div>
          <label className="grid gap-1 text-xs text-muted-foreground">Descrizione, una riga: è quella che l'azienda legge
            <Textarea value={aperto.descrizione ?? ""} maxLength={300} rows={2} aria-label="Descrizione"
              onChange={e => setBozza({ ...aperto, descrizione: e.target.value })} />
          </label>
          <fieldset className="rounded-lg border p-2">
            <legend className="px-1 text-xs font-medium">Settori a cui proporlo (anagrafica dell'azienda)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {SETTORI_AZIENDA.map(s => (
                <label key={s} className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={(aperto.settori ?? []).includes(s)} aria-label={s}
                    onChange={e => setBozza({
                      ...aperto,
                      settori: e.target.checked ? [...(aperto.settori ?? []), s] : (aperto.settori ?? []).filter(x => x !== s),
                    })} />
                  {s}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Nessun settore: resta in libreria, non viene proposto.</p>
          </fieldset>
          {aperto.tipo === "verbale" && (
            <div className="space-y-2">
              <Label className="text-sm font-semibold">Voci da controllare</Label>
              {(aperto.schema.voci ?? []).map((v, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input value={v} maxLength={160} aria-label={`Voce ${i + 1}`} className="h-9"
                    onChange={e => setBozza({ ...aperto, schema: { ...aperto.schema, voci: (aperto.schema.voci ?? []).map((x, k) => k === i ? e.target.value : x) } })} />
                  <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-destructive" aria-label={`Togli la voce ${i + 1}`}
                    onClick={() => setBozza({ ...aperto, schema: { ...aperto.schema, voci: (aperto.schema.voci ?? []).filter((_, k) => k !== i) } })}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline"
                onClick={() => setBozza({ ...aperto, schema: { ...aperto.schema, voci: [...(aperto.schema.voci ?? []), ""] } })}>
                <Plus className="mr-1.5 h-4 w-4" />Aggiungi una voce
              </Button>
            </div>
          )}
          <div className="space-y-2">
            <Label className="text-sm font-semibold">Campi del modello</Label>
            <EditorCampi tipoModulo={aperto.tipo} campi={aperto.schema.campi} uso={{}} bloccato={salva.isPending}
              onChange={campi => setBozza({ ...aperto, schema: { ...aperto.schema, campi } })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setBozza(null)} disabled={salva.isPending}>Chiudi</Button>
            <Button type="button" size="sm" onClick={() => void conferma()} disabled={salva.isPending}>
              <Save className="mr-1.5 h-4 w-4" />Salva
            </Button>
          </div>
        </Card>
      )}
    </PaginaAzienda>
  );
}
