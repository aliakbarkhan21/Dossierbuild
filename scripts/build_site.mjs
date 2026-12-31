// Stage only the public homepage and the compiled editor for GitHub Pages.
import { cpSync, rmSync } from "node:fs";

const root = new URL("../", import.meta.url);
const output = new URL("web/dist-site/", root);
rmSync(output, { recursive: true, force: true });
cpSync(new URL("site/", root), output, { recursive: true });
cpSync(new URL("web/dist-browser/", root), new URL("app/", output), { recursive: true });
