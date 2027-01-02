# Dorado · 华为 P50 Pro 5G 通信壳

给 Soyealink Dorado 通信壳用的 OpenWrt 固件，带中文网页后台。

**仅适用于 Dorado_V1.00_PCB（UDX710、256 MiB NAND、原厂分区布局）。** 系统里显示 `sy108` 不代表兼容，型号不确定请不要安装。

## 下载

到 [Releases](../../releases) 下载最新的整合包，解压后先看 `使用说明.txt`。页面上的 Source code 压缩包只含源码，不能刷机。

刷机前请自行备份。不要改写、也不要公开 `nr_fixnv*`、`nr_runtimenv*`、`prodnv`、`miscdata`、`persist` 分区，里面有 IMEI、序列号和基带校准数据。

## 功能

- 查看信号、流量和已连接设备，收发短信，管理网络和防火墙
- 支持手机页面和深色模式，HTTPS 可选（默认关闭）
- USB 网卡支持 RNDIS 和 NCM

源码里的 v29 还加入了（安装包还没发布）：

- 插件页：在网页上安装、打开和卸载 `.apk` 插件
- eUICC 管理（能写入 eSIM 的实体卡）：查看、切换、改名、删除号码，用二维码写进新号码
- SIM 卡自带菜单（STK）
- CPU 忙时升到 1352 MHz，闲时回到 768 MHz，以前一直停在 768 MHz
- 关闭移动数据后仍能收短信，SIM 卡短信存满前自动整理

想先看界面，可以下载 [界面演示](docs/preview.html) 用浏览器打开，里面是模拟数据。

## 已知问题

| 现象 | 说明 |
|---|---|
| 中国广电卡能收短信，不能发 | 返回 `+CMS ERROR: 313`，原因未定位 |
| Windows 上没有网卡 | v27 的 USB 编号会被 UNISOC 下载驱动占用，可在设备管理器里换回系统自带的网卡驱动。v29 已换编号 |
| 漫游时可能连不上 | v27 在网络只提供 IPv4 时会断开，把 APN 协议改成 IPv4 可以连接。v29 已修复 |

## 源码与编译

| 内容 | 位置 |
|---|---|
| 主系统、Recovery 配置 | [config](config/)、[diy-sy108.sh](diy-sy108.sh) |
| 内核补丁、软件包 | [scripts/sy108](scripts/sy108/) |
| 网页后台 | [luci-theme-hairline](scripts/sy108/package/luci-theme-hairline/) |
| U-Boot、FDL2 补丁 | [docs/dorado/patches](docs/dorado/patches/) |

在 GitHub Actions 里手动运行「编译固件」可以编译主系统和 Recovery，步骤见 [build.yml](.github/workflows/build.yml)。自己编译的固件请自行承担风险。v29 起机型标识改为 `soyealink,dorado`，旧版系统和旧 Recovery 可以直接升级；换成 v29 的 Recovery 后，不能再刷 v28 及更早的固件。

## 来源与许可

基于 [xuxin1955/Actions](https://github.com/xuxin1955/Actions) 的 SY108 源码，最初来自 [jason-liu-4980/sy108-mainline](https://github.com/jason-liu-4980/sy108-mainline)，部分修改参考 [lai-art/sy108-mainline](https://github.com/lai-art/sy108-mainline)。感谢各位作者。许可证见 [NOTICE.md](NOTICE.md)。
