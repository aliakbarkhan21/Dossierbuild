import { produce } from "immer";
import { create } from "zustand";

import { describeDesign, redoStep, remember, undoStep, type History, type Snapshot } from "../lib/history";
import type { Design, Profile } from "../lib/types";
import {
  deleteDraft, DraftConflictError, ensureIds, readDraft, writeDraft, type BrowserDraft,
} from "./draft";

type Problem = "unavailable" | "conflict" | "write" | "clear";

interface Editor extends History {
  ready: boolean;
  draft: BrowserDraft | null;
  dirty: boolean;
  saving: boolean;
  problem: Problem | null;
  open: () => Promise<void>;
  start: (content: Pick<BrowserDraft, "profile" | "design">, sample?: boolean) => void;
  edit: (mutate: (profile: Profile) => void, label?: string) => void;
  setDesign: (patch: Partial<Design>, label?: string) => void;
  step: (direction: "undo" | "redo") => void;
  save: () => Promise<void>;
  clear: () => Promise<boolean>;
}

function snapshot({ profile, design }: BrowserDraft): Snapshot {
  return { profile, design, at: 0, label: "" };
}

export const useEditor = create<Editor>((set, get) => {
  function changed(draft: BrowserDraft, label: string, discrete = false) {
    const state = get();
    if (!state.draft || draft === state.draft) return;
    const history = produce({ past: state.past, future: state.future }, history => {
      // An edit after undo always starts a new branch, even inside the typing window.
      if (discrete || history.future.length) {
        history.future = [];
        const last = history.past.at(-1);
        if (last) last.at = 0;
      }
      remember(history, snapshot(state.draft!), label);
    });
    set({ ...history, draft, dirty: true });
    void get().save();
  }

  return {
    ready: false, draft: null, dirty: false, saving: false, problem: null,
    past: [], future: [],

    async open() {
      try {
        set({ draft: await readDraft(), ready: true });
      } catch {
        // Never overwrite a draft we could not read, even if storage recovers.
        set({ ready: true, problem: "unavailable" });
      }
    },

    start(content, sample = false) {
      const { draft, saving } = get();
      if (saving) return;
      set({
        draft: { ...content, sample, revision: draft?.revision ?? 0, updatedAt: 0 },
        past: [], future: [], dirty: true,
      });
      void get().save();
    },

    edit(mutate, label = "Edited the profile") {
      const draft = get().draft;
      if (!draft) return;
      const profile = produce(draft.profile, next => {
        mutate(next);
        ensureIds(next);
      });
      if (profile === draft.profile) return;
      let design = draft.design;
      // A deleted custom section's renamed heading can contain personal text.
      // Remove it from the saved design, and let undo restore both together.
      if (profile.sections.length < draft.profile.sections.length) {
        const remaining = new Set(profile.sections.map(section => section.id));
        const keep = (key: string) => !key.startsWith("cus_") || remaining.has(key);
        design = produce(design, next => {
          next.order = next.order.filter(keep);
          next.hidden = next.hidden.filter(keep);
          for (const key of Object.keys(next.labels)) if (!keep(key)) delete next.labels[key];
        });
      }
      changed({ ...draft, profile, design, sample: false }, label);
    },

    setDesign(patch, label = describeDesign(patch)) {
      const draft = get().draft;
      if (!draft) return;
      const next = produce(draft, copy => { Object.assign(copy.design, patch); });
      // Separate template picks and moves are undoable individually. A slider
      // drag and consecutive keystrokes in one title each form a single step.
      changed(next, label, patch.scale === undefined && patch.labels === undefined);
    },

    step(direction) {
      const { draft, past, future } = get();
      if (!draft || !(direction === "undo" ? past : future).length) return;
      const step = direction === "undo" ? undoStep : redoStep;
      set(produce<Editor>(state => {
        const to = step(state, snapshot(draft))!;
        state.draft!.profile = to.profile;
        if (to.design) state.draft!.design = to.design;
        state.dirty = true;
      }));
      void get().save();
    },

    async save() {
      const { saving, dirty, problem } = get();
      if (saving || !dirty || problem === "unavailable" || problem === "conflict") return;
      set({ saving: true });
      // Start immediately. If typing continues during the transaction, carry the
      // committed revision forward and flush only the newest snapshot next.
      try {
        while (get().dirty) {
          const pending = get().draft!;
          const { revision, updatedAt } = await writeDraft(pending);
          set(state => ({
            draft: { ...state.draft!, revision, updatedAt },
            dirty: state.draft !== pending,
            problem: null,
          }));
        }
      } catch (error) {
        set({ problem: error instanceof DraftConflictError ? "conflict" : "write" });
      } finally {
        set({ saving: false });
      }
    },

    async clear() {
      const { draft, saving, problem } = get();
      if (!draft || saving || problem === "conflict") return false;
      set({ saving: true });
      try {
        if (draft.revision) await deleteDraft(draft.revision);
        set({
          draft: null, past: [], future: [], dirty: false,
          problem: problem === "unavailable" ? problem : null,
        });
        return true;
      } catch (error) {
        set({ problem: error instanceof DraftConflictError ? "conflict" : "clear" });
        return false;
      } finally {
        set({ saving: false });
      }
    },
  };
});
