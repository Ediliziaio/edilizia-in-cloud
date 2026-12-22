/**
 * Scheda persona → Ferie e permessi. Prima si vede quanto resta, poi si cambia.
 * Finché non c'è un saldo in ore l'approvazione delle richieste usa i giorni della scheda: si mostrano quelli, non
 * «da configurare».
 */
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { HrProfilo } from "@/types/hr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { usePermissions } from "@/hooks/usePermissions";
import { useContrattiPersonale, type ConfigurazioneContratto } from "@/hooks/useContrattiPersonale";
import { useRegistroPersonale } from "@/hooks/useRegistroPersonale";
import { formatDateShort } from "@/lib/formatters";
import { CAUSALI_EDILI, oreInMinuti, type CausaleEdile } from "@/lib/personale/contrattoApplicabile";
import { saldiEdili, ultimeVersioni, type MovimentoEdile, type RigaRegistro } from "@/lib/personale/registroEdile";
import { HrQueryError } from "./HrQueryError";
import { conDate, numero, oggi, ore, scriviRegistro } from "./registroUi";
import { useBozzaScheda } from "./scheda/bozze";
import { Campo, GrigliaCampi, RigaInterruttore, SezioneScheda } from "./scheda/CampiScheda";

type ConSaldo = "ferie" | "permesso_retribuito";
type TipoMovimento = Exclude<MovimentoEdile["tipo"], "saldo_iniziale">;
const NOMI: Record<ConSaldo, string> = { ferie: "Ferie", permesso_retribuito: "Permessi" };
const TIPI: Record<MovimentoEdile["tipo"], string> = {
  saldo_iniziale: "Saldo di partenza", maturazione: "Ore maturate", rettifica: "Correzione", assenza: "Assenza",
};
const STATI: Record<MovimentoEdile["stato"], string> = { approvata: "approvata", consuntivata: "fatta", annullata: "annullata" };

/** Ore scritte a mano in minuti, con il segno. Vuoto o non valido: `null`. */
function minutiDa(testo: string): number | null {
  if (!testo.trim()) return null;
  try { return Math.sign(Number(testo)) * oreInMinuti(Math.abs(Number(testo))); } catch { return null; }
}

export function FeriePermessiSection({ companyId, profiloId, persona, children }: {
  companyId: string; profiloId: string; persona: Partial<HrProfilo>;
  /** I saldi in giorni e i ROL, che si salvano con il resto della scheda. */
  children?: ReactNode;
}) {
  const q = useRegistroPersonale(companyId, profiloId);
  const contratti = useContrattiPersonale(companyId, profiloId);
  const p = usePermissions();
  const modifica = !!p.canEditPersone && !p.solaLettura && !p.isLoading;
  const [modulo, setModulo] = useState<"partenza" | "movimento" | null>(null);

  if (q.isLoading) return <SezioneScheda titolo="Ferie e permessi"><p role="status" className="text-sm text-muted-foreground">Caricamento…</p></SezioneScheda>;
  if (q.isError) return <SezioneScheda titolo="Ferie e permessi"><HrQueryError label="Ferie e permessi non disponibili" onRetry={q.refetch} /></SezioneScheda>;

  const righe = q.data ?? [];
  const movimenti = righe.filter((r) => r.tipo === "movimento") as RigaRegistro<MovimentoEdile>[];
  const saldi = saldiEdili(movimenti, oggi()).filter((s): s is typeof s & { causale: ConSaldo } => s.causale in NOMI);
  const daPartire = saldi.filter((s) => !s.configurato).map((s) => s.causale);
  const avvisi = (righe.filter((r) => r.tipo === "avviso") as RigaRegistro<{ causale: string; al: string; nota: string }>[])
    .filter((r) => { const s = saldi.find((x) => x.causale === r.dati.causale); return !s?.dal || r.dati.al >= s.dal; });
  const oreGiorno = Number(persona.ore_giornaliere) > 0 ? Number(persona.ore_giornaliere) : null;
  const giorni = (minuti: number) => oreGiorno && minuti ? `circa ${numero(Math.round((minuti / 60 / oreGiorno) * 10) / 10)} giorni` : null;
  const nellaScheda: Record<ConSaldo, { resta?: number | null; anno?: number | null; unita: string }> = {
    ferie: { resta: persona.ferie_residue, anno: persona.ferie_anno_giorni, unita: "giorni" },
    permesso_retribuito: { resta: persona.permessi_residui_ore, anno: persona.permessi_anno_ore, unita: "ore" },
  };
  const scritto = (n?: number | null) => n != null && !Number.isNaN(n);

  return (
    <SezioneScheda titolo="Ferie e permessi">
      {avvisi.length > 0 && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Ci sono richieste da controllare: il saldo può cambiare.</p>
          <ul className="mt-1 space-y-1 text-xs">{avvisi.map((r) => <li key={r.id}>{conDate(r.dati.nota)}</li>)}</ul>
          <a href="/azienda/personale?tab=richieste" className="mt-2 inline-block text-xs underline">Apri Richieste</a>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {saldi.map((s) => {
          const vecchio = nellaScheda[s.causale];
          return (
            <div key={s.causale} role="group" aria-label={NOMI[s.causale]} className="rounded-lg border p-3">
              <p className="text-sm font-medium">{NOMI[s.causale]}</p>
              {s.residuo !== null ? (
                <>
                  <p className="mt-1 text-xl font-semibold">{ore(s.residuo)} <span className="text-sm font-normal text-muted-foreground">rimaste</span></p>
                  {giorni(s.residuo) && <p className="text-xs text-muted-foreground">{giorni(s.residuo)}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">
                    Dal {formatDateShort(s.dal!)}: {ore(s.maturato)} avute, {ore(s.fruito)} usate, {ore(s.prenotato)} già approvate
                  </p>
                </>
              ) : scritto(vecchio.resta) ? (
                <>
                  <p className="mt-1 text-xl font-semibold">{numero(vecchio.resta!)} {vecchio.unita} <span className="text-sm font-normal text-muted-foreground">{vecchio.unita === "ore" ? "rimaste" : "rimasti"}</span></p>
                  {scritto(vecchio.anno) && <p className="mt-1 text-xs text-muted-foreground">su {numero(vecchio.anno!)} all'anno</p>}
                </>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Nessun saldo inserito</p>
              )}
            </div>
          );
        })}
      </div>

      {modulo === null && (
        <div className="flex flex-wrap gap-2">
          {daPartire.length < saldi.length && <Button type="button" size="sm" variant="outline" disabled={!modifica} onClick={() => setModulo("movimento")}>Aggiungi o correggi ore</Button>}
          {daPartire.length > 0 && <Button type="button" size="sm" variant="outline" disabled={!modifica} onClick={() => setModulo("partenza")}>
            {daPartire.length === saldi.length ? "Conta ferie e permessi in ore" : `Conta in ore anche ${daPartire[0] === "ferie" ? "le ferie" : "i permessi"}`}
          </Button>}
        </div>
      )}
      {modulo === "partenza" && daPartire.length > 0 && (
        <SaldoDiPartenza contratti={contratti.data} causali={daPartire} oreGiorno={oreGiorno} save={q.save} onChiudi={() => setModulo(null)}
          proposte={{ ferie: scritto(persona.ferie_residue) && oreGiorno ? persona.ferie_residue! * oreGiorno : null, permesso_retribuito: scritto(persona.permessi_residui_ore) ? persona.permessi_residui_ore! : null }} />
      )}
      {modulo === "movimento" && <NuovoMovimento saldi={saldi} save={q.save} onChiudi={() => setModulo(null)} />}

      {movimenti.length > 0 && <Movimenti movimenti={movimenti} righe={righe} profiloId={profiloId} modifica={modifica} save={q.save} />}
      {children}
    </SezioneScheda>
  );
}

type Salvataggio = ReturnType<typeof useRegistroPersonale>["save"];

function SaldoDiPartenza({ contratti, causali, oreGiorno, proposte, save, onChiudi }: {
  /** Assente finché non è stato letto: in quel caso non si avvisa. */
  contratti?: ConfigurazioneContratto[]; causali: ConSaldo[]; oreGiorno: number | null; proposte: Record<ConSaldo, number | null>; save: Salvataggio; onChiudi: () => void;
}) {
  const [valori, setValori] = useState<Record<ConSaldo, string>>(() => ({
    ferie: proposte.ferie === null ? "" : String(proposte.ferie),
    permesso_retribuito: proposte.permesso_retribuito === null ? "" : String(proposte.permesso_retribuito),
  }));
  const [data, setData] = useState(oggi);
  const richieste = useRef<Partial<Record<ConSaldo, string>>>({});
  useBozzaScheda(true, "Ferie e permessi", "contratto");
  const salva = async () => {
    const scritti = causali.filter((c) => valori[c].trim());
    if (!scritti.length) { toast.error("Scrivi le ore di ferie o di permessi. Zero è un valore valido."); return; }
    if (!data) { toast.error("Indica la data del saldo."); return; }
    const sbagliato = scritti.find((c) => minutiDa(valori[c]) === null);
    if (sbagliato) { toast.error(`${NOMI[sbagliato]}: controlla le ore.`); return; }
    for (const causale of scritti) {
      const ok = await scriviRegistro(save, "movimento", {
        causale, tipo: "saldo_iniziale", stato: "consuntivata", nota: "Saldo di partenza inserito dall'ufficio", origine: null,
        giorni: [{ data, minuti: minutiDa(valori[causale]), orderId: null }],
      }, richieste.current[causale] ??= crypto.randomUUID());
      if (!ok) return; // quello già salvato sparisce dal modulo, resta da riprovare solo l'altro
    }
    toast.success("Saldi salvati");
    onChiudi();
  };
  return (
    <fieldset aria-label="Conta in ore" disabled={save.isPending} className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <p className="text-sm">Scrivi quante ore restano. Da quella data le richieste approvate si tolgono da sole.</p>
      {contratti && data && !contratti.some((c) => c.valido_dal <= data) && (
        <p role="alert" className="text-sm text-amber-800">Prima inserisci il contratto collettivo qui sopra, valido da questa data: senza, le richieste non si possono approvare.</p>
      )}
      <GrigliaCampi>
        {causali.map((c) => {
          const minuti = minutiDa(valori[c]);
          return (
            <Campo key={c} id={`partenza-${c}`} etichetta={c === "ferie" ? "Ore di ferie rimaste" : "Ore di permesso rimaste"}
              aiuto={minuti && oreGiorno ? `Sono ${numero(Math.round((minuti / 60 / oreGiorno) * 10) / 10)} giorni da ${numero(oreGiorno)} ore` : undefined}>
              <Input type="number" step="any" value={valori[c]} onChange={(e) => { delete richieste.current[c]; setValori((v) => ({ ...v, [c]: e.target.value })); }} />
            </Campo>
          );
        })}
        <Campo id="partenza-data" etichetta="Alla data">
          <Input type="date" value={data} onChange={(e) => { richieste.current = {}; setData(e.target.value); }} />
        </Campo>
      </GrigliaCampi>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void salva()}>Salva saldi</Button>
        <Button type="button" size="sm" variant="outline" onClick={onChiudi}>Annulla</Button>
      </div>
    </fieldset>
  );
}

function NuovoMovimento({ saldi, save, onChiudi }: {
  saldi: (ReturnType<typeof saldiEdili>[number] & { causale: ConSaldo })[]; save: Salvataggio; onChiudi: () => void;
}) {
  const conSaldo = saldi.filter((s) => s.configurato);
  const [tipo, setTipo] = useState<TipoMovimento>("maturazione");
  const [causale, setCausale] = useState<CausaleEdile>(conSaldo[0]?.causale ?? "ferie");
  const [valore, setValore] = useState("");
  const [data, setData] = useState(oggi);
  const [nota, setNota] = useState("");
  const richiesta = useRef<string | null>(null);
  useBozzaScheda(true, "Ferie e permessi", "contratto");
  const cambia = (fn: () => void) => { richiesta.current = null; fn(); };
  const minuti = minutiDa(valore);
  const residuo = saldi.find((s) => s.causale === causale)?.residuo ?? null;
  const dopo = minuti !== null && residuo !== null ? residuo + (tipo === "assenza" ? -minuti : minuti) : null;
  const salva = async () => {
    if (minuti === null || minuti === 0) { toast.error("Scrivi quante ore."); return; }
    if (tipo !== "rettifica" && minuti < 0) { toast.error("Per togliere ore scegli «Correggere il saldo»."); return; }
    if (!data) { toast.error("Indica la data."); return; }
    richiesta.current ??= crypto.randomUUID();
    const ok = await scriviRegistro(save, "movimento", {
      causale, tipo, stato: tipo === "assenza" ? "approvata" : "consuntivata",
      giorni: [{ data, minuti, orderId: null }], nota: nota.trim() || `${TIPI[tipo]}, inserita dall'ufficio`, origine: null,
    }, richiesta.current);
    if (!ok) return;
    toast.success("Saldo aggiornato");
    onChiudi();
  };
  return (
    <fieldset aria-label="Aggiungi o correggi ore" disabled={save.isPending} className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <GrigliaCampi>
        <Campo id="mov-tipo" etichetta="Cosa vuoi fare">
          <UniformSelect className="w-full" value={tipo} onChange={(e) => cambia(() => {
            const nuovo = e.target.value as TipoMovimento;
            setTipo(nuovo);
            if (nuovo !== "assenza" && !conSaldo.some((s) => s.causale === causale)) setCausale(conSaldo[0]?.causale ?? "ferie");
          })}>
            <option value="maturazione">Aggiungere ore maturate</option>
            <option value="rettifica">Correggere il saldo</option>
            <option value="assenza">Segnare un'assenza</option>
          </UniformSelect>
        </Campo>
        <Campo id="mov-causale" etichetta="Per">
          <UniformSelect className="w-full" value={causale} onChange={(e) => cambia(() => setCausale(e.target.value as CausaleEdile))}>
            {(tipo === "assenza" ? saldi : conSaldo).map((s) => <option key={s.causale} value={s.causale}>{NOMI[s.causale]}</option>)}
            {tipo === "assenza" && <option value="permesso_non_retribuito_giustificato">Permesso non pagato</option>}
          </UniformSelect>
        </Campo>
        <Campo id="mov-ore" etichetta="Ore" aiuto={dopo !== null ? `Nuovo saldo: ${ore(dopo)}` : tipo === "rettifica" ? "Con il meno davanti le togli, per esempio -8" : undefined}>
          <Input type="number" step="any" value={valore} onChange={(e) => cambia(() => setValore(e.target.value))} />
        </Campo>
        <Campo id="mov-data" etichetta="Data"><Input type="date" value={data} onChange={(e) => cambia(() => setData(e.target.value))} /></Campo>
        <Campo id="mov-nota" etichetta="Nota (facoltativa)" largo><Input value={nota} maxLength={1000} onChange={(e) => cambia(() => setNota(e.target.value))} /></Campo>
      </GrigliaCampi>
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => void salva()}>Salva ore</Button>
        <Button type="button" size="sm" variant="outline" onClick={onChiudi}>Annulla</Button>
      </div>
    </fieldset>
  );
}

function Movimenti({ movimenti, righe, profiloId, modifica, save }: {
  movimenti: RigaRegistro<MovimentoEdile>[]; righe: RigaRegistro[]; profiloId: string; modifica: boolean; save: Salvataggio;
}) {
  const attuali = ultimeVersioni(movimenti);
  const regole = ultimeVersioni(righe.filter((r) => r.tipo === "regole")) as RigaRegistro<{ consentiSaldoNegativo?: boolean }>[];
  const sua = regole.find((r) => r.profilo_id === profiloId) ?? null;
  const sottoZero = !!(sua ?? regole.find((r) => r.profilo_id === null))?.dati.consentiSaldoNegativo;
  const cambiaStato = async (r: RigaRegistro<MovimentoEdile>, stato: MovimentoEdile["stato"]) => {
    if (await scriviRegistro(save, "movimento", { ...r.dati, stato }, crypto.randomUUID(), r)) toast.success("Assenza aggiornata");
  };
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">Movimenti ({attuali.length})</summary>
      <div className="mt-3 space-y-3">
        <ul className="divide-y">
          {attuali.map((r) => {
            const { dati: m } = r;
            const assenza = m.tipo === "assenza";
            const totale = m.giorni.reduce((n, g) => n + g.minuti, 0);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <div>
                  <p className="text-sm font-medium">{CAUSALI_EDILI[m.causale].label}: {assenza ? "-" : ""}{ore(totale)}</p>
                  <p className="text-muted-foreground">{formatDateShort(m.giorni[0].data)} · {TIPI[m.tipo]}{assenza ? ` ${STATI[m.stato]}` : ""} · {conDate(m.nota)}</p>
                </div>
                {assenza && m.stato !== "annullata" && (
                  <div className="flex items-center gap-1">
                    {m.stato === "approvata" && <Button type="button" size="sm" variant="outline" disabled={!modifica || save.isPending} onClick={() => void cambiaStato(r, "consuntivata")}>Segna come fatta</Button>}
                    {r.revisione > 0
                      ? <Button type="button" size="sm" variant="ghost" disabled={!modifica || save.isPending} onClick={() => void cambiaStato(r, "annullata")}>{m.origine?.startsWith("hr_richieste:") ? "Torna ad approvata" : "Annulla assenza"}</Button>
                      : <a className="px-2 underline" href="/azienda/personale?tab=richieste">Apri richiesta</a>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <fieldset disabled={!modifica || save.isPending}>
          <RigaInterruttore id="saldo-sotto-zero" etichetta="Il saldo può andare sotto zero" aiuto="Vale solo per questa persona e si salva subito."
            attivo={sottoZero} onCambia={(v) => void scriviRegistro(save, "regole", { consentiSaldoNegativo: v, nota: "Regola modificata dall'ufficio" }, crypto.randomUUID(), sua)} />
        </fieldset>
      </div>
    </details>
  );
}
