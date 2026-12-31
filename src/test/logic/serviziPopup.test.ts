import { describe, expect, it } from "vitest";
import {
  fotoPopup,
  testiPopup,
  applicaCopy,
  perSettore,
} from "../../modules/servizi/configPopup";
import { iniziale, type Scheda } from "../../modules/servizi/modello";
const s: Scheda = {
  ...iniziale().schede.find((scheda) => scheda.id === "marketing")!,
  titolo: "Marketing",
  foto: 4,
  copertina: "/catalogo.jpg",
  popup: {
    titolo: "Promuovi i tuoi lavori",
    foto: 0,
    invia: "Chiedi un piano",
    passi: ["", "Controlla i dati"],
    voci: { "Gestione social": { invia: "Parla con il team" } },
  },
};
describe("Personalizzazione popup azienda", () => {
  it("distingue il pulsante specifico da quello generale", () => {
    expect(testiPopup(s, "Gestione social").invia).toBe("Parla con il team");
    expect(testiPopup(s, "Campagne pubblicitarie").invia).toBe(
      "Chiedi un piano",
    );
  });
  it("usa testi predefiniti per i campi vuoti", () => {
    const t = testiPopup({ ...s, popup: { titolo: "  ", invia: " " } }, "");
    expect(t.titolo).toBe("Marketing");
    expect(t.invia).toBe("Richiedi un contatto");
    expect(testiPopup(s, "").passi[0]).toContain("ricevuta");
    expect(testiPopup(s, "").passi[1]).toBe("Controlla i dati");
  });
  it("distingue copertina dedicata, foto del catalogo e immagine caricata", () => {
    expect(fotoPopup(s, "").foto).toBe(0);
    expect(fotoPopup({ ...s, popup: undefined }, "").copertina).toBe(
      "/catalogo.jpg",
    );
    const immagine = "data:image/webp;base64,abc";
    expect(fotoPopup({ ...s, popup: { immagine } }, "").copertina).toBe(
      immagine,
    );
    expect(
      fotoPopup({ ...s, popup: { immagine: "https://example.org/a.jpg" } }, "")
        .copertina,
    ).toBe("/catalogo.jpg");
  });
  it("mantiene la copertina ENEA di serie", () =>
    expect(
      fotoPopup(
        { ...s, id: "enea", popup: undefined, copertina: "" },
        "Serramenti e infissi",
      ).copertina,
    ).toContain("serramenti"));
});

describe("Assistente AI locale", () => {
  const voce = "Gestione social";
  const popup = applicaCopy(s.popup!, "serramenti", voce, {
    titolo: "Nuovi infissi",
    descrizione: "Mostra gli infissi installati",
  });
  const demo = { ...s, popup };
  it("isola i testi per settore e conserva il testo generale", () => {
    expect(testiPopup(perSettore(demo, "serramenti"), voce).titolo).toBe(
      "Nuovi infissi",
    );
    expect(perSettore(demo, "tetti")).toBe(demo);
    expect(perSettore(demo, undefined)).toBe(demo);
    expect(testiPopup(s, voce).titolo).toBe("Promuovi i tuoi lavori");
  });
  it("mantiene il pulsante escluso dalla selezione", () => {
    expect(testiPopup(perSettore(demo, "serramenti"), voce).invia).toBe(
      "Parla con il team",
    );
  });
  it("non sovrascrive le altre prestazioni o i settori quando si aggiorna la base", () => {
    const p = applicaCopy(popup, "", "Campagne pubblicitarie", {
      invia: "Richiedi la campagna",
      titolo: "Nuovo titolo",
    });
    const x = perSettore({ ...s, popup: p }, "serramenti");
    expect(testiPopup(x, voce).titolo).toBe("Nuovi infissi");
    expect(testiPopup(x, "Campagne pubblicitarie").invia).toBe(
      "Richiedi la campagna",
    );
    expect(x.popup?.voci?.[voce]?.descrizione).toBe(
      "Mostra gli infissi installati",
    );
    expect(p.titolo).toBe("Nuovo titolo");
  });
});
import { soloContatto, datiContatto } from "../../modules/servizi/contatto";
describe("Richieste di contatto", () => {
  it.each(["legale", "fisco", "marketing", "sito", "numeri", "incassi"])(
    "semplifica %s",
    (id) => expect(soloContatto({ ...s, id })).toBe(true),
  );
  it.each(["enea", "visure", "rischio", "invii"])(
    "mantiene il modulo di %s",
    (id) => expect(soloContatto({ ...s, id })).toBe(false),
  );
  it("invia solo il recapito scelto", () =>
    expect(datiContatto(" Demo ", "Email", "prova@example.test", "")).toEqual({
      Tipo: "Richiesta di contatto",
      Referente: "Demo",
      Email: "prova@example.test",
      Nota: "",
    }));
});
