import * as vscode from "vscode";

export interface ParsedLine {
  raw: string;
  /** Body with comments stripped (string contents preserved). */
  code: string;
  /** Original line number (0-based). */
  line: number;
  /** Label defined on this line, if any. */
  label?: { name: string; range: vscode.Range };
  /** Mnemonic or directive on this line, if any. */
  mnemonic?: { name: string; range: vscode.Range };
  /** All operand tokens with their ranges (post-mnemonic). */
  operands: Token[];
}

export interface Token {
  text: string;
  range: vscode.Range;
}

const LABEL_RE     = /^[ \t]*([A-Za-z_.$][\w.$]*|\d+)\s*:/;
const MNEMONIC_RE  = /(\.?[A-Za-z][\w.]*)/y;
const WHITESPACE_RE = /[ \t,]+/y;

export function parseLine(line: string, lineNum: number): ParsedLine {
  // Strip line comments (// or @ or ; in column-leading context) and block-style /* … */ on a single line.
  // Preserve string contents so things inside ".asciz \"// foo\"" survive.
  const stripped = stripComments(line);

  const out: ParsedLine = { raw: line, code: stripped, line: lineNum, operands: [] };

  let i = 0;
  const len = stripped.length;

  // Skip leading whitespace.
  while (i < len && (stripped[i] === " " || stripped[i] === "\t")) i++;

  // Try a label.
  const labelMatch = stripped.slice(i).match(/^([A-Za-z_.$][\w.$]*|\d+)\s*:/);
  if (labelMatch) {
    const name = labelMatch[1];
    const start = i;
    const end = i + name.length;
    out.label = { name, range: rangeOn(lineNum, start, end) };
    i += labelMatch[0].length;
    while (i < len && (stripped[i] === " " || stripped[i] === "\t")) i++;
  }

  if (i >= len) return out;

  // Mnemonic or directive.
  MNEMONIC_RE.lastIndex = i;
  const mn = MNEMONIC_RE.exec(stripped);
  if (mn && mn.index === i) {
    out.mnemonic = { name: mn[1], range: rangeOn(lineNum, i, i + mn[1].length) };
    i += mn[1].length;
  } else {
    return out;
  }

  // Operands.
  while (i < len) {
    WHITESPACE_RE.lastIndex = i;
    const ws = WHITESPACE_RE.exec(stripped);
    if (ws && ws.index === i) i = WHITESPACE_RE.lastIndex;
    if (i >= len) break;
    const tok = readOperandToken(stripped, i, lineNum);
    if (!tok) break;
    out.operands.push(tok);
    i = tok.range.end.character;
  }

  return out;
}

function readOperandToken(text: string, start: number, lineNum: number): Token | null {
  let i = start;
  let depth = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "[" || c === "(" || c === "{") depth++;
    else if (c === "]" || c === ")" || c === "}") depth--;
    else if (depth === 0 && (c === " " || c === "\t" || c === ",")) break;
    i++;
  }
  if (i === start) return null;
  return { text: text.slice(start, i), range: rangeOn(lineNum, start, i) };
}

function rangeOn(line: number, startCol: number, endCol: number): vscode.Range {
  return new vscode.Range(line, startCol, line, endCol);
}

function stripComments(line: string): string {
  // Replace // and /* */ comments (single-line) with spaces of equal length to
  // preserve column positions. Also strip column-leading @ and ; comments.
  let out = "";
  let i = 0;
  let inString: '"' | "'" | null = null;
  while (i < line.length) {
    const c = line[i];
    const n = line[i + 1];
    if (inString) {
      if (c === "\\" && i + 1 < line.length) {
        out += c + n;
        i += 2;
        continue;
      }
      if (c === inString) inString = null;
      out += c;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      inString = c as '"' | "'";
      out += c;
      i++;
      continue;
    }
    if (c === "/" && n === "/") {
      out += " ".repeat(line.length - i);
      break;
    }
    if (c === "/" && n === "*") {
      const close = line.indexOf("*/", i + 2);
      const stop = close < 0 ? line.length : close + 2;
      out += " ".repeat(stop - i);
      i = stop;
      continue;
    }
    if ((c === "@" || c === ";") && /^\s*$/.test(out)) {
      out += " ".repeat(line.length - i);
      break;
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Find the token (instruction, register, immediate, label, etc.) at a position.
 * Returns the substring and its range. Handles AArch64 specifics like dotted
 * names (`b.eq`, `.text`), relocation operators (`:lo12:`), SIMD arrangements
 * (`v0.16b`), and immediates (`#0x10`, `#-1`).
 */
export function tokenAt(document: vscode.TextDocument, pos: vscode.Position): { text: string; range: vscode.Range } | undefined {
  const line = document.lineAt(pos.line).text;
  const len = line.length;
  if (pos.character > len) return undefined;

  // Relocation operator?
  const reloc = /:[A-Za-z0-9_]+:/g;
  for (const m of line.matchAll(reloc)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (pos.character >= start && pos.character <= end) {
      return { text: m[0], range: new vscode.Range(pos.line, start, pos.line, end) };
    }
  }

  // SIMD arrangement like v0.16b — match the whole token including the dot and arrangement.
  const simd = /\bv(?:[0-9]|[12][0-9]|3[01])\.(?:\d+)?[bhsd]\b/gi;
  for (const m of line.matchAll(simd)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (pos.character >= start && pos.character < end) {
      return { text: m[0], range: new vscode.Range(pos.line, start, pos.line, end) };
    }
  }

  // Immediate like #0x10, #-1, #1.5.
  const imm = /#-?(?:0x[0-9a-fA-F]+|0b[01]+|\d+(?:\.\d+)?)/g;
  for (const m of line.matchAll(imm)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (pos.character >= start && pos.character < end) {
      return { text: m[0], range: new vscode.Range(pos.line, start, pos.line, end) };
    }
  }

  // General word: allow leading dot for directives, internal dots for `b.eq`.
  let s = pos.character;
  while (s > 0 && /[A-Za-z0-9_.$]/.test(line[s - 1])) s--;
  let e = pos.character;
  while (e < len && /[A-Za-z0-9_.$]/.test(line[e])) e++;
  if (s === e) return undefined;
  const text = line.slice(s, e);
  return { text, range: new vscode.Range(pos.line, s, pos.line, e) };
}

export function parseDocument(document: vscode.TextDocument): ParsedLine[] {
  const result: ParsedLine[] = [];
  // Skip block comments that span multiple lines.
  let inBlock = false;
  for (let i = 0; i < document.lineCount; i++) {
    let text = document.lineAt(i).text;
    if (inBlock) {
      const end = text.indexOf("*/");
      if (end < 0) {
        result.push({ raw: text, code: "", line: i, operands: [] });
        continue;
      }
      text = " ".repeat(end + 2) + text.slice(end + 2);
      inBlock = false;
    }
    // Detect block comment that opens but doesn't close on this line.
    const openIdx = findUnstringed(text, "/*");
    if (openIdx >= 0) {
      const closeIdx = text.indexOf("*/", openIdx + 2);
      if (closeIdx < 0) {
        text = text.slice(0, openIdx) + " ".repeat(text.length - openIdx);
        inBlock = true;
      }
    }
    result.push(parseLine(text, i));
  }
  return result;
}

function findUnstringed(line: string, needle: string): number {
  let inString: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inString) {
      if (c === "\\") { i++; continue; }
      if (c === inString) inString = null;
      continue;
    }
    if (c === '"' || c === "'") { inString = c as '"' | "'"; continue; }
    if (line.startsWith(needle, i)) return i;
  }
  return -1;
}
