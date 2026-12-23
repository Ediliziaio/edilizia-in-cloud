/**
 * I campi dentro il testo di un modello (22/12/2026): si inseriscono da un menu, e quando si incolla un contratto
 * già scritto i punti lasciati vuoti («____», «……», «[importo]») si trasformano in campi con un clic.
 */
import { useId, useMemo, useState } from "react";
import { Braces, ChevronDown, Plus, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  CAMPI_AUTOMATICI, TIPI_CAMPO, automaticoProposto, nomeDelCampo, trasformaPunti, trovaPuntiDaCompilare,
  type CampoContratto, type TipoCampoContratto,
} from "@/lib/condizioni/campi";

const selettore = "h-9 rounded-md border bg-background px-2 text-sm";

/** «Inserisci un campo»: quelli che si riempiono da soli, quelli del modello, e uno nuovo. */
export function InserisciCampo({ esistenti, onInserisci, disabled }: {
  esistenti: CampoContratto[]; onInserisci: (segnaposto: string) => void; disabled?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [nuovo, setNuovo] = useState<{ nome: string; tipo: TipoCampoContratto } | null>(null);
  const chiave = nuovo ? nomeDelCampo(nuovo.nome, nuovo.tipo) : "";
  const crea = () => { if (!chiave) return; onInserisci(`{{contratto.${chiave}}}`); setNuovo(null); };
  return (
    <div className="space-y-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="h-8" disabled={disabled}>
            <Braces className="mr-1.5 h-3.5 w-3.5" />{t("Inserisci un campo")}<ChevronDown className="ml-1 h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        {/* Il fuoco torna all'editor, dove il campo è appena entrato, non al pulsante. */}
        <DropdownMenuContent align="start" className="max-h-[60dvh] w-72 overflow-y-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => setNuovo({ nome: "", tipo: "testo" })}><Plus className="mr-2 h-4 w-4" />{t("Nuovo campo da compilare")}</DropdownMenuItem>
          {esistenti.length > 0 && <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t("Si compilano su ogni documento")}</DropdownMenuLabel>
            {esistenti.map((c) => <DropdownMenuItem key={c.nome} onSelect={() => onInserisci(`{{contratto.${c.nome}}}`)}>{c.etichetta}</DropdownMenuItem>)}
          </>}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">{t("Si riempiono da soli")}</DropdownMenuLabel>
          {CAMPI_AUTOMATICI.map(([c, nome]) => <DropdownMenuItem key={c} onSelect={() => onInserisci(`{{${c}}}`)}>{t(nome)}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      {nuovo && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-2.5">
          <div className="min-w-[10rem] flex-1 space-y-1">
            <label htmlFor={`${id}-nome`} className="text-xs font-medium">{t("Nome del campo")}</label>
            <Input id={`${id}-nome`} autoFocus maxLength={50} className="h-9" value={nuovo.nome} placeholder={t("Es. Penale giornaliera")}
              onChange={(e) => setNuovo({ ...nuovo, nome: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); crea(); } if (e.key === "Escape") setNuovo(null); }} />
          </div>
          <UniformSelect aria-label={t("Tipo di campo")} className={selettore} value={nuovo.tipo}
            onChange={(e) => setNuovo({ ...nuovo, tipo: e.target.value as TipoCampoContratto })}>
            {TIPI_CAMPO.map(([v, nome]) => <option key={v} value={v}>{t(nome)}</option>)}
          </UniformSelect>
          <Button type="button" size="sm" className="h-9" disabled={!chiave} onClick={crea}>{t("Inserisci")}</Button>
          <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setNuovo(null)}>{t("Annulla")}</Button>
        </div>
      )}
    </div>
  );
}

interface Scelta { escluso?: boolean; etichetta?: string; tipo?: string }

/** I punti vuoti trovati nel testo. Non compare se non ce ne sono. */
export function PuntiDaCompilare({ testo, onTesto, disabled }: { testo: string; onTesto: (testo: string) => void; disabled?: boolean }) {
  const t = useT();
  const [scelte, setScelte] = useState<Record<string, Scelta>>({});
  const punti = useMemo(() => {
    const visti = new Map<string, number>();
    return trovaPuntiDaCompilare(testo).map((p) => {
      // La posizione cambia mentre si scrive: la riga si riconosce dalle parole attorno.
      const base = `${p.prima}|${p.scritto}|${p.dopo}`;
      const n = (visti.get(base) ?? 0) + 1;
      visti.set(base, n);
      return { ...p, chiave: `${base}|${n}`, proposto: automaticoProposto(p) };
    });
  }, [testo]);
  if (punti.length === 0 || disabled) return null;
  const righe = punti.map((p) => {
    const s = scelte[p.chiave] ?? {};
    const tipo = s.tipo ?? (p.proposto ? `auto:${p.proposto}` : p.tipo);
    const etichetta = s.etichetta ?? p.etichetta;
    const nome = tipo.startsWith("auto:") ? tipo.slice(5) : nomeDelCampo(etichetta, tipo as TipoCampoContratto);
    return { ...p, tipo, etichetta, nome, incluso: !s.escluso };
  });
  const pronte = righe.filter((r) => r.incluso && r.nome);
  const cambia = (chiave: string, patch: Scelta) => setScelte((v) => ({ ...v, [chiave]: { ...v[chiave], ...patch } }));
  return (
    <section aria-label={t("Punti da compilare")} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-950"><Wand2 aria-hidden="true" className="h-4 w-4" />
          {righe.length === 1 ? t("Ho trovato 1 punto da compilare") : t("Ho trovato {n} punti da compilare", { n: righe.length })}</h3>
        <p className="text-xs text-amber-900">{t("Trasformali in campi: li riempi su ogni documento, senza riaprire il contratto.")}</p>
      </div>
      <ul className="max-h-[min(60dvh,30rem)] divide-y divide-amber-200/70 overflow-y-auto">
        {righe.map((r) => (
          <li key={r.chiave} className="space-y-1.5 py-2">
            <label className="flex items-start gap-2 text-xs">
              <Checkbox className="mt-0.5" checked={r.incluso} onCheckedChange={(v) => cambia(r.chiave, { escluso: v !== true })} aria-label={t("Trasforma «{nome}»", { nome: r.etichetta })} />
              <span className="min-w-0 break-words text-muted-foreground">…{r.prima}<mark className="rounded bg-amber-200 px-1 text-amber-950">{r.scritto.slice(0, 24)}</mark>{r.dopo}</span>
            </label>
            {r.incluso && (
              <div className="flex flex-wrap gap-2 pl-6">
                {!r.tipo.startsWith("auto:") && (
                  <Input aria-label={t("Nome del campo")} maxLength={50} className="h-8 min-w-[9rem] flex-1 bg-background text-xs" value={r.etichetta}
                    onChange={(e) => cambia(r.chiave, { etichetta: e.target.value })} />
                )}
                <UniformSelect aria-label={t("Tipo di campo")} className="h-8 min-w-[9rem] flex-1 rounded-md border bg-background px-2 text-xs" value={r.tipo}
                  onChange={(e) => cambia(r.chiave, { tipo: e.target.value })}>
                  {TIPI_CAMPO.map(([v, nome]) => <option key={v} value={v}>{t(nome)}</option>)}
                  {CAMPI_AUTOMATICI.map(([v, nome]) => <option key={v} value={`auto:${v}`}>{t("Da solo: {nome}", { nome: t(nome) })}</option>)}
                </UniformSelect>
              </div>
            )}
          </li>
        ))}
      </ul>
      <Button type="button" size="sm" disabled={pronte.length === 0}
        onClick={() => { onTesto(trasformaPunti(testo, pronte)); setScelte({}); }}>
        {pronte.length === 1 ? t("Trasforma 1 punto in campo") : t("Trasforma {n} punti in campi", { n: pronte.length })}
      </Button>
    </section>
  );
}
