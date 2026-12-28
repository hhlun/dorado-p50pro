'use strict';
'require rpc';
'require fs';
'require ui';
'require uci';
'require request';
'require sy108.system as sy108';
'require hl';

const { card, row, kv, section, advanced, btn, state, note, esc, $, $$ } = hl;
const board = rpc.declare({ object: 'system', method: 'board', expect: { '': {} } });
const validate = rpc.declare({ object: 'system', method: 'validate_firmware_image', params: ['path'], expect: { '': { valid: false, forcable: true } } });
const FW = '/tmp/firmware.bin', BK = '/tmp/backup.tar.gz', CONF = '/etc/sysupgrade.conf';
const on = (d, k) => { const e = $(`[data-k="${k}"]`, d); return !!e && e.getAttribute('aria-checked') === 'true'; };
function post(action, fields) { const f = E('form', { method: 'post', action: L.env.cgi_base + action, enctype: 'application/x-www-form-urlencoded', style: 'display:none' }, Object.entries({ sessionid: rpc.getSessionID(), ...fields }).map(([k, v]) => E('input', { type: 'hidden', name: k, value: v }))); document.body.appendChild(f); f.submit(); f.remove(); }
/* 上传用 LuCI 自带的 cgi-upload,只是把进度显示在我们的弹窗里;返回 {size, checksum(MD5), sha256sum} */
function upload(path, file, title) {
	const close = hl.busy(title, `${esc(file.name)} · ${hl.fmtBytes(file.size)} <b id="upPct"></b>`), data = new FormData();
	data.append('sessionid', rpc.getSessionID()); data.append('filename', path); data.append('filedata', file);
	return request.post(L.env.cgi_base + '/cgi-upload', data, { timeout: 0, progress: e => { const b = $('#upPct'); if (b && e.total) b.textContent = Math.round(e.loaded / e.total * 100) + '%'; } })
		.then(r => { const j = r.json(); if (L.isObject(j) && j.failure) throw new Error('上传失败:' + j.message); return j; }).finally(close);
}

async function flash(file, ctx) {
	let up; try { up = await upload(FW, file, '正在上传固件'); } catch (e) { return hl.toast(e.message, 6000); }
	const close = hl.busy('正在校验镜像', '检查格式、内核与根文件系统大小…'); let v, t;
	try { v = await validate(FW); t = await fs.exec('/sbin/sysupgrade', ['--test', FW]); } catch (e) { close(); await L.resolveDefault(fs.remove(FW)); return hl.toast('校验没有完成:' + e.message, 6000); } close();
	const ok = v.valid && t.code === 0, can = ok || v.forceable, keepOK = v.allow_backup !== false && v.allow_backup !== undefined ? !!v.allow_backup : false, why = (t.stderr || '').trim();
	const r = await hl.dialog({ title: '刷写这个固件?', wide: true, focus: false, ok: '开始刷写', danger: !ok,
		body: `<p>请核对校验值，与发布页给出的一致再继续。</p>
			<div class="hl-card dlg-box">${kv([['文件', esc(file.name)], ['大小', hl.fmtBytes(up.size ?? file.size)], ['MD5', `<span class="mono-break">${esc(up.checksum || '—')}</span>`], ['SHA256', `<span class="mono-break">${esc(up.sha256sum || '—')}</span>`]])}</div>
			<div class="dlg-check">${ok ? state('格式校验通过') : state('格式校验未通过', 'err') + `<span class="hl-muted">${v.valid ? '' : '不是受支持的 sysupgrade 镜像'}</span>`}</div>${why ? `<pre class="mono-box">${esc(why)}</pre>` : ''}
			<div class="hl-card dlg-box">${row('保留当前配置', hl.swH(keepOK, `data-k="keep" ${keepOK ? '' : 'disabled'}`), keepOK ? '' : '这个固件不支持保留配置，刷写后会恢复默认')}
				${keepOK ? row('跳过与 /rom 相同的文件', hl.swH(false, 'data-k="skip"'), '备份配置时省掉没改过的文件') + row('附带已安装软件包列表', hl.swH(false, 'data-k="pkgs"'), '写入 /etc/backup/installed_packages.txt') : ''}
				${!ok && can ? row('强制刷写', hl.swH(false, 'data-k="force"'), '忽略格式校验。只在确定固件适用于本机时使用') : ''}</div>
			${ctx.staged ? '<p>有还没应用的设置更改，刷写后会丢失。</p>' : ''}`,
		onOpen: d => { if (!ok) { $('[data-ok]', d).disabled = true; $('[data-k="force"]', d)?.addEventListener('hl-change', () => { $('[data-ok]', d).disabled = !on(d, 'force'); }); }
			$('[data-k="keep"]', d).addEventListener('hl-change', () => ['skip', 'pkgs'].forEach(k => { const e = $(`[data-k="${k}"]`, d); if (e) e.disabled = !on(d, 'keep'); })); },
		onOk: d => { const keep = on(d, 'keep'); return { keep, force: on(d, 'force'), skip: keep && on(d, 'skip'), pkgs: keep && on(d, 'pkgs') }; } });
	if (!r) return L.resolveDefault(fs.remove(FW));
	const c = v => ({ checked: v });
	return sy108.handleSysupgradeConfirm(null, { keep: [c(r.keep), false, '-n'], force: [c(r.force), true, '--force'], skip_orig: [c(r.skip), true, '-u'], backup_pkgs: [c(r.pkgs), true, '-k'] });
}
async function restore(file) {
	try { await upload(BK, file, '正在上传备份'); } catch (e) { return hl.toast(e.message, 6000); }
	const res = await L.resolveDefault(fs.exec('/bin/tar', ['-tzf', BK]), { code: 1 });
	if (res.code) { await L.resolveDefault(fs.remove(BK)); return hl.toast('这个文件不是能读取的备份压缩包', 5000); }
	const r = await hl.dialog({ title: '恢复这份备份?', wide: true, focus: false, ok: '恢复并重启', danger: true, body: `<p>下面这些文件会覆盖现在的，然后设备重启。</p><pre class="mono-box">${esc(res.stdout.trim())}</pre>` });
	return r ? sy108.handleRestoreConfirm() : L.resolveDefault(fs.remove(BK));
}

return hl.page({
	load: () => Promise.all([L.resolveDefault(board(), {}), L.resolveDefault(fs.read('/proc/mtd'), ''), sy108.isRecovery(), L.resolveDefault(uci.changes(), {}), L.resolveDefault(fs.stat('/lib/upgrade/platform.sh'), {})]),
	html(pg, [b, mtd, rec, chg, up]) {
		const parts = [...mtd.matchAll(/^mtd(\d+): .+ "(.+?)"$/mg)].map(m => [m[1], `mtd${m[1]} · ${m[2]}`]), staged = Object.keys(chg).length > 0;
		return section('刷写固件', card(
				row('当前固件', `<span class="hl-muted">${esc(b.release?.description || '—')} · 内核 ${esc(b.kernel || '—')}</span>`) +
				row('固件文件', up.type === 'file' ? `<input type="file" id="fwFile" hidden>${btn('选择固件…', 'outline', 'id="fwPick"')}` : '<span class="hl-muted">这个系统不支持在线刷写</span>', 'sysupgrade 镜像(.bin)。上传后会先校验格式并显示校验值，确认后才开始刷写')) +
				note('新固件第一次启动是试运行：起不来会自动回到 Recovery。刷写过程中请勿断电或拔出设备。'))
			+ section('重启与恢复', card(
				row('重启设备', btn('重启…', '', 'id="rb"'), '会断开 USB 网络约 40 秒') +
				(rec ? row('回到主系统', btn('重启进入主系统…', '', 'id="rbMain"'), '现在运行的是 Recovery')
					: row('重启进入 Recovery', btn('进入 Recovery…', '', 'id="rbRec"'), '独立的救援系统，可在里面刷写固件、恢复设备')) +
				(rec ? '' : row('恢复出厂设置', btn('恢复出厂…', 'danger', 'id="rst"'), '清除所有设置并重启'))) + (staged ? note('有还没应用的设置更改，重启后会丢失。') : ''))
			+ section('备份', card(row('下载备份', btn('生成备份', '', 'id="bk"'), '包含 /etc/config 下的配置和已标记的文件') +
				row('恢复备份', `<input type="file" id="bkFile" accept=".gz,.tgz" hidden>${btn('选择文件…', 'outline', 'id="bkPick"')}`, '上传之前生成的备份压缩包，恢复后设备重启')))
			+ advanced('c-adv', '分区备份、刷写时保留的文件', card(
					(parts.length ? row('保存 mtdblock', `<div class="ctl-group">${hl.selH(parts, parts[parts.length - 1][0], 'id="mtdSel"')}${btn('下载', '', 'id="mtdGet"')}</div>`, '下载分区原始数据，用于备份或分析。仅供专业用途') : '') +
					row('刷写时保留的文件', btn('编辑列表…', 'outline', 'id="keepB"'), '保留配置刷写时，除 /etc/config 外额外保留的文件和目录') +
					row('备份包含哪些文件', btn('查看…', 'ghost', 'id="listB"'), '按现在的设置，生成备份或保留配置时会带上的文件')));
	},
	bind(root, [b, mtd, rec, chg]) {
		const host = b.hostname || 'dorado', q = (id, fn) => { const e = $('#' + id, root); if (e) e.onclick = fn; };
		const pick = (btnId, fileId, fn) => { const f = $('#' + fileId, root); if (!f) return; q(btnId, () => f.click()); f.onchange = () => { const x = f.files[0]; f.value = ''; if (x) fn(x); }; };
		pick('fwPick', 'fwFile', f => flash(f, { staged: Object.keys(chg).length > 0 })); pick('bkPick', 'bkFile', restore);
		/* 走 sy108.reboot:它会先停基带、保存 NV 再重启,不能换成普通 reboot */
		q('rb', async () => { if (await hl.confirm('重启设备?', '重启期间 USB 网络会断开约 40 秒，完成后自动恢复。', '重启', true)) sy108.reboot(rec ? 'recovery' : 'openwrt'); });
		q('rbMain', async () => { if (await hl.confirm('回到主系统?', '设备会重启到主系统，USB 网络会断开约 40 秒。', '重启')) sy108.reboot('openwrt'); });
		q('rbRec', async () => { if (await hl.confirm('重启进入 Recovery?', '设备会重启到救援系统。USB 会以 RNDIS 方式重新连接，地址仍是 192.168.66.1；在 Recovery 页面里可以一键回到主系统。', '进入 Recovery')) sy108.reboot('recovery'); });
		/* handleFirstboot 自带一次浏览器确认框,说明里写明登录密码会重置 */
		q('rst', async () => { if (await hl.confirm('恢复出厂设置?', '所有设置都会被清除，登录密码恢复为 admin，设备会重启。这一步无法撤销。接下来浏览器还会再确认一次。', '恢复出厂', true)) sy108.handleFirstboot(); });
		q('bk', () => { post('/cgi-backup', {}); hl.toast('正在生成备份，稍后开始下载'); });
		q('mtdGet', () => { const s = $('#mtdSel', root), n = s.value, name = s.selectedOptions[0].text.split(' · ')[1]; post('/cgi-download', { path: `/dev/mtdblock${n}`, filename: `${host}.mtd${n}.${name}.bin` }); hl.toast('开始下载 ' + name); });
		q('keepB', async () => { const old = await L.resolveDefault(fs.read(CONF), ''); hl.dialog({ title: '刷写时保留的文件', wide: true, ok: '保存', body: `<p>每行一个文件或目录，可以用通配符。/etc/config 里的配置本来就会保留。</p><div style="margin-top:var(--sp-4)">${hl.areaH(old, '/etc/my-file', 10, 'data-t spellcheck="false" style="font-family:var(--mono);font-size:13px"')}</div>`,
			onOk: async d => { await fs.write(CONF, $('[data-t]', d).value.replace(/\r\n/g, '\n').trimEnd() + '\n'); hl.toast('已保存'); } }); });
		q('listB', e => hl.run(e.currentTarget, async () => { const r = await fs.exec('/sbin/sysupgrade', ['--list-backup']); if (r.code) throw new Error(r.stderr || '读取失败'); hl.dialog({ title: '备份会包含这些文件', wide: true, ok: '', cancel: '关闭', body: `<pre class="mono-box">${esc(r.stdout.trim())}</pre>` }); }));
	}
});
