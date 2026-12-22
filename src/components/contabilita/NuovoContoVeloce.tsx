import {
  codiceDisponibile,
  type modelloPaghe,
} from "@/lib/contabilita/standardPaghe";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import {
  codiceNuovoConto,
  type ContoContabile,
} from "@/lib/contabilita/libroGiornale";
import { vociDiDettaglio } from "@/lib/contabilita/bilancioCee";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NATURE } from "./natureContabili";

/** La sezione del bilancio del mastro: quella scritta, altrimenti quella della sua natura. */
const sezioneDelMastro = (m: ContoContabile) =>
  m.sezione_cee ?? NATURE.find((n) => n.value === m.natura)!.sezione;

/**
 * La voce di bilancio da proporre: quella precisa del mastro o, se il mastro ne ha una generica («D» debiti),
 * la più usata dai suoi conti. Con la sola voce generica l'importo entrava nel totale della sezione senza una
 * riga che lo spiegasse.
 */
function voceProposta(m: ContoContabile, tutti: ContoContabile[]): string {
  const voci = vociDiDettaglio(sezioneDelMastro(m), m.voce_cee).map((v) => v.codice);
  if (!voci.length) return m.voce_cee ?? "";
  const usate = tutti
    .filter((c) => c.mastro_id === m.id && c.movimentabile && voci.includes(c.voce_cee ?? ""))
    .map((c) => c.voce_cee!);
  return [...voci].sort(
    (a, b) => usate.filter((v) => v === b).length - usate.filter((v) => v === a).length,
  )[0];
}

/** Nel conto economico la natura segue la voce: sotto «Proventi e oneri finanziari» ci sono gli uni e gli altri. */
function naturaDelConto(m: ContoContabile, voce: string): ContoContabile["natura"] {
  if (sezioneDelMastro(m) !== "CE") return m.natura;
  if (voce === "C.16" || /^A(\.|$)/.test(voce)) return "ricavo";
  return /^(B|C\.17|20)(\.|$)/.test(voce) ? "costo" : m.natura;
}

/**
 * Un conto nuovo dalla scrittura (24/11/2026): la cliente registrava gli stipendi e mancavano i conti
 * delle addizionali, «non so come crearli». Basta il nome e il mastro: codice e natura vengono dal mastro,
 * la voce di bilancio è proposta e si può cambiare.
 */
export function NuovoContoVeloce({
  companyId,
  tutti,
  naturaPaghe,
  modello,
  solaLettura,
  nome,
  onCreato,
  onAnnulla,
}: {
  naturaPaghe?: string;
  modello?: ReturnType<typeof modelloPaghe>;
  solaLettura?: boolean;
  companyId: string;
  tutti: ContoContabile[];
  nome: string;
  onCreato: (id: string) => void;
  onAnnulla: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const mastri = tutti.filter(
    (c) =>
      !c.movimentabile &&
      c.attivo &&
      (!naturaPaghe || c.natura === naturaPaghe),
  );
  const [descrizione, setDescrizione] = useState(
    nome.toUpperCase() === nome ? nome : nome.toUpperCase(),
  );
  const [mastroId, setMastroId] = useState("");
  const [cercaMastro, setCercaMastro] = useState("");
  const mastro = mastri.find((m) => m.id === mastroId);
  const dettaglio = mastro ? vociDiDettaglio(sezioneDelMastro(mastro), mastro.voce_cee) : [];
  const [codice, setCodice] = useState("");
  const [voce, setVoce] = useState("");
  const duplicato =
    !!codice.trim() &&
    tutti.some((c) => c.codice.toUpperCase() === codice.trim().toUpperCase());
  const mastroStandard = mastri.find(
    (m) => m.codice === modello?.codice.split(".")[0],
  );
  const esistente =
    modello &&
    tutti.find(
      (c) =>
        c.natura === modello.natura &&
        c.descrizione.trim().toLowerCase() === modello.nome.toLowerCase(),
    );
  const parole = cercaMastro.toLowerCase().split(/\s+/).filter(Boolean);
  const mastriTrovati = mastri
    .filter((m) =>
      parole.every((p) =>
        `${m.codice} ${m.descrizione}`.toLowerCase().includes(p),
      ),
    )
    .slice(0, 40);
  const crea = useMutation({
    mutationFn: async () => {
      if (solaLettura || !mastro || duplicato)
        throw new Error(t("Conto non creato"));
      const m = mastro;
      const { data, error } = await supabase.rpc("contabilita_crea_conto", {
        p_company: companyId,
        p_codice: codice.trim(),
        p_descrizione: descrizione.trim(),
        p_natura: naturaDelConto(m, voce.trim()),
        p_sezione_cee: sezioneDelMastro(m),
        p_voce_cee: voce.trim(),
        p_mastro: m.id,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: async (id) => {
      toast.success(t("Conto creato"));
      await qc.invalidateQueries({
        queryKey: ["contabilita-generale", companyId, "conti"],
      });
      onCreato(id);
    },
    onError: (e) =>
      toast.error(t("Conto non creato"), { description: messaggioErrore(e) }),
  });
  return (
    <div className="space-y-2 p-3 text-sm">
      {modello && (
        <div className="rounded-md bg-muted p-3 text-xs space-y-1">
          <p className="font-medium">
            Modello standard · {modello.nome} · {modello.voce}
          </p>
          {esistente ? (
            <p>
              Già presente · {esistente.codice} ·{" "}
              {esistente.attivo && esistente.movimentabile
                ? "Puoi selezionarlo dalla lista dei conti."
                : "Verifica il conto nel piano aziendale."}
            </p>
          ) : (
            <button
              type="button"
              className="font-medium text-primary"
              onClick={() => {
                setDescrizione(modello.nome.toUpperCase());
                setMastroId(mastroStandard?.id ?? "");
                setVoce(modello.voce);
                setCodice(
                  mastroStandard
                    ? codiceDisponibile(modello.codice, tutti)
                      ? modello.codice
                      : codiceNuovoConto(mastroStandard, tutti)
                    : "",
                );
              }}
            >
              Usa modello{" "}
              {mastroStandard && codiceDisponibile(modello.codice, tutti)
                ? modello.codice
                : ""}
            </button>
          )}
          <p>
            Verifica la classificazione con il consulente prima di creare il
            conto.
          </p>
        </div>
      )}
      <div className="space-y-1">
        <Label>{t("Nome del conto")}</Label>
        <Input
          value={descrizione}
          onChange={(e) => setDescrizione(e.target.value)}
          placeholder={t("Es. ERARIO C/ADDIZIONALE REGIONALE")}
        />
      </div>
      <div className="space-y-1">
        <Label>{t("Sotto quale mastro")}</Label>
        {mastro ? (
          <button
            type="button"
            className="w-full rounded-md border px-2 py-1.5 text-left hover:bg-accent"
            onClick={() => {
              setMastroId("");
              setCodice("");
            }}
          >
            <span className="mr-2 font-mono text-xs text-muted-foreground">
              {mastro.codice}
            </span>
            {mastro.descrizione}
            <span className="ml-2 text-xs text-primary">{t("cambia")}</span>
          </button>
        ) : (
          <div className="rounded-md border">
            <Input
              className="h-8 border-0 border-b"
              value={cercaMastro}
              onChange={(e) => setCercaMastro(e.target.value)}
              placeholder={t("Cerca il mastro, es. debiti tributari")}
            />
            {!mastriTrovati.length && (
              <p className="p-2 text-muted-foreground">
                {t("Nessun risultato")}
              </p>
            )}
            <ul className="max-h-40 overflow-y-auto">
              {mastriTrovati.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="w-full px-2 py-1 text-left hover:bg-accent"
                    onClick={() => {
                      setMastroId(m.id);
                      setVoce(
                        modello && descrizione === modello.nome.toUpperCase()
                          ? modello.voce
                          : voceProposta(m, tutti),
                      );
                      setCodice(codiceNuovoConto(m, tutti));
                    }}
                  >
                    <span className="mr-2 font-mono text-xs text-muted-foreground">
                      {m.codice}
                    </span>
                    {m.descrizione}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {mastro ? (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label>{t("Codice")}</Label>
            <Input
              className="font-mono"
              value={codice}
              onChange={(e) => setCodice(e.target.value)}
            />
          </div>
          {naturaPaghe ? (
            <div className="space-y-1">
              <Label>{t("Voce CEE")}</Label>
              <Input
                aria-label={t("Voce CEE")}
                value={voce}
                onChange={(e) => setVoce(e.target.value)}
              />
            </div>
          ) : dettaglio.length ? (
            <div className="space-y-1">
              <Label htmlFor="conto-veloce-voce">{t("Voce CEE")}</Label>
              <select
                id="conto-veloce-voce"
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={voce}
                onChange={(e) => setVoce(e.target.value)}
              >
                {dettaglio.map((v) => (
                  <option key={v.codice} value={v.codice}>
                    {v.codice} · {v.etichetta}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="self-end pb-2 text-xs text-muted-foreground">
              {t("Natura e voce CEE come il mastro")}: {mastro.natura}
              {mastro.voce_cee ? ` · ${mastro.voce_cee}` : ""}
            </p>
          )}
          {duplicato && (
            <p role="alert" className="col-span-2 text-destructive">
              {t("Codice")} · {t("Già presente")}
            </p>
          )}
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={crea.isPending}
          onClick={onAnnulla}
        >
          {t("Annulla")}
        </Button>
        {!solaLettura && (
          <Button
            type="button"
            size="sm"
            disabled={
              duplicato ||
              !mastro ||
              !descrizione.trim() ||
              !codice.trim() ||
              crea.isPending
            }
            onClick={() => crea.mutate()}
          >
            {t("Crea e usa")}
          </Button>
        )}
      </div>
    </div>
  );
}
