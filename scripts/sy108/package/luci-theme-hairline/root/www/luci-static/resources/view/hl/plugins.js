'use strict';
'require rpc';
'require ui';
'require request';
'require hl';

/* 插件:别的软件包带来的功能,在独立的卡片里打开 */
const { card, row, section, btn, emptyRow, esc, $, $$ } = hl;
const call = (method, params = []) => { const f = rpc.declare({ object: 'dorado.plugins', method, params, expect: { '': {} } }); return (...a) => f(...a).then(r => { if (r.error) throw new Error(r.error); return r; }); };
const api = { list: call('list'), check: call('check'), discard: call('discard'), install: call('install'), remove: call('remove', ['name']), restore: call('restore', ['name']) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const about = p => [p.description, p.version].filter(Boolean).map(esc).join(' · ');
const DO = { Installing: '安装', Upgrading: '更新', Downgrading: '换成旧版', Replacing: '替换', Reinstalling: '重新安装' };

/* 装卸在后台做,做完会重启服务。正好赶上重启的那次询问得不到回答,所以每次只等三秒 */
async function finished() {
	for (const end = Date.now() + 180000; Date.now() < end;) {
		await wait(800); let d; try { d = await Promise.race([api.list(), wait(3000)]); } catch (e) { /* 正在重启 */ }
		if (!d || d.job.busy) continue;
		ui.menu.flushCache(); if (d.job.error) throw new Error(d.job.error); return d;
	}
	throw new Error('等了很久还没做完，刷新页面看看');
}
async function upload(files) {
	for (let i = 0; i < files.length; i++) {
		const data = new FormData(); data.append('sessionid', rpc.getSessionID()); data.append('filename', `/tmp/dorado-plugin-${i}.apk`); data.append('filedata', files[i]);
		const j = (await request.post(L.env.cgi_base + '/cgi-upload', data, { timeout: 0 })).json(); if (L.isObject(j) && j.failure) throw new Error('上传失败:' + j.message);
	}
}

return hl.page({
	load: () => api.list(),
	html: () => `<p class="hl-lead">想要什么功能就装什么，不需要的随时卸掉。</p><div id="plugBox"></div><input type="file" id="plugFile" accept=".apk" multiple hidden>`,
	bind(root, d0) {
		let d = d0; const box = $('#plugBox', root), file = $('#plugFile', root);
		const paint = () => {
			box.innerHTML = section('已安装', d.plugins.length ? card(d.plugins.map((p, i) => row(esc(_(p.title)), `<div class="ctl-group">${p.path ? btn('打开', '', `data-po="${i}"`) : ''}${btn('卸载', 'danger', `data-pd="${i}"`)}</div>`, about(p))).join('')) : emptyRow('没有安装插件'), btn('安装插件', 'primary', 'id="plugAdd"'))
				+ (d.removed.length ? section('可以装回来', card(d.removed.map((p, i) => row(esc(_(p.title)), btn('装回来', '', `data-pr="${i}"`), about(p))).join(''))) : '');
			$('#plugAdd', box).onclick = () => file.click();
			$$('[data-po]', box).forEach(b => b.onclick = () => open(d.plugins[b.dataset.po]));
			$$('[data-pd]', box).forEach(b => b.onclick = () => { const p = d.plugins[b.dataset.pd]; hl.confirm(`卸载 ${esc(_(p.title))}？`, '它的页面和功能都会去掉。', '卸载', true, () => api.remove(p.name).then(reload).then(() => { hl.toast('已卸载'); })); });
			$$('[data-pr]', box).forEach(b => b.onclick = () => hl.run(b, () => api.restore(d.removed[b.dataset.pr].name).then(reload), '已装回来'));
		};
		const open = (p, path = p.path) => hl.plugin.open(_(p.title), path, p.pages);
		const reload = async () => { d = await finished(); paint(); };
		file.onchange = async () => {
			const files = [...file.files].slice(0, 10); file.value = ''; if (!files.length) return;
			let c; const close = hl.busy('正在检查安装包', files.map(f => esc(f.name)).join('<br>'));
			try { await L.resolveDefault(api.discard()); await upload(files); c = await api.check(); } catch (e) { close(); L.resolveDefault(api.discard()); return hl.dialog({ title: '不能安装', body: `<p style="white-space:pre-line">${esc(e.message)}</p>`, ok: '知道了', cancel: '' }); } close();
			const r = await hl.dialog({ title: c.changes.length > 1 ? `安装这 ${c.changes.length} 个软件包？` : '安装这个插件？', ok: '安装', body: `<div class="hl-card dlg-box">${c.changes.map(x => row(esc(x.name), `<span class="hl-muted">${DO[x.action] || ''} ${esc(x.version)}</span>`)).join('')}</div>${c.trusted ? '' : '<p>它没有官方签名，没法确认是谁做的。插件装上后什么都能做，只装你信得过的。</p>'}`,
				onOk: () => api.install().then(reload).then(() => { hl.toast('已安装'); }) });
			if (r === null) L.resolveDefault(api.discard());
		};
		/* 从搜索进来:直接打开那个插件 */
		const fromHash = () => { const path = location.hash.slice(1); if (!path) return; history.replaceState(null, '', location.pathname); hl.closeOverlay($('#pal')); const p = d.plugins.find(x => x.path === path || x.pages?.includes(path)); if (p) open(p, path); };
		const onHash = () => root.isConnected ? fromHash() : removeEventListener('hashchange', onHash); addEventListener('hashchange', onHash);
		paint(); setTimeout(fromHash);
	}
});
