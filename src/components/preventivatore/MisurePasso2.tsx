/**
 * Le misure del passo 2 dentro il computo degli otto preventivatori edili (calcoli in `lib/preventivatore/misurePasso2`):
 *  - il selettore del listino legge da qui la quantità da cui partire;
 *  - la riga dice quando la sua quantità viene dal passo 2;
 *  - una riga in alto propone le quantità alle voci già scritte: elenco vecchio → nuovo, e si conferma;
 *  - gli avvisi (amianto, bagno accessibile, lavoro in quota) diventano voci con un tocco.
 * Niente di tutto questo scrive da solo.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { ArrowRight, Plus, Ruler, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { DettagliVoce } from "@/lib/computo/vociDettagli";
import {
  applicaDivisione, applicaNote, applicaProposte, divisioniComputo, noteACorpo, proposteComputo, quantitaVenutaDalPasso2,
  type AvvisoMisure, type Divisione, type Grandezza, type MisurePasso2, type VoceDaMisurare,
} from "@/lib/preventivatore/misurePasso2";
import { nelListino, vociConsigliate, voceDaConsiglio, type VoceDiListino } from "@/lib/preventivatore/vociConsigliate";

type Voce = VoceDaMisurare & DettagliVoce & { id: string; quantita?: number | null };

const Contesto = createContext<{ misure: MisurePasso2; voci: readonly Voce[] } | null>(null);

export function MisurePasso2Provider({ misure, voci, children }: { misure: MisurePasso2; voci: readonly Voce[]; children: ReactNode }) {
  const valore = useMemo(() => ({ misure, voci }), [misure, voci]);
  return <Contesto.Provider value={valore}>{children}</Contesto.Provider>;
}

/** Null fuori dagli otto preventivatori edili (o nella revisione dell'AI): lì non cambia niente. */
// eslint-disable-next-line react-refresh/only-export-components
export const useMisurePasso2 = () => useContext(Contesto);

const UNITA: Record<string, string> = { mq: " m²", ml: " m", cad: "" };
const quantita = (n: number, unita: string | null | undefined) => `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 })}${UNITA[unita ?? ""] ?? ""}`;

// eslint-disable-next-line react-refresh/only-export-components
export function useNomeGrandezza() {
  const t = useT();
  const nomi: Record<Grandezza, string> = {
    pavimento: t("pavimento"), rivestimento: t("rivestimento"), soffitti: t("soffitti"), pareti: t("pareti"), tinteggiature: t("pareti e soffitti"),
    falda: t("falda del tetto"), gronde: t("gronde"), pluviali: t("pluviali"), punti: t("punti luce e presa"), unita_interne: t("unità interne"),
    terminali: t("terminali"), specchio_acqua: t("specchio d'acqua"),
  };
  return (g: Grandezza) => nomi[g];
}

/** Sotto la voce: la quantità viene dal passo 2. Sparisce appena la si cambia a mano. */
export function NotaMisuraPasso2({ voce }: { voce: Voce }) {
  const t = useT();
  const contesto = useMisurePasso2();
  const q = contesto && quantitaVenutaDalPasso2(voce);
  if (!q) return null;
  return <span className="block text-[10px] leading-4 text-emerald-700">{t("dal passo 2: {quantita}", { quantita: quantita(q, voce.unita_misura) })}</span>;
}

const numero = (testo: string | undefined) => { const n = Number((testo ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
const sommaParti = (d: Divisione, parti: Record<string, string>) => Math.round(d.voci.reduce((n, v) => n + numero(parti[v.id]), 0) * 100) / 100;

/** 48 punti, tre voci: quanti in ognuna lo scrive chi compila. */
function DividiTraVoci({ divisione: d, parti, onParte }: { divisione: Divisione; parti: Record<string, string>; onParte: (id: string, testo: string) => void }) {
  const t = useT();
  const nome = useNomeGrandezza();
  const assegnati = sommaParti(d, parti);
  const resto = Math.round((d.disponibile - assegnati) * 100) / 100;
  return (
    <section className="rounded-lg border">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-b bg-muted/30 px-3 py-2 text-sm">
        <span className="font-medium">{t("Dal passo 2: {n} {cosa} da dividere tra le voci", { n: quantita(d.totale, "cad"), cosa: nome(d.grandezza) })}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{t("Assegnati {a} di {n}", { a: quantita(assegnati, "cad"), n: quantita(d.disponibile, "cad") })}</span>
      </p>
      <ul className="divide-y">
        {d.voci.map((v) => (
          <li key={v.id} className="flex items-center gap-3 px-3 py-2">
            <span className="line-clamp-2 min-w-0 flex-1 text-sm">{v.descrizione}</span>
            {resto > 0 && !numero(parti[v.id]) && (
              <Button type="button" size="sm" variant="ghost" className="h-9 shrink-0 px-2 text-xs" onClick={() => onParte(v.id, String(resto).replace(".", ","))}>{t("Metti qui il resto ({n})", { n: quantita(resto, "cad") })}</Button>
            )}
            <Input inputMode="decimal" className="h-9 w-20 shrink-0 text-right tabular-nums" aria-label={t("Quantità: {voce}", { voce: v.descrizione })}
              value={parti[v.id] ?? ""} onChange={(e) => onParte(v.id, e.target.value.replace(/[^\d.,]/g, ""))} />
          </li>
        ))}
      </ul>
      {resto < 0 && <p role="alert" className="border-t px-3 py-2 text-xs text-red-700">{t("Hai assegnato più del totale del passo 2.")}</p>}
    </section>
  );
}

/** «3 voci possono prendere le misure dal passo 2»: elenco, vecchio → nuovo, conferma. */
export function MisureNelComputo<V extends Voce>({ voci, onCambia }: { voci: V[]; onCambia: (voci: V[]) => void }) {
  const t = useT();
  const nome = useNomeGrandezza();
  const misure = useMisurePasso2()?.misure;
  const [aperto, setAperto] = useState(false);
  const [escluse, setEscluse] = useState<ReadonlySet<string>>(() => new Set());
  // «Non ora» vale per queste proposte: se le misure o le voci cambiano, si richiede.
  const [rimandate, setRimandate] = useState("");
  const proposte = useMemo(() => (misure ? proposteComputo(voci, misure) : []), [voci, misure]);
  const note = useMemo(() => (misure ? noteACorpo(voci, misure) : []), [voci, misure]);
  const divisioni = useMemo(() => (misure ? divisioniComputo(voci, misure) : []), [voci, misure]);
  const [parti, setParti] = useState<Record<string, string>>({});
  const firma = [
    ...proposte.map((p) => `${p.id}:${p.proposta.valore}`), ...note.map((n) => `${n.id}:${n.dopo}`),
    ...divisioni.map((d) => `${d.grandezza}:${d.disponibile}:${d.voci.map((v) => v.id).join(",")}`),
  ].join("|");
  const singole = proposte.length + note.length;
  const noteScelte = note.filter((n) => !escluse.has(n.id));
  const divise = divisioni.map((d) => ({ d, somma: sommaParti(d, parti) }));
  const troppo = divise.some(({ d, somma }) => somma > d.disponibile);
  const scelte = proposte.filter((p) => !escluse.has(p.id));
  const cambiate = proposte.filter((p) => p.motivo === "cambiata").length;

  const testoAvviso: Record<AvvisoMisure, string> = {
    piu_bagni: t("Al passo 2 ci sono più bagni: non si sa se le misure sono di uno o di tutti, quindi le quantità si scrivono a mano."),
    ristrutturazione_parziale: t("La ristrutturazione è parziale: la superficie del passo 2 non dice quanta se ne rifà, quindi le quantità si scrivono a mano."),
    tetto_parziale: t("L'intervento sul tetto è parziale: le misure del passo 2 non dicono quanto se ne rifà, quindi le quantità si scrivono a mano."),
    falda_discordante: t("Al passo 2 la superficie della copertura e la falda calcolata non coincidono: correggi una delle due per usarla qui."),
  };
  const aspettano = voci.some((v) => v.unita_misura === "mq" && (!v.quantita || v.quantita === 1));
  const avvisi = aspettano ? misure?.avvisi ?? [] : [];

  const cambiaSpunta = (id: string, si: boolean) => setEscluse((prima) => { const dopo = new Set(prima); if (si) dopo.delete(id); else dopo.add(id); return dopo; });
  const apri = () => {
    setEscluse(new Set());
    // Le parti già decise prima si ritrovano; l'1 con cui nasce una voce non è una scelta.
    setParti(Object.fromEntries(divisioni.flatMap((d) => d.voci.flatMap((v) => (v.prima && v.prima !== 1 ? [[v.id, String(v.prima).replace(".", ",")]] : [])))));
    setAperto(true);
  };

  const applica = () => {
    const inParti = Object.fromEntries(Object.entries(parti).map(([id, testo]) => [id, numero(testo)]));
    const dopo = divisioni.reduce((v, d) => applicaDivisione(v, d, inParti), applicaNote(applicaProposte(voci, scelte), noteScelte));
    const n = dopo.filter((v, i) => v !== voci[i]).length;
    onCambia(dopo);
    toast.success(noteScelte.length ? t("{n} voci aggiornate: puoi correggerle riga per riga.", { n }) : t("Quantità scritte su {n} voci: puoi correggerle riga per riga.", { n }));
    setAperto(false);
  };

  return (
    <>
      {avvisi.map((a) => <p key={a} className="flex items-start gap-1.5 text-[11px] text-slate-500"><Ruler className="mt-0.5 h-3 w-3 shrink-0" />{testoAvviso[a]}</p>)}
      {(singole > 0 || divisioni.length > 0) && rimandate !== firma && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950">
          <Ruler className="h-4 w-4 shrink-0 text-emerald-700" />
          <span className="min-w-0 flex-1 basis-48">
            {!singole
              ? divisioni.map((d) => t("Dal passo 2: {n} {cosa} da dividere tra le voci", { n: quantita(d.totale, "cad"), cosa: nome(d.grandezza) })).join(" · ")
              : cambiate === singole
              ? t("Le misure del passo 2 sono cambiate: voci da aggiornare {n}.", { n: singole })
              : singole === 1 ? t("1 voce può prendere la misura dal passo 2.") : t("{n} voci possono prendere le misure dal passo 2.", { n: singole })}
          </span>
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setRimandate(firma)}>{t("Non ora")}</Button>
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-2.5 text-xs" onClick={apri}>{t("Rivedi")}</Button>
        </div>
      )}
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Misure dal passo 2")}</DialogTitle>
            <DialogDescription>{singole ? t("Togli la spunta alle voci da lasciare come sono.") : t("Le voci lasciate vuote restano come sono.")}</DialogDescription>
          </DialogHeader>
          {singole > 0 && <ul className="divide-y rounded-lg border">
            {proposte.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50">
                  <Checkbox className="mt-0.5" checked={!escluse.has(p.id)} onCheckedChange={(si) => cambiaSpunta(p.id, !!si)} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm">{p.descrizione}</span>
                    <span className="block text-[11px] text-muted-foreground">{nome(p.proposta.grandezza)}{p.proposta.stima ? ` · ${t("stima")}` : ""}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-sm tabular-nums">
                    <span className="text-muted-foreground">{p.prima == null ? "—" : quantita(p.prima, p.proposta.unita)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <strong>{quantita(p.proposta.valore, p.proposta.unita)}</strong>
                  </span>
                </label>
              </li>
            ))}
            {note.map((n) => (
              <li key={n.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50">
                  <Checkbox className="mt-0.5" checked={!escluse.has(n.id)} onCheckedChange={(si) => cambiaSpunta(n.id, !!si)} />
                  <span className="min-w-0 flex-1">
                    <span className="text-sm">{n.dopo}</span>
                    <span className="block text-[11px] text-muted-foreground">{t("A corpo: il prezzo non cambia, la misura va nella descrizione.")}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>}
          {divisioni.map((d) => <DividiTraVoci key={d.grandezza} divisione={d} parti={parti} onParte={(id, testo) => setParti((prima) => ({ ...prima, [id]: testo }))} />)}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button type="button" disabled={troppo || (!scelte.length && !noteScelte.length && !divise.some(({ somma }) => somma > 0))} onClick={applica}>{t("Scrivi le quantità")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Gli avvisi del passo 2 come voci da aggiungere: dal listino col suo prezzo, altrimenti libere e senza prezzo. */
export function VociConsigliatePasso2<V extends Voce, P>({ dati, voci, listino, crea, onCambia }: {
  dati: { amianto?: boolean | null; accessibile?: boolean | null };
  voci: V[];
  /** Undefined finché il listino non è arrivato: prima non si sa se la voce c'è. */
  listino: readonly VoceDiListino[] | undefined;
  /** La riga del computo del modulo, dalla voce scelta. */
  crea: (scelta: P, capitolo: string, ordine: number) => V;
  onCambia: (voci: V[]) => void;
}) {
  const t = useT();
  const misure = useMisurePasso2()?.misure;
  const [nascoste, setNascoste] = useState(false);
  if (!misure || !listino || nascoste) return null;
  const consigli = vociConsigliate(misure.modulo, dati, voci);
  if (!consigli.length) return null;
  const nomi: Record<string, string> = {
    "Bonifica amianto": t("Bonifica amianto"), "Smaltimento amianto": t("Smaltimento amianto"), "Ponteggio": t("Ponteggio"), "Linea vita": t("Linea vita"),
    "Maniglioni": t("Maniglioni"), "Piatto doccia a filo pavimento": t("Piatto doccia a filo pavimento"), "Sanitari accessibili": t("Sanitari accessibili"),
    "C'è amianto": t("C'è amianto"), "Lavoro in quota": t("Lavoro in quota"), "Bagno accessibile": t("Bagno accessibile"),
  };
  const motivi = [...new Set(consigli.map((c) => c.perche))];
  return (
    <div className="space-y-1.5 rounded-lg border border-orange-200 bg-orange-50/60 px-3 py-2 text-xs text-orange-950">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t("Nel computo mancano ancora")}</span>
        <Button type="button" size="icon" variant="ghost" className="h-6 w-6" aria-label={t("Nascondi")} title={t("Nascondi")} onClick={() => setNascoste(true)}><X className="h-3.5 w-3.5" /></Button>
      </div>
      {motivi.map((m) => (
        <div key={m} className="flex flex-wrap items-center gap-1.5">
          <span className="text-orange-800">{nomi[m]}:</span>
          {consigli.filter((c) => c.perche === m).map((c) => {
            const l = nelListino(c, listino);
            return (
              <Button key={c.id} type="button" size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal bg-white px-2 py-1 text-left text-xs" title={l?.descrizione}
                onClick={() => {
                  const scelta = voceDaConsiglio(c, listino, misure, voci);
                  onCambia([...voci, crea(scelta as unknown as P, scelta.capitolo_nome, voci.length)]);
                }}>
                <Plus className="mr-1 h-3.5 w-3.5 shrink-0" />{nomi[c.nome]}
                <span className="ml-1.5 font-normal text-muted-foreground">{l ? `${t("dal listino")} · ${formatCurrency(l.prezzo_unitario)}` : t("senza prezzo")}</span>
              </Button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
