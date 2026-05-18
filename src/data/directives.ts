// GNU `as` directives most commonly seen in AArch64 source.
// Reference: GAS manual, https://sourceware.org/binutils/docs/as/
export interface DirectiveInfo {
  name: string;
  category: "section" | "symbol" | "data" | "align" | "macro" | "conditional" | "set" | "debug" | "arch" | "other";
  summary: string;
  syntax?: string;
}

const D = (info: DirectiveInfo): [string, DirectiveInfo] => [info.name, info];

const entries: DirectiveInfo[] = [
  // Sections
  { name: ".text",        category: "section", summary: "Switch to the .text section (executable code)." },
  { name: ".data",        category: "section", summary: "Switch to the .data section (initialized writable data)." },
  { name: ".bss",         category: "section", summary: "Switch to the .bss section (zero-initialized data, occupies no file space)." },
  { name: ".rodata",      category: "section", summary: "Switch to the .rodata section (read-only data)." },
  { name: ".section",     category: "section", summary: "Switch to a named section. Optional flags/type/group.", syntax: ".section <name>[,\"<flags>\"[,@<type>[,<entsize>,<group>,<linkage>]]]" },
  { name: ".pushsection", category: "section", summary: "Push current section onto the stack and switch." },
  { name: ".popsection",  category: "section", summary: "Pop the section stack, restoring the previous section." },
  { name: ".previous",    category: "section", summary: "Switch to the previously active section." },

  // Symbol attributes
  { name: ".global",  category: "symbol", summary: "Mark a symbol as externally visible (synonym for .globl)." },
  { name: ".globl",   category: "symbol", summary: "Mark a symbol as externally visible." },
  { name: ".local",   category: "symbol", summary: "Mark a symbol as local to the translation unit." },
  { name: ".extern",  category: "symbol", summary: "Declare an external symbol (informational in GAS)." },
  { name: ".weak",    category: "symbol", summary: "Mark a symbol as weak — may be overridden by a strong definition." },
  { name: ".weakref", category: "symbol", summary: "Define an alias that's a weak reference to another symbol." },
  { name: ".hidden",  category: "symbol", summary: "ELF visibility: symbol is hidden from other shared objects." },
  { name: ".protected", category: "symbol", summary: "ELF visibility: symbol is global but cannot be preempted." },
  { name: ".internal", category: "symbol", summary: "ELF visibility: symbol must be referenced only via the executable that contains it." },
  { name: ".type",    category: "symbol", summary: "Set the ELF symbol type. Common: @function, @object.", syntax: ".type <symbol>, @<type>" },
  { name: ".size",    category: "symbol", summary: "Set the ELF symbol size — usually `.size foo, .-foo` after a function body." },
  { name: ".comm",    category: "symbol", summary: "Define common (uninitialized, mergeable) symbol." },
  { name: ".lcomm",   category: "symbol", summary: "Define local common symbol (placed in BSS)." },

  // Data
  { name: ".byte",    category: "data", summary: "Emit 8-bit value(s)." },
  { name: ".hword",   category: "data", summary: "Emit 16-bit value(s) (synonym .short, .2byte)." },
  { name: ".short",   category: "data", summary: "Emit 16-bit value(s)." },
  { name: ".word",    category: "data", summary: "Emit 32-bit value(s) (synonym .long, .4byte). On AArch64 a 'word' is 32 bits." },
  { name: ".long",    category: "data", summary: "Emit 32-bit value(s)." },
  { name: ".quad",    category: "data", summary: "Emit 64-bit value(s) (synonym .8byte)." },
  { name: ".octa",    category: "data", summary: "Emit 128-bit value(s)." },
  { name: ".ascii",   category: "data", summary: "Emit string (no null terminator)." },
  { name: ".asciz",   category: "data", summary: "Emit string with null terminator (synonym .string)." },
  { name: ".string",  category: "data", summary: "Emit string with null terminator." },
  { name: ".float",   category: "data", summary: "Emit 32-bit IEEE-754 float." },
  { name: ".double",  category: "data", summary: "Emit 64-bit IEEE-754 double." },
  { name: ".zero",    category: "data", summary: "Emit N zero bytes (synonym .skip, .space)." },
  { name: ".skip",    category: "data", summary: "Skip N bytes — emits zero fill in initialized sections." },
  { name: ".space",   category: "data", summary: "Reserve N bytes." },
  { name: ".fill",    category: "data", summary: "Emit N copies of a value.", syntax: ".fill <count>{, <size>{, <value>}}" },

  // Alignment
  { name: ".align",   category: "align", summary: "Align next location. On AArch64 GAS, the argument is the power of 2 (e.g., `.align 2` → 4-byte). Use .balign for byte counts." },
  { name: ".balign",  category: "align", summary: "Align next location to a byte boundary.", syntax: ".balign <bytes>[, <fill>[, <max-skip>]]" },
  { name: ".p2align", category: "align", summary: "Align next location to 2^<n> bytes." },
  { name: ".org",     category: "align", summary: "Advance location counter to absolute address." },

  // Macros & conditionals
  { name: ".macro",   category: "macro", summary: "Begin a macro definition.", syntax: ".macro <name> [arg1[=default], arg2, …]" },
  { name: ".endm",    category: "macro", summary: "End a macro definition." },
  { name: ".purgem",  category: "macro", summary: "Undefine a previously defined macro." },
  { name: ".rept",    category: "macro", summary: "Repeat the following lines N times until .endr." },
  { name: ".endr",    category: "macro", summary: "End a .rept block." },
  { name: ".irp",     category: "macro", summary: "Iterate over a list of values, expanding the block once per value." },
  { name: ".irpc",    category: "macro", summary: "Iterate over each character of a string." },
  { name: ".if",      category: "conditional", summary: "Begin a conditional block. True if expression is non-zero." },
  { name: ".ifdef",   category: "conditional", summary: "True if the symbol is defined." },
  { name: ".ifndef",  category: "conditional", summary: "True if the symbol is not defined." },
  { name: ".ifeq",    category: "conditional", summary: "True if expression equals zero." },
  { name: ".ifne",    category: "conditional", summary: "True if expression is non-zero." },
  { name: ".else",    category: "conditional", summary: "Begin the else arm of a conditional." },
  { name: ".elseif",  category: "conditional", summary: "Continue with another conditional arm." },
  { name: ".endif",   category: "conditional", summary: "End a conditional block." },

  // Set / equ
  { name: ".equ",     category: "set", summary: "Define a symbol as an absolute value (alias of .set)." },
  { name: ".equiv",   category: "set", summary: "Like .equ but errors if symbol already defined." },
  { name: ".set",     category: "set", summary: "Define a symbol as an absolute value." },

  // Architecture
  { name: ".arch",    category: "arch", summary: "Select the target architecture variant (e.g., `armv8-a`, `armv8.5-a`).", syntax: ".arch <variant>" },
  { name: ".arch_extension", category: "arch", summary: "Enable/disable an optional architecture extension (e.g., `+crc`, `+crypto`, `+sve`, `+nosimd`)." },
  { name: ".cpu",     category: "arch", summary: "Specify the target CPU (e.g., `cortex-a53`, `neoverse-n1`)." },
  { name: ".fpu",     category: "arch", summary: "Select the FPU model (legacy; rarely needed on AArch64)." },
  { name: ".req",     category: "arch", summary: "Define a register alias.", syntax: "<alias> .req <reg>" },
  { name: ".unreq",   category: "arch", summary: "Remove a register alias." },
  { name: ".inst",    category: "arch", summary: "Insert a raw 32-bit instruction word into the output." },

  // Debug / CFI
  { name: ".file",    category: "debug", summary: "Set the source filename for debug info." },
  { name: ".loc",     category: "debug", summary: "Record a source location (line/column) for the next instruction.", syntax: ".loc <file#> <line> [<column>]" },
  { name: ".ident",   category: "debug", summary: "Append a string to the .comment section." },
  { name: ".cfi_startproc", category: "debug", summary: "Begin a frame for DWARF unwinding (Call Frame Information)." },
  { name: ".cfi_endproc",   category: "debug", summary: "End a CFI frame." },
  { name: ".cfi_def_cfa_offset", category: "debug", summary: "Set the CFA (Canonical Frame Address) offset from the current register." },
  { name: ".cfi_def_cfa",        category: "debug", summary: "Set CFA = <register> + <offset>." },
  { name: ".cfi_offset",         category: "debug", summary: "Record that a register is saved at CFA + <offset>." },
  { name: ".cfi_restore",        category: "debug", summary: "Record that a register has been restored." },
  { name: ".cfi_rel_offset",     category: "debug", summary: "Like .cfi_offset but offset is relative to the current CFA register." },
];

export const DIRECTIVES: Record<string, DirectiveInfo> = Object.fromEntries(entries.map(D));

export function lookupDirective(name: string): DirectiveInfo | undefined {
  return DIRECTIVES[name.toLowerCase()];
}
