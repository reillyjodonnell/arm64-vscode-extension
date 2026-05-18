import * as vscode from "vscode";
import { parseDocument, ParsedLine } from "./parser";
import { lookupInstruction } from "./data/instructions";
import { lookupDirective } from "./data/directives";
import { lookupRegister } from "./data/registers";
import { lookupCondition } from "./data/conditions";

const REG_RE = /^(x([0-9]|[12][0-9]|30)|xzr|sp|lr|fp|w([0-9]|[12][0-9]|30)|wzr|wsp|[bhsdqv](?:[0-9]|[12][0-9]|3[01]))$/i;

function regWidth(name: string): 32 | 64 | undefined {
  const n = name.toLowerCase();
  if (/^x([0-9]|[12][0-9]|30)$/.test(n) || n === "xzr" || n === "sp" || n === "lr" || n === "fp") return 64;
  if (/^w([0-9]|[12][0-9]|30)$/.test(n) || n === "wzr" || n === "wsp") return 32;
  return undefined;
}

function stripOperand(text: string): string {
  return text.replace(/[,!]+$/g, "").replace(/^\[|\]$/g, "");
}

function isAddrOperand(text: string): boolean {
  return text.startsWith("[");
}

// Mnemonics where all GPR operands must share the same width (X or W).
const SAME_WIDTH_MNEMONICS = new Set([
  "mov", "mvn",
  "add", "adds", "adc", "adcs", "sub", "subs", "sbc", "sbcs", "neg", "negs",
  "cmp", "cmn",
  "and", "ands", "orr", "orn", "eor", "eon", "bic", "bics", "tst",
  "lsl", "lsr", "asr", "ror",
  "csel", "csinc", "csinv", "csneg", "ccmp", "ccmn", "cset", "csetm", "cinc", "cinv", "cneg",
  "mul", "mneg", "madd", "msub", "sdiv", "udiv",
  "clz", "cls", "rbit", "rev", "rev16",
  "movk", "movn", "movz",
]);

// `mov`/`movz`/`movn`/`movk` immediate constraints.
function checkWideMoveImm(width: 32 | 64, immText: string, shiftText: string | undefined): string | undefined {
  const m = immText.match(/^#(-?(?:0x[0-9a-fA-F]+|0b[01]+|\d+))$/);
  if (!m) return undefined;
  const n = parseInt(m[1], m[1].startsWith("0x") || m[1].startsWith("-0x") ? 16 : m[1].startsWith("0b") || m[1].startsWith("-0b") ? 2 : 10);
  if (Number.isNaN(n)) return undefined;
  if (n < 0 || n > 0xFFFF) {
    return `Immediate must fit in 16 bits (0–0xFFFF). Got ${immText}.`;
  }
  if (shiftText) {
    const sm = shiftText.toLowerCase().match(/^lsl\s*#(\d+)$/);
    if (sm) {
      const s = parseInt(sm[1], 10);
      const allowed = width === 64 ? [0, 16, 32, 48] : [0, 16];
      if (!allowed.includes(s)) {
        return `Shift must be one of {${allowed.join(", ")}} for ${width}-bit form.`;
      }
    }
  }
  return undefined;
}

// `add/sub #imm` constraints.
function checkAddSubImm(immText: string): string | undefined {
  const m = immText.match(/^#(-?(?:0x[0-9a-fA-F]+|0b[01]+|\d+))$/);
  if (!m) return undefined;
  const negative = m[1].startsWith("-");
  const body = negative ? m[1].slice(1) : m[1];
  const n = parseInt(body, body.startsWith("0x") ? 16 : body.startsWith("0b") ? 2 : 10);
  if (Number.isNaN(n)) return undefined;
  const abs = Math.abs(n);
  if (abs > 0xFFFFFF) return `Immediate too large for ADD/SUB (max 24 bits when using LSL #12).`;
  if (abs > 0xFFF && (abs & 0xFFF) !== 0) {
    return `ADD/SUB immediate must be 12 bits, optionally shifted left by 12. ${immText} doesn't fit either form.`;
  }
  return undefined;
}

export function diagnose(document: vscode.TextDocument): vscode.Diagnostic[] {
  const lines = parseDocument(document);
  const diags: vscode.Diagnostic[] = [];

  const labels = new Map<string, ParsedLine>();
  for (const l of lines) {
    if (!l.label) continue;
    if (/^\d+$/.test(l.label.name)) continue; // numeric local labels can repeat
    const prev = labels.get(l.label.name);
    if (prev) {
      diags.push(new vscode.Diagnostic(
        l.label.range,
        `Duplicate label '${l.label.name}' (first defined on line ${prev.line + 1}).`,
        vscode.DiagnosticSeverity.Error,
      ));
    } else {
      labels.set(l.label.name, l);
    }
  }

  for (const l of lines) {
    if (!l.mnemonic) continue;
    const name = l.mnemonic.name;
    const lower = name.toLowerCase();

    // Directive: validated by lookup; skip mnemonic checks.
    if (name.startsWith(".")) {
      if (!lookupDirective(lower) && !lower.startsWith(".cfi_") && !lower.startsWith(".debug_")) {
        diags.push(new vscode.Diagnostic(
          l.mnemonic.range,
          `Unknown directive '${name}'.`,
          vscode.DiagnosticSeverity.Hint,
        ));
      }
      continue;
    }

    // Conditional branch / cbz / tbz family — skip detail checks.
    if (/^b\.[a-z]{2}$/i.test(lower)) {
      if (!lookupCondition(lower.slice(2))) {
        diags.push(new vscode.Diagnostic(
          l.mnemonic.range,
          `Unknown condition code '.${lower.slice(2)}'.`,
          vscode.DiagnosticSeverity.Error,
        ));
      }
      continue;
    }

    // Known instruction?
    if (!lookupInstruction(lower)) {
      diags.push(new vscode.Diagnostic(
        l.mnemonic.range,
        `Unknown or unsupported mnemonic '${name}'.`,
        vscode.DiagnosticSeverity.Hint,
      ));
      continue;
    }

    // Register-width consistency for selected mnemonics.
    if (SAME_WIDTH_MNEMONICS.has(lower)) {
      const widths: { width: 32 | 64; range: vscode.Range; text: string }[] = [];
      for (const op of l.operands) {
        if (isAddrOperand(op.text)) continue;
        const t = stripOperand(op.text);
        if (!REG_RE.test(t)) continue;
        const w = regWidth(t);
        if (w) widths.push({ width: w, range: op.range, text: t });
      }
      if (widths.length >= 2) {
        const first = widths[0].width;
        for (const w of widths.slice(1)) {
          if (w.width !== first) {
            diags.push(new vscode.Diagnostic(
              w.range,
              `Register-width mismatch: '${w.text}' is ${w.width}-bit but the first GPR operand is ${first}-bit.`,
              vscode.DiagnosticSeverity.Warning,
            ));
            break;
          }
        }
      }
    }

    // Wide-move immediate range/shift checks.
    if (lower === "movz" || lower === "movn" || lower === "movk") {
      if (l.operands.length >= 2) {
        const dst = stripOperand(l.operands[0].text);
        const width = regWidth(dst);
        if (width) {
          const immOp = l.operands[1];
          const shiftOp = l.operands[2];
          const msg = checkWideMoveImm(width, stripOperand(immOp.text), shiftOp?.text);
          if (msg) diags.push(new vscode.Diagnostic(immOp.range, msg, vscode.DiagnosticSeverity.Error));
        }
      }
    }

    // ADD/SUB immediate.
    if (lower === "add" || lower === "adds" || lower === "sub" || lower === "subs") {
      const immOp = l.operands.find(o => o.text.startsWith("#"));
      if (immOp) {
        const msg = checkAddSubImm(stripOperand(immOp.text));
        if (msg) diags.push(new vscode.Diagnostic(immOp.range, msg, vscode.DiagnosticSeverity.Warning));
      }
    }

    // Stack alignment heuristic: `sub sp, sp, #N` where N % 16 != 0.
    if (lower === "sub" && l.operands.length >= 3) {
      const dst = stripOperand(l.operands[0].text).toLowerCase();
      const src = stripOperand(l.operands[1].text).toLowerCase();
      if (dst === "sp" && src === "sp") {
        const imm = l.operands[2].text;
        const m = imm.match(/^#(\d+)$/);
        if (m && parseInt(m[1], 10) % 16 !== 0) {
          diags.push(new vscode.Diagnostic(
            l.operands[2].range,
            `Stack pointer adjustment is not 16-byte aligned — AAPCS64 requires SP to be 16-byte aligned at public interfaces.`,
            vscode.DiagnosticSeverity.Warning,
          ));
        }
      }
    }
  }

  return diags;
}

export function activateDiagnostics(context: vscode.ExtensionContext): void {
  const collection = vscode.languages.createDiagnosticCollection("arm64-asm");
  context.subscriptions.push(collection);

  const refresh = (doc: vscode.TextDocument) => {
    if (doc.languageId !== "arm64-asm") return;
    if (!vscode.workspace.getConfiguration("arm64-asm").get<boolean>("diagnostics.enabled", true)) {
      collection.delete(doc.uri);
      return;
    }
    collection.set(doc.uri, diagnose(doc));
  };

  vscode.workspace.textDocuments.forEach(refresh);
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(e => refresh(e.document)),
    vscode.workspace.onDidCloseTextDocument(doc => collection.delete(doc.uri)),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration("arm64-asm.diagnostics")) {
        vscode.workspace.textDocuments.forEach(refresh);
      }
    }),
  );
}
