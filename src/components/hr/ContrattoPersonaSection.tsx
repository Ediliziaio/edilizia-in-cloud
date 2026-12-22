/**
 * Scheda persona → contratto collettivo, ferie e permessi, Cassa Edile. Ogni parte dice prima com'è adesso e poi offre
 * un solo comando. Ciò che vale per tutta l'azienda sta in fondo, in un riquadro solo.
 */
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { HrProfilo } from "@/types/hr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useContrattiPersonale, type ConfigurazioneContratto } from "@/hooks/useContrattiPersonale";
import { usePermissions } from "@/hooks/usePermissions";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { oreInMinuti, validaContratto } from "@/lib/personale/contrattoApplicabile";
import { CassaEdileSection } from "./CassaEdileSection";
import { FeriePermessiSection } from "./FeriePermessiSection";
import { HrQueryError } from "./HrQueryError";
import { numero, oggi } from "./registroUi";
import { useBozzaScheda } from "./scheda/bozze";
import { Campo, GrigliaCampi, SezioneScheda } from "./scheda/CampiScheda";

/** Dal lunedì, con l'indice che usa il calendario (domenica = 0). */
const GIORNI = [["Lun", "Lunedì", 1], ["Mar", "Martedì", 2], ["Mer", "Mercoledì", 3], ["Gio", "Giovedì", 4], ["Ven", "Venerdì", 5], ["Sab", "Sabato", 6], ["Dom", "Domenica", 0]] as const;
/** Il database vuole la versione del CCNL: chi non la conosce non deve inventarla. */
const VERSIONE_NON_INDICATA = "Non indicata";

export function ContrattoPersonaSection({ companyId, profiloId, persona, saldiInGiorni }: {
  companyId: string; profiloId: string; persona: Partial<HrProfilo>; saldiInGiorni?: ReactNode;
}) {
  const [aziendaAperta, setAziendaAperta] = useState(false);
  return (
    <>
      <SezioneScheda titolo="Contratto collettivo (CCNL)">
        <Ccnl key={companyId + profiloId} companyId={companyId} profile={profiloId} persona={persona} />
      </SezioneScheda>
      <FeriePermessiSection key={companyId + profiloId} companyId={companyId} profiloId={profiloId} persona={persona}>{saldiInGiorni}</FeriePermessiSection>
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">Cassa Edile e file per il consulente</summary>
        <div className="mt-3"><CassaEdileSection key={companyId + profiloId} company={companyId} profile={profiloId} /></div>
      </details>
      {/* Resta montato dopo la prima apertura: richiudendo non si perde quello che si sta scrivendo. */}
      <details className="rounded-lg border p-3" onToggle={(e) => { if (e.currentTarget.open) setAziendaAperta(true); }}>
        <summary className="cursor-pointer text-sm font-medium">Valori uguali per tutta l'azienda</summary>
        {aziendaAperta && (
          <div className="mt-3 space-y-5">
            <p className="text-xs font-medium text-amber-800">Quello che cambi qui vale per tutte le persone che non hanno un valore proprio.</p>
            <SezioneScheda titolo="CCNL dell'azienda"><Ccnl companyId={companyId} profile={null} persona={{}} /></SezioneScheda>
            <SezioneScheda titolo="Cassa Edile dell'azienda"><CassaEdileSection company={companyId} profile={null} /></SezioneScheda>
          </div>
        )}
      </details>
    </>
  );
}

const settimana = (minuti: readonly number[]) => `${numero(minuti.reduce((a, b) => a + b, 0) / 60)} ore a settimana`;
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const riga = (d: ConfigurazioneContratto["dati"]) => [d.ccnl, maiuscola(d.qualifica), d.livello && `livello ${d.livello}`].filter(Boolean).join(" · ");

function Ccnl({ companyId, profile, persona }: { companyId: string; profile: string | null; persona: Partial<HrProfilo> }) {
  const permessi = usePermissions();
  const modifica = !!permessi.canEditPersone && !permessi.solaLettura && !permessi.isLoading;
  const q = useContrattiPersonale(companyId, profile);
  const [aperto, setAperto] = useState(false);
  if (q.isLoading) return <p role="status" className="text-sm text-muted-foreground">Caricamento…</p>;
  if (q.isError) return <HrQueryError label="Contratto collettivo non disponibile" onRetry={q.refetch} />;
  const righe = q.data ?? [];
  const sue = righe.filter((r) => r.profilo_id === profile);
  const oggiIso = oggi();
  const vale = righe.filter((r) => r.valido_dal <= oggiIso).sort((a, b) =>
    Number(b.profilo_id === profile) - Number(a.profilo_id === profile) || b.valido_dal.localeCompare(a.valido_dal) || b.revisione - a.revisione)[0];
  const prossima = righe.filter((r) => r.valido_dal > oggiIso && (r.profilo_id === profile || !vale)).sort((a, b) => a.valido_dal.localeCompare(b.valido_dal))[0];
  const scritto = [persona.ccnl, persona.livello_ccnl && `livello ${persona.livello_ccnl}`].filter(Boolean).join(" · ");
  const partenza = sue[0] ?? righe.find((r) => r.profilo_id === null) ?? null;

  if (aperto) return <ModuloCcnl profile={profile} companyId={companyId} persona={persona} partenza={partenza} revisione={sue[0]?.revisione ?? 0} salva={q.salva} onChiudi={() => setAperto(false)} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
        <div className="min-w-0">
          {vale ? (
            <>
              <p className="text-sm font-medium">{riga(vale.dati)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {settimana(vale.dati.minutiSettimana)} · dal {formatDateShort(vale.valido_dal)}{profile && vale.profilo_id === null ? " · uguale per tutta l'azienda" : ""}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">{scritto || "Non inserito"}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {profile ? "Completalo per contare ferie e assenze sulle ore giuste di ogni giorno." : "Se lo inserisci, vale per chi non ha un contratto collettivo suo."}
              </p>
            </>
          )}
          {prossima && <p className="mt-1 text-xs text-muted-foreground">Dal {formatDateShort(prossima.valido_dal)} cambia: {riga(prossima.dati)}</p>}
        </div>
        <Button type="button" size="sm" variant="outline" disabled={!modifica} onClick={() => setAperto(true)}>
          {sue.length ? "Cambia" : scritto ? "Completa" : "Inserisci"}
        </Button>
      </div>
      {sue.length > 1 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Contratti precedenti e futuri ({sue.length})</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {sue.map((r) => <li key={r.id}>Dal {formatDateShort(r.valido_dal)}: {riga(r.dati)}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function ModuloCcnl({ companyId, profile, persona, partenza, revisione, salva, onChiudi }: {
  companyId: string; profile: string | null; persona: Partial<HrProfilo>; partenza: ConfigurazioneContratto | null; revisione: number;
  salva: ReturnType<typeof useContrattiPersonale>["salva"]; onChiudi: () => void;
}) {
  const da = partenza?.dati;
  // Il modello aziendale sta nella stessa pagina: i suoi campi hanno nomi diversi.
  const pre = profile ? "ccnl" : "ccnl-azienda";
  const [d, setD] = useState({
    ccnl: da?.ccnl ?? persona.ccnl ?? "", livello: da?.livello ?? persona.livello_ccnl ?? "", qualifica: (da?.qualifica ?? "") as "operaio" | "impiegato" | "",
    versione: !da || da.versioneCcnl === VERSIONE_NON_INDICATA ? "" : da.versioneCcnl, integrativo: da?.integrativoTerritoriale ?? "", dal: oggi(),
  });
  // Le ore partono dall'orario già scritto nella scheda: non si riscrivono due volte.
  const [ore, setOre] = useState<string[]>(() => {
    if (da) return da.minutiSettimana.map((m) => String(m / 60));
    const giorno = Number(persona.ore_giornaliere) || 0;
    const settimanaVuota = Array.from({ length: 7 }, () => "0");
    for (const [sigla, , i] of GIORNI) if (persona.giorni_lavorativi?.includes(sigla)) settimanaVuota[i] = String(giorno);
    return settimanaVuota;
  });
  const richiesta = useRef<string | null>(null);
  useBozzaScheda(true, "Contratto collettivo", "contratto");
  const cambia = (patch: Partial<typeof d>) => { richiesta.current = null; setD((x) => ({ ...x, ...patch })); };
  const totale = ore.reduce((n, x) => n + (Number(x) || 0), 0);

  const conferma = async () => {
    const manca = !d.ccnl.trim() ? "Scrivi il contratto collettivo, per esempio Edilizia Industria." : !d.qualifica ? "Scegli operaio o impiegato." : !d.livello.trim() ? "Scrivi il livello." : !d.dal ? "Indica da quando vale." : null;
    if (manca) { toast.error(manca); return; }
    let minutiSettimana: number[];
    try {
      minutiSettimana = ore.map((x) => oreInMinuti(Number(x || 0)));
      if (minutiSettimana.some((m) => m > 1440)) throw new Error();
    } catch { toast.error("Controlla le ore dei giorni: da 0 a 24."); return; }
    const dati = {
      ccnl: d.ccnl.trim(), livello: d.livello.trim(), qualifica: d.qualifica as "operaio" | "impiegato", versioneCcnl: d.versione.trim() || VERSIONE_NON_INDICATA,
      integrativoTerritoriale: d.integrativo.trim() || null, minutiSettimana, eccezioni: da?.eccezioni ?? {},
    };
    try {
      validaContratto({ ...dati, id: "nuovo", companyId, profiloId: profile, dal: d.dal, al: null, revisione: revisione + 1 });
      richiesta.current ??= crypto.randomUUID();
      await salva.mutateAsync({ dal: d.dal, dati, attesa: revisione, richiesta: richiesta.current });
    } catch (e) { toast.error(messaggioErrore(e, "Contratto non salvato. Riprova.")); return; }
    toast.success("Contratto salvato");
    onChiudi();
  };

  return (
    <fieldset aria-label="Modifica contratto collettivo" disabled={salva.isPending} aria-busy={salva.isPending} className="space-y-4 rounded-lg border bg-muted/20 p-3">
      <GrigliaCampi>
        <Campo id={`${pre}-nome`} etichetta="Contratto collettivo"><Input value={d.ccnl} maxLength={200} placeholder="Edilizia Industria" onChange={(e) => cambia({ ccnl: e.target.value })} /></Campo>
        <Campo id={`${pre}-livello`} etichetta="Livello"><Input value={d.livello} maxLength={100} onChange={(e) => cambia({ livello: e.target.value })} /></Campo>
        <Campo id={`${pre}-qualifica`} etichetta="Qualifica">
          <UniformSelect className="w-full" value={d.qualifica} onChange={(e) => cambia({ qualifica: e.target.value as typeof d.qualifica })}>
            <option value="">Scegli</option><option value="operaio">Operaio</option><option value="impiegato">Impiegato</option>
          </UniformSelect>
        </Campo>
        <Campo id={`${pre}-dal`} etichetta="Vale dal"><Input type="date" value={d.dal} onChange={(e) => cambia({ dal: e.target.value })} /></Campo>
      </GrigliaCampi>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Ore di lavoro al giorno, senza pausa · {numero(totale)} a settimana</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {GIORNI.map(([sigla, nome, i]) => (
            <div key={i}>
              <label htmlFor={`${pre}-giorno-${i}`} className="text-xs text-muted-foreground"><span aria-hidden="true">{sigla}</span><span className="sr-only">{nome}</span></label>
              <Input id={`${pre}-giorno-${i}`} type="number" min="0" max="24" step="any" className="px-2" value={ore[i]}
                onChange={(e) => { const v = e.target.value; richiesta.current = null; setOre((o) => o.map((x, k) => (k === i ? v : x))); }} />
            </div>
          ))}
        </div>
      </fieldset>
      <details>
        <summary className="cursor-pointer text-sm">Altri dati (facoltativi)</summary>
        <div className="mt-3"><GrigliaCampi>
          <Campo id={`${pre}-versione`} etichetta="Versione o rinnovo"><Input value={d.versione} maxLength={200} onChange={(e) => cambia({ versione: e.target.value })} /></Campo>
          <Campo id={`${pre}-integrativo`} etichetta="Integrativo territoriale"><Input value={d.integrativo} onChange={(e) => cambia({ integrativo: e.target.value })} /></Campo>
        </GrigliaCampi></div>
      </details>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void conferma()}>Salva contratto</Button>
        <Button type="button" size="sm" variant="outline" onClick={onChiudi}>Annulla</Button>
      </div>
    </fieldset>
  );
}
