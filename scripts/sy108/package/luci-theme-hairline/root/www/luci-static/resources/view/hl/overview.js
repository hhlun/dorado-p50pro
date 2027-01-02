'use strict';
'require rpc';
'require uci';
'require fs';
'require hl';
'require hl.cell as cell';

const { card, row, kv, section, advanced, meter, state, badge, more, pair, note, IC, esc, $, live } = hl;
const dump = rpc.declare({ object: 'network.interface', method: 'dump', expect: { interface: [] } });
const leases = rpc.declare({ object: 'luci-rpc', method: 'getDHCPLeases', expect: { '': {} } });
const hints = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
const devices = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', expect: { '': {} } });
const rt = rpc.declare({ object: 'luci', method: 'getRealtimeStats', params: ['mode', 'device'], expect: { result: [] } });
const cpuUse = rpc.declare({ object: 'luci', method: 'getCPUUsage', expect: { cpuusage: '' } });
const sysInfo = rpc.declare({ object: 'system', method: 'info', expect: { '': {} } });
const sysBoard = rpc.declare({ object: 'system', method: 'board', expect: { '': {} } });
const luciVer = rpc.declare({ object: 'luci', method: 'getVersion', expect: { '': {} } });
const udxStatus = rpc.declare({ object: 'udx', method: 'status', expect: { '': {} } });
const USB = 'br-usb', WAN = 'wwan0', MiB = 1048576;
const safe = (p, d) => L.resolveDefault(p, d);

/* CPU 频率:内核记着每个频率累计跑了多久,两次一减就知道这段时间冲高过没有,问得少也不会漏。
   升得快:高速档占到 HOT 就显示;落得慢:连续两次没占到才落。网页来问也会让 CPU 忙一下,所以不能冲过就算。 */
const HOT = 0.1, STATS = '/sys/devices/system/cpu/cpufreq/policy0/stats/time_in_state', CLOCK = '/sys/kernel/debug/clk/core0-clk/clk_rate';
const cpuClock = () => { let last = null, shown = 0, calm = 0;
	return { stop() { last = null; }, async next() {
		const txt = await safe(fs.read(STATS), ''), now = (txt || '').trim().split('\n').map(l => l.split(' ').map(Number)).filter(x => x[0] > 0 && x[1] >= 0).sort((a, b) => b[0] - a[0]);
		const d = last?.length === now.length ? now.map(([f, t], i) => [f, t - last[i][1]]) : [], sum = d.reduce((n, x) => n + x[1], 0); last = now;
		/* 刚打开,或者没有这份统计(Recovery、调频没启用):显示眼下的频率 */
		if (!(sum > 0) || d.some(x => x[1] < 0)) { const hz = Number(await safe(fs.read(CLOCK), 0)); calm = 0; return shown = hz > 0 ? hz / 1000 : 0; }
		let n = 0; const khz = (d.find(x => (n += x[1]) / sum >= HOT) || d[d.length - 1])[0];
		if (khz >= shown || ++calm > 1) { shown = khz; calm = 0; }
		return shown;
	} };
};

const capBar = (total, segs) => `<div class="cap-bar">${segs.map(([n, v, c]) => `<i class="${c}" style="width:${(v / total * 100).toFixed(2)}%" title="${n} ${v.toFixed(1)} MiB"></i>`).join('')}</div>
	<div class="cap-legend">${segs.map(([n, v, c]) => `<span><i class="${c}"></i>${n} <b>${v.toFixed(1)} MiB</b></span>`).join('')}<span><i></i>可用 <b>${Math.max(0, total - segs.reduce((x, y) => x + y[1], 0)).toFixed(1)} MiB</b></span></div>`;
/* 实时采样是每秒一行 [时间, 收字节, 收包, 发字节, 发包];取最近几秒平均 */
function rate(rows) {
	if (!Array.isArray(rows) || rows.length < 2) return null;
	const b = rows[rows.length - 1], a = rows[Math.max(0, rows.length - 4)], t = b[0] - a[0];
	return t > 0 ? { rx: Math.max(0, (b[1] - a[1]) * 8 / t / 1e6), tx: Math.max(0, (b[3] - a[3]) * 8 / t / 1e6) } : null;
}
const mbit = v => v == null ? '—' : v < 10 ? v.toFixed(2) : v.toFixed(1);

return hl.page({
	configs: ['system'],
	load: () => Promise.all([safe(sysBoard(), {}), safe(luciVer(), {})]),
	html(pg, [board, ver]) {
		const r = board.release || {};
		return section('蜂窝网络', card(`<div class="hero"><div class="hero-main"><div class="hero-op" id="ovOp">—</div><div class="hero-sub" id="ovSub">正在读取…</div></div><div class="hl-row-flex" id="ovSig"></div></div>`
				+ kv([['实时速率', pair('下行', 'wrx', 'Mbit/s', '上行', 'wtx', 'Mbit/s')], ['信号', '<span id="ovQ">—</span>'], ['IPv4', '<span id="ov4">—</span>'], ['IPv6', '<span id="ov6">—</span>']]), 'ov-card'), more('udx/cellular', '蜂窝网络'))
			+ section('客户端', card(`<div class="hero"><div class="hero-main"><div class="hero-op" id="cName">—</div><div class="hero-sub" id="cSub">正在读取…</div></div><div class="hl-row-flex" id="cState"></div></div>`
				+ kv([['实时速率', pair('下行', 'crx', 'Mbit/s', '上行', 'ctx', 'Mbit/s')], ['本次流量', pair('已下载', 'crxsum', 'MB', '已上传', 'ctxsum', 'MB')]])
				+ `<div class="ov-foot" id="cOthers" hidden><span class="hl-muted" id="cOtherText"></span>${more('network/lan', '查看全部')}</div>`, 'ov-card'))
			+ section('设备', card(
				row('CPU', `<div class="ctl-meter">${meter(0, '', '—', 'cpu')}</div>`, '<span data-live="cpuClock">—</span>') +
				row('内存', `<div class="ctl-meter">${meter(0, '', '—', 'mem')}</div>`, '<span data-live="memText">—</span>') +
				row('温度', `<div class="ctl-meter">${meter(0, '', '—', 'temp')}</div>`, 'SoC') +
				row('已运行', '<span data-live="uptime">—</span>')), more('status/realtime', '实时信息'))
			+ section('存储', card('<div class="cap" id="ovCap"></div>' + row('临时空间', `<div class="ctl-meter">${meter(0, '', '—', 'tmp')}</div>`, '在内存里，重启清空 · <span data-live="tmpText">—</span>')))
			+ note('分区、挂载这类细节请用 SSH 查看(<code>df -h</code>)。')
			+ advanced('ov-more', '主机名、型号、固件与内核版本', card(kv([
				['主机名', esc(board.hostname)], ['型号', esc(board.model)], ['架构', esc(board.system)], ['目标平台', esc(r.target)], ['固件', esc(hl.firmware(r))],
				['LuCI', esc([ver.branch, ver.revision].filter(Boolean).join(' '))], ['内核', esc(board.kernel)], ['本地时间', '<span data-live="now">—</span>']])), '详细信息', true);
	},
	bind(root, data, pg) {
		const set = (id, h) => { const e = $('#' + id, root); if (e && e._h !== h) { e._h = h; e.innerHTML = h; } };
		let wan = {}, wan6 = {}, usb = {}, boot = null, clock = null, peer = null, zone = uci.get('system', '@system[0]', 'zonename');
		/* 速率和 CPU 频率:2 秒一次;频率那一行滚到屏幕外就不问 */
		const clk = cpuClock(), clkEl = $('[data-live="cpuClock"]', root); let clkSeen = true;
		new IntersectionObserver(e => { clkSeen = e[e.length - 1].isIntersecting; if (!clkSeen) clk.stop(); }).observe(clkEl);
		pg.poll(async () => {
			const [w, u, khz] = await Promise.all([safe(rt('interface', WAN), []), safe(rt('interface', USB), []), clkSeen ? clk.next() : null]), a = rate(w), b = rate(u);
			if (khz != null) live(root, 'cpuClock', khz ? '双核 · ' + Math.round(khz / 1000) + ' MHz' : '时钟不可用');
			live(root, 'wrx', mbit(a?.rx)); live(root, 'wtx', mbit(a?.tx)); live(root, 'crx', mbit(b?.tx)); live(root, 'ctx', mbit(b?.rx)); /* USB 口发出去的 = 电脑下载的 */
		}, 2);
		pg.poll(async () => {
			const [c, ifs] = await Promise.all([safe(cell.status(), { available: false }), safe(dump(), [])]);
			const by = n => ifs.find(i => i.interface === n) || {}; wan = by('wan'); wan6 = by('wan6'); usb = by('usbmgmt');
			const i = cell.info(c), m = cell.metrics(c), up = !!wan.up;
			set('ovOp', esc(i.operator || (i.sim === 'READY' ? '未注册网络' : '没有可用的 SIM 卡')));
			set('ovSub', esc([i.tech, i.band, i.bw && i.bw + ' MHz', up || i.connected ? '数据已连接' : i.reason].filter(Boolean).join(' · ')));
			const bars = `<span class="bars" title="RSRP ${cell.neg(m.rsrp.v)} dBm">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= m.rsrp.bars ? 'on' : ''}"></i>`).join('')}</span>`;
			set('ovSig', up || i.connected ? bars : i.wanted ? (i.waiting && i.sim === 'READY' ? state('连接中', 'pending') : state('未连接', 'err')) : state('已关闭', 'off'));
			set('ovQ', m.rsrp.v == null && m.sinr.v == null ? '—' : `<span class="nw">RSRP ${cell.neg(m.rsrp.v)} dBm</span>&nbsp;·&nbsp;<span class="nw">SINR ${cell.neg(m.sinr.v)} dB</span>`);
			set('ov4', esc(wan['ipv4-address']?.[0]?.address || c.data_session?.ipv4 || '—'));
			const v6 = [...(wan6['ipv6-address'] || []), ...(wan['ipv6-address'] || [])].map(x => x.address).filter(x => x && !/^fe[89ab]/i.test(x)), pre = wan6['ipv6-prefix']?.[0];
			set('ov6', v6.length ? esc(v6[0]) : pre ? esc(pre.address + '/' + pre.mask) : up ? state('运营商未下发前缀', 'err') : '—');
		}, 5);
		pg.poll(async () => {
			const [ls, hh, dev, neigh] = await Promise.all([safe(leases(), {}), safe(hints(), {}), safe(devices(), {}), safe(fs.exec('/sbin/ip', ['-4', '-j', 'neigh', 'show']), {})]);
			let nb = []; try { nb = JSON.parse(neigh.stdout || '[]').filter(n => n.dev === USB && n.lladdr); } catch (e) {}
			const dead = new Set(nb.filter(n => [].concat(n.state).some(s => ['FAILED', 'INCOMPLETE'].includes(s))).map(n => n.lladdr.toUpperCase()));
			const map = new Map();
			(ls.dhcp_leases || []).forEach(l => map.set(l.macaddr.toUpperCase(), { mac: l.macaddr.toUpperCase(), ip: l.ipaddr, name: l.hostname }));
			nb.forEach(n => { const k = n.lladdr.toUpperCase(); if (!map.has(k)) map.set(k, { mac: k, ip: n.dst }); });
			const live4 = new Set(nb.map(n => n.lladdr.toUpperCase()));
			let list = [...map.values()].filter(c => live4.has(c.mac) && !dead.has(c.mac)); const linkUp = dev[USB]?.link?.carrier !== false && usb.up !== false;
			if (!list.length && linkUp && map.size === 1) list = [...map.values()];
			list.forEach(c => { c.name = c.name || hh[c.mac]?.name || c.ip; });
			const me = list.find(c => c.ip === peer) || list[0], others = list.filter(c => c !== me), st = dev[USB]?.stats || {};
			if (!me) { set('cName', '没有电脑连着'); set('cSub', linkUp ? 'USB 已连接，还没有设备拿到地址' : 'USB 没有连接'); set('cState', state('离线', 'off')); }
			else { set('cName', esc(me.name)); set('cSub', esc([me.ip, '通过 USB', !others.length && usb.uptime ? '已连接 ' + hl.fmtDur(usb.uptime) : ''].filter(Boolean).join(' · '))); set('cState', state('在线', 'live')); }
			[['crxsum', st.tx_bytes], ['ctxsum', st.rx_bytes]].forEach(([k, b]) => { const [v, u] = hl.fmtVol(+b || 0); live(root, k, v); const e = $(`[data-live="${k}"]`, root); if (e) e.nextElementSibling.textContent = u; });
			$('#cOthers', root).hidden = !others.length; set('cOtherText', others.length ? `另有 ${others.length} 台在线:${esc(others.map(c => c.name).join('、'))};速率和流量是全部电脑合计` : '');
		}, 5);
		pg.poll(async () => {
			const [si, cpu, u] = await Promise.all([safe(sysInfo(), {}), safe(cpuUse(), ''), safe(udxStatus(), {})]);
			const p = parseInt(cpu, 10); if (!isNaN(p)) hl.setMeter(root, 'cpu', p, null, p >= 90 ? 'high' : '');
			const mem = si.memory; if (mem?.total) { const used = mem.total - (mem.available ?? mem.free), q = used / mem.total * 100; hl.setMeter(root, 'mem', q, null, q >= 90 ? 'high' : ''); live(root, 'memText', `已用 ${(used / MiB).toFixed(1)} MiB / ${(mem.total / MiB).toFixed(1)} MiB`); }
			const t = (u.thermal || []).find(x => /^soc/.test(x.name)) || (u.thermal || [])[0]; if (t) hl.setMeter(root, 'temp', t.temperature_c, Math.round(t.temperature_c) + ' °C', t.temperature_c >= 85 ? 'high' : '');
			boot = Date.now() - (si.uptime || 0) * 1000; clock = si.unixtime ? si.unixtime - Date.now() / 1000 : null;
			const fsz = m => (u.storage || []).find(x => x.mount === m), rom = fsz('/rom'), ov = fsz('/overlay'), tmp = fsz('/tmp');
			if (ov) { const sys = (rom?.total_bytes || 0) / MiB, cfg = (ov.total_bytes - ov.free_bytes) / MiB, tot = sys + ov.total_bytes / MiB;
				set('ovCap', `<div class="cap-head"><span>系统空间</span><span class="hl-muted">已用 ${(sys + cfg).toFixed(1)} MiB / 共 ${tot.toFixed(1)} MiB</span></div>` + capBar(tot, [['系统', sys, 'cap-sys'], ['配置与插件', cfg, 'cap-data']])); }
			if (tmp) { const us = tmp.total_bytes - tmp.free_bytes; hl.setMeter(root, 'tmp', us / tmp.total_bytes * 100); live(root, 'tmpText', `已用 ${(us / MiB).toFixed(1)} MiB / ${(tmp.total_bytes / MiB).toFixed(1)} MiB`); }
		}, 5);
		safe(fs.exec_direct('/usr/libexec/luci-peeraddr', null, 'json'), {}).then(r => { peer = r?.remote_addr; });
		const tick = () => { if (!root.isConnected) return clearInterval(timer); if (boot) live(root, 'uptime', hl.fmtDur((Date.now() - boot) / 1000)); if (clock != null) live(root, 'now', hl.fmtTime(Date.now() / 1000 + clock, zone)); };
		const timer = setInterval(tick, 1000);
	}
});
