'use strict';
'require fs';
'require rpc';
'require hl';

const { card, section, tabs, table, esc, $ } = hl;
const dump = rpc.declare({ object: 'network.interface', method: 'dump', expect: { interface: [] } });
const ip = (v, w) => L.resolveDefault(fs.exec('/sbin/ip', ['-' + v, '-j', w, 'show', ...(w === 'route' ? ['table', 'all'] : [])]), {}).then(r => { try { return JSON.parse(r.stdout || '[]'); } catch (e) { return []; } });
const load = () => Promise.all([L.resolveDefault(dump(), []), ip(4, 'route'), ip(6, 'route'), ip(4, 'rule'), ip(6, 'rule')]);
const none = t => `<div class="hl-row"><span class="hl-muted">${t}</span></div>`;

return hl.page({
	load,
	html: () => `<p class="hl-lead">平时用不到的网络功能都收在这里。</p>` + tabs([
		['静态路由', '', { lazy: p => hl.embed(p, 'network/routes', m => hl.dropSections(m, ['rule', 'rule6'])) }],
		['当前路由表', section('IPv4', card('<div id="r4"></div>')) + section('IPv6', card('<div id="r6"></div>'))],
		['策略路由', '<div id="polCfg"></div>' + section('当前生效的策略', card('<div id="rules"></div>')), { lazy: p => hl.embed($('#polCfg', p), 'network/routes', m => hl.dropSections(m, ['route', 'route6'])) }]
	]),
	bind(root, data, pg) {
		const set = (id, h) => { const e = $('#' + id, root); if (e._h !== h) { e._h = h; e.innerHTML = h; } };
		const paint = ([ifs, r4, r6, u4, u6]) => {
			const name = d => { const l = ifs.filter(i => (i.l3_device || i.device) === d).map(i => i.interface); return l.length ? l.join(' / ') : d || '—'; };
			/* 本机地址、组播、广播这些内核自动项不列,和原页面主表一致 */
			const show = (l, all) => { const x = l.filter(r => !['local', 'broadcast', 'multicast', 'anycast'].includes(r.type) && r.table !== 'local' && r.dev !== 'lo'); return x.length ? table(['接口', '目标', '网关', '跃点', '路由表'], x.map(r => [esc(name(r.dev)), esc(r.dst === 'default' ? all : r.dst), esc(r.gateway || r.via?.host || '—'), r.metric ?? 0, esc(r.table || 'main')]), [3]) : none('没有路由'); };
			set('r4', show(r4, '0.0.0.0/0')); set('r6', show(r6, '::/0'));
			const u = [...u4.map(x => ['IPv4', x]), ...u6.map(x => ['IPv6', x])]; set('rules', u.length ? table(['', '优先级', '来源', '条件', '动作'], u.map(([v, x]) => [v, x.priority, esc(x.src === 'all' || !x.src ? '全部' : x.src + (x.srclen ? '/' + x.srclen : '')), esc([x.dst && '目标 ' + x.dst + (x.dstlen ? '/' + x.dstlen : ''), x.iif && '进 ' + x.iif, x.oif && '出 ' + x.oif, x.fwmark && '标记 ' + x.fwmark].filter(Boolean).join('，') || '—'), esc(x.table ? '查 ' + x.table : x.action || '—')]), [1]) : none('读不到')); };
		paint(data); pg.poll(() => load().then(paint), 5);
	}
});
