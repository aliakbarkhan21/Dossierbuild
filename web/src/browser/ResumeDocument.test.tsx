import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResumeDocument } from "./ResumeDocument";
import { blankProfile, defaultDesign, options, sampleProfile } from "./defaults";

function render(profile = sampleProfile, design = defaultDesign) {
  return renderToStaticMarkup(<ResumeDocument profile={profile} design={design} />);
}

describe("Browser document", () => {
  it.each(Object.keys(options.templates))("renders each section once in %s", template => {
    const html = render(sampleProfile, { ...defaultDesign, template });
    expect(html).toContain(`data-template="${template}"`);
    for (const key of Object.keys(options.sections)) {
      expect(html.split(`data-section="${key}"`)).toHaveLength(2);
    }
    expect(html.split("Priya Raman")).toHaveLength(2);
    expect(html.split("priya.raman@example.com</a>")).toHaveLength(2);
  });

  it("keeps gallery specimens out of the active paper settings", () => {
    const html = renderToStaticMarkup(<ResumeDocument thumbnail profile={sampleProfile} design={defaultDesign} />);
    expect(html).not.toContain("@page");
    expect(render(sampleProfile, { ...defaultDesign, page: "a5", margin: "tight" }))
      .toContain("@page { size: 148mm 210mm; margin: 12mm; }");
  });

  it("orders each column, renames headings and keeps hidden material out of print", () => {
    const html = render(sampleProfile, {
      ...defaultDesign, template: "modern", order: ["projects", "education", "experience", "skills"],
      labels: { experience: "Work & results", projects: "  " }, hidden: ["summary", "certifications"],
      date_format: "numeric", show_links: false, show_headline: false,
    });
    const side = html.slice(html.indexOf("<aside>"), html.indexOf("</aside>"));
    const main = html.slice(html.indexOf('class="cv-main"'));
    expect(side).toMatch(/Education.*Skills/s);
    expect(main).toMatch(/<h2>Projects<\/h2>.*<h2>Work &amp; results<\/h2>/s);
    expect(main).not.toContain("<h2>Education</h2>");
    expect(main).toContain("02/2024 - Present");
    expect(html).not.toContain(sampleProfile.summary.text);
    expect(html).not.toContain(sampleProfile.basics.headline);
    expect(html).not.toContain("linkedin.com");
    expect(html).not.toContain("AWS Certified");
  });

  it("includes the worked example across all eight sections", () => {
    const html = render();
    for (const heading of ["Summary", "Experience", "Projects", "Education", "Skills", "Certifications", "Honors", "Achievements"]) {
      expect(html).toContain(`<h2>${heading}</h2>`);
    }
    expect(html).toContain("Feb 2024 - Present");
    expect(html).toContain("Jul 2022 - Jan 2024");
    expect(html).toContain("5 out of 5");
    expect(html).toContain('href="https://github.com/priyaraman"');
  });

  it("omits empty headings, supports custom text and bullets and keeps freeform dates", () => {
    const profile = structuredClone(blankProfile);
    expect(render(profile)).not.toContain("<h2>");
    profile.experience.push({ ...sampleProfile.experience[0]!, start: "Summer 2024", end: null });
    profile.sections.push({
      id: "cus_1", title: "Talks", text: "Community events",
      bullets: [{ id: "blt_1", text: "Local development", tags: [] }],
    });
    const html = render(profile);
    expect(html).toContain("Summer 2024");
    expect(html).not.toContain("Present");
    expect(html).toContain("<h2>Talks</h2>");
    expect(html).toContain("Community events");
    expect(html).toContain("Local development");
  });

  it("prints only the supported formatting and treats raw markup as literal text", () => {
    const profile = structuredClone(blankProfile);
    profile.summary.text = "R&D <b>grew <i>6%</i></b> <u>YoY</u> <img src=x>";
    const html = render(profile);
    expect(html).toContain("R&amp;D");
    expect(html).toContain("<b><i>6%</i></b>");
    expect(html).toContain("<u>YoY</u>");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toContain("<img");
  });

  it("refuses active content in links, including pasted credentials and project URLs", () => {
    const profile = structuredClone(sampleProfile);
    profile.basics.links = [{ id: "lnk_1", label: "Portfolio", url: "javascript:alert(1)" }];
    profile.projects[0]!.url = "da\nta:text/html,request";
    profile.certifications[0]!.url = "file:///tmp/read";
    const html = render(profile);
    expect(html).toContain("Portfolio");
    expect(html).not.toMatch(/href="(?:javascript|data|file):/i);
    expect(html).not.toContain("href=\"https://da");
  });
});
