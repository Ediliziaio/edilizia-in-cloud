/**
 * Prospetti delle pareti interne di un locale, una per volta, e schede per mestiere.
 *
 * Non tiene dati suoi: ogni correzione (trascinando o scrivendo distanza dallo spigolo e quota)
 * torna all'editor come modifica dell'elemento della pianta, e il disegno si rifà dal modello.
 * Le note seguono il locale. I PDF selezionati restano sul dispositivo.
 */
import { useMemo, useRef, useState, type PointerEvent as EventoPuntatore } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Loader2, Pin, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBranding } from "@/hooks/useBranding";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { aziendaDelCartiglio, caricaLogo } from "@/lib/planimetrie/esporta";
import { datiCartiglioDaCollegamenti } from "@/lib/planimetrie/collegamenti";
import {
  NOMI_PUNTO, elementoDaPunto, prospettiDelLocale, spostaSullaParete,
  type ProspettoParete, type TipoPunto,
} from "@/lib/planimetrie/prospettoInterno";
import { disegnoPiantaLocale, disegnoProspetto, segniInSvg, siglaPunto } from "@/lib/planimetrie/disegnoProspettoInterno";
import { COLORI_MESTIERE, MESTIERI, NOMI_MESTIERE, mestiereDelPunto, schedeMestiere, vociDellaTavola, type Mestiere } from "@/lib/planimetrie/schedeMestiere";
import { esportaSchedeMestiere } from "@/lib/planimetrie/schedeMestierePdf";
import type { Elemento, Punto, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { LeggiFotoProspetto } from "@/components/planimetrie/LeggiFotoProspetto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

export interface ProspettiInterniDialogProps {
  aperto: boolean;
  onChiudi: () => void;
  /** Lo stato disegnato adesso (di fatto o la proposta scelta), con la y verso l'alto. */
  stato: StatoPianta;
  titolo: string;
  localeIniziale?: string;
  solaLettura?: boolean;
  planimetriaId?: string;
  /** Nuova posizione e/o quota di un elemento della pianta, nelle coordinate del modello. */
  onSposta?: (id: string, campi: { posizione?: Punto; quotaDaPavimento?: number }) => void;
  onAggiungiGruppo?: (elementi: Elemento[]) => void;
  onAggiungi?: (elemento: Elemento) => void;
  onElimina?: (id: string) => void;
  onNote?: (localeId: string, note: Partial<Record<Mestiere, string>>) => void;
  /** Altezza del rivestimento letta su un foglio. */
  onRivestimento?: (localeId: string, altezzaCm: number, origine?: "da_documento" | "rilevata") => void;
}

/** I punti che si aggiungono con un tocco. */
const RAPIDI: TipoPunto[] = ["acqua_fredda", "acqua_calda", "scarico", "presa", "interruttore", "punto_luce"];
const mezzo = (v: number) => Math.round(v * 2) / 2;
const numero = (v: number) => (Math.round(v * 10) / 10).toString().replace(".", ",");
const leggiNumero = (s: string) => { const v = Number(s.replace(",", ".").trim()); return s.trim() && Number.isFinite(v) ? v : null; };

function scarica(nome: string, dati: Uint8Array) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(dati).buffer as ArrayBuffer], { type: "application/pdf" }));
  const a = document.createElement("a"); a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ProspettiInterniDialog(props: ProspettiInterniDialogProps) {
  return props.aperto ? <Aperto {...props} /> : null;
}

/** Campo numerico che scrive nel modello quando si esce o si preme Invio. */
interface CampoCmProps { massimo: number; valore: number; stimato?: boolean; etichetta: string; disabled?: boolean; onConferma: (v: number) => void }
// Quando il modello cambia (trascinamento, annulla) il campo riparte dal valore nuovo.
const CampoCm = (props: CampoCmProps) => <CampoCmInterno key={props.valore} {...props} />;
function CampoCmInterno({ massimo, valore, stimato, etichetta, disabled, onConferma }: CampoCmProps) {
  const t = useT();
  const [testo, setTesto] = useState(numero(valore)), [toccato, setToccato] = useState(false);
  // Riscrivere lo stesso numero su una misura stimata la conferma: da lì in poi è un dato della pianta.
  const conferma = () => {
    const v = leggiNumero(testo);
    if (!toccato) return;
    if (v === null || v < 0 || v > massimo) {
      toast.error(`${etichetta} · ${t("Numero non valido")} (0–${numero(massimo)} cm)`);
      setTesto(numero(valore));
    } else if (Math.abs(v - valore) < 0.05 && !stimato) setTesto(numero(valore));
    else onConferma(v);
    setToccato(false);
  };
  return (
    <Input aria-label={etichetta} inputMode="decimal" disabled={disabled} value={testo}
      className={`h-9 w-[4.25rem] px-2 text-right tabular-nums ${stimato ? "border-dashed text-muted-foreground" : ""}`}
      onChange={e => { setTesto(e.target.value); setToccato(true); }} onBlur={conferma}
      onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

function Aperto({ aperto, onChiudi, stato, titolo, localeIniziale, solaLettura = false, planimetriaId, onSposta, onAggiungi, onAggiungiGruppo, onElimina, onRivestimento, onNote }: ProspettiInterniDialogProps) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { branding } = useBranding();
  const locali = useMemo(() => stato.locali.filter(l => l.contorno.length >= 3 && !l.aperto), [stato]);
  const [localeId, setLocaleId] = useState(() => locali.find(l => l.id === localeIniziale)?.id
    ?? locali.find(l => /bagn|wc|lavand/i.test(l.nome ?? ""))?.id ?? locali[0]?.id ?? "");
  const locale = locali.find(l => l.id === localeId) ?? locali[0];
  const prospetti = useMemo(() => locale ? prospettiDelLocale(locale, stato) : [], [locale, stato]);
  const [lettera, setLettera] = useState("A");
  const [hRivNuova, setHRivNuova] = useState("");
  const p: ProspettoParete | undefined = prospetti.find(x => x.parete.lettera === lettera) ?? prospetti[0];
  const [daAggiungere, setDaAggiungere] = useState<TipoPunto | null>(null);
  const [trascina, setTrascina] = useState<{ id: string; u: number; z: number; soloU: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const scrive = !solaLettura && !!onSposta;

  // La stessa parete come la vedrà un mestiere sulla sua scheda: stessi colori, numeri e richiami del PDF.
  const [vistaMestiere, setVistaMestiere] = useState<Mestiere | "generale">("generale");
  const schede = useMemo(() => locale && vistaMestiere !== "generale" ? schedeMestiere(locale, stato) : null, [locale, stato, vistaMestiere]);
  const disegno = useMemo(() => {
    if (!p) return null;
    if (vistaMestiere === "generale" || !schede) return disegnoProspetto(p);
    return disegnoProspetto(p, { mestieri: [vistaMestiere], voci: vociDellaTavola(schede, [vistaMestiere], p.parete.lettera) });
  }, [p, schede, vistaMestiere]);
  const resa = useMemo(() => disegno ? segniInSvg(disegno, 20) : null, [disegno]);
  // Piantina con le lettere delle pareti: per capire da che parte si sta guardando.
  const piantina = useMemo(() => locale ? segniInSvg(disegnoPiantaLocale(locale, stato, prospetti, { evidenzia: lettera, senzaQuote: true }), 50) : null, [locale, stato, prospetti, lettera]);

  // ── Note per mestiere: compatibilità con le vecchie note locali ──
  const chiaveNote = `eic:prospetti-note:${planimetriaId ?? "locale"}:${locale?.id ?? ""}`;
  const noteSalvate = useMemo((): Partial<Record<Mestiere, string>> => {
    try {
      const salvate = JSON.parse(localStorage.getItem(chiaveNote) ?? "{}");
      return Object.fromEntries(MESTIERI.filter(m => typeof salvate?.[m] === "string").map(m => [m, salvate[m]]));
    } catch { return {}; }
  }, [chiaveNote]);
  const [noteScritte, setNoteScritte] = useState<{ chiave: string; valori: Partial<Record<Mestiere, string>> } | null>(null);
  const noteLocale = { ...noteSalvate, ...locale?.finiture?.noteMestieri };
  const note = noteScritte?.chiave === chiaveNote && !(onNote && scrive) ? noteScritte.valori : noteLocale;
  const [materiali, setMateriali] = useState<Record<string, File[]>>({});
  const files = materiali[chiaveNote] ?? [];
  const [erroreFile, setErroreFile] = useState("");
  const aggiungiFile = (scelti: File[], foto: boolean) => {
    const nuovi = [...files];
    for (const f of scelti) {
      if (!f.size || !(foto ? /\.(png|jpe?g)$/i : /\.pdf$/i).test(f.name)) {
        setErroreFile(`${t("File non valido")} · ${f.name}`); return;
      }
      if (nuovi.some(x => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified)) continue;
      nuovi.push(f);
    }
    if (nuovi.filter(f => !/\.pdf$/i.test(f.name)).length > 4) {
      setErroreFile(`${t("Copertina")} · 4 JPG / PNG max`); return;
    }
    if (nuovi.reduce((somma, f) => somma + f.size, 0) > 40 * 1024 * 1024) {
      setErroreFile(`${t("Allegati")} · 40 MB max`); return;
    }
    setMateriali(prima => ({ ...prima, [chiaveNote]: nuovi }));
    setErroreFile("");
  };
  const [mestiereNote, setMestiereNote] = useState<Mestiere>("idraulico");
  const scriviNota = (testo: string, mestiere: Mestiere = mestiereNote) => {
    const nuove = { ...note, [mestiere]: testo };
    if (onNote && scrive && locale) {
      onNote(locale.id, { ...locale.finiture?.noteMestieri, [mestiere]: testo });
      return;
    }
    setNoteScritte({ chiave: chiaveNote, valori: nuove });
    if (solaLettura) return;
    try { localStorage.setItem(chiaveNote, JSON.stringify(nuove)); } catch { /* memoria piena o negata: le note restano per questa stampa */ }
  };

  // ── Cartiglio come le altre stampe della pianta ──
  const azienda = useQuery({
    queryKey: ["planimetria-cartiglio-azienda", effectiveCompany?.id],
    enabled: aperto && !!effectiveCompany?.id, staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("companies")
        .select("name, legal_address, legal_postal_code, legal_city, legal_province, vat_number, phone, email")
        .eq("id", effectiveCompany!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [insieme, setInsieme] = useState<"elettricista" | "muratore" | "nessuno">("elettricista");
  const [tutte, setTutte] = useState(false);
  const [stampa, setStampa] = useState(false);
  const esporta = async () => {
    if (!locale) return;
    setStampa(true);
    try {
      const logo = await caricaLogo(branding?.logo_url ?? null).catch((): null => null);
      const collegati = effectiveCompany?.id && planimetriaId
        ? await datiCartiglioDaCollegamenti(effectiveCompany.id, planimetriaId).catch(() => ({} as { committente?: string; cantiere?: string }))
        : {} as { committente?: string; cantiere?: string };
      const esito = await esportaSchedeMestiere({
        immagini: await Promise.all(files.filter(f => !/\.pdf$/i.test(f.name)).map(async file => ({ didascalia: file.name, dati: new Uint8Array(await file.arrayBuffer()) }))),
        allegati: await Promise.all(files.filter(f => /\.pdf$/i.test(f.name)).map(async file => ({ nome: file.name, dati: new Uint8Array(await file.arrayBuffer()) }))),
        locale, stato, note, pareti: tutte ? "tutte" : "attrezzate",
        accorpa: insieme === "nessuno" ? [] : [["idraulico", insieme]],
        cartiglio: {
          azienda: aziendaDelCartiglio(azienda.data ?? { name: effectiveCompany?.name ?? null }, branding ?? null, logo),
          cliente: collegati.committente || undefined, indirizzoCantiere: collegati.cantiere || undefined, oggetto: titolo, data: new Date(),
        },
      });
      scarica(`schede-${(locale.nome || "locale").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`, esito.dati);
      setErroreFile(esito.avvisi.join(" "));
      if (esito.avvisi.length) toast.warning(esito.avvisi.join(" "));
    } catch (e) {
      toast.error(messaggioErrore(e, t("Schede non create.")));
    } finally { setStampa(false); }
  };

  // ── Dal puntatore ai centimetri della parete ──
  const cmDaEvento = (e: { clientX: number; clientY: number }) => {
    const nodo = svg.current, m = nodo?.getScreenCTM();
    if (!nodo || !m || !disegno || !p) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return {
      u: Math.max(0, Math.min(p.parete.lunghezza, mezzo(q.x + disegno.minU))),
      z: Math.max(0, Math.min(p.parete.altezza, mezzo(disegno.maxZ - q.y))),
    };
  };
  const elementoModello = (id: string) => stato.elementi.find(e => e.id === id);
  const sposta = (id: string, campi: { u?: number; z?: number }) => {
    const e = elementoModello(id);
    if (!e || !p || !onSposta) return;
    onSposta(id, spostaSullaParete(e, p.parete, campi));
  };
  const prendi = (ev: EventoPuntatore<SVGElement>, id: string, u: number, z: number, soloU: boolean) => {
    if (!scrive || daAggiungere) return;
    ev.stopPropagation();
    (ev.currentTarget as SVGElement).setPointerCapture(ev.pointerId);
    setTrascina({ id, u, z, soloU });
  };
  const muovi = (ev: EventoPuntatore<SVGElement>) => {
    if (!trascina) return;
    const q = cmDaEvento(ev);
    if (q) setTrascina({ ...trascina, u: q.u, z: trascina.soloU ? trascina.z : q.z });
  };
  const lascia = (iniziale: { u: number; z: number }) => {
    if (!trascina) return;
    const campi = { ...(Math.abs(trascina.u - iniziale.u) > 0.2 ? { u: trascina.u } : {}), ...(!trascina.soloU && Math.abs(trascina.z - iniziale.z) > 0.2 ? { z: trascina.z } : {}) };
    if (Object.keys(campi).length) sposta(trascina.id, campi);
    setTrascina(null);
  };
  const aggiungi = (tipo: TipoPunto, u: number, z: number) => {
    if (!p || !locale || !onAggiungi) return;
    const el = elementoDaPunto({ parete: p.parete.lettera, tipo, distanzaCm: u, quotaCm: z, origine: "rilevata" }, prospetti.map(x => x.parete), locale.id, `punto-${Date.now().toString(36)}`);
    if (el) onAggiungi(el);
  };
  const toccaDisegno = (ev: EventoPuntatore<SVGSVGElement>) => {
    if (!daAggiungere) return;
    const q = cmDaEvento(ev);
    if (q) aggiungi(daAggiungere, q.u, q.z);
    setDaAggiungere(null);
  };

  if (!locale || !p || !disegno || !resa) {
    return (
      <Dialog open={aperto} onOpenChange={v => { if (!v) onChiudi(); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("Prospetti delle pareti")}</DialogTitle>
            <DialogDescription>{t("Disegna prima una stanza chiusa: i prospetti si ricavano dalle sue pareti.")}</DialogDescription></DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  const X = resa.X, Y = resa.Y, presa = Math.max(9, resa.larghezza / 34);
  const elementiVisti = p.elementi.filter(e => !e.diProfilo);
  const stimate = p.punti.some(x => x.uStimata || x.zStimata) || elementiVisti.some(e => e.quotaStimata) || p.altezzaStimata;

  return (
    <Dialog open={aperto} onOpenChange={v => { if (!v) onChiudi(); }}>
      <DialogContent className="flex h-[94dvh] max-w-[min(1180px,98vw)] flex-col gap-2 overflow-hidden p-3 sm:p-4">
        <DialogHeader className="space-y-0.5 pr-8 text-left">
          <DialogTitle className="text-base">{t("Prospetti delle pareti")} · {locale.nome || t("Locale")}</DialogTitle>
          <DialogDescription className="sr-only text-xs lg:not-sr-only">{t("Ogni parete vista da dentro. A è la parete della porta, le altre seguono in senso orario. Le distanze partono dallo spigolo sinistro.")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          {locali.length > 1 && (
            <Select value={locale.id} onValueChange={id => { setLocaleId(id); setErroreFile(""); setLettera("A"); setHRivNuova(""); setDaAggiungere(null); setTrascina(null); }}>
              <SelectTrigger className="h-10 w-44" aria-label={t("Locale")}><SelectValue /></SelectTrigger>
              <SelectContent>{locali.map(l => <SelectItem key={l.id} value={l.id}>{l.nome || t("Locale")}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <div className="flex min-w-0 max-w-full gap-1 overflow-x-auto lg:flex-wrap" role="tablist" aria-label={t("Parete")}>
            {prospetti.map(x => {
              const attiva = x.parete.lettera === p.parete.lettera, piena = x.punti.length + x.elementi.filter(e => !e.diProfilo).length + x.aperture.length > 0;
              return (
                <Button key={x.parete.lettera} role="tab" aria-selected={attiva} size="sm" variant={attiva ? "default" : "outline"}
                  className={`h-11 min-w-11 shrink-0 flex-col gap-0 px-2 leading-none ${x.parete.lunghezza < 30 ? "opacity-70" : ""}`}
                  title={`${t("Parete")} ${x.parete.lettera} · ${numero(x.parete.lunghezza)} cm`} aria-label={`${t("Parete")} ${x.parete.lettera}, ${numero(x.parete.lunghezza)} cm`}
                  onClick={() => { setLettera(x.parete.lettera); setDaAggiungere(null); }}>
                  <span className="font-semibold">{x.parete.lettera}{piena && <span className={`ml-1 inline-block h-1.5 w-1.5 rounded-full align-middle ${attiva ? "bg-background" : "bg-primary"}`} />}</span>
                  <span className="text-[10px] font-normal tabular-nums opacity-80">{numero(x.parete.lunghezza)}</span>
                </Button>
              );
            })}
          </div>
          <Select value={vistaMestiere} onValueChange={v => setVistaMestiere(v as Mestiere | "generale")}>
            <SelectTrigger className="h-10 w-40" aria-label={t("Vista del disegno")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="generale">{t("Vista generale")}</SelectItem>
              {MESTIERI.map(m => <SelectItem key={m} value={m}>{t(NOMI_MESTIERE[m])}</SelectItem>)}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground tabular-nums">
            {numero(p.parete.lunghezza)} × {numero(p.parete.altezza)} cm{p.parete.obliqua ? ` · ${t("obliqua")}` : ""}{p.altezzaRivestimento ? ` · ${t("rivestimento")} H ${numero(p.altezzaRivestimento)}` : ""}
          </span>
          {!p.altezzaRivestimento && onRivestimento && !solaLettura && (
            <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); const n = Number(hRivNuova.replace(",", ".")); if (n > 0 && n <= p.parete.altezza) { onRivestimento(locale.id, n); setHRivNuova(""); } else toast.error(`${t("Numero non valido")} (0 < H ≤ ${numero(p.parete.altezza)} cm)`); }}>
              <Input aria-label={t("Altezza del rivestimento (cm)")} placeholder={t("Rivestimento H cm")} inputMode="decimal" value={hRivNuova} onChange={e => setHRivNuova(e.target.value)} className="h-8 w-32 text-xs" />
              <Button type="submit" size="sm" variant="outline" className="h-8 text-xs" disabled={!hRivNuova.trim()}>{t("Imposta")}</Button>
            </form>
          )}
        </div>

        <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_21rem] lg:overflow-hidden">
          <div className="relative min-h-[46dvh] rounded-md border bg-white lg:min-h-0">
            <svg ref={svg} viewBox={`0 0 ${resa.larghezza.toFixed(2)} ${resa.altezza.toFixed(2)}`} preserveAspectRatio="xMidYMid meet"
              className={`absolute inset-0 h-full w-full touch-none select-none ${daAggiungere ? "cursor-crosshair" : ""}`}
              onPointerDown={toccaDisegno} role="img" aria-label={`${t("Parete")} ${p.parete.lettera}`}>
              <g dangerouslySetInnerHTML={{ __html: resa.interno }} />
              {scrive && !daAggiungere && elementiVisti.map(e => {
                const preso = trascina?.id === e.id, du = preso ? trascina.u - e.u : 0;
                return (
                  <rect key={e.id} x={X(e.u1 + du)} y={Y(e.z2)} width={e.u2 - e.u1} height={Math.max(e.z2 - e.z1, 4)}
                    fill={preso ? "#7c3aed" : "transparent"} fillOpacity={0.18} stroke={preso ? "#7c3aed" : "none"} strokeWidth={0.6}
                    className="cursor-ew-resize" onPointerDown={ev => prendi(ev, e.id, e.u, e.z1, true)} onPointerMove={muovi} onPointerUp={() => lascia({ u: e.u, z: e.z1 })} onPointerCancel={() => setTrascina(null)}>
                    <title>{e.nome}</title>
                  </rect>
                );
              })}
              {scrive && !daAggiungere && p.punti.filter(x => !x.dedottoDa).map(x => {
                const preso = trascina?.id === x.id, u = preso ? trascina.u : x.u, z = preso ? trascina.z : x.z, colore = COLORI_MESTIERE[mestiereDelPunto(x.tipo)];
                return (
                  <g key={x.id}>
                    {preso && <>
                      <line x1={X(u)} y1={Y(0)} x2={X(u)} y2={Y(z)} stroke={colore} strokeWidth={0.4} strokeDasharray="2 1.5" />
                      <line x1={X(0)} y1={Y(z)} x2={X(u)} y2={Y(z)} stroke={colore} strokeWidth={0.4} strokeDasharray="2 1.5" />
                      <circle cx={X(u)} cy={Y(z)} r={presa * 0.45} fill={colore} />
                      <text x={X(u)} y={Y(z) - presa} textAnchor="middle" fontSize={presa * 0.8} fontWeight={700} fill={colore} fontFamily="Helvetica, Arial, sans-serif">{numero(u)} · H {numero(z)}</text>
                    </>}
                    <circle cx={X(u)} cy={Y(z)} r={presa} fill={colore} fillOpacity={preso ? 0.15 : 0} stroke={preso ? colore : "none"} strokeWidth={0.4}
                      className="cursor-move" onPointerDown={ev => prendi(ev, x.id, x.u, x.z, false)} onPointerMove={muovi} onPointerUp={() => lascia({ u: x.u, z: x.z })} onPointerCancel={() => setTrascina(null)}>
                      <title>{x.nome}</title>
                    </circle>
                  </g>
                );
              })}
            </svg>
            {piantina && !daAggiungere && (
              <svg viewBox={`0 0 ${piantina.larghezza.toFixed(2)} ${piantina.altezza.toFixed(2)}`} aria-label={t("Pianta con le lettere delle pareti")} role="img"
                className="absolute right-1.5 top-1.5 hidden h-32 w-32 rounded border bg-white/90 shadow-sm sm:block lg:h-44 lg:w-44">
                <g className="pointer-events-none" dangerouslySetInnerHTML={{ __html: piantina.interno }} />
                {/* Tocca una parete nella pianta per aprirla. */}
                {prospetti.map(x => (
                  <line key={x.parete.lettera} x1={piantina.X(x.parete.a.x)} y1={piantina.Y(x.parete.a.y)} x2={piantina.X(x.parete.b.x)} y2={piantina.Y(x.parete.b.y)}
                    stroke="transparent" strokeWidth={Math.max(20, piantina.larghezza / 12)} className="cursor-pointer" data-parete={x.parete.lettera}
                    onClick={() => { setLettera(x.parete.lettera); setDaAggiungere(null); }}>
                    <title>{`${t("Parete")} ${x.parete.lettera} · ${numero(x.parete.lunghezza)} cm`}</title>
                  </line>
                ))}
              </svg>
            )}
            {daAggiungere && <p className="pointer-events-none absolute left-2 top-2 rounded bg-primary px-2 py-1 text-xs font-medium text-primary-foreground">{t("Tocca la parete nel punto giusto")} · {t(NOMI_PUNTO[daAggiungere])}</p>}
          </div>

          <div className="flex min-h-0 flex-col gap-2 lg:overflow-y-auto lg:pr-1">
            {scrive && onAggiungi && (
              <div className="flex flex-wrap gap-1" aria-label={t("Aggiungi un punto")}>
                {RAPIDI.map(tipo => (
                  <Button key={tipo} size="sm" variant={daAggiungere === tipo ? "default" : "outline"} className="h-9 gap-1.5 px-2 text-xs"
                    onClick={() => setDaAggiungere(daAggiungere === tipo ? null : tipo)}>
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-bold text-white" style={{ background: COLORI_MESTIERE[mestiereDelPunto(tipo)] }}>{siglaPunto(tipo)}</span>
                    {t(NOMI_PUNTO[tipo])}
                  </Button>
                ))}
              </div>
            )}

            {scrive && onAggiungi && effectiveCompany?.id && locale && (
              <LeggiFotoProspetto companyId={effectiveCompany.id} parete={p.parete} localeId={locale.id} esistenti={stato.elementi}
                rivestimentoInPianta={locale.finiture?.rivestimento?.altezza} onAggiungi={onAggiungi} onAggiungiGruppo={onAggiungiGruppo}
                onNoteFiniture={righe => {
                  // Si aggiungono in coda, senza ripetere le righe già scritte.
                  const prima = note.piastrellista?.trim() ?? "", gia = new Set(prima.split("\n").map(r => r.trim()));
                  const nuove = righe.filter(r => !gia.has(r));
                  if (nuove.length) scriviNota([prima, ...nuove].filter(Boolean).join("\n"), "piastrellista");
                  setMestiereNote("piastrellista");
                }}
                onUsaRivestimento={onRivestimento ? a => {
                  if (a <= 0 || a > locale.altezza) { toast.error(`${t("Numero non valido")} (0 < H ≤ ${numero(locale.altezza)} cm)`); return; }
                  onRivestimento(locale.id, a, "da_documento");
                } : undefined}
                pareti={prospetti.map(x => x.parete)} onScegliParete={l => { setLettera(l); setDaAggiungere(null); }} />
            )}

            {p.punti.length > 0 && (
              <section>
                <div className="mb-1 grid grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_2.25rem] items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span>{t("Punti impianto")}</span><span className="text-right">{t("da sx")}</span><span className="text-right">H</span><span />
                </div>
                <ul className="space-y-1">
                  {p.punti.map(x => {
                    const colore = COLORI_MESTIERE[mestiereDelPunto(x.tipo)], esplicito = !x.dedottoDa;
                    return (
                      <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_2.25rem] items-center gap-1">
                        <span className="flex min-w-0 items-center gap-1.5 text-sm">
                          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border px-0.5 text-[10px] font-bold"
                            style={esplicito ? { background: colore, borderColor: colore, color: "#fff" } : { borderColor: colore, color: colore, borderStyle: "dashed" }}>{siglaPunto(x.tipo)}</span>
                          <span className="truncate">{t(NOMI_PUNTO[x.tipo])}{x.servizio && !NOMI_PUNTO[x.tipo].toLowerCase().includes(x.servizio.toLowerCase()) ? ` ${x.servizio}` : ""}</span>
                        </span>
                        {esplicito ? <>
                          <CampoCm massimo={p.parete.lunghezza} etichetta={`${t(NOMI_PUNTO[x.tipo])}: ${t("da sx")}`} valore={x.u} stimato={x.uStimata} disabled={!scrive} onConferma={u => sposta(x.id, { u })} />
                          <CampoCm massimo={p.parete.altezza} etichetta={`${t(NOMI_PUNTO[x.tipo])}: H`} valore={x.z} stimato={x.zStimata} disabled={!scrive} onConferma={z => sposta(x.id, { z })} />
                          {scrive && onElimina ? <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={t("Togli il punto")} onClick={() => onElimina(x.id)}><Trash2 className="h-4 w-4" /></Button> : <span />}
                        </> : <>
                          <span className="pr-2 text-right text-sm tabular-nums text-muted-foreground">~{numero(x.u)}</span>
                          <span className="pr-2 text-right text-sm tabular-nums text-muted-foreground">~{numero(x.z)}</span>
                          {scrive && onAggiungi ? <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={t("Fissa il punto per correggerlo")} title={t("Fissa il punto per correggerlo")} onClick={() => aggiungi(x.tipo, x.u, x.z)}><Pin className="h-4 w-4" /></Button> : <span />}
                        </>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {elementiVisti.length > 0 && (
              <section>
                <div className="mb-1 grid grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_2.25rem] items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <span>{t("Elementi")}</span><span className="text-right">{t("asse da sx")}</span><span className="text-right">{t("base H")}</span><span />
                </div>
                <ul className="space-y-1">
                  {elementiVisti.map(e => (
                    <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_4.25rem_4.25rem_2.25rem] items-center gap-1">
                      <span className="truncate text-sm">{e.nome} <span className="text-xs text-muted-foreground tabular-nums">{numero(e.u2 - e.u1)}×{numero(e.z2 - e.z1)}</span></span>
                      <CampoCm massimo={p.parete.lunghezza} etichetta={`${e.nome}: ${t("asse da sx")}`} valore={e.u} stimato={e.posizioneStimata} disabled={!scrive} onConferma={u => sposta(e.id, { u })} />
                      <CampoCm massimo={p.parete.altezza} etichetta={`${e.nome}: ${t("base H")}`} valore={e.z1} stimato={e.quotaStimata} disabled={!scrive} onConferma={z => sposta(e.id, { z })} />
                      <span />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {p.punti.length + elementiVisti.length === 0 && <p className="text-sm text-muted-foreground">{t("Su questa parete non c'è ancora niente.")}</p>}
            {stimate && <p className="text-xs text-muted-foreground">{t("Tratteggiato e con la tilde: misura stimata con un'altezza standard, da verificare in cantiere. Scrivila o trascina il punto per confermarla.")}</p>}

            <section className="mt-auto space-y-1.5 border-t pt-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("Note per")}</span>
                <Select value={mestiereNote} onValueChange={v => setMestiereNote(v as Mestiere)}>
                  <SelectTrigger className="h-9 flex-1" aria-label={t("Mestiere")}><SelectValue /></SelectTrigger>
                  <SelectContent>{MESTIERI.map(m => <SelectItem key={m} value={m}>{t(NOMI_MESTIERE[m])}{note[m]?.trim() ? " •" : ""}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <Textarea rows={2} value={note[mestiereNote] ?? ""} onChange={e => scriviNota(e.target.value)} className="min-h-[3.25rem] text-sm"
                placeholder={t("Finisce nel riquadro note delle sue schede")} aria-label={`${t("Note per")} ${t(NOMI_MESTIERE[mestiereNote])}`} />
              <div className="flex items-center gap-2 text-xs">
                {t("Raggruppa")}
                <Select value={insieme} onValueChange={v => setInsieme(v as typeof insieme)}>
                  <SelectTrigger aria-label={t("Raggruppa")} className="h-9 min-w-0 flex-1 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nessuno">{t("Nessuno")}</SelectItem>
                    <SelectItem value="elettricista">{t("Idraulico")} + {t("Elettricista")}</SelectItem>
                    <SelectItem value="muratore">{t("Idraulico")} + {t("Muratore")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="flex items-center gap-2 text-xs"><Switch checked={tutte} onCheckedChange={setTutte} />{t("Tutte le pareti")}</label>
              <label className="block text-xs">{t("Copertina")} · 4 JPG / PNG max
                <input type="file" accept="image/jpeg,image/png" multiple disabled={stampa}
                  className="block w-full text-xs" onChange={ev => { aggiungiFile(Array.from(ev.target.files ?? []), true); ev.target.value = ""; }} />
              </label>
              <label className="block text-xs">{t("Allegati")} PDF
                <input key={chiaveNote} type="file" accept="application/pdf,.pdf" multiple disabled={stampa}
                  className="block w-full text-xs" onChange={ev => { aggiungiFile(Array.from(ev.target.files ?? []), false); ev.target.value = ""; }} />
              </label>
              {erroreFile && <p role="alert" className="text-xs text-destructive">{erroreFile}</p>}
              {files.map((file, i) => <div key={i} className="flex gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <button type="button" disabled={stampa} className="underline" onClick={() => { setMateriali(prima => ({ ...prima, [chiaveNote]: files.filter((_, n) => n !== i) })); setErroreFile(""); }}>{t("Rimuovi")}</button>
              </div>)}
            </section>
          </div>
        </div>
        <div className="shrink-0 self-stretch lg:self-end lg:min-w-80">
          <Button size="sm" className="h-10 w-full" onClick={() => void esporta()} disabled={stampa}>
            {stampa ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}{t("Schede per mestiere (PDF)")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

