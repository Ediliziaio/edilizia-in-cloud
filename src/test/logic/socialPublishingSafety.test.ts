import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  parseSocialBulkCsv,
  preparaRigaSocial,
  SOCIAL_LIVE_PUBLISHING_ENABLED,
  validateSocialDraft,
  type SocialPlatformRule,
} from "@/lib/social/publishing";

const rules: SocialPlatformRule[] = [
  {
    id: "facebook",
    name: "Facebook",
    maxChars: 63206,
    hashtagsMax: 10,
    contentTypes: ["post", "story", "reel", "carosello"],
    schedulingSupport: "native",
    videoOnly: false,
  },
  {
    id: "instagram",
    name: "Instagram",
    maxChars: 2200,
    hashtagsMax: 30,
    contentTypes: ["post", "story", "reel", "carosello"],
    schedulingSupport: "native",
    videoOnly: false,
    minScheduleDelayMinutes: 10,
    maxScheduleDays: 75,
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    maxChars: 3000,
    hashtagsMax: 5,
    contentTypes: ["post", "carosello", "video"],
    schedulingSupport: "draft_only",
    videoOnly: false,
  },
  {
    id: "youtube",
    name: "YouTube",
    maxChars: 5000,
    hashtagsMax: 15,
    contentTypes: ["video"],
    schedulingSupport: "video_only",
    videoOnly: true,
  },
];

describe("social publishing safety", () => {
  it("does not allow live publish when no selected platform is connected", () => {
    const result = validateSocialDraft(
      {
        selectedPlatforms: ["facebook", "instagram"],
        connectedPlatformIds: [],
        contentType: "post",
        fallbackText: "Post di prova",
        textByPlatform: {},
        hashtags: ["#cantiere"],
        mediaUrl: "https://example.com/image.jpg",
        publishNow: true,
        scheduledAt: new Date("2026-05-23T09:00:00.000Z"),
        now: new Date("2026-05-23T08:00:00.000Z"),
        livePublishingEnabled: true,
      },
      rules,
    );

    expect(result.canPublishLive).toBe(false);
    expect(result.canSaveDraft).toBe(true);
    expect(result.errors).toContain("Nessuna delle piattaforme scelte può pubblicare adesso: salva il post come bozza.");
    expect(result.demoSelectedPlatforms).toEqual(["facebook", "instagram"]);
  });

  it("blocks platform limit violations before saving a publishable post", () => {
    const result = validateSocialDraft(
      {
        selectedPlatforms: ["linkedin", "youtube"],
        connectedPlatformIds: ["linkedin", "youtube"],
        contentType: "video",
        fallbackText: "A".repeat(3200),
        textByPlatform: {},
        hashtags: ["#uno", "#due", "#tre", "#quattro", "#cinque", "#sei"],
        mediaUrl: "",
        publishNow: false,
        scheduledAt: new Date("2026-05-23T10:00:00.000Z"),
        now: new Date("2026-05-23T08:00:00.000Z"),
        livePublishingEnabled: true,
      },
      rules,
    );

    expect(result.canPublishLive).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        "LinkedIn: il testo supera i 3000 caratteri.",
        "LinkedIn permette al massimo 5 hashtag.",
        "YouTube richiede un file video prima della pubblicazione.",
      ]),
    );
    expect(result.warnings).toContain("LinkedIn non si programma da qui: salva il post come bozza e pubblicalo a mano.");
  });

  it("marks invalid CSV dates as row errors instead of throwing", () => {
    expect(() =>
      parseSocialBulkCsv(
        "piattaforme,testo,hashtag,data_ora,immagine_url\ninstagram,\"Post con data errata\",#test,not-a-date,",
        rules,
      ),
    ).not.toThrow();

    const [row] = parseSocialBulkCsv(
      "piattaforme,testo,hashtag,data_ora,immagine_url\ninstagram,\"Post con data errata\",#test,not-a-date,",
      rules,
      new Date("2026-05-23T08:00:00.000Z"),
    );

    expect(row.status).toBe("error");
    expect(row.errorMsg).toBe("Data non valida (formato: YYYY-MM-DDTHH:MM)");
    expect(row.scheduled_at).toBe("2026-05-24T08:00:00.000Z");
  });

  it("has live publishing enabled (real Meta publisher wired via social-publish)", () => {
    expect(SOCIAL_LIVE_PUBLISHING_ENABLED).toBe(true);
  });

  it("keeps the social manager honest about local/demo-only surfaces", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/pages/azienda/marketing/SocialManagerBeta.tsx"),
      "utf8",
    );

    expect(source).toContain("Publisher live non attivo");
    // La bozza va nel database, non nel browser: «locale» era falso (24/09/2026).
    expect(source).toContain("Salva bozza");
    expect(source).not.toContain("Salva bozza locale");
    expect(source).toContain("Galleria demo");
    expect(source).toContain("Messaggi di prova della Demo Azienda");
    expect(source).toContain("Griglia dimostrativa");
    expect(source).toContain("/azienda/marketing/pubblicita?tab=creativita");
    expect(source).not.toContain("Visibile sulle tue pagine.");
  });
});

describe("Programmazione CSV", () => {
  const now = new Date("2026-01-01T10:00:00Z");
  const fb = { platform_id: "facebook", page_id: "a" };
  const ig = { platform_id: "instagram", page_id: "b" };
  const riga = (social: string, quando = "2026-01-02T10:00:00Z", url = "") =>
    parseSocialBulkCsv("piattaforme,testo,hashtag,data_ora,immagine_url\n" + social + ",Cantiere,, " + quando + "," + url, rules, now)[0];
  it("non elimina in silenzio le destinazioni sconosciute o scollegate", () => {
    expect(riga("facebook;ignoto").status).toBe("error");
    expect(preparaRigaSocial(riga("facebook;instagram"), rules, [fb], now).status).toBe("error");
  });
  it("non programma nel passato, su pagine ambigue o con media non validi", () => {
    expect(preparaRigaSocial(riga("facebook", "2025-12-01T11:00"), rules, [fb], now).status).toBe("error");
    expect(preparaRigaSocial(riga("facebook"), rules, [fb, { ...fb, page_id: "c" }], now).status).toBe("error");
    expect(preparaRigaSocial(riga("instagram"), rules, [ig], now).status).toBe("error");
    expect(preparaRigaSocial(riga("instagram", undefined, "http://example.org/a.jpg"), rules, [ig], now).status).toBe("error");
  });
  it("fissa entrambe le destinazioni e rimuove i doppioni", () => {
    const post = preparaRigaSocial(riga("facebook;instagram;facebook", undefined, "https://example.org/a.jpg"), rules, [fb, ig], now);
    expect(post.platforms).toEqual(["facebook", "instagram"]);
    expect(post.targetPageIds).toEqual({ facebook: "a", instagram: "b" });
  });
});
