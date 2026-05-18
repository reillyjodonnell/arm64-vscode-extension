import * as vscode from "vscode";
import { tokenAt, parseLine } from "./parser";
import { lookupInstruction, categoryLabel } from "./data/instructions";
import { lookupRegister, lookupSimdArrangement, arrangementDescription } from "./data/registers";
import { lookupDirective } from "./data/directives";
import { lookupCondition } from "./data/conditions";
import { lookupRelocation } from "./data/relocations";
import { lookupSyscall } from "./data/syscalls";

export class AsmHoverProvider implements vscode.HoverProvider {
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.Hover> {
    const tok = tokenAt(document, position);
    if (!tok) return undefined;
    const md = build(tok.text, document, position);
    if (!md) return undefined;
    return new vscode.Hover(md, tok.range);
  }
}

function build(token: string, document: vscode.TextDocument, position: vscode.Position): vscode.MarkdownString | undefined {
  const md = new vscode.MarkdownString();
  md.isTrusted = false;
  md.supportHtml = false;

  // Relocation operator (:lo12:).
  if (/^:[A-Za-z0-9_]+:$/.test(token)) {
    const r = lookupRelocation(token);
    if (!r) return undefined;
    md.appendMarkdown(`**\`${r.name}\`** — relocation operator\n\n${r.description}`);
    return md;
  }

  // Immediate (#…). Detect syscall hint when used after `mov x8, #N`.
  if (token.startsWith("#")) {
    return immediateHover(token, document, position);
  }

  // SIMD arrangement (v0.16b).
  if (/^v(?:[0-9]|[12][0-9]|3[01])\.(?:\d+)?[bhsd]$/i.test(token)) {
    const m = lookupSimdArrangement(token);
    if (!m) return undefined;
    md.appendMarkdown(`**\`${token.toLowerCase()}\`** — SIMD/FP vector view\n\n`);
    md.appendMarkdown(`- Register: **${m.base.name}** (128-bit SIMD)\n`);
    md.appendMarkdown(`- Arrangement: ${arrangementDescription(m.arrangement)}\n`);
    if (m.base.role) md.appendMarkdown(`- AAPCS64: ${m.base.role}\n`);
    if (m.base.preservation) md.appendMarkdown(`- Preservation: **${m.base.preservation}**\n`);
    return md;
  }

  const lower = token.toLowerCase();

  // Conditional branch `b.cond`.
  if (lower.startsWith("b.")) {
    const c = lookupCondition(lower.slice(2));
    const ins = lookupInstruction("b");
    md.appendMarkdown(`**\`${lower}\`** — Conditional branch\n\n`);
    if (c) md.appendMarkdown(`Branch if **${c.meaning}** (${c.flags}).\n\n`);
    if (ins) md.appendMarkdown(`Range ±1 MiB.\n`);
    return md;
  }

  // Bare condition code (in csel/cset/ccmp operand).
  if (/^[a-z]{2}$/i.test(lower)) {
    const c = lookupCondition(lower);
    if (c) {
      md.appendMarkdown(`**\`${c.code}\`** — condition code\n\n`);
      md.appendMarkdown(`${c.meaning} — \`${c.flags}\``);
      // Also check if it's a register (e.g. "ne" is never a register, but "fp"/"lr"/"sp"/"pc" are).
      const reg = lookupRegister(lower);
      if (reg) {
        md.appendMarkdown(`\n\n---\n`);
        appendRegister(md, reg);
      }
      return md;
    }
  }

  // Register.
  const reg = lookupRegister(lower);
  if (reg) {
    appendRegister(md, reg);
    return md;
  }

  // Directive (starts with .).
  if (token.startsWith(".")) {
    const d = lookupDirective(lower);
    if (d) {
      md.appendMarkdown(`**\`${d.name}\`** — ${d.category} directive\n\n${d.summary}`);
      if (d.syntax) md.appendMarkdown(`\n\n\`${d.syntax}\``);
      return md;
    }
    // Synthetic .cfi_* coverage.
    if (lower.startsWith(".cfi_")) {
      md.appendMarkdown(`**\`${lower}\`** — DWARF Call Frame Information directive\n\nUsed by the assembler to emit unwind tables.`);
      return md;
    }
  }

  // Instruction mnemonic.
  const ins = lookupInstruction(lower);
  if (ins) {
    md.appendMarkdown(`**\`${ins.name.toUpperCase()}\`** — ${categoryLabel(ins.category)}\n\n`);
    if (ins.summary) md.appendMarkdown(`${ins.summary}.\n`);
    if (ins.details && ins.details !== ins.summary) {
      md.appendMarkdown(`\n${ins.details}\n`);
    }
    if (ins.forms.length) {
      md.appendMarkdown(`\n**Forms:**\n`);
      const shown = ins.forms.slice(0, 8);
      for (const f of shown) {
        const tag = f.label ? `*${f.label}* — ` : "";
        md.appendMarkdown(`\n- ${tag}\`${f.syntax}\``);
      }
      if (ins.forms.length > shown.length) {
        md.appendMarkdown(`\n- *…${ins.forms.length - shown.length} more*`);
      }
    }
    if (ins.aliases.length) {
      md.appendMarkdown(`\n\n**Alias of:** ${ins.aliases.map(a => `\`${a.toUpperCase()}\``).join(", ")}`);
    }
    md.appendMarkdown(`\n\n*${ins.source}*`);
    return md;
  }

  return undefined;
}

function appendRegister(md: vscode.MarkdownString, reg: ReturnType<typeof lookupRegister> & object): void {
  md.appendMarkdown(`**\`${reg.name}\`** — `);
  switch (reg.kind) {
    case "gpr64":  md.appendMarkdown(`64-bit general-purpose register\n\n`); break;
    case "gpr32":  md.appendMarkdown(`32-bit view of \`x${reg.name.slice(1)}\`\n\n`); break;
    case "zero":   md.appendMarkdown(`${reg.width}-bit zero register\n\n`); break;
    case "sp":     md.appendMarkdown(`${reg.width}-bit stack pointer\n\n`); break;
    case "fp":     md.appendMarkdown(`${reg.width}-bit FP/SIMD scalar view\n\n`); break;
    case "simd":   md.appendMarkdown(`128-bit SIMD/FP register\n\n`); break;
    case "system": md.appendMarkdown(`system register\n\n`); break;
    case "pc":     md.appendMarkdown(`program counter\n\n`); break;
  }
  if (reg.alias)        md.appendMarkdown(`- Alias: **${reg.alias}**\n`);
  if (reg.role)         md.appendMarkdown(`- ${reg.role}\n`);
  if (reg.preservation) md.appendMarkdown(`- Preservation: **${reg.preservation}**\n`);
  if (reg.notes)        md.appendMarkdown(`\n${reg.notes}`);
}

function immediateHover(token: string, document: vscode.TextDocument, position: vscode.Position): vscode.MarkdownString | undefined {
  const numText = token.slice(1);
  const n = parseImm(numText);
  if (n === undefined) return undefined;
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**\`${token}\`** — immediate\n\n`);
  md.appendMarkdown(`- Decimal: \`${n}\`\n`);
  if (n >= 0) {
    md.appendMarkdown(`- Hex: \`0x${n.toString(16)}\`\n`);
    md.appendMarkdown(`- Binary: \`0b${n.toString(2)}\`\n`);
  }

  // Syscall hint if this is `mov x8, #N` or `mov w8, #N`.
  if (n >= 0 && n < 1024) {
    const parsed = parseLine(document.lineAt(position.line).text, position.line);
    if (parsed.mnemonic?.name.toLowerCase() === "mov" && parsed.operands.length >= 2) {
      const dst = parsed.operands[0].text.toLowerCase().replace(/,$/, "");
      if (dst === "x8" || dst === "w8") {
        const name = lookupSyscall(n);
        if (name) md.appendMarkdown(`\n**Linux syscall:** \`${name}(2)\` (#${n})`);
      }
    }
  }
  return md;
}

function parseImm(s: string): number | undefined {
  const negative = s.startsWith("-");
  const body = negative ? s.slice(1) : s;
  let n: number;
  if (body.startsWith("0x") || body.startsWith("0X")) n = parseInt(body, 16);
  else if (body.startsWith("0b") || body.startsWith("0B")) n = parseInt(body.slice(2), 2);
  else if (/^\d+(\.\d+)?$/.test(body)) n = parseFloat(body);
  else return undefined;
  if (Number.isNaN(n)) return undefined;
  return negative ? -n : n;
}
