# Contributing

## Rebuild and reinstall

```bash
npm install
npm run build              # tsc -> dist/
npx vsce package --allow-missing-repository --baseContentUrl https://example.invalid/
code --install-extension arm64-asm-*.vsix
```

Then **Cmd+Shift+P → Developer: Reload Window** in VSCode.

## Regenerate the instruction database from ARM's MRA

`src/data/instructions.json` is generated from ARM's Machine-Readable Architecture (MRA) XML release. To refresh against a newer release:

```bash
# 1. Download the A64 ISA XML tarball from developer.arm.com (or use the
#    Internet Archive mirror below).
curl -sL -o /tmp/isa.tar.gz \
  https://archive.org/download/arm-xml-a-profile-2022-12/ISA_A64_xml_A_profile-2022-12.tar.gz
mkdir -p /tmp/mra && tar -xzf /tmp/isa.tar.gz -C /tmp/mra

# 2. Run the extractor.
python3 scripts/gen_instructions.py \
  /tmp/mra/ISA_A64_xml_A_profile-2022-12 \
  --out src/data/instructions.json \
  --source-tag "ARM DDI 0487 — MRA 2022-12 ISA_A64"
```

## Regenerate the syscall table

```bash
curl -sSL -o /tmp/unistd_generic.h \
  https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/asm-generic/unistd.h
# Then re-run the generator (currently inline in the repo's history; will be
# extracted into scripts/gen_syscalls.py).
```

## Layout

- `syntaxes/aarch64.tmLanguage.json` — TextMate grammar (highlighting only).
- `src/data/` — reference databases.
  - `instructions.json` — auto-generated from ARM's MRA (1030+ entries).
  - `registers.ts` — AAPCS64 (ARM IHI 0055).
  - `directives.ts` — GNU `as` manual.
  - `conditions.ts` — ARM ARM §C1.2.4.
  - `relocations.ts` — AAELF64 §5.7.
  - `syscalls.ts` — auto-extracted from Linux `asm-generic/unistd.h`.
- `src/parser.ts` — line tokenizer used by every provider.
- `src/{hover,navigation,completion,diagnostics,inlayHints}.ts` — language features.
- `src/extension.ts` — wiring.
- `scripts/gen_instructions.py` — MRA → JSON extractor.
