import { UniformSelect } from "@/components/ui/uniform-select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useId, useMemo, useState } from "react";
import type { Origine, Punto, StatoPianta } from "../../../../shared/planimetrie/modello.ts";
import { CATALOGO_INTERVENTI_EDILIZI, completezzaInterventoEdilizio, computaInterventiEdilizi, creaInterventoEdilizio, firmaInterventoEdilizio, primitiveInterventiEdilizi, riferimentoEvidenzaSicuro, schedaIntervento, validaInterventiEdilizi, type EvidenzaIntervento, type FamigliaInterventoEdilizio, type GeometriaIntervento, type InterventoEdilizio, type LavorazioneIntervento, type OggettoIntervento, type RiscontroArchivioInstallato } from "../../../../shared/planimetrie/interventiEdilizi.ts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SelettoreInstallatoReale } from "./SelettoreInstallatoReale";
const classe = "w-full rounded border bg-background px-2 py-1 text-sm";
const fmt = (v: number | null) => v === null ? "Da misurare" : v.toLocaleString("it-IT", { maximumFractionDigits: 3 });
const uid = (prefisso: string) => `${prefisso}-${crypto.randomUUID()}`;
const oggi = () => new Date().toISOString().slice(0, 10);
function Campo({ nome, valore, onChange, tipo = "text", min }: {
    nome: string;
    valore: string | number;
    onChange: (v: string) => void;
    tipo?: string;
    min?: number;
}) {
    const t = useT();
    return <label className="grid gap-1 text-sm"><span>{t(nome)}</span><input className={classe} type={tipo} min={min} step={tipo === "number" ? "any" : undefined} value={valore} onChange={e => onChange(e.target.value)}/></label>;
}
function OrigineSelect({ value, onChange }: {
    value: Origine;
    onChange: (v: Origine) => void;
}) {
    const t = useT();
    return <label className="grid gap-1 text-sm">{t("Origine della misura")}<UniformSelect className={classe} value={value} onChange={e => onChange(e.target.value as Origine)}><option value="stimata">{t("Stimata \u00B7 da verificare")}</option><option value="rilevata">{t("Rilevata")}</option><option value="da_documento">{t("Da documento")}</option></UniformSelect></label>;
}
export function InterventiEdiliziDialog({ pianta, interventi, solaLettura = false, versioneModello, onSalva, onChiudi }: {
    pianta: StatoPianta;
    interventi: InterventoEdilizio[];
    solaLettura?: boolean;
    versioneModello?: string;
    onSalva: (v: InterventoEdilizio[]) => void;
    onChiudi: () => void;
}) {
    const t = useT();
    const id = useId();
    const [archivio, setArchivio] = useState<Record<string, RiscontroArchivioInstallato>>({});
    const contestoArchivio = { installati: archivio };
    const [schede, setSchede] = useState(() => structuredClone(interventi));
    const [attivo, setAttivo] = useState(interventi[0]?.id ?? "");
    const [famiglia, setFamiglia] = useState<FamigliaInterventoEdilizio>("risanamento");
    const [modo, setModo] = useState<"seleziona" | "area" | "percorso" | "punto" | "nodo" | "tratto">("seleziona");
    const [vertici, setVertici] = useState<Punto[]>([]);
    const [origine, setOrigine] = useState<Origine>("stimata");
    const [fonte, setFonte] = useState("");
    const [quota, setQuota] = useState("");
    const [daNodo, setDaNodo] = useState("");
    const [aNodo, setANodo] = useState("");
    const [errore, setErrore] = useState("");
    const [evidenzaTitolo, setEvidenzaTitolo] = useState("");
    const [evidenzaRef, setEvidenzaRef] = useState("");
    const [evidenzaTipo, setEvidenzaTipo] = useState<EvidenzaIntervento["tipo"]>("foto");
    const [tecnico, setTecnico] = useState(interventi[0]?.riscontro?.tecnico ?? "");
    const [riscontroRef, setRiscontroRef] = useState(interventi[0]?.riscontro?.riferimento ?? "");
    const [riscontroData, setRiscontroData] = useState(oggi);
    const corrente = schede.find(i => i.id === attivo);
    const spec = corrente ? schedaIntervento(corrente.famiglia) : undefined;
    const completezza = corrente ? completezzaInterventoEdilizio(corrente, pianta, contestoArchivio) : undefined;
    const righe = corrente ? computaInterventiEdilizi([corrente], pianta, contestoArchivio) : [];
    const primitive = useMemo(() => primitiveInterventiEdilizi(schede, pianta), [schede, pianta]);
    const punti = [...pianta.muri.flatMap(m => [m.p1, m.p2]), ...pianta.locali.flatMap(l => l.contorno), ...pianta.elementi.map(e => e.posizione), ...primitive.flatMap(g => g.punti)];
    const minX = Math.min(0, ...punti.map(p => p.x)) - 150, maxX = Math.max(500, ...punti.map(p => p.x)) + 150;
    const minY = Math.min(0, ...punti.map(p => p.y)) - 150, maxY = Math.max(500, ...punti.map(p => p.y)) + 150;
    const scala = Math.max(maxX - minX, maxY - minY) / 700;
    const svgPunti = (p: Punto[]) => p.map(p => `${p.x},${-p.y}`).join(" ");
    const aggiorna = (fn: (i: InterventoEdilizio) => InterventoEdilizio) => { setSchede(s => s.map(i => i.id === attivo ? fn(i) : i)); setErrore(""); };
    const cambia = (patch: Partial<InterventoEdilizio>) => aggiorna(i => ({ ...i, ...patch }));
    const setDato = (key: string, v: string | number | boolean | undefined) => aggiorna(i => { const dati = { ...i.datiTecnici }; if (v === undefined)
        delete dati[key];
    else
        dati[key] = v; return { ...i, datiTecnici: dati }; });
    const cambiaLavorazione = (idVoce: string, fn: (l: LavorazioneIntervento) => LavorazioneIntervento) => aggiorna(i => ({ ...i, lavorazioni: i.lavorazioni.map(l => l.id === idVoce ? fn(l) : l) }));
    const seleziona = (r: OggettoIntervento) => {
        if (!corrente || modo !== "seleziona" || solaLettura)
            return;
        aggiorna(i => ({ ...i, oggetti: i.oggetti.some(o => o.tipo === r.tipo && o.id === r.id) ? i.oggetti.filter(o => o.tipo !== r.tipo || o.id !== r.id) : [...i.oggetti, r] }));
    };
    const selezionato = (tipo: OggettoIntervento["tipo"], id: string) => corrente?.oggetti.some(o => o.tipo === tipo && o.id === id);
    const clickMappa = (event: React.MouseEvent<SVGSVGElement>) => {
        if (!corrente || solaLettura || modo === "seleziona")
            return;
        const matrix = event.currentTarget.getScreenCTM();
        if (!matrix)
            return;
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        const posizione = { x: Math.round(p.x * 10) / 10, y: -Math.round(p.y * 10) / 10 || 0 };
        if (modo === "nodo") {
            aggiorna(i => ({ ...i, nodi: [...i.nodi, { id: uid("nodo"), nome: `Nodo ${i.nodi.length + 1}`, ruolo: "", posizione, ...(quota !== "" ? { quotaCm: Number(quota) } : {}), origine, fonte }] }));
            return;
        }
        if (modo === "punto") {
            aggiorna(i => ({ ...i, geometrie: [...i.geometrie, { tipo: "punto", punti: [posizione], origine, fonte, ...(quota !== "" ? { quotaCm: Number(quota) } : {}) }] }));
            return;
        }
        setVertici(v => [...v, posizione]);
    };
    const termina = () => {
        if (!corrente)
            return;
        if (modo === "tratto") {
            if (!daNodo || !aNodo || daNodo === aNodo) {
                setErrore(t("Scegliere due nodi distinti per il collegamento."));
                return;
            }
            aggiorna(i => ({ ...i, tratti: [...i.tratti, { id: uid("tratto"), daId: daNodo, aId: aNodo, vertici, origine, fonte }] }));
        }
        else if (modo === "area" || modo === "percorso") {
            const g: GeometriaIntervento = { tipo: modo, punti: vertici, origine, fonte, ...(quota !== "" ? { quotaCm: Number(quota) } : {}) };
            const errori = validaInterventiEdilizi([{ ...corrente, geometrie: [...corrente.geometrie, g] }]);
            if (errori.length) {
                setErrore(t("Disegnare un'area semplice con almeno tre punti o un percorso con almeno due punti distinti."));
                return;
            }
            aggiorna(i => ({ ...i, geometrie: [...i.geometrie, g] }));
        }
        setVertici([]);
        setModo("seleziona");
    };
    const crea = () => { const nuova = creaInterventoEdilizio(famiglia, uid("intervento")); setSchede(s => [...s, nuova]); setAttivo(nuova.id); setVertici([]); setModo("seleziona"); setTecnico(""); setRiscontroRef(""); };
    const salva = () => { const errori = validaInterventiEdilizi(schede); if (errori.length) {
        setErrore(errori.join(" "));
        return;
    } onSalva(schede); onChiudi(); };
    const dettaglioInstallato = corrente?.installato ?? { elementoId: "", versioneModello: "", matricola: "", garanzia: "", verbale: "", asBuilt: "" };
    return <Dialog open onOpenChange={open => { if (!open)
        onChiudi(); }}><DialogContent className="flex max-h-[95dvh] max-w-7xl flex-col overflow-hidden">
    <DialogHeader><DialogTitle>{t("Interventi edilizi sulla planimetria")}</DialogTitle><DialogDescription>{t("Porzioni reali, lavorazioni, quantit\u00E0 e documenti. Le schede incomplete restano bozze; il riscontro tecnico si riferisce alla versione corrente dei dati.")}</DialogDescription></DialogHeader>
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[210px_1fr]">
      <aside className="space-y-3"><label className="grid gap-1 text-sm">{t("Famiglia di intervento")}<UniformSelect className={classe} value={famiglia} onChange={e => setFamiglia(e.target.value as FamigliaInterventoEdilizio)}>{CATALOGO_INTERVENTI_EDILIZI.map(s => <option key={s.id} value={s.id}>{t(s.nome)}</option>)}</UniformSelect></label><Button disabled={solaLettura} onClick={crea}>{t("Aggiungi intervento")}</Button>
        <nav aria-label={t("Interventi della proposta")} className="space-y-1">{schede.map(i => <button type="button" key={i.id} className={`w-full rounded border p-2 text-left text-sm ${i.id === attivo ? "border-primary bg-primary/10" : ""}`} aria-current={i.id === attivo ? "true" : undefined} onClick={() => { setAttivo(i.id); setVertici([]); setModo("seleziona"); setTecnico(i.riscontro?.tecnico ?? ""); setRiscontroRef(i.riscontro?.riferimento ?? ""); }}><span className="block font-medium">{i.titolo}</span><span>{completezzaInterventoEdilizio(i, pianta, contestoArchivio).stato}</span></button>)}</nav>
      </aside>
      {!corrente || !spec ? <p className="py-8 text-sm">{t("Scegliere una famiglia e aggiungere un intervento alla proposta.")}</p> : <fieldset disabled={solaLettura} className="min-w-0 space-y-5">
        <div className="flex items-center justify-between gap-3"><p className="text-sm">{t(spec.descrizione)}</p><Button variant="outline" size="sm" onClick={() => { setSchede(s => s.filter(i => i.id !== attivo)); setAttivo(schede.find(i => i.id !== attivo)?.id ?? ""); setVertici([]); }}>{t("Elimina scheda")}</Button></div>
        <div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Titolo intervento")} valore={corrente.titolo} onChange={titolo => cambia({ titolo })}/><Campo nome={t("Commessa o riferimento commessa")} valore={corrente.commessa ?? ""} onChange={commessa => cambia({ commessa })}/><Campo nome={t("Fase dei lavori")} valore={corrente.fase ?? ""} onChange={fase => cambia({ fase })}/></div>
        <label className="grid gap-1 text-sm">{t("Condizione esistente e riscontri disponibili")}<textarea className={classe} value={corrente.condizioneEsistente} onChange={e => cambia({ condizioneEsistente: e.target.value })}/></label>
        <section aria-labelledby={`${id}-porzione`} className="space-y-3 rounded border p-3"><h3 id={`${id}-porzione`} className="font-semibold">{t("Porzione interessata e reti")}</h3>
          <div className="flex flex-wrap gap-2">{([['seleziona', 'Seleziona oggetti'], ['area', 'Disegna area'], ['percorso', 'Disegna percorso'], ['punto', 'Segna punto'], ['nodo', 'Aggiungi nodi'], ['tratto', 'Collega nodi']] as const).map(([m, nome]) => <Button key={m} type="button" size="sm" variant={modo === m ? "default" : "outline"} onClick={() => { setModo(m); setVertici([]); }}>{t(nome)}</Button>)}</div>
          <div className="grid gap-3 sm:grid-cols-3"><OrigineSelect value={origine} onChange={setOrigine}/><Campo nome={t("Fonte del disegno e delle misure")} valore={fonte} onChange={setFonte}/><Campo nome={t("Quota della porzione (cm)")} valore={quota} tipo="number" onChange={setQuota}/></div>
          {modo === "tratto" && <div className="grid gap-3 sm:grid-cols-2">{[{ nome: "Nodo di partenza", value: daNodo, set: setDaNodo }, { nome: "Nodo di arrivo", value: aNodo, set: setANodo }].map(n => <label key={t(n.nome)} className="grid gap-1 text-sm">{t(n.nome)}<UniformSelect className={classe} value={n.value} onChange={e => n.set(e.target.value)}><option value="">{t("Selezionare")}</option>{corrente.nodi.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</UniformSelect></label>)}</div>}
          <p className="text-xs text-muted-foreground">{modo === "seleziona" ? t("Toccare una stanza, parete, apertura o elemento per selezionarlo. Le geometrie disegnate delimitano la porzione da misurare; senza geometrie si usano gli oggetti selezionati.") : modo === "nodo" ? t("Toccare la posizione dei nodi e compilare poi funzione, quota e fonte.") : modo === "tratto" ? t("Scegliere partenza e arrivo; toccare eventuali vertici intermedi e terminare il collegamento.") : t("Toccare i vertici sulla pianta. Le coordinate e le quote sono in centimetri.")}</p>
          <svg role="img" aria-label={t("Disegno della porzione di intervento")} className="h-[320px] w-full touch-none rounded border bg-slate-50" viewBox={`${minX} ${-maxY} ${maxX - minX} ${maxY - minY}`} onClick={clickMappa}>
            {pianta.locali.map(l => <polygon key={l.id} points={svgPunti(l.contorno)} fill={selezionato("locale", l.id) ? "#bfdbfe" : "#f1f5f9"} stroke="#94a3b8" strokeWidth={scala} onClick={e => { if (modo === "seleziona") {
            e.stopPropagation();
            seleziona({ tipo: "locale", id: l.id });
        } }}><title>{l.nome}</title></polygon>)}
            {pianta.muri.map(m => <line key={m.id} x1={m.p1.x} y1={-m.p1.y} x2={m.p2.x} y2={-m.p2.y} stroke={selezionato("muro", m.id) ? "#2563eb" : "#475569"} strokeWidth={Math.max(m.spessore, 5 * scala)} onClick={e => { if (modo === "seleziona") {
            e.stopPropagation();
            seleziona({ tipo: "muro", id: m.id });
        } }}><title>{t("Parete ")}{m.id}</title></line>)}
            {pianta.aperture.map(a => { const m = pianta.muri.find(m => m.id === a.muroId); if (!m)
            return null; const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y); if (!l)
            return null; const p = (n: number) => ({ x: m.p1.x + (m.p2.x - m.p1.x) * n / l, y: m.p1.y + (m.p2.y - m.p1.y) * n / l }); const x = p(a.offset), y = p(a.offset + a.larghezza); return <line key={a.id} x1={x.x} y1={-x.y} x2={y.x} y2={-y.y} stroke={selezionato("apertura", a.id) ? "#2563eb" : "#f59e0b"} strokeWidth={8 * scala} onClick={e => { if (modo === "seleziona") {
            e.stopPropagation();
            seleziona({ tipo: "apertura", id: a.id });
        } }}><title>{t("Apertura ")}{a.id}</title></line>; })}
            {pianta.elementi.map(el => <circle key={el.id} cx={el.posizione.x} cy={-el.posizione.y} r={8 * scala} fill={selezionato("elemento", el.id) ? "#2563eb" : "#64748b"} onClick={e => { if (modo === "seleziona") {
            e.stopPropagation();
            seleziona({ tipo: "elemento", id: el.id });
        } }}><title>{el.etichetta || el.tipo}</title></circle>)}
            <g pointerEvents="none">{primitive.map((g, n) => g.tipo === "area" ? <polygon key={n} points={svgPunti(g.punti)} fill={g.interventoId === attivo ? "#f9731640" : "#94a3b830"} stroke={g.interventoId === attivo ? "#ea580c" : "#94a3b8"} strokeWidth={2 * scala}/> : g.tipo === "percorso" ? <polyline key={n} points={svgPunti(g.punti)} fill="none" stroke={g.interventoId === attivo ? "#ea580c" : "#94a3b8"} strokeWidth={4 * scala}/> : <circle key={n} cx={g.punti[0].x} cy={-g.punti[0].y} r={6 * scala} fill="#ea580c"/>)}
              {!!vertici.length && <><polyline points={svgPunti(vertici)} fill="none" stroke="#7c3aed" strokeWidth={3 * scala}/>{vertici.map((p, n) => <circle key={n} cx={p.x} cy={-p.y} r={4 * scala} fill="#7c3aed"/>)}</>}
              {corrente.nodi.map(n => <text key={n.id} x={n.posizione.x + 9 * scala} y={-n.posizione.y - 6 * scala} fontSize={12 * scala} fill="#9a3412">{t(n.nome)}</text>)}
            </g>
          </svg>
          {(["area", "percorso", "tratto"].includes(modo)) && <div className="flex gap-2"><Button size="sm" onClick={termina}>{t("Termina ")}{modo === "tratto" ? "collegamento" : "disegno"}</Button><Button size="sm" variant="outline" onClick={() => setVertici(p => p.slice(0, -1))}>{t("Annulla ultimo punto")}</Button><span className="text-sm">{vertici.length}{t("vertici")}</span></div>}
          <div className="grid gap-2 sm:grid-cols-2"><label className="grid gap-1 text-sm">{t("Seleziona oggetto dall'elenco")}<UniformSelect className={classe} value="" onChange={e => { const [tipo, ...resto] = e.target.value.split("|"); if (tipo) {
            setModo("seleziona");
            const r = { tipo: tipo as OggettoIntervento["tipo"], id: resto.join("|") };
            aggiorna(i => ({ ...i, oggetti: i.oggetti.some(o => o.tipo === r.tipo && o.id === r.id) ? i.oggetti.filter(o => o.tipo !== r.tipo || o.id !== r.id) : [...i.oggetti, r] }));
        } }}><option value="">{t("Selezionare o deselezionare")}</option>{pianta.locali.map(l => <option key={`l-${l.id}`} value={`locale|${l.id}`}>{t("Stanza: ")}{l.nome}</option>)}{pianta.muri.map(m => <option key={`m-${m.id}`} value={`muro|${m.id}`}>{t("Parete: ")}{m.id}</option>)}{pianta.aperture.map(a => <option key={`a-${a.id}`} value={`apertura|${a.id}`}>{t("Apertura: ")}{a.id}</option>)}{pianta.elementi.map(el => <option key={`e-${el.id}`} value={`elemento|${el.id}`}>{t("Elemento: ")}{el.etichetta || el.tipo} ({el.id})</option>)}</UniformSelect></label><p className="text-xs">{t("Oggetti collegati: ")}{corrente.oggetti.map(o => `${o.tipo} ${o.id}`).join(", ") || "nessuno"}</p></div>
          {corrente.geometrie.map((g, n) => <div key={n} className="grid gap-2 rounded border p-2 sm:grid-cols-[1fr_1fr_auto]"><span className="text-sm">{t("Porzione ")}{n + 1} · {g.tipo} · {g.punti.length}{t("punti")}</span><Campo nome={t("Fonte porzione {v0}", { v0: n + 1 })} valore={g.fonte} onChange={fonte => cambia({ geometrie: corrente.geometrie.map((x, k) => k === n ? { ...x, fonte } : x) })}/><OrigineSelect value={g.origine} onChange={origine => cambia({ geometrie: corrente.geometrie.map((x, k) => k === n ? { ...x, origine } : x) })}/><Button size="sm" variant="outline" onClick={() => cambia({ geometrie: corrente.geometrie.filter((_, k) => n !== k) })}>{t("Elimina porzione ")}{n + 1}</Button></div>)}
        </section>
        {!!corrente.nodi.length && <section className="space-y-3"><h3 className="font-semibold">{t("Nodi e collegamenti funzionali")}</h3>{corrente.nodi.map(n => <div className="space-y-2 rounded border p-3" key={n.id}><div className="grid gap-3 sm:grid-cols-3">
          <Campo nome={t("Nome {v0}", { v0: n.nome })} valore={t(n.nome)} onChange={nome => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, nome } : x) })}/><Campo nome={t("Funzione {v0}", { v0: n.nome })} valore={n.ruolo} onChange={ruolo => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, ruolo } : x) })}/><Campo nome={t("Quota {v0} (cm)", { v0: n.nome })} valore={n.quotaCm ?? ""} tipo="number" onChange={v => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, quotaCm: v === "" ? undefined : Number(v) } : x) })}/>
          <Campo nome={t("Coordinata X {v0} (cm)", { v0: n.nome })} valore={n.posizione.x} tipo="number" onChange={v => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, posizione: { ...x.posizione, x: Number(v) } } : x) })}/><Campo nome={t("Coordinata Y {v0} (cm)", { v0: n.nome })} valore={n.posizione.y} tipo="number" onChange={v => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, posizione: { ...x.posizione, y: Number(v) } } : x) })}/>
          <Campo nome={t("Fonte {v0}", { v0: n.nome })} valore={n.fonte} onChange={fonte => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, fonte } : x) })}/><OrigineSelect value={n.origine} onChange={origine => cambia({ nodi: corrente.nodi.map(x => x.id === n.id ? { ...x, origine } : x) })}/>
        </div><Button variant="outline" size="sm" onClick={() => cambia({ nodi: corrente.nodi.filter(x => x.id !== n.id), tratti: corrente.tratti.filter(x => x.daId !== n.id && x.aId !== n.id) })}>{t("Elimina ")}{t(n.nome)}{t("e i suoi collegamenti")}</Button></div>)}</section>}
        {!!corrente.tratti.length && <section className="space-y-3"><h3 className="font-semibold">{t("Dati dei tratti di rete")}</h3>{corrente.tratti.map((tr, n) => {
                    const update = (patch: Partial<typeof tr>) => cambia({ tratti: corrente.tratti.map(x => x.id === tr.id ? { ...x, ...patch } : x) });
                    return <div key={tr.id} className="space-y-3 rounded border p-3"><h4 className="text-sm font-medium">{t("Tratto ")}{n + 1}: {corrente.nodi.find(x => x.id === tr.daId)?.nome} → {corrente.nodi.find(x => x.id === tr.aId)?.nome}</h4><div className="grid gap-3 sm:grid-cols-3">
            <Campo nome={t("Materiale tratto {v0}", { v0: n + 1 })} valore={tr.materiale ?? ""} onChange={materiale => update({ materiale })}/>
            {([{ key: "diametroMm", nome: "Diametro (mm)" }, { key: "quotaInizioCm", nome: "Quota inizio (cm)" }, { key: "quotaFineCm", nome: "Quota fine (cm)" }, { key: "larghezzaScavoCm", nome: "Larghezza scavo (cm)" }, { key: "profonditaScavoCm", nome: "Profondità scavo (cm)" }, { key: "larghezzaRipristinoCm", nome: "Larghezza ripristino (cm)" }] as const).map(c => <Campo key={c.key} nome={t("{v0} tratto {v1}", { v0: t(c.nome), v1: n + 1 })} valore={tr[c.key] ?? ""} tipo="number" onChange={v => update({ [c.key]: v === "" ? undefined : Number(v) })}/>)}
            <Campo nome={t("Fonte tratto {v0}", { v0: n + 1 })} valore={tr.fonte} onChange={fonte => update({ fonte })}/><OrigineSelect value={tr.origine} onChange={origine => update({ origine })}/>
          </div><Button size="sm" variant="outline" onClick={() => cambia({ tratti: corrente.tratti.filter(x => x.id !== tr.id) })}>{t("Elimina tratto ")}{n + 1}</Button></div>;
                })}</section>}
        <section className="space-y-3"><h3 className="font-semibold">{t("Dati tecnici \u00B7 ")}{t(spec.nome)}</h3><div className="grid gap-3 sm:grid-cols-2">{spec.campi.map(c => <Campo key={c.id} nome={t("{v0}{v1}{v2}", { v0: t(c.nome), v1: c.unita ? ` (${c.unita})` : "", v2: c.richiesto ? " *" : "" })} valore={corrente.datiTecnici[c.id] === undefined ? "" : String(corrente.datiTecnici[c.id])} tipo={c.tipo === "numero" ? "number" : "text"} min={c.tipo === "numero" ? 0 : undefined} onChange={v => setDato(c.id, c.tipo === "numero" ? v === "" ? undefined : Number(v) : v)}/>)}</div></section>
        {corrente.famiglia === "manutenzione" && <section className="space-y-3 rounded border p-3"><h3 className="font-semibold">{t("Installato, consegna e manutenzione")}</h3><p className="text-xs">{t("I collegamenti sono riscontrati nell\u2019azienda corrente. Matricola, garanzia e documentazione conservano le dichiarazioni dell\u2019operatore.")}</p><SelettoreInstallatoReale key={corrente.id} value={corrente.installato} elementi={pianta.elementi} disabled={solaLettura} versioneModello={versioneModello} onChange={installato => cambia({ installato })} onVerificaArchivio={riscontro => setArchivio(a => { const old = a[corrente.id]; return old?.impiantoId === riscontro.impiantoId && old.verbaleId === riscontro.verbaleId && old.stato === riscontro.stato ? a : { ...a, [corrente.id]: riscontro }; })}/><div className="grid gap-3 sm:grid-cols-2">
          
          {([{ key: "versioneModello", nome: "Versione del modello" }, { key: "matricola", nome: "Matricola o motivazione di non applicabilità" }, { key: "garanzia", nome: "Garanzia e decorrenza" }, { key: "verbale", nome: "Riferimento al verbale di consegna" }, { key: "asBuilt", nome: "Riferimento as built" }, { key: "prossimaManutenzione", nome: "Prossima manutenzione" }] as const).map(c => <Campo key={c.key} nome={t(c.nome)} valore={dettaglioInstallato[c.key] ?? ""} tipo={c.key === "prossimaManutenzione" ? "date" : "text"} onChange={v => cambia({ installato: { ...dettaglioInstallato, [c.key]: c.key === "prossimaManutenzione" ? v || undefined : v } })}/>)}</div></section>}
        <section className="space-y-3"><h3 className="font-semibold">{t("Lavorazioni e computo")}</h3><p className="text-xs">{t("Solo le opere previste entrano nel computo. Le quantit\u00E0 senza fonte o ancora stimate restano indicate. Prezzi e quantit\u00E0 manuali richiedono riferimenti espliciti.")}</p>
          {spec.voci.map(v => {
                const l = corrente.lavorazioni.find(l => l.id === v.id) ?? { id: v.id, scelta: v.facoltativa ? "opzionale" as const : "prevista" as const };
                const r = righe.find(r => r.id === `${corrente.id}:${v.id}`);
                return <article key={v.id} className="space-y-3 rounded border p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_170px]"><h4 className="text-sm font-medium">{v.nome} · {v.unita}</h4><label className="grid gap-1 text-sm">{t("Scelta: ")}{v.nome}<UniformSelect className={classe} value={l.scelta} onChange={e => cambiaLavorazione(v.id, l => ({ ...l, scelta: e.target.value as LavorazioneIntervento["scelta"] }))}><option value="prevista">{t("Prevista")}</option><option value="opzionale">{t("Opzionale")}</option><option value="esclusa">{t("Esclusa")}</option></UniformSelect></label></div>
            {l.scelta !== "prevista" && <Campo nome={t("Motivazione: {v0}", { v0: v.nome })} valore={l.motivazione ?? ""} onChange={motivazione => cambiaLavorazione(v.id, l => ({ ...l, motivazione }))}/>}
            {l.scelta === "prevista" && <><p className="text-sm">{t(fmt(r?.quantita ?? null))} {v.unita}{r?.quantitaIndicativa ? t(" · indicativa / da verificare") : ""}</p><p className="text-xs">{r?.formula} · {r?.fonti.filter(Boolean).join("; ") || "Fonte da indicare"}</p>
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!l.misura} onChange={e => cambiaLavorazione(v.id, l => ({ ...l, misura: e.target.checked ? { quantita: r?.quantita || 1, unita: v.unita, origine: "stimata", fonte: "" } : undefined }))}/>{t("Quantit\u00E0 esplicita da rilievo o progetto: ")}{v.nome}</label>
              {l.misura && <div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Quantit\u00E0 {v0} ({v1})", { v0: v.nome, v1: v.unita })} valore={l.misura.quantita} tipo="number" min={0} onChange={q => cambiaLavorazione(v.id, l => ({ ...l, misura: { ...l.misura!, quantita: Number(q) } }))}/><Campo nome={t("Fonte quantit\u00E0: {v0}", { v0: v.nome })} valore={l.misura.fonte} onChange={fonte => cambiaLavorazione(v.id, l => ({ ...l, misura: { ...l.misura!, fonte } }))}/><OrigineSelect value={l.misura.origine} onChange={origine => cambiaLavorazione(v.id, l => ({ ...l, misura: { ...l.misura!, origine } }))}/></div>}
              <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!l.prezzo} onChange={e => cambiaLavorazione(v.id, l => ({ ...l, prezzo: e.target.checked ? { valore: 0, fonte: "", data: oggi() } : undefined }))}/>{t("Prezzo unitario documentato: ")}{v.nome}</label>
              {l.prezzo && <div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Prezzo {v0} (\u20AC/ {v1})", { v0: v.nome, v1: v.unita })} valore={l.prezzo.valore} tipo="number" min={0} onChange={v => cambiaLavorazione(l.id, l => ({ ...l, prezzo: { ...l.prezzo!, valore: Number(v) } }))}/><Campo nome={t("Fonte prezzo: {v0}", { v0: v.nome })} valore={l.prezzo.fonte} onChange={fonte => cambiaLavorazione(v.id, l => ({ ...l, prezzo: { ...l.prezzo!, fonte } }))}/><Campo nome={t("Data prezzo: {v0}", { v0: v.nome })} valore={l.prezzo.data} tipo="date" onChange={data => cambiaLavorazione(v.id, l => ({ ...l, prezzo: { ...l.prezzo!, data } }))}/><Campo nome={t("Codice tariffa: {v0}", { v0: v.nome })} valore={l.prezzo.codice ?? ""} onChange={codice => cambiaLavorazione(v.id, l => ({ ...l, prezzo: { ...l.prezzo!, codice } }))}/></div>}
              {!!r?.controlli.length && <p className="text-xs text-amber-800">{r.controlli.join(" · ")}</p>}
            </>}
          </article>;
            })}
        </section>
        <section className="space-y-3 rounded border p-3"><h3 className="font-semibold">{t("Fotografie, fonti e documenti")}</h3><div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Titolo evidenza")} valore={evidenzaTitolo} onChange={setEvidenzaTitolo}/><Campo nome={t("Riferimento evidenza")} valore={evidenzaRef} onChange={setEvidenzaRef}/><label className="grid gap-1 text-sm">{t("Tipo evidenza")}<UniformSelect className={classe} value={evidenzaTipo} onChange={e => setEvidenzaTipo(e.target.value as EvidenzaIntervento["tipo"])}><option value="foto">{t("Fotografia")}</option><option value="documento">{t("Documento")}</option><option value="verbale">{t("Verbale finale")}</option><option value="as_built">{t("As built")}</option></UniformSelect></label></div>
          <p className="text-xs">{t("Usare un collegamento HTTPS oppure un riferimento di archivio, per esempio documento:ID, foto:ID, verbale:ID o as-built:ID.")}</p><Button size="sm" variant="outline" onClick={() => { if (!evidenzaTitolo.trim() || !riferimentoEvidenzaSicuro(evidenzaRef)) {
            setErrore(t("Inserire titolo e riferimento sicuro all'evidenza."));
            return;
        } cambia({ evidenze: [...corrente.evidenze, { id: uid("evidenza"), titolo: evidenzaTitolo, riferimento: evidenzaRef, tipo: evidenzaTipo }] }); setEvidenzaTitolo(""); setEvidenzaRef(""); }}>{t("Aggiungi evidenza")}</Button>
          {corrente.evidenze.map(e => <div key={e.id} className="flex items-center justify-between gap-2 text-sm"><span>{e.tipo} · {e.titolo} · {e.riferimento}</span><Button size="sm" variant="outline" onClick={() => cambia({ evidenze: corrente.evidenze.filter(x => x.id !== e.id) })}>{t("Rimuovi ")}{e.titolo}</Button></div>)}
        </section>
        {spec.richiedeTecnico && <section className="space-y-3 rounded border p-3"><h3 className="font-semibold">{t("Riscontro del tecnico")}</h3><p className="text-xs">{t("Registrare il riscontro gi\u00E0 acquisito. Ogni modifica a geometria, dati, quantit\u00E0 o lavorazioni richiede una nuova conferma.")}</p><div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Tecnico che ha verificato")} valore={tecnico} onChange={setTecnico}/><Campo nome={t("Riferimento del riscontro tecnico")} valore={riscontroRef} onChange={setRiscontroRef}/><Campo nome={t("Data del riscontro tecnico")} valore={riscontroData} tipo="date" onChange={setRiscontroData}/></div><Button size="sm" variant="outline" onClick={() => { const tecnicoRiscontro = tecnico, r = riscontroRef; if (!tecnicoRiscontro.trim() || !r.trim() || !riscontroData) {
            setErrore(t("Indicare tecnico, riferimento e data del riscontro acquisito."));
            return;
        } cambia({ riscontro: { tecnico: tecnicoRiscontro, riferimento: r, data: riscontroData, firma: firmaInterventoEdilizio(corrente, pianta) } }); }}>{t("Registra riscontro sulla versione corrente")}</Button><p className="text-xs">{corrente.riscontro?.firma === firmaInterventoEdilizio(corrente, pianta) ? t("Riscontro riferito alla versione corrente.") : t("Riscontro da acquisire o aggiornare.")}</p></section>}
        <section className="space-y-3"><h3 className="font-semibold">{t("Attese, prove e chiusura")}</h3>{corrente.verifiche.map(v => { const update = (patch: Partial<typeof v>) => cambia({ verifiche: corrente.verifiche.map(x => x.id === v.id ? { ...x, ...patch } : x) }); return <div key={v.id} className="space-y-2 rounded border p-3"><h4 className="text-sm font-medium">{v.nome}</h4><div className="grid gap-3 sm:grid-cols-3"><Campo nome={t("Scadenza: {v0}", { v0: v.nome })} valore={v.scadenza ?? ""} tipo="date" onChange={scadenza => update({ scadenza: scadenza || undefined })}/><Campo nome={t("Data esecuzione: {v0}", { v0: v.nome })} valore={v.data ?? ""} tipo="date" onChange={data => update({ data: data || undefined, firma: undefined })}/><Campo nome={t("Fonte esito: {v0}", { v0: v.nome })} valore={v.fonte} onChange={fonte => update({ fonte, firma: undefined })}/><label className="grid gap-1 text-sm">{t("Esito: ")}{v.nome}<UniformSelect className={classe} value={v.esito} onChange={e => update({ esito: e.target.value as typeof v.esito, firma: undefined })}><option value="attesa">{t("In attesa")}</option><option value="conforme">{t("Conforme da verbale")}</option><option value="non_conforme">{t("Non conforme")}</option></UniformSelect></label></div><Button size="sm" variant="outline" onClick={() => { if (!v.data || !v.fonte.trim() || v.esito === "attesa") {
            setErrore(t("Indicare data, fonte ed esito della verifica eseguita."));
            return;
        } update({ firma: firmaInterventoEdilizio(corrente, pianta) }); }}>{t("Registra esito sulla versione corrente")}</Button><p className="text-xs">{v.firma === firmaInterventoEdilizio(corrente, pianta) ? t("Esito riferito alla versione corrente.") : t("Esito da documentare o aggiornare.")}</p></div>; })}</section>
        <section aria-live="polite" className="rounded border bg-muted/30 p-3"><h3 className="font-semibold">{t("Stato della scheda: ")}{completezza?.stato}</h3>{!!completezza?.mancanti.length && <><p className="mt-2 text-sm">{t("Da completare prima dell'esecuzione:")}</p><ul className="list-disc pl-5 text-xs">{completezza.mancanti.map((m, n) => <li key={n}>{m}</li>)}</ul></>}{!!completezza?.chiusuraMancante.length && <><p className="mt-2 text-sm">{t("Per la chiusura:")}</p><ul className="list-disc pl-5 text-xs">{completezza.chiusuraMancante.map((m, n) => <li key={n}>{m}</li>)}</ul></>}</section>
      </fieldset>}
    </div>
    {!!errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
    <DialogFooter><Button variant="outline" onClick={onChiudi}>{t("Chiudi senza salvare")}</Button><Button disabled={solaLettura} onClick={salva}>{t("Salva interventi nella proposta")}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
