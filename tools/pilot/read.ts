/** PX-T1 pilot: read a .csv or .xlsx file into rows of cells (no interpretation). */
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import type { Cell } from "./parse";

/** RFC-4180-style CSV: quoted fields, doubled quotes, CRLF. Keeps every value as text. */
export function parseCsv(text: string): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => (c === "" ? null : c)));
}

function cellValue(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  // reason: numbers are converted to their exact shortest decimal text, then to Decimal later
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "string") return v;
  if (typeof v === "object") {
    if ("result" in v) return cellValue(v.result as ExcelJS.CellValue); // formula
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text); // hyperlink
  }
  return String(v);
}

export async function readRows(path: string): Promise<Cell[][]> {
  if (/\.csv$/i.test(path)) {
    return parseCsv(await readFile(path, "utf8"));
  }
  if (/\.xlsx$/i.test(path)) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (r) => {
      const values = (r.values as ExcelJS.CellValue[]).slice(1); // ExcelJS rows are 1-based
      rows.push(values.map(cellValue));
    });
    return rows;
  }
  throw new Error(
    `Unsupported file type: ${path} (use .csv or .xlsx; for .xls, save as .xlsx first)`
  );
}
