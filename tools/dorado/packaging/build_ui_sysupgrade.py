#!/usr/bin/env python3
"""Build an offline Dorado sysupgrade with the current Hairline theme source.

The theme comes straight from Git HEAD at
scripts/sy108/package/luci-theme-hairline/root (it is not edited).
Only known v26-family baseline images are accepted; the output is always a
new file named from the committed project VERSION.

Run as root on Linux/WSL (unsquashfs/mksquashfs + chown are required).
This tool never talks to a device.
"""
import argparse
import copy
import hashlib
import io
import json
import os
import re
import shutil
import stat
import struct
import subprocess
import tarfile
import tempfile
import time
import zlib
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
THEME_REL = 'scripts/sy108/package/luci-theme-hairline/root'
PREFIX = 'sysupgrade-sy108/'
CAPACITY = 42029056
PX = 'usr/sbin/px5g'
OLD_HARDWARE = 'www/luci-static/resources/view/udx/hardware.js'
STAMP = 'lib/apk/db/installed'
EXPECTED_MEMBERS = [PREFIX.rstrip('/'), PREFIX + 'CONTROL', PREFIX + 'kernel', PREFIX + 'root']

# Exact image SHA-256 -> (label used in file names, exact base rootfs SHA-256).
BASES = {
    '1048e98bf350706e26bf7229ba053e15da27c39cb06cb7122d4eb2e352ae14f8': ('v26_RC1', '3da5cbc168bde14747614a2feb68356765504b25a9d22e867f268989dbf2f47b'),
    '8a49f52e521001ef305ad066334faec8100b70cd5977bd654090d91909d9103a': ('v26_RC1_R2_UI', '7d09f52181d0b5fac6e68ed13e84607b39c0766d7ca1ab563b5c1f9f9e3920cb'),
    'a97dbd930ab9b0a77faf662dbe763f1666f38bdee9dc8c1a6fe71329b7a0aae1': ('v26_RC1_R3_HTTPS', 'f3cc01f62794c2f86201c24bc092b8f2e088b17b6915dfe11fde0b535e87c877'),
}


def fail(what):
    raise SystemExit('ERROR: ' + str(what))


def check(cond, what):
    if not cond:
        fail(what)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def crc(data):
    return (~zlib.crc32(data)) & 0xffffffff


def git_out(*args):
    # Windows checkouts may have CRLF worktree files via core.autocrlf; the
    # blobs we read with cat-file are still canonical LF.  Make the dirty
    # check use the same normalization as the checkout that produced them.
    cmd = ['git', '-c', 'safe.directory=' + str(REPO), '-c', 'core.autocrlf=true',
           '-C', str(REPO), *args]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        fail('git %s failed: %s' % (' '.join(args), r.stderr.decode('utf-8', 'replace').strip()))
    return r.stdout


def load_theme():
    """Read the committed current Hairline root without touching the working tree."""
    dirty = git_out('status', '--porcelain', '--', THEME_REL).decode('utf-8', 'replace').strip()
    check(not dirty, 'theme source has uncommitted changes; commit before building:\n' + dirty)
    commit = git_out('rev-parse', 'HEAD').decode().strip()
    raw = git_out('ls-tree', '-r', '-z', 'HEAD', '--', THEME_REL).split(b'\0')
    files = {}
    for item in raw:
        if not item:
            continue
        meta, path = item.split(b'\t', 1)
        mode, typ, oid = meta.decode('ascii').split()
        path = path.decode('utf-8')
        check(path.startswith(THEME_REL + '/'), 'theme path outside root: ' + path)
        rel = path[len(THEME_REL) + 1:]
        check(typ == 'blob' and mode in ('100644', '100755'), 'unsupported theme entry: ' + path)
        check(all(x not in ('', '.', '..') for x in rel.split('/')), 'bad theme path: ' + path)
        check(rel not in files, 'duplicate theme path: ' + path)
        files[rel] = git_out('cat-file', 'blob', oid)
    check(files, 'no files under theme source')
    manifest = ''.join('%s  %s\n' % (sha(files[k]), k) for k in sorted(files)).encode('utf-8')
    return files, commit, sha(manifest)


def unpack(image):
    """Return tar members, file bytes, fwtool metadata and tail from a sysupgrade."""
    check(len(image) >= 16, 'input is too short')
    magic, checksum, kind, sz = struct.unpack('>IIB3xI', image[-16:])
    check((magic, kind, sz) == (0x46577830, 1, 248), 'bad fwtool footer')
    check(crc(image[:-16]) == checksum, 'fwtool CRC mismatch')
    check(len(image) > sz + 16, 'truncated sysupgrade')
    try:
        with tarfile.open(fileobj=io.BytesIO(image[:-sz]), mode='r:') as t:
            rows = t.getmembers()
            check(t.getnames() == EXPECTED_MEMBERS, 'unexpected sysupgrade tar layout')
            values = {e.name: t.extractfile(e).read() for e in rows if e.isfile()}
    except (tarfile.TarError, OSError) as exc:
        fail('bad sysupgrade tar: %s' % exc)
    check(set(values) == set(EXPECTED_MEMBERS[1:]), 'missing sysupgrade payload member')
    return rows, values, image[-sz:-16], image[-16:]


def repack(image, new_root):
    """Replace only the root member and recompute the fwtool CRC."""
    check(new_root[:4] == b'hsqs' and len(new_root) <= CAPACITY, 'rootfs capacity/header')
    rows, values, meta, tail = unpack(image)
    values[PREFIX + 'root'] = new_root
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w', format=tarfile.GNU_FORMAT) as t:
        for item in rows:
            if item.isfile():
                entry = copy.copy(item)
                data = values[item.name]
                entry.size = len(data)
                t.addfile(entry, io.BytesIO(data))
            else:
                t.addfile(item)
    blob = buf.getvalue() + meta
    result = blob + tail[:4] + struct.pack('>I', crc(blob)) + tail[8:]
    _, out_values, out_meta, _ = unpack(result)
    check(out_values == values and out_meta == meta, 'repacked archive mismatch')
    return result


def snapshot(root):
    result = {}
    for f in root.rglob('*'):
        s = f.lstat()
        if stat.S_ISREG(s.st_mode):
            obj = sha(f.read_bytes())
        elif stat.S_ISLNK(s.st_mode):
            obj = os.readlink(f)
        else:
            obj = s.st_rdev
        result[f.relative_to(root).as_posix()] = (s.st_mode, s.st_uid, s.st_gid, obj, int(s.st_mtime))
    return result


def apply_theme(fs, files):
    """Apply the current Hairline root to an unpacked baseline rootfs."""
    check(not (fs / 'etc/uhttpd.crt').exists() and not (fs / 'etc/uhttpd.key').exists(),
          'baseline contains generated certificate material')
    before = snapshot(fs)
    existed_old = (fs / OLD_HARDWARE).exists()
    if existed_old:
        (fs / OLD_HARDWARE).unlink()
    for rel, data in files.items():
        p = fs / rel
        check(not p.is_symlink(), 'theme target is a symlink: ' + rel)
        if not p.parent.exists():
            p.parent.mkdir(parents=True, exist_ok=True)
            os.chown(p.parent, 0, 0)
            os.chmod(p.parent, 0o755)
        check(p.parent.is_dir() and not p.parent.is_symlink(), 'bad theme target parent: ' + rel)
        p.write_bytes(data)
        os.chown(p, 0, 0)
        os.chmod(p, 0o755 if rel == PX else 0o644)
    stamp = fs / STAMP
    check(stamp.is_file(), 'missing ' + STAMP)
    t = max(int(time.time()), int(stamp.stat().st_mtime) + 1)
    os.utime(stamp, (t, t))
    after = snapshot(fs)
    changed = {k for k in before if k in after and before[k][:4] != after[k][:4]}
    check(changed <= set(files) | {STAMP}, 'unexpected changed paths: %s' % sorted(changed - set(files) - {STAMP})[:10])
    if before.keys() != after.keys():
        check(set(before) - set(after) <= ({OLD_HARDWARE} if existed_old else set()), 'unexpected removed paths')
    for rel, data in files.items():
        p = fs / rel
        s = p.lstat()
        check(stat.S_ISREG(s.st_mode) and sha(p.read_bytes()) == sha(data), 'theme content mismatch: ' + rel)
        check(stat.S_IMODE(s.st_mode) == (0o755 if rel == PX else 0o644), 'theme mode mismatch: ' + rel)
        check((s.st_uid, s.st_gid) == (0, 0), 'theme owner mismatch: ' + rel)
    check(not (fs / OLD_HARDWARE).exists(), 'old hardware.js still exists')
    return before, after, existed_old, t


def build(args):
    if os.name != 'posix' or os.geteuid() != 0:
        fail('run as root on Linux/WSL')
    src = args.baseline
    check(src.is_file(), 'baseline input does not exist: ' + str(src))
    image = src.read_bytes()
    image_sha = sha(image)
    check(image_sha in BASES, 'unsupported baseline SHA-256: ' + image_sha)
    label, root_sha = BASES[image_sha]
    rows, values, meta, tail = unpack(image)
    check(sha(values[PREFIX + 'root']) == root_sha, 'baseline rootfs SHA-256 mismatch')
    kernel = values[PREFIX + 'kernel']
    control = values[PREFIX + 'CONTROL']

    files, commit, tree_sha = load_theme()
    version = git_out('show', commit + ':VERSION').decode('ascii').strip()
    check(re.fullmatch(r'v[1-9][0-9]*', version), 'VERSION must be v followed by a positive integer')
    if args.check:
        print('PASS input: %s (%s, %d bytes)' % (image_sha, label, len(image)))
        print('PASS rootfs: %s, kernel %s, CONTROL %s' % (root_sha, sha(kernel), sha(control)))
        print('PASS theme: %d files from %s, tree SHA-256 %s' % (len(files), commit, tree_sha))
        return

    out_name = f'OpenWrt-{version}.bin'
    check(Path(out_name).name == out_name and out_name not in ('', '.', '..'), 'out name must be a plain file name')
    out_dir = args.out_dir
    out = out_dir / out_name
    report_path = out_dir / (out_name + '.report.json')
    check(not out.exists(), 'output exists (will not overwrite): ' + str(out))
    check(not report_path.exists(), 'report exists (will not overwrite): ' + str(report_path))

    unsq = shutil.which('unsquashfs')
    mksq = shutil.which('mksquashfs')
    check(unsq and mksq, 'squashfs-tools (unsquashfs/mksquashfs) not found')
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='dorado-current-ui-', dir='/tmp') as td:
        td = Path(td)
        fs = td / 'system'
        sq = td / 'base.sqfs'
        sq.write_bytes(values[PREFIX + 'root'])
        subprocess.run([unsq, '-no-progress', '-d', str(fs), str(sq)], check=True, stdout=subprocess.DEVNULL)
        before, after, old_removed, stamp_time = apply_theme(fs, files)
        new_sq = td / 'new.sqfs'
        subprocess.run([mksq, str(fs), str(new_sq), '-noappend', '-no-progress', '-comp', 'xz', '-b', '65536', '-no-xattrs'], check=True)
        new_root = new_sq.read_bytes()
        check(len(new_root) <= CAPACITY, 'new rootfs exceeds system volume capacity')
        result = repack(image, new_root)
        _, rv, rm, rt = unpack(result)
        check(rv[PREFIX + 'kernel'] == kernel and rv[PREFIX + 'CONTROL'] == control, 'kernel/CONTROL changed')
        check(rm == meta and rt[8:] == tail[8:], 'fwtool metadata changed')
        final_sq = td / 'final.sqfs'
        final_sq.write_bytes(rv[PREFIX + 'root'])
        verify = td / 'verify'
        subprocess.run([unsq, '-no-progress', '-d', str(verify), str(final_sq)], check=True, stdout=subprocess.DEVNULL)
        check(snapshot(verify) == after, 'final rootfs snapshot differs from expected')
        for rel, data in files.items():
            check((verify / rel).read_bytes() == data, 'final theme content mismatch: ' + rel)
        check(not (verify / OLD_HARDWARE).exists(), 'old hardware.js remains in final image')
        check(stat.S_IMODE((verify / PX).stat().st_mode) == 0o755, 'px5g is not 0755')

        with out.open('xb') as f:
            f.write(result)
        report = {
            'version': version,
            'result': 'PASS',
            'built_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            'source': {
                'commit': commit,
                'theme_rel': THEME_REL,
                'theme_tree_sha256': tree_sha,
                'theme_file_count': len(files),
                'files': [{'path': k, 'sha256': sha(files[k]), 'bytes': len(files[k])} for k in sorted(files)],
            },
            'baseline': {
                'file': src.name, 'sha256': image_sha, 'size': len(image), 'label': label,
                'rootfs_sha256': root_sha, 'kernel_sha256': sha(kernel), 'control_sha256': sha(control),
            },
            'output': {
                'file': out_name, 'sha256': sha(result), 'size': len(result),
                'rootfs_sha256': sha(new_root), 'rootfs_bytes': len(new_root),
            },
            'checks': {
                'input_sha256_allowlist': True, 'baseline_rootfs_sha256': True,
                'fwtool_magic_crc_size': True, 'tar_layout': True,
                'theme_after_unsquashfs': True, 'old_hardware_removed': old_removed,
                'px5g_mode_0755': True, 'root_owner_0_0': True,
                'rootfs_capacity': CAPACITY, 'kernel_unchanged': True, 'control_unchanged': True,
                'fwtool_crc_recomputed': True, 're_extract_snapshot_equal': True,
                'installed_mtime': stamp_time,
            },
        }
        with report_path.open('x', encoding='utf-8') as f:
            json.dump(report, f, ensure_ascii=False, indent=2)
            f.write('\n')
    print('PASS baseline %s, %d theme files, commit %s' % (label, len(files), commit))
    print('WROTE %s  sha256=%s  bytes=%d' % (out, sha(result), len(result)))
    print('REPORT %s  theme_tree_sha256=%s' % (report_path, tree_sha))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('baseline', type=Path, help='supported v26-family sysupgrade image')
    ap.add_argument('--out-dir', type=Path, default=Path.cwd(), help='output directory (default: cwd)')
    ap.add_argument('--check', action='store_true', help='validate baseline and theme source, do not write')
    args = ap.parse_args()
    build(args)


if __name__ == '__main__':
    main()
