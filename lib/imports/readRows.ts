/**
 * Turns an uploaded .csv or .xlsx into rows of cells, with no interpretation (P3-T1a; moved from
 * the PX-T1 pilot). Cells are text, a Date (Excel date cells) or null.
 */
import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import type { Cell } from "@/lib/domain/imports/bills";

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
    if ("error" in v) return null; // #N/A, #REF! …: no value
    if ("result" in v) return cellValue(v.result as ExcelJS.CellValue); // formula
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return String(v.text); // hyperlink
  }
  return String(v);
}

/** Rows of the first sheet of an .xlsx, or of a .csv, from its bytes. `name` decides the type. */
export async function rowsFromFile(name: string, bytes: Uint8Array): Promise<Cell[][]> {
  if (/\.csv$/i.test(name)) {
    // Excel on Windows often saves CSV as Windows-1252, not UTF-8: fall back rather than
    // turn "₹" or accented names into replacement characters.
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder("windows-1252").decode(bytes);
    }
    return parseCsv(text);
  }
  if (/\.xlsx$/i.test(name)) {
    const wb = new ExcelJS.Workbook();
    // reason: ExcelJS's load() type wants a Node Buffer (Buffer.from copies the bytes)
    await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const rows: Cell[][] = [];
    ws.eachRow({ includeEmpty: true }, (r) => {
      const values = (r.values as ExcelJS.CellValue[]).slice(1); // ExcelJS rows are 1-based
      rows.push(values.map(cellValue));
    });
    return rows;
  }
  throw new UnsupportedFileError(name);
}

export class UnsupportedFileError extends Error {
  constructor(name: string) {
    super(`Unsupported file type: ${name} (use .csv or .xlsx; for .xls, save as .xlsx first)`);
  }
}

/** Reads a file from disk (pilot script, tests). */
export async function readRows(path: string): Promise<Cell[][]> {
  return rowsFromFile(path, new Uint8Array(await readFile(path)));
}
