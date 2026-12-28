#!/usr/bin/env python3
"""Wrap a formal R2 `u-boot-dtb.bin` in the 1,310,720-byte U-Boot envelope.

Usage:
    python3 package_r2_uboot.py <u-boot-dtb.bin> <sml-image> <output-dir>

<sml-image> is an unmodified original SML DHTB image supplied by the caller;
no vendor payload is shipped in this repository.  This tool is offline only.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import envelope  # noqa: E402

DEFAULT_NAME = 'U-Boot.bin'


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('uboot_dtb', type=Path, help='formal R2 u-boot-dtb.bin')
    ap.add_argument('sml', type=Path, help='original unmodified SML DHTB image')
    ap.add_argument('out_dir', type=Path, help='output directory (created if absent)')
    ap.add_argument('--out-name', default=DEFAULT_NAME)
    args = ap.parse_args()

    args.out_dir.mkdir(parents=True, exist_ok=True)
    out = args.out_dir / args.out_name
    if out.exists():
        raise SystemExit('output exists: ' + str(out))
    report = envelope.package(args.uboot_dtb, args.sml, out)
    report['source_uboot_dtb_sha256'] = hashlib.sha256(args.uboot_dtb.read_bytes()).hexdigest()
    report['source_uboot_dtb_bytes'] = args.uboot_dtb.stat().st_size
    report['output_file'] = args.out_name
    # Reference values from the formal v10 envelope this candidate superseded.
    report['reference_formal_v10_sha256'] = 'c5e128e90d962877b5de14da6f3f697fee9ea8b5903b1295680e86a88aebd87b'
    report['reference_formal_v10_required_bytes'] = 558772
    (args.out_dir / 'envelope_report.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
