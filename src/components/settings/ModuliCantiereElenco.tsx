/**
 * La cornice dei moduli di cantiere: l'elenco dei moduli dell'azienda e, per quello aperto, a cosa è assegnato.
 * L'editor dei campi resta dov'era (ModuliCantiereConfig): qui si scegli QUALE modulo si sta modificando.
 *
 * Dal 08/12/2026 un'azienda può avere più moduli dello stesso tipo. Quale vale su una commessa lo decide il database
 * (20290825100000_moduli_cantiere_multipli): scelto sulla commessa → assegnazione → predefinito → nessuno.
 */
import { useMemo, useState } from "react";
import { SezioneCantiere } from "@/components/orders/SezioneCantiere";
import { ArrowRight, Building2, ClipboardList, HardHat, Layers, Ruler, Truck, UsersRound, Copy, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { ClienteCombobox } from "@/components/orders/ClienteCombobox";
import { useCompanyCustomers } from "@/hooks/useCompanyCustomers";
import { nomeCliente } from "@/lib/orders/nuovaCommessaProposte";
import {
  useAssegnaModulo, useImpostaPredefinito, useTogliAssegnazione,
  type AssegnazioneModulo, type CriterioAssegnazione, type ModuloAzienda, type TipoModulo,
} from "@/hooks/useModuliCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PresetModulo } from "@/lib/campo/moduliPreset";

const ICONE_MODELLI = new Map([
  ["artigiano_rapido", HardHat], ["squadra_economia", UsersRound], ["posa_misura", Ruler],
  ["scavi_macchine", Truck], ["appalto_corpo", ClipboardList], ["coordinamento_ditte", Building2],
]);

const SELECT = "h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm text-foreground disabled:opacity-60";

export const TIPI_COMMESSA: Array<[string, string]> = [["cliente", "Commessa per un cliente"], ["appaltatore_lavoro", "Lavoro in appalto"]];
const CRITERI: Array<[CriterioAssegnazione, string]> = [["committente", "Committente"], ["lavorazione", "Lavorazione"], ["tipo_commessa", "Tipo di commessa"]];
const NOME_CRITERIO = new Map(CRITERI);

/** Come si legge un'assegnazione: «Committente: Techbau», «Lavorazione: serramenti». */
export function descriviAssegnazione(a: AssegnazioneModulo, nomeCommittente: (id: string) => string, t: (s: string) => string): string {
  const criterio = t(NOME_CRITERIO.get(a.criterio) ?? a.criterio);
  if (a.criterio === "committente") return `${criterio}: ${nomeCommittente(a.valore)}`;
  if (a.criterio === "tipo_commessa") return `${criterio}: ${t(TIPI_COMMESSA.find(([v]) => v === a.valore)?.[1] ?? a.valore)}`;
  return `${criterio}: ${a.valore}`;
}

const erroreScrittura = (e: unknown) => {
  const x = e as { code?: string; message?: string } | null;
  if (x?.code === "42501") return "Non hai il permesso di cambiare queste scelte: le cambia chi ha «Configurazione Ordini» in modifica.";
  if (x?.code === "22023" && x.message) return x.message;
  return "Non sono riuscito a salvare. Riprova tra poco.";
};

export function ElencoModuli({ tipo, moduli, assegnazioni, companyId, apertoId, puoModificare, bloccato, preset, onApri, onNuovo, onDuplica }: {
  tipo: TipoModulo;
  moduli: ModuloAzienda[];
  assegnazioni: AssegnazioneModulo[];
  companyId: string | undefined;
  apertoId: string | null;
  puoModificare: boolean;
  bloccato: boolean;
  preset: PresetModulo[];
  onApri: (id: string) => void;
  onNuovo: (p: PresetModulo) => void;
  onDuplica: (m: ModuloAzienda) => void;
}) {
  const t = useT();
  const { data: clienti = [] } = useCompanyCustomers(companyId, assegnazioni.some(a => a.criterio === "committente"));
  const nomeCommittente = (id: string) => {
    const c = clienti.find(x => x.id === id);
    return c ? nomeCliente(c) : t("Committente");
  };
  const predefinito = useImpostaPredefinito(companyId);
  const unSolo = moduli.length === 1;
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-lg border empty:hidden" aria-label={t(tipo === "rapportino" ? "Moduli del rapportino" : "Modelli di verbale")}>
        {moduli.map(m => {
          const sue = assegnazioni.filter(a => a.modulo_id === m.id);
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-2 p-2">
              <Button type="button" size="sm" variant={apertoId === m.id ? "secondary" : "ghost"} className="h-auto min-h-8 max-w-full whitespace-normal break-all text-left font-medium"
                aria-label={t("Apri il modello {nome}", { nome: m.nome })} onClick={() => onApri(m.id)}>{m.nome}</Button>
              {m.predefinito && <Badge variant="secondary" className="h-5">{t("Predefinito")}</Badge>}
              {!m.attivo && <Badge variant="outline" className="h-5 text-muted-foreground">{t("spento")}</Badge>}
              {sue.map(a => (
                <span key={a.id} className="rounded-full border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                  {descriviAssegnazione(a, nomeCommittente, t)}
                </span>
              ))}
              {!m.predefinito && !sue.length && <span className="text-xs text-muted-foreground">{t("non assegnato: non si usa da nessuna parte")}</span>}
              <span className="ml-auto flex flex-wrap items-center justify-end gap-1">
                {puoModificare && !m.predefinito && (
                  <Button type="button" size="sm" variant="ghost" className="h-8" disabled={bloccato || predefinito.isPending}
                    aria-label={t("Rendi predefinito {nome}", { nome: m.nome })}
                    onClick={() => predefinito.mutate(m.id, { onError: e => toast.error(t(erroreScrittura(e))) })}>
                    <Star className="mr-1 h-3.5 w-3.5" />{t("Rendi predefinito")}
                  </Button>
                )}
                {puoModificare && (
                  <Button type="button" size="sm" variant="ghost" className="h-8" disabled={bloccato}
                    aria-label={t("Duplica {nome}", { nome: m.nome })} onClick={() => onDuplica(m)}>
                    <Copy className="mr-1 h-3.5 w-3.5" />{t("Duplica")}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {unSolo && (
        <p className="text-xs text-muted-foreground">
          {t("Con un modulo solo vale sempre quello. Aggiungine un altro se lavori su settori diversi, poi dì a cosa serve.")}
        </p>
      )}
      {puoModificare && (
        <SezioneCantiere icona={Layers} titolo={t("Nuovo modulo da un modello pronto")}>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {preset.map(p => {
              const Icona = ICONE_MODELLI.get(p.id) ?? ClipboardList;
              return (
                <button key={p.id} type="button" disabled={bloccato}
                  className="group flex items-start gap-2 rounded-xl border bg-background p-3 text-left hover:border-orange-300 hover:bg-orange-50/50 focus-visible:outline-primary disabled:opacity-50"
                  aria-label={t("Nuovo modulo da {nome}", { nome: t(p.nome) })} onClick={() => onNuovo(p)}>
                  <Icona aria-hidden className="mt-0.5 size-4 shrink-0 text-orange-600" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[color:var(--blu)] dark:text-white">{t(p.nome)}</span>
                    {p.descrizione && <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t(p.descrizione)}</span>}
                  </span>
                  <ArrowRight aria-hidden className="ml-auto mt-0.5 size-4 shrink-0 text-slate-400 group-hover:text-orange-600" />
                </button>
              );
            })}
          </div>
        </SezioneCantiere>
      )}
    </div>
  );
}

/** A cosa serve questo modulo: committente, lavorazione, tipo di commessa. */
export function AssegnazioniModulo({ companyId, modulo, assegnazioni, bloccato }: {
  companyId: string | undefined; modulo: ModuloAzienda; assegnazioni: AssegnazioneModulo[]; bloccato: boolean;
}) {
  const t = useT();
  const [criterio, setCriterio] = useState<CriterioAssegnazione>("tipo_commessa");
  const [valore, setValore] = useState("");
  const { data: clienti = [] } = useCompanyCustomers(companyId, criterio === "committente" || assegnazioni.some(a => a.criterio === "committente"));
  const assegna = useAssegnaModulo(companyId);
  const togli = useTogliAssegnazione(companyId);
  const sue = useMemo(() => assegnazioni.filter(a => a.modulo_id === modulo.id), [assegnazioni, modulo.id]);
  const nomeCommittente = (id: string) => {
    const c = clienti.find(x => x.id === id);
    return c ? nomeCliente(c) : t("Committente");
  };
  const aggiungi = () => {
    const v = criterio === "tipo_commessa" ? (valore || TIPI_COMMESSA[0][0]) : valore.trim();
    if (!v) { toast.error(t("Scegli a cosa assegnare il modello.")); return; }
    assegna.mutate({ moduloId: modulo.id, criterio, valore: v }, {
      onSuccess: () => { setValore(""); toast.success(t("Assegnazione salvata")); },
      onError: e => toast.error(t(erroreScrittura(e))),
    });
  };
  return (
    <section role="region" aria-label={t("Quando si usa questo modulo")} className="space-y-2 rounded-lg border bg-muted/20 p-3">
      <p className="text-sm font-semibold">{t("Quando si usa questo modulo")}</p>
      <p className="text-xs text-muted-foreground">
        {t("Vince la regola più precisa: committente, poi lavorazione, poi tipo di commessa. Senza regole vale il predefinito.")}
      </p>
      {sue.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {sue.map(a => (
            <li key={a.id} className="flex items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-xs">
              {descriviAssegnazione(a, nomeCommittente, t)}
              {!bloccato && (
                <Button type="button" variant="ghost" size="icon" className="h-5 w-5 text-rose-600"
                  aria-label={t("Togli l’assegnazione {cosa}", { cosa: descriviAssegnazione(a, nomeCommittente, t) })}
                  disabled={togli.isPending} onClick={() => togli.mutate(a.id, { onError: e => toast.error(t(erroreScrittura(e))) })}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!bloccato && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid w-44 gap-1 text-xs text-muted-foreground">{t("Assegna per")}
            <UniformSelect aria-label={t("Assegna per")} className={SELECT} value={criterio}
              onChange={e => { setCriterio(e.target.value as CriterioAssegnazione); setValore(""); }}>
              {CRITERI.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
            </UniformSelect>
          </label>
          {criterio === "tipo_commessa" && (
            <label className="grid w-56 gap-1 text-xs text-muted-foreground">{t("Quale")}
              <UniformSelect aria-label={t("Quale tipo di commessa")} className={SELECT} value={valore || TIPI_COMMESSA[0][0]} onChange={e => setValore(e.target.value)}>
                {TIPI_COMMESSA.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
              </UniformSelect>
            </label>
          )}
          {criterio === "lavorazione" && (
            <label className="grid w-56 gap-1 text-xs text-muted-foreground">{t("Quale lavorazione")}
              <Input aria-label={t("Quale lavorazione")} className="h-9" maxLength={120} value={valore}
                placeholder={t("come sulla commessa: serramenti, facciata…")} onChange={e => setValore(e.target.value)} />
            </label>
          )}
          {criterio === "committente" && (
            <div className="grid min-w-56 flex-1 gap-1 text-xs text-muted-foreground">{t("Quale committente")}
              <ClienteCombobox clienti={clienti} value={valore} onChange={setValore} />
            </div>
          )}
          <Button type="button" size="sm" className="h-9" disabled={assegna.isPending} onClick={aggiungi}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t("Assegna")}
          </Button>
        </div>
      )}
    </section>
  );
}
