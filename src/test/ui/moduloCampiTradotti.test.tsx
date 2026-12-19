/**
 * Chi lavora in rumeno legge i campi propri dell'azienda in rumeno — e un rapportino già scritto non cambia.
 *
 * `useLinguaCampo` è finto: qui si prova la scelta della lingua, non il caricamento dei dizionari.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampiModulo, comeDefinizione } from "@/components/campo/CampiModulo";
import { CampiModuloLettura } from "@/components/campo/CampiModuloLettura";
import { TestiModuloProvider } from "@/lib/campo/lingua/TestiModulo";
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema, type ValoreCampo } from "../../../supabase/functions/_shared/moduliCantiere";

const lingua = vi.hoisted(() => ({ codice: "ro" }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useLinguaCampo: () => ({ lingua: { codice: lingua.codice, nome: "x", nomeItaliano: "x", locale: "ro-RO" } }),
  useT: () => (testo: string) => testo,
}));

const campo: CampoModulo = {
  chiave: "misure", etichetta: "Misure da ricontrollare", tipo: "text", obbligatorio: false,
  aiuto: "Solo se il cliente era presente", chi: "tutti", ditte: "tutti", quando: "sempre",
  livello: "rapportino", stampa: "interno",
  etichette: { ro: "Măsuri de verificat" }, aiuti: { ro: "Doar dacă era clientul" },
};
const schema = (campi: CampoModulo[]): ModuloSchema => ({ ...SCHEMA_COME_OGGI, campi });
afterEach(() => { lingua.codice = "ro"; cleanup(); });

describe("CampiModulo: chi compila", () => {
  it("legge etichetta e aiuto nella sua lingua", () => {
    render(<CampiModulo campi={[campo]} valori={{}} onChange={() => {}} />);
    expect(screen.getByText("Măsuri de verificat")).toBeInTheDocument();
    expect(screen.getByText("Doar dacă era clientul")).toBeInTheDocument();
    expect(screen.queryByText("Misure da ricontrollare")).toBeNull();
  });
  it("in italiano, e senza traduzione, resta l'italiano", () => {
    lingua.codice = "it";
    render(<CampiModulo campi={[campo]} valori={{}} onChange={() => {}} />);
    expect(screen.getByText("Misure da ricontrollare")).toBeInTheDocument();
    cleanup();
    lingua.codice = "ro";
    render(<CampiModulo campi={[{ ...campo, etichette: undefined, aiuti: undefined }]} valori={{}} onChange={() => {}} />);
    expect(screen.getByText("Misure da ricontrollare")).toBeInTheDocument();
  });
  it("l'anteprima delle impostazioni può chiedere una lingua diversa dalla propria", () => {
    lingua.codice = "it";
    render(<CampiModulo campi={[campo]} lingua="ro" valori={{}} onChange={() => {}} />);
    expect(screen.getByText("Măsuri de verificat")).toBeInTheDocument();
  });
  it("l'opzione scelta si salva in italiano, anche se si legge tradotta", () => {
    // Senza render: una tendina passa dal RadioGroup di Radix, che in worktree non si monta (due copie di React).
    const tendina: CampoModulo = { ...campo, chiave: "esito", tipo: "select", etichetta: "Esito", etichette: { ro: "Rezultat" }, opzioni: ["Fatto", "Da rifare"], opzioni_lingue: { Fatto: { ro: "Gata" } } };
    const d = comeDefinizione(tendina, "esito", "ro");
    expect(d.label).toBe("Rezultat");
    expect(d.options).toEqual([{ value: "Fatto", label: "Gata" }, { value: "Da rifare", label: "Da rifare" }]);
  });
});

describe("CampiModuloLettura: chi rilegge un documento scritto", () => {
  const valore = (etichetta: string, p: Partial<ValoreCampo> = {}): ValoreCampo[] =>
    [{ chiave: "misure", etichetta, tipo: "text", valore: "30 cm", stampa: "interno", ...p }];

  it("fuori dal contenitore (ufficio, PDF) si legge l'etichetta come è salvata", () => {
    render(<CampiModuloLettura valori={valore("Misure da ricontrollare")} />);
    expect(screen.getByText("Misure da ricontrollare")).toBeInTheDocument();
  });
  it("in cantiere si legge tradotta, se il modulo ha la traduzione di QUEL testo", () => {
    render(<TestiModuloProvider schemi={[schema([campo])]}><CampiModuloLettura valori={valore("Misure da ricontrollare")} /></TestiModuloProvider>);
    expect(screen.getByText("Măsuri de verificat")).toBeInTheDocument();
  });
  it("un campo rinominato nel modulo non riscrive l'etichetta del documento di prima", () => {
    const rinominato = { ...campo, etichetta: "Misure definitive", etichette: { ro: "Măsuri finale" } };
    render(<TestiModuloProvider schemi={[schema([rinominato])]}><CampiModuloLettura valori={valore("Misure da ricontrollare")} /></TestiModuloProvider>);
    // Niente rumeno: quel testo non ha traduzione. L'operaio vede quello che c'era davvero nel rapportino.
    expect(screen.getByText("Misure da ricontrollare")).toBeInTheDocument();
    expect(screen.queryByText("Măsuri finale")).toBeNull();
  });
  it("il valore salvato non si tocca: si traduce la risposta di una tendina, non il testo scritto a mano", () => {
    const tendina = { ...campo, etichetta: "Esito", opzioni: ["Fatto"], opzioni_lingue: { Fatto: { ro: "Gata" } }, etichette: { ro: "Rezultat" } };
    render(
      <TestiModuloProvider schemi={[schema([tendina])]}>
        <CampiModuloLettura valori={valore("Esito", { tipo: "select", valore: "Fatto" })} />
      </TestiModuloProvider>,
    );
    expect(screen.getByText("Rezultat")).toBeInTheDocument();
    expect(screen.getByText("Gata")).toBeInTheDocument();
  });
});
