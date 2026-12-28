'use strict';
'require uci';
'require rpc';
'require form';
'require hl';

const { card, row, rowStack, section, advanced, reveal, tabs, more, esc, $ } = hl;
const dump = rpc.declare({ object: 'network.interface', method: 'dump', expect: { interface: [] } });
const S = '@dnsmasq[0]', Q = `dhcp.${S}.`;
/* 「上游服务器」只管普通地址;/域名/地址 这种分流规则原样保留 */
const isPlain = s => !String(s).startsWith('/'), servers = () => L.toArray(uci.get('dhcp', S, 'server')), up = () => servers().filter(isPlain);
const okServer = v => { const [a, p] = v.split('#'); const v4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(a) && a.split('.').every(x => +x < 256), v6 = /^[0-9a-f:]+(%[\w.-]+)?$/i.test(a) && (a.match(/:/g) || []).length > 1; return (v4 || v6) && (p == null || (/^\d+$/.test(p) && +p > 0 && +p < 65536)) || '填 IPv4 或 IPv6 地址，端口写成 地址#端口'; };

return hl.page({
	configs: ['dhcp'],
	load: () => L.resolveDefault(dump(), []),
	html(pg, ifs) {
		const now = [...new Set(ifs.filter(i => ['wan', 'wan6'].includes(i.interface) && i.up).flatMap(i => i['dns-server'] || []))], on = hl.truthy(uci.get('dhcp', S, 'noresolv')) && up().length > 0, noop = () => {};
		const domain = { get: () => uci.get('dhcp', S, 'domain') || '', set: v => { const old = uci.get('dhcp', S, 'domain'); if (uci.get('dhcp', S, 'local') === `/${old}/` && v) uci.set('dhcp', S, 'local', `/${v}/`); v ? uci.set('dhcp', S, 'domain', v) : uci.unset('dhcp', S, 'domain'); } };
		return section('上游 DNS', card(
				row('当前上游', `<span class="hl-muted">${(on ? up() : now).map(s => `<span class="nw">${esc(s)}</span>`).join('&nbsp;·&nbsp;') || '蜂窝网络未连接，还没有拿到'}</span>`, on ? '自定义' : '运营商下发') +
				row('自定义上游 DNS', pg.sw({ get: () => on ? '1' : '0', set: noop }, { attr: 'data-reveal="dns-up" id="upOn"' }), '关闭时使用运营商下发的 DNS') +
				reveal('dns-up', on, rowStack('上游服务器', pg.list({ get: up, set: noop }, { ph: '223.5.5.5', check: okServer, add: '添加服务器', attr: 'id="upList"' }), 'IPv4、IPv6 地址都可以填，本机会自己去问它们'))))
			+ section('DNS 强制代理', card(row('强制经本机解析', pg.sw(Q + 'dns_redirect'), '电脑发往别处的普通 DNS 请求(UDP 53，IPv4 和 IPv6)都转给本机处理。浏览器自带的加密 DNS(DoH、DoT)和 TCP 方式的查询不会被拦截')))
			+ advanced('adv-dns', '本地域名、自定义解析、缓存、重绑定保护、过滤', tabs([
				['常规', card(
					row('本地域名', pg.inp(domain, { type: 'hostname' }), '局域网设备名的后缀，如 nas.lan') +
					row('仅本地服务', pg.sw(Q + 'localservice', { def: '1' }), '只回答本地网段的查询') +
					row('不转发无域名查询', pg.sw(Q + 'domainneeded')) +
					row('不转发私有地址反查', pg.sw(Q + 'boguspriv')) +
					row('重绑定保护', pg.sw(Q + 'rebind_protection', { def: '1' }), '丢弃上游返回的私有地址') +
					row('允许本机回环地址', pg.sw(Q + 'rebind_localhost')) +
					rowStack('重绑定白名单', pg.list(Q + 'rebind_domain', { ph: 'example.com', add: '添加域名' }), '这些域名可以解析到私有地址'))],
				['自定义解析', '', { lazy: p => hl.mapInto(p, this.records()) }],
				['缓存', card(
					row('缓存条数', pg.inp(Q + 'cachesize', { input: 'number', type: 'range(0,10000)', ph: '1000' }), '0 = 不缓存，最多 10000') +
					row('最短缓存时间', pg.inp(Q + 'min_cache_ttl', { input: 'number', type: 'range(0,3600)', ph: '0' }), '单位秒，最多 3600') +
					row('最长缓存时间', pg.inp(Q + 'max_cache_ttl', { input: 'number', type: 'uinteger', ph: '不限' }), '单位秒') +
					row('过期缓存继续用', pg.inp(Q + 'use_stale_cache', { input: 'number', type: 'uinteger', ph: '0' }), '上游暂时不通时先用旧结果，单位秒') +
					row('不缓存失败结果', pg.sw(Q + 'nonegcache')))],
				['过滤', card(
					row('过滤 IPv6 解析(AAAA)', pg.sw(Q + 'filter_aaaa'), '只想用 IPv4 时打开') +
					row('过滤 IPv4 解析(A)', pg.sw(Q + 'filter_a'), '打开后只剩 IPv6，多数网站会打不开'))],
				['其他', card(
					row('按顺序问上游', pg.sw(Q + 'strictorder')) +
					row('同时问所有上游', pg.sw(Q + 'allservers')) +
					row('记录每次查询', pg.sw(Q + 'logqueries'), '写进系统日志，排查问题时再开') +
					row('EDNS 包大小', pg.inp(Q + 'ednspacket_max', { input: 'number', type: 'range(512,65535)', ph: '1232' })) +
					row('上游列表文件', pg.inp(Q + 'resolvfile', { ph: '/tmp/resolv.conf.d/resolv.conf.auto', check: v => v[0] === '/' || '填绝对路径' })))]
			]) + `<div class="hl-actions" style="margin-top:var(--sp-4)">${more('network/dns-full', '全部 DNS 选项(原版页面)')}</div>`);
	},
	records() {
		const m = new form.Map('dhcp', null, '把某个域名直接解析到指定地址，例如 nas.lan → 192.168.66.20。'), s = m.section(form.TableSection, 'domain'); s.addremove = s.anonymous = s.sortable = true; let o;
		o = s.option(form.Value, 'name', '域名'); o.rmempty = false; o.datatype = 'hostname'; o = s.option(form.Value, 'ip', 'IP 地址'); o.rmempty = false; o.datatype = 'ipaddr("nomask")'; return m;
	},
	beforeSave(pg) {
		const sw = $('#upOn', pg.root), li = $('#upList', pg.root), on = hl.ctlVal(sw) === '1', l = hl.ctlVal(li).split('\n').filter(Boolean);
		if (!pg.dirty.has(sw.dataset.b) && !pg.dirty.has(li.dataset.b)) return true;
		if (on && !l.length) { hl.toast('先填至少一个上游服务器'); if (!li.querySelector('input')) li.querySelector('.hl-list-add').click(); return false; }
		const rest = servers().filter(s => !isPlain(s)), all = on ? [...l, ...rest] : rest;
		all.length ? uci.set('dhcp', S, 'server', all) : uci.unset('dhcp', S, 'server'); on ? uci.set('dhcp', S, 'noresolv', '1') : uci.unset('dhcp', S, 'noresolv'); return true;
	}
});
