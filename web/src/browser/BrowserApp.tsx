import {
  ArrowRight, Check, FileText, FolderOpen, LockKeyhole, Moon, Printer,
  Redo2, Sun, Trash2, Undo2, Upload, Download, X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Toaster } from "../components/Toaster";
import { toast } from "../lib/toast";
import { currentMode, cycleMode } from "../lib/theme";
import { ProfileEditor } from "../routes/Profile";
import { ResumeDocument } from "./ResumeDocument";
import { DesignPanel } from "./DesignPanel";
import { blankProfile, defaultDesign, sampleProfile, options } from "./defaults";
import { MAX_BACKUP_BYTES, parseBackup, serializeBackup, type BrowserDraft } from "./draft";
import { useEditor } from "./editor";

function backup(draft: BrowserDraft) {
  const data = new Blob([serializeBackup(draft)], { type: "application/json" });
  if (data.size > MAX_BACKUP_BYTES) {
    toast.error("This copy is over 5 MB", "Keep the download, but shorten your draft and save another copy before clearing it. This editor can only reopen files up to 5 MB.");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = "Dossierbuild-backup.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

function Brand() {
  const wordmark = (
    <div className="browser-brand">
      <span className="browser-mark" aria-hidden />
      <span>Dossierbuild</span>
      <span className="browser-beta">Beta</span>
    </div>
  );
  return /\/app\/(index\.html)?$/.test(window.location.pathname)
    ? <a href="../" aria-label="Dossierbuild home">{wordmark}</a>
    : wordmark;
}

function ThemeButton() {
  const [theme, setTheme] = useState(currentMode);
  const dark = theme === "dark";
  return (
    <button className="btn btn-quiet p-2" aria-label={dark ? "Light mode" : "Dark mode"}
      onClick={() => setTheme(cycleMode())}>
      {dark ? <Sun size={17} /> : <Moon size={17} />}
    </button>
  );
}

function Welcome({ begin, restore }: { begin: (example: boolean) => void; restore: () => void }) {
  const memoryOnly = useEditor(state => state.problem === "unavailable");
  return (
    <main className="browser-welcome">
      <div className="browser-intro">
        <div className="flex justify-center items-center gap-2 text-sm font-medium">
          <LockKeyhole size={16} /> Private to this browser
        </div>
        <h1>Start your résumé</h1>
        <p className="browser-lede">
          Write, preview and print on this device. {memoryOnly
            ? "Use an editable backup to keep your work."
            : "Your draft saves in this browser, with no account or upload."}
        </p>
        <div className="browser-actions">
          <button className="btn btn-primary" onClick={() => begin(false)}>
            Start blank <ArrowRight size={16} />
          </button>
          <button className="btn" onClick={() => begin(true)}>
            <FileText size={16} /> Try the example
          </button>
          <button className="btn btn-quiet" onClick={restore}>
            <FolderOpen size={16} /> Open a backup
          </button>
        </div>
        <p className="browser-notice">
          Anyone using this browser profile can reopen your work. Download a backup before clearing
          site data or leaving a private window.
        </p>
      </div>
      <div className="browser-example" inert aria-hidden>
        <ResumeDocument profile={sampleProfile} design={defaultDesign} />
      </div>
    </main>
  );
}

function Status() {
  const { draft, dirty, problem, saving } = useEditor();
  if (!draft) return null;
  const when = new Date(draft.updatedAt);
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted"
      title={draft.updatedAt ? "Last saved in this browser " + when.toLocaleString() : undefined}>
      {problem || dirty || saving ? (
        <span>{problem ? "Check storage" : "Saving…"}</span>
      ) : (
        <>
          <Check size={15} className="text-accent" />
          <span>Saved in this browser</span>
          <time className="hidden sm:inline" dateTime={when.toISOString()}>
            {when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </time>
        </>
      )}
    </div>
  );
}

function StorageWarning() {
  const { problem, draft, save } = useEditor();
  if (!problem) return null;
  const message = {
    unavailable: "Couldn’t open browser storage. Edits stay in this tab only. Download a backup before leaving.",
    conflict: "Another tab changed this draft. Save your edits as a backup before reloading.",
    write: "Your latest edits couldn’t be saved in this browser. Download a backup before leaving.",
    clear: "Couldn’t delete this draft. Your data is still in this browser.",
  }[problem];
  return (
    <div role="alert" className="browser-warning flex flex-wrap items-center gap-3 bg-fair-soft px-5 py-2 text-sm text-fair">
      <span>{message}</span>
      {draft && <button className="underline" onClick={() => backup(draft)}>Download backup</button>}
      {problem === "write" && <button className="underline" onClick={() => void save()}>Retry save</button>}
    </div>
  );
}

function useShortcuts() {
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || document.querySelector("dialog[open]")) return;
      const { draft, step, save } = useEditor.getState();
      if (!draft) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        void save();
      }
      if (key !== "z" && key !== "y") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
      event.preventDefault();
      step(key === "y" || event.shiftKey ? "redo" : "undo");
    }
    function leave(event: BeforeUnloadEvent) {
      if (useEditor.getState().dirty) event.preventDefault();
    }
    window.addEventListener("keydown", shortcut);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);
}

export function BrowserApp() {
  const { draft, ready, saving, problem, edit, setDesign, past, future, step, start, clear } = useEditor();
  const [view, setView] = useState("Edit");
  const [designTab, setDesignTab] = useState("Templates");
  const file = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { search } = useLocation();
  useShortcuts();

  useEffect(() => {
    if (editor.current) editor.current.scrollTop = 0;
  }, [search]);

  useEffect(() => {
    if (preview.current) preview.current.scrollTop = 0;
  }, [draft?.design.template]);

  function resetView() {
    setView("Edit");
    setDesignTab("Templates");
    navigate("/", { replace: true });
    dialog.current?.close();
  }

  async function restore(selected: File) {
    try {
      if (selected.size > MAX_BACKUP_BYTES) throw new Error("Choose a backup up to 5 MB.");
      const content = parseBackup(await selected.text());
      if (draft && !window.confirm("Replace the current résumé with this backup? This clears undo history.")) return;
      if (useEditor.getState().saving) throw new Error("Wait for the current save to finish and try again.");
      start(content);
      resetView();
    } catch (error) {
      toast.error("Couldn’t open the backup", error instanceof Error ? error.message : "Choose a Dossierbuild backup.");
    }
  }

  async function remove() {
    if (!window.confirm("Delete this résumé and its undo history from this browser? This cannot be undone.")) return;
    const removed = await clear();
    dialog.current?.close();
    if (removed) resetView();
  }

  if (!ready) return <div className="grid h-dvh place-items-center text-muted">Opening your workspace…</div>;

  return (
    <div className="browser-app" data-view={draft ? view : "Welcome"}>
      <header className="browser-header">
        <Brand />
        {draft && <div className="browser-switch" role="group" aria-label="Workspace">
          {["Edit", "Design", "Preview"].map(mode => (
            <button key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}>{mode}</button>
          ))}
        </div>}
        <div className="flex items-center gap-1 sm:gap-2">
          <ThemeButton />
          {draft && (
            <>
              <button className="btn" onClick={() => dialog.current?.showModal()} aria-label="File">
                <FolderOpen size={16} /><span className="hidden sm:inline">File</span>
              </button>
              <button className="btn btn-primary" onClick={() => window.print()} aria-label="Print / Save as PDF">
                <Printer size={16} /><span className="hidden sm:inline">Print / Save as PDF</span>
                <span className="sm:hidden">Print</span>
              </button>
            </>
          )}
        </div>
      </header>
      <input type="file" hidden ref={file} accept=".json,application/json" aria-label="Choose backup file"
        onChange={event => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (selected) void restore(selected);
        }} />
      <StorageWarning />
      {!draft ? (
        <Welcome begin={sample => {
          start({ profile: sample ? sampleProfile : blankProfile, design: defaultDesign }, sample);
          resetView();
        }} restore={() => file.current?.click()} />
      ) : (
        <>
          <div className="browser-tools">
            <div className="flex items-center gap-1">
              <button className="btn btn-quiet p-2" title="Undo" aria-label="Undo"
                disabled={!past.length} onClick={() => step("undo")}><Undo2 size={16} /></button>
              <button className="btn btn-quiet p-2" title="Redo" aria-label="Redo"
                disabled={!future.length} onClick={() => step("redo")}><Redo2 size={16} /></button>
              <span className="mx-2 h-4 w-px bg-line-strong" />
              <Status />
            </div>
            <div className="browser-paper flex items-center gap-3">
              <span className="browser-template text-sm text-muted">
                {options.templates[draft.design.template as keyof typeof options.templates]}
              </span>
              <select aria-label="Paper size" className="field w-auto py-1 text-sm" value={draft.design.page}
                onChange={e => setDesign({ page: e.target.value })}>
                {Object.entries(options.pages).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </div>
          </div>
          <main className="browser-workspace">
            <div ref={editor} className="browser-editor">
              {draft.sample && <div className="flex flex-wrap items-center justify-between gap-2 bg-accent-soft px-5 py-2 text-sm">
                <span>Editing a fictional example</span>
                <button className="font-medium text-accent underline" disabled={saving} onClick={remove}>Clear example</button>
              </div>}
              <ProfileEditor profile={draft.profile} edit={edit} />
            </div>
            {view === "Design" && <div className="browser-design">
              <DesignPanel profile={draft.profile} design={draft.design} tab={designTab} setTab={setDesignTab} />
            </div>}
            <div className="browser-document" ref={preview}>
              <ResumeDocument profile={draft.profile} design={draft.design} />
            </div>
          </main>
          <dialog ref={dialog} className="browser-file" aria-labelledby="file-title">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="file-title" className="text-xl">Your résumé</h2>
              <button className="btn btn-quiet p-2" aria-label="Close" onClick={() => dialog.current?.close()}>
                <X size={16} />
              </button>
            </div>
            <p className="mb-4 text-sm text-muted">
              This browser keeps one draft. Download a copy to move it to another device or keep it
              after clearing site data. The file includes your design and personal details in plain text.
            </p>
            <button className="btn btn-primary w-full" onClick={() => {
              backup(draft);
              dialog.current?.close();
            }}><Download size={16} /> Download editable backup</button>
            <button className="btn mt-2 w-full" disabled={saving || problem === "conflict"} onClick={() => {
              dialog.current?.close();
              file.current?.click();
            }}><Upload size={16} /> Open a backup</button>
            <button className="btn btn-quiet mt-4 w-full text-poor" disabled={saving || problem === "conflict"}
              onClick={remove}><Trash2 size={16} /> Clear this résumé</button>
          </dialog>
        </>
      )}
      <Toaster />
    </div>
  );
}
