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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { DettagliVoce } from "@/lib/computo/vociDettagli";
import {
  applicaProposte, proposteComputo, quantitaVenutaDalPasso2,
  type AvvisoMisure, type Grandezza, type MisurePasso2, type VoceDaMisurare,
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
  const firma = proposte.map((p) => `${p.id}:${p.proposta.valore}`).join("|");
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

  const applica = () => {
    onCambia(applicaProposte(voci, scelte));
    toast.success(t("Quantità scritte su {n} voci: puoi correggerle riga per riga.", { n: scelte.length }));
    setAperto(false);
  };

  return (
    <>
      {avvisi.map((a) => <p key={a} className="flex items-start gap-1.5 text-[11px] text-slate-500"><Ruler className="mt-0.5 h-3 w-3 shrink-0" />{testoAvviso[a]}</p>)}
      {proposte.length > 0 && rimandate !== firma && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-950">
          <Ruler className="h-4 w-4 shrink-0 text-emerald-700" />
          <span className="min-w-0 flex-1 basis-48">
            {cambiate === proposte.length
              ? t("Le misure del passo 2 sono cambiate: voci da aggiornare {n}.", { n: proposte.length })
              : proposte.length === 1 ? t("1 voce può prendere la misura dal passo 2.") : t("{n} voci possono prendere le misure dal passo 2.", { n: proposte.length })}
          </span>
          <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setRimandate(firma)}>{t("Non ora")}</Button>
          <Button type="button" size="sm" variant="outline" className="h-8 bg-white px-2.5 text-xs" onClick={() => { setEscluse(new Set()); setAperto(true); }}>{t("Rivedi")}</Button>
        </div>
      )}
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Misure dal passo 2")}</DialogTitle>
            <DialogDescription>{t("Togli la spunta alle voci da lasciare come sono.")}</DialogDescription>
          </DialogHeader>
          <ul className="divide-y rounded-lg border">
            {proposte.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/50">
                  <Checkbox className="mt-0.5" checked={!escluse.has(p.id)} onCheckedChange={(si) => setEscluse((prima) => { const dopo = new Set(prima); if (si) dopo.delete(p.id); else dopo.add(p.id); return dopo; })} />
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
          </ul>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setAperto(false)}>{t("Annulla")}</Button>
            <Button type="button" disabled={!scelte.length} onClick={applica}>{t("Scrivi le quantità")}</Button>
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
    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-950">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t("Nel computo mancano ancora")}</span>
        <Button type="button" size="icon" variant="ghost" className="h-6 w-6" aria-label={t("Nascondi")} title={t("Nascondi")} onClick={() => setNascoste(true)}><X className="h-3.5 w-3.5" /></Button>
      </div>
      {motivi.map((m) => (
        <div key={m} className="flex flex-wrap items-center gap-1.5">
          <span className="text-amber-800">{nomi[m]}:</span>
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
