import { unitaStandard } from "@/lib/computo/unitaStandard";
import { CostoDaListino } from "./CostoDaListino";
// src/components/orders/SchedaVoce.tsx
// Tutto di una voce in una finestra grande: si apre dalla riga e si scorre alla voce dopo senza chiuderla.
import { numeroEditor, arrotondaDecimale } from "@/lib/computo/editorNativo";
import { fineDaDurata, durataDaDate } from "@/lib/orders/durataGantt";
import { oltreContratto, VendutoNonConfermato } from "@/lib/orders/limiteVenduto";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useState, useRef, useImperativeHandle, type Ref, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ArrowDown, ArrowUp, Check, CheckCircle2, ChevronLeft, ChevronRight, ListChecks, MoreHorizontal, Pencil, Trash2, Users } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { dateValide, type RigaDistinta } from "@/lib/orders/distintaLavorazioni";
import { conAliquota } from "@/lib/orders/ivaCommessa";
import type { DatiVoce } from "@/hooks/useSottofasi";
import { percentualeDaQuantita, quantitaEseguita } from "@/lib/orders/sottofasi";
import { OfficeSelect } from "./OfficeSelect";
import { AzioniLavorazioni, AzioniTestata } from "./AzioniLavorazioni";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

// La tabella non è nei tipi generati con le colonne usate qui.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const giorno = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function Riquadro({ titolo, children }: { titolo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 rounded-xl border p-3">
      <h3 className="text-[13px] font-semibold">{titolo}</h3>
      {children}
    </section>
  );
}

function Dato({ etichetta, valore, forte }: { etichetta: string; valore: React.ReactNode; forte?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{etichetta}</dt>
      <dd className={`text-right tabular-nums ${forte ? "font-semibold" : ""}`}>{valore}</dd>
    </div>
  );
}

interface RapportinoVoce { id: string; data: string; stato: string; chi: string; ore: number | null; cosa: string }

/**
 * Chi ci ha lavorato, quando e quanto: dai rapportini (inviati o approvati, i rifiutati no) che nominano questa
 * sottofase. Il nome è di chi ha scritto il rapportino; la squadra si legge dalle sue presenze.
 */
function RapportiniVoce({ orderId, sottofaseId, unita }: { orderId: string; sottofaseId: string; unita?: string | null }) {
  const t = useT();
  const { data, isLoading, isError } = useQuery({
    queryKey: ["rapportini-sottofase", orderId, sottofaseId],
    staleTime: 60_000,
    queryFn: async (): Promise<RapportinoVoce[]> => {
      const { data: righe, error } = await db
        .from("campo_rapportini")
        .select("id, data_lavoro, stato, user_id, ore_lavorate, presenze, fasi_lavorate")
        .eq("order_id", orderId)
        .neq("stato", "rifiutato")
        .order("data_lavoro", { ascending: false })
        .limit(500);
      if (error) throw error;
      type Riga = { id: string; data_lavoro: string; stato: string; user_id: string | null; ore_lavorate: number | null; presenze: unknown; fasi_lavorate: unknown };
      type Voce = { sottofasi_fatte?: string[]; sottofasi_lavorate?: string[]; sottofasi_avanzate?: Array<{ id: string; quantita?: number; percentuale?: number }> };
      const della = (r: Riga): Voce | undefined => (Array.isArray(r.fasi_lavorate) ? (r.fasi_lavorate as Voce[]) : []).find((f) =>
        f?.sottofasi_fatte?.includes(sottofaseId) || f?.sottofasi_lavorate?.includes(sottofaseId) || f?.sottofasi_avanzate?.some((a) => a.id === sottofaseId));
      const scelte = ((righe ?? []) as Riga[]).filter((r) => della(r)).slice(0, 20);
      const ids = [...new Set(scelte.map((r) => r.user_id).filter((x): x is string => !!x))];
      const nomi = new Map<string, string>();
      if (ids.length) {
        const { data: profili } = await db.from("profiles").select("id, first_name, last_name").in("id", ids);
        for (const p of (profili ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) nomi.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || t("Senza nome"));
      }
      return scelte.map((r) => {
        const v = della(r)!;
        const avanzata = v.sottofasi_avanzate?.find((a) => a.id === sottofaseId);
        const presenze = Array.isArray(r.presenze) ? (r.presenze as Array<{ nome?: string }>).map((x) => x?.nome).filter(Boolean) : [];
        const cosa = v.sottofasi_fatte?.includes(sottofaseId) ? t("finita") : avanzata?.quantita ? `+${avanzata.quantita.toLocaleString(intlCampo())}${unita ? ` ${unita}` : ""}` : avanzata?.percentuale ? t("fino al {pct}%", { pct: avanzata.percentuale }) : t("ci ha lavorato");
        return { id: r.id, data: r.data_lavoro, stato: r.stato, chi: presenze.length > 1 ? t("{nome} e squadra ({n})", { nome: nomi.get(r.user_id ?? "") ?? "—", n: presenze.length }) : nomi.get(r.user_id ?? "") ?? "—", ore: r.ore_lavorate, cosa };
      });
    },
  });
  if (isLoading) return <p className="text-xs text-muted-foreground">{t("Carico i rapportini…")}</p>;
  if (isError) return <p role="alert" className="text-xs text-muted-foreground">{t("Rapportini non disponibili.")}</p>;
  if (!data?.length) return <p className="text-xs text-muted-foreground">{t("Nessun rapportino dichiara questa voce.")}</p>;
  const persone = [...new Set(data.map((r) => r.chi))];
  return (
    <div className="space-y-1">
      <p className="text-xs">{t("Ci hanno lavorato:")} <span className="font-medium">{persone.join(", ")}</span></p>
      <ul className="divide-y">
        {data.map((r) => (
          <li key={r.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-2 py-0.5 text-xs">
            <span className="tabular-nums">{giorno(r.data)}</span>
            <span className="min-w-0 truncate" title={r.chi}>{r.chi}{r.ore ? ` · ${r.ore} h` : ""}</span>
            <span className={r.stato === "approvato" ? "text-muted-foreground" : "text-orange-800 dark:text-orange-300"}>{r.cosa}{r.stato === "approvato" ? "" : ` · ${t("da approvare")}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A che punto è la voce: i pulsanti salvano subito, il campo col «Salva» che compare solo se si cambia. */
function Avanzamento({ riga: r, puoModificare, onAvanza, onSegna }: { riga: RigaDistinta; puoModificare: boolean; onAvanza: Props["onAvanza"]; onSegna: Props["onSegna"] }) {
  const t = useT();
  const eseguita = quantitaEseguita(r);
  const [quantita, setQuantita] = useState(eseguita === null ? "" : String(eseguita));
  const [pct, setPct] = useState(String(r.percentuale));
  const misurabile = !!r.quantita && r.quantita > 0;
  const nQuantita = quantita === "" ? null : Number(quantita);
  const nPct = Number(pct);
  const pctValida = pct !== "" && Number.isInteger(nPct) && nPct >= 0 && nPct <= 100;
  const quantitaValida = nQuantita !== null && Number.isFinite(nQuantita) && nQuantita >= 0;
  const cambiata = misurabile && quantita !== (eseguita === null ? "" : String(eseguita));
  const cambiataPct = pct !== String(r.percentuale);
  const scegli = (p: number) => onAvanza(r.sottofaseId!, { percentuale: p, quantita_fatta: misurabile ? Math.round((r.quantita! * p) / 100 * 1000) / 1000 : null });
  const salva = () => {
    if (cambiata && quantitaValida) onAvanza(r.sottofaseId!, { percentuale: percentualeDaQuantita(nQuantita!, r.quantita)!, quantita_fatta: nQuantita });
    else if (cambiataPct && pctValida) scegli(nPct);
  };
  const valido = cambiata ? quantitaValida : cambiataPct && pctValida;
  if (r.fatta) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{t("Fatta")}</p>
        {puoModificare && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => onSegna(r.sottofaseId!, false)}>{t("Riapri")}</Button>}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div role="progressbar" aria-label={t("Avanzamento della voce")} aria-valuenow={r.percentuale} aria-valuemin={0} aria-valuemax={100} className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: `${r.percentuale}%` }} />
        </div>
        <span className="w-10 text-right text-sm font-semibold tabular-nums">{r.percentuale}%</span>
      </div>
      {puoModificare && (
        <>
          <div className="flex gap-1">
            {[0, 25, 50, 75].map((p) => (
              <Button key={p} type="button" size="sm" variant={r.percentuale === p ? "secondary" : "outline"} aria-pressed={r.percentuale === p} className="h-7 flex-1 px-0 text-xs tabular-nums" onClick={() => scegli(p)}>{p}%</Button>
            ))}
            <Button type="button" size="sm" variant="outline" className="h-7 flex-1 gap-1 px-0 text-xs text-emerald-700" onClick={() => onSegna(r.sottofaseId!, true)}><Check className="h-3.5 w-3.5" aria-hidden="true" />{t("Fatta")}</Button>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {misurabile && (
              <label className="flex min-w-0 flex-1 items-center gap-1.5">{t("Fatti")}
                <Input type="number" min={0} step="any" value={quantita} onChange={(e) => {setQuantita(e.target.value); setPct(String(r.percentuale));}} aria-label={t("Fatti, su {n}", { n: r.quantita! })} className="h-7 w-24 px-1.5 text-xs" />
                <span className="truncate">{t("su {n}", { n: r.quantita!.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) })}{r.unita ? ` ${r.unita}` : ""}</span>
              </label>
            )}
              <label className="flex min-w-0 flex-1 items-center gap-1.5">{t("Percentuale")}
                <Input type="number" min={0} max={100} value={pct} onChange={(e) => {setPct(e.target.value); setQuantita(eseguita===null?"":String(eseguita));}} className="h-7 w-20 px-1.5 text-xs" />%
              </label>
            {valido && <Button type="button" size="sm" className="h-7 text-xs" onClick={salva}>{t("Salva")}</Button>}
          </div>
          {cambiata && quantitaValida && nQuantita! > r.quantita! && <p className="text-xs text-orange-800 dark:text-orange-300">{t("Più del previsto: la voce risulterà finita.")}</p>}
        </>
      )}
    </div>
  );
}

function positivo(valore: string) {
  const n = numeroEditor(valore);
  return n !== null && n >= 0 ? n : null;
}

type Bozza = { valida:boolean; dati?:DatiVoce };
export function DatiLavorazione({ riga: r, vedeVenduto, vedeCosti, onSalva, onChiudi, bozza }: {
  bozza?: Ref<Bozza>;
  riga: RigaDistinta; vedeVenduto: boolean; vedeCosti: boolean;
  onSalva: NonNullable<Props["onSalvaVoce"]>; onChiudi?: () => void;
}) {
  const tr = useT();
  const base = vedeVenduto && r.quantita && r.venduto != null ? r.venduto / r.quantita : null;
  const numero = (n: number | null | undefined) => String(n ?? "").replace(".", (1.1).toLocaleString(intlCampo()).includes(",") ? "," : ".");
  const iniziale = {
    q: numero(r.quantita), u: r.unita ?? "", i: numero(r.venduto),
    p: base == null ? "" : numero(arrotondaDecimale(base, 6)),
    l: numero(r.costoManodopera ?? 0), m: numero(r.costoMateriali ?? 0),
  };
  const [c, setC] = useState(iniziale);
  const [fisso, setFisso] = useState(base === null);
  const [inviato, setInviato] = useState(false);
  const [errore, setErrore] = useState<"annullata" | "guasto" | null>(null);
  const q = positivo(c.q);
  // Conserva il rapporto originale anche se il valore visualizzato è arrotondato.
  const prezzo = c.p === iniziale.p ? base : positivo(c.p);
  const totale = fisso ? positivo(c.i) : q != null && prezzo != null ? arrotondaDecimale(q * prezzo) : null;
  const l = positivo(c.l), m = positivo(c.m);
  const fatto = r.quantitaFatta ?? 0;
  const nuovoAvanzamento = fatto > 0 && q !== null && percentualeDaQuantita(fatto, r.quantita) === r.percentuale
    ? percentualeDaQuantita(fatto, q) : null;
  const sottoMinimo = q != null && q < fatto;
  const senzaPrezzo = fisso && !c.i.trim() && r.venduto == null;
  const valido = q != null && !sottoMinimo && (!vedeCosti || (l != null && m != null)) &&
    (!vedeVenduto || senzaPrezzo || (totale != null && totale <= 1e12));
  const cambiato = (Object.keys(c) as Array<keyof typeof c>).some(k => c[k] !== iniziale[k]);
  const campo = (k: Exclude<keyof typeof c,"u">, etichetta: string) => (
    <label className="min-w-0 space-y-1 text-xs text-muted-foreground">{etichetta}
      <Input inputMode="decimal" value={c[k]} disabled={inviato}
        onChange={e => setC({ ...c, [k]: e.target.value })} maxLength={24}
        className="h-9 text-sm text-foreground tabular-nums" />
    </label>
  );
  const valori = q == null ? undefined : {
        quantita: q, unita: c.u.trim() || null,
        ...(vedeCosti && l != null && m != null && (!r.voceId || c.l !== iniziale.l || c.m !== iniziale.m) ? { costoManodopera: l, costoMateriali: m } : {}),
        ...(vedeVenduto && totale !== r.venduto ? { importo: totale } : {}),
      };
  useImperativeHandle(bozza,()=>({valida: !cambiato || valido, dati:cambiato ? valori : undefined}));
  async function salva() {
    if (!valido || inviato || q == null) return;
    setInviato(true);
    setErrore(null);
    try {
      await onSalva(r, valori!);
      onChiudi?.();
    } catch (e) {
      setErrore(e instanceof VendutoNonConfermato ? "annullata" : "guasto");
    } finally {
      setInviato(false);
    }
  }
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2">
      {campo("q", tr("Quantità"))}
      <div className="min-w-0 space-y-1">
        <span className="block text-xs text-muted-foreground">{tr("Unità di misura")}</span>
        <div className="flex h-8 items-center overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-primary/40">
          <Input aria-label={tr("Unità di misura")} value={c.u} onChange={e=>setC({...c,u:e.target.value})}
            disabled={inviato || fatto>0} maxLength={15} placeholder={tr("Scrivi o scegli")}
            className="h-[30px] !min-h-0 min-w-0 flex-1 border-0 shadow-none focus-visible:ring-0" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" disabled={inviato || fatto>0} variant="ghost" size="icon" className="!h-[30px] !min-h-0 w-8 shrink-0 rounded-l-none border-l" aria-label={tr("Scegli unità standard")}>
                <ChevronDown className="size-4"/>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[min(22rem,50dvh)] w-60 overflow-y-auto">
              {([...unitaStandard,["m²","Metri quadrati"],["m³","Metri cubi"],["n.","Numero"]] as const).map(([u,nome])=>
                <DropdownMenuItem key={u} onSelect={()=>setC({...c,u})}>
                  <span className="w-16 shrink-0 font-semibold">{u}</span>{tr(nome)}
                  {c.u===u && <Check className="ml-auto size-4 text-primary"/>}
                </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
    {fatto > 0 && <p className="text-xs">{tr("Ultimo avanzamento salvato")} · {fatto.toLocaleString(intlCampo())} {r.unita}. {tr("Correggi prima l’avanzamento per cambiare unità.")}</p>}
    {nuovoAvanzamento != null && !sottoMinimo && nuovoAvanzamento !== r.percentuale &&
      <p className="text-xs text-orange-800 dark:text-orange-300">{tr("Avanzamento dopo la modifica")} {nuovoAvanzamento}%</p>}
    {vedeVenduto && <>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={fisso} disabled={inviato} onChange={e => setFisso(e.target.checked)} />
        {tr("Imponibile fisso al variare della quantità")}
      </label>
      <div className="grid grid-cols-2 items-end gap-2">
        {fisso ? campo("i", tr("Imponibile totale €")) : campo("p", tr("Prezzo di vendita €/unità"))}
        <div className="px-1 text-xs text-muted-foreground" aria-live="polite">
          {tr("Imponibile voce")} <strong className="block text-sm text-foreground">{totale == null ? "—" : formatCurrency(totale)}</strong>
        </div>
      </div>
      {totale != null && totale !== r.venduto && <p className="text-xs text-muted-foreground">
        {tr("Variazione del venduto")} {formatCurrency(totale - (r.venduto ?? 0))}. {tr("Verifica il totale della fase prima del SAL.")}
      </p>}
    </>}
    {vedeCosti && <div className="grid grid-cols-2 gap-2 border-t pt-3">
      <strong className="col-span-2 text-sm">{tr("Costi unitari")}</strong>
      {r.codice && l === 0 && m === 0 && <CostoDaListino codice={r.codice} unita={c.u} disabilitato={inviato}
        applica={(lavoro, materiali) => setC({ ...c, l: numero(lavoro), m: numero(materiali) })} />}
      {campo("l", tr("Lavoro €/unità"))}{campo("m", tr("Materiali €/unità"))}
      {q != null && l != null && m != null && l + m > 0 && <p className="col-span-2 text-xs">{tr("Lavoro e materiali: {importo}", { importo: formatCurrency(q * (l + m)) })}</p>}
    </div>}
    {!valido && cambiato && <p role="alert" className="text-xs text-rose-700">{sottoMinimo ? tr("La quantità è inferiore a quella già eseguita.") : tr("Completa i valori con numeri non negativi.")}</p>}
    {errore === "annullata" && <p role="status">{tr("Modifica annullata")}</p>}
    {errore === "guasto" && <p role="alert">{tr("Salvataggio non riuscito. Riprova.")}</p>}
    {!bozza && <div className="flex flex-wrap items-center justify-end gap-2">
      {cambiato && <span className="mr-auto text-xs text-muted-foreground">{tr("Modifiche da salvare")}</span>}
      {onChiudi && <Button type="button" variant="outline" size="sm" disabled={inviato} onClick={onChiudi}>{tr("Annulla")}</Button>}
      <Button type="button" size="sm" disabled={!valido || !cambiato || inviato} onClick={salva}>
        {inviato ? tr("Salvataggio…") : tr("Salva quantità e prezzi")}
      </Button>
    </div>}
  </div>;
}

export type SalvaScheda = (r:RigaDistinta,dati:Record<string,unknown>)=>Promise<void>;
interface Props {
  onScheda?:SalvaScheda;
  lavorativo?:(d:string)=>boolean;
  riga: RigaDistinta | null;
  /** Dove sta nell'elenco visibile: serve a passare alla voce vicina. */
  posizione: { numero: number; totale: number };
  incorporata?: boolean;
  /** In «Chi lavora» della finestra serve solo chi la fa, non tutta la scheda. */
  parte?: "chi";
  orderId?: string;
  aliquota: number;
  chiLaFa: string[];
  consuntivoFase: number | null;
  vedeVenduto: boolean;
  vedeCosti: boolean;
  vedeMargini: boolean;
  puoModificare: boolean;
  onChiudi: () => void;
  onVicina: (verso: -1 | 1) => void;
  onSegna: (id: string, fatta: boolean) => void;
  onAvanza: (id: string, avanzamento: { percentuale: number; quantita_fatta: number | null }) => void;
  onSalvaVoce?: (riga: RigaDistinta, dati: DatiVoce) => void | Promise<void>;
  /** Chi fa questa sottofase; disponibile solo quando il database ha la tabella. */
  chiSottofase?: Array<{ id: string; nome: string }>;
  chiDisponibile?: boolean;
  opzioniChi?: { persone: ReadonlyArray<{ id: string; nome: string }>; squadre: ReadonlyArray<{ id: string; nome: string }>; ditte: ReadonlyArray<{ id: string; nome: string }> };
  onAggiungiChi?: (valore: string) => void;
  onTogliChi?: (id: string) => void;
  onRisorse?: (id: string, persone: number | null) => void;
  onParallelo?: (id: string, insieme: boolean) => void;
  oggi?: string;
  onPianifica: (id: string, piano: { data_inizio: string | null; data_fine: string | null; giorni: number | null }) => void;
  onRinomina: (id: string, nome: string) => void;
  onSposta: (riga: RigaDistinta, verso: -1 | 1) => void;
  onElimina: (riga: RigaDistinta) => void;
  onAssegna: (faseId: string) => void;
  onCreaSottofasi: (faseId: string) => void;
  onApriScheda: (faseId: string) => void;
}

/** I campi ripartono dai valori salvati con la `key`: cambiando voce, o quando il database completa le date. */
function Contenuto({ onScheda, lavorativo, incorporata, parte, riga: r, orderId, aliquota, chiLaFa, consuntivoFase, vedeVenduto, vedeCosti, vedeMargini, puoModificare, oggi, onSalvaVoce, chiSottofase = [], chiDisponibile, opzioniChi, onAggiungiChi, onTogliChi, onRisorse, onParallelo, onSegna, onAvanza, onPianifica, onAssegna, onCreaSottofasi }: Omit<Props, "riga" | "posizione" | "onChiudi" | "onVicina"> & { riga: RigaDistinta }) {
  const t = useT();
  const unica = !!(onScheda && r.sottofaseId && puoModificare && incorporata);
  const bozza=useRef<Bozza>(null);
  const [percent,setPercent]=useState(String(r.percentuale));
  const [misura,setMisura]=useState(String(quantitaEseguita(r)??""));
  const [modo,setModo]=useState<"pct"|"misura"|null>(null);
  const [persone,setPersone]=useState(String(r.risorse??""));
  const [insieme,setInsieme]=useState(r.inParallelo);
  const [busy,setBusy]=useState(false);
  const [avviso,setAvviso]=useState("");
  const [inizio, setInizio] = useState(r.inizio ?? "");
  const [fine, setFine] = useState(r.fine ?? "");
  const [giorni, setGiorni] = useState(r.giorni ? String(r.giorni) : "");
  const [prezzi, setPrezzi] = useState(!!incorporata && !!r.voceId);
  const cambiato = inizio !== (r.inizio ?? "") || fine !== (r.fine ?? "") || giorni !== (r.giorni ? String(r.giorni) : "");
  const nGiorni = giorni === "" ? null : Number(giorni);
  const giorniValidi = nGiorni === null || (Number.isInteger(nGiorni) && nGiorni >= 1 && nGiorni <= 3650);
  const dateOk = dateValide(inizio || null, fine || null);
  // Cambiando i giorni la fine la ricalcola il database, che riempie solo ciò che manca.
  const salvaDate = () => {
    const giorniCambiati = giorni !== (r.giorni ? String(r.giorni) : "");
    const fineCambiata = fine !== (r.fine ?? "");
    onPianifica(r.sottofaseId!, {
      data_inizio: inizio || null,
      data_fine: giorniCambiati && nGiorni !== null && !fineCambiata && inizio ? null : fine || null,
      // I giorni scritti valgono anche cambiando le date (3 giorni in una settimana); se si toglie la fine, tornerebbero a calcolarla.
      giorni: giorniCambiati ? nGiorni : fineCambiata && !fine ? null : r.giorni,
    });
  };
  const margine = r.venduto && r.previsto !== null ? r.venduto - r.previsto : null;
  const quantita = r.quantita !== null ? `${r.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })}${r.unita ? ` ${r.unita}` : ""}` : null;
  const p=Number(percent);
  const residui=p>0 && p<100 && r.giorniLavorati>0 ? Math.ceil(r.giorniLavorati*(100-p)/p) : null;
  const stima=residui && oggi && lavorativo ? fineDaDurata(inizio && inizio>oggi?inizio:oggi,residui,lavorativo) : "";
  function cambiaPct(v:string){
    setModo("pct");setPercent(v);
    if(r.quantita) setMisura(v===""?"":String(arrotondaDecimale(r.quantita*Number(v)/100,3)));
  }
  async function conferma(){
    if(busy || !onScheda) return;
    const dati:Record<string,unknown>={};
    const eco=bozza.current?.dati;
    const q=eco?.quantita??r.quantita;
    if(bozza.current?.valida===false || !dateOk || !giorniValidi || (persone && (!Number.isInteger(+persone)||+persone<1||+persone>999)) ||
      (modo && (!percent || !Number.isInteger(p)||p<0||p>100|| (modo==="misura" && (!misura || Number(misura)<0))))) {
      setAvviso(t("Controlla date, quantità, persone e percentuale intera da 0 a 100."));return;
    }
    if(cambiato){
      if(lavorativo && ((inizio && !lavorativo(inizio)) || (fine && !lavorativo(fine)))){setAvviso(t("Scegli giorni lavorativi."));return;}
      Object.assign(dati,{data_inizio:inizio||null,data_fine:fine||null,giorni:nGiorni});
    }
    if(insieme!==r.inParallelo) dati.in_parallelo=insieme;
    if(persone!==String(r.risorse??"")) dati.risorse=persone?Number(persone):null;
    if(eco) dati.economia={...eco,id:r.voceId,prima:{quantita:r.quantita,unita:r.unita,costo_manodopera:r.costoManodopera,costo_materiali:r.costoMateriali,...(vedeVenduto?{importo:r.venduto}:{})}};
    if(modo==="misura") Object.assign(dati,{percentuale:percentualeDaQuantita(+misura,q),quantita_fatta:+misura});
    else if(modo==="pct") Object.assign(dati,{percentuale:p,quantita_fatta:q?arrotondaDecimale(q*p/100,3):null});
    else if(eco && q && r.quantitaFatta!=null && percentualeDaQuantita(r.quantitaFatta,r.quantita)===r.percentuale) dati.percentuale=percentualeDaQuantita(r.quantitaFatta,q);
    if(!Object.keys(dati).length){setAvviso(t("Nessuna modifica da salvare."));return;}
    setBusy(true);setAvviso("");
    try{await onScheda(r,dati);setModo(null);setAvviso(t("Modifiche salvate."));}
    catch(err){setAvviso((err as {code?:string})?.code==="PT409"?t("Un altro operatore ha modificato la scheda. Riaprila prima di riprovare."):err instanceof VendutoNonConfermato?t("Modifica annullata"):oltreContratto(err)?(err as Error).message:userErrorMessage(err));}
    finally{setBusy(false);}
  }
  const ritardo = !r.fatta && !!r.fine && !!oggi && r.fine < oggi;
  const lavoro = [r.iniziataIl ? t("iniziata il {data}", { data: giorno(r.iniziataIl) }) : null, r.giorniLavorati > 0 ? t(r.giorniLavorati === 1 ? "{n} giorno dai rapportini" : "{n} giorni dai rapportini", { n: r.giorniLavorati }) : null].filter(Boolean).join(" · ");

  const chi = <Riquadro titolo={t("Chi la fa")}>
      {chiDisponibile && r.sottofaseId && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1">
            {chiSottofase.length === 0 && <span className="text-xs text-muted-foreground">{t("Nessuno su questa sottofase: vale chi è sulla fase.")}</span>}
            {chiSottofase.map((c) => (
              <span key={c.id} className="flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                {c.nome}
                {puoModificare && onTogliChi && <button type="button" aria-label={t("Togli {nome}", { nome: c.nome })} onClick={() => onTogliChi(c.id)} className="rounded-full hover:text-rose-700">×</button>}
              </span>
            ))}
          </div>
          {parte !== "chi" && puoModificare && onAggiungiChi && opzioniChi && (
            <OfficeSelect label={t("Aggiungi chi fa questa sottofase")} value="" onValueChange={(v) => v && onAggiungiChi(v)}
              className="h-8 w-full px-2 text-xs" placeholder={t("+ Aggiungi persona, squadra o ditta…")}
              options={[
                ...opzioniChi.squadre.map((o) => ({ value: `d:${o.id}`, label: o.nome, group: t("Squadre") })),
                ...opzioniChi.persone.map((o) => ({ value: `p:${o.id}`, label: o.nome, group: t("Persone") })),
                ...opzioniChi.ditte.map((o) => ({ value: `d:${o.id}`, label: o.nome, group: t("Ditte") })),
              ]} />
          )}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-muted-foreground">{chiDisponibile ? `${t("Sulla fase:")} ` : ""}<span className="text-[13px] text-foreground">{chiLaFa.join(", ") || <span className="text-orange-800 dark:text-orange-300">{t("nessuno")}</span>}</span></p>
        {parte !== "chi" && puoModificare && <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1 text-xs" onClick={() => onAssegna(r.faseId)}><Users className="h-3.5 w-3.5" aria-hidden="true" />{t("Assegna alla fase")}</Button>}
      </div>
    </Riquadro>;
  const ciHaLavorato = r.sottofaseId && orderId && (
      <Riquadro titolo={t("Chi ci ha lavorato")}><RapportiniVoce orderId={orderId} sottofaseId={r.sottofaseId} unita={r.unita} /></Riquadro>
    );
  if (parte === "chi") return <div className="grid items-start gap-3 lg:grid-cols-2">{chi}{ciHaLavorato}</div>;

  return (
    <fieldset disabled={busy} className="grid min-w-0 items-start gap-3 max-md:grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <Riquadro titolo={t("Stato dei lavori")}>
          {r.sottofaseId ? (
            <>
              {unica ? <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0,Math.min(p,100))} aria-label={t("Avanzamento della voce")} className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className={p===100?"h-full bg-emerald-600":"h-full bg-primary"} style={{width:Math.max(0,Math.min(p,100))+"%"}}/>
                  </div>
                  <span className="text-xs font-medium">{p}%</span>
                </div>
                {modo && p!==r.percentuale && <p className="text-xs text-orange-800 dark:text-orange-300">{t("Modifica da salvare")} · {r.percentuale}% → {p}%</p>}
                <div className="flex flex-wrap gap-1">{[0,10,25,50,70,75,90,100].map(n=><Button type="button" size="sm" key={n} className="h-7 flex-1 px-2 text-xs" variant={p===n?"secondary":"outline"} aria-pressed={p===n} onClick={()=>cambiaPct(String(n))}>{n}%</Button>)}</div>
                <div className="flex flex-wrap gap-3 text-xs">
                  <label className="space-y-1 text-muted-foreground">{t("Percentuale")} %<Input aria-label={t("Percentuale")} className="h-8 w-24 text-foreground" type="number" min={0} max={100} value={percent} onChange={e=>cambiaPct(e.target.value)}/></label>
                  {!!r.quantita && <label className="space-y-1 text-muted-foreground">{t("Fatti")} / {quantita}<Input className="h-8 w-32 text-foreground" type="number" min={0} step="any" value={misura} onChange={e=>{setMisura(e.target.value);setModo("misura");setPercent(e.target.value?String(percentualeDaQuantita(+e.target.value,r.quantita)):"");}}/></label>}
                </div>
                {stima && <p className="text-xs text-muted-foreground">{t("Al ritmo dei rapportini, restano circa {n} giorni lavorativi. Fine stimata {data}.",{n:residui!,data:giorno(stima)})} {fine && stima>fine && t("Oltre la scadenza prevista.")}</p>}
              </div> : <Avanzamento key={`${r.percentuale}|${r.quantitaFatta}|${r.fatta}`} riga={r} puoModificare={puoModificare} onAvanza={onAvanza} onSegna={onSegna} />}
              {lavoro && <p className="text-xs text-muted-foreground">{lavoro}</p>}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">{t("Questa voce non ha ancora una sottofase: senza, non ha date né stato.")}</p>
              {puoModificare && <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => onCreaSottofasi(r.faseId)}><ListChecks className="h-3.5 w-3.5" aria-hidden="true" />{t("Crea le sottofasi della fase")}</Button>}
            </div>
          )}
        </Riquadro>

        {r.sottofaseId && (
          <Riquadro titolo={t("Quando")}>
            <div className="grid grid-cols-[1fr_1fr_4.5rem] gap-2 max-md:grid-cols-2">
              <label className="space-y-0.5 text-xs text-muted-foreground">{t("Dal")}<Input type="date" value={inizio} disabled={!puoModificare} onChange={({target:{value}})=>{setInizio(value);if(unica && lavorativo && nGiorni) setFine(fineDaDurata(value,nGiorni,lavorativo));}} className="h-8 px-2 text-xs text-foreground" /></label>
              <label className="space-y-0.5 text-xs text-muted-foreground">{t("Al")}<Input type="date" value={fine} disabled={!puoModificare} onChange={({target:{value}})=>{setFine(value);if(unica && lavorativo && inizio) setGiorni(durataDaDate(inizio,value,lavorativo));}} className="h-8 px-2 text-xs text-foreground" /></label>
              <label className="space-y-0.5 text-xs text-muted-foreground">{t("Giorni")}<Input type="number" min={1} max={3650} value={giorni} disabled={!puoModificare} onChange={({target:{value}})=>{setGiorni(value);if(unica && lavorativo && inizio) setFine(fineDaDurata(inizio,+value,lavorativo));}} className="h-8 px-2 text-xs text-foreground" /></label>
            </div>
            {!dateOk && <p role="alert" className="text-xs text-rose-700">{t("La fine viene prima dell'inizio.")}</p>}
            {ritardo && <p className="text-xs font-medium text-rose-700">{t("In ritardo: doveva finire il {data}", { data: giorno(r.fine!) })}</p>}
            {(onRisorse || onParallelo) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {onRisorse && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">{t("Persone")}
                    <Input key={String(r.risorse)} type="number" min={1} max={999} value={persone} onChange={e=>setPersone(e.target.value)} disabled={!puoModificare} aria-label={t("Persone che ci lavorano")}
                      onBlur={(e) => {
                        if(unica) return;
                        const n = e.target.value === "" ? null : Number(e.target.value);
                        if (n === (r.risorse ?? null) || (n !== null && (!Number.isInteger(n) || n < 1))) return;
                        onRisorse(r.sottofaseId!, n);
                      }}
                      className="h-7 w-14 px-1 text-xs" />
                  </label>
                )}
                {onParallelo && (
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="checkbox" checked={unica?insieme:r.inParallelo} disabled={!puoModificare} onChange={(e) => unica?setInsieme(e.target.checked):onParallelo(r.sottofaseId!, e.target.checked)} />
                    {t("Insieme alla precedente")}
                  </label>
                )}
              </div>
            )}
            {!unica && puoModificare && cambiato && (
              <Button type="button" size="sm" className="h-7 text-xs" disabled={!dateOk || !giorniValidi} onClick={salvaDate}>{t("Salva le date")}</Button>
            )}
          </Riquadro>
        )}
        {chi}
        {ciHaLavorato}
      </div>

      <div className="space-y-3">
        {(vedeVenduto || vedeCosti || (puoModificare && onSalvaVoce)) && (
          <Riquadro titolo={t("Economia")}>
            <dl className="grid gap-1">
              {!prezzi && <>
              <Dato etichetta={t("Quantità")} valore={quantita ?? "—"} />
              {vedeVenduto && <Dato etichetta={t("Imponibile")} valore={r.venduto ? formatCurrency(r.venduto) : "—"} forte />}
              </>}
              {vedeVenduto && r.venduto ? <Dato etichetta={t("Salvato con IVA {aliquota}%", { aliquota: aliquota.toLocaleString(intlCampo()) })} valore={formatCurrency(conAliquota(r.venduto, aliquota).totale)} /> : null}
              {vedeCosti && <Dato etichetta={t("Costo previsto")} valore={r.previsto !== null ? formatCurrency(r.previsto) : t("Da definire")} />}
              {vedeMargini && vedeVenduto && vedeCosti && margine !== null && <Dato etichetta={t("Margine previsto")} valore={`${formatCurrency(margine)} · ${Math.round((margine / r.venduto!) * 100)}%`} />}
              {vedeCosti && !!consuntivoFase && <Dato etichetta={t("Speso sulla fase")} valore={formatCurrency(consuntivoFase)} />}
            </dl>
            {onSalvaVoce && (r.sottofaseId || r.voceId) && puoModificare && (
              prezzi
                ? <DatiLavorazione bozza={unica && r.voceId?bozza:undefined} key={`${r.voceId}|${r.quantita}|${r.unita}|${r.venduto}|${r.costoManodopera}|${r.costoMateriali}`} riga={r} vedeVenduto={vedeVenduto} vedeCosti={vedeCosti} onSalva={onSalvaVoce} onChiudi={() => setPrezzi(false)} />
                : <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => setPrezzi(true)}><Pencil className="h-3 w-3" aria-hidden="true" />{r.voceId ? t("Modifica quantità e prezzi") : t("Aggiungi quantità e prezzi")}</Button>
            )}
          </Riquadro>
        )}
      </div>
      {/* Il pulsante che salva sta in fondo alla finestra, dove sta in ogni sezione. */}
      {unica && <AzioniLavorazioni><div className="flex flex-wrap items-center justify-end gap-3">
        <span role="status" data-motivo="" className="text-xs text-muted-foreground">{avviso || t("Avanzamento, date, persone previste e prezzi")}</span>
        <Button type="button" className="h-8" onClick={conferma} disabled={busy}>{busy?t("Salvataggio…"):t("Salva sottofase")}</Button>
      </div></AzioniLavorazioni>}
    </fieldset>
  );
}

export function SchedaVoce({ riga, posizione, onChiudi, onVicina, incorporata, ...resto }: Props) {
  const t = useT();
  const [nome, setNome] = useState<string | null>(null);
  // Le frecce passano alla voce vicina, se non si sta scrivendo in un campo.
  const frecce = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    if (e.key === "ArrowLeft" && posizione.numero > 1) onVicina(-1);
    if (e.key === "ArrowRight" && posizione.numero < posizione.totale) onVicina(1);
  };
  const azioni = riga && <span className="flex shrink-0 items-center gap-1 tabular-nums">
      {incorporata && riga.codice && <span className="mr-1">{riga.codice}</span>}
      <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => resto.onApriScheda(riga.faseId)}>{t("Apri la fase")}</Button>
      {resto.puoModificare && riga.sottofaseId && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Altro per questa voce")}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setNome(riga.descrizione.slice(0, 160))}><Pencil className="mr-2 h-3.5 w-3.5" />{t("Rinomina")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => resto.onSposta(riga, -1)}><ArrowUp className="mr-2 h-3.5 w-3.5" />{t("Sposta su")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => resto.onSposta(riga, 1)}><ArrowDown className="mr-2 h-3.5 w-3.5" />{t("Sposta giù")}</DropdownMenuItem>
            <DropdownMenuItem className="text-rose-700" onClick={() => resto.onElimina(riga)}><Trash2 className="mr-2 h-3.5 w-3.5" />{t("Elimina")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!incorporata && <>
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6" disabled={posizione.numero <= 1} aria-label={t("Voce prima")} onClick={() => onVicina(-1)}><ChevronLeft className="h-4 w-4" /></Button>
      {t("{n} di {totale}", { n: posizione.numero, totale: posizione.totale })}
      <Button type="button" variant="ghost" size="icon" className="h-6 w-6" disabled={posizione.numero >= posizione.totale} aria-label={t("Voce dopo")} onClick={() => onVicina(1)}><ChevronRight className="h-4 w-4" /></Button>
      </>}
    </span>;
  const contenuto = (
    <>
        {riga && (
          <>
            {incorporata && <AzioniTestata>{azioni}</AzioniTestata>}
            {(!incorporata || nome !== null) && <DialogHeader className="space-y-1">
              {!incorporata && <div className="flex items-center justify-between gap-2 pr-6 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">{riga.faseNome}{riga.codice ? ` · ${riga.codice}` : ""}</span>
                {azioni}
              </div>}
              {nome !== null ? (
                <div className="flex items-center gap-1.5">
                  <Input autoFocus data-esc-locale value={nome} maxLength={160} aria-label={t("Nuovo nome")} onChange={(e) => setNome(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && nome.trim()) { resto.onRinomina(riga.sottofaseId!, nome.trim()); setNome(null); } else if (e.key === "Escape") setNome(null); }}
                    className="h-8 text-sm" />
                  <Button type="button" size="sm" className="h-8 text-xs" disabled={!nome.trim()} onClick={() => { resto.onRinomina(riga.sottofaseId!, nome.trim()); setNome(null); }}>{t("Salva")}</Button>
                </div>
              ) : (
                incorporata ? null : <DialogTitle className="line-clamp-3 text-base font-semibold leading-snug" title={riga.descrizione}>{riga.descrizione}</DialogTitle>
              )}
              {!incorporata && <DialogDescription className="sr-only">{t("Stato, date, importi e rapportini di questa voce.")}</DialogDescription>}
            </DialogHeader>}
            <Contenuto incorporata={incorporata} key={`${riga.key}|${riga.percentuale}|${riga.quantitaFatta}|${riga.inizio}|${riga.fine}|${riga.giorni}`} riga={riga} {...resto} />
          </>
        )}
    </>
  );
  if (incorporata) return <div className="space-y-3" onKeyDown={frecce}>{contenuto}</div>;
  return (
    <Dialog open={!!riga} onOpenChange={(a) => { if (!a) onChiudi(); }}>
      <DialogContent className="max-h-[92vh] gap-3 overflow-y-auto sm:max-w-4xl" onKeyDown={frecce}>{contenuto}</DialogContent>
    </Dialog>
  );
}
