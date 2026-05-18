// Relocation operators used in AArch64 GAS source.
// Reference: ELF for the Arm 64-bit Architecture (AAELF64), section 5.7.
export interface RelocationInfo {
  name: string;
  description: string;
}

export const RELOCATIONS: Record<string, RelocationInfo> = {
  lo12:           { name: ":lo12:",           description: "Low 12 bits of the symbol address. Used with ADD or scaled LDR/STR after ADRP to complete a page+offset reference." },
  hi12:           { name: ":hi12:",           description: "Bits [23:12] of the symbol address." },
  abs_g0:         { name: ":abs_g0:",         description: "Absolute address bits [15:0] (used with MOVZ/MOVK)." },
  abs_g0_nc:      { name: ":abs_g0_nc:",      description: "Absolute address bits [15:0], no check (MOVK fragment)." },
  abs_g1:         { name: ":abs_g1:",         description: "Absolute address bits [31:16] (MOVK)." },
  abs_g1_nc:      { name: ":abs_g1_nc:",      description: "Absolute address bits [31:16], no check." },
  abs_g2:         { name: ":abs_g2:",         description: "Absolute address bits [47:32] (MOVK)." },
  abs_g2_nc:      { name: ":abs_g2_nc:",      description: "Absolute address bits [47:32], no check." },
  abs_g3:         { name: ":abs_g3:",         description: "Absolute address bits [63:48] (MOVK)." },
  got:            { name: ":got:",            description: "GOT entry (page) — combine with ADRP." },
  got_lo12:       { name: ":got_lo12:",       description: "Low 12 bits of GOT entry — combine with LDR after ADRP :got:." },
  gotpage_lo15:   { name: ":gotpage_lo15:",   description: "Low 15 bits of GOT page offset (4-byte aligned). Used with LDR." },
  tlsgd:          { name: ":tlsgd:",          description: "General-Dynamic TLS — page-relative address of TLS descriptor." },
  tlsgd_lo12:     { name: ":tlsgd_lo12:",     description: "Low 12 bits of General-Dynamic TLS descriptor." },
  tlsldm:         { name: ":tlsldm:",         description: "Local-Dynamic TLS — module ID." },
  tlsldm_lo12:    { name: ":tlsldm_lo12:",    description: "Low 12 bits of Local-Dynamic TLS module reference." },
  gottprel:       { name: ":gottprel:",       description: "Initial-Exec TLS — page of GOT entry holding thread-pointer offset." },
  gottprel_lo12:  { name: ":gottprel_lo12:",  description: "Low 12 bits of Initial-Exec TLS GOT entry." },
  tprel:          { name: ":tprel:",          description: "Local-Exec TLS — offset from thread pointer." },
  tprel_hi12:     { name: ":tprel_hi12:",     description: "Bits [23:12] of Local-Exec TLS offset." },
  tprel_lo12:     { name: ":tprel_lo12:",     description: "Low 12 bits of Local-Exec TLS offset." },
  tprel_lo12_nc:  { name: ":tprel_lo12_nc:",  description: "Low 12 bits of Local-Exec TLS offset (no overflow check)." },
  tlsdesc:        { name: ":tlsdesc:",        description: "TLS descriptor — page-relative address." },
  tlsdesc_lo12:   { name: ":tlsdesc_lo12:",   description: "Low 12 bits of TLS descriptor address." },
  dtprel:         { name: ":dtprel:",         description: "Dynamic TLS — offset from dynamic thread pointer." },
};

export function lookupRelocation(name: string): RelocationInfo | undefined {
  const key = name.replace(/^:|:$/g, "").toLowerCase();
  return RELOCATIONS[key];
}
