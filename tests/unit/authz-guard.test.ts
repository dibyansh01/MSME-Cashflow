/**
 * Static guard (P1-T5): fails if any page, server action or export entity
 * reaches data without a server-side permission check.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PERMISSIONS } from "@/lib/auth/permissions";

const ROOT = path.resolve(__dirname, "../..");
const APP = path.join(ROOT, "app");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(APP);
const rel = (f: string) => path.relative(ROOT, f);

// Pages that must stay reachable without a permission.
const PUBLIC_PAGES = new Set(["app/login/page.tsx", "app/no-access/page.tsx", "app/page.tsx"]);

describe("every page checks a permission", () => {
  const pages = files.filter((f) => f.endsWith("page.tsx") && !PUBLIC_PAGES.has(rel(f)));

  it("finds the pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(20);
  });

  it.each(pages.map(rel))("%s calls requirePagePermission", (file) => {
    const src = fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(src).toMatch(/requirePagePermission\(\s*['"][a-z-]+:[a-z-]+['"]\s*\)/);
    expect(src).not.toMatch(/getSessionTenant\(|getServerSession\(/);
  });
});

describe("every server action checks a permission first", () => {
  const actionFiles = files.filter((f) => /['"]use server['"]/.test(fs.readFileSync(f, "utf8")));

  it.each(actionFiles.map(rel))(
    "%s: exports actions only as `export async function` (so the check below sees them)",
    (file) => {
      const src = fs.readFileSync(path.join(ROOT, file), "utf8");
      const exportsOtherwise = src
        .split("\n")
        .filter((l) => /^export\s/.test(l))
        .filter((l) => !/^export\s+(async\s+function|type|interface)\s/.test(l));
      expect(exportsOtherwise).toEqual([]);
    }
  );

  it.each(actionFiles.map(rel))("%s: each exported action starts with authorize()", (file) => {
    const src = fs.readFileSync(path.join(ROOT, file), "utf8");
    const bodies = src.split(/export async function /).slice(1);
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      const name = body.slice(0, body.indexOf("("));
      const firstStatement = body.slice(body.indexOf("{\n") + 2).trimStart();
      expect({ action: name, startsWith: firstStatement.slice(0, 30) }).toEqual({
        action: name,
        startsWith: expect.stringMatching(/^const auth = await authorize\(/),
      });
    }
    expect(src).not.toMatch(/getSessionTenant\(/);
  });
});

describe("route handlers check permissions", () => {
  const routes = files.filter((f) => f.endsWith("route.ts") && !rel(f).startsWith("app/api/auth/"));

  it.each(routes.map(rel))("%s calls authorize()", (file) => {
    const src = fs.readFileSync(path.join(ROOT, file), "utf8");
    expect(src).toMatch(/await authorize\(/);
    expect(src).not.toMatch(/getServerSession\(|getTenantClient\(/);
  });

  it("export route maps every entity it serves to an export permission", () => {
    const src = fs.readFileSync(path.join(APP, "api/export/route.ts"), "utf8");
    const served = [...src.matchAll(/entity === '([a-z-]+)'/g)].map((m) => m[1]);
    const mapBlock = src.slice(
      src.indexOf("EXPORT_PERMISSIONS"),
      src.indexOf("export async function GET")
    );
    expect(served.length).toBeGreaterThanOrEqual(6);
    for (const entity of served) {
      const m = mapBlock.match(new RegExp(`['"]?${entity}['"]?: '([a-z:-]+)'`));
      expect({ entity, mapped: !!m }).toEqual({ entity, mapped: true });
      expect(PERMISSIONS).toContain(m![1]);
    }
  });
});
