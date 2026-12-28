'use strict';
'require rpc';
'require fs';
'require hl';

const { card, row, section, table, tabs, meter, btn, note, esc, $, $$, live } = hl;
const rt = rpc.declare({ object: 'luci', method: 'getRealtimeStats', params: ['mode', 'device'], expect: { result: [] } });
const cpuUse = rpc.declare({ object: 'luci', method: 'getCPUUsage', expect: { cpuusage: '' } });
const sysInfo = rpc.declare({ object: 'system', method: 'info', expect: { '': {} } });
const udxStatus = rpc.declare({ object: 'udx', method: 'status', expect: { '': {} } });
const procList = rpc.declare({ object: 'luci', method: 'getProcessList', expect: { result: [] } });
const ctList = rpc.declare({ object: 'luci', method: 'getConntrackList', expect: { result: [] } });
const safe = (p, d) => L.resolveDefault(p, d), MiB = 1048576;
const SENSOR = { 'soc-thermal': 'SoC', 'apcpu0-thermal': 'CPU 1', 'apcpu1-thermal': 'CPU 2', 'cluster0-thermal': 'CPU 集群', 'nrcp-thermal': '5G 基带', 'pa-thermal': '射频功放', 'pa5g-thermal': '5G 射频功放', 'board-thermal': '主板' };
const N = 60, H = 220;

const procTable = list => table(['PID', '所有者', '命令', 'CPU', '内存', ''], list.map(p => [p.PID, esc(p.USER), `<span class="mono-break">${esc(p.COMMAND)}</span>`, esc(p['%CPU']), esc(p['%MEM']),
	`<span class="td-acts">${btn('挂起', 'ghost', `data-hup="${p.PID}" title="发送 SIGHUP:多数服务收到后会重读配置"`)}${btn('结束', 'danger', `data-kill="${p.PID}"`)}</span>`]), [0, 3, 4]);

return hl.page({
	html: () => tabs([
		['流量', section('实时流量', card(`<svg class="chart" id="rtChart" viewBox="0 0 600 ${H}" preserveAspectRatio="none"><g class="grid">${[44, 88, 132, 176].map(y => `<line x1="0" x2="600" y1="${y}" y2="${y}"/>`).join('')}</g><path class="rx-a"/><path class="tx-a"/><path class="rx"/><path class="tx"/></svg>
			<div class="legend"><span><i style="background:var(--ink)"></i>下行 <b data-live="rx">—</b> Mbit/s</span><span><i style="background:var(--red)"></i>上行 <b data-live="tx">—</b> Mbit/s</span><span>纵轴上限 <b data-live="top">—</b> Mbit/s</span><span style="margin-left:auto">最近 1 分钟 · 每 2 秒刷新</span></div>`),
			hl.selH([['wwan0', '蜂窝网络'], ['br-usb', 'USB 口']], 'wwan0', 'id="rtDev" aria-label="看哪个口" style="width:160px"'))],
		['负载与温度', section('CPU', card(row('使用率', `<div class="ctl-meter">${meter(0, '', '—', 'cpu')}</div>`) + row('1 分钟负载', '<span data-live="l0">—</span>') + row('5 分钟负载', '<span data-live="l1">—</span>') + row('15 分钟负载', '<span data-live="l2">—</span>')))
			+ section('内存', card(row('已使用', `<div class="ctl-meter">${meter(0, '', '—', 'mUsed')}</div>`, '<span data-live="tUsed">—</span>') + row('缓存', `<div class="ctl-meter">${meter(0, '', '—', 'mCache')}</div>`, '<span data-live="tCache">—</span>') +
				row('缓冲', `<div class="ctl-meter">${meter(0, '', '—', 'mBuf')}</div>`, '<span data-live="tBuf">—</span>') + row('可用', `<div class="ctl-meter">${meter(0, '', '—', 'mAvail')}</div>`, '<span data-live="tAvail">—</span>')))
			+ section('温度', card('<div id="temps">' + hl.spinBox() + '</div>'))],
		['进程', card('<div id="procs">' + hl.spinBox() + '</div>')],
		['连接', section('活动连接', card(row('当前连接数', '<span data-live="ct">—</span>', '所有电脑和设备自己正在进行的网络连接')) + '<div id="ctBox" style="margin-top:var(--sp-4)"></div>')]
	]),
	bind(root, data, pg) {
		const vis = el => el && !el.closest('.tabpanel[hidden]'), chart = $('#rtChart', root), dev = $('#rtDev', root);
		const draw = rows => {
			const pts = []; for (let i = 1; i < rows.length; i++) { const t = rows[i][0] - rows[i - 1][0] || 1; pts.push([Math.max(0, (rows[i][1] - rows[i - 1][1]) * 8 / t / 1e6), Math.max(0, (rows[i][3] - rows[i - 1][3]) * 8 / t / 1e6)]); }
			while (pts.length < N) pts.unshift([0, 0]); const p = pts.slice(-N), usb = dev.value === 'br-usb', rx = p.map(x => x[usb ? 1 : 0]), tx = p.map(x => x[usb ? 0 : 1]); /* USB 口的发送 = 电脑的下行 */
			const peak = Math.max(...rx, ...tx), top = [0.1, 0.5, 1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000].find(x => x >= peak * 1.1) || peak * 1.1;
			const path = (a, area) => 'M' + a.map((v, i) => `${(i / (N - 1) * 600).toFixed(1)},${(H - v / top * (H - 10)).toFixed(1)}`).join(' L') + (area ? ` L600,${H} L0,${H} Z` : '');
			[['.rx', rx, 0], ['.rx-a', rx, 1], ['.tx', tx, 0], ['.tx-a', tx, 1]].forEach(([s, a, f]) => $(s, chart).setAttribute('d', path(a, f)));
			const f = v => v < 10 ? v.toFixed(2) : v.toFixed(1); live(root, 'rx', f(rx[N - 1])); live(root, 'tx', f(tx[N - 1])); live(root, 'top', top);
		};
		const flow = async () => { if (vis(chart)) draw(await safe(rt('interface', dev.value), [])); };
		pg.poll(flow, 2); dev.onchange = flow;
		const load = pg.poll(async () => {
			if (!vis($('#temps', root))) return; const [si, cpu, u] = await Promise.all([safe(sysInfo(), {}), safe(cpuUse(), ''), safe(udxStatus(), {})]);
			const p = parseInt(cpu, 10); if (!isNaN(p)) hl.setMeter(root, 'cpu', p, null, p >= 90 ? 'high' : '');
			(si.load || []).forEach((v, i) => live(root, 'l' + i, (v / 65535).toFixed(2)));
			const m = si.memory; if (m?.total) { const q = b => b / m.total * 100, t = b => hl.fmtBytes(b), av = m.available ?? m.free, us = m.total - av;
				[['mUsed', 'tUsed', us, `${t(us)} / ${t(m.total)}`], ['mCache', 'tCache', m.cached, `${t(m.cached)}，需要时可随时释放`], ['mBuf', 'tBuf', m.buffered, t(m.buffered)], ['mAvail', 'tAvail', av, t(av)]].forEach(([a, b, v, x]) => { hl.setMeter(root, a, q(v)); live(root, b, x); }); }
			const th = u.thermal || []; $('#temps', root).innerHTML = th.length ? table(['传感器', '温度', ''], th.map(x => [esc(SENSOR[x.name] || x.name.replace(/-thermal$/, '')), x.temperature_c.toFixed(1) + ' °C', meter(x.temperature_c, x.temperature_c >= 85 ? 'high' : '', '')]), [1]) : '<div class="hl-row"><span class="hl-muted">读不到温度</span></div>';
		}, 5);
		const box = $('#procs', root), procs = pg.poll(async () => { if (!vis(box)) return; const l = await procList(); const k = p => p.COMMAND.startsWith('[') ? 1 : 0; l.sort((a, b) => k(a) - k(b) || a.PID - b.PID); /* 内核线程排在后面 */ box.innerHTML = procTable(l); }, 5);
		box.addEventListener('click', e => {
			const h = e.target.closest('[data-hup]'), k = e.target.closest('[data-kill]'); if (!h && !k) return; const pid = (h || k).dataset.hup || k.dataset.kill, cmd = esc((h || k).closest('tr').cells[2].textContent);
			const send = sig => fs.exec('/bin/kill', ['-' + sig, String(pid)]).then(r => { if (r.code) throw new Error(r.stderr || '发送失败'); hl.toast('已发送'); return procs(); });
			if (h) return hl.run(h, () => send(1));
			hl.dialog({ title: '结束这个进程?', body: `<p>${cmd}(PID ${pid})</p><p>系统服务被结束后，一般会自动重新启动。</p><div class="hl-card">${row('强制结束', hl.swH(false, 'data-force'), '普通结束没反应时再用')}</div>`, ok: '结束', danger: true, focus: false,
				onOk: d => send($('[data-force]', d).getAttribute('aria-checked') === 'true' ? 9 : 15) });
		});
		const ct = pg.poll(async () => {
			const b = $('#ctBox', root); if (!vis(b)) return;
			const [n, max, list] = await Promise.all([safe(fs.trimmed('/proc/sys/net/netfilter/nf_conntrack_count'), ''), safe(fs.trimmed('/proc/sys/net/netfilter/nf_conntrack_max'), ''), safe(ctList(), [])]);
			live(root, 'ct', n ? `${n} / 上限 ${max}` : '—');
			const ap = (a, p) => esc((String(a).includes(':') ? `[${a}]` : a) + (p ? ':' + p : ''));
			b.innerHTML = list.length ? card(table(['协议', '源', '目标', '流量'], list.sort((x, y) => y.bytes - x.bytes).slice(0, 200).map(c => [esc(String(c.layer4).toUpperCase()), ap(c.src, c.sport), ap(c.dst, c.dport), hl.fmtBytes(c.bytes)]), [3])) : note('这个固件的内核没有提供逐条连接明细，只能看到总数。');
		}, 5);
		$$('[data-tab]', root).forEach(t => t.addEventListener('click', () => { load(); procs(); ct(); flow(); }));
	}
});
