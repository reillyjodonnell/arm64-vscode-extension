export interface RegisterInfo {
  name: string;
  kind: "gpr64" | "gpr32" | "fp" | "simd" | "sp" | "zero" | "pc" | "system";
  width: number;
  role?: string;
  preservation?: "caller-saved" | "callee-saved" | "special";
  alias?: string;
  notes?: string;
}

const gpr: Record<string, RegisterInfo> = {};

// AAPCS64 roles per ARM IHI 0055C.
const aapcs64: Record<number, { role: string; preservation: RegisterInfo["preservation"] }> = {
  0:  { role: "Argument 0 / return value (low)",  preservation: "caller-saved" },
  1:  { role: "Argument 1 / return value (high)", preservation: "caller-saved" },
  2:  { role: "Argument 2",                       preservation: "caller-saved" },
  3:  { role: "Argument 3",                       preservation: "caller-saved" },
  4:  { role: "Argument 4",                       preservation: "caller-saved" },
  5:  { role: "Argument 5",                       preservation: "caller-saved" },
  6:  { role: "Argument 6",                       preservation: "caller-saved" },
  7:  { role: "Argument 7",                       preservation: "caller-saved" },
  8:  { role: "Indirect result location / Linux syscall number", preservation: "caller-saved" },
  9:  { role: "Temporary",                        preservation: "caller-saved" },
  10: { role: "Temporary",                        preservation: "caller-saved" },
  11: { role: "Temporary",                        preservation: "caller-saved" },
  12: { role: "Temporary",                        preservation: "caller-saved" },
  13: { role: "Temporary",                        preservation: "caller-saved" },
  14: { role: "Temporary",                        preservation: "caller-saved" },
  15: { role: "Temporary",                        preservation: "caller-saved" },
  16: { role: "Intra-procedure-call scratch (IP0)", preservation: "caller-saved" },
  17: { role: "Intra-procedure-call scratch (IP1)", preservation: "caller-saved" },
  18: { role: "Platform register (do not use as general temp)", preservation: "special" },
  19: { role: "Callee-saved",                     preservation: "callee-saved" },
  20: { role: "Callee-saved",                     preservation: "callee-saved" },
  21: { role: "Callee-saved",                     preservation: "callee-saved" },
  22: { role: "Callee-saved",                     preservation: "callee-saved" },
  23: { role: "Callee-saved",                     preservation: "callee-saved" },
  24: { role: "Callee-saved",                     preservation: "callee-saved" },
  25: { role: "Callee-saved",                     preservation: "callee-saved" },
  26: { role: "Callee-saved",                     preservation: "callee-saved" },
  27: { role: "Callee-saved",                     preservation: "callee-saved" },
  28: { role: "Callee-saved",                     preservation: "callee-saved" },
  29: { role: "Frame pointer (FP)",               preservation: "callee-saved" },
  30: { role: "Link register (LR) — return address. Callee must preserve if it makes further calls.", preservation: "callee-saved" },
};

for (let i = 0; i <= 30; i++) {
  const meta = aapcs64[i];
  gpr[`x${i}`] = { name: `x${i}`, kind: "gpr64", width: 64, role: meta.role, preservation: meta.preservation };
  gpr[`w${i}`] = { name: `w${i}`, kind: "gpr32", width: 32, role: meta.role + " (low 32 bits)", preservation: meta.preservation };
}

gpr["x29"].alias = "fp";
gpr["x30"].alias = "lr";
gpr["fp"]  = { ...gpr["x29"], name: "fp", alias: "x29" };
gpr["lr"]  = { ...gpr["x30"], name: "lr", alias: "x30" };
gpr["xzr"] = { name: "xzr", kind: "zero", width: 64, role: "Zero register — reads as 0, writes discarded" };
gpr["wzr"] = { name: "wzr", kind: "zero", width: 32, role: "Zero register — reads as 0, writes discarded" };
gpr["sp"]  = { name: "sp",  kind: "sp",   width: 64, role: "Stack pointer. Must be 16-byte aligned at public interfaces.", preservation: "special" };
gpr["wsp"] = { name: "wsp", kind: "sp",   width: 32, role: "Low 32 bits of SP. Rarely used.", preservation: "special" };
gpr["pc"]  = { name: "pc",  kind: "pc",   width: 64, role: "Program counter — not directly addressable; use ADR/ADRP." };

// SIMD/FP scalar views. Per AAPCS64: v0–v7 args, v0 return, v8–v15 callee-saved
// (low 64 bits only), v16–v31 caller-saved.
const fpRole = (i: number): { role: string; preservation: RegisterInfo["preservation"] } => {
  if (i <= 7)  return { role: `FP/SIMD argument ${i} / return value (v${i})`, preservation: "caller-saved" };
  if (i <= 15) return { role: "Callee-saved (low 64 bits only)",              preservation: "callee-saved" };
  return        { role: "Caller-saved temporary",                              preservation: "caller-saved" };
};

for (let i = 0; i <= 31; i++) {
  const m = fpRole(i);
  gpr[`v${i}`] = { name: `v${i}`, kind: "simd", width: 128, role: m.role, preservation: m.preservation };
  gpr[`q${i}`] = { name: `q${i}`, kind: "fp",   width: 128, role: m.role + " — 128-bit scalar view",  preservation: m.preservation };
  gpr[`d${i}`] = { name: `d${i}`, kind: "fp",   width: 64,  role: m.role + " — 64-bit double view",    preservation: m.preservation };
  gpr[`s${i}`] = { name: `s${i}`, kind: "fp",   width: 32,  role: m.role + " — 32-bit single view",    preservation: m.preservation };
  gpr[`h${i}`] = { name: `h${i}`, kind: "fp",   width: 16,  role: m.role + " — 16-bit half view",      preservation: m.preservation };
  gpr[`b${i}`] = { name: `b${i}`, kind: "fp",   width: 8,   role: m.role + " — 8-bit byte view",       preservation: m.preservation };
}

// Selected system registers users actually type by name.
const systemRegs: Record<string, string> = {
  nzcv:         "Condition flags (N,Z,C,V). Updated by `cmp`, `tst`, S-suffixed insns; read via MRS.",
  fpcr:         "Floating-point control register — rounding mode, exception traps.",
  fpsr:         "Floating-point status register — cumulative exception flags.",
  daif:         "Debug, SError, IRQ, FIQ mask bits.",
  currentel:    "Current Exception Level (read-only).",
  spsel:        "Stack pointer select (SP_EL0 vs SP_ELx).",
  tpidr_el0:    "Thread-pointer register. Linux glibc uses this for TLS.",
  tpidrro_el0:  "Read-only thread pointer for EL0.",
  cntvct_el0:   "Virtual count register — high-resolution monotonic counter.",
  cntfrq_el0:   "Counter frequency (Hz).",
  midr_el1:     "Main ID register — CPU implementer/part identification.",
  mpidr_el1:    "Multiprocessor affinity register — core/cluster ID.",
  sctlr_el1:    "System control register (EL1) — MMU/cache/alignment enables.",
  ttbr0_el1:    "Translation table base register 0 (user-space).",
  ttbr1_el1:    "Translation table base register 1 (kernel-space).",
  tcr_el1:      "Translation control register.",
  mair_el1:     "Memory attribute indirection register.",
  vbar_el1:     "Vector base address register (EL1 exception vectors).",
  esr_el1:      "Exception syndrome register.",
  far_el1:      "Fault address register.",
  elr_el1:      "Exception link register — return address from exception.",
  spsr_el1:     "Saved program status register.",
  pan:          "Privileged Access Never.",
  uao:          "User Access Override.",
  ssbs:         "Speculative Store Bypass Safe.",
  dit:          "Data Independent Timing.",
};

for (const [name, role] of Object.entries(systemRegs)) {
  gpr[name] = { name, kind: "system", width: 64, role };
}

export const REGISTERS: Record<string, RegisterInfo> = gpr;

export function lookupRegister(token: string): RegisterInfo | undefined {
  return REGISTERS[token.toLowerCase()];
}

const SIMD_ARRANGEMENT = /^(v(?:[0-9]|[12][0-9]|3[01]))\.(\d*[bhsd])$/i;
export function lookupSimdArrangement(token: string): { base: RegisterInfo; arrangement: string } | undefined {
  const m = token.match(SIMD_ARRANGEMENT);
  if (!m) return undefined;
  const base = REGISTERS[m[1].toLowerCase()];
  if (!base) return undefined;
  return { base, arrangement: m[2].toLowerCase() };
}

export function arrangementDescription(arr: string): string {
  const table: Record<string, string> = {
    "16b": "16 × 8-bit (full 128-bit vector of bytes)",
    "8b":  "8 × 8-bit (low 64 bits)",
    "8h":  "8 × 16-bit half-words",
    "4h":  "4 × 16-bit half-words (low 64 bits)",
    "4s":  "4 × 32-bit single-precision / words",
    "2s":  "2 × 32-bit (low 64 bits)",
    "2d":  "2 × 64-bit double-precision / doublewords",
    "1d":  "1 × 64-bit (low 64 bits)",
    "b":   "scalar byte (8-bit)",
    "h":   "scalar half (16-bit)",
    "s":   "scalar single (32-bit)",
    "d":   "scalar double (64-bit)",
  };
  return table[arr] ?? `vector arrangement ${arr}`;
}
