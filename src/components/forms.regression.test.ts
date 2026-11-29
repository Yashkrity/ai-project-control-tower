import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A source check, because this suite has no browser: React resets a form after
 * its action, so a useActionState form with fields must submit through
 * submitKeepingValues, or a retry after an error silently sends old values.
 */
const root = fileURLToPath(new URL(".", import.meta.url));
const forms = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".tsx"))
  .map((file) => ({ file, source: readFileSync(path.join(root, file), "utf8") }))
  .filter(({ source }) => source.includes("useActionState(") && /<(input|select|textarea)\b/.test(source));

describe("action forms keep their values after a failed submit", () => {
  it("finds the forms", () => {
    expect(forms.length).toBeGreaterThanOrEqual(6);
  });

  it.each(forms)("$file", ({ source }) => {
    const tags = source.match(/<form\b.*$/gm) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toContain("onSubmit={submitKeepingValues(");
  });
});
