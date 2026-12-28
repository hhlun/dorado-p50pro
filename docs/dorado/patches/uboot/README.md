# Dorado U-Boot 适配补丁

两份都是相对同一上游基线 `sy108-uboot-spl` main
`c9a04dc16cf0ebf9b63b5527bb4c8045074a2aff`（2026-10-18）的源码差异。
补丁路径相对于 U-Boot 源树根（`src/u-boot/`）。

| 文件 | 相对上游的文本源码 | 用途 |
|---|---:|---|
| `udx710-dorado-formal-r2.patch` | 11 个文件 | 最新正式 R2 候选，包含断电启动策略修复 |
| `udx710-dorado-diagnostic-v10.patch` | 10 个文件 | 带阶段日志的诊断版 v10；不含 R2 策略修复 |

SHA-256：

- `udx710-dorado-formal-r2.patch`：`5c899aeee442bda0ab021a470dfe2f54faf2be18f1e9dd317f301390e88f9ac9`
- `udx710-dorado-diagnostic-v10.patch`：`026658938f232f7bc1a07b9dcc2a7811583e8338d42432c5ee5d3dc25a3d7087`

## 正式 R2

比上游多出这些 Dorado 适配：恢复执行 `sy108_boot_early()`（不要回到
`CONFIG_DORADO_SKIP_BOOT_EARLY` 直接跳过）、实际执行的 `arch/arm/lib/board.c`
路径、原厂 NAND 布局、启动阶段日志代码，以及 **`udx_boot_select()` 的
断电启动策略修复**。

R2 相对上一版 formal v10 只改 `common/loader/sy108/boot-policy.c`：在
`state=READY && mode=0 && stage==0xbe5a 或 0xb65a` 时直接选 Main，不再
被 sticky 的 `watchdog_pending` 位否决；其他 stage 仍按旧条件回 Recovery。
PMIC WDT 的 raw 位在普通启动也可能残留，不能单独作为回退依据。真实的
watchdog 复位仍以 mode 8/9 表示，仍回 Recovery；未增加持久计数器或新的
NAND 写入。U-Boot 在起跳前写 `IMAGE_ENTRY`（`0xb05a`）会消耗该 stage。

正式 v10 与 R2 都注释掉了 `CONFIG_DORADO_BOOT_LOG`（不编入日志代码）；
两者的 `.config`、`u-boot.cfg` 一致，除了这个策略源文件外没有别的差异。

验证状态：

- 离线穷举 25,165,824 个 `(state, mode, stage, watchdog_pending)` 组合：
  新旧策略只差 READY/mode0/be5a 与 b65a 两个组合（均选 Main）；
  `udx_boot_select()` 的大小从 `0x74` 变为 `0x88`。
- R2 曾编译成 1,310,720 字节 DHTB/envelope（SHA-256
  `363cb80fad00b8edae5415f8d4e5611857c5ab76f9606e055142c151d07ddba6`），
  并做过正常重启验收；**物理断电/拔插的一分钟冷启动尚未验收**。
- 本补丁只做过对源码树的 `git apply` 校验：应用后与实际生成 R2 的
  `src_r2` 这 11 个文本文件逐字节一致。
- 策略修复通过离线测试不
  等于冷启动真机通过。

## 诊断版 v10

用于早期启动问题定位，开启 `CONFIG_DORADO_BOOT_LOG`，在 NAND 的双
日志槽与保留 RAM 记录阶段，并把日志 hook 放在实际执行的
`board_init_r()` 中、`nand_init()` 之后（`common/board_r.c` 的
`initr_nand()` 在此配置不执行）。

与正式 R2 的差别是：诊断版**没有** R2 的 `boot-policy.c` 断电启动策略
修复，且会编入日志代码。它只用于诊断，不能当作最新正式版或正式 R2 的
替代品。诊断版相对上游是 10 个文件（比正式版少 `boot-policy.c`）。

## 应用

在 U-Boot 源树根（`sy108-uboot-spl` 的 `src/u-boot/`）执行：

```sh
git apply --check /path/to/udx710-dorado-formal-r2.patch
git apply /path/to/udx710-dorado-formal-r2.patch
```

诊断版同理。补丁不能混用到其他分区布局或其它上游版本。
