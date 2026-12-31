/** One document tree for all templates. Both the live preview and the print dialog use this tree. */
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { plain } from "../lib/markup";
import { SKILL_LEVELS, type Design, type Education, type Experience, type Profile, type Project, type TextBlock } from "../lib/types";
import { measurements, sectionGroups } from "./design";
import "./document.css";

// The editor stores literal text with just six possible formatting markers.
// Only create these three React elements. Even a pasted HTML tag is text.
function rich(value: string): ReactNode {
  if (!value.includes("<")) return value;
  const marks: string[] = [];
  return value.split(/(<\/?[biu]>)/).map((part, i) => {
    if (i % 2) {
      if (part.startsWith("</")) {
        const from = marks.lastIndexOf(part[2]!);
        if (from >= 0) marks.splice(from);
      } else if (!marks.includes(part[1]!)) {
        marks.push(part[1]!);
      }
      return null;
    }
    let text: ReactNode = part;
    if (marks.includes("u")) text = <u>{text}</u>;
    if (marks.includes("i")) text = <i>{text}</i>;
    if (marks.includes("b")) text = <b>{text}</b>;
    return <Fragment key={i}>{text}</Fragment>;
  });
}

function link(label: string, address: string) {
  const text = rich(label);
  const value = plain(address).trim();
  if (!value || /[\x00-\x1f]/.test(value)) return text;
  const absolute = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : "https://" + value.replace(/^\/+/, "");
  try {
    const url = new URL(absolute);
    if (["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) {
      return <a href={url.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{text}</a>;
    }
  } catch {
    // Keep the label visible as the user types an incomplete address.
  }
  return text;
}

function shortUrl(url: string) {
  return plain(url).trim().replace(/^(https?:\/\/)?(www\.)?/i, "").replace(/\/+$/, "");
}

function Contact({ basics, showLinks }: { basics: Profile["basics"]; showLinks: boolean }) {
  const seen = new Set<string>();
  function row(items: [string, string][]) {
    const contacts = items.map(([label, url]) => {
      const key = plain(label).trim().toLowerCase();
      if (!key || seen.has(key)) return null;
      seen.add(key);
      return <li key={key}>{link(label, url)}</li>;
    });
    return contacts.some(Boolean) && <ul>{contacts}</ul>;
  }
  const email = plain(basics.email).trim();
  const phone = plain(basics.phone).trim();
  return <>
    {row([[email, "mailto:" + email], [phone, "tel:" + phone.replace(/[^\d+]/g, "")], [basics.location, ""]])}
    {showLinks && row(basics.links.map(({ label, url }) => [label.trim() || shortUrl(url), url]))}
  </>;
}

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

function date(value: string | null, design: Design) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value ?? "");
  if (!match) return value ?? "";
  const [, year, month] = match;
  return design.date_format === "numeric" ? `${month}/${year}` : `${months[Number(month) - 1]} ${year}`;
}

function dates({ start, end }: Experience | Education | Project, design: Design) {
  if (!start) return date(end, design);
  if (!end && !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(start)) return start;
  return `${date(start, design)} - ${end ? date(end, design) : "Present"}`;
}

function bullets(blocks: TextBlock[]) {
  const lines = blocks.filter(b => plain(b.text).trim());
  return lines.length > 0 && <ul className="cv-bullets">
    {lines.map(b => <li key={b.id}>{rich(b.text)}</li>)}
  </ul>;
}

function entry(item: Experience | Education | Project, design: Design) {
  const [title, subtitle] = "role" in item ? [item.role, item.organisation]
    : "credential" in item ? [item.credential, item.institution] : [item.name, item.tagline];
  const note = "employment_type" in item && !["Full-time", "Other"].includes(item.employment_type)
    ? item.employment_type : "";
  const details = "location" in item
    ? rich([item.location, "grade" in item && item.grade].filter(Boolean).join(" · "))
    : link(shortUrl(item.url), item.url);
  const tags = ("tech" in item ? item.tech : "coursework" in item ? item.coursework : []).filter(s => s.trim());
  const lines = bullets(item.bullets);
  if (!title.trim() && !subtitle.trim() && !lines && !tags.length && !details) return null;
  return <div className="cv-entry" key={item.id}>
    <div className="cv-entry-head">
      <div className="cv-title">
        <div>
          <strong>{rich(title)}</strong>
          {title && subtitle && <span className="cv-note"> | </span>}
          <b>{rich(subtitle)}</b>
          {note && <span className="cv-note"> ({note})</span>}
        </div>
        <span className="cv-note">{dates(item, design)}</span>
      </div>
      {details && <div className="cv-note">{details}</div>}
    </div>
    {lines}
    {tags.length > 0 && <p className="cv-note"><b>{"tech" in item ? "Stack" : "Modules"}: </b>{rich(tags.join(" · "))}</p>}
  </div>;
}

function skillMeter(level = 0) {
  if (!Number.isInteger(level) || level < 1 || level > SKILL_LEVELS) return null;
  return <span className="cv-meter" role="img" aria-label={`${level} out of ${SKILL_LEVELS}`}>
    {Array.from({ length: SKILL_LEVELS }, (_, i) => <i key={i} data-filled={i < level} />)}
  </span>;
}

function renderSections(profile: Profile, design: Design) {
  const visible = new Map<string, ReactNode>();
  function add(key: string, label: string, children: ReactNode[]) {
    if (design.hidden.includes(key) || !children.some(Boolean)) return;
    const heading = design.labels[key]?.trim() || label;
    visible.set(key, <section key={key} data-section={key}>
      {heading && <h2>{rich(heading)}</h2>}
      {children}
    </section>);
  }

  const summary = profile.summary.text.trim();
  add("summary", "Summary", [summary && <p key="intro">{rich(summary)}</p>]);
  add("experience", "Experience", profile.experience.map(item => entry(item, design)));
  add("projects", "Projects", profile.projects.map(item => entry(item, design)));
  add("education", "Education", profile.education.map(item => entry(item, design)));
  add("skills", "Skills", profile.skills.map(group => {
    const items = group.items.filter(s => s.trim());
    return items.length > 0 && <div key={group.id} className="cv-skills">
      <b>{rich(group.label || "Skills")}</b>
      <div>{items.map((skill, i) => <Fragment key={i}>
        {i > 0 && ", "}{rich(skill)}{skillMeter(group.levels?.[skill])}
      </Fragment>)}</div>
    </div>;
  }));
  add("certifications", "Certifications", profile.certifications.map(c => {
    const info = [c.issuer, date(c.issued, design)].filter(Boolean).join(" · ");
    return c.name.trim() && <p key={c.id}>
      <b>{link(c.name, c.url)}</b>{info && <span className="cv-note"> | {rich(info)}</span>}
    </p>;
  }));
  for (const key of ["awards", "achievements"] as const) {
    add(key, key === "awards" ? "Honors" : "Achievements", profile[key].map(item => {
      const source = "awarded_by" in item ? item.awarded_by : item.context;
      const title = [item.title, source, date(item.date, design)].filter(Boolean).join(" · ");
      return item.title.trim() && <p key={item.id}>{rich(title)}{item.note && <>. {rich(item.note)}</>}</p>;
    }));
  }
  for (const custom of profile.sections) {
    const text = custom.text.trim();
    const lines = bullets(custom.bullets);
    if (text || lines) add(custom.id, custom.title, [<Fragment key={custom.id}>
      {text && <p>{rich(text)}</p>}{lines}
    </Fragment>]);
  }

  return visible;
}

type DocumentProps = { profile: Profile; design: Design; thumbnail?: boolean };

export function ResumeDocument({ profile, design, thumbnail = false }: DocumentProps) {
  const { basics } = profile;
  const { template, layout } = design;
  const m = measurements(design);
  const variables = {
    "--cv-head": m.heading,
    "--cv-body": m.body,
    "--cv-accent": m.accent,
    "--cv-leading": m.leading,
    "--cv-pt": m.pt,
    "--cv-width": m.width,
    "--cv-height": m.height,
    "--cv-margin": m.margin,
  } as CSSProperties;

  const visible = renderSections(profile, design);
  const order = sectionGroups(profile, design);
  const main = order.main.map(key => visible.get(key)).filter(Boolean);
  const side = order.side.map(key => visible.get(key)).filter(Boolean);
  const inSide = template === "sidebar";
  const sideContact = inSide || template === "boardroom" || template === "atelier";
  const contact = <div className="cv-contact"><Contact basics={basics} showLinks={design.show_links} /></div>;
  const header = <header>
    <h1>{plain(basics.name).trim() ? rich(basics.name) : <span className="cv-placeholder">Your name</span>}</h1>
    {design.show_headline && basics.headline && <p>{rich(basics.headline)}</p>}
    {!sideContact && contact}
  </header>;
  const hasContact = basics.email || basics.phone || basics.location || (design.show_links && basics.links.length > 0);
  const withSide = inSide || (sideContact && hasContact) || side.length > 0;

  return <div className="cv-paper" style={variables}>
    {/* @page only belongs to the active document. A gallery must never change print settings. */}
    {!thumbnail && <style>{`@page { size: ${m.width}mm ${m.height}mm; margin: ${m.margin}mm; }`}</style>}
    <article className="cv-sheet" data-template={template} data-layout={layout}
      data-small={m.width < 185 || undefined} aria-label="Résumé preview" spellCheck={false}>
      {!inSide && header}
      <div className={withSide ? "cv-columns" : undefined}>
        {withSide && <aside>
          {inSide && header}
          {sideContact && hasContact && <section className="cv-side-contact">
            <h2>Contact</h2>{contact}
          </section>}
          {side}
        </aside>}
        <div className="cv-main">{main}</div>
      </div>
    </article>
  </div>;
}
