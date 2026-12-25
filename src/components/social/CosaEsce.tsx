/** In cima al Social: quanti post escono, quanti aspettano l'ok, quali non sono usciti e perché (25/12/2026). */
import { useMemo } from "react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { DaFareAdesso, type CosaDaFare } from "@/components/marketing/DaFareAdesso";
import { elencoNomi, haData } from "@/lib/social/calendario";
import { nomiPiattaforme, percheNonUscito, riepilogoSocial } from "@/lib/social/riepilogo";
import { motivoComune, spiegaMotivo, type StatoPubblicazioneSocial } from "@/lib/social/statoPubblicazione";
import type { SocialScheduledPost } from "@/lib/social/types";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const IMPOSTAZIONI = "/azienda/impostazioni/integrazioni";

export function CosaEsce({ posts, stato, statoInAttesa, inAttesa, nonLetto, puoApprovare, puoCollegare, nomeUtente, adesso, verificaNonRiuscita, onApri, onApprova, onRimanda, onModifica, onMostra }: {
  posts: SocialScheduledPost[];
  stato: StatoPubblicazioneSocial | null;
  statoInAttesa: boolean;
  inAttesa: boolean;
  nonLetto: boolean;
  puoApprovare: boolean;
  puoCollegare: boolean;
  nomeUtente: (id?: string) => string | null;
  adesso: number;
  verificaNonRiuscita: boolean;
  onApri: (post: SocialScheduledPost) => void;
  onApprova: (post: SocialScheduledPost) => void;
  onRimanda: (post: SocialScheduledPost) => void;
  onModifica: (post: SocialScheduledPost) => void;
  onMostra: (gruppo: "programmati" | "da_approvare" | "da_sistemare") => void;
}) {
  const t = useT();
  const r = useMemo(() => riepilogoSocial(posts, adesso), [posts, adesso]);
  const momento = (p: SocialScheduledPost) => new Date(p.scheduled_at).toLocaleString(intlCampo(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const nome = (p: SocialScheduledPost) => { const x = p.text.replace(/\s+/g, " ").trim(); return x ? (x.length > 60 ? `${x.slice(0, 58)}…` : x) : t("Post senza testo"); };
  const dove = (p: SocialScheduledPost) => elencoNomi(nomiPiattaforme(p.platforms));

  const cose: CosaDaFare[] = [];
  // Se il collegamento è rotto per tutti, i post non usciti hanno tutti lo stesso rimedio: una riga sola, non una per post.
  const comune = !statoInAttesa && stato ? motivoComune(stato) : null;
  const tuttoFermo = !!comune && spiegaMotivo(comune).azione === "ricollega";
  if (!statoInAttesa && stato) {
    const collega = puoCollegare ? { etichetta: t("Collega"), to: IMPOSTAZIONI } : undefined;
    const ferme = stato.pagine.filter((p) => !p.puoPubblicare);
    if (!stato.pagine.length) cose.push({ id: "pagine", urgente: r.oggi.length + r.prossimi.length > 0, titolo: t("Collega Facebook e Instagram"), motivo: t("Senza collegamento i post restano qui: puoi prepararli e salvarli come bozze."), azione: collega });
    else if (ferme.length) {
      for (const p of comune ? ferme.slice(0, 1) : ferme) {
        const s = spiegaMotivo(comune ?? p.motivo, { verificaNonRiuscita });
        cose.push({ id: `pagina-${p.id || p.pageId}`, urgente: s.azione === "ricollega",
          titolo: comune ? t("Nessuna pagina può pubblicare adesso") : t("«{nome}» non può pubblicare", { nome: p.nome }), motivo: [t(s.lungo), tuttoFermo && !inAttesa && r.nonUsciti.length > 0
            && (r.nonUsciti.length === 1 ? t("Dopo potrai riprovare il post non uscito.") : t("Dopo potrai riprovare i {n} post non usciti.", { n: r.nonUsciti.length }))].filter(Boolean).join(" "),
          azione: s.azione === "ricollega" && puoCollegare ? { etichetta: t("Ricollega"), to: IMPOSTAZIONI } : undefined });
      }
    }
  }
  if (!inAttesa) {
    if (!tuttoFermo) for (const p of r.nonUsciti) {
      const perche = percheNonUscito(p, stato, adesso);
      const parziale = p.status === "published";
      cose.push({
        id: p.id, urgente: true,
        titolo: parziale ? t("«{nome}» non è uscito su {dove}", { nome: nome(p), dove: elencoNomi(nomiPiattaforme(perche.piattaforme)) }) : t("«{nome}» non è uscito", { nome: nome(p) }),
        motivo: <>{t(perche.frase)} {t("Doveva uscire {quando}.", { quando: momento(p) })}</>,
        azione: perche.rimedio === "ricollega" && puoCollegare ? { etichetta: t("Ricollega"), to: IMPOSTAZIONI }
          : perche.rimedio === "modifica" && !parziale ? { etichetta: t("Correggi"), onClick: () => onModifica(p) }
            : { etichetta: perche.rimedio === "modifica" ? t("Apri") : t("Apri e riprova"), onClick: () => onApri(p) },
        altra: parziale && perche.rimedio === "modifica" ? undefined : perche.rimedio === "riprova" || (perche.rimedio === "ricollega" && !puoCollegare) ? undefined : { etichetta: t("Apri"), onClick: () => onApri(p) },
      });
    }
    if (puoApprovare) for (const p of r.daApprovare) {
      const autore = nomeUtente(p.createdBy);
      const passato = !haData(p) || Date.parse(p.scheduled_at) < adesso + 60_000;
      cose.push({
        id: p.id, titolo: t("«{nome}» aspetta il tuo ok", { nome: nome(p) }),
        motivo: [!haData(p) ? t("Senza data") : passato ? t("L'orario è passato: se lo approvi esce subito.") : t("Esce {quando} su {dove}.", { quando: momento(p), dove: dove(p) }), autore && t("Scritto da {nome}.", { nome: autore })].filter(Boolean).join(" "),
        // Se l'orario è passato approvare vuol dire pubblicare: prima si apre e si guarda.
        azione: passato ? { etichetta: t("Guarda e approva"), onClick: () => onApri(p) } : { etichetta: t("Approva"), onClick: () => onApprova(p) },
        altra: { etichetta: t("Rimanda indietro"), onClick: () => onRimanda(p) },
      });
    }
    for (const p of r.bozzeRimandate) cose.push({ id: `bozza-${p.id}`, titolo: t("«{nome}» è da correggere", { nome: nome(p) }), motivo: p.reviewNote!, azione: { etichetta: t("Correggi"), onClick: () => onModifica(p) } });
  }

  const cifra = (n: number) => (nonLetto ? "—" : n);
  const prossimo = r.oggi[0];
  return <>
    <FasciaNumeri label={t("I post in breve")}>
      <Dato nome={t("Escono oggi")} valore={cifra(r.oggi.length)} inAttesa={inAttesa} extra={!nonLetto && prossimo ? t("alle {ora}", { ora: new Date(prossimo.scheduled_at).toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" }) }) : undefined} onClick={prossimo ? () => onApri(prossimo) : undefined} />
      <Dato nome={t("Prossimi 7 giorni")} valore={cifra(r.prossimi.length)} inAttesa={inAttesa} onClick={() => onMostra("programmati")} />
      <Dato nome={t("Da approvare")} valore={cifra(r.daApprovare.length)} inAttesa={inAttesa} tono={r.daApprovare.length ? "fare" : undefined} onClick={() => onMostra("da_approvare")} />
      <Dato nome={t("Non usciti")} valore={cifra(r.nonUsciti.length)} inAttesa={inAttesa} tono={r.nonUsciti.length ? "urgente" : undefined} spiega={t("Negli ultimi 30 giorni")} onClick={() => onMostra("da_sistemare")} />
    </FasciaNumeri>
    <DaFareAdesso cose={cose} />
    {!puoApprovare && r.daApprovare.length > 0 && <p className="px-1 text-sm text-muted-foreground">
      {r.daApprovare.length === 1 ? t("1 post aspetta") : t("{n} post aspettano", { n: r.daApprovare.length })} {t("l'approvazione del titolare o di un amministratore.")}
    </p>}
  </>;
}
