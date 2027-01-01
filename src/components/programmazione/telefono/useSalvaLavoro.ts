/**
 * Salvare un lavoro programmato dal telefono, su un giorno o su più giorni, e poterci ripensare.
 * Un giorno solo passa dalla bozza della giornata: se la rete manca resta sul telefono e parte da sé. Più giorni si scrivono
 * tutti insieme sul server, o nessuno (`salvaAltriGiorni`), come fanno già «Ripeti» e «Copia la settimana».
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import type { useBozzaGiornata } from "@/hooks/useProgrammazioneGiornata";
import type { useCopiaConEsclusi } from "@/components/programmazione/ChiRestaFuori";
import { giornoBreve, senzaCollegamento, stessiInterventi, type Giornata, type Intervento } from "@/lib/programmazione/giornata";
import { riprovabile } from "@/lib/programmazione/errori";
import { giaInProgramma, impegniContemporanei, mettiLavoro } from "@/lib/programmazione/telefono";
import { titoloLavoro } from "./titoloLavoro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

type Dati = Pick<ReturnType<typeof useBozzaGiornata>, "giornata" | "annulla" | "leggiGiorno" | "salvaAltriGiorni" | "verificaAltriGiorni" | "salvataggio" | "erroreSalvataggio" | "server" | "nelDatabase" | "ricarica">;
/** Il tempo per ripensarci: sul telefono, con i guanti, quattro secondi non bastano. */
const TEMPO_ANNULLA = 10_000;
const TEMPO_RILETTURA = 12_000;

/** Un lavoro mandato al database e non ancora confermato: finché non risponde non si dice «programmato». */
interface InCorso {
  giorno: string; nuovo: Intervento; sposta: string[]; pubblica: boolean; avviso: string | number;
  /** La giornata com'era prima di aggiungerlo. */
  base: Giornata;
  /** Prima non c'era niente in sospeso: se un collega ha scritto intanto, basta rimettere questo lavoro sopra la sua versione. */
  unibile: boolean;
  partito: boolean; inAttesa?: boolean; unisco?: boolean;
  /** La versione del collega che si sta aspettando a schermo. */
  aspetta?: number; scadenza?: ReturnType<typeof setTimeout>;
}

export function useSalvaLavoro({ dati, giorno, cambia, copia }: {
  dati: Dati;
  giorno: string;
  cambia: (f: (g: Giornata) => Giornata) => void;
  copia: ReturnType<typeof useCopiaConEsclusi>["copia"];
}) {
  const t = useT();
  // «Annulla» arriva dopo, quando la pagina è già un'altra: deve usare le letture di allora, non di quando si è salvato.
  const adesso = useRef({ dati, giorno });
  useLayoutEffect(() => { adesso.current = { dati, giorno }; });

  const annullaGiorni = useCallback(async (prima: Record<string, Giornata>, scritte: Giornata[]) => {
    const d = adesso.current.dati;
    try {
      const versioni: Record<string, number> = {};
      for (const g of scritte) {
        const { versione = 0, ...ora } = (await d.leggiGiorno(g.giorno)) ?? { giorno: g.giorno, interventi: [] };
        if (!stessiInterventi(ora.interventi, g.interventi)) throw new Error(t("Intanto {giorno} è stato cambiato: correggilo da lì.", { giorno: giornoBreve(g.giorno) }));
        versioni[g.giorno] = versione;
      }
      await d.salvaAltriGiorni(scritte.map((g) => prima[g.giorno]), { versioni });
      toast.success(t("Annullato: è tutto come prima."));
    } catch (e) { toast.error(t("Non riesco ad annullare"), { description: messaggioErrore(e) }); }
  }, [t]);

  /** Dice cos'è successo, con «Annulla» accanto. Vale per l'ultima modifica della giornata aperta. */
  const avvisa = useCallback((testo: string, description?: string, annulla?: () => void, id?: string | number) => {
    const del = adesso.current.giorno;
    toast.success(testo, { id, description, duration: TEMPO_ANNULLA, action: { label: t("Annulla"), onClick: annulla ?? (() => {
      if (adesso.current.giorno !== del) { toast.info(t("Torna a {giorno} per annullare.", { giorno: giornoBreve(del) })); return; }
      adesso.current.dati.annulla();
    }) } });
  }, [t]);

  // ── La conferma vera ─────────────────────────────────────────────────────
  const inCorso = useRef<InCorso | null>(null);
  /** «Pubblica» della pagina, con i suoi controlli. */
  const pubblica = useRef<() => void>(() => {});
  const chiudi = (p: InCorso) => { clearTimeout(p.scadenza); inCorso.current = null; };
  const nonSalvato = (p: InCorso) => { chiudi(p); toast.error(t("Non salvato: qualcuno ha appena cambiato questa giornata"), { id: p.avviso, duration: TEMPO_ANNULLA, description: t("In alto scegli quale versione tenere.") }); };
  /** Un collega ha scritto per primo. Se non ha toccato questo cantiere né queste persone si tengono tutti e due i lavori. */
  const unisci = async (p: InCorso) => {
    p.unisco = true; p.partito = false;
    try {
      const sua = await dati.leggiGiorno(p.giorno);
      if (inCorso.current !== p) return;
      const com = (g: Giornata) => { const i = giaInProgramma(g, p.nuovo); return i ? JSON.stringify([i.id, i.inizio, i.fine, i.persone, i.mezzi, i.note]) : null; };
      const occupati = !!sua && [...p.nuovo.persone.filter((id) => !p.sposta.includes(id)).flatMap((id) => impegniContemporanei(sua, p.nuovo, id))].length > 0;
      if (!sua?.versione || com(sua) !== com(p.base) || occupati) { nonSalvato(p); return; }
      p.aspetta = sua.versione;
      p.scadenza = setTimeout(() => { if (inCorso.current === p) { chiudi(p); toast.error(t("Non salvato"), { id: p.avviso, description: t("La giornata è cambiata mentre salvavi. Programma di nuovo il lavoro.") }); } }, TEMPO_RILETTURA);
      await dati.ricarica();
    } catch { if (inCorso.current === p) nonSalvato(p); }
  };
  // Senza elenco di dipendenze: guarda ogni passaggio dello stato, e quando non c'è niente in corso esce subito.
  useEffect(() => {
    const p = inCorso.current;
    if (!p) return;
    if (p.giorno !== giorno) { chiudi(p); toast.dismiss(p.avviso); return; }
    const stato = dati.salvataggio;
    if (p.aspetta !== undefined) {
      if (stato !== "salvato" || (dati.server?.versione ?? 0) < p.aspetta || !dati.giornata) return;
      clearTimeout(p.scadenza);
      Object.assign(p, { aspetta: undefined, base: dati.giornata, partito: false });
      cambia((g) => mettiLavoro(g, p.nuovo, p.sposta).giornata);
      return;
    }
    if (dati.giornata === p.base) return;
    if (stato === "in_corso") p.partito = true;
    else if (stato === "conflitto") { if (p.unisco) { if (p.partito) nonSalvato(p); } else if (p.unibile) void unisci(p); else nonSalvato(p); }
    else if (stato === "errore") {
      if (dati.erroreSalvataggio && !riprovabile(dati.erroreSalvataggio)) { chiudi(p); toast.error(t("Non salvato"), { id: p.avviso, duration: TEMPO_ANNULLA, description: messaggioErrore(dati.erroreSalvataggio) }); }
      else if (!p.inAttesa) {
        // Quando la rete torna può essere cambiato tutto: si salva da sé, ma pubblicare lo decide di nuovo la persona.
        p.inAttesa = true; p.pubblica = false;
        toast.warning(t("In attesa: il lavoro è su questo telefono"), { id: p.avviso, duration: TEMPO_ANNULLA, description: t("Parte da solo appena c'è linea. Per ora gli altri non lo vedono.") });
      }
    } else if (p.partito) {
      chiudi(p);
      if (p.pubblica) { toast.dismiss(p.avviso); setTimeout(() => pubblica.current(), 0); return; }
      avvisa(t("Lavoro salvato"), `${titoloLavoro(p.nuovo.titolo, p.nuovo.codice)} · ${giornoBreve(giorno)}. ${t("Gli operai lo vedono quando pubblichi.")}`, undefined, p.avviso);
    }
  });
  useEffect(() => () => { clearTimeout(inCorso.current?.scadenza); }, []);

  /** Il codice della scheda nella giornata aperta, o null se si è rinunciato. Se non riesce lancia, e non è stato scritto niente. */
  const salva = async (nuovo: Intervento, sposta: string[], giorni: string[], poiPubblica = false): Promise<string | null> => {
    const altri = giorni.filter((g) => g !== giorno);
    const aperta = dati.giornata;
    if (!aperta) throw new Error(t("La giornata non è ancora stata letta. Riprova tra un attimo."));
    if (!altri.length) {
      const messo = mettiLavoro(aperta, nuovo, sposta);
      const prima = inCorso.current;
      if (prima) { chiudi(prima); toast.dismiss(prima.avviso); }
      if (dati.nelDatabase) inCorso.current = { giorno, nuovo, sposta, pubblica: poiPubblica, base: aperta, unibile: dati.salvataggio === "salvato", partito: false, avviso: toast.loading(t("Salvo il lavoro…")) };
      cambia((g) => g === aperta ? messo.giornata : mettiLavoro(g, nuovo, sposta).giornata);
      if (!dati.nelDatabase) avvisa(t("Lavoro programmato"), [titoloLavoro(nuovo.titolo, nuovo.codice), giornoBreve(giorno)].join(" · "));
      return messo.id;
    }
    // Manda prima quello che è ancora solo sul telefono, così le versioni lette dopo sono quelle vere.
    await dati.verificaAltriGiorni([aperta]);
    const prima: Record<string, Giornata> = {}, versioni: Record<string, number> = {};
    const giornate: Giornata[] = [];
    let id: string | null = null;
    for (const g of [...giorni].sort()) {
      const letta = await dati.leggiGiorno(g);
      const { versione = 0, ...sola } = letta ?? { giorno: g, interventi: [], parziale: true };
      const base: Giornata = g === giorno && (!letta || sola.parziale) ? aperta : sola;
      // Un sopralluogo o un'assistenza sta in un giorno solo: negli altri è un lavoro a sé.
      const messo = mettiLavoro(base, g === giorno ? nuovo : senzaCollegamento(nuovo), sposta);
      if (g === giorno) id = messo.id;
      prima[g] = sola; versioni[g] = versione;
      giornate.push({ ...messo.giornata, giorno: g });
    }
    const esito = await copia(giornate, versioni, { prima, continua: t("Salva il resto"), senzaNessuno: "tieni" });
    if (!esito) return null;
    avvisa(t("Lavoro programmato su {n} giorni", { n: esito.giornate.length }), [titoloLavoro(nuovo.titolo, nuovo.codice), esito.giornate.map((g) => giornoBreve(g.giorno)).join(", ")].join(" · "), () => void annullaGiorni(prima, esito.giornate));
    return id;
  };
  const quandoPubblica = useCallback((f: () => void) => { pubblica.current = f; }, []);
  return { salva, avvisa, quandoPubblica };
}
