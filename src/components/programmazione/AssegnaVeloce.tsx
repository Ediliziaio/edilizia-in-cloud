/** «Assegna» dentro la scheda di un lavoro: si sceglie chi mandare senza trascinare. Prima le squadre, poi chi è ancora libero. */
import { useState, type ReactNode } from "react";
import { Check, Plus, Truck, UserPlus, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Avatar, type Trascinato } from "@/components/programmazione/trascina";
import type { Intervento, MezzoGiorno, PersonaGiorno, Risorsa, SquadraGiorno } from "@/lib/programmazione/giornata";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const VOCE = "flex min-h-9 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[13px] text-slate-800 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400";

function Gruppo({ nome, children }: { nome: string; children: ReactNode[] }) {
  if (!children.length) return null;
  return <section aria-label={nome}><h4 className="px-2 pb-0.5 pt-2 text-xs font-medium text-slate-500">{nome}</h4><ul>{children}</ul></section>;
}

export function AssegnaVeloce({ i, persone, squadre, mezzi, quanti, onAssegna, onTogli }: {
  i: Intervento;
  persone: PersonaGiorno[];
  squadre: SquadraGiorno[];
  mezzi: MezzoGiorno[];
  quanti: { persone: Map<string, number>; mezzi: Map<string, number> };
  onAssegna: (d: Trascinato) => void;
  onTogli: (r: Risorsa) => void;
}) {
  const t = useT();
  const [cerca, setCerca] = useState("");
  const vuota = !i.persone.length && !i.esterni?.length;
  const q = cerca.trim().toLowerCase();
  const trova = (...testi: (string | null | undefined)[]) => !q || testi.filter(Boolean).join(" ").toLowerCase().includes(q);
  const altrove = (n: number | undefined, qui: boolean) => (n ?? 0) - (qui ? 1 : 0);
  const presenti = new Map(persone.filter((p) => !p.assenza).map((p) => [p.id, p]));
  // L'ufficio si trova cercandolo: di solito non esce.
  const visibili = [...presenti.values()].filter((p) => trova(p.nome, p.cognome, p.mansione) && (q || p.ruolo !== "altro" || i.persone.includes(p.id)));
  // Prima gli operai: sono loro che si mandano in cantiere.
  const libere = visibili.filter((p) => altrove(quanti.persone.get(p.id), i.persone.includes(p.id)) <= 0).sort((a, b) => Number(b.ruolo === "operaio") - Number(a.ruolo === "operaio"));
  const impegnate = visibili.filter((p) => !libere.includes(p));
  const pronte = squadre.filter((s) => trova(s.nome) && s.componenti.some((id) => presenti.has(id) && !i.persone.includes(id)));
  const mezziLiberi = mezzi.filter((m) => (!m.stato || m.stato === "in_servizio") && trova(m.nome, m.targa) && altrove(quanti.mezzi.get(m.id), i.mezzi.includes(m.id)) <= 0);

  const occupati = (s: SquadraGiorno) => s.componenti.filter((id) => presenti.has(id) && altrove(quanti.persone.get(id), i.persone.includes(id)) > 0).length;
  const quantiPronti = (s: SquadraGiorno) => s.componenti.filter((id) => presenti.has(id)).length;
  const tuttaFuori = (s: SquadraGiorno) => occupati(s) === quantiPronti(s);

  const squadra = (s: SquadraGiorno) => {
    const pronti = quantiPronti(s), n = occupati(s);
    return <li key={s.id}><button type="button" className={VOCE} onClick={() => onAssegna({ kind: "squadra", id: s.id, da: null })}>
      <Users className="h-4 w-4 shrink-0" style={{ color: s.colore ?? "#64748B" }} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{s.nome}<span className="text-slate-500"> · {pronti === 1 ? t("1 persona") : t("{n} persone", { n: pronti })}</span></span>
      <span className={cn("shrink-0 text-xs", n ? "text-orange-700 dark:text-orange-300" : "text-emerald-700 dark:text-emerald-300")}>{!n ? t("libera") : n === pronti ? t("già impegnata") : t("{n} già fuori", { n })}</span>
    </button></li>;
  };
  const persona = (p: PersonaGiorno) => {
    const qui = i.persone.includes(p.id), n = altrove(quanti.persone.get(p.id), qui);
    return <li key={p.id}><button type="button" aria-pressed={qui} className={VOCE} onClick={() => qui ? onTogli({ tipo: "persona", id: p.id }) : onAssegna({ kind: "persona", id: p.id, da: null })}>
      <Avatar p={p} piccolo />
      <span className="min-w-0 flex-1 truncate">{p.nome} {p.cognome}{p.mansione && <span className="text-slate-500"> · {p.mansione}</span>}</span>
      {n > 0 && <span className="shrink-0 text-xs tabular-nums text-orange-700 dark:text-orange-300">{n === 1 ? t("già in 1 lavoro") : t("già in {n} lavori", { n })}</span>}
      {qui && <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
    </button></li>;
  };

  return (
    <Popover onOpenChange={(aperto) => { if (!aperto) setCerca(""); }}>
      <PopoverTrigger asChild>
        {vuota ? (
          <button type="button" aria-label={t("Assegna {nome}", { nome: i.titolo })} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-orange-50 px-2.5 text-xs font-semibold text-orange-700 ring-1 ring-inset ring-orange-200 hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 max-sm:h-9 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-500/40">
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />{t("Assegna")}
          </button>
        ) : (
          <button type="button" aria-label={t("Assegna altri a {nome}", { nome: i.titolo })} title={t("Aggiungi persone o mezzi")} className="inline-flex h-6 min-h-0 w-6 min-w-0 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 p-0 text-slate-500 hover:border-orange-300 hover:text-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 max-sm:h-8 max-sm:w-8">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" onOpenAutoFocus={(e) => { if (window.innerWidth < 768) e.preventDefault(); /* dal telefono la tastiera coprirebbe l'elenco */ }} collisionPadding={8} aria-label={t("Chi mandare a {nome}", { nome: i.titolo })} className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1rem)] flex-col p-2">
        <Input value={cerca} onChange={(e) => setCerca(e.target.value)} type="search" aria-label={t("Cerca persona, squadra o mezzo da assegnare")} placeholder={t("Persona, squadra o mezzo")} className="h-9 shrink-0 text-sm" />
        <div className="min-h-0 overflow-y-auto">
          <Gruppo nome={t("Squadre")}>{pronte.filter((s) => !tuttaFuori(s)).map(squadra)}</Gruppo>
          <Gruppo nome={t("Persone libere")}>{libere.map(persona)}</Gruppo>
          <Gruppo nome={t("Mezzi liberi")}>{mezziLiberi.map((m) => {
            const qui = i.mezzi.includes(m.id);
            return <li key={m.id}><button type="button" aria-pressed={qui} className={VOCE} onClick={() => qui ? onTogli({ tipo: "mezzo", id: m.id }) : onAssegna({ kind: "mezzo", id: m.id, da: null })}>
              <Truck className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{m.nome}{m.targa && <span className="text-slate-500"> · {m.targa}</span>}</span>
              {qui && <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />}
            </button></li>;
          })}</Gruppo>
          <Gruppo nome={t("Già in altri lavori")}>{[...pronte.filter(tuttaFuori).map(squadra), ...impegnate.map(persona)]}</Gruppo>
          {!pronte.length && !libere.length && !impegnate.length && !mezziLiberi.length && <p className="px-2 py-3 text-sm text-slate-500">{t("Nessuno con questo nome.")}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
