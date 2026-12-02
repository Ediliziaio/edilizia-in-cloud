import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CosaManca } from "@/components/sicurezza/pos/CosaManca";
import { organizzaVociPos, ordinaPassiPos, tipoPassoPos } from "@/lib/sicurezza/posVociDaCompletare";
import { lavorazioneVuota, posVuoto, vociMancanti, type VoceMancante } from "../../../supabase/functions/_shared/posModello";

afterEach(cleanup);
const dato: VoceMancante = { sezione: "opera", campo: "cant-via", riferimento: "3.2.1", testo: "Indirizzo del cantiere" };
const riesame: VoceMancante = { sezione: "formazione", riferimento: "3.2.1 l)", testo: "Documenti e pertinenza della formazione da verificare" };
const prodotti = (id: string, campo = "riesame-prodotti"): VoceMancante => ({ sezione: "lavorazioni", campo: `lv-${id}-${campo}`, riferimento: "3.2.1 e)", testo: `Prodotti della scheda ${id} da riesaminare`, gruppo: "prodotti-riesame", lavorazione_id: id });
const lavorazioni = ["a", "b", "c"].map(id => ({ ...lavorazioneVuota(id), titolo: `Scheda ${id}` }));
const props = () => ({ lavorazioni, ro: false, onVai: vi.fn(), onConfermaProdotti: vi.fn() });

describe("ordine del completamento POS senza cambiare la validazione", () => {
  it("ordina dati e riesame come le sezioni dell’editor conservando ogni voce e il suo riferimento", () => {
    const voci = [riesame, { ...dato, sezione: "impresa" as const, campo: "datore", testo: "Datore" }, dato, prodotti("a"), prodotti("b")];
    const prima = structuredClone(voci);
    const out = organizzaVociPos(voci);
    expect(out.dati.map(s => s.sezione)).toEqual(["opera", "impresa"]);
    expect(out.riesame.map(s => s.sezione)).toEqual(["formazione", "lavorazioni"]);
    const restituite = [...out.dati, ...out.riesame].flatMap(s => s.voci);
    expect(restituite).toHaveLength(voci.length);
    for (const voce of voci) expect(restituite.filter(v => v === voce)).toHaveLength(1);
    expect(voci).toEqual(prima); expect(out.prossimo).toBe(dato);
  });
  it("porta i casi ambigui e i controlli del rischio nel riesame, senza dedurli dal solo testo", () => {
    expect(tipoPassoPos({ sezione: "opera", riferimento: "futuro", testo: "Controllo nuovo" })).toBe("riesame");
    expect(tipoPassoPos({ ...dato, campo: "campo-nuovo" })).toBe("riesame");
    expect(tipoPassoPos({ ...dato, lavorazione_id: "a" })).toBe("riesame");
    expect(tipoPassoPos({ ...dato, sezione: "lavorazioni", campo: "lv-1-rischi-misure" })).toBe("riesame");
  });
  it("condivide la priorità PSC con la guida e conserva le sezioni sconosciute senza scartare voci", () => {
    const psc: VoceMancante = { sezione: "psc", campo: "pos-impostazioni-psc", testo: "Verifica l’applicabilità PSC", riferimento: "Avvio sicurezza" };
    const nuova = { sezione: "sezione-futura", campo: "futuro", testo: "Controllo futuro", riferimento: "Fonte nuova" } as unknown as VoceMancante;
    const voci = [riesame, dato, nuova, psc];
    const ordinato = ordinaPassiPos(voci);
    expect(ordinato).toEqual([psc, dato, riesame, nuova]);
    expect(organizzaVociPos(voci).prossimo).toBe(psc);
    expect(organizzaVociPos(voci).riesame.at(-1)?.voci).toContain(nuova);
    for (const voce of voci) expect(ordinato.filter(v => v === voce)).toHaveLength(1);
  });
  it("conserva un gruppo futuro come singole voci, senza interpretare nuove conferme", () => {
    const a = { ...prodotti("a"), gruppo: "gruppo-futuro" } as unknown as VoceMancante;
    const b = { ...prodotti("b"), gruppo: "gruppo-futuro" } as unknown as VoceMancante;
    const out = organizzaVociPos([a, b]);
    expect(out.riesame[0].elementi).toEqual([{ tipo: "voce", voce: a }, { tipo: "voce", voce: b }]);
  });
  it("una bozza reale mantiene esattamente tutti i controlli e non presenta un punteggio di conformità", () => {
    const p = posVuoto(); p.versione_prodotti = 1; p.lavorazioni = lavorazioni;
    const voci = vociMancanti(p), out = organizzaVociPos(voci);
    expect([...out.dati, ...out.riesame].reduce((n, s) => n + s.voci.length, 0)).toBe(voci.length);
    const prima = structuredClone(p); render(<CosaManca voci={voci} {...props()} />);
    expect(p).toEqual(prima);
    expect(screen.queryByText(/conforme|100%|approvato/i)).toBeNull();
  });
});

describe("elenco dei dati mancanti utilizzabile dal POS", () => {
  it("mostra il prossimo passo sul campo corretto, senza un secondo comando per lo stesso passo", () => {
    const p = props(); render(<CosaManca voci={[riesame, dato]} {...p} />);
    const dati = within(screen.getByRole("region", { name: "Dati da completare" }));
    const b = dati.getByRole("button", { name: /Indirizzo del cantiere/ });
    expect(within(b).getByText("Prossimo passo")).toBeVisible();
    expect(screen.getAllByText("Prossimo passo")).toHaveLength(1);
    fireEvent.click(b); expect(p.onVai).toHaveBeenCalledExactlyOnceWith("opera", dato);
    const tecnico = screen.getByRole("region", { name: "Verifiche e riesame" });
    const sezione = tecnico.querySelector("details")!;
    expect(sezione).not.toHaveAttribute("open");
    fireEvent.click(sezione.querySelector("summary")!);
    fireEvent.click(within(tecnico).getByRole("button", { name: /Documenti e pertinenza/ }));
    expect(p.onVai).toHaveBeenLastCalledWith("formazione");
  });
  it("evidenzia e apre il PSC prioritario anche se ci sono dati anagrafici mancanti", () => {
    const p = props();
    const psc: VoceMancante = { sezione: "psc", campo: "pos-impostazioni-psc", testo: "Conferma applicabilità PSC", riferimento: "Avvio sicurezza" };
    render(<CosaManca voci={[dato, psc]} {...p} />);
    const b = screen.getByRole("button", { name: /Conferma applicabilità PSC/ });
    expect(within(b).getByText("Prossimo passo")).toBeVisible();
    expect(screen.getByText("Indirizzo del cantiere")).not.toBeVisible();
    fireEvent.click(b); expect(p.onVai).toHaveBeenCalledExactlyOnceWith("psc", psc);
  });
  it("due gruppi prodotti condividono un solo comando generale senza perdere le singole voci", () => {
    const p = props(), a = prodotti("a"), b = prodotti("b");
    render(<CosaManca voci={[a, b, { ...a, gruppo: "prodotti-identifica", testo: "Identifica prodotti a" }, { ...b, gruppo: "prodotti-identifica", testo: "Identifica prodotti b" }]} {...p} />);
    expect(screen.getAllByRole("button", { name: "Apri le lavorazioni" })).toHaveLength(1);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByText("Identifica prodotti b")).toBeInTheDocument();
  });
  it("le voci raggruppate mantengono l’accesso diretto alla propria lavorazione e un solo comando generale", () => {
    const p = props(), a = prodotti("a"), b = prodotti("b");
    render(<CosaManca voci={[a, b]} {...p} />);
    expect(screen.getAllByRole("button", { name: "Apri le lavorazioni" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Prodotti della scheda b/ }));
    expect(p.onVai).toHaveBeenCalledExactlyOnceWith("lavorazioni", b);
    expect(screen.getByText("Prossimo passo")).toBeVisible();
  });
  it("la conferma prodotti richiede spunta esplicita e vale soltanto per le lavorazioni del gruppo", () => {
    const p = props(); render(<CosaManca voci={[prodotti("a"), prodotti("c")]} {...p} />);
    const b = screen.getByRole("button", { name: "Conferma per tutte e 2" });
    expect(b).toBeDisabled(); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(b);
    expect(p.onConfermaProdotti).toHaveBeenCalledExactlyOnceWith(["a", "c"]);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
  it("una spunta non passa a un gruppo cambiato o a contenuti dei prodotti modificati", () => {
    const p = props(); const voci = [prodotti("a"), prodotti("b")];
    const vista = render(<CosaManca voci={voci} {...p} />);
    fireEvent.click(screen.getByRole("checkbox"));
    vista.rerender(<CosaManca voci={[prodotti("a"), prodotti("c")]} {...p} />);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox"));
    vista.rerender(<CosaManca voci={[prodotti("a"), prodotti("c")]} {...p} lavorazioni={p.lavorazioni.map(l => l.id === "a" ? { ...l, sostanze: "Prodotto cambiato" } : l)} />);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(p.onConfermaProdotti).not.toHaveBeenCalled();
  });
  it("in sola lettura conserva i collegamenti ma non offre conferma, neppure dopo revoca e ripristino", () => {
    const p = props(), voci = [prodotti("a"), prodotti("b")];
    const vista = render(<CosaManca voci={voci} {...p} />); fireEvent.click(screen.getByRole("checkbox"));
    vista.rerender(<CosaManca voci={voci} {...p} ro />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Prodotti della scheda a/ })); expect(p.onVai).toHaveBeenCalled();
    vista.rerender(<CosaManca voci={voci} {...p} />); expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
  it("non conferma in massa ID mancanti dalla bozza o duplicati, lasciando consultabili le voci del server", () => {
    const p = props(), assente = prodotti("scomparsa");
    const vista = render(<CosaManca voci={[prodotti("a"), assente]} {...p} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /scheda scomparsa/ })); expect(p.onVai).toHaveBeenLastCalledWith("lavorazioni", assente);
    vista.rerender(<CosaManca voci={[prodotti("a"), prodotti("a")]} {...p} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("un elenco vuoto non dichiara approvazione o risoluzione di rischi", () => {
    render(<CosaManca voci={[]} {...props()} />);
    expect(screen.getByText("Nessuna voce da completare in questo elenco.")).toBeVisible();
    expect(screen.queryByText(/approvato|conforme|rischi risolti/i)).toBeNull();
  });
});
