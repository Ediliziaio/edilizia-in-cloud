/** Correggere un lavoro già in giornata: una cosa sola (chi, quando o i mezzi), con le stesse schermate del percorso. */
import { titoloLavoro } from "./titoloLavoro";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { aggiorna, orarioSbagliato, type Giornata, type Intervento, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno } from "@/lib/programmazione/giornata";
import { cambiaPersone, impegniContemporanei, type Orario } from "@/lib/programmazione/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { CosaCambiare } from "./GiornataTelefono";
import { PULSANTE_FONDO, Schermata } from "./Schermata";
import { SceltaChi } from "./SceltaChi";
import { SceltaMezzi } from "./SceltaMezzi";
import { SceltaOrario } from "./SceltaOrario";

export function CambiaLavoro({ i, cosa, giornata, persone, squadre, mezzi, onSalva, onChiudi }: {
  i: Intervento; cosa: CosaCambiare; giornata: Giornata; persone: PersonaGiorno[]; squadre: SquadraGiorno[]; mezzi: MezzoGiorno[];
  onSalva: (f: (g: Giornata) => Giornata) => void;
  onChiudi: () => void;
}) {
  const t = useT();
  const [chi, setChi] = useState({ persone: i.persone, sposta: [] as string[] });
  const [orario, setOrario] = useState<Orario>({ inizio: i.inizio, fine: i.fine });
  const [scelti, setScelti] = useState(i.mezzi);
  const nuovo = { ...i, ...orario, momento: orario.inizio ? null : i.momento };
  // Con il nuovo orario qualcuno potrebbe trovarsi in due posti: il server non lo accetta, lo si dice prima.
  const ferme = cosa === "quando" ? i.persone.filter((id) => impegniContemporanei(giornata, nuovo, id).length) : [];
  const errore = orarioSbagliato(nuovo);
  const salva = () => {
    onSalva((g) => cosa === "chi" ? cambiaPersone(orario.inizio !== i.inizio || orario.fine !== i.fine ? aggiorna(g, i.id, { ...orario, momento: null }) : g, i.id, chi.persone, chi.sposta)
      : aggiorna(g, i.id, cosa === "quando" ? { ...orario, momento: nuovo.momento } : { mezzi: scelti }));
    onChiudi();
  };
  return <Schermata titolo={cosa === "chi" ? t("Chi ci va?") : cosa === "quando" ? t("A che ora?") : t("Quali mezzi?")} onIndietro={onChiudi}
    fondo={<Button type="button" className={PULSANTE_FONDO} disabled={!!errore || ferme.length > 0} onClick={salva}>{t("Salva")}</Button>}>
    <p className="mb-4 text-[15px] font-semibold">{titoloLavoro(i.titolo, i.codice)}{cosa === "chi" && orario.inizio && <span className="font-normal tabular-nums text-muted-foreground"> · {orario.inizio}{orario.fine && `–${orario.fine}`}</span>}</p>
    {cosa === "chi" && <SceltaChi modifica persone={persone} squadre={squadre} giornate={[giornata]} lavoro={nuovo} scelte={chi.persone} sposta={chi.sposta} onCambia={(p, s) => setChi({ persone: p, sposta: s })} onOrario={setOrario} />}
    {cosa === "quando" && <SceltaOrario valore={orario} onCambia={setOrario} />}
    {cosa === "mezzi" && <SceltaMezzi mezzi={mezzi} giornate={[giornata]} lavoro={i} scelti={scelti} onCambia={setScelti} />}
    {ferme.length > 0 && <p role="alert" className="mt-3 text-[15px] text-orange-800 dark:text-orange-300">{t("{nomi}: a quest'ora ha già un altro lavoro.", { nomi: ferme.map((id) => persone.find((p) => p.id === id)?.nome ?? "").join(", ") })}</p>}
  </Schermata>;
}
