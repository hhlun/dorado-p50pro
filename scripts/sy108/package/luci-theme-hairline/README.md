# luci-theme-hairline

Dorado 的整套网页界面:主题模板、样式、页面和菜单。`root/` 里的路径就是设备上的路径。

- 样式只有一份:`root/www/luci-static/hairline/hairline.css`,直接改它。改完运行 `python3 tools/check/hairline.py --fix`,更新 `header.ut` 里的缓存版本号。
- 公共组件在 `resources/hl.js`,导航在 `resources/menu-hairline.js`,各页面在 `resources/view/hl/`。
- 菜单 `zzz-dorado-ui.json` 靠文件名排在最后,覆盖原菜单的标题、顺序和页面。旧网址都留了跳转。
- 「高级」页面仍借用 LuCI 原来的 network、firewall、system、status 页面,那些包不能去掉。
- `usr/sbin/px5g` 是自签证书生成脚本,权限必须是 755,其余文件 644。不要在固件里预放证书。

## 不从源码编译、直接改固件包时
1. 把 `root/` 原样盖到解包后的系统 rootfs 上(以本仓库的 SY108 源码为基底),属主 root。
2. 删除 `www/luci-static/resources/view/udx/hardware.js`(废弃的 CPU 调频界面)。
3. `touch lib/apk/db/installed`,让浏览器重新取脚本。
4. 重新生成 SquashFS 和 sysupgrade,kernel、DTB、CONTROL 不动。
