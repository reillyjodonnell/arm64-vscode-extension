import * as vscode from "vscode";
import { INSTRUCTIONS, lookupInstruction } from "./data/instructions";
import { REGISTERS, lookupRegister } from "./data/registers";
import { DIRECTIVES } from "./data/directives";
import { CONDITIONS } from "./data/conditions";
import { RELOCATIONS } from "./data/relocations";
import { parseDocument } from "./parser";

export class AsmCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    _token: vscode.CancellationToken,
    context: vscode.CompletionContext,
  ): vscode.ProviderResult<vscode.CompletionItem[]> {
    const linePrefix = document.lineAt(position).text.slice(0, position.character);
    const items: vscode.CompletionItem[] = [];

    // Directive: `.` at start of trimmed line.
    if (/^\s*\.\w*$/.test(linePrefix)) {
      for (const d of Object.values(DIRECTIVES)) {
        const item = new vscode.CompletionItem(d.name, vscode.CompletionItemKind.Keyword);
        item.detail = d.category;
        item.documentation = new vscode.MarkdownString(d.summary);
        items.push(item);
      }
      return items;
    }

    // Conditional branch suffix: typing `b.`
    if (/\bb\.\w*$/i.test(linePrefix)) {
      for (const c of Object.values(CONDITIONS)) {
        const item = new vscode.CompletionItem(c.code.toLowerCase(), vscode.CompletionItemKind.Keyword);
        item.detail = c.meaning;
        item.documentation = new vscode.MarkdownString(`Branch if **${c.meaning}** — \`${c.flags}\``);
        items.push(item);
      }
      return items;
    }

    // Relocation operator: typing `:`
    if (/:\w*$/.test(linePrefix) && !/^\s*\S+:/.test(linePrefix)) {
      for (const r of Object.values(RELOCATIONS)) {
        const item = new vscode.CompletionItem(r.name, vscode.CompletionItemKind.Operator);
        item.documentation = new vscode.MarkdownString(r.description);
        items.push(item);
      }
      return items;
    }

    // After a mnemonic — suggest registers, plus labels from the document.
    const isAfterMnemonic = /^\s*(\.?[A-Za-z][\w.]*)\s+/.test(linePrefix);
    if (isAfterMnemonic) {
      for (const reg of Object.values(REGISTERS)) {
        const item = new vscode.CompletionItem(reg.name, vscode.CompletionItemKind.Variable);
        item.detail = reg.role ?? reg.kind;
        if (reg.preservation) item.documentation = new vscode.MarkdownString(`**${reg.preservation}**`);
        items.push(item);
      }
      // Labels defined in this document.
      for (const l of parseDocument(document)) {
        if (!l.label || /^\d+$/.test(l.label.name)) continue;
        const item = new vscode.CompletionItem(l.label.name, vscode.CompletionItemKind.Function);
        item.detail = "label";
        items.push(item);
      }
      return items;
    }

    // Default: suggest mnemonics at the start of a line.
    if (/^\s*\w*$/.test(linePrefix)) {
      for (const ins of Object.values(INSTRUCTIONS)) {
        const item = new vscode.CompletionItem(ins.name, vscode.CompletionItemKind.Function);
        item.detail = ins.category;
        item.documentation = new vscode.MarkdownString(ins.summary);
        items.push(item);
      }
      // Conditional branches.
      for (const c of Object.values(CONDITIONS)) {
        const name = `b.${c.code.toLowerCase()}`;
        const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Function);
        item.detail = `branch if ${c.meaning.toLowerCase()}`;
        items.push(item);
      }
      return items;
    }

    return items;
  }
}
