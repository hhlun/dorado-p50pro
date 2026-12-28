# Dorado FDL2 启动槽位补丁

`boot-slot.patch` 是本仓库 U-Boot 源树中 FDL2（`common/dloader`）的源码
差异。基线与 U-Boot 正式 R2 补丁相同：`sy108-uboot-spl` main
`c9a04dc16cf0ebf9b63b5527bb4c8045074a2aff`（2026-10-18）加
`docs/dorado/patches/uboot/udx710-dorado-formal-r2.patch`。补丁路径相对
U-Boot 源树根。

| 文件 | 改动 |
|---|---|
| `common/dloader/dl_cmd_proc.c` | 开始写 `uboot` 时不再自动把 `ubootbak` 作为镜像/备用槽加入下载流程；`trustos`、`sml` 的成对逻辑不变 |
| `common/dloader/dl_nand_operate.c` | 开始写 `uboot` 或 `ubootbak` 时清空旧的 `backup_dl_stat`；只有 `trustosbak`、`smlbak` 会建立自动备用写入状态 |

## 解决的问题

原 FDL2 把 `uboot` 与 `ubootbak` 当作成对写入的分区：`w uboot` 会同时
启动对 `ubootbak` 的下载，并可能沿用上一次操作残留的 `backup_dl_stat`。
成对写入中途断开或重复写入时，备用启动槽可能被意外擦写，主槽写入失败
时就没有可回退的 U-Boot。

补丁后两个启动槽彼此独立：`w ubootbak` 和 `w uboot` 只写自己的目标，
由刷机脚本按 `ubootbak` → `uboot` 的顺序显式写入。`trustos`/`sml`
仍保持原来的主备成对行为。

## 产物

- 文件：`tools/fdl2.DORADO-SLOTFIX.bin`
- 字节：558,804
- SHA-256：`1a698252d3c20e6c31932a2122f0613d6e49c2b73bc701d16d74fb4181dd77b5`

本次只采用该构建的 FDL2。构建同时生成的 U-Boot envelope
（`full.u-boot-envelope-slotfix.bin`，1,310,720 字节，SHA-256
`9ed9bbf8058d484e40cab8d385b573b4b3befd6a6143e3bbf2ad6f4ffe0b0a0b`）
没有进入发布包；包内 `images/U-Boot.bin` 仍是已验证的正式 R2
`363cb80fad00b8edae5415f8d4e5611857c5ab76f9606e055142c151d07ddba6`。
不要混用这两个产物。

## 应用

在 U-Boot 源树根执行：

```sh
git apply --check /path/to/docs/dorado/patches/fdl2/boot-slot.patch
git apply /path/to/docs/dorado/patches/fdl2/boot-slot.patch
```

再按原构建方式重新编译 FDL2。补丁只适用于该基线；不要应用到其它
U-Boot 版本或其它机型。

## 验证

- `test_slots.py` 从源文件截取 FDL2 的写入函数并用桩函数编译运行，覆盖：
  `uboot` 独立单写、残留 `ubootbak` 状态不影响 `uboot`、`uboot` 写入
  失败不改变旧备用状态、`ubootbak` 独立单写、`trustos`/`sml` 仍成对写。
  6 项全部 PASS：

```sh
python3 docs/dorado/patches/fdl2/test_slots.py <打过补丁的 u-boot 源树>
```

- 该测试是主机端函数级模拟，不等于完整 FDL2 二进制验证；实际 BootROM
  写入请以回读校验为准。
