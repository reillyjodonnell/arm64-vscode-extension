import * as vscode from "vscode";
import { parseDocument, tokenAt } from "./parser";

/**
 * Resolve numeric local labels (`1:` / `1b` / `1f`) per GAS rules:
 * `Nb` = nearest preceding `N:`, `Nf` = nearest following `N:`.
 */
function resolveLocal(refToken: string, fromLine: number, lines: ReturnType<typeof parseDocument>): vscode.Range | undefined {
  const m = refToken.match(/^(\d+)([bf])$/i);
  if (!m) return undefined;
  const target = m[1];
  const dir = m[2].toLowerCase() as "b" | "f";
  if (dir === "b") {
    for (let i = fromLine; i >= 0; i--) {
      const l = lines[i];
      if (l.label?.name === target) return l.label.range;
    }
  } else {
    for (let i = fromLine; i < lines.length; i++) {
      const l = lines[i];
      if (l.label?.name === target) return l.label.range;
    }
  }
  return undefined;
}

export class AsmDefinitionProvider implements vscode.DefinitionProvider {
  provideDefinition(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.Definition> {
    const tok = tokenAt(document, position);
    if (!tok) return undefined;
    const lines = parseDocument(document);

    // Numeric local label?
    const local = resolveLocal(tok.text, position.line, lines);
    if (local) return new vscode.Location(document.uri, local);

    // Named label — look for a defining label of the same name anywhere.
    const name = tok.text;
    const hits: vscode.Location[] = [];
    for (const l of lines) {
      if (l.label?.name === name) hits.push(new vscode.Location(document.uri, l.label.range));
    }
    return hits.length ? hits : undefined;
  }
}

export class AsmReferenceProvider implements vscode.ReferenceProvider {
  provideReferences(document: vscode.TextDocument, position: vscode.Position): vscode.ProviderResult<vscode.Location[]> {
    const tok = tokenAt(document, position);
    if (!tok) return undefined;
    const name = tok.text;
    const lines = parseDocument(document);
    const refs: vscode.Location[] = [];
    for (const l of lines) {
      if (l.label?.name === name) refs.push(new vscode.Location(document.uri, l.label.range));
      for (const op of l.operands) {
        if (op.text === name) refs.push(new vscode.Location(document.uri, op.range));
      }
    }
    return refs;
  }
}

export class AsmDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
  provideDocumentSymbols(document: vscode.TextDocument): vscode.ProviderResult<vscode.DocumentSymbol[]> {
    const lines = parseDocument(document);
    const symbols: vscode.DocumentSymbol[] = [];

    // Track which labels are marked .global or .type @function so the outline
    // groups instructions under their owning function.
    const globals = new Set<string>();
    const functions = new Set<string>();
    for (const l of lines) {
      const mn = l.mnemonic?.name.toLowerCase();
      if (mn === ".global" || mn === ".globl") {
        for (const op of l.operands) globals.add(op.text);
      }
      if (mn === ".type" && l.operands.length >= 2 && /@?function/i.test(l.operands[1].text)) {
        functions.add(l.operands[0].text.replace(/,$/, ""));
      }
    }

    let current: vscode.DocumentSymbol | null = null;
    for (const l of lines) {
      if (l.label) {
        const isFunc = functions.has(l.label.name) || globals.has(l.label.name);
        const kind = isFunc ? vscode.SymbolKind.Function : vscode.SymbolKind.Constant;
        const range = new vscode.Range(l.label.range.start, l.label.range.end);
        const sym = new vscode.DocumentSymbol(l.label.name, isFunc ? "function" : "label", kind, range, range);
        symbols.push(sym);
        if (isFunc) current = sym;
        else current = null;
      }
      // Extend the current function's range to cover the body.
      if (current && l.line > current.range.end.line) {
        current.range = new vscode.Range(current.range.start, new vscode.Position(l.line, document.lineAt(l.line).text.length));
      }
    }

    return symbols;
  }
}

export class AsmWorkspaceSymbolProvider implements vscode.WorkspaceSymbolProvider {
  async provideWorkspaceSymbols(query: string): Promise<vscode.SymbolInformation[]> {
    const files = await vscode.workspace.findFiles("**/*.{s,S}", "**/node_modules/**", 2000);
    const out: vscode.SymbolInformation[] = [];
    const lowerQ = query.toLowerCase();
    for (const uri of files) {
      let doc: vscode.TextDocument;
      try { doc = await vscode.workspace.openTextDocument(uri); }
      catch { continue; }
      const lines = parseDocument(doc);
      for (const l of lines) {
        if (!l.label) continue;
        if (lowerQ && !l.label.name.toLowerCase().includes(lowerQ)) continue;
        out.push(new vscode.SymbolInformation(
          l.label.name,
          vscode.SymbolKind.Function,
          "",
          new vscode.Location(uri, l.label.range),
        ));
      }
    }
    return out;
  }
}
