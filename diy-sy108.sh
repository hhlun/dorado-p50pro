#!/bin/bash

cp -rf "$GITHUB_WORKSPACE/scripts/sy108/target/." target/
cp -rf "$GITHUB_WORKSPACE/scripts/sy108/include/." include/
cp -rf "$GITHUB_WORKSPACE/scripts/sy108/package/." package/

# 固件版本号:VERSION 加提交号,例如 v28-6b285d9。getver.sh 优先读这个文件。
# 末段会用作 base-files 的包版本,必须是十六进制
echo "$(cat "$GITHUB_WORKSPACE/VERSION")-$(git -C "$GITHUB_WORKSPACE" rev-parse --short=7 HEAD 2>/dev/null || echo 0000000)" > version
cat version

patch -p1 --forward < "$GITHUB_WORKSPACE/scripts/sy108/patches/050-dnsmasq-jail-pidfile.patch" || {
	echo "::error::050-dnsmasq-jail-pidfile.patch failed to apply: upstream dnsmasq.init has drifted; re-sync scripts/sy108/patches/050-dnsmasq-jail-pidfile.patch"
	exit 1
}

patch -p1 --forward < "$GITHUB_WORKSPACE/scripts/sy108/patches/040-sysupgrade-prepare-hook.patch" || {
	echo "::error::040-sysupgrade-prepare-hook.patch failed to apply: upstream sysupgrade has drifted; re-sync scripts/sy108/patches/040-sysupgrade-prepare-hook.patch"
	exit 1
}

chmod 755 package/base-files/files/sbin/sysupgrade

ls target/linux/sprd/Makefile \
   target/linux/generic/kernel-7.3 \
   include/kernel.mk \
   package/sy108-image/Makefile \
   package/sy108-image/src/tools/image/capsule.py

f=package/base-files/files/sbin/sysupgrade
grep -q 'platform_prepare_upgrade' "$f" && [ -x "$f" ] && echo "sysupgrade prepare hook OK" || {
	echo "::error::sysupgrade prepare hook missing or not executable after patching"
	exit 1
}
# 内核固定用 scripts/sy108/target/linux/generic/kernel-7.3 里写的版本，不自动跟随上游
cat target/linux/generic/kernel-7.3
