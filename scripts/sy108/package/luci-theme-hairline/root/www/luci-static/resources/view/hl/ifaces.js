'use strict';
'require rpc';
'require uci';
'require fs';
'require hl';
'require hl.cell as cell';

/* 卡片按真机的接口列表生成,不写死。编辑、添加、删除直接用 LuCI 原来的弹窗 */
const { row, kv, state, btn, advanced, note, IC, esc, $, $$ } = hl;
const dump = rpc.declare({ object: 'network.interface', method: 'dump', expect: { interface: [] } });
const devices = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
const CORE = ['usbmgmt', 'wan', 'wan6'], TEXT = { ok: '已连接', pending: '连接中', off: '已停用', err: '未连接' };
const PROTO = { static: '静态地址', dhcp: 'DHCP 客户端', dhcpv6: 'DHCPv6 客户端', none: '未配置协议', pppoe: 'PPPoE', wireguard: 'WireGuard' };
const KIND = { usbmgmt: ['usb', 'USB · 静态地址'], wan: ['cell', '蜂窝 IPv4'], wan6: ['cell', '蜂窝 IPv6'] };
const ERR = { NO_DEVICE: '网络设备还没有准备好', DEVICE_CLAIM_FAILED: '网络设备被占用', NO_CARRIER: '没有检测到连接' };

function view(i, all, dev, c) {
	const n = i.interface, wan = all.find(x => x.interface === 'wan'), cfgDev = String(uci.get('network', n, 'device') || ''), dn = i.l3_device || i.device || (cfgDev[0] === '@' ? wan?.l3_device || uci.get('network', 'wan', 'device') : cfgDev) || '—', st = dev[dn]?.stats, v = { n, dev: dn };
	const ci = n === 'wan' && c.available ? cell.info(c) : null, why = ci ? ci.reason : '';
	v.st = i.up ? 'ok' : i.autostart === false ? 'off' : i.pending && !(ci && (c.sim?.state !== 'READY' || ci.roamOff)) ? 'pending' : 'err';
	v.reason = v.st !== 'err' ? '' : cfgDev[0] === '@' && !all.find(x => x.interface === cfgDev.slice(1))?.up ? `${cfgDev.slice(1)} 连上后会自动连接` : why || (i.errors || []).map(e => ERR[e.code] || e.code).join('，') || '没有连上';
	const a4 = (i['ipv4-address'] || []).map(a => `${a.address}/${a.mask}`), a6 = [...(i['ipv6-address'] || []), ...(i['ipv6-prefix-assignment'] || []).filter(p => p['local-address']).map(p => ({ address: p['local-address'].address, mask: p.mask }))].map(a => `${a.address}/${a.mask}`);
	const gw = (i.route || []).find(r => ['0.0.0.0', '::'].includes(r.target) && r.mask === 0)?.nexthop, vol = b => hl.fmtVol(b || 0).join(' ');
	const rows = [['设备', esc(dn)]]; if (n !== 'wan6') rows.push(['IPv4', a4.map(esc).join('<br>') || '—']); if (n !== 'wan') rows.push(['IPv6', a6.map(esc).join('<br>') || '—']);
	rows.push(['收发', i.up && st ? `↓ ${vol(st.rx_bytes)}&ensp;↑ ${vol(st.tx_bytes)}` : '—']); rows.push(['运行', i.up ? hl.fmtDur(i.uptime) : '—']); /* wan / wan6 只留一行地址,设备、运行、其余地址在「编辑」里看 */
	if (n === 'wan' || n === 'wan6') { v.one = true; v.gw = gw; v.rows = [n === 'wan' ? ['IPv4', esc(a4[0] || '—')] : ['IPv6', esc(a6[0] || '—')]]; }
	else v.rows = rows;
	v.proto = i.proto; return v;
}
const card = f => { const [ic, pt] = KIND[f.n] || ['lan', PROTO[f.proto] || f.proto], ed = btn('编辑', '', 'data-if="edit"'), del = CORE.includes(f.n) ? '' : btn('删除', 'danger-text', 'data-if="del"');
	const acts = (f.st === 'off' ? '' : btn('停止', 'danger', 'data-if="down"')) + del + '<span class="iface-gap"></span>' + ed + btn(f.st === 'off' ? '启动' : f.st === 'err' ? '重新连接' : '重启', 'primary', 'data-if="up"' + (f.st === 'pending' ? ' disabled' : ''));
    return `<div class="hl-card iface-card ${f.st === 'off' ? 'hl-faded' : ''}" data-iface="${esc(f.n)}"><div class="iface-head"><div class="iface-name"><span class="iface-ic">${IC[ic]}</span><span>${esc(f.n)}<br><small class="hl-muted">${esc(pt)}</small></span></div>${state(TEXT[f.st], f.st === 'ok' ? '' : f.st)}</div>${f.reason ? `<div class="iface-reason">${esc(f.reason)}</div>` : ''}${f.one && f.reason ? '' : kv(f.st === 'ok' || f.one ? f.rows : f.rows.filter(x => x[1] !== '—'))}<div class="iface-foot hl-keep">${acts}</div></div>`; };

return hl.page({
	configs: ['network'],
	load: () => Promise.all([L.resolveDefault(dump(), []), L.resolveDefault(devices(), {}), L.resolveDefault(cell.status(), {})]),
	html: () => `<div class="iface-grid" id="ifs" style="margin-top:var(--sp-10)"></div><div class="hl-actions" style="margin-top:var(--sp-5)">${btn('添加接口…', 'outline', 'id="ifAdd"')}</div>`
		+ note('IPv6 默认开启，不单独设开关。用不到的话停止 wan6 就行；「停止」只管到下次重启，想一直不连，就在「编辑」里关掉开机自动启动。')
		+ advanced('adv-if', '网络设备、IPv6 ULA 前缀、数据包引导', '<div id="ifNative" class="only-dev"></div>'),
	bind(root, data, pg) {
		const grid = $('#ifs', root), paint = ([all, dev, c]) => { const l = all.filter(i => i.interface !== 'loopback'), rank = n => (CORE.indexOf(n) + 1) || 9; l.sort((a, b) => rank(a.interface) - rank(b.interface));
			const ids = l.map(i => i.interface).join(); if (grid._ids !== ids) { grid._ids = ids; grid.classList.toggle('iface-trio', ids.startsWith(CORE.join())); grid.innerHTML = l.map(i => `<div data-slot="${esc(i.interface)}"></div>`).join(''); }
			grid._gw = {}; l.forEach(i => { const v = view(i, all, dev, c), h = card(v); grid._gw[v.n] = v.gw; const s = $$('[data-slot]', grid).find(x => x.dataset.slot === i.interface); if (s._h !== h && !s.querySelector('.spin')) { s._h = h; s.innerHTML = h; } }); };
		paint(data); const load = pg.poll(() => this.load().then(paint), 3);
		/* 原页面在后台载入,供编辑弹窗和「设备/全局选项」使用 */
		const native = hl.embed($('#ifNative', root), 'network/interfaces', (m, w) => { $('.cbi-tabmenu > li[data-tab="device"] > a', w)?.click(); }).then(m => { if (!m) throw new Error('接口编辑功能没能载入，请刷新页面'); return m.children.find(s => s.sectiontype === 'interface'); }); native.catch(() => {});
		$('#ifAdd', root).onclick = e => hl.run(e.currentTarget, async () => { (await native).handleAdd(); });
		grid.addEventListener('click', async e => { const b = e.target.closest('[data-if]'); if (!b || b.disabled) return; const n = b.closest('[data-iface]').dataset.iface, act = b.dataset.if;
			if (act === 'edit') return hl.run(b, async () => { await (await native).renderMoreOptionsModal(n); const g = grid._gw?.[n], s = document.getElementById(`${n}-ifc-status`); if (g && s) s.insertAdjacentHTML('afterend', `<p class="hl-muted">网关：${esc(g)}</p>`); });
			if (act === 'del') return hl.confirm(`删除接口 ${esc(n)}?`, '点「应用」之后才会真正删除。', '删除', true, async () => { await (await native).handleRemove(n); });
			const exec = async () => { const r = await fs.exec(act === 'up' ? '/sbin/ifup' : '/sbin/ifdown', [n]); if (r.code) throw new Error(r.stderr || '执行失败'); await new Promise(f => setTimeout(f, 800)); };
			if (n === 'usbmgmt') return hl.confirm(act === 'up' ? '重启 USB 网络?' : '停止 USB 网络?', act === 'up' ? '这个网页会断开几秒，然后自己恢复。' : '停止后这台电脑就连不上设备了，要给设备断电重启才能恢复。', act === 'up' ? '重启' : '停止', true, () => exec().catch(x => { if (!/XHR|request|timed?/i.test(x.message)) throw x; }));
			await hl.run(b, exec, act === 'up' ? `${n} 正在连接` : `${n} 已停止`); load(); });
	}
});
