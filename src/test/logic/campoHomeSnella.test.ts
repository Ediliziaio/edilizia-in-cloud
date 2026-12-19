import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * La Home e il menu dell'operaio sul telefono: niente blocchi nascosti col CSS ma montati (ognuno faceva le sue
 * richieste a vuoto a ogni apertura), niente voci già presenti nella barra in basso.
 */
const leggi = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("Home: i blocchi che il telefono non mostra non si montano", () => {
  const home = leggi("src/pages/campo/CampoHome.tsx");

  it("assistente e mini calendario solo da tablet in su", () => {
    expect(home).toContain("{!isMobile && isOperaio && <AssistenteCampoOperaio />}");
    expect(home).toContain("{!isMobile && <MiniCalendarioCampo />}");
    expect(home).not.toMatch(/<div className="hidden md:block"><(?:AssistenteCampoOperaio|MiniCalendarioCampo)/);
  });

  it("anche sul telefono operai e tecnici vedono il programma e il vecchio elenco è solo un fallback per gli operai", () => {
    expect(home).toContain("{(isOperaio || isTecnico) && <MioProgramma />}");
    expect(home).toContain("<MieiCantieriProgrammati fallback={isOperaio ? <CantieriAssegnati /> : null} />");
    expect(home.match(/<CantieriAssegnati\s*\/>/g)).toHaveLength(1);
    expect(leggi("src/components/campo/MieiCantieriProgrammati.tsx")).toMatch(/if\s*\(q.data\s*===\s*null\)\s*return\s*<>\{fallback\}<\/>/);
  });

  it("il badge del ruolo c'è solo per il capocantiere (il resto lo dice già la testata)", () => {
    expect(home).toContain("{isOperaio && isCapocantiere && (");
    expect(home).not.toContain('{isOperaio ? (isCapocantiere ? "Capocantiere" : "Operaio") : "Sub"}');
  });

  it("i due promemoria dei rapportini vengono dal loro file, con la gestione dell'errore", () => {
    expect(home).toContain('from "@/components/campo/RapportiniDaFare"');
    expect(home).not.toContain("function RapportiniDaCompilareOggi");
  });
});

describe("Menu App: senza le voci già in barra e senza ricerca", () => {
  const menu = leggi("src/pages/campo/CampoMenu.tsx");

  it("Dashboard, Calendario, Timbratura, Chat e Impostazioni stanno in barra o in testata", () => {
    for (const voce of ['label: "Dashboard"', 'label: "Calendario"', 'label: "Timbratura"', 'label: "Chat"', 'label: "Impostazioni"']) {
      expect(menu, voce).not.toContain(voce);
    }
  });

  it("non c'è la ricerca delle app (una dozzina di icone si leggono)", () => {
    expect(menu).not.toContain("Cerca app");
  });

  it("il subappaltatore apre i documenti dal percorso unico (che sceglie la pagina per ruolo)", () => {
    expect(menu).not.toContain("/campo/sub/documenti");
    expect(menu).toContain('url: "/campo/documenti"');
  });

  it("le voci che servono ci sono ancora", () => {
    for (const voce of ["Attività", "Avanzamento", "Merce presa", "Presenze", "Cedolini", "Documenti", "Segnala"]) {
      expect(menu, voce).toContain(`label: "${voce}"`);
    }
    expect(menu).not.toContain('url: "/campo/sicurezza"');
  });

  it("il rapportino non ha una voce doppia: si scrive dal cantiere (e lì si detta a voce)", () => {
    expect(menu).not.toContain('label: "Rapportino vocale"');
    expect(leggi("src/components/layouts/CampoLayout.tsx")).not.toContain('title: "Rapportino Vocale"');
  });
});

describe("Un menu solo: niente griglie che ripetono il menu", () => {
  it("la Home non ha più le «Azioni rapide» (stavano già nel menu Altro e nella sidebar)", () => {
    const home = leggi("src/pages/campo/CampoHome.tsx");
    expect(home).not.toContain("<AccesaoRapido");
    expect(home).not.toContain("Azioni rapide</p>");
  });

  it("la barra in basso dice cosa c'è dentro: «Altro», non «App»", () => {
    const barra = leggi("src/components/campo/CampoBottomNav.tsx");
    expect(barra).toContain('label: "Altro"');
    expect(barra).not.toContain('label: "App"');
  });

  it("Merce presa resta raggiungibile anche da desktop (sidebar), ora che la Home non la ripete", () => {
    expect(leggi("src/components/layouts/CampoLayout.tsx")).toContain('title: "Merce presa", url: "/campo/merce"');
  });
});

it("rende accessibili anche da desktop le sezioni della ditta presenti nel menu mobile", () => {
  const layout = leggi("src/components/layouts/CampoLayout.tsx");
  const ditta = layout.split("const subItems:")[1].split("const navItems:")[0];
  const operaio = layout.split("const operaioItems:")[1].split("const subItems:")[0];
  const mobile = leggi("src/pages/campo/CampoMenu.tsx").split("const subSections:")[1];
  for (const voce of ["contratti", "ordini-servizio", "operai-ditta", "interventi"]) {
    const url = `"/campo/${voce}"`;
    expect(mobile).toContain(url);
    expect(ditta).toContain(url);
    if (voce !== "interventi") expect(operaio).not.toContain(url);
  }
});
