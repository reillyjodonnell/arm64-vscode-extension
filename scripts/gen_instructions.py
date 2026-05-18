#!/usr/bin/env python3
"""
Extract AArch64 instruction metadata from ARM's Machine-Readable Architecture XML.

Input:  a directory containing the unpacked MRA (e.g. ISA_A64_xml_A_profile-2022-12).
Output: src/data/instructions.json (consumed by src/data/instructions.ts).

Each entry in the JSON has:
    {
      "name":     str,          // canonical lowercase mnemonic
      "category": str,          // instr-class from MRA docvars
      "summary":  str,          // <desc><brief><para> joined
      "details":  str,          // <desc><authored><para> joined, sentences only
      "forms":    [             // one per encoding (with distinct asmtemplate)
        {"label": "64-bit", "syntax": "CSEL <Xd>, <Xn>, <Xm>, <cond>"},
        ...
      ],
      "aliases":  [str],        // mnemonics this entry is an alias for, if any
      "source":   "ARM DDI 0487 — MRA 2022-12 ISA_A64",
    }

We deliberately do NOT extract pseudocode or full encoding bit diagrams — those
are huge and not useful for hover. We keep what the user reads on hover: name,
category, one-paragraph description, and concrete syntax forms.
"""

import argparse, json, os, re, sys
import xml.etree.ElementTree as ET
from pathlib import Path

# Strip MRA <a>/<text>/<anchor> mark-up and return plain text.
def text_of(elem) -> str:
    if elem is None: return ""
    parts: list[str] = []
    def walk(e):
        if e.text: parts.append(e.text)
        for child in e:
            walk(child)
            if child.tail: parts.append(child.tail)
    walk(elem)
    return re.sub(r"\s+", " ", "".join(parts)).strip()

def paras(elem, tag: str) -> str:
    if elem is None: return ""
    out: list[str] = []
    for sub in elem.findall(f".//{tag}/para"):
        t = text_of(sub)
        if t: out.append(t)
    return " ".join(out)

def asmtemplate_text(encoding) -> str:
    tmpl = encoding.find("asmtemplate")
    if tmpl is None: return ""
    raw = text_of(tmpl)
    # MRA renders fields like <Xd> as text already; collapse double spaces.
    return re.sub(r"\s+", " ", raw).strip()

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("xml_dir", help="path to the unpacked MRA directory")
    ap.add_argument("--out", default="src/data/instructions.json")
    ap.add_argument("--source-tag", default="ARM DDI 0487 — MRA 2022-12 ISA_A64")
    args = ap.parse_args()

    xml_dir = Path(args.xml_dir)
    out_path = Path(args.out)
    if not xml_dir.is_dir():
        print(f"error: {xml_dir} is not a directory", file=sys.stderr)
        return 1

    by_mnemonic: dict[str, dict] = {}
    skipped = 0
    for xml_file in sorted(xml_dir.glob("*.xml")):
        try:
            tree = ET.parse(xml_file)
        except ET.ParseError:
            continue
        root = tree.getroot()
        if root.tag != "instructionsection": continue
        # Accept both primary instructions and alias-form instructions
        # (e.g. CMP is an alias of SUBS; its XML has type="alias").
        if root.get("type") not in ("instruction", "alias"): continue

        # Mnemonic from docvars. AArch64 represents aliases (CMP, MOV, TST, …)
        # as their own XML files keyed by canonical mnemonic; the alias name
        # is in alias_mnemonic. We use alias_mnemonic as the primary key when
        # present so users searching for "mov" find these entries.
        canonical = None
        alias_mn = None
        category = "general"
        for dv in root.findall("./docvars/docvar"):
            k = dv.get("key"); v = dv.get("value")
            if k == "mnemonic": canonical = v
            elif k == "alias_mnemonic": alias_mn = v
            elif k == "instr-class": category = v or "general"
        mnemonic = alias_mn or canonical
        if not mnemonic:
            mnemonic = root.get("title", xml_file.stem).split()[0]
        mnemonic_lc = mnemonic.lower()
        is_alias = bool(alias_mn)

        desc = root.find("desc")
        summary = paras(desc, "brief")
        details = paras(desc, "authored")

        # Forms: dedupe by syntax (collapse 32-/64-bit variants that show same template).
        seen: set[str] = set()
        forms: list[dict] = []
        for enc in root.findall(".//encoding"):
            syn = asmtemplate_text(enc)
            if not syn: continue
            label = enc.get("label") or ""
            if syn in seen: continue
            seen.add(syn)
            forms.append({"label": label, "syntax": syn})

        # Aliases this entry is named after, plus aliasref pointers.
        aliases: list[str] = []
        if is_alias and canonical:
            aliases.append(canonical.lower())
        for al in root.findall(".//alias_list/aliasref"):
            aname = al.get("aliasname")
            if aname and aname.lower() not in aliases:
                aliases.append(aname.lower())

        entry = {
            "name": mnemonic_lc,
            "category": category,
            "summary": summary,
            "details": details,
            "forms": forms,
            "aliases": aliases,
            "is_alias_form": is_alias,
            "source": args.source_tag,
        }

        # Merge if we already have this mnemonic (e.g. add has multiple XML files).
        prev = by_mnemonic.get(mnemonic_lc)
        if prev is None:
            by_mnemonic[mnemonic_lc] = entry
        else:
            # Merge forms; keep the most specific summary/details.
            prev_forms = {(f["label"], f["syntax"]) for f in prev["forms"]}
            for f in forms:
                if (f["label"], f["syntax"]) not in prev_forms:
                    prev["forms"].append(f)
            if len(summary) > len(prev.get("summary", "")):
                prev["summary"] = summary
            if len(details) > len(prev.get("details", "")):
                prev["details"] = details
            for a in aliases:
                if a not in prev["aliases"]:
                    prev["aliases"].append(a)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    items = sorted(by_mnemonic.values(), key=lambda e: e["name"])
    with out_path.open("w") as f:
        json.dump(items, f, indent=0, ensure_ascii=False)
    print(f"wrote {len(items)} instructions to {out_path} (skipped {skipped})")
    return 0

if __name__ == "__main__":
    sys.exit(main())
