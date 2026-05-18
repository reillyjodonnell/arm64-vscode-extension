import { lookupSyscall } from "./syscalls";

// Per-instruction transliteration to C-style pseudocode.
//
// Each handler is a *sound* template: it either renders an expression that is
// mathematically equivalent to what the instruction does at the architectural
// level, or it returns undefined and we emit nothing. We never guess.
//
// Operand handling: callers pass operands as strings with commas/punctuation
// already stripped. Addressing-mode operands keep their `[ ]` and `!` so we
// can reconstruct pre/post-index semantics.

export type SemHandler = (operands: string[]) => string | undefined;

/* ── small helpers ────────────────────────────────────────────────────────── */

const stripPunct = (s: string): string => s.replace(/[,!]+$/, "").trim();

const isImm = (s: string): boolean => s.startsWith("#");
const isAddr = (s: string): boolean => s.startsWith("[");
const isReg = (s: string): boolean => /^[xwbhsdqv]\w+$/i.test(s) || /^(sp|wsp|xzr|wzr|lr|fp|pc)$/i.test(s);

const imm = (s: string): string => s.slice(1); // drop '#'

/**
 * Render an addressing-mode operand to a C-style memory expression.
 * Returns { addr, write, kind } where:
 *   addr  — the expression for the effective address
 *   write — if a write-back occurs, the assignment string ("xn = …") or undefined
 *   kind  — 'pre' (write-back before access), 'post' (after), or 'none'
 */
function decodeAddr(raw: string, postImm?: string): { addr: string; write?: string; kind: "pre" | "post" | "none" } | undefined {
  // post-index syntax is split across two operands: "[xn]" then "#imm"
  if (raw === "[" || !raw.startsWith("[")) return undefined;

  const writeback = raw.endsWith("]!");
  const body = raw.replace(/\]!?$/, "").slice(1).trim(); // strip '[' and ']' (or ']!')
  // body is like: "xn"  |  "xn, #imm"  |  "xn, xm"  |  "xn, xm, lsl #N"  |  "xn, xm, sxtw #N"
  const parts = body.split(",").map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return undefined;
  const base = parts[0];
  if (!isReg(base)) return undefined;

  if (parts.length === 1) {
    if (postImm) {
      // Post-index: access *base, then base += postImm.
      const n = stripPunct(postImm);
      if (!isImm(n)) return undefined;
      return { addr: `*${base}`, write: `${base} += ${imm(n)}`, kind: "post" };
    }
    return { addr: `*${base}`, kind: "none" };
  }

  // Has an offset/index.
  const second = parts[1];
  let offsetExpr: string;
  if (isImm(second)) {
    const v = imm(second);
    // Drop "+ 0".
    if (v === "0" || v === "0x0") {
      offsetExpr = "";
    } else if (v.startsWith("-")) {
      offsetExpr = ` - ${v.slice(1)}`;
    } else {
      offsetExpr = ` + ${v}`;
    }
  } else if (isReg(second)) {
    let term = second;
    if (parts.length >= 3) {
      const m = parts[2].match(/^(lsl|lsr|asr|ror|sxtw|sxtx|sxth|sxtb|uxtw|uxtx|uxth|uxtb)\s*(?:#(\d+))?$/i);
      if (m) {
        const op = m[1].toLowerCase();
        const n = m[2];
        if (op === "lsl" && n) term = `(${second} << ${n})`;
        else if (op === "lsr" && n) term = `((unsigned)${second} >> ${n})`;
        else if (op === "asr" && n) term = `(${second} >> ${n})`;
        else if (n) term = `${op}(${second}, ${n})`;
        else term = `${op}(${second})`;
      } else {
        // Unknown trailing extension — bail rather than guess.
        return undefined;
      }
    }
    offsetExpr = ` + ${term}`;
  } else {
    return undefined;
  }

  const addr = `*(${base}${offsetExpr})`;
  if (writeback) {
    // Pre-index: base += offset; access *base.
    return { addr: `*${base}`, write: `${base} = ${base}${offsetExpr}`, kind: "pre" };
  }
  return { addr, kind: "none" };
}

/** Express an immediate operand for printing: keeps prefix off. */
function renderImm(s: string): string | undefined {
  if (!isImm(s)) return undefined;
  return imm(s);
}

/** Parse an immediate's numeric value (without the leading '#'). */
function parseImmExact(body: string): number | undefined {
  const negative = body.startsWith("-");
  const b = negative ? body.slice(1) : body;
  let n: number;
  if (b.startsWith("0x") || b.startsWith("0X")) n = parseInt(b, 16);
  else if (b.startsWith("0b") || b.startsWith("0B")) n = parseInt(b.slice(2), 2);
  else if (/^\d+$/.test(b)) n = parseInt(b, 10);
  else return undefined;
  if (Number.isNaN(n)) return undefined;
  return negative ? -n : n;
}

/** Try to render an arbitrary operand (register or immediate). */
function renderRegOrImm(s: string): string | undefined {
  if (isReg(s)) return s;
  if (isImm(s)) return imm(s);
  return undefined;
}

/* ── handlers ─────────────────────────────────────────────────────────────── */

/** Parse a trailing shift like `lsl #3`. The tokens may be split or joined. */
function parseShiftTail(ops: string[], startIdx: number): { kind: string; amount: string } | undefined {
  // Either a single combined token "lsl #N" / "lsl#N", or two tokens "lsl" "#N".
  const a = ops[startIdx];
  if (!a) return undefined;
  const combined = stripPunct(a).toLowerCase().match(/^(lsl|lsr|asr|ror)\s*#?(\d+)$/);
  if (combined) return { kind: combined[1], amount: combined[2] };
  const justKind = stripPunct(a).toLowerCase().match(/^(lsl|lsr|asr|ror)$/);
  if (justKind && ops[startIdx + 1]) {
    const b = stripPunct(ops[startIdx + 1]);
    if (isImm(b)) return { kind: justKind[1], amount: imm(b) };
  }
  return undefined;
}

function renderShifted(rm: string, shift: { kind: string; amount: string }): string {
  const op = shift.kind === "lsl" ? "<<" : shift.kind === "lsr" ? ">>" : shift.kind === "asr" ? ">>" : "ror";
  if (shift.kind === "ror") return `ror(${rm}, ${shift.amount})`;
  if (shift.kind === "lsr") return `((unsigned)${rm} >> ${shift.amount})`;
  return `(${rm} ${op} ${shift.amount})`;
}

const bin = (op: string): SemHandler => (ops) => {
  if (ops.length < 3) return undefined;
  const d = stripPunct(ops[0]); const n = stripPunct(ops[1]); const m = stripPunct(ops[2]);
  const rd = isReg(d) ? d : undefined;
  const rn = renderRegOrImm(n);
  const rm = renderRegOrImm(m);
  if (!rd || !rn || !rm) return undefined;
  const shift = parseShiftTail(ops, 3);
  const rhs = shift ? renderShifted(rm, shift) : rm;
  return `${rd} = ${rn} ${op} ${rhs}`;
};

const binFlags = (op: string): SemHandler => (ops) => {
  const base = bin(op)(ops);
  return base ? `${base}  (sets NZCV)` : undefined;
};

const handlers: Record<string, SemHandler> = {
  /* ── move ── */
  mov: (ops) => {
    if (ops.length < 2) return undefined;
    const d = stripPunct(ops[0]); const s = stripPunct(ops[1]);
    const v = renderRegOrImm(s);
    if (!isReg(d) || !v) return undefined;
    // Linux syscall hint: x8 / w8 carries the syscall number on AArch64 Linux.
    const dl = d.toLowerCase();
    if ((dl === "x8" || dl === "w8") && isImm(s)) {
      const n = parseImmExact(imm(s));
      if (n !== undefined) {
        const sysName = lookupSyscall(n);
        if (sysName) return `${d} = ${v}  (Linux syscall: ${sysName})`;
      }
    }
    return `${d} = ${v}`;
  },
  movz: (ops) => {
    if (ops.length < 2) return undefined;
    const d = stripPunct(ops[0]); const i = stripPunct(ops[1]);
    if (!isReg(d) || !isImm(i)) return undefined;
    const sh = parseShiftTail(ops, 2);
    return sh && sh.kind === "lsl" ? `${d} = ${imm(i)} << ${sh.amount}` : `${d} = ${imm(i)}`;
  },
  movk: (ops) => {
    if (ops.length < 2) return undefined;
    const d = stripPunct(ops[0]); const i = stripPunct(ops[1]);
    if (!isReg(d) || !isImm(i)) return undefined;
    const sh = parseShiftTail(ops, 2);
    const shiftAmt = sh && sh.kind === "lsl" ? parseInt(sh.amount, 10) : 0;
    return `${d}[${shiftAmt + 15}:${shiftAmt}] = ${imm(i)}`;
  },
  movn: (ops) => {
    if (ops.length < 2) return undefined;
    const d = stripPunct(ops[0]); const i = stripPunct(ops[1]);
    if (!isReg(d) || !isImm(i)) return undefined;
    const sh = parseShiftTail(ops, 2);
    return sh && sh.kind === "lsl" ? `${d} = ~(${imm(i)} << ${sh.amount})` : `${d} = ~${imm(i)}`;
  },
  adr:  (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) ? `${stripPunct(ops[0])} = &${stripPunct(ops[1])}` : undefined,
  adrp: (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) ? `${stripPunct(ops[0])} = page(&${stripPunct(ops[1])})` : undefined,

  /* ── arithmetic ── */
  add:  bin("+"),
  adds: binFlags("+"),
  sub:  bin("-"),
  subs: binFlags("-"),
  mul:  bin("*"),
  sdiv: bin("/"),
  udiv: (ops) => {
    const base = bin("/")(ops);
    return base ? `${base}  (unsigned)` : undefined;
  },
  neg:  (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) && isReg(stripPunct(ops[1])) ? `${stripPunct(ops[0])} = -${stripPunct(ops[1])}` : undefined,
  cmp:  (ops) => {
    if (ops.length < 2) return undefined;
    const a = stripPunct(ops[0]); const b = stripPunct(ops[1]);
    const bv = renderRegOrImm(b);
    if (!isReg(a) || !bv) return undefined;
    return `NZCV = cmp(${a}, ${bv})`;
  },
  cmn:  (ops) => {
    if (ops.length < 2) return undefined;
    const a = stripPunct(ops[0]); const b = stripPunct(ops[1]);
    const bv = renderRegOrImm(b);
    if (!isReg(a) || !bv) return undefined;
    return `NZCV = cmp(${a}, -${bv})`;
  },
  madd: (ops) => {
    if (ops.length < 4) return undefined;
    const [d, n, m, a] = ops.map(stripPunct);
    if (![d, n, m, a].every(isReg)) return undefined;
    return `${d} = ${a} + ${n} * ${m}`;
  },
  msub: (ops) => {
    if (ops.length < 4) return undefined;
    const [d, n, m, a] = ops.map(stripPunct);
    if (![d, n, m, a].every(isReg)) return undefined;
    return `${d} = ${a} - ${n} * ${m}`;
  },

  /* ── logical / shift ── */
  and:  bin("&"),
  ands: binFlags("&"),
  orr:  bin("|"),
  eor:  bin("^"),
  bic:  (ops) => {
    if (ops.length < 3) return undefined;
    const [d, n, m] = ops.map(stripPunct);
    return isReg(d) && isReg(n) && renderRegOrImm(m) ? `${d} = ${n} & ~${renderRegOrImm(m)}` : undefined;
  },
  mvn:  (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) && isReg(stripPunct(ops[1])) ? `${stripPunct(ops[0])} = ~${stripPunct(ops[1])}` : undefined,
  tst:  (ops) => {
    if (ops.length < 2) return undefined;
    const a = stripPunct(ops[0]); const b = stripPunct(ops[1]);
    const bv = renderRegOrImm(b);
    return isReg(a) && bv ? `NZCV = test(${a} & ${bv})` : undefined;
  },
  lsl:  bin("<<"),
  lsr:  (ops) => {
    if (ops.length < 3) return undefined;
    const [d, n, m] = ops.map(stripPunct);
    return isReg(d) && isReg(n) && renderRegOrImm(m) ? `${d} = (unsigned)${n} >> ${renderRegOrImm(m)}` : undefined;
  },
  asr:  bin(">>"),

  clz:  (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) && isReg(stripPunct(ops[1])) ? `${stripPunct(ops[0])} = count_leading_zeros(${stripPunct(ops[1])})` : undefined,
  rbit: (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) && isReg(stripPunct(ops[1])) ? `${stripPunct(ops[0])} = reverse_bits(${stripPunct(ops[1])})` : undefined,
  rev:  (ops) => ops.length >= 2 && isReg(stripPunct(ops[0])) && isReg(stripPunct(ops[1])) ? `${stripPunct(ops[0])} = bswap(${stripPunct(ops[1])})` : undefined,
  sxtb: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (int8_t)${stripPunct(ops[1])}` : undefined,
  sxth: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (int16_t)${stripPunct(ops[1])}` : undefined,
  sxtw: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (int32_t)${stripPunct(ops[1])}` : undefined,
  uxtb: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (uint8_t)${stripPunct(ops[1])}` : undefined,
  uxth: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (uint16_t)${stripPunct(ops[1])}` : undefined,
  uxtw: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (uint32_t)${stripPunct(ops[1])}` : undefined,

  /* ── conditional select ── */
  csel:  (ops) => ops.length >= 4 ? `${stripPunct(ops[0])} = (${stripPunct(ops[3])}) ? ${stripPunct(ops[1])} : ${stripPunct(ops[2])}` : undefined,
  csinc: (ops) => ops.length >= 4 ? `${stripPunct(ops[0])} = (${stripPunct(ops[3])}) ? ${stripPunct(ops[1])} : ${stripPunct(ops[2])} + 1` : undefined,
  csinv: (ops) => ops.length >= 4 ? `${stripPunct(ops[0])} = (${stripPunct(ops[3])}) ? ${stripPunct(ops[1])} : ~${stripPunct(ops[2])}` : undefined,
  csneg: (ops) => ops.length >= 4 ? `${stripPunct(ops[0])} = (${stripPunct(ops[3])}) ? ${stripPunct(ops[1])} : -${stripPunct(ops[2])}` : undefined,
  cset:  (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (${stripPunct(ops[1])}) ? 1 : 0` : undefined,
  csetm: (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = (${stripPunct(ops[1])}) ? -1 : 0` : undefined,
  cinc:  (ops) => ops.length >= 3 ? `${stripPunct(ops[0])} = (${stripPunct(ops[2])}) ? ${stripPunct(ops[1])} + 1 : ${stripPunct(ops[1])}` : undefined,
  cneg:  (ops) => ops.length >= 3 ? `${stripPunct(ops[0])} = (${stripPunct(ops[2])}) ? -${stripPunct(ops[1])} : ${stripPunct(ops[1])}` : undefined,

  /* ── load ── */
  ldr:   loadHandler("*"),
  ldrb:  loadHandler("(uint8_t)*"),
  ldrh:  loadHandler("(uint16_t)*"),
  ldrsb: loadHandler("(int8_t)*"),
  ldrsh: loadHandler("(int16_t)*"),
  ldrsw: loadHandler("(int32_t)*"),
  ldur:  loadHandler("*"),
  ldar:  loadHandler("acquire_load *"),
  ldaxr: loadHandler("acquire_exclusive_load *"),
  ldxr:  loadHandler("exclusive_load *"),

  /* ── store ── */
  str:   storeHandler(""),
  strb:  storeHandler("(uint8_t)"),
  strh:  storeHandler("(uint16_t)"),
  stur:  storeHandler(""),
  stlr:  storeHandler("release_store "),

  /* ── pair load/store ── */
  ldp: (ops) => pairHandler("load", ops),
  stp: (ops) => pairHandler("store", ops),

  /* ── branch ── */
  b:    (ops) => ops.length >= 1 ? `goto ${stripPunct(ops[0])}` : undefined,
  bl:   (ops) => ops.length >= 1 ? `x30 = next_pc; goto ${stripPunct(ops[0])}` : undefined,
  br:   (ops) => ops.length >= 1 && isReg(stripPunct(ops[0])) ? `goto *${stripPunct(ops[0])}` : undefined,
  blr:  (ops) => ops.length >= 1 && isReg(stripPunct(ops[0])) ? `x30 = next_pc; goto *${stripPunct(ops[0])}` : undefined,
  ret:  (ops) => ops.length === 0 ? `goto *x30  (return)` : isReg(stripPunct(ops[0])) ? `goto *${stripPunct(ops[0])}  (return)` : undefined,
  cbz:  (ops) => ops.length >= 2 ? `if (${stripPunct(ops[0])} == 0) goto ${stripPunct(ops[1])}` : undefined,
  cbnz: (ops) => ops.length >= 2 ? `if (${stripPunct(ops[0])} != 0) goto ${stripPunct(ops[1])}` : undefined,
  tbz:  (ops) => ops.length >= 3 ? `if ((${stripPunct(ops[0])} >> ${imm(stripPunct(ops[1]))}) & 1 == 0) goto ${stripPunct(ops[2])}` : undefined,
  tbnz: (ops) => ops.length >= 3 ? `if ((${stripPunct(ops[0])} >> ${imm(stripPunct(ops[1]))}) & 1 != 0) goto ${stripPunct(ops[2])}` : undefined,

  /* ── system ── */
  nop:  () => `(no operation)`,
  svc:  (ops) => ops.length >= 1 ? `syscall(x8, x0..x5)  // imm=${imm(stripPunct(ops[0]))}` : undefined,
  brk:  (ops) => ops.length >= 1 ? `software breakpoint  // imm=${imm(stripPunct(ops[0]))}` : undefined,
  msr:  (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = ${stripPunct(ops[1])}  (system reg write)` : undefined,
  mrs:  (ops) => ops.length >= 2 ? `${stripPunct(ops[0])} = ${stripPunct(ops[1])}  (system reg read)` : undefined,
  isb:  () => `instruction barrier`,
  dmb:  (ops) => ops.length >= 1 ? `data memory barrier (${stripPunct(ops[0]).toLowerCase()})` : `data memory barrier`,
  dsb:  (ops) => ops.length >= 1 ? `data sync barrier (${stripPunct(ops[0]).toLowerCase()})` : `data sync barrier`,
  yield:() => `hint: yield`,
  wfe:  () => `wait for event`,
  wfi:  () => `wait for interrupt`,
  sev:  () => `send event`,

  /* ── pointer auth ── */
  paciasp: () => `x30 = sign(x30, sp, key_a)  // PAC prologue`,
  autiasp: () => `x30 = auth(x30, sp, key_a)  // PAC epilogue`,
  pacibsp: () => `x30 = sign(x30, sp, key_b)`,
  autibsp: () => `x30 = auth(x30, sp, key_b)`,
};

function loadHandler(prefix: string): SemHandler {
  return (ops) => {
    if (ops.length < 2) return undefined;
    const d = stripPunct(ops[0]);
    if (!isReg(d)) return undefined;
    const addrTok = ops[1];
    if (!isAddr(addrTok)) return undefined;
    const post = ops[2] && isImm(stripPunct(ops[2])) ? ops[2] : undefined;
    const a = decodeAddr(addrTok, post);
    if (!a) return undefined;
    const load = `${d} = ${prefix}${a.addr.replace(/^\*/, "")}`;
    if (a.kind === "pre")  return `${a.write}; ${load}`;
    if (a.kind === "post") return `${load}; ${a.write}`;
    return load;
  };
}

function storeHandler(cast: string): SemHandler {
  return (ops) => {
    if (ops.length < 2) return undefined;
    const s = stripPunct(ops[0]);
    if (!isReg(s)) return undefined;
    const addrTok = ops[1];
    if (!isAddr(addrTok)) return undefined;
    const post = ops[2] && isImm(stripPunct(ops[2])) ? ops[2] : undefined;
    const a = decodeAddr(addrTok, post);
    if (!a) return undefined;
    const store = `${a.addr.replace(/^\*/, "*")} = ${cast}${s}`;
    if (a.kind === "pre")  return `${a.write}; ${store}`;
    if (a.kind === "post") return `${store}; ${a.write}`;
    return store;
  };
}

function pairHandler(kind: "load" | "store", ops: string[]): string | undefined {
  if (ops.length < 3) return undefined;
  const t1 = stripPunct(ops[0]); const t2 = stripPunct(ops[1]);
  if (!isReg(t1) || !isReg(t2)) return undefined;
  const addrTok = ops[2];
  if (!isAddr(addrTok)) return undefined;
  const post = ops[3] && isImm(stripPunct(ops[3])) ? ops[3] : undefined;
  const a = decodeAddr(addrTok, post);
  if (!a) return undefined;
  // Access size is 8 bytes for X/D regs, 4 for W/S regs, 16 for Q.
  const reg1Lower = t1.toLowerCase();
  const elemSize = reg1Lower.startsWith("q") ? 16 : reg1Lower.startsWith("w") || reg1Lower.startsWith("s") ? 4 : 8;
  // Render the second-element address by replacing trailing ')' with ' + elemSize)'
  // when we have a "*( … )" form, or fall back to base + elemSize.
  let addr2: string;
  const m = a.addr.match(/^\*\((.+)\)$/);
  if (m) addr2 = `*(${m[1]} + ${elemSize})`;
  else if (a.addr.startsWith("*")) addr2 = `*(${a.addr.slice(1)} + ${elemSize})`;
  else return undefined;
  let body: string;
  if (kind === "load") {
    body = `${t1} = ${a.addr}; ${t2} = ${addr2}`;
  } else {
    body = `${a.addr} = ${t1}; ${addr2} = ${t2}`;
  }
  if (a.kind === "pre")  return `${a.write}; ${body}`;
  if (a.kind === "post") return `${body}; ${a.write}`;
  return body;
}

/** Resolve a handler. Also matches `b.<cond>`. */
export function lookupSemantics(mnemonic: string): SemHandler | undefined {
  const m = mnemonic.toLowerCase();
  if (handlers[m]) return handlers[m];
  if (m.startsWith("b.")) {
    const cc = m.slice(2);
    return (ops) => ops.length >= 1 ? `if (${cc}) goto ${stripPunct(ops[0])}` : undefined;
  }
  return undefined;
}
