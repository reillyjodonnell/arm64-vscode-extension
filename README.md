# ARM64 Assembly (AArch64)

Rich language support for ARM64 / AArch64 GNU assembler — the flavor `gcc foo.s -o foo` consumes on Linux.

## Features

- **Hover docs** — registers (with AAPCS64 role + preservation), mnemonics, directives, condition codes, relocation operators (`:lo12:`), SIMD arrangements (`v0.16b`), and immediate values with hex/binary/decimal views.
- **Linux syscall lookup** — hover an immediate after `mov x8, #N` to see the syscall name; inlay hint shows it next to the line.
- **Navigation** — go-to-definition, find-references, document outline, workspace symbols on labels. Numeric local labels (`1f` / `1b`) resolve per GAS rules.
- **Completion** — context-aware: mnemonics at line start, registers in operands, condition codes after `b.`, directives after `.`, relocations after `:`.
- **Snippets** — function prologue/epilogue (with optional PAC), Linux syscall, GOT load, 64-bit constant materialization, spinlock.
- **Diagnostics** — duplicate labels, register-width mismatch (`mov x0, w1`), invalid MOVZ/MOVK immediates and shifts, non-16-byte SP adjustments.
- **Inlay hints** — stack frame size at function entry; syscall name annotation.
- Syntax highlighting (TextMate grammar): registers, mnemonics, directives, labels, numbers, relocations, comments.

## Install

```bash
code --install-extension arm64-asm-0.4.2.vsix
```

## Data provenance

- **Instructions** (1030 entries): auto-generated from ARM's Machine-Readable Architecture (MRA) XML release — DDI 0487, MRA 2022-12 ISA_A64. Every hover cites its source.
- **Linux syscalls** (348 entries): auto-extracted from kernel `include/uapi/asm-generic/unistd.h` (LP64 view).
- **AAPCS64 register roles**: ARM IHI 0055 (abi-aa repo).
- **Condition codes**: ARM ARM §C1.2.4.
- **Relocation operators**: AAELF64 §5.7.
- **Directives**: GNU `as` manual.

## Not highlighting?

Another extension (e.g. Go's Plan 9 assembler) may be claiming `.s`. Fix:

`Cmd+Shift+P` → **Change Language Mode** → **ARM64 Assembly**.

VSCode remembers the choice for future `.s` files.

## Configuration

| Setting                              | Default | Description                                    |
|--------------------------------------|---------|------------------------------------------------|
| `arm64-asm.diagnostics.enabled`      | `true`  | Static analysis warnings.                      |
| `arm64-asm.inlayHints.enabled`       | `true`  | Master switch for inlay hints.                 |
| `arm64-asm.inlayHints.syscalls`      | `true`  | Annotate `mov x8, #N` with syscall name.       |
| `arm64-asm.inlayHints.stackFrame`    | `true`  | Annotate function entry with frame size.       |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for rebuild / install / regen commands.
