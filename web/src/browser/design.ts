import { plain } from "../lib/markup";
import type { Design, Profile } from "../lib/types";
import { options } from "./defaults";

// Every face resolves on the device. No font service or file download at print time.
const serif = '"Source Serif 4", Georgia, "Times New Roman", serif';
const sans = "Inter, Arial, Helvetica, sans-serif";
const times = '"Times New Roman", Times, serif';
export const fonts = {
  serif_sans: ["Serif & Sans", serif, sans],
  sans: ["All sans", sans, sans],
  book: ["Book serif", serif, serif],
  times: ["Times New Roman", times, times],
  technical: ["Technical", 'Menlo, Consolas, monospace', sans],
} as const;

export type Template = keyof typeof options.templates;
const columns: Record<Template, string[]> = {
  classic: [], compact: [], executive: [], minimal: [], gazette: [],
  modern: ["skills", "education", "certifications", "awards", "achievements"],
  sidebar: ["skills", "certifications"],
  editorial: ["skills", "certifications"],
  boardroom: ["skills", "certifications", "awards"],
  atelier: ["education", "skills", "certifications", "awards"],
};

export function sideColumn(key: string) {
  return columns[key as Template];
}

// The same order drives the controls, screen preview, thumbnails and print.
// Keep empty sections in the controls so users can plan a blank résumé.
export function sectionGroups(profile: Profile, design: Design) {
  const names = new Map<string, string>(Object.entries(options.sections));
  for (const { id, title } of profile.sections) names.set(id, plain(title).trim() || "Other");
  const keys = [...new Set([...design.order, ...names.keys()])].filter(k => names.has(k));
  const side = sideColumn(design.template);
  return {
    names, keys,
    main: keys.filter(key => !side.includes(key)),
    side: keys.filter(key => side.includes(key)),
  };
}

export function measurements(design: Design) {
  const [, width, height] = options.pages[design.page as keyof typeof options.pages];
  const [, heading, body] = fonts[design.fonts as keyof typeof fonts];
  return {
    width, height, heading, body,
    accent: options.accents[design.accent as keyof typeof options.accents][1],
    margin: options.margins[design.margin as keyof typeof options.margins][1],
    leading: options.leading[design.leading as keyof typeof options.leading][1],
    pt: 10.5 * design.scale / 100,
  };
}
