/**
 * WhatsApp operativo dentro l'elenco del Personale (18/12/2026, richiesta di Florin): non più
 * due riquadri sopra la pagina, ma una colonna della tabella e un pannello di lato.
 * Regole, permessi e invii restano quelli di LinkWhatsAppPersonale.
 */
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ElencoRubrica, leggiRubrica, RigaPersonaWhatsApp, type PersonaWhatsApp } from "@/components/hr/LinkWhatsAppPersonale";
import { VerificaWhatsApp } from "@/components/hr/WhatsAppPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import type { HrProfilo } from "@/types/hr";

/** Il server ne verifica 8 per volta: tre letture insieme e un tetto, poi resta la ricerca per nome. */
const INSIEME = 3;
const MASSIMO_PAGINE = 42;

export function useWhatsAppPersone(azienda: string | null, attiva: boolean) {
  return useQuery({
    queryKey: ["wa-rubrica", azienda, "elenco"],
    enabled: !!azienda && attiva,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const perProfilo = new Map<string, PersonaWhatsApp>();
      for (let da = 0; da < MASSIMO_PAGINE; da += INSIEME) {
        const pagine = await Promise.all(Array.from({ length: INSIEME }, (_, i) => leggiRubrica(azienda!, da + i, "")));
        for (const p of pagine.flatMap((x) => x.persone)) if (p.profilo) perProfilo.set(p.profilo, p);
        if (pagine.some((x) => !x.oltre)) return { perProfilo, completo: true };
      }
      return { perProfilo, completo: false };
    },
  });
}

/** Parole corte per la colonna; quelle intere restano nel pannello. */
const BREVE: Record<string, string> = { "Numero mancante o non valido": "Numero mancante" };

/** Elenco letto tutto e persona assente = non è collegata a un dipendente né a un account. */
export function StatoWhatsApp({ persona, inCarico, completo, nome, onApri }: {
  persona?: PersonaWhatsApp; inCarico: boolean; completo?: boolean; nome: string; onApri: () => void;
}) {
  const t = useT();
  if (inCarico) return <span className="text-muted-foreground">…</span>;
  const stato = persona ? t(BREVE[persona.stato] ?? persona.stato) : t(completo ? "Non collegato" : "Verifica");
  return (
    <button type="button" onClick={onApri} aria-label={t("WhatsApp operativo di {nome}: {stato}", { nome, stato })}
      className={cn("rounded-full px-2 py-0.5 text-xs hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
        persona?.stato === "Riconosciuto" ? "bg-emerald-50 text-emerald-800"
          : persona?.stato === "Sospeso" ? "bg-red-50 text-red-700"
          : persona?.stato === "Sola lettura" || persona?.stato === "Da verificare" ? "bg-amber-50 text-amber-800"
          : "bg-muted text-muted-foreground")}>
      {stato}
    </button>
  );
}

/** `persona` = il pannello di una persona sola; senza, la rubrica intera con la verifica di un numero. */
export function PannelloWhatsApp({ azienda, aperto, onAperto, profilo, persona, profili, apriScheda }: {
  azienda: string; aperto: boolean; onAperto: (aperto: boolean) => void;
  profilo: HrProfilo | null; persona?: PersonaWhatsApp;
  profili: HrProfilo[]; apriScheda: (p: HrProfilo) => void;
}) {
  const t = useT();
  const vaiAllaScheda = (p: HrProfilo) => { onAperto(false); apriScheda(p); };
  const nome = profilo ? `${profilo.nome} ${profilo.cognome}` : "";
  return (
    <Sheet open={aperto} onOpenChange={onAperto}>
      <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-2xl">
        <SheetHeader className="space-y-1 pr-8 text-left">
          <SheetTitle className="text-base">{profilo ? t("WhatsApp operativo · {nome}", { nome }) : t("WhatsApp operativo")}</SheetTitle>
          <SheetDescription className="text-xs">
            {t("Chi può mandare a Silvio foto, bolle e rapportini, e con quali permessi. Vale anche per chi non ha un account.")}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-3 space-y-4 text-sm">
          {profilo && persona ? (
            <>
              <RigaPersonaWhatsApp key={[persona.chiave, persona.modo, persona.telefono, persona.stato].join("-")} r={persona} azienda={azienda} senzaScheda />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">{t("Il numero si scrive nella scheda della persona.")}</p>
                <Button size="sm" variant="outline" onClick={() => vaiAllaScheda(profilo)}>{t("Apri scheda")}</Button>
              </div>
            </>
          ) : (
            <>
              <ElencoRubrica key={nome} azienda={azienda} hr cerca={profilo?.cognome ?? ""} onScheda={() => onAperto(false)} />
              <VerificaWhatsApp azienda={azienda} profili={profili} apri={vaiAllaScheda} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
