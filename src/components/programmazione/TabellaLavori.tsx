/** I lavori del giorno in tabella (25/12/2026): una riga ciascuno, tutte le colonne, si scorre di lato.
 *  Fa le stesse cose delle schede: si trascina o si tocca per assegnare, si scrivono orari e lavorazione. */
import { useEffect } from "react";
import { useDroppable } from "@dnd-kit/core";
import { AlertTriangle, Crown, GripVertical, Package, ShoppingCart, Truck, X } from "lucide-react";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { IconaMeteo } from "@/components/programmazione/IconaMeteo";
import { MenuLavoro, fattoDelLavoro, statoLavoro, testoAvviso, tipoLavoro, type PropsCarta } from "@/components/programmazione/lavoroComune";
import { Avatar, Trascinabile, type Trascinato } from "@/components/programmazione/trascina";
import { coloreIntervento } from "@/components/programmazione/aspetto";
import { cantiereInCorso, giornoDellaCommessa, testoGiornoCantiere, type EsternoGiorno, type MezzoGiorno, type PersonaGiorno } from "@/lib/programmazione/giornata";
import { cn } from "@/lib/utils";

const CELLA = "h-11 whitespace-nowrap px-2.5 align-middle text-[13px]";
const ORA = "h-7 min-h-0 w-[4.4rem] rounded border-0 bg-transparent px-1 text-[13px] tabular-nums hover:bg-muted/60 focus:ring-1 focus:ring-orange-300 disabled:opacity-100 [&::-webkit-calendar-picker-indicator]:hidden";
const VUOTO = <span className="text-slate-400">–</span>;

function Togli({ nome, onTogli }: { nome: string; onTogli: () => void }) {
  return <button type="button" aria-label={`Togli ${nome}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onTogli(); }}
    className="flex h-5 min-h-0 w-5 min-w-0 items-center justify-center rounded-full p-0 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-3 w-3" /></button>;
}

const GETTONE = "inline-flex h-7 items-center gap-1 rounded-full bg-white pl-0.5 pr-1 text-xs text-slate-800 ring-1 ring-slate-200";
const FUORI = "bg-orange-50 ring-orange-200 text-orange-900";

function RigaLavoro({ i, giorno, info, extra, modificabile, personaDi, mezzoDi, esternoDi, fasi, avvisi, merce, assenti, senzaDocumenti, scelto, onScegli, attiva, onTocca, onCambia, onTogli, onDuplica, onDettagli, onTogliRisorsa, appenaAggiunto }: PropsCarta) {
  const { setNodeRef, node, isOver } = useDroppable({ id: i.id, disabled: !modificabile });
  useEffect(() => { if (appenaAggiunto) node.current?.scrollIntoView?.({ behavior: "smooth", block: "center" }); }, [appenaAggiunto, node]);
  const [stato, tono] = statoLavoro({ i, avvisi, personaDi, mezzoDi });
  const cantiere = cantiereInCorso(i, info.commessa);
  const avanzamento = fattoDelLavoro(cantiere, fasi);
  const giornoCantiere = testoGiornoCantiere(giornoDellaCommessa(giorno, cantiere));
  const aperte = fasi.filter((f) => f.stato !== "completata" || f.id === i.faseId);
  const seri = avvisi.filter((a) => a.tipo !== "vuoto").map((a) => testoAvviso(a, personaDi));
  const tipo = tipoLavoro(i);
  const esterni = (i.esterni ?? []).map((id) => esternoDi.get(id)).filter((e): e is EsternoGiorno => !!e);
  const mezzi = i.mezzi.map((id) => mezzoDi.get(id)).filter((m): m is MezzoGiorno => !!m);
  const persone = i.persone.map((id) => personaDi.get(id)).filter((p): p is PersonaGiorno => !!p);
  const preso = (d: Trascinato) => scelto?.kind === d.kind && scelto.id === d.id && scelto.da === d.da;
  const merceTesto = merce.map((m) => [m.numero, m.fornitore, m.magazzino ? `da ritirare: ${m.magazzino}` : "in cantiere"].filter(Boolean).join(" · "));
  return (
    <TableRow ref={setNodeRef} aria-label={i.titolo} className={cn("group", isOver && "bg-orange-50 dark:bg-orange-500/15", appenaAggiunto && "bg-orange-50/60 dark:bg-orange-500/10")}>
      <th scope="row" className={cn(CELLA, "sticky start-0 z-[1] w-60 max-w-60 bg-card text-left font-normal max-sm:static max-sm:max-w-56")}>
        <span className="flex items-center gap-1.5">
          {modificabile && <Trascinabile dato={{ kind: "carta", id: i.id, da: null }} className="-ml-1.5 shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-slate-600"><GripVertical className="h-4 w-4" aria-label={`Sposta ${i.titolo} in un altro giorno`} /></Trascinabile>}
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: coloreIntervento(i) }} aria-hidden="true" />
          <button type="button" onClick={onDettagli} aria-label={`Apri intervento ${i.titolo}`} title={i.titolo} className="min-w-0 truncate text-left font-semibold text-slate-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{i.titolo}</button>
          {seri.length > 0 && <span title={seri.join("\n")} className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-orange-700 dark:text-orange-300"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{seri.length}<span className="sr-only"> da controllare: {seri.join("; ")}</span></span>}
        </span>
      </th>
      <td className={CELLA}><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", tono)}>{stato}</span>{info.chiusa && <span className="ml-1.5 rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700">Commessa chiusa</span>}</td>
      <td className={cn(CELLA, attiva && "cursor-pointer")} onClick={attiva ? onTocca : undefined}>
        <span className="flex items-center gap-1">
          {persone.map((p) => {
            const nome = `${p.nome} ${p.cognome}`.trim(), dato: Trascinato = { kind: "persona", id: p.id, da: i.id }, capo = i.capoId === p.id;
            const gettone = <span className={cn(GETTONE, p.fuoriElenco && FUORI)} title={p.fuoriElenco ? `${nome}: ${p.fuoriElenco}` : nome}>
              <Avatar p={p} piccolo />
              <span className={cn(assenti.has(p.id) && "line-through", (assenti.has(p.id) || senzaDocumenti.has(p.id)) && "text-rose-700")}>{nome}</span>
              {modificabile && !p.fuoriElenco ? <button type="button" aria-label={capo ? `Togli ${nome} da capo` : `Fai capo ${nome}`} title={capo ? "Capo: tocca per toglierlo" : "Fai capo"} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onCambia({ capoId: capo ? null : p.id }); }}
                className={cn("flex h-5 min-h-0 w-5 min-w-0 items-center justify-center rounded-full p-0", capo ? "text-orange-500" : "text-slate-300 hover:text-orange-500")}><Crown className="h-3 w-3" /></button>
                : capo && <Crown className="h-3 w-3 text-orange-500" aria-label="Capo squadra" />}
              {modificabile && <Togli nome={nome} onTogli={() => onTogliRisorsa({ tipo: "persona", id: p.id })} />}
            </span>;
            return p.fuoriElenco ? <span key={p.id}>{gettone}</span> : <Trascinabile key={p.id} disabled={!modificabile} dato={dato} scelto={preso(dato)} onScegli={() => onScegli(dato)} className="shrink-0 rounded-full">{gettone}</Trascinabile>;
          })}
          {esterni.map((e) => {
            const dato: Trascinato = { kind: "esterno", id: e.id, da: i.id };
            const gettone = <span className={cn(GETTONE, "pl-2", e.fuoriElenco && FUORI)} title={e.fuoriElenco ? `${e.nome}: ${e.fuoriElenco}` : e.nome}><span className="h-2 w-2 rounded-full" style={{ backgroundColor: e.colore || "#8B5CF6" }} aria-hidden="true" />{e.nome}
              {modificabile && <Togli nome={e.nome} onTogli={() => onCambia({ esterni: (i.esterni ?? []).filter((x) => x !== e.id) })} />}</span>;
            return e.fuoriElenco ? <span key={e.id}>{gettone}</span> : <Trascinabile key={e.id} disabled={!modificabile} dato={dato} scelto={preso(dato)} onScegli={() => onScegli(dato)} className="shrink-0 rounded-full">{gettone}</Trascinabile>;
          })}
          {attiva && modificabile ? <button type="button" aria-label={`Assegna a ${i.titolo}`} onClick={(e) => { e.stopPropagation(); onTocca(); }} className="h-7 rounded-md bg-orange-50 px-2 text-xs font-semibold text-orange-700 ring-1 ring-inset ring-orange-200 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300">Assegna qui</button>
            : !persone.length && !esterni.length && <span className="text-orange-700 dark:text-orange-300">Nessuno</span>}
          {i.servono ? <span className={cn("ml-1 text-xs tabular-nums", i.persone.length < i.servono ? "text-orange-700" : "text-emerald-700")}>{i.persone.length} di {i.servono}</span> : null}
          {info.capoProposto && modificabile && <button type="button" onClick={(e) => { e.stopPropagation(); onCambia({ capoId: info.capoProposto }); }} className="ml-1 text-xs font-semibold text-orange-700 hover:underline dark:text-orange-300">Metti capo {personaDi.get(info.capoProposto)?.nome ?? ""}</button>}
        </span>
      </td>
      <td className={CELLA}>
        <span className="inline-flex items-center">
          <input type="time" aria-label={`Inizio ${i.titolo}`} value={i.inizio ?? ""} disabled={!modificabile} onChange={(e) => onCambia({ inizio: e.target.value || null })} className={cn(ORA, !i.inizio && "text-slate-400")} />
          <span aria-hidden="true" className="text-slate-400">–</span>
          <input type="time" aria-label={`Fine ${i.titolo}`} value={i.fine === "24:00" ? "00:00" : i.fine ?? ""} disabled={!modificabile} onChange={(e) => onCambia({ fine: e.target.value === "00:00" && i.inizio ? "24:00" : e.target.value || null })} className={cn(ORA, !i.fine && "text-slate-400")} />
          {i.fine === "24:00" && <span className="text-xs text-orange-800">+1 giorno</span>}
          {i.momento && <span className="ml-1 text-xs text-slate-500">{i.momento === "prima" ? "prima del cantiere" : "dopo il cantiere"}</span>}
        </span>
      </td>
      <td className={CELLA}>
        <span className="flex items-center gap-1">{mezzi.length ? mezzi.map((m) => {
          const dato: Trascinato = { kind: "mezzo", id: m.id, da: i.id }, Icona = m.attrezzatura ? Package : Truck;
          const gettone = <span className={cn(GETTONE, "pl-2", m.fuoriElenco && FUORI)} title={[m.nome, m.targa, m.fuoriElenco].filter(Boolean).join(" · ")}><Icona className="h-3 w-3 text-slate-500" aria-hidden="true" />{m.nome}
            {modificabile && <Togli nome={m.nome} onTogli={() => onTogliRisorsa({ tipo: "mezzo", id: m.id })} />}</span>;
          return m.fuoriElenco ? <span key={m.id}>{gettone}</span> : <Trascinabile key={m.id} disabled={!modificabile} dato={dato} scelto={preso(dato)} onScegli={() => onScegli(dato)} className="shrink-0 rounded-full">{gettone}</Trascinabile>;
        }) : VUOTO}</span>
      </td>
      <td className={CELLA}>
        {aperte.length ? <select aria-label={`Lavorazione ${i.titolo}`} value={i.faseId ?? ""} disabled={!modificabile} onChange={(e) => onCambia({ faseId: e.target.value || null })}
          className="h-7 min-h-0 w-44 truncate rounded border-0 bg-transparent py-0 pl-1 pr-6 text-[13px] hover:bg-muted/60 focus:ring-1 focus:ring-orange-300 disabled:opacity-100">
          <option value="">Da scegliere</option>
          {aperte.map((f) => <option key={f.id} value={f.id}>{f.nome} · {Math.round(f.percentuale)}%</option>)}
        </select> : VUOTO}
      </td>
      <td className={cn(CELLA, "tabular-nums")}>{avanzamento == null && !giornoCantiere ? VUOTO : <>{avanzamento != null && <strong className="font-semibold">{Math.round(avanzamento)}%</strong>}{giornoCantiere && <span className="text-xs text-slate-500">{avanzamento != null && " · "}{giornoCantiere}</span>}</>}</td>
      <td className={cn(CELLA, "tabular-nums")}>{info.meteo ? <span className="inline-flex items-center gap-1"><IconaMeteo codice={info.meteo.code} className="h-3.5 w-3.5" />{Math.round(info.meteo.maxTemp)}°{info.meteo.precip >= 1 && ` · ${Math.round(info.meteo.precip)} mm`}</span> : VUOTO}</td>
      <td className={CELLA}>{merce.length ? <span title={merceTesto.join("\n")} className="inline-flex max-w-52 items-center gap-1 text-orange-800 dark:text-orange-300"><Package className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{merce.length === 1 ? merceTesto[0] : `${merce.length} consegne`}</span></span> : VUOTO}</td>
      <td className={CELLA}>{info.allegati.length ? <span className="flex items-center gap-1">{info.allegati.map((c) => <button key={c.id} type="button" onClick={() => extra.onStacca(c.id)} title={`${c.momento === "prima" ? "Prima" : "Dopo"}: ${c.titolo}. Apri come lavoro separato`} className="inline-flex max-w-44 items-center gap-1 text-xs hover:underline"><ShoppingCart className="h-3 w-3 shrink-0" aria-hidden="true" /><span className="truncate">{c.titolo}</span></button>)}</span> : VUOTO}</td>
      <td className={CELLA}>{i.note ? <button type="button" onClick={onDettagli} title={i.note} className="block max-w-56 truncate text-left hover:underline">{i.note}</button> : VUOTO}</td>
      <td className={CELLA}>{i.indirizzo ? <span title={i.indirizzo} className="block max-w-64 truncate text-slate-600">{i.indirizzo}</span> : VUOTO}</td>
      <td className={cn(CELLA, "text-slate-600")}>{i.codice && i.codice.toLowerCase() !== tipo?.toLowerCase() ? i.codice : tipo ?? VUOTO}</td>
      <td className={cn(CELLA, "sticky end-0 z-[1] bg-card text-right")}>{modificabile && <MenuLavoro i={i} giorno={giorno} info={info} extra={extra} personaDi={personaDi} onDuplica={onDuplica} onTogli={onTogli} />}</td>
    </TableRow>
  );
}

const COLONNE = ["Stato", "Persone", "Orario", "Mezzi", "Lavorazione", "Avanzamento", "Meteo", "Merce in arrivo", "Prima e dopo", "Nota", "Indirizzo", "Codice"];

export function TabellaLavori({ lavori }: { lavori: PropsCarta[] }) {
  return (
    <Table wrapperClassName="rounded-lg border" className="w-max min-w-full">
      <TableHeader>
        <TableRow>
          <TableHead className="sticky start-0 z-[2] h-9 bg-card px-2.5 text-xs max-sm:static">Lavoro</TableHead>
          {COLONNE.map((c) => <TableHead key={c} className="h-9 whitespace-nowrap px-2.5 text-xs">{c}</TableHead>)}
          <TableHead className="sticky end-0 z-[2] h-9 bg-card px-2.5"><span className="sr-only">Azioni</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{lavori.map((l) => <RigaLavoro key={l.i.id} {...l} />)}</TableBody>
    </Table>
  );
}
