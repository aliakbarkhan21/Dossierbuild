/** The browser keeps one working document. Only profile and design travel in a backup. */
import { LIST_SECTIONS, SKILL_LEVELS, type Design, type Profile } from "../lib/types";
import { blankProfile, options } from "./defaults";
import { fonts } from "./design";

export interface BrowserDraft {
  profile: Profile;
  design: Design;
  sample: boolean;
  revision: number;
  updatedAt: number;
}

const PREFIX = {
  experience: "exp", projects: "prj", education: "edu", skills: "skg",
  certifications: "crt", awards: "awd", achievements: "ach", sections: "cus",
};

/** As in core/storage.py, claim ids in document order, including nested bullets.
 * Run inside the editor's mutation so the new row is stable from its first render. */
export function ensureIds(profile: Profile): void {
  const seen = new Set<string>();
  function claim(row: { id: string }, prefix: string) {
    while (!row.id || seen.has(row.id)) {
      const bytes = crypto.getRandomValues(new Uint8Array(3));
      row.id = prefix + "_" + Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
    }
    seen.add(row.id);
  }
  profile.summary.id ||= "sum_main";
  claim(profile.summary, "blt");
  for (const link of profile.basics.links) claim(link, "lnk");
  for (const section of LIST_SECTIONS) {
    for (const entry of profile[section]) {
      // Custom sections share the design's namespace with built-in headings.
      // A hand-edited backup must never let one replace "experience", etc.
      if (section === "sections" && !/^cus_[a-zA-Z0-9_-]{1,76}$/.test(entry.id)) entry.id = "";
      claim(entry, PREFIX[section]);
      if ("bullets" in entry) for (const bullet of entry.bullets) claim(bullet, "blt");
    }
  }
}

// Check the complete shape before touching the open draft. A corrupt local
// record must surface as an error so we never overwrite it on startup.
type Check = (value: unknown) => boolean;
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function fields(checks: Record<string, Check>): Check {
  const entries = Object.entries(checks);
  return (v) => object(v) && Object.keys(v).every((key) => Object.hasOwn(checks, key))
    && entries.every(([key, check]) => check(v[key]));
}
const list = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const string = (v: unknown) => typeof v === "string";
const strings = list(string);
const date: Check = (v) => v === null || string(v);
const id: Check = (v) => string(v) && /^[\w-]{0,80}$/.test(v);
const block = fields({ id, text: string, tags: strings });
const bullets = list(block);
const employmentTypes = new Set([
  "Internship", "Placement", "Part-time", "Full-time", "Freelance", "Volunteer", "Research", "Other",
]);
const profile = fields({
  schema_version: (v) => v === blankProfile.schema_version,
  basics: fields({
    name: string, headline: string, email: string, phone: string, location: string,
    links: list(fields({ id, label: string, url: string })), photo: (v) => v === "",
  }),
  summary: block,
  experience: list(fields({
    id, role: string, organisation: string, location: string, start: date, end: date, bullets,
    employment_type: (v) => string(v) && employmentTypes.has(v),
  })),
  projects: list(fields({
    id, name: string, tagline: string, tech: strings, url: string, start: date, end: date, bullets,
  })),
  education: list(fields({
    id, institution: string, credential: string, location: string, start: date, end: date,
    grade: string, coursework: strings, bullets,
  })),
  skills: list(fields({
    id, label: string, items: strings, tags: strings,
    levels: (v) => v === undefined || (object(v) && Object.values(v).every((level) =>
      typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= SKILL_LEVELS)),
  })),
  certifications: list(fields({ id, name: string, issuer: string, issued: date, url: string })),
  awards: list(fields({ id, title: string, awarded_by: string, date, note: string })),
  achievements: list(fields({ id, title: string, context: string, date, note: string })),
  sections: list(fields({ id, title: string, text: string, bullets })),
} satisfies Record<keyof Profile, Check>);

// Only catalog keys are accepted. User content can change the heading text,
// never the CSS values we use for fonts, colour or paper measurements.
const choice = (menu: object): Check => value => string(value) && Object.hasOwn(menu, value);
const sectionKey = (v: unknown) => string(v) &&
  (Object.hasOwn(options.sections, v) || /^cus_[a-zA-Z0-9_-]{1,76}$/.test(v));
const sections: Check = v => Array.isArray(v) && v.every(sectionKey) && new Set(v).size === v.length;
const design = fields({
  template: choice(options.templates), layout: choice(options.layouts),
  page: choice(options.pages), accent: choice(options.accents), fonts: choice(fonts),
  margin: choice(options.margins), leading: choice(options.leading), date_format: choice(options.dates),
  scale: v => typeof v === "number" && Number.isInteger(v) && v >= options.scale[0] && v <= options.scale[1],
  order: sections, hidden: sections,
  labels: v => object(v) && Object.entries(v).every(([k, label]) =>
    sectionKey(k) && string(label) && label.length <= 60),
  show_links: v => typeof v === "boolean", show_headline: v => typeof v === "boolean",
  margin_custom_mm: v => v === null, focus: v => v === "",
  show_photo: v => v === false, show_page_numbers: v => v === false,
} satisfies Record<keyof Design, Check>);

const FORMAT = "dossierbuild-browser-v1";
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const isBackup = fields({ format: (v) => v === FORMAT, profile, design });

export function serializeBackup({ profile, design }: BrowserDraft): string {
  return JSON.stringify({ format: FORMAT, profile, design }, null, 2);
}

export function parseBackup(text: string): Pick<BrowserDraft, "profile" | "design"> {
  if (new Blob([text]).size > MAX_BACKUP_BYTES) throw new Error("Choose a backup up to 5 MB.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Could not read this file. Choose an editable Dossierbuild backup.");
  }
  if (!isBackup(data)) throw new Error("This file is not a compatible Dossierbuild browser backup.");
  const { profile, design } = data as Pick<BrowserDraft, "profile" | "design">;
  ensureIds(profile);
  return { profile, design };
}

export class DraftConflictError extends Error {
  constructor() {
    super("Another tab changed this draft. Download a backup of your edits before reloading.");
  }
}

const STORE = "draft";
const nonNegativeInteger: Check = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isDraft = fields({
  profile, design, sample: (v) => typeof v === "boolean",
  revision: nonNegativeInteger, updatedAt: nonNegativeInteger,
} satisfies Record<keyof BrowserDraft, Check>);

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("dossierbuild-browser", 1);
    request.onupgradeneeded = () => {
      // Generated keys keep increasing after deletion, so a stale tab cannot
      // mistake a new document for a previous one with the same revision.
      request.result.createObjectStore(STORE, { keyPath: "revision", autoIncrement: true });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

type Change = { revision: number; draft: BrowserDraft | null };

/** The read, revision check and replacement share one transaction so two tabs
 * cannot both save the same revision. A failed add rolls back the deletion. */
async function transact(change?: Change): Promise<BrowserDraft | null> {
  const db = await openDatabase();
  try {
    return await new Promise<BrowserDraft | null>((resolve, reject) => {
      const tx = db.transaction(STORE, change ? "readwrite" : "readonly");
      const store = tx.objectStore(STORE);
      let result: BrowserDraft | null = null;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error("Browser storage was interrupted."));

      const read = store.openCursor();
      read.onsuccess = () => {
        try {
          const cursor = read.result;
          if (cursor && (!isDraft(cursor.value) || cursor.key === 0)) {
            throw new Error("Cannot open this browser draft safely. Your saved data has been left untouched.");
          }
          if (!change) {
            result = cursor?.value ?? null;
            if (result) ensureIds(result.profile);
            return;
          }
          if ((cursor?.key ?? 0) !== change.revision) throw new DraftConflictError();
          cursor?.delete();
          if (change.draft) {
            const { profile, design, sample } = change.draft;
            const next = { profile, design, sample, updatedAt: Date.now() };
            const add = store.add(next);
            add.onsuccess = () => { result = { ...next, revision: Number(add.result) }; };
          }
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  } finally {
    db.close();
  }
}

export function readDraft(): Promise<BrowserDraft | null> {
  return transact();
}

export async function writeDraft(draft: BrowserDraft): Promise<BrowserDraft> {
  if (!isDraft(draft)) throw new Error("Cannot save an incompatible draft.");
  const saved = await transact({ revision: draft.revision, draft });
  return saved!;
}

export async function deleteDraft(revision: number): Promise<void> {
  await transact({ revision, draft: null });
}
