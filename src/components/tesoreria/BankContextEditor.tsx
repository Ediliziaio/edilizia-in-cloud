import { UniformSelect } from "@/components/ui/uniform-select";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import {
  bankRpc,
  CONTEXT_LABELS,
  type BankContext,
  type BankMovement,
  type BankTarget,
  type ContextKind,
} from "@/lib/finance/bankWorkspace";
import { leggiImporto } from "@/lib/finance/reconciliationAnalysis";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TendinaRicerca } from "./TendinaRicerca";

/** `auto`: la quota l'abbiamo proposta noi, e una seconda scelta dello stesso tipo la può ridividere. */
type Draft = BankContext & { text: string; auto?: boolean };
const inTesto = (n: number) => n.toFixed(2).replace(".", ",");

export function BankContextEditor({
  company,
  movement,
  revision,
  onSaved,
  canPersonnel,
  canMezzi,
  onDirty,
  tipi,
  tipoIniziale,
  onAnnulla,
}: {
  /** I tipi che si modificano qui; le quote degli altri si salvano come stanno. */
  tipi: ContextKind[];
  tipoIniziale?: ContextKind;
  onAnnulla: () => void;
  company: string;
  movement: BankMovement;
  revision: number;
  onSaved: (revision: number) => void;
  canPersonnel: boolean;
  canMezzi: boolean;
  onDirty: () => void;
}) {
  const tr = useT();
  const [rows, setRows] = useState<Draft[]>(() =>
    movement.links.contexts.map((c) => ({ ...c, text: inTesto(Number(c.amount)), auto: Math.abs(Number(c.amount) - Math.abs(movement.amount)) < 0.005 })),
  );
  const [kind, setKind] = useState<ContextKind>(tipoIniziale && tipi.includes(tipoIniziale) ? tipoIniziale : tipi[0]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  const choices = useQuery({
    queryKey: ["bank-context-choices", company, kind, debounced],
    queryFn: () =>
      bankRpc<BankTarget[]>("bank_context_choices", {
        p_company: company,
        p_kind: kind,
        p_search: debounced,
      }),
    staleTime: 30_000,
  });
  const totals = rows.reduce<Partial<Record<ContextKind, number>>>((a, c) => {
    a[c.kind] = (a[c.kind] ?? 0) + (leggiImporto(c.text) ?? 0);
    return a;
  }, {});
  const invalid =
    rows.some((r) => (leggiImporto(r.text) ?? 0) <= 0) ||
    Object.values(totals).some((n) => n > Math.abs(movement.amount) + 0.004);
  const change = (index: number, patch: Partial<Draft>) => {
    onDirty();
    setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };
  const totale = Math.abs(movement.amount);
  // Finché nessuno ha scritto le quote di questo tipo, restano parti uguali: sia aggiungendo sia togliendo.
  const inParti = (rs: Draft[], tipo: ContextKind): Draft[] => {
    const pari = rs.filter((r) => r.kind === tipo);
    if (!pari.length || !pari.every((r) => r.auto)) return rs;
    const centesimi = Math.round(totale * 100), n = pari.length, base = Math.floor(centesimi / n);
    let k = 0;
    return rs.map((r) => r.kind === tipo ? { ...r, text: inTesto((base + (k++ < centesimi - base * n ? 1 : 0)) / 100) } : r);
  };
  const togli = (index: number) => { onDirty(); setRows((rs) => inParti(rs.filter((_, n) => n !== index), rs[index].kind)); };
  // Si spunta: la prima prende tutto il movimento, dalla seconda in poi si divide in parti uguali finché nessuno ha scritto le quote.
  const scegli = (c: BankTarget) => {
    const gia = rows.findIndex((r) => r.kind === kind && r.id === c.id);
    if (gia >= 0) return togli(gia);
    onDirty();
    setRows((rs) => inParti([...rs, { ...c, kind, amount: 0, note: "", auto: true, text: inTesto(Math.max(0, totale - (totals[kind] ?? 0))) }], kind));
  };
  const mostrate = rows.map((r, i) => ({ r, i })).filter(({ r }) => tipi.includes(r.kind));
  async function save() {
    setSaving(true);
    try {
      const next = await bankRpc<number>("bank_context_save", {
        p_company: company,
        p_tx: movement.id,
        p_revision: revision,
        p_rows: rows.map((r) => ({
          kind: r.kind,
          target_id: r.id,
          amount: leggiImporto(r.text),
          note: r.note ?? null,
        })),
      });
      onSaved(next);
      toast.success(tr("Collegamenti salvati"));
    } catch (e) {
      toast.error(messaggioErrore(e, tr("Collegamenti non salvati")));
    } finally {
      setSaving(false);
    }
  }
  const etichette = Object.entries(CONTEXT_LABELS).filter(([k]) => tipi.includes(k as ContextKind)
    && (canPersonnel || !["dipendente", "cedolino"].includes(k)) && (canMezzi || k !== "mezzo"));
  const illeggibile = mostrate.some(({ r }) => r.text.trim() !== "" && leggiImporto(r.text) === null);
  return (
    <div className="space-y-3">
      <div className={etichette.length > 1 ? "grid gap-2 sm:grid-cols-[170px_1fr]" : undefined}>
        {etichette.length > 1 && (
          <UniformSelect aria-label={tr("Tipo di collegamento")} className="h-10 w-full rounded-md border bg-background px-2" value={kind}
            onChange={(e) => { setKind(e.target.value as ContextKind); setSearch(""); }}>
            {etichette.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
          </UniformSelect>
        )}
        <TendinaRicerca key={kind} testo={kind === "commessa" ? tr("Cerca la commessa…") : tr("Cerca un riferimento")} etichettaCampo={tr("Cerca un riferimento")}
          segnaposto={kind === "commessa" ? tr("Cerca la commessa…") : tr("Nome, codice commessa o ODA, mese del cedolino o dell'F24…")} cerca={search} onCerca={setSearch} caricando={choices.isFetching}>
          {choices.isError ? (
            <p role="alert" className="p-3 text-sm text-destructive">
              {tr("Riferimenti non disponibili.")}{" "}
              <button type="button" onClick={() => void choices.refetch()} className="underline">{tr("Riprova")}</button>
            </p>
          ) : <>
            {!choices.isFetching && choices.data?.length === 0 && (
              <p className="p-3 text-sm text-muted-foreground">{debounced ? tr("Nessun risultato.") : tr("Nessun riferimento disponibile con questi permessi.")}</p>
            )}
            {choices.data?.map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted">
                <Checkbox checked={rows.some((r) => r.kind === kind && r.id === c.id)} onCheckedChange={() => scegli(c)} aria-label={tr("Scegli {titolo}", { titolo: String(c.label ?? "") })} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{c.label}</span>
              </label>
            ))}
            {(choices.data?.length ?? 0) >= 30 && (
              <p className="p-2 text-xs text-muted-foreground">{tr("Primi 30 risultati: precisa la ricerca per trovare gli altri.")}</p>
            )}
          </>}
        </TendinaRicerca>
      </div>
      {mostrate.length > 0 && (
        <ul className="divide-y rounded-lg border bg-background">
          {mostrate.map(({ r, i }) => (
            <li key={`${r.kind}:${r.id}`} className="space-y-1.5 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="min-w-[10rem] flex-1">
                  {tipi.length > 1 && <p className="text-xs text-muted-foreground">{tr(CONTEXT_LABELS[r.kind])}</p>}
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{r.label}</p>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <Input aria-label={tr("Quota {nome}", { nome: String(r.label ?? "") })} inputMode="decimal" value={r.text}
                    onChange={(e) => change(i, { text: e.target.value, auto: false })} className="h-9 w-28 text-right tabular-nums" />
                  <Button type="button" size="icon" variant="ghost" className="h-9 w-9 text-muted-foreground"
                    aria-label={tr("Rimuovi {nome}", { nome: String(r.label ?? "") })} onClick={() => togli(i)}><X className="h-4 w-4" /></Button>
                </div>
              </div>
              <Input aria-label={tr("Nota {nome}", { nome: String(r.label ?? "") })} placeholder={tr("Nota sul collegamento")} maxLength={1000}
                value={r.note ?? ""} onChange={(e) => change(i, { note: e.target.value })} className="h-9" />
            </li>
          ))}
        </ul>
      )}
      {Object.entries(totals).filter(([k]) => tipi.includes(k as ContextKind)).map(([k, n]) => (
        <p key={k} className={`text-xs tabular-nums ${n > totale + 0.004 ? "text-destructive" : "text-muted-foreground"}`}>{tr("{tipo}: {quota} su {totale}", { tipo: tr(CONTEXT_LABELS[k as ContextKind] ?? ""), quota: String(money(n, "—", movement.currency) ?? ""), totale: String(money(totale, "—", movement.currency) ?? "") })}</p>
      ))}
      {illeggibile && <p role="alert" className="text-xs text-destructive">{tr("Scrivi un importo valido, per esempio 1.234,50.")}</p>}
      <p className="text-xs text-muted-foreground">{tr("Questi riferimenti non registrano nuovi pagamenti o costi.")}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onAnnulla}>{tr("Annulla")}</Button>
        <Button type="button" size="sm" onClick={() => void save()} disabled={saving || invalid}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{tr("Salva collegamenti")}
        </Button>
      </div>
    </div>
  );
}
