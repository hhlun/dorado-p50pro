'use strict';
'require rpc';
'require fs';
'require uci';
'require ui';
'require hl';

const { card, row, rowStack, section, table, tabs, meter, btn, badge, note, esc, reveal, emptyRow, $, $$ } = hl;
const rcList = rpc.declare({ object: 'rc', method: 'list', expect: { '': {} } });
const rcInit = rpc.declare({ object: 'rc', method: 'init', params: ['name', 'action'] });
const mounts = rpc.declare({ object: 'luci', method: 'getMountPoints', expect: { result: [] } });
const blockDetect = rpc.declare({ object: 'luci', method: 'setBlockDetect', expect: { result: false } });
const CRON = '/etc/crontabs/root', RCL = '/etc/rc.local', KEYS = '/etc/apk/keys/';
/* 定时重启:往任务表里写一行。sleep 70 + touch:设备没有电池时钟,开机后时间可能停在重启前那一刻,不等一会儿会反复重启(OpenWrt wiki 的写法) */
const TAG = '# Dorado 预设:定时重启', CMD = 'sleep 70 && touch /etc/banner && /usr/sbin/udx-runtime --reboot openwrt';
const WHEN = [['0 4 * * *', '每天 04:00'], ['0 3 * * *', '每天 03:00'], ['0 4 * * 1', '每周一 04:00'], ['0 4 * * 0', '每周日 04:00']];
const CRON_HEAD = '# 分 时 日 月 周 命令\n';
const read = p => L.resolveDefault(fs.read(p), '').then(t => t || '');
const clean = t => t.replace(/\r\n/g, '\n').trimEnd() + '\n';
/* 关掉会连不上网页或进不了系统的服务 */
const CORE = { network: 'USB 网络和蜂窝网络', dnsmasq: '电脑的地址分配和 DNS', uhttpd: '这个网页', rpcd: '这个网页的后台', dropbear: 'SSH', boot: '系统启动', done: '系统启动', 'udx-usb': 'USB 连接', 'udx-runtime': '基带和看门狗', odhcpd: 'IPv6 地址分配', firewall: '防火墙和上网转发' };
const coreText = n => CORE[n] || (/^udx/.test(n) ? '硬件相关功能' : '');
const protectedKey = f => f === 'd310c6f2833e97f7' || /^openwrt-(\d+\.\d+|snapshots)/i.test(f) || /^immortalwrt-/i.test(f);
const cronLine = t => t.split('\n').find(l => !l.trim().startsWith('#') && l.trim().endsWith(CMD));

return hl.page({
	configs: ['fstab', 'luci_plugins'],
	load: () => Promise.all([L.resolveDefault(rcList(), {}), read(RCL), read(CRON), L.resolveDefault(mounts(), []), L.resolveDefault(fs.list(KEYS), []), L.resolveDefault(fs.list('/www' + L.resource('view/plugins')), [])]),
	html(pg, [rc, rcl, cron, mnt, keys, plugins]) {
		const list = Object.entries(rc).filter(([, v]) => v.start != null && v.start < 100).sort((a, b) => a[1].start - b[1].start || (a[0] > b[0] ? 1 : -1));
		const cl = cronLine(cron), cur = cl ? cl.trim().split(/\s+/).slice(0, 5).join(' ') : WHEN[0][0];
		const G = 'fstab.@global[0].', sys = m => !/^\/(rom|overlay)?$|^\/(dev|tmp|rom|proc|sys)(\/|$)|^\/(usr|www)\//.test(m.mount);
		const shown = mnt.filter(m => !/^\/(usr|www)\//.test(m.mount) && m.size > 0);
		return `<p class="hl-lead">平时用不到的系统功能都收在这里。</p>` + tabs([
			['启动项', section('启动项', card(table(['优先级', '服务', '开机启动', ''], list.map(([n, v]) => [v.start, esc(n) + (v.running ? ' ' + badge('运行中') : ''), hl.swH(v.enabled, `data-rc="${esc(n)}" aria-label="${esc(n)} 开机启动"`),
					`<span class="td-acts">${btn('启动', '', `data-act="start" data-n="${esc(n)}"`)}${btn('重启', '', `data-act="restart" data-n="${esc(n)}"`)}${btn('重载', 'ghost', `data-act="reload" data-n="${esc(n)}"`)}${btn('停止', 'danger', `data-act="stop" data-n="${esc(n)}"`)}</span>`]), [0]))) + note('开关和按钮都是立即生效，不用保存。')
				+ section('本地启动脚本', card(rowStack(RCL, pg.area({ get: () => rcl, set: v => fs.write(RCL, clean(v)) }, { rows: 6, attr: 'spellcheck="false" style="font-family:var(--mono);font-size:13px"' }), '每次开机最后执行，命令写在 exit 0 前面')))],
			['计划任务', section('预设任务', card(row('定时重启', hl.swH(!!cl, 'data-reveal="cr-reboot" id="crSw"'), '长时间运行的小设备，定期重启一下更稳') +
					reveal('cr-reboot', !!cl, row('重启时间', hl.selH(WHEN, cur, 'id="crWhen"'), '重启时 USB 网络断开约 40 秒'))))
				+ section('任务表', card(rowStack('crontab', pg.area({ get: () => cron || CRON_HEAD, set: async v => { await fs.write(CRON, clean(v)); const r = await fs.exec('/etc/init.d/cron', ['reload']); if (r.code) throw new Error('任务表已保存，但计划任务服务没有重载成功'); } }, { rows: 7, attr: 'id="crText" spellcheck="false" style="font-family:var(--mono);font-size:13px"' }), '每行一条:分 时 日 月 周 命令。预设任务打开后会自动出现在这里')))],
			['挂载点', section('已挂载的文件系统', card(table(['文件系统', '挂载点', '可用', '已用', ''], shown.map(m => { const u = m.size - (m.free ?? m.avail); return [esc(m.device), esc(m.mount), `${hl.fmtBytes(m.avail)} / ${hl.fmtBytes(m.size)}`, meter(u / m.size * 100), sys(m) ? btn('卸载', 'danger', `data-um="${esc(m.mount)}"`) : '']; }), [2])))
				+ section('全局设置', card(row('自动挂载', pg.sw(G + 'auto_mount', { def: '0' }), '插上存储设备时自动挂载') + row('自动挂载交换分区', pg.sw(G + 'auto_swap', { def: '0' })) +
					row('自动挂载未配置的分区', pg.sw(G + 'anon_mount', { def: '0' })) + row('自动启用未配置的交换分区', pg.sw(G + 'anon_swap', { def: '0' })) + row('挂载前检查文件系统', pg.sw(G + 'check_fs', { def: '0' })) +
					row('按现有设备重建配置', btn('生成配置…', 'outline', 'id="blkGen"'), '用检测到的分区覆盖现在的挂载配置') + row('挂载已配置的设备', btn('立即挂载', '', 'id="blkMnt"'))))
				+ section('挂载配置', '<div id="mntCfg"></div>'), { lazy: () => hl.embed(document.getElementById('mntCfg'), 'system/mounts', m => hl.dropSections(m, 'global')) }],
			['插件', '<div id="plugBox"></div>', { lazy: p => { const box = p.querySelector('#plugBox'); plugins.some(f => /\.js$/.test(f.name)) ? hl.embed(box, 'system/plugins') : box.innerHTML = emptyRow('没有安装 LuCI 插件') + note('装上支持插件中心的软件包后，会在这里出现开关。'); } }],
			['软件源公钥', section('软件源公钥', card(keys.map(k => { const p = protectedKey(k.name); return row(esc(k.name), p ? badge('内置') : btn('删除', 'danger', `data-key="${esc(k.name)}"`), p ? '受保护，不能删除' : 'PEM 公钥'); }).join('') +
				rowStack('添加公钥', `<div class="hl-stack">${hl.areaH('', '粘贴公钥内容、公钥文件的网址，或把文件拖进来…', 4, 'id="rkText" spellcheck="false" style="font-family:var(--mono);font-size:13px"')}<div class="ctl-group">${btn('添加公钥', 'primary', 'id="rkAdd"')}</div></div>`, '装第三方软件源的插件前，先把它的公钥加进来')))
				+ note('每个公钥存成 <code>/etc/apk/keys/</code> 下的一个文件。')]
		]);
	},
	bind(root, [rc, rcl, cron, mnt, keys], pg) {
		/* 启动项:立即生效 */
		const act = (n, a) => rcInit(n, a).then(r => { if (r && r !== 0 && typeof r === 'number') throw new Error(`命令返回 ${r}`); });
		$$('[data-rc]', root).forEach(s => { const n = s.dataset.rc;
			s.guard = async on => { const t = coreText(n); if (!on && t && !(await hl.confirm(`关闭 ${esc(n)} 的开机启动?`, `它负责${t}，关掉后下次开机这部分就不能用了。`, '仍然关闭', true))) return false;
				try { await act(n, on ? 'enable' : 'disable'); hl.toast(`${n} ${on ? '已设为' : '已取消'}开机启动`); return true; } catch (e) { hl.toast('没有成功:' + e.message, 5000); return false; } }; });
		$$('[data-act]', root).forEach(b => b.onclick = async () => { const n = b.dataset.n, a = b.dataset.act, t = coreText(n), word = { start: '启动', restart: '重启', reload: '重载', stop: '停止' }[a];
			if (t && (a === 'stop' || a === 'restart') && !(await hl.confirm(`${word} ${esc(n)}?`, `它负责${t}，${a === 'stop' ? '停掉后要重新启动它或重启设备才能恢复' : '重启期间会短暂中断'}。`, word, a === 'stop'))) return;
			hl.run(b, () => act(n, a), `${n} 已${word}`); });
		/* 定时重启:开关和时间同步写进任务表文本,随胶囊保存 */
		const sw = $('#crSw', root), when = $('#crWhen', root), txt = $('#crText', root);
		const sync = () => { const l = txt.value.trimEnd().split('\n').filter(x => x.trim() !== TAG && !(x.trim().endsWith(CMD) && !x.trim().startsWith('#'))); if (hl.ctlVal(sw) === '1') l.push(TAG, `${when.value} ${CMD}`);
			txt.value = l.join('\n') + (/\n$/.test(cron) ? '\n' : ''); txt.dispatchEvent(new Event('input')); };
		sw.addEventListener('hl-change', sync); when.addEventListener('change', sync);
		/* 挂载 */
		$$('[data-um]', root).forEach(b => b.onclick = () => hl.run(b, async () => { pg.clean(); const r = await fs.exec('/bin/umount', [b.dataset.um]); if (r.code) throw new Error(r.stderr); await pg.reload(); }, '已卸载'));
		$('#blkGen', root).onclick = () => hl.confirm('重建挂载配置?', '现有的挂载配置会被检测结果覆盖。', '重建', true, async () => { pg.clean(); if (!(await blockDetect())) throw new Error('检测失败'); await pg.reload(); });
		$('#blkMnt', root).onclick = e => hl.run(e.currentTarget, async () => { const r = await fs.exec('/sbin/block', ['mount']); if (r.code) throw new Error(r.stderr || '挂载失败'); }, '已执行');
		/* 软件源公钥 */
		const box = $('#rkText', root); let fname = '';
		box.ondragover = e => e.preventDefault(); box.ondrop = async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { box.value = (await f.text()).trim(); fname = f.name; } };
		$('#rkAdd', root).onclick = e => hl.run(e.currentTarget, async () => {
			pg.clean(); let k = box.value.trim(); if (!k) throw new Error('先粘贴公钥');
			if (/^https?:\/\/\S+$/i.test(k)) { const u = k; const r = await fetch(u).catch(() => { throw new Error('浏览器拿不到这个网址的内容，可以下载后粘贴进来'); }); if (!r.ok) throw new Error('网址返回 ' + r.status); k = (await r.text()).trim(); fname = u.split('/').pop().split(/[?#]/)[0]; }
			if (k.length > 8192 || !/-BEGIN ([A-Z ]+)?PUBLIC KEY-/.test(k)) throw new Error('不是 PEM 格式的公钥');
			const now = await Promise.all(keys.map(x => read(KEYS + x.name))), norm = s => s.replace(/\s+/g, ' ').trim(); if (now.some(x => norm(x) === norm(k))) throw new Error('这个公钥已经有了');
			let n = (fname.replace(/\.[^.]*$/, '').replace(/[^\w.-]/g, '_') || 'key_' + Date.now()) + '.pem'; if (keys.some(x => x.name === n)) n = 'key_' + Date.now() + '.pem';
			await fs.write(KEYS + n, k + '\n', 420); await pg.reload(); hl.toast('已添加 ' + n); });
		$$('[data-key]', root).forEach(b => b.onclick = () => hl.confirm('删除这个公钥?', `${esc(b.dataset.key)} 删除后，用它签名的软件源就不能安装软件了。`, '删除', true, async () => { pg.clean(); await fs.remove(KEYS + b.dataset.key); await pg.reload(); }));
	}
});
