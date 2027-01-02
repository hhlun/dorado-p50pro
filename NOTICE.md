# 来源与许可证

| 内容 | 来源 | 许可证 |
|---|---|---|
| `scripts/sy108/`、`config/`、`diy-sy108.sh`、`docs/upstream/Build_sy108_UDX710.yml` | [xuxin1955/Actions](https://github.com/xuxin1955/Actions) 提交 `1f19732`(2026-12-15),原样导入 | 仓库 GPL-3.0(`LICENSE.xuxin1955-Actions`);各软件包按自己的 Makefile、LICENSE 和文件头,多为 GPL-2.0-only |
| 其中的 SY108 软件包、内核补丁 | 最初来自 [jason-liu-4980/sy108-mainline](https://github.com/jason-liu-4980/sy108-mainline) 及其内核仓库 | MIT(`LICENSE.sy108-mainline`),`udx-*` 等按各自文件头 |
| `udx-cellular` 的单栈承载判断（`data.c`）、`udx-usb` 的 USB 编号方案 | [lai-art/sy108-mainline](https://github.com/lai-art/sy108-mainline) 提交 `98ad10f`、`a5fc683` | GPL-2.0-only |
| `scripts/sy108/package/luci-theme-hairline/`、`docs/preview.html` | 本仓库 | Apache-2.0 |
| `luci-app-euicc` 里的二维码识别程序 `qr.js` | [paulmillr/qr](https://github.com/paulmillr/qr) 0.7.3，打包压缩 | MIT 或 Apache-2.0 |
| `scripts/sy108/patches/lpac/` | 修正 [lpac](https://github.com/estkme-group/lpac) 2.3.0，程序本身来自 ImmortalWrt 软件源 | AGPL-3.0 |
| `docs/upstream/` 里的文档 | jason-liu-4980/sy108-mainline 提交 `15d4ccc` | MIT |

没有导入 xuxin1955 仓库里的 `sy108-oem/*.bin`:那是原厂的 SPL 和安全固件,不是开源代码。编译 U-Boot 时需要自己准备。
