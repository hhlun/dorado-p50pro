# 用当前界面重打固件

`build_ui_sysupgrade.py` 把仓库里的 Hairline 界面装进 v26 主系统镜像，内核保持不变。只处理文件，不连接设备。

需要 Linux 或 WSL、root、Python 3.10+ 和 squashfs-tools，并在 Git 克隆的目录里运行（脚本从 Git HEAD 读取界面源码）。

```sh
sudo python3 tools/dorado/packaging/build_ui_sysupgrade.py --check OpenWrt.bin
sudo python3 tools/dorado/packaging/build_ui_sysupgrade.py OpenWrt.bin --out-dir ../dorado-out
```

只接受脚本里登记过校验值的 v26 镜像。已有同名输出时不会覆盖。

`uboot/` 是 U-Boot 的编译和封装脚本，需要自己准备原厂 SML，仓库不提供。
