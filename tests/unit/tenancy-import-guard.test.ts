import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

function getAllSourceFiles(dir: string, fileList: string[] = []): string[] {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      if (
        file === "node_modules" ||
        file === ".next" ||
        file === ".git" ||
        file === "tests" ||
        file === "prisma" ||
        file === "docs"
      ) {
        continue;
      }
      getAllSourceFiles(fullPath, fileList);
    } else if (file.endsWith(".ts") || file.endsWith(".tsx")) {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

describe("Tenant Data Access Import Guard (P1-T4)", () => {
  it("strictly forbids raw prisma imports outside lib/db/", () => {
    const rootDir = path.resolve(__dirname, "../..");
    const sourceFiles = getAllSourceFiles(rootDir);

    const violations: { file: string; line: number; match: string }[] = [];

    const rawPrismaRegex =
      /from\s+['"].*\/lib\/db\/prisma(\.ts)?['"]|from\s+['"]@\/lib\/db\/prisma['"]/;
    const directPrismaClientRegex = /from\s+['"]@prisma\/client['"].*PrismaClient/;

    for (const filePath of sourceFiles) {
      const relPath = path.relative(rootDir, filePath);

      // Skip allowed definitions inside lib/db/
      if (relPath.startsWith("lib/db/")) {
        continue;
      }

      const content = fs.readFileSync(filePath, "utf-8");
      const lines = content.split("\n");

      lines.forEach((line, index) => {
        if (rawPrismaRegex.test(line)) {
          violations.push({
            file: relPath,
            line: index + 1,
            match: line.trim(),
          });
        }
        if (directPrismaClientRegex.test(line)) {
          violations.push({
            file: relPath,
            line: index + 1,
            match: line.trim(),
          });
        }
      });
    }

    expect(
      violations,
      `Detected raw prisma imports outside lib/db/:\n${violations
        .map((v) => `  ${v.file}:${v.line} -> ${v.match}`)
        .join("\n")}`
    ).toEqual([]);
  });
});
