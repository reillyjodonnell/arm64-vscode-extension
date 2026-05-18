// Condition codes — ARM ARM C1.2.4 (table of condition codes).
export interface ConditionInfo {
  code: string;
  meaning: string;
  flags: string;
}

export const CONDITIONS: Record<string, ConditionInfo> = {
  eq: { code: "EQ", meaning: "Equal",                       flags: "Z == 1" },
  ne: { code: "NE", meaning: "Not equal",                   flags: "Z == 0" },
  cs: { code: "CS", meaning: "Carry set / unsigned ≥",      flags: "C == 1 (synonym: HS)" },
  hs: { code: "HS", meaning: "Unsigned higher or same",     flags: "C == 1 (synonym: CS)" },
  cc: { code: "CC", meaning: "Carry clear / unsigned <",    flags: "C == 0 (synonym: LO)" },
  lo: { code: "LO", meaning: "Unsigned lower",              flags: "C == 0 (synonym: CC)" },
  mi: { code: "MI", meaning: "Minus / negative",            flags: "N == 1" },
  pl: { code: "PL", meaning: "Plus / positive or zero",     flags: "N == 0" },
  vs: { code: "VS", meaning: "Overflow",                    flags: "V == 1" },
  vc: { code: "VC", meaning: "No overflow",                 flags: "V == 0" },
  hi: { code: "HI", meaning: "Unsigned higher",             flags: "C == 1 AND Z == 0" },
  ls: { code: "LS", meaning: "Unsigned lower or same",      flags: "C == 0 OR Z == 1" },
  ge: { code: "GE", meaning: "Signed ≥",                    flags: "N == V" },
  lt: { code: "LT", meaning: "Signed <",                    flags: "N != V" },
  gt: { code: "GT", meaning: "Signed >",                    flags: "Z == 0 AND N == V" },
  le: { code: "LE", meaning: "Signed ≤",                    flags: "Z == 1 OR N != V" },
  al: { code: "AL", meaning: "Always",                      flags: "Any (only valid in conditional select aliases)" },
  nv: { code: "NV", meaning: "Always (historical NeVer)",   flags: "Any (synonym for AL in AArch64)" },
};

export function lookupCondition(code: string): ConditionInfo | undefined {
  return CONDITIONS[code.toLowerCase()];
}
