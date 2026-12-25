import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const changelogSource = readFileSync("src/components/changelog/ChangelogDrawer.tsx", "utf8");
const silvioSource = readFileSync("src/components/silvio/SilvioBellPopover.tsx", "utf8");

describe("topbar icon distinctness", () => {
  it("keeps changelog and Silvio triggers visually different", () => {
    expect(changelogSource).toContain("<Megaphone className=");
    expect(changelogSource).not.toContain("<Sparkles className=\"h-[18px]");
    expect(silvioSource).toContain("<Sparkles className={cn(");
  });
});
