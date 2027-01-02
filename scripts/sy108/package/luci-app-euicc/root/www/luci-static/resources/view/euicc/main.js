'use strict';
'require rpc';
'require hl';

/* eSIM 卡里的号码:列表、启用、改名、删除,以及用激活码写进新号码。
   卡上的事都由后台 dorado.euicc 做;名字来自卡片和运营商,一律转义 */
const { card, row, section, advanced, btn, state, kv, esc, $ } = hl;
const ERR = [[/^busy/, '卡正忙着，请稍等几秒再试'], [/not running/, '蜂窝服务还没就绪，请稍后再试'], [/confirmation|prepare_download/, '运营商要求确认码，请检查有没有填、填得对不对'], [/initiate_authentication/, '连不上运营商的服务器，请确认壳子能上网、激活码没输错'],
	[/authenticate_client/, '运营商没有同意，激活码可能已经用过或过期'], [/get_bound/, '运营商没有给出号码，激活码可能已经用过，或者确认码不对'], [/load_bound/, '写卡没有成功，可能是空间不够，或卡里已有这个号码'], [/matching_id|activation code/, '激活码格式不对'], [/interrupted/, '写到一半中断了，请重新打开本页看看号码在不在'], [/^cellular/, 'SIM 卡没有回应，请稍后再试']];
const call = (method, params = []) => { const f = rpc.declare({ object: 'dorado.euicc', method, params, expect: { '': {} } });
	return (...a) => f(...a).then(r => { if (r.error && r.state === undefined && r.present === undefined) throw new Error(say(r.error)); return r; }); };
const say = e => { const x = ERR.find(([k]) => k.test(e)); return x ? x[1] : String(e); };
const api = { load: call('load'), network: call('network'), progress: call('progress'), download: call('download', ['code', 'confirm']), accept: call('accept'), decline: call('decline'), notify: call('notify'),
	enable: call('enable', ['iccid']), disable: call('disable', ['iccid']), remove: call('remove', ['iccid']), rename: call('rename', ['iccid', 'name']) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tail = s => '尾号 ' + String(s).slice(-4), name = p => p.nickname || p.name || p.provider || '未命名';
const STEP = ['连接运营商服务器', '互相验证身份', '下载号码', '写进卡里'];
/* 壳子没网时借电脑的网:电脑上的 ssh 在壳子里开一个代理口,后台写卡时从那里出去 */
const copy = s => { const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; };
const online = async () => {
	const via = () => api.network().then(r => r.via), now = await via(); if (now) return now;
	const cmd = `ssh -R 10800 root@${location.hostname}`; let got = null;
	await hl.dialog({ title: '壳子没有网络', ok: '继续', body: `<p>写号码要联网，可以借电脑的。电脑先连好自己的 Wi‑Fi 或网线，再打开“终端”运行：</p>${card(row(`<span class="mono">${esc(cmd)}</span>`, btn('复制', '', 'id="neC"')))}<p>密码是壳子的登录密码。连上后别关那个窗口，回来点继续。</p>`,
		onOpen(d) { const b = $('#neC', d); b.onclick = () => { b.textContent = copy(cmd) ? '已复制' : '请手动复制'; }; },
		onOk: async () => { got = await via(); if (!got) throw new Error('还没有连上，请确认命令正在运行，并且已经输过密码'); } });
	return got;
};
const parts = c => c.trim().split('$'), needsCode = c => parts(c)[4] === '1';

/* 二维码只在浏览器里识别;识别程序用到时才载入 */
const loadQR = () => window.euiccQR ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = L.resource('euicc/qr.js'); s.onload = ok; s.onerror = no; document.head.append(s); });
async function readQR(file) {
	const [img] = await Promise.all([createImageBitmap(file), loadQR()]);
	for (const side of [1000, 2000, 500]) {
		const k = Math.min(1, side / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), pad = 24;
		const cv = document.createElement('canvas'); cv.width = w + pad * 2; cv.height = h + pad * 2;
		const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, pad, pad, w, h);
		try { return window.euiccQR.decodeQR(c.getImageData(0, 0, cv.width, cv.height)); } catch (e) { /* 换个大小再认 */ }
	}
	throw new Error('no code');
}

return hl.page({
	load: () => Promise.all([api.load().catch(e => ({ present: true, error: e.message })), L.resolveDefault(api.progress(), {})]),
	html(pg, [d]) {
		if (!d.present) return section('号码', card('<div class="hl-row"><span class="hl-muted">现在插的不是能写入 eSIM 的实体卡</span></div>'));
		return `<div class="hl-collapse" id="es-new" data-collapsed="true"><div>${section('添加号码', card('<div id="esAdd"></div>'))}</div></div>`
			+ section('号码', card('<div id="esL"></div>'), btn('添加号码', 'primary', 'id="esNew" data-collapse="es-new" aria-expanded="false"'))
			+ hl.note('切换号码只要几秒，不用重启，切换时会断网一下。')
			+ advanced('adv-euicc', '芯片信息、运营商通知', card('<div id="esI"></div>'));
	},
	bind(root, [d0, job], pg) {
		if (!d0.present) return;
		let d = d0, add = { step: 'code' };
		const paint = () => {
			const list = d.profiles || [];
			$('#esL', root).innerHTML = list.map(p => row(esc(name(p)), `<div class="ctl-group">${p.enabled ? state('使用中') : btn('启用', '', `data-on="${esc(p.iccid)}"`)}${btn('编辑', 'ghost', `data-ed="${esc(p.iccid)}"`)}</div>`, `${p.provider ? esc(p.provider) + ' · ' : ''}${tail(esc(p.iccid))}`)).join('')
				|| `<div class="hl-row"><span class="hl-muted">${d.error ? '没能读出卡里的号码：' + esc(say(d.error)) : '卡里还没有号码'}</span>${d.error ? btn('重新读取', '', 'id="esR"') : ''}</div>`;
			$('#esI', root).innerHTML = kv([['EID', esc(d.eid || '—')], ['剩余空间', d.free == null ? '—' : hl.fmtBytes(d.free)], ['芯片固件', esc(d.firmware || '—')]]) + row('待发通知', d.notices ? btn('现在发送', '', 'id="esN"') : '<span class="hl-muted">没有</span>', `${d.notices ? d.notices + ' 条。' : ''}写卡、切换和删除后要告诉运营商，联网时会自动发`);
			const n = $('#esN', root), r = $('#esR', root);
			if (n) n.onclick = () => hl.run(n, () => api.notify().catch(() => { throw new Error('没有发出去，请确认壳子能上网'); }).finally(reload), '已发送');
			if (r) r.onclick = () => hl.run(r, reload);
		};
		const reload = () => api.load().then(x => { if (x.present) { d = x; paint(); } });
		const end = h => `<div class="hl-row"><span></span><div class="hl-row-control">${h}</div></div>`;
		const open = on => { const b = $('#esNew', root); if ((b.getAttribute('aria-expanded') === 'true') !== on) b.click(); };
		const go = s => { add = { ...add, ...s }; draw(); };
		const reset = () => { open(false); go({ step: 'code', code: '', confirm: '', ask: false }); };
		/* 盯着后台写卡,直到它停下来等确认、写完或出错 */
		const watch = async tick => {
			for (let miss = 0; ;) {
				let j; try { j = await api.progress(); miss = 0; } catch (e) { if (++miss > 20) throw e; await wait(1000); continue; }
				if (!root.isConnected) return new Promise(() => {});
				if (j.state === 'failed') throw new Error(say(j.error || ''));
				if (j.state !== 'running') return j;
				tick?.(j); await wait(700);
			}
		};
		const write = () => {
			go({ step: 'busy' });
			return watch(j => { const m = $('#esAdd .hl-row-label > span', root), p = j.percent || 2; if (add.step === 'busy' && m) { m.textContent = STEP[j.step || 0]; $('#esAdd .hl-meter-bar', root).style.width = p + '%'; $('#esAdd .hl-meter-val', root).textContent = p + '%'; } })
				.then(j => { if (j.state === 'done') { go({ step: 'done', info: j.profile || add.info || {} }); hl.toast('已写进卡里'); } else if (j.state === 'confirm') go({ step: 'info', info: j.profile || {} }); else reset(); return reload(); },
					e => { go({ step: 'code' }); hl.toast('没有写成：' + e.message, 8000); return reload(); });
		};
		const draw = () => {
			const b = $('#esAdd', root), a = add, p = a.info || {}, title = esc(p.profileName || p.serviceProviderName || '新号码');
			b.innerHTML = a.step === 'code' ? row('激活码', hl.inpH(a.code || '', 'LPA:1$…', 'text', 'id="esC" autocomplete="off" spellcheck="false"'), '运营商给的二维码内容，或者一串文字')
					+ row('二维码图片', btn('选择图片', '', 'id="esQ"') + '<input type="file" accept="image/*" id="esF" hidden>', '图片只在浏览器里识别，不会上传')
					+ (a.ask ? row('确认码', hl.inpH(a.confirm || '', '', 'text', 'id="esP" autocomplete="off"'), '运营商另外给你的一串数字') : '') + end(btn('下一步', '', 'id="esGo"'))
				: a.step === 'info' ? kv([['号码', title], ['运营商', esc(p.serviceProviderName || '—')], ['剩余空间', d.free == null ? '—' : hl.fmtBytes(d.free)]]) + end(btn('取消', '', 'id="esX"') + btn('写进卡里', '', 'id="esGo"'))
				: a.step === 'busy' ? row(STEP[0], hl.meter(2), `大约一两分钟，写完之前别拔卡、别断电${a.via === 'computer' ? '，也别关电脑上的命令窗口' : ''}`)
				: row(`${title} 已写进卡里`, btn('先不用', '', 'id="esX"') + btn('现在启用', '', 'id="esGo"'));
			const ok = $('#esGo', b), x = $('#esX', b), c = $('#esC', b), k = $('#esP', b);
			if (x) x.onclick = () => a.step === 'info' ? hl.run(x, () => api.decline().then(() => watch()).catch(() => {}).then(reset)) : reset();
			if (c) {
				const set = v => { add.code = v; if (needsCode(v) && !add.ask) { add.confirm = ''; go({ ask: true }); } };
				c.oninput = () => { add.code = c.value; }; c.onchange = () => set(c.value);
				if (k) k.oninput = () => { add.confirm = k.value; };
				$('#esQ', b).onclick = () => $('#esF', b).click();
				$('#esF', b).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readQR(f).then(t => { c.value = t.trim(); hl.check(c); set(c.value); hl.toast('已识别'); }, () => hl.toast('没认出二维码，换一张清楚的', 4000)); };
				ok.onclick = async () => {
					if (!hl.check(c, null, false, v => /^LPA:1\$[^$\s]+\$[^\s]*$/.test(v) || '激活码应该以 LPA:1$ 开头') || (k && !hl.check(k))) return;
					const via = await hl.run(ok, online); if (!via || !ok.isConnected) return; add.via = via;
					hl.run(ok, () => api.download(c.value.trim(), k ? k.value.trim() : '').then(() => watch()).then(j => j.state === 'confirm' ? go({ step: 'info', info: j.profile || {} }) : write(), e => { if (/确认码/.test(e.message) && !add.ask) go({ ask: true }); throw via === 'computer' && /服务器/.test(e.message) ? new Error('没连上运营商的服务器，请确认电脑自己能上网、激活码没输错') : e; }));
				};
			} else if (a.step === 'info') ok.onclick = () => hl.run(ok, () => api.accept().then(write));
			else if (a.step === 'done') ok.onclick = () => { const q = (d.profiles || []).find(z => z.iccid === p.iccid); reset(); if (q) use(q.iccid); };
		};
		const find = id => d.profiles.find(x => x.iccid === id);
		const use = id => { const p = find(id); return hl.confirm(`换成 ${esc(name(p))}？`, '会断网几秒，然后用新号码重新入网。', '启用', false, () => api.enable(id).then(reload).then(() => { hl.toast('已换成 ' + name(p)); })); };
		const edit = id => {
			const p = find(id);
			hl.dialog({ title: esc(name(p)), ok: '保存', body: card(row('名字', hl.inpH(name(p), p.name || '', 'text', 'id="edN" maxlength="20"')) + [['运营商', p.provider || '—'], ['ICCID', p.iccid]].map(([k, v]) => row(k, `<span class="hl-muted">${esc(v)}</span>`)).join('') + (p.enabled ? row('停用', btn('停用', '', 'id="edOff"'), '停用后卡里没有可用号码，会断网') : row('删除', btn('删除…', 'danger', 'id="edDel"'), '从卡里抹掉，多数运营商不能再下载'))),
				onOpen(dlg, done) {
					const off = $('#edOff', dlg), del = $('#edDel', dlg);
					if (off) off.onclick = () => { done(null); hl.confirm('停用当前号码？', '停用后会断网，要启用另一个号码才能恢复。', '停用', false, () => api.disable(id).then(reload)); };
					if (del) del.onclick = () => { done(null); hl.dialog({ title: `删除 ${esc(name(p))}？`, ok: '删除', danger: true, body: `<p>删除后不能恢复，多数运营商的激活码只能用一次。确定要删，请输入 ICCID 的最后四位：<b>${esc(p.iccid.slice(-4))}</b></p>${hl.inpH('', '最后四位', 'text', 'id="delV" inputmode="numeric" maxlength="4" autocomplete="off"')}`,
						onOk(x) { if ($('#delV', x).value.trim() !== p.iccid.slice(-4)) throw new Error('四位数字不对'); return api.remove(id).then(reload).then(() => { hl.toast('已删除'); }); } }); };
				},
				onOk: dlg => { const n = $('#edN', dlg).value.trim(); return n === name(p) ? true : api.rename(id, n).then(reload); } });
		};
		$('#esL', root).onclick = e => { const b = e.target.closest('[data-on],[data-ed]'); if (b) b.dataset.on ? use(b.dataset.on) : edit(b.dataset.ed); };
		paint(); draw();
		if (job.state === 'confirm') { go({ step: 'info', info: job.profile || {} }); open(true); }
		else if (job.state === 'running') { open(true); write(); }
	}
});
