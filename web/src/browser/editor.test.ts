import { beforeEach, expect, it, vi } from "vitest";
import { defaultDesign, sampleProfile } from "./defaults";
import { writeDraft, type BrowserDraft } from "./draft";
import { useEditor } from "./editor";

vi.mock("./draft", async importOriginal => ({
  ...await importOriginal<typeof import("./draft")>(),
  writeDraft: vi.fn(),
}));

const write = vi.mocked(writeDraft);
const state = useEditor.getState;
const settle = () => vi.waitFor(() => expect(state().saving).toBe(false));
const example = { profile: sampleProfile, design: defaultDesign };

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState(), true);
  write.mockReset().mockImplementation(async draft => ({
    ...draft, revision: draft.revision + 1, updatedAt: Date.now(),
  }));
});

it("keeps the most recent edits while an earlier transaction is committing", async () => {
  let finish!: (value: BrowserDraft) => void;
  write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  state().start(example, true);
  const original = state().draft!;
  state().edit(p => { p.basics.name = "New name"; });
  state().setDesign({ page: "letter" });
  expect(state().dirty).toBe(true);
  expect(write).toHaveBeenCalledTimes(1);
  finish({ ...original, revision: 8, updatedAt: 100 });
  await settle();
  expect(write).toHaveBeenCalledTimes(2);
  expect(write.mock.calls[1]![0].revision).toBe(8);
  expect(state().draft?.profile.basics.name).toBe("New name");
  expect(state().draft?.design.page).toBe("letter");
  expect(state().draft?.revision).toBe(9);
  expect(state().dirty).toBe(false);
});

it("keeps edits available when a write fails, then retries with the same revision", async () => {
  state().start(example);
  await settle();
  write.mockRejectedValueOnce(new Error("Storage full"));
  state().edit(p => { p.basics.name = "Unsaved name"; });
  await settle();
  expect(state().problem).toBe("write");
  expect(state().dirty).toBe(true);
  expect(state().draft?.profile.basics.name).toBe("Unsaved name");
  await state().save();
  expect(write.mock.calls.at(-1)![0].revision).toBe(1);
  expect(state().dirty).toBe(false);
  expect(state().problem).toBeNull();
});

it("ignores unchanged fields and clears redo on a fresh branch", async () => {
  state().start(example, true);
  await settle();
  state().edit(p => { p.basics.name = sampleProfile.basics.name; });
  expect(state().draft?.sample).toBe(true);
  expect(state().past).toHaveLength(0);
  state().edit(p => { p.basics.name = "A"; });
  state().setDesign({ page: "letter" });
  state().step("undo");
  state().edit(p => { p.basics.name = "B"; });
  expect(state().future).toHaveLength(0);
  state().step("undo");
  expect(state().draft?.profile.basics.name).toBe("A");
  await settle();
});

it("keeps rapid template picks distinct and coalesces slider changes", async () => {
  state().start(example);
  state().setDesign({ template: "modern" });
  state().setDesign({ template: "atelier" });
  state().setDesign({ scale: 101 });
  state().setDesign({ scale: 102 });
  state().step("undo");
  expect(state().draft?.design).toMatchObject({ template: "atelier", scale: 100 });
  state().step("undo");
  expect(state().draft?.design.template).toBe("modern");
  state().step("redo");
  expect(state().draft?.design.template).toBe("atelier");
  await settle();
});

it("deletes custom design text with its section and restores both on undo", async () => {
  state().start(example);
  state().edit(p => { p.sections.push({ id: "cus_1", title: "Other", text: "Report", bullets: [] }); });
  state().setDesign({ order: ["cus_1", "skills"], hidden: ["cus_1"], labels: { cus_1: "Private title" } });
  state().edit(p => { p.sections = []; });
  await settle();
  expect(write.mock.calls.at(-1)![0].design).toMatchObject({ order: ["skills"], hidden: [], labels: {} });
  expect(state().draft?.design.labels).toEqual({});
  state().step("undo");
  expect(state().draft?.design.labels.cus_1).toBe("Private title");
  expect(state().draft?.profile.sections[0]?.text).toBe("Report");
  await settle();
});
