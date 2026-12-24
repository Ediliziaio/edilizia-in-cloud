import {
  metriTra,
  type Giornata,
  type Intervento,
  type Punto,
  type Avviso,
  type PersonaGiorno,
  type MezzoGiorno,
} from "./giornata";
import type { ProntezzaCommessa } from "@/lib/operations/readiness";
export type Controllo = { testo: string; blocco: boolean; id?: string };
export function controlliPubblicazione(
  g: Giornata,
  avvisi: Avviso[],
  persone: ReadonlyMap<string, PersonaGiorno>,
  mezzi: ReadonlyMap<string, MezzoGiorno>,
  punto: (i: Intervento) => Punto | null,
  prontezza: Record<string, ProntezzaCommessa>,
) {
  const esiti: Controllo[] = [];
  const titoli = new Map(g.interventi.map((i) => [i.id, i.titolo]));
  const nome = (id: string) => {
    const p = persone.get(id);
    return p
      ? [p.nome, p.cognome].filter(Boolean).join(" ")
      : "Persona da verificare";
  };
  for (const a of avvisi) {
    if ("interventi" in a) {
      const risorsa =
        a.tipo === "doppio_mezzo"
          ? (mezzi.get(a.mezzoId)?.nome ?? "Mezzo")
          : nome(a.personaId);
      esiti.push({
        id: a.interventi[0],
        // Se manca un'ora di fine la durata è presunta: si dice, ma non ferma la pubblicazione.
        blocco: !a.presunto,
        testo:
          risorsa +
          (a.presunto ? " · possibile sovrapposizione tra " : " · sovrapposizione tra ") +
          a.interventi.map((id) => titoli.get(id)).join(" e ") +
          (a.presunto ? ": manca un’ora di fine" : ""),
      });
      continue;
    }
    const testo =
      a.tipo === "vuoto"
        ? "Nessuna persona assegnata"
        : a.tipo === "assente"
          ? nome(a.personaId) + " assente"
          : a.tipo === "documenti"
            ? "Documenti scaduti per " + nome(a.personaId)
            : a.tipo === "mancano"
              ? "Persone mancanti · " + a.mancano
              : a.tipo === "abilitazione"
                ? "Abilitazione da verificare · " + a.manca
                : a.tipo === "da_completare"
                  ? "Profilo incompleto · " + nome(a.personaId)
                  : a.tipo === "orario"
                    ? a.errore === "fine_prima"
                      ? "La fine viene prima dell’inizio"
                      : "Manca l’ora di inizio"
                    : "Caposquadra da scegliere";
    esiti.push({
      id: a.interventoId,
      blocco: a.tipo === "assente" || a.tipo === "orario",
      testo: titoli.get(a.interventoId) + " · " + testo,
    });
  }
  const orariSbagliati = new Set(
    avvisi.filter((a) => a.tipo === "orario").map((a) => a.interventoId),
  );
  const agenda = new Map<string, Intervento[]>();
  for (const i of g.interventi) {
    const avvisa = (testo: string, blocco = false) =>
      esiti.push({ id: i.id, blocco, testo: i.titolo + " · " + testo });
    if (i.tipo === "commessa" && i.persone.length >= 2 && !i.capoId)
      avvisa("Caposquadra da scegliere");
    // Chi non è più negli elenchi arriva col suo nome e il motivo: va tolto prima di pubblicare, quindi si dice chi è.
    for (const id of i.persone) {
      const motivo = persone.get(id)?.fuoriElenco;
      if (motivo) avvisa(nome(id) + " (" + motivo + ")", true);
    }
    for (const id of i.mezzi) {
      const mezzo = mezzi.get(id);
      if (mezzo?.fuoriElenco) avvisa(mezzo.nome + " (" + mezzo.fuoriElenco + ")", true);
    }
    if (i.persone.some((id) => !persone.has(id)))
      avvisa("Persona non disponibile", true);
    if (i.mezzi.some((id) => !mezzi.has(id)))
      avvisa("Mezzo non disponibile", true);
    for(const id of i.mezzi){
      const mezzo=mezzi.get(id);
      if(mezzo?.stato&&mezzo.stato!=="in_servizio")avvisa(mezzo.nome+" fuori servizio o in officina",true);
    }
    const stato = i.orderId ? prontezza[i.orderId] : undefined;
    if (i.orderId && (!stato || !stato.completa))
      avvisa("Verifiche di cantiere incomplete");
    for (const motivo of stato?.motivi ?? [])
      if (
        motivo.livello !== "info" &&
        motivo.fonte !== "programma" &&
        // Già detto qui sopra, con che cosa non va.
        !(
          motivo.codice === "preflight_orario_non_valido" &&
          orariSbagliati.has(i.id)
        )
      )
        avvisa(motivo.testo, motivo.livello === "blocco");
    if (i.inizio && i.fine)
      for (const id of i.persone) {
        const turni = agenda.get(id) ?? [];
        turni.push(i);
        agenda.set(id, turni);
      }
  }
  const minuti = (t: string) =>
    Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  for (const [id, turni] of agenda) {
    turni.sort((a, b) => a.inizio!.localeCompare(b.inizio!));
    for (let k = 1; k < turni.length; k++) {
      const a = turni[k - 1],
        b = turni[k],
        da = punto(a),
        aPunto = punto(b);
      const pausa = minuti(b.inizio!) - minuti(a.fine!);
      if (!da || !aPunto || pausa < 0) continue;
      const km = metriTra(da, aPunto) / 1000;
      if (km > 0.3 && km > pausa)
        esiti.push({
          id: b.id,
          blocco: false,
          testo:
            nome(id) +
            " · da " +
            a.titolo +
            " a " +
            b.titolo +
            " in " +
            pausa +
            " min per " +
            km.toFixed(1) +
            " km in linea d’aria. Verifica il tragitto.",
        });
    }
  }
  return esiti;
}
