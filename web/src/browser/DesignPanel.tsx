import { ArrowDown, ArrowUp, Check, Eye, EyeOff, RotateCcw } from "lucide-react";
import { memo } from "react";
import type { Design, Profile } from "../lib/types";
import { defaultDesign, options, sampleProfile } from "./defaults";
import { fonts, sectionGroups, sideColumn } from "./design";
import { useEditor } from "./editor";
import { ResumeDocument } from "./ResumeDocument";

type Props = { design: Design; profile: Profile };
type Choices = Record<string, string | readonly [string, ...unknown[]]>;

function Picker({ title, value, choices, change }: {
  title: string; value: string; choices: Choices; change: (key: string) => void;
}) {
  return <label className="min-w-0">
    <span className="label">{title}</span>
    <select className="field" value={value} onChange={event => change(event.target.value)}>
      {Object.entries(choices).map(([key, item]) =>
        <option key={key} value={key}>{typeof item === "string" ? item : item[0]}</option>)}
    </select>
  </label>;
}

// Keep the specimens consistent, even before the user has entered any details.
// Inert sample documents contain no active links or extra tab stops.
const Specimen = memo(function Specimen({ template, accent }: { template: string; accent: string }) {
  return <div className="design-specimen" inert aria-hidden>
    <ResumeDocument thumbnail profile={sampleProfile} design={{ ...defaultDesign, template, accent }} />
  </div>;
});

function Gallery({ design }: Pick<Props, "design">) {
  const set = useEditor(s => s.setDesign);
  return <div className="design-gallery">
    {Object.entries(options.templates).map(([key, name]) => {
      const selected = design.template === key;
      return <div key={key} className="design-choice">
        <Specimen template={key} accent={design.accent} />
        <button type="button" aria-pressed={selected} aria-label={name}
          onClick={() => set({ template: key })}>
          <span>
            <strong className="block text-sm">{name}</strong>
            <span className="text-xs text-muted">{sideColumn(key).length ? "Two columns" : "Single column"}</span>
          </span>
          {selected && <Check size={16} className="text-accent" />}
        </button>
      </div>;
    })}
  </div>;
}

function Style({ design }: Pick<Props, "design">) {
  const set = useEditor(s => s.setDesign);
  return <div className="card space-y-5 p-5">
    <fieldset>
      <legend className="label">Accent · {options.accents[design.accent as keyof typeof options.accents][0]}</legend>
      <div className="flex flex-wrap gap-2">
        {Object.entries(options.accents).map(([accent, [name, hex]]) =>
          <button key={accent} aria-pressed={design.accent === accent} aria-label={name}
            title={name} className="design-swatch" style={{ background: hex }} onClick={() => set({ accent })}>
            {design.accent === accent && <Check size={16} />}
          </button>)}
      </div>
    </fieldset>
    <div className="grid grid-cols-2 gap-4">
      <Picker title="Typeface" value={design.fonts} choices={fonts} change={fonts => set({ fonts })} />
      <Picker title="Layout" value={design.layout} choices={options.layouts} change={layout => set({ layout })} />
      <Picker title="Margins" value={design.margin} choices={options.margins} change={margin => set({ margin })} />
      <Picker title="Line spacing" value={design.leading} choices={options.leading} change={leading => set({ leading })} />
    </div>
    <label className="block">
      <span className="label flex justify-between">Type size <span>{design.scale}%</span></span>
      <input className="zoom w-full" type="range" aria-label="Type size"
        min={options.scale[0]} max={options.scale[1]} value={design.scale}
        onChange={e => set({ scale: e.currentTarget.valueAsNumber })} />
    </label>
    <div className="grid grid-cols-2 gap-4">
      <Picker title="Date format" value={design.date_format} choices={options.dates}
        change={date_format => set({ date_format })} />
      <div className="space-y-2 self-end text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={design.show_headline} onChange={e => set({ show_headline: e.target.checked })} />
          Show headline
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={design.show_links} onChange={e => set({ show_links: e.target.checked })} />
          Show links
        </label>
      </div>
    </div>
  </div>;
}

function Sections({ design, profile }: Props) {
  const set = useEditor(s => s.setDesign);
  const { main, side, names, keys } = sectionGroups(profile, design);

  // Move within this column without disturbing the other column's order.
  function move(key: string, other: string) {
    const order = [...keys];
    const a = order.indexOf(key);
    const b = order.indexOf(other);
    order[a] = other;
    order[b] = key;
    set({ order });
  }

  function group(keys: string[], title: string) {
    return <div className="card p-3">
      {side.length > 0 && <h3 className="px-1 pb-2 text-lg">{title}</h3>}
      {keys.map((key, index) => {
        const label = names.get(key)!;
        const hidden = design.hidden.includes(key);
        return <div key={key} className="flex items-center gap-1 py-1">
          <button className="btn btn-quiet p-2" aria-label={`${hidden ? "Show" : "Hide"} ${label}`}
            onClick={() => set({ hidden: hidden ? design.hidden.filter(k => k !== key) : [...design.hidden, key] })}>
            {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <input className={`field min-w-0 flex-1 ${hidden ? "opacity-60" : ""}`} type="text" maxLength={60}
            placeholder={label} aria-label={`${label} heading`} value={design.labels[key] ?? label}
            onChange={event => set({ labels: { ...design.labels, [key]: event.target.value } }, "Rename " + key)}
            onBlur={event => {
              const labels = { ...design.labels };
              if (labels[key] !== undefined && (!event.target.value.trim() || labels[key] === label)) {
                delete labels[key];
                set({ labels }, "Rename " + key);
              }
            }} />
          <button className="btn btn-quiet p-2" aria-label={`Move ${label} up`} disabled={index === 0}
            onClick={() => move(key, keys[index - 1]!)}><ArrowUp size={15} /></button>
          <button className="btn btn-quiet p-2" aria-label={`Move ${label} down`} disabled={index === keys.length - 1}
            onClick={() => move(key, keys[index + 1]!)}><ArrowDown size={15} /></button>
        </div>;
      })}
    </div>;
  }

  return <div className="space-y-4">
    <p className="text-sm text-muted">Rename, move or hide sections without changing your text. Empty sections stay off the page.</p>
    {group(main, "Main column")}
    {side.length > 0 && group(side, "Side column")}
  </div>;
}

export function DesignPanel({ profile, design, tab, setTab }: Props & {
  tab: string; setTab: (tab: string) => void;
}) {
  const set = useEditor(s => s.setDesign);
  return <>
    <div className="design-nav flex items-center gap-1 border-b border-line bg-bg">
      {["Templates", "Style", "Sections"].map(title =>
        <button key={title} aria-pressed={tab === title} onClick={() => setTab(title)}>{title}</button>)}
      <button className="ml-auto flex items-center gap-1.5" title="Reset design" aria-label="Reset design"
        onClick={() => set(defaultDesign, "Reset design")}>
        <RotateCcw size={14} /><span className="hidden sm:inline">Reset</span>
      </button>
    </div>
    <div key={tab} className="design-content">
      {tab === "Templates" && <Gallery design={design} />}
      {tab === "Style" && <Style design={design} />}
      {tab === "Sections" && <Sections profile={profile} design={design} />}
    </div>
  </>;
}
