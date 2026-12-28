#!/usr/bin/env python3
"""提交前检查网页界面。--fix 会更新 header.ut 里的样式版本号。

检查:样式版本号、JSON、JS 语法(装了 node 才查)、文件权限、不该公开的内容。
"""
import hashlib, json, os, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PKG = ROOT / 'scripts/sy108/package/luci-theme-hairline'
CSS = PKG / 'root/www/luci-static/hairline/hairline.css'
HEADER = PKG / 'root/usr/share/ucode/luci/template/themes/hairline/header.ut'
errors = []

ver = hashlib.md5(CSS.read_bytes()).hexdigest()[:8]
text = HEADER.read_text(encoding='utf-8')
found = re.search(r"const ver = '([^']*)'", text)
if not found:
    errors.append('header.ut 里找不到 const ver')
elif found[1] != ver:
    if '--fix' in sys.argv:
        HEADER.write_text(text.replace(found[0], f"const ver = '{ver}'"), encoding='utf-8')
        print(f'样式版本号 {found[1]} -> {ver}')
    else:
        errors.append(f'样式版本号是 {found[1]},应为 {ver};运行 --fix')

node = shutil.which('node')
if not node:
    print('没有 node,跳过 JS 语法检查')
for path in sorted((PKG / 'root').rglob('*')):
    if not path.is_file():
        continue
    name = path.relative_to(ROOT)
    if path.suffix == '.json':
        try:
            json.loads(path.read_text(encoding='utf-8'))
        except ValueError as e:
            errors.append(f'{name}: {e}')
    elif path.suffix == '.js' and node:
        # LuCI 模块的顶层有 return,包进函数再查
        code = 'new Function(require("fs").readFileSync(process.argv[1], "utf8"))'
        r = subprocess.run([node, '-e', code, str(path)], capture_output=True, text=True)
        if r.returncode:
            line = next((x for x in r.stderr.splitlines() if 'Error' in x), '语法错误')
            errors.append(f'{name}: {line}')
    if os.name == 'posix' and bool(path.stat().st_mode & 0o111) != (path.name == 'px5g'):
        errors.append(f'{name}: 可执行权限不对(只有 px5g 是 755)')

SECRETS = {
    '像 IMEI 的 15 位数字': r'(?<!\d)\d{15}(?!\d)',
    'GitHub token': r'github_pat_\w{20}|gh[pousr]_\w{20}',
    '私钥': r'BEGIN [A-Z ]*PRIVATE KEY',
    '电脑用户目录': r'[A-Za-z]:\\+Users\\+\w|/home/\w+/',
}
for base in (PKG, ROOT / 'docs'):
    for path in sorted(base.rglob('*')) if base.exists() else []:
        if path.is_file():
            body = path.read_bytes().decode('utf-8', 'replace')
            for label, rule in SECRETS.items():
                for m in re.finditer(rule, body):
                    line = body.count('\n', 0, m.start()) + 1
                    errors.append(f'{path.relative_to(ROOT)}:{line}: {label}')

print('\n'.join('错误 ' + e for e in errors) or '检查通过')
sys.exit(bool(errors))
