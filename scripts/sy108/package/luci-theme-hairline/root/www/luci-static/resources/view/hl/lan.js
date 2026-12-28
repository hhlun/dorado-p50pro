'use strict';
'require uci';
'require rpc';
'require form';
'require hl';
'require hl.hosts as hosts';
'require tools.widgets as widgets';

/* USB 口就是这台设备的「局域网」:network.usbmgmt + dhcp.usbmgmt */
const { card, row, section, advanced, reveal, tabs, table, btn, badge, state, note, more, esc, $ } = hl;
const dump = rpc.declare({ object: 'network.interface', method: 'dump', expect: { interface: [] } });
const D = 'dhcp.usbmgmt.', Q = 'dhcp.@dnsmasq[0].';
const MODE = (a, b, c, d) => [['', [['server', '服务器模式', a], ['relay', '中继模式', b], ['hybrid', '混合模式', c], ['disabled', '已禁用', d]]]];
const ipCheck = n => v => !/^(\d{1,3}\.){3}\d{1,3}$/.test(v) || v.split('.').some(x => +x > 255) ? '填 IPv4 地址，如 192.168.66.20' : n(v);

return hl.page({
	configs: ['network', 'dhcp', 'firewall'],
	load: () => Promise.all([hosts.list(), L.resolveDefault(dump(), [])]),
	html(pg, [, ifs]) {
		const v4on = { get: () => hl.truthy(uci.get('dhcp', 'usbmgmt', 'ignore')) || (uci.get('dhcp', 'usbmgmt', 'dhcpv4') || 'disabled') === 'disabled' ? '0' : '1',
			/* 只停 IPv4 分配:用 dhcpv4,不用 ignore(那个会把整个接口的服务一起停掉) */
			set: v => { uci.set('dhcp', 'usbmgmt', 'dhcpv4', v === '1' ? 'server' : 'disabled'); if (v === '1' && hl.truthy(uci.get('dhcp', 'usbmgmt', 'ignore'))) uci.set('dhcp', 'usbmgmt', 'ignore', '0'); } };
		const addr = { get: () => hosts.net().ip, set: v => { const raw = String(L.toArray(uci.get('network', 'usbmgmt', 'ipaddr'))[0] || ''); uci.set('network', 'usbmgmt', 'ipaddr', raw.includes('/') ? v + '/' + raw.split('/')[1] : v); } };
		const usb = ifs.find(i => i.interface === 'usbmgmt') || {}, w4 = ifs.find(i => i.interface === 'wan') || {}, w6 = ifs.find(i => i.interface === 'wan6') || {}, pub = (usb['ipv6-prefix-assignment'] || []).filter(p => !/^f[cd]/i.test(p.address))[0];
		return section('已连接的设备', card('<div id="devs"></div>', 'dhcp-dev'), btn('添加固定地址…', 'outline', 'id="addHost"'))
			+ note('固定地址的设备每次都拿到同一个 IP，适合 NAS、打印机这类要被别人访问的设备。')
			+ section('地址分配', card(
				row('本机地址', pg.inp(addr, { required: true, check: ipCheck(v => +v.split('.')[3] > 0 && +v.split('.')[3] < 255 || '最后一段要在 1 到 254 之间'), attr: 'id="lanIp" inputmode="decimal"' }), '这台设备在 USB 网络里的地址，也就是电脑的网关和打开这个网页的地址') +
				row('DHCP 服务', pg.sw(v4on, { attr: 'data-reveal="dhcp-on"' }), '给通过 USB 连上来的电脑自动分配 IPv4 地址') +
				reveal('dhcp-on', v4on.get() === '1',
					row('地址范围', `<div class="ctl-group pool">从 ${pg.inp(D + 'start', { def: '100', input: 'number', type: 'range(1,65534)', required: true, attr: 'id="pStart" min="1"' })} 起，共 ${pg.inp(D + 'limit', { def: '150', input: 'number', type: 'range(1,65534)', required: true, attr: 'id="pLimit" min="1"' })} 个</div>`, '<span id="poolRange"></span>') +
					row('租期', pg.sel(D + 'leasetime', [['30m', '30 分钟'], ['1h', '1 小时'], ['6h', '6 小时'], ['12h', '12 小时'], ['24h', '1 天']], { def: '12h' }), '到期前设备会自己续租，一般不用改'))))
			+ section('IPv6', card(
				row('IPv6 前缀', pub ? `<span class="nw">${esc(pub.address)}/${pub.mask}</span>` : w6.up ? state('运营商未下发前缀', 'err') : state(w4.up ? 'IPv6 未连接' : '蜂窝网络未连接', 'off'), '拿到前缀后，电脑会自动获得公网 IPv6 地址') +
				row('分配方式', '<span class="hl-muted">自动(SLAAC + DHCPv6)</span>', '把蜂窝网络的 /64 延伸到 USB 口，不需要设置')))
			+ advanced('adv-dhcp', 'IPv6 分配细节、服务行为、路由通告、PXE 等', tabs([
				['IPv6', card(
					row('路由通告(RA)', pg.dd(D + 'ra', '路由通告', MODE('本设备向电脑发路由通告', '把上游的路由通告转发下来', '能当服务器就当，否则中继', '电脑不会得到 IPv6 地址'), { def: 'disabled' }), '本设备向电脑发路由通告') +
					row('DHCPv6 服务', pg.dd(D + 'dhcpv6', 'DHCPv6', MODE('向电脑分配 IPv6 地址', '把请求转发给上游', '能当服务器就当，否则中继', '电脑只靠 SLAAC 自己生成地址'), { def: 'disabled' }), '向电脑分配 IPv6 地址') +
					row('NDP 代理', pg.sel(D + 'ndp', [['disabled', '已禁用'], ['relay', '中继模式'], ['hybrid', '混合模式']], { def: 'disabled' })) +
					row('IPv6 分配长度', pg.sel('network.usbmgmt.ip6assign', ['64', '60', '56']), '从蜂窝前缀里分给 USB 口的长度')) + note('重新刷入固件后，这一页的设置会恢复成默认值。')],
				['服务行为', card(
					row('权威模式', pg.sw(Q + 'authoritative'), '这是网里唯一的 DHCP 服务器，可以更快响应') +
					row('动态分配', pg.sw(D + 'dynamicdhcp', { def: '1' }), '关闭后只给有固定地址的设备分配') +
					row('强制', pg.sw(D + 'force'), '即使检测到别的 DHCP 服务器也继续提供') +
					row('按顺序分配 IP', pg.sw(Q + 'sequential_ip')) +
					row('最大租约数', pg.inp(Q + 'dhcpleasemax', { input: 'number', type: 'uinteger', ph: '不限' })) +
					hl.rowStack('DHCP 选项', pg.list(D + 'dhcp_option', { ph: '例如 6,223.5.5.5', check: v => /^[\w:.-]+,.+/.test(v) || '格式是「编号,内容」', add: '添加选项' }), '直接下发给电脑的原始选项'))],
				['路由通告参数', card(
					row('SLAAC', pg.sw(D + 'ra_slaac', { def: '1' }), '允许电脑自己生成 IPv6 地址') +
					row('默认路由', pg.sel(D + 'ra_default', [['', '自动'], ['1', '有公网前缀时'], ['2', '总是']])) +
					row('路由优先级', pg.sel(D + 'ra_preference', [['low', '低'], ['medium', '中'], ['high', '高']], { def: 'medium' })) +
					row('RA MTU', pg.inp(D + 'ra_mtu', { input: 'number', type: 'range(1280,65535)', ph: '跟随接口' })) +
					row('最大通告间隔', pg.inp(D + 'ra_maxinterval', { input: 'number', type: 'range(4,1800)', ph: '600 秒' })) +
					row('前缀首选期限', pg.inp(D + 'max_preferred_lifetime', { ph: '45m', check: v => /^\d+[smhdw]?$/.test(v) || '写成 45m、12h 这样' })))],
				['设备与端口', card(
					row('只绑定指定接口', pg.sw(Q + 'nonwildcard', { def: '1' }), '跟踪接口变化，不占用所有地址') +
					row('监听接口', pg.inp(Q + 'interface', { multi: true, ph: '全部' }), '多个用空格隔开') +
					row('排除接口', pg.inp(Q + 'notinterface', { multi: true, ph: '无', check: v => !/\busbmgmt\b/.test(v) || 'usbmgmt 是电脑用的接口，排除后电脑拿不到地址' })))],
				['PXE / TFTP', card(
					row('TFTP 服务', pg.sw(Q + 'enable_tftp'), '给网络启动的设备提供文件') +
					row('TFTP 根目录', pg.inp(Q + 'tftp_root', { ph: '/srv/tftp', check: v => v[0] === '/' || '填绝对路径' })) +
					row('网络启动镜像', pg.inp(Q + 'dhcp_boot', { ph: 'pxelinux.0' })))],
				['中继', '', { lazy: p => hl.mapInto(p, this.relay()) }],
				['标签', '', { lazy: p => hl.mapInto(p, this.tags()) }],
				['日志与文件', card(
					row('详细 DHCP 日志', pg.sw(Q + 'logdhcp')) +
					row('不记 DHCP 日志', pg.sw(Q + 'quietdhcp')) +
					row('读取 /etc/ethers', pg.sw(Q + 'readethers')) +
					row('租约文件', pg.inp(Q + 'leasefile', { required: true, check: v => v[0] === '/' || '填绝对路径' })))]
			]) + `<div class="hl-actions" style="margin-top:var(--sp-4)">${more('network/dhcp', '全部 DHCP 选项(原版页面)')}</div>`);
	},
	relay() {
		const m = new form.Map('dhcp'), s = m.section(form.TableSection, 'relay'); s.addremove = s.anonymous = true; let o;
		o = s.option(widgets.IPSelect, 'local_addr', '从这个本机地址'); o.rmempty = false;
		o = s.option(form.Value, 'server_addr', '转到服务器'); o.rmempty = false; o.datatype = 'ipaddr("nomask")';
		o = s.option(widgets.NetworkSelect, 'interface', '只接受这个接口的回复'); o.optional = true; return m;
	},
	tags() {
		const m = new form.Map('dhcp', null, '按 MAC、厂商类(VC)、用户类(UC)给设备打标签，再按标签下发不同选项。');
		const sec = (type, title, key, label) => { const s = m.section(form.TableSection, type, title); s.addremove = true; s.anonymous = type !== 'tag'; let o;
			if (key) { o = s.option(form.Value, key, label); o.rmempty = false; o = s.option(form.Value, 'networkid', '打上标签'); o.rmempty = false; } else { s.placeholder = '标签名'; o = s.option(form.DynamicList, 'dhcp_option', '下发选项'); o.placeholder = '3,192.168.66.1'; }
			s.option(form.Flag, 'force', '强制下发'); };
		sec('tag', '标签与选项'); sec('match', '按客户端选项匹配', 'match', '选项(如 61,...)'); sec('vendorclass', '按厂商类匹配', 'vendorclass', '厂商类'); sec('userclass', '按用户类匹配', 'userclass', '用户类'); return m;
	},
	async beforeSave(pg) {
		const el = $('#lanIp', pg.root); if (!pg.dirty.has(el.dataset.b)) return true;
		const to = el.value.trim(), n = hosts.net(), out = uci.sections('dhcp', 'host').filter(h => /^\d/.test(h.ip || '') && Math.floor(hosts.num(h.ip) / n.size) !== Math.floor(hosts.num(to) / n.size)).length;
		return !!(await hl.confirm('更改本机地址?', `应用后请在 90 秒内用 <b>http://${esc(to)}/</b> 打开并登录，否则设备会自动改回 ${esc(n.ip)}。电脑可能要拔插一次 USB 才会拿到新地址。${out ? `<br>有 ${out} 条固定地址不在新网段里，需要另外改。` : ''}`, '继续'));
	},
	saved(pg) { this.track.reset(); this.paint(); },
	bind(root, [list], pg) {
		this.track = pg.track('dhcp', 'host'); const box = $('#devs', root); let devs = list;
		const st = d => d.off ? state('离线', 'off') : `<span class="hl-muted">${d.lease ? d.expires === false ? '永久' : d.expires > 0 ? '剩余 ' + hl.fmtDur(d.expires).replace(/ \d+s$/, '') : '在线' : '在线 · 手动设置的地址'}</span>`;
		this.paint = () => {
			const hs = uci.sections('dhcp', 'host'), used = new Set();
			const rows = devs.map(d => { const h = hs.find(x => hosts.macs(x).includes(d.mac)); if (h) used.add(h['.name']); return { ...d, h, name: h?.name || d.name }; })
				.concat(hs.filter(h => !used.has(h['.name'])).map(h => ({ h, name: h.name, ip: h.ip, mac: hosts.macs(h).join(' '), off: true })));
			const html = rows.length ? table(['设备', 'IPv4 地址', 'MAC 地址', '租约', ''], rows.map((d, i) => [`${esc(d.name || '未知设备')}${d.h ? ' ' + badge('固定') : ''}`, esc(d.ip || '—') + (d.h?.ip && d.h.ip !== d.ip ? `<br><small>续租后换成 ${esc(d.h.ip)}</small>` : ''), esc(d.mac || '—'), st(d), btn(d.h ? '编辑…' : '固定地址', 'ghost', `data-i="${i}"`)])) : '<div class="hl-row"><span class="hl-muted">还没有设备连上来</span></div>';
			if (box._h !== html) { box._h = html; box.innerHTML = html; box._rows = rows; }
		};
		this.paint(); pg.poll(async () => { devs = await hosts.list(); this.paint(); }, 10);
		const edit = d => { const h = d.h, sid = h?.['.name'];
			hl.dialog({ title: h ? '编辑固定地址' : '固定地址', ok: '确定', body: `<div class="hl-card">${row('名称', hl.inpH(d.name, '可不填', 'text', 'data-n'))}${row('MAC 地址', hl.inpH(d.mac, 'AA:BB:CC:DD:EE:FF', 'text', 'data-m'))}${row('IPv4 地址', hl.inpH(h?.ip || d.ip, '192.168.66.20', 'text', 'data-ip'))}</div>${h ? `<p>${btn('不再固定', 'danger', 'data-del')}</p>` : ''}`,
				onOpen: (dl, done) => { const x = $('[data-del]', dl); if (x) x.onclick = () => { uci.remove('dhcp', sid); this.track(); this.paint(); done(true); }; },
				onOk: dl => { const f = k => $(`[data-${k}]`, dl), n = hosts.net(), others = uci.sections('dhcp', 'host').filter(x => x['.name'] !== sid);
					const ok = [hl.check(f('n'), 'hostname', true), hl.check(f('m'), null, false, v => { const l = v.toUpperCase().split(/\s+/); return l.every(m => /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m)) ? !others.some(o => hosts.macs(o).some(m => l.includes(m))) || '这个 MAC 已经有固定地址了' : 'MAC 地址格式不对'; }),
						hl.check(f('ip'), null, false, ipCheck(v => v === n.ip ? '这是本机自己的地址' : !hosts.inNet(v, n) ? `要在 ${hosts.ipOf(n.base + 1)} – ${hosts.ipOf(n.base + n.size - 2)} 之内` : !others.some(o => o.ip === v) || '这个地址已经固定给别的设备'))];
					if (!ok.every(Boolean)) return false; const id = sid || uci.add('dhcp', 'host'), name = f('n').value.trim();
					name ? uci.set('dhcp', id, 'name', name) : uci.unset('dhcp', id, 'name'); uci.set('dhcp', id, 'mac', f('m').value.trim().toUpperCase().split(/\s+/)); uci.set('dhcp', id, 'ip', f('ip').value.trim()); this.track(); this.paint(); } }); };
		box.onclick = e => { const b = e.target.closest('[data-i]'); if (b) edit(box._rows[b.dataset.i]); };
		$('#addHost', root).onclick = () => edit({ name: '', mac: '', ip: '' });
		const s = $('#pStart', root), l = $('#pLimit', root), ip = $('#lanIp', root), out = $('#poolRange', root), range = () => {
			const n = hosts.net(), a = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip.value.trim()) ? Math.floor(hosts.num(ip.value.trim()) / n.size) * n.size : n.base, x = a + +s.value, y = x + +l.value - 1, bad = !(+s.value > 0) || !(+l.value > 0) || y > a + n.size - 2;
			out.textContent = bad ? `超出这个网段，最后一个能用的是 ${hosts.ipOf(a + n.size - 2)}` : `${hosts.ipOf(x)} – ${hosts.ipOf(y)}`; out.classList.toggle('pool-bad', bad); };
		[s, l, ip].forEach(e => e.addEventListener('input', range)); range();
	}
});
