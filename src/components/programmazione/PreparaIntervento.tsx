import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Clock3, Truck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { siSovrappongono, type Intervento, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";

export type ScelteIntervento = Pick<Intervento, "inizio" | "fine" | "persone" | "mezzi" | "capoId" | "momento">;

type Bozza = { scope: string; inizio: string; fine: string; persone: string[]; mezzi: string[]; capoId: string | null; momento: "prima" | "dopo" | null };
const orarioValido = (ora: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(ora);
const nomePersona = (p: PersonaGiorno) => `${p.nome ?? ""} ${p.cognome ?? ""}`.trim() || "Persona senza nome";
const iniziale = (scope: string, i: Intervento): Bozza => ({ scope, inizio: i.inizio ?? "", fine: i.fine ?? "", persone: [...new Set(i.persone)], mezzi: [...new Set(i.mezzi)], capoId: i.capoId, momento: i.momento ?? null });

/** A local draft only. The caller retains the existing permission and persistence gates. */
export default function PreparaIntervento({ intervento, giorno, persone, mezzi, presenti, onConferma, onIndietro }: {
  intervento: Intervento;
  giorno: string;
  persone: PersonaGiorno[];
  mezzi: MezzoGiorno[];
  presenti: Intervento[];
  onConferma: (scelte: ScelteIntervento) => boolean | void;
  onIndietro: () => void;
}) {
  const scope = JSON.stringify([giorno, intervento.id]);
  const [bozza, setBozza] = useState(() => iniziale(scope, intervento));
  const [cerca, setCerca] = useState("");
  const [confermato, setConfermato] = useState(false);
  const [erroreInvio, setErroreInvio] = useState(false);
  const inviato = useRef(false);
  const titoloRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => { inviato.current = false; }, [scope]);
  useLayoutEffect(() => { titoloRef.current?.focus({ preventScroll: true }); }, [scope]);
  if (bozza.scope !== scope) {
    setBozza(iniziale(scope, intervento)); setCerca(""); setConfermato(false); setErroreInvio(false);
  }
  const erroreOrario = bozza.inizio && !orarioValido(bozza.inizio) || bozza.fine && !orarioValido(bozza.fine)
    ? "Inserisci orari validi nel formato ore e minuti."
    : bozza.fine && !bozza.inizio ? "Indica l’ora d’inizio oppure cancella l’ora di fine."
      : bozza.inizio && bozza.fine && bozza.fine <= bozza.inizio ? "L’ora di fine deve essere successiva all’inizio nello stesso giorno." : null;
  const personaDi = new Map(persone.map(p => [p.id, p]));
  const mezzoDi = new Map(mezzi.map(m => [m.id, m]));
  const personeNonValide = bozza.persone.filter(p => !personaDi.has(p) || !!personaDi.get(p)?.assenza);
  const mezziNonValidi = bozza.mezzi.filter(m => !mezzoDi.has(m));
  const risorseNonValide = personeNonValide.length + mezziNonValidi.length > 0;
  const pronto = !erroreOrario && !risorseNonValide;
  const candidate: Intervento = { ...intervento, ...bozza, inizio: bozza.inizio || null, fine: bozza.fine || null, momento: bozza.inizio ? null : bozza.momento };
  const contemporanei = erroreOrario ? [] : presenti.filter(i => i.id !== intervento.id && siSovrappongono(candidate, i));
  const personeDoppie = new Set(contemporanei.flatMap(i => i.persone.filter(p => bozza.persone.includes(p))));
  const mezziDoppi = new Set(contemporanei.flatMap(i => i.mezzi.filter(m => bozza.mezzi.includes(m))));
  const filtro = cerca.trim().toLocaleLowerCase("it");
  const visibili = persone.filter(p => !filtro || nomePersona(p).toLocaleLowerCase("it").includes(filtro) || bozza.persone.includes(p.id));
  const cambiaScelta = (campo: "persone" | "mezzi", risorsa: string) => setBozza(b => ({ ...b, [campo]: b[campo].includes(risorsa) ? b[campo].filter(x => x !== risorsa) : [...b[campo], risorsa] }));
  const invia = () => {
    if (!pronto || inviato.current) return;
    inviato.current = true; setConfermato(true); setErroreInvio(false);
    try {
      const esito = onConferma({ inizio: bozza.inizio || null, fine: bozza.fine || null, persone: [...bozza.persone], mezzi: [...bozza.mezzi], capoId: bozza.capoId && bozza.persone.includes(bozza.capoId) ? bozza.capoId : null, momento: bozza.inizio ? null : bozza.momento });
      if (esito === false) { inviato.current = false; setConfermato(false); setErroreInvio(true); }
    } catch {
      inviato.current = false; setConfermato(false); setErroreInvio(true);
    }
  };
  const data = new Date(`${giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

  return <form aria-label="Prepara intervento" noValidate className="space-y-3" onSubmit={e => { e.preventDefault(); invia(); }}>
    <div className="flex items-start gap-2">
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Torna alla scelta" disabled={confermato} onClick={onIndietro}><ArrowLeft className="h-4 w-4" aria-hidden="true" /></Button>
      <div className="min-w-0"><p className="text-xs font-medium text-slate-500">Prepara l’intervento · {data}</p><h3 ref={titoloRef} tabIndex={-1} className="break-words text-sm font-semibold text-slate-900 focus:outline-none">{intervento.titolo}</h3>{intervento.codice && <p className="break-words text-xs text-slate-500">{intervento.codice}</p>}</div>
    </div>
    <fieldset disabled={confermato} className="space-y-2">
      <legend className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800"><Clock3 className="h-4 w-4" aria-hidden="true" />Orario <span className="text-xs font-normal text-slate-500">facoltativo</span></legend>
      <div className="grid grid-cols-2 gap-2"><label htmlFor={`${id}-inizio`} className="space-y-1 text-xs text-slate-600"><span>Inizio</span><Input id={`${id}-inizio`} aria-invalid={!!erroreOrario} aria-describedby={erroreOrario ? `${id}-orario-errore` : undefined} type="time" value={bozza.inizio} onChange={e => setBozza(b => ({ ...b, inizio: e.target.value, momento: e.target.value ? null : b.momento }))} className="min-h-10 text-sm" /></label><label htmlFor={`${id}-fine`} className="space-y-1 text-xs text-slate-600"><span>Fine</span><Input id={`${id}-fine`} aria-invalid={!!erroreOrario} aria-describedby={erroreOrario ? `${id}-orario-errore` : undefined} type="time" value={bozza.fine} onChange={e => setBozza(b => ({ ...b, fine: e.target.value }))} className="min-h-10 text-sm" /></label></div>
      {!bozza.inizio && intervento.tipo !== "commessa" && <div role="group" aria-label="Momento senza orario" className="grid grid-cols-3 gap-1">{([[null, "In giornata"], ["prima", "Prima del cantiere"], ["dopo", "Dopo il cantiere"]] as const).map(([m, nome]) => <Button key={nome} type="button" size="sm" variant={bozza.momento === m ? "secondary" : "ghost"} aria-pressed={bozza.momento === m} className="min-h-9 h-auto whitespace-normal px-1 text-xs" onClick={() => setBozza(b => ({ ...b, momento: m }))}>{nome}</Button>)}</div>}
      {erroreOrario && <p role="alert" id={`${id}-orario-errore`} className="text-xs leading-relaxed text-rose-700">{erroreOrario}</p>}
    </fieldset>
    <fieldset disabled={confermato} className="min-w-0 border-t border-slate-100 pt-2">
      <legend className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Users className="h-4 w-4" aria-hidden="true" />Persone <span className="text-xs font-normal text-slate-500">{bozza.persone.length} scelte</span></legend>
      {persone.length > 6 && <Input aria-label="Cerca persone da assegnare" value={cerca} onChange={e => setCerca(e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} placeholder="Cerca persona…" className="my-1 min-h-9 text-sm" />}
      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">{visibili.map(p => { const scelta = bozza.persone.includes(p.id); const quanti = presenti.filter(i => i.persone.includes(p.id)).length; return <label key={p.id} className="flex min-h-10 cursor-pointer items-center gap-2 py-2 text-sm text-slate-800"><input type="checkbox" checked={scelta} disabled={!!p.assenza && !scelta} onChange={() => cambiaScelta("persone", p.id)} className="h-4 w-4 shrink-0 accent-orange-600" /><span className="min-w-0 flex-1 break-words">{nomePersona(p)}{" "}{p.assenza && <span className="ml-1 text-xs text-orange-800">· {p.assenza}</span>}{quanti > 0 && <> <span className="block text-xs text-slate-500">In {quanti} {quanti === 1 ? "intervento" : "interventi"} del programma</span></>}</span></label>; })}{!visibili.length && <p className="py-2 text-xs text-slate-500">{persone.length ? "Nessuna persona corrisponde alla ricerca." : "Nessuna persona nell’elenco attuale."}</p>}</div>
    </fieldset>
    <fieldset disabled={confermato} className="min-w-0 border-t border-slate-100 pt-2">
      <legend className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Truck className="h-4 w-4" aria-hidden="true" />Mezzi <span className="text-xs font-normal text-slate-500">{bozza.mezzi.length} scelti</span></legend>
      <div className="max-h-36 overflow-y-auto divide-y divide-slate-100">{mezzi.map(m => <label key={m.id} className="flex min-h-10 cursor-pointer items-center gap-2 py-2 text-sm text-slate-800"><input type="checkbox" checked={bozza.mezzi.includes(m.id)} onChange={() => cambiaScelta("mezzi", m.id)} className="h-4 w-4 shrink-0 accent-orange-600" /><span className="min-w-0 break-words">{m.nome?.trim() || "Mezzo senza nome"}{m.targa && <> <span className="block text-xs text-slate-500">{m.targa}</span></>}</span></label>)}{!mezzi.length && <p className="py-2 text-xs text-slate-500">Nessun mezzo nell’elenco attuale.</p>}</div>
    </fieldset>
    {risorseNonValide && <div role="alert" className="space-y-1 text-xs leading-relaxed text-rose-700"><p>Alcune risorse scelte non sono più nell’elenco o risultano assenti. Rimuovile prima di aggiungere l’intervento.</p><Button type="button" variant="outline" size="sm" disabled={confermato} className="min-h-9 h-auto whitespace-normal text-xs" onClick={() => setBozza(b => ({ ...b, persone: b.persone.filter(p => !personeNonValide.includes(p)), mezzi: b.mezzi.filter(m => !mezziNonValidi.includes(m)) }))}>Rimuovi selezioni non disponibili</Button></div>}
    {(personeDoppie.size > 0 || mezziDoppi.size > 0) && <p role="status" className="text-xs leading-relaxed text-orange-800">Possibili sovrapposizioni nel programma: {personeDoppie.size} {personeDoppie.size === 1 ? "persona" : "persone"}, {mezziDoppi.size} {mezziDoppi.size === 1 ? "mezzo" : "mezzi"}. Gli interventi senza orario richiedono una verifica.</p>}
    <p className="text-xs leading-relaxed text-slate-500">Puoi aggiungere anche senza risorse o orario e completare la bozza dopo. Le assegnazioni nel programma non certificano la disponibilità.</p>
    {erroreInvio && <p role="alert" className="text-xs text-rose-700">L’intervento non è stato aggiunto. Riprova.</p>}
    {/* Resta in vista mentre il resto scorre: in fondo, sotto persone e mezzi, non si vedeva. */}
    <div className="sticky bottom-0 -mx-3 -mb-3 border-t border-slate-100 bg-popover px-3 py-2.5">
      <Button type="submit" disabled={!pronto || confermato} className="min-h-10 w-full">{confermato ? "Intervento aggiunto" : "Aggiungi alla giornata"}</Button>
    </div>
  </form>;
}
