import { describe, expect, it } from "vitest";
import { suggestedComputoChapter } from "@/lib/preventivi/wizardAiDraft";

describe("capitolo dei tramezzi senza dedurre il materiale", () => {
  it.each([
    ["Nuovi tramezzi", "Tramezzi e divisori"],
    ["Realizzazione tramezzi interni", "Tramezzi e divisori"],
    ["Tramezzi in mattoni", "Tramezzi e divisori"],
    ["Tramezzi in cartongesso", "Cartongesso e controsoffitti"],
    ["Controsoffitto in cartongesso", "Cartongesso e controsoffitti"],
    ["Demolizione tramezzi", "Demolizioni e smaltimenti"],
    ["Tramezzi in blocchi di calcestruzzo", "Opere in calcestruzzo"],
  ])("%s → %s", (titolo, capitolo) => {
    expect(suggestedComputoChapter(titolo)).toBe(capitolo);
  });
});
