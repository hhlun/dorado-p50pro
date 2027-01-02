'use strict';
'require udx';
'require hl';
'require hl.cell as cell';

const { card, row, kv, section, advanced, reveal, btn, state, badge, esc, $, $$, live } = hl;
const TILES = [['RSRP', 'dBm', 'rsrp', '信号强度'], ['RSRQ', 'dB', 'rsrq', '信号质量'], ['SINR', 'dB', 'sinr', '信噪比']];
const sigTiles = () => `<div class="sig-grid">${TILES.map(([k, u, id, d]) => card(`<div class="sig-top"><span>${k} · ${d}</span><span class="bars" data-bars="${id}">${'<i></i>'.repeat(5)}</span></div>
	<div class="sig-val"><span data-sig="${id}">—</span><span class="sig-unit">${u}</span></div>
	<div class="hl-meter"><div class="hl-meter-track"><div class="hl-meter-bar" data-sigbar="${id}" style="width:0"></div></div><span class="hl-meter-val" data-sigq="${id}"></span></div>`, 'sig-tile')).join('')}</div>`;
const APN_PDP = [['IPV4V6', 'IPv4v6'], ['IP', 'IPv4'], ['IPV6', 'IPv6']], APN_AUTH = [['none', '无'], ['pap', 'PAP'], ['chap', 'CHAP']];
const speed = k => k == null ? '—' : +(k / 1000).toFixed(1);
/* 控件只记「页面打开时的值」,写入由 apply 统一按顺序下发 */
const v = x => ({ get: () => x, set: () => {} });

return hl.page({
	load: () => Promise.all([cell.status().catch(e => ({ available: false, _error: e.message })), L.resolveDefault(udx.getAPN(), {})]),
	html(pg, [c, apn]) {
		this.c = c; const ph = c.physical_sim || {}, slots = (ph.slots || []).filter(s => s.switch_supported || s.slot === ph.slot), act = slots.find(s => s.slot === ph.slot), p = c.profile || {}, au = c.auth || {}, man = c.apn_mode === 'manual', tpl = apn.templates || [];
		this.slotOK = !!act?.switch_supported; const off = c.available === false ? 'disabled' : '';
		return `<div class="pg-section">${card(`<div class="hero"><div class="hero-main"><div class="hero-op" id="cOp">—</div><div class="hero-sub" id="cSub">正在读取…</div></div><div class="hl-row-flex" id="cTags"></div></div>`)}</div>`
			+ section('信号', sigTiles(), btn('刷新', '', 'id="sigRe"'))
			+ section('网络控制', card(
				row('移动数据', pg.sw(v(c.automatic_connect ? '1' : '0'), { attr: `id="fData" ${off}` })) +
				row('飞行模式', pg.sw(v(c.radio_enabled === false ? '1' : '0'), { attr: `id="fAir" ${off}` }), '关闭射频，USB 网络仍然可用') +
				row('数据漫游', pg.sw(v(c.roaming_allowed ? '1' : '0'), { attr: `id="fRoam" ${off}` })) +
				row('SIM 卡槽', pg.sel(v(ph.slot == null ? '' : String(ph.slot)), slots.length ? slots.map(s => [String(s.slot), 'SIM ' + (s.slot + 1)]) : [['', '—']], { attr: `id="fSlot" ${this.slotOK ? off : 'disabled'}` })) +
				row('网络模式', pg.sel(v(cell.modeOf(c)), [['all', '5G / 4G / 3G / 2G 自动'], ['auto', '5G / 4G 自动(SA + NSA)'], ['sa', '仅 5G SA'], ['nsa', '5G NSA'], ['lte', '仅 4G LTE']], { attr: `id="fMode" ${off}` }))))
			+ section('APN', card(
				row('手动设置 APN', pg.sw(v(man ? '1' : '0'), { attr: `data-reveal="apn-man" id="fMan" ${off}` }), '关闭时自动使用 SIM 卡运营商的 APN，一般不用改') +
				reveal('apn-man', man,
					row('已保存的模板', hl.selH([['0', tpl.length ? '选择模板' : '还没有模板'], ...tpl.map(t => [String(t.id), `${t.name} — ${t.apn}`])], '0', 'id="tplSel"'), '选中后填进下面，点「应用」生效') +
					row('运营商预设', btn('读取 SIM 卡运营商 APN', 'outline', 'id="prov"'), '按 SIM 卡列出运营商的常用 APN') + '<div id="provBox"></div>' +
					row('APN', pg.inp(v(p.apn || ''), { attr: 'id="aApn"' })) + row('PDP 类型', pg.sel(v(p.pdp_type || 'IPV4V6'), APN_PDP, { attr: 'id="aPdp"' })) + row('认证方式', pg.sel(v(au.auth_method || 'none'), APN_AUTH, { attr: 'id="aAuth"' })) +
					row('用户名', pg.inp(v(au.username || ''), { attr: 'id="aUser" autocomplete="off"' })) + row('密码', pg.inp(v(''), { input: 'password', ph: au.password_set ? '不改就留空' : '', attr: 'id="aPass" autocomplete="new-password"' })) +
					row('模板', `<div class="ctl-group">${btn('另存为模板', 'outline', 'id="tplSave"')}${btn('删除模板', 'danger', 'id="tplDel" disabled')}</div>`))))
			+ advanced('adv-cell', '基带详情、QoS 速率、重启基带', card('<div id="cDetail"></div>' + row('重启基带', btn('重启基带', 'danger', 'disabled'), '当前版本暂不支持基带复位')));
	},
	/* 直接下发给基带,不经过 UCI。顺序和原页面一样;没变的项不发 */
	apply: { text: '应用', async fn(pg) {
		const r = pg.root, val = id => hl.ctlVal($('#' + id, r)), moved = id => { const e = $('#' + id, r); return pg.dirty.has(e.dataset.b); };
		const c = await cell.status(), data = val('fData') === '1', air = val('fAir') === '1', roam = val('fRoam') === '1', slot = Number(val('fSlot')), man = val('fMan') === '1', want = cell.MODES[val('fMode')];
		const apnMoved = ['fMan', 'aApn', 'aPdp', 'aAuth', 'aUser', 'aPass'].some(moved); if (man && apnMoved && !hl.check($('#aApn', r), null, false)) return;
		const steps = [], netMoved = ['fData', 'fAir', 'fRoam', 'fSlot', 'fMode'].some(moved);
		if (moved('fData') || moved('fRoam')) steps.push(['数据与漫游', 'policy', { automatic_connect: data, roaming: roam }]);
		if (moved('fAir')) steps.push([air ? '关闭射频' : '打开射频', 'radio', { enabled: !air }]);
		if (moved('fSlot') && this.slotOK && c.physical_sim?.slot !== slot) steps.push(['切换 SIM 卡槽', 'physical_slot', { slot }]);
		if (moved('fMode') && (c.mode !== want[0] || c.nr_capability?.mode !== want[1])) steps.push(['网络模式', 'network_configure', { mode: want[0], nr_capability: want[1] }]);
		if (apnMoved) steps.push(man ? ['APN', 'apn', { apn: val('aApn').trim(), pdp_type: val('aPdp'), cid: 1, username: val('aUser').trim(), password: val('aPass') || null, auth_method: val('aAuth') }] : ['APN 自动', 'apn_select', { mode: 'auto', template_id: 0 }]);
		if (netMoved) steps.push(data && !air ? ['连接', 'connect', { automatic: false }] : ['断开', 'disconnect', {}]);
		let i = 0; const cap = $('#sbApply');
		for (const [name, op, args] of steps) { cap.innerHTML = `<span class="spin"></span>${++i}/${steps.length} ${name}`; let res;
			try { res = await udx.execute(op, args); } catch (e) {
				/* 没卡/没信号时"连接"连不上是正常情况:设置已经下发,原因照实显示 */
				await pg.reload(); throw new Error(`${name}:${e.message}${i > 1 ? '。前面的设置已经生效' : ''}`); }
			if (res?.waiting_for && op === 'connect') hl.toast('设置已应用，正在等待:' + (cell.STATES['waiting_' + res.waiting_for] || res.waiting_for).replace(/^等待/, ''), 5000); }
		await pg.reload(); if ($('#toast').dataset.show !== 'true') hl.toast('设置已应用');
	} },
	bind(root, [c0, apn], pg) {
		const set = (id, h) => { const e = $('#' + id, root); if (e && e._h !== h) { e._h = h; e.innerHTML = h; } };
		const paint = c => {
			const i = cell.info(c), m = cell.metrics(c), x = i.cell || {}, q = c.qos || {}, op = c.operator || {};
			set('cOp', esc(i.operator ? i.operator + (op.plmn && i.operator !== op.plmn ? ` (${op.plmn})` : '') : i.sim === 'READY' ? '未注册网络' : '没有可用的 SIM 卡'));
			set('cSub', esc([i.tech, i.band, i.bw ? i.bw + ' MHz' : '', i.simName, 'SIM ' + i.simText, i.sim === 'READY' ? i.regText : '', i.connected ? '' : i.reason, '更新于 ' + new Date().toTimeString().slice(0, 8)].filter((t, k, l) => t && l.indexOf(t) === k).join(' · ')));
			set('cTags', (i.connected ? state('已连接') : i.wanted ? (i.waiting && i.sim === 'READY' ? state('连接中', 'pending') : state('未连接', 'err')) : state('已关闭', 'off')));
			TILES.forEach(([, , k]) => { const s = m[k]; $(`[data-sig="${k}"]`, root).textContent = cell.neg(s.v); const b = $(`[data-sigbar="${k}"]`, root); b.style.width = (s.pct || 0) + '%'; b.dataset.level = s.pct != null && s.pct < 30 ? 'high' : ''; $(`[data-sigq="${k}"]`, root).textContent = s.word; $$(`[data-bars="${k}"] i`, root).forEach((e, n) => e.classList.toggle('on', n < s.bars)); });
			const t = y => esc(udx.value(y)), err = [c.last_error, c.sim_error, c.mode_error && '网络模式没设置成功，已按原模式找网：' + c.mode_error].filter(Boolean).map(String);
			set('cDetail', kv([['ARFCN', t(x.arfcn)], ['PCI', t(x.pci)], ['TAC', t(x.tac)], ['Cell ID', t(x.cell_id)], ['带宽', x.bandwidth_mhz ? x.bandwidth_mhz + ' MHz' : '—'], ['注册状态', esc(i.regText)], ['射频', c.cfun === 1 ? '开' : [0, 4].includes(c.cfun) ? '关' : '—'],
				['IPv4', t(c.data_session?.ipv4)], ['IMSI', t(c.imsi)], ['ICCID', t(c.iccid)],
				['AMBR 下行 / 上行', `${speed(q.ambr_downlink_kbps)} / ${speed(q.ambr_uplink_kbps)} Mbit/s`], ['GBR 下行 / 上行', `${speed(q.gbr_downlink_kbps)} / ${speed(q.gbr_uplink_kbps)} Mbit/s`], ['MBR 下行 / 上行', `${speed(q.mbr_downlink_kbps)} / ${speed(q.mbr_uplink_kbps)} Mbit/s`],
				['最近错误', err.length ? esc(err.join('；')) : '无']]));
		};
		paint(c0); const load = pg.poll(() => cell.status().then(paint), 10);
		$('#sigRe', root).onclick = e => hl.run(e.currentTarget, async () => { for (const op of ['modem_info', 'radio_options', 'cells_refresh']) await udx.execute(op, {}); await load(); }, '已刷新');
		/* APN 模板与运营商预设:填进输入框,由「应用」下发 */
		const put = o => { const f = { aApn: o.apn, aPdp: o.pdp_type || 'IPV4V6', aAuth: o.auth_method || 'none', aUser: o.username || '', aPass: o.password || '' }; Object.entries(f).forEach(([id, x]) => { const e = $('#' + id, root); e.value = x; e.dispatchEvent(new Event('input')); }); };
		let list = apn.templates || []; const sel = $('#tplSel', root), del = $('#tplDel', root);
		sel.onchange = () => { del.disabled = sel.value === '0'; const t = list.find(x => String(x.id) === sel.value); if (t) put(t); };
		const refresh = r => { list = r.apn?.templates || list; const s = r.saved_id != null ? String(r.saved_id) : '0'; sel.innerHTML = [['0', list.length ? '选择模板' : '还没有模板'], ...list.map(t => [String(t.id), `${t.name} — ${t.apn}`])].map(([a, b]) => `<option value="${esc(a)}" ${a === s ? 'selected' : ''}>${esc(b)}</option>`).join(''); del.disabled = sel.value === '0'; };
		const f = id => $('#' + id, root).value.trim();
		$('#tplSave', root).onclick = () => { if (!hl.check($('#aApn', root), null, false)) return; hl.dialog({ title: '另存为模板', ok: '保存', body: `<div class="hl-card">${row('模板名称', hl.inpH(f('aApn'), '', 'text', 'data-n'))}</div>`,
			onOk: async d => { const name = $('[data-n]', d).value.trim(); if (!name) throw new Error('给模板起个名字'); refresh(await udx.execute('apn_template_save', { id: 0, name, apn: f('aApn'), pdp_type: f('aPdp'), username: f('aUser'), password: $('#aPass', root).value, auth_method: f('aAuth') })); hl.toast('已保存模板'); } }); };
		del.onclick = () => { const t = list.find(x => String(x.id) === sel.value); if (t) hl.confirm('删除模板?', `「${esc(t.name)}」会被删除，不影响现在的连接。`, '删除', true, async () => { refresh(await udx.execute('apn_template_delete', { id: t.id })); hl.toast('已删除模板'); }); };
		$('#prov', root).onclick = e => hl.run(e.currentTarget, async () => { const r = await udx.execute('operator_catalog', {}), l = r.home_candidates || [], box = $('#provBox', root);
			box.innerHTML = l.length ? l.map((x, i) => row(esc(x.name || x.plmn), btn('填入', '', `data-prov="${i}"`), esc(`${x.plmn} · ${x.apn}`))).join('') : row('<span class="hl-muted">没有找到这张 SIM 卡对应的运营商预设</span>', '');
			$$('[data-prov]', box).forEach(b => b.onclick = () => { put(l[b.dataset.prov]); hl.toast('已填入，点「应用」生效'); }); });
	}
});
