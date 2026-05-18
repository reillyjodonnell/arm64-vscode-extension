import * as vscode from "vscode";
import { parseDocument } from "./parser";
import { lookupSyscall } from "./data/syscalls";
import { lookupSemantics } from "./data/semantics";

export class AsmInlayHintsProvider implements vscode.InlayHintsProvider {
  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.ProviderResult<vscode.InlayHint[]> {
    const cfg = vscode.workspace.getConfiguration("arm64-asm");
    if (!cfg.get<boolean>("inlayHints.enabled", true)) return [];
    const showSyscalls  = cfg.get<boolean>("inlayHints.syscalls", true);
    const showFrames    = cfg.get<boolean>("inlayHints.stackFrame", true);
    const showOperation = cfg.get<boolean>("inlayHints.operation", true);

    const lines = parseDocument(document);
    const hints: vscode.InlayHint[] = [];

    for (const l of lines) {
      if (l.line < range.start.line || l.line > range.end.line) continue;
      if (!l.mnemonic) continue;
      const mn = l.mnemonic.name.toLowerCase();

      // Syscall name annotation on `mov x8, #N` / `mov w8, #N`.
      if (showSyscalls && mn === "mov" && l.operands.length >= 2) {
        const dst = l.operands[0].text.toLowerCase().replace(/,$/, "");
        if (dst === "x8" || dst === "w8") {
          const n = parseImmU(l.operands[1].text);
          if (n !== undefined) {
            const name = lookupSyscall(n);
            if (name) {
              const pos = l.operands[1].range.end;
              const h = new vscode.InlayHint(pos, ` ${name}`, vscode.InlayHintKind.Type);
              h.paddingLeft = true;
              h.tooltip = new vscode.MarkdownString(`Linux syscall #${n}: \`${name}(2)\``);
              hints.push(h);
            }
          }
        }
      }

      // Operation comment (Level-1 transliteration).
      // Rendered as an end-of-line hint. Sound by construction: if the handler
      // can't produce an exact rendering it returns undefined and we emit nothing.
      if (showOperation) {
        const handler = lookupSemantics(mn);
        if (handler) {
          const op = handler(l.operands.map(o => o.text));
          if (op) {
            const eol = new vscode.Position(l.line, document.lineAt(l.line).text.length);
            const h = new vscode.InlayHint(eol, ` // ${op}`, vscode.InlayHintKind.Type);
            h.paddingLeft = true;
            hints.push(h);
          }
        }
      }

      // Stack frame size hint on first SP-adjusting instruction of a function.
      if (showFrames && (mn === "stp" || mn === "sub")) {
        const size = detectFrame(mn, l.operands);
        if (size !== undefined && size > 0) {
          const eolPos = new vscode.Position(l.line, document.lineAt(l.line).text.length);
          const h = new vscode.InlayHint(eolPos, ` frame: ${size} bytes`, vscode.InlayHintKind.Parameter);
          h.paddingLeft = true;
          hints.push(h);
        }
      }
    }

    return hints;
  }
}

function parseImmU(text: string): number | undefined {
  const m = text.replace(/,$/, "").match(/^#(\d+|0x[0-9a-fA-F]+|0b[01]+)$/);
  if (!m) return undefined;
  const v = m[1];
  if (v.startsWith("0x")) return parseInt(v, 16);
  if (v.startsWith("0b")) return parseInt(v.slice(2), 2);
  return parseInt(v, 10);
}

function detectFrame(mn: string, operands: { text: string }[]): number | undefined {
  // `stp xN, xM, [sp, #-K]!` allocates K bytes on the stack.
  if (mn === "stp") {
    const last = operands[operands.length - 1]?.text ?? "";
    const m = last.match(/\[sp,\s*#-(\d+)\]!$/i);
    if (m) return parseInt(m[1], 10);
  }
  // `sub sp, sp, #K`
  if (mn === "sub" && operands.length >= 3) {
    const dst = operands[0].text.replace(/,$/, "").toLowerCase();
    const src = operands[1].text.replace(/,$/, "").toLowerCase();
    if (dst !== "sp" || src !== "sp") return undefined;
    const k = parseImmU(operands[2].text);
    return k;
  }
  return undefined;
}
