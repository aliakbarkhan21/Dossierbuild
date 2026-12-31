import { produce } from "immer";
import { describe, expect, it, vi } from "vitest";

import { blankProfile, defaultDesign, sampleProfile } from "./defaults";
import {
  deleteDraft, ensureIds, MAX_BACKUP_BYTES, parseBackup, readDraft, serializeBackup,
  writeDraft, type BrowserDraft,
} from "./draft";

function example(): BrowserDraft {
  return {
    profile: structuredClone(sampleProfile),
    design: { ...defaultDesign, page: "letter" },
    sample: true,
    revision: 10,
    updatedAt: 1000,
  };
}

describe("browser row identity", () => {
  it("assigns missing ids before first render and keeps them during editing", () => {
    const next = produce(blankProfile, (p) => {
      p.summary.id = "";
      p.sections.push({
        id: "", title: "Speaking", text: "",
        bullets: [{ id: "", text: "Demo", tags: [] }],
      });
      p.basics.links.push({ id: "", label: "Portfolio", url: "" });
      ensureIds(p);
    });
    expect(next.summary.id).toBe("sum_main");
    expect(next.basics.links[0]?.id).toMatch(/^lnk_[a-f0-9]{6}$/);
    expect(next.sections[0]?.id).toMatch(/^cus_[a-f0-9]{6}$/);
    expect(next.sections[0]?.bullets[0]?.id).toMatch(/^blt_[a-f0-9]{6}$/);
    expect(produce(next, ensureIds)).toBe(next);
  });

  it("preserves the first claimant when a bullet reuses an entry id", () => {
    const { profile } = example();
    const entry = profile.experience[0]!;
    const id = entry.id;
    const bullet = entry.bullets[0]!;
    bullet.id = id;
    ensureIds(profile);
    expect(entry.id).toBe(id);
    expect(bullet.id).toMatch(/^blt_/);
  });
});

describe("editable backups", () => {
  it("round-trips the full profile and design without storage metadata", () => {
    const draft = example();
    draft.profile.basics.name = "Amélie & <b>Zohra</b>";
    draft.profile.skills[0]!.levels = { TypeScript: 4 };
    const backup = serializeBackup(draft);
    expect(parseBackup(backup)).toEqual({ profile: draft.profile, design: draft.design });
    expect(Object.keys(JSON.parse(backup)).sort()).toEqual(["design", "format", "profile"]);
  });

  it("restores customized templates, hidden sections and Unicode headings", () => {
    const draft = example();
    draft.profile.sections.push({ id: "cus_abc", title: "Extras", text: "Talks", bullets: [] });
    draft.design = {
      ...draft.design, template: "editorial", accent: "forest", page: "b5", fonts: "technical",
      layout: "rail", margin: "wide", leading: "airy", scale: 115, date_format: "numeric",
      labels: { cus_abc: "Événements & conférences" }, order: ["cus_abc", "experience"],
      hidden: ["skills"], show_headline: false, show_links: false,
    };
    expect(parseBackup(serializeBackup(draft)).design).toEqual(draft.design);
  });

  it("rejects untrusted style values and invalid section keys", () => {
    for (const patch of [
      { fonts: "url(https://example.com)" }, { template: "constructor" }, { accent: "__proto__" },
      { leading: "inherit" }, { layout: "none" }, { scale: 87 }, { scale: 115.5 },
      { order: ["experience", "experience"] }, { hidden: ["toString"] }, { labels: { skills: "x".repeat(61) } },
    ]) {
      const draft = example();
      Object.assign(draft.design, patch);
      expect(() => parseBackup(serializeBackup(draft))).toThrow(/backup/);
    }
  });

  it("keeps custom headings separate from built-in sections on import", () => {
    const draft = example();
    draft.profile.sections.push({ id: "experience", title: "Languages", text: "Urdu", bullets: [] });
    const { profile } = parseBackup(serializeBackup(draft));
    expect(profile.sections.at(-1)?.id).toMatch(/^cus_[a-f0-9]{6}$/);
    expect(profile.experience).toEqual(draft.profile.experience);
  });

  it("rejects incomplete, unsupported and malformed files before replacing the draft", () => {
    const file = JSON.parse(serializeBackup(example()));
    for (const data of [
      null, [], file.profile,
      { ...file, format: "future" },
      { ...file, profile: { ...file.profile, schema_version: 1000 } },
      { ...file, design: { ...file.design, page: "unknown" } },
      { ...file, design: { ...file.design, labels: { unknown: "other" } } },
      { ...file, design: { ...file.design, margin_custom_mm: "12mm" } },
    ]) expect(() => parseBackup(JSON.stringify(data))).toThrow(/backup/);
    expect(() => parseBackup("{")).toThrow(/backup/);
    expect(() => parseBackup("x".repeat(MAX_BACKUP_BYTES + 1))).toThrow(/5 MB/);
  });

  it("checks nested fields including photo, bullet, tag and skill level data", () => {
    for (const edit of [
      { photo: "photo.jpg" }, { bullet: { text: {} } },
      { tags: [42] }, { levels: { TypeScript: 8 } }, { extra: true },
    ]) {
      const file = JSON.parse(serializeBackup(example()));
      const p = file.profile;
      if (edit.photo) p.basics.photo = edit.photo;
      if (edit.bullet) Object.assign(p.experience[0].bullets[0], edit.bullet);
      if (edit.tags) p.summary.tags = edit.tags;
      if (edit.levels) p.skills[0].levels = edit.levels;
      if (edit.extra) p.basics.unrecognized = "unexpected";
      expect(() => parseBackup(JSON.stringify(file))).toThrow(/backup/);
    }
  });
});

it("reports storage refusal instead of showing an empty or saved draft", async () => {
  const blocked = new Error("Storage blocked");
  vi.stubGlobal("indexedDB", { open: () => { throw blocked; } });
  try {
    await expect(readDraft()).rejects.toBe(blocked);
    await expect(writeDraft(example())).rejects.toBe(blocked);
    await expect(deleteDraft(1)).rejects.toBe(blocked);
  } finally {
    vi.unstubAllGlobals();
  }
});
