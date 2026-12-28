'use strict';
'require rpc';
'require uci';
'require hl';

const { card, row, rowStack, section, advanced, tabs, reveal, btn, $, live } = hl;
const rcList = rpc.declare({ object: 'rc', method: 'list', params: ['name'], expect: { '': {} } });
const rcInit = rpc.declare({ object: 'rc', method: 'init', params: ['name', 'action'] });
const unixtime = rpc.declare({ object: 'luci', method: 'getUnixtime', expect: { result: 0 } });
const setTime = rpc.declare({ object: 'luci', method: 'setLocaltime', params: ['localtime'], expect: { result: 0 } });
const zones = rpc.declare({ object: 'luci', method: 'getTimezones', expect: { '': {} } });
const S = 'system.@system[0].', NTP = 'system.ntp.';

return hl.page({
	configs: ['system', 'luci', 'network'],
	load: () => Promise.all([zones(), L.resolveDefault(rcList('sysntpd'), {})]),
	html(pg, [tz, rc]) {
		this.tz = tz; const langs = uci.get('luci', 'languages') || {}, ntpRc = !!rc.sysntpd?.enabled;
		const ntpOn = ntpRc && !!uci.get('system', 'ntp') && uci.get('system', 'ntp', 'enabled') != '0', serverOn = hl.truthy(uci.get('system', 'ntp', 'enable_server'));
		const nets = uci.sections('network', 'interface').map(s => s['.name']).filter(n => n !== 'loopback');
		return section('这台设备', card(
				row('主机名', pg.inp(S + 'hostname', { type: 'hostname', required: true }), '在电脑的网络列表、SSH 提示符里显示的名字') +
				row('描述', pg.inp(S + 'description', { ph: 'P50 Pro 通信壳' }), '可选，一句话说明这台设备') +
				row('界面语言', pg.sel('luci.main.lang', [['auto', '自动(跟随浏览器)'], ['en', 'English'], ...Object.keys(langs).filter(k => k[0] !== '.').map(k => [k, langs[k]])], { def: 'auto' }))))
			+ section('时间', card(
				row('当前时间', `<div class="ctl-col"><span class="readout" data-live="now">—</span>${btn('与浏览器同步', '', 'id="syncB"')}</div>`) +
				row('时区', pg.sel({ get: () => uci.get('system', '@system[0]', 'zonename') || 'UTC', set: v => { uci.set('system', '@system[0]', 'zonename', v); uci.set('system', '@system[0]', 'timezone', tz[v]?.tzstring || 'UTC'); } }, ['UTC', ...Object.keys(tz).sort()].map(z => [z, z.replace(/_/g, ' ')]))) +
				row('启用 NTP 客户端', pg.sw({ get: () => ntpOn ? '1' : '0', set: async v => { if (v === '1') { if (!uci.get('system', 'ntp')) uci.add('system', 'timeserver', 'ntp'); uci.set('system', 'ntp', 'enabled', '1'); if (!ntpRc) await rcInit('sysntpd', 'enable'); } else uci.set('system', 'ntp', 'enabled', '0'); } }, { attr: 'data-reveal="ntp"' }), '联网后自动向时间服务器校准') +
				reveal('ntp', ntpOn,
					row('立即对时', btn('与 NTP 服务器同步', '', 'id="syncN"')) +
					rowStack('对时服务器', pg.list(NTP + 'server', { type: 'host(0)', add: '添加服务器' })) +
					row('使用 DHCP 下发的服务器', pg.sw(NTP + 'use_dhcp', { def: '1' }), '上游如果下发了时间服务器，也一起用') +
					row('为电脑提供对时', pg.sw(NTP + 'enable_server', { attr: 'data-reveal="ntpS"' }), '让连着的电脑把这台设备当作 NTP 服务器') +
					reveal('ntpS', serverOn, row('提供给', pg.sel(NTP + 'interface', [['', '全部接口'], ...nets]), '')))))
			+ advanced('adv-sys', '日志、时间显示、备注', tabs([
				['日志', card(
					row('日志缓冲区大小', pg.inp(S + 'log_size', { type: 'uinteger', input: 'number', ph: '128' }), '单位 KiB，保存在内存里，重启清空') +
					row('远程日志服务器', pg.inp(S + 'log_ip', { type: 'host', ph: '0.0.0.0' }), '把日志另外发一份到局域网里的日志服务器') +
					row('远程日志端口', pg.inp(S + 'log_port', { type: 'port', input: 'number', ph: '514' })) +
					row('远程日志协议', pg.sel(S + 'log_proto', [['udp', 'UDP'], ['tcp', 'TCP']], { def: 'udp' })) +
					row('写入日志文件', pg.inp(S + 'log_file', { ph: '/tmp/system.log' }), '留空则只在内存缓冲区') +
					row('日志输出级别', pg.sel(S + 'conloglevel', [['8', '调试'], ['7', '信息'], ['6', '注意'], ['5', '警告'], ['4', '错误'], ['3', '严重'], ['2', '警报'], ['1', '紧急']], { def: '8' }), '只影响内核日志') +
					row('Cron 日志级别', pg.sel(S + 'cronloglevel', [['7', '正常'], ['9', '关闭'], ['5', '调试']], { def: '7' })))],
				['时间显示', card(
					row('显示完整时区名', pg.sw(S + 'clock_timestyle'), '关闭时显示时区偏移，如 GMT+8') +
					row('时间格式', pg.sel(S + 'clock_hourcycle', [['', '默认'], ['h23', '24 小时'], ['h12', '12 小时']])))],
				['界面与备注', card(
					row('表格筛选框', pg.sw('luci.main.tablefilters'), '在长表格上方显示一个筛选输入框') +
					rowStack('备注', pg.area(S + 'notes', { ph: '此设备的可选任意格式备注' })))]
			]));
	},
	bind(root, data, pg) {
		let off = null; const zone = uci.get('system', '@system[0]', 'zonename');
		const get = () => unixtime().then(t => { off = t - Date.now() / 1000; tick(); }), tick = () => { if (!root.isConnected) return clearInterval(tm); if (off != null) live(root, 'now', hl.fmtTime(Date.now() / 1000 + off, zone)); }, tm = setInterval(tick, 1000);
		pg.poll(get, 30);
		$('#syncB', root).onclick = e => hl.run(e.currentTarget, () => setTime(Math.floor(Date.now() / 1000)).then(get), '已与浏览器时间同步');
		$('#syncN', root).onclick = e => hl.run(e.currentTarget, () => rcInit('sysntpd', 'restart').then(get), '已开始向 NTP 服务器对时');
	}
});
