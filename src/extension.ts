import * as vscode from "vscode";
import { AsmHoverProvider } from "./hover";
import { AsmDefinitionProvider, AsmReferenceProvider, AsmDocumentSymbolProvider, AsmWorkspaceSymbolProvider } from "./navigation";
import { AsmCompletionProvider } from "./completion";
import { activateDiagnostics } from "./diagnostics";
import { AsmInlayHintsProvider } from "./inlayHints";

const SELECTOR: vscode.DocumentSelector = { language: "arm64-asm", scheme: "file" };

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.languages.registerHoverProvider(SELECTOR, new AsmHoverProvider()),
    vscode.languages.registerDefinitionProvider(SELECTOR, new AsmDefinitionProvider()),
    vscode.languages.registerReferenceProvider(SELECTOR, new AsmReferenceProvider()),
    vscode.languages.registerDocumentSymbolProvider(SELECTOR, new AsmDocumentSymbolProvider()),
    vscode.languages.registerWorkspaceSymbolProvider(new AsmWorkspaceSymbolProvider()),
    vscode.languages.registerCompletionItemProvider(SELECTOR, new AsmCompletionProvider(), ".", ":"),
    vscode.languages.registerInlayHintsProvider(SELECTOR, new AsmInlayHintsProvider()),
  );

  activateDiagnostics(context);
}

export function deactivate(): void {}
