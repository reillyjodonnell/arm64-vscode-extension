// Instruction database, auto-generated from ARM's Machine-Readable Architecture
// (MRA) XML release. Regenerate with `scripts/gen_instructions.py`.
//
// Provenance: every entry's `source` field cites the MRA release it was derived
// from. The summaries, syntax forms, and category come straight from ARM's
// XML — we strip presentation markup but do not editorialize the content.

import raw from "./instructions.json";

export interface InstructionForm {
  label: string;   // e.g. "32-bit", "64-bit", "immediate", or ""
  syntax: string;  // e.g. "CSEL <Xd>, <Xn>, <Xm>, <cond>"
}

export interface InstructionInfo {
  name: string;
  category: string;
  summary: string;
  details: string;
  forms: InstructionForm[];
  aliases: string[];
  source: string;
}

const ALL: InstructionInfo[] = raw as InstructionInfo[];

export const INSTRUCTIONS: Record<string, InstructionInfo> = (() => {
  const m: Record<string, InstructionInfo> = {};
  for (const e of ALL) m[e.name] = e;
  return m;
})();

export function lookupInstruction(name: string): InstructionInfo | undefined {
  return INSTRUCTIONS[name.toLowerCase()];
}

export function allMnemonics(): string[] {
  return Object.keys(INSTRUCTIONS);
}

/** Human-friendly category name for display. */
export function categoryLabel(category: string): string {
  switch (category) {
    case "general":   return "general-purpose";
    case "system":    return "system";
    case "float":     return "scalar floating-point";
    case "fpsimd":    return "FP/SIMD";
    case "advsimd":   return "Advanced SIMD";
    case "sve":       return "SVE";
    case "sve2":      return "SVE2";
    case "mortlach":  return "SME";
    case "mortlach2": return "SME2";
    default:          return category;
  }
}
