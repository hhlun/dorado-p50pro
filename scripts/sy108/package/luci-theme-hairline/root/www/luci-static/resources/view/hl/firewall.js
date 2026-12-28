'use strict';
'require uci';
'require dom';
'require hl';
'require hl.hosts as hosts';

/* 常用开关和独立的通信规则入口，区域等设置沿用 LuCI 表单。 */
const { card, row, section, advanced, reveal, tabs, table, btn, badge, note, more, esc, $, $$ } = hl;
const F = 'firewall.@defaults[0].', DEF = '@defaults[0]', DMZ = 'dorado_dmz', PING = 'echo-request';
const POL = [['ACCEPT', '接受'], ['REJECT', '拒绝'], ['DROP', '丢弃']], PROTO = [['tcp udp', 'TCP + UDP'], ['tcp', 'TCP'], ['udp', 'UDP']];
const rules = () => uci.sections('firewall', 'rule'), rule = n => rules().find(r => r.name === n), on = s => s.enabled == null || hl.truthy(s.enabled);
// 蜂窝 IPv4 继续使用现有 Allow-Ping。USB IPv6 只管理本页面专用的本机入站规则。
const wanEcho = r => r && !r.dest && r.src==='wan' && String(r.proto)==='icmp' &&
    String(r.icmp_type)===PING && r.family==='ipv4' && r.target==='ACCEPT';
const ping = {
    get: () => { const r = rule('Allow-Ping'); return wanEcho(r) && on(r) ? '1' : '0'; },
    set(v) {
        const yes = v === '1', r = rule('Allow-Ping');
        if (r && !wanEcho(r)) throw new Error('Allow-Ping 已被修改，请在通信规则中核对。');
        if (!r && yes) {
            const id = uci.add('firewall', 'rule');
            Object.entries({name:'Allow-Ping',src:'wan',proto:'icmp',icmp_type:PING,family:'ipv4',target:'ACCEPT'})
                .forEach(([k,x]) => uci.set('firewall',id,k,x));
        } else if (r) uci.set('firewall',r['.name'],'enabled',v);
    }
};
const USB6 = 'dorado_usb6_ping';
const echoRule = {name:'Dorado-USB-IPv6-Ping',src:'usbmgmt',family:'ipv6',proto:'icmp',icmp_type:PING,target:'DROP'};
function usbRule() { return uci.get('firewall',USB6); }
function matchesUsb(r) {
    return r && r['.type']==='rule' && !r.dest &&
        Object.entries(echoRule).every(([k,v]) => String(r[k])===v);
}
const blockUsb6 = {
    get: () => { const r=usbRule(); return matchesUsb(r) && on(r) ? '1':'0'; },
    set(v) {
        const r=usbRule();
        if (r && !matchesUsb(r)) throw new Error('同名规则已被修改，请在通信规则中核对。');
        if (!r) {
            if (v!=='1') return;
            uci.add('firewall','rule',USB6);
            Object.entries(echoRule).forEach(([k,x]) => uci.set('firewall',USB6,k,x));
        }
        uci.set('firewall',USB6,'enabled',v);
    }
};
const softFlow = {
    get: () => uci.get('firewall',DEF,'flow_offloading') || '0',
    set(v) {
        uci.set('firewall',DEF,'flow_offloading',v);
        uci.unset('firewall',DEF,'flow_offloading_hw');
    }
};
const redirects = () => uci.sections('firewall', 'redirect').filter(r => r['.name'] !== DMZ && String(r.target || 'DNAT').toUpperCase() === 'DNAT');
const protoText = r => { const p = L.toArray(r.proto).join(' ').toLowerCase().split(/\s+/).filter(Boolean).sort().join(' ') || 'tcp udp'; return { 'tcp udp': 'TCP + UDP', tcpudp: 'TCP + UDP', tcp: 'TCP', udp: 'UDP', all: '全部' }[p] || p.toUpperCase(); };
const port = v => /^\d+([:-]\d+)?$/.test(v) && v.split(/[:-]/).every(x => +x > 0 && +x < 65536) && (!/[:-]/.test(v) || +v.split(/[:-]/)[0] <= +v.split(/[:-]/)[1]) || '填 1–65535，范围写成 8000-8010';

return hl.page({
	configs: ['firewall', 'dhcp', 'network'],
	load: () => hosts.list(),
	html(pg, list) {
		const hs = uci.sections('dhcp', 'host').filter(h => /^\d/.test(h.ip || '')), d = uci.get('firewall', DMZ), dOn = !!d && on(d);
		this.to = [...hs.map(h => [h.ip, `${h.name || '固定地址'}(${h.ip})`]), ...list.filter(x => x.ip && !hs.some(h => h.ip === x.ip || hosts.macs(h).includes(x.mac))).map(x => [x.ip, `${x.name || '未知设备'}(${x.ip})`])];
		const pol = k => pg.sel(F + k, POL, { def: 'DROP', attr: `aria-label="${k}"` });
		const syn = { get: () => uci.get('firewall', DEF, 'synflood_protect') ?? uci.get('firewall', DEF, 'syn_flood') ?? '0', set: v => { uci.unset('firewall', DEF, 'syn_flood'); uci.set('firewall', DEF, 'synflood_protect', v); } };
		const noop = () => {};
		return `<p class="hl-lead">分别管理蜂窝侧和 USB 侧的入站连接。更多来源、端口和转发条件可在「通信规则」中设置。</p>`
			+ section('入站', card(row('允许蜂窝侧 IPv4 Ping', pg.sw(ping, { attr: 'id="pingSw"' }), '允许从蜂窝网络 Ping 本机的 IPv4 地址。') +
                row('拦截 USB 侧 IPv6 Ping', pg.sw(blockUsb6, { attr: 'id="usb6Sw"' }), '仅拦截 USB 设备发给本机的 IPv6 回显请求，不影响转发和邻居发现。') +
                row('蜂窝侧默认入站策略', `<span class="hl-muted">${{ REJECT: '全部拒绝', DROP: '全部丢弃', ACCEPT: '全部接受' }[uci.sections('firewall', 'zone').find(z => z.name === 'wan')?.input] || '—'}</span>`, '具体放行条件请查看通信规则。')))
			+ advanced('adv-traffic','展开后可在列表下方添加规则，或编辑已有条目。', note('USB 连接的电脑属于 usbmgmt 区域。要匹配发给通信壳本机的流量，请将目标设为本设备。') + '<div id="ruleBox"></div>', '通信规则')
            + section('端口转发', card('<div id="fwd"></div>'), btn('添加…', 'outline', 'id="fwdAdd"'))
			+ section('DMZ', card(row('DMZ 主机', pg.sw({ get: () => dOn ? '1' : '0', set: noop }, { attr: 'data-reveal="dmz" id="dmzSw"' }), '没被端口转发处理的 TCP、UDP 入站连接，全部转给一台电脑') +
				reveal('dmz', dOn, row('转发到', pg.sel({ get: () => d?.dest_ip || this.to[0]?.[0] || '', set: noop }, this.to.length ? this.to : [['', '还没有设备连上来']], { attr: 'id="dmzTo"' }), '这台电脑会直接暴露在蜂窝网络上，请确认它自己开着防火墙'))))
			+ note('多数蜂窝网络给的是运营商内网 IPv4(比如 10.x.x.x)，外面连不进来，端口转发和 DMZ 只在拿到公网 IPv4 时才有用。被转发的电脑最好先在<a href="' + hl.url('network/lan') + '">局域网</a>里固定地址。')
			+ advanced('adv-fw', '区域、NAT、IP 集、规则文件与流量卸载', tabs([
				['常规', card(
					row('全锥形 NAT', pg.sw(F + 'fullcone'), '只作用于 IPv4，游戏、P2P 打洞更容易成功；IPv6 是公网地址直连，不经过 NAT') +
					row('软件流量卸载', pg.sw(softFlow), '加速已建立的转发连接。USB 的 PAMU3 加速由 USB 模式单独控制。') +
                    row('SYN-flood 防御', pg.sw(syn)) + row('丢弃无效数据包', pg.sw(F + 'drop_invalid')) +
					row('默认入站 / 出站 / 转发', `<div class="ctl-group sel-3">${pol('input')}${pol('output')}${pol('forward')}</div>`, '不属于任何区域的流量怎么处理'))],
				['区域', '', { lazy: p => hl.embed(p, 'firewall/zones', m => hl.dropSections(m, 'defaults')) }],
				['NAT 规则', '', { lazy: p => hl.embed(p, 'firewall/snats') }],
				['IP 集', '', { lazy: p => hl.embed(p, 'firewall/ipsets') }],
				['规则文件', card(row('nftables 规则片段', '<span class="hl-muted">/etc/nftables.d/</span>', '普通规则请在上方「通信规则」中添加。原始 .nft 文件需通过 SSH 管理。') + row('实际生效的规则', more('status/nftables', '查看')))]
			]));
	},
	async beforeSave(pg) {
		/* 通信规则表里也有「启用」:先存它,再写 Ping 开关,免得旧值盖回来 */
		const changed = ['#pingSw','#usb6Sw'].some(id => pg.dirty.has($(id,pg.root).dataset.b)), rm = $('#ruleBox .cbi-map', pg.root); if (changed && rm && pg.native.has(rm)) { await dom.callClassMethod(rm, 'save'); pg.native.delete(rm); }
		const s = $('#dmzSw', pg.root), t = $('#dmzTo', pg.root); if (!pg.dirty.has(s.dataset.b) && !pg.dirty.has(t.dataset.b)) return true;
		if (hl.ctlVal(s) === '1') { if (!t.value) { hl.toast('先选一台要转发到的电脑'); return false; }
			if (!uci.get('firewall', DMZ)) uci.add('firewall', 'redirect', DMZ);
			Object.entries({ name: 'DMZ', src: 'wan', dest: 'usbmgmt', family: 'ipv4', target: 'DNAT', proto: ['tcp', 'udp'], dest_ip: t.value, reflection: '0' }).forEach(([k, v]) => uci.set('firewall', DMZ, k, v)); uci.unset('firewall', DMZ, 'enabled'); this.last(); }
		else if (uci.get('firewall', DMZ)) uci.set('firewall', DMZ, 'enabled', '0');
		return true;
	},
	/* DMZ 什么都接,必须排在所有端口转发后面 */
	last() { const l = redirects(); if (uci.get('firewall', DMZ) && l.length) { const all = uci.sections('firewall', 'redirect'); if (all[all.length - 1]['.name'] !== DMZ) uci.move('firewall', DMZ, all[all.length - 1]['.name'], true); } },
	saved() { this.track.reset(); this.paint(); },
	bind(root, list, pg) {
		const opener = $('[data-collapse="adv-traffic"]',root), panel = $('#ruleBox',root);
        let loading = false;
        const showRules = async () => {
            if (loading || opener.getAttribute('aria-expanded') !== 'true') return;
            loading = true;
            if (!(await hl.embed(panel,'firewall/rules'))) loading = false;
        };
        opener.addEventListener('hl-collapse',showRules);
        showRules();
        this.track = pg.track('firewall', 'redirect'); const box = $('#fwd', root), name = ip => this.to.find(t => t[0] === ip)?.[1].replace(/\([\d.]+\)$/, '');
		this.paint = () => { const l = redirects(); box.innerHTML = l.length ? table(['名称', '外部端口', '转发到', '内部端口', '协议', '启用', ''], l.map(r => [esc(r.name || '未命名'), esc(r.src_dport || '全部'), name(r.dest_ip) ? `${esc(name(r.dest_ip))}<br><small class="hl-muted">${esc(r.dest_ip)}</small>` : esc(r.dest_ip || '本机'), esc(r.dest_port || r.src_dport || '全部'), esc(protoText(r)), hl.swH(on(r), `data-en="${esc(r['.name'])}" aria-label="启用"`), btn('编辑…', 'ghost', `data-ed="${esc(r['.name'])}"`)]), [1, 3]) : '<div class="hl-row"><span class="hl-muted">还没有端口转发</span></div>'; hl.bindControls(box, null); };
		this.paint();
		box.addEventListener('hl-change', e => { const s = e.target.dataset.en; if (!s) return; e.target.getAttribute('aria-checked') === 'true' ? uci.unset('firewall', s, 'enabled') : uci.set('firewall', s, 'enabled', '0'); this.track(); });
		const edit = r => { const sid = r?.['.name'], pk = r ? L.toArray(r.proto).join(' ').toLowerCase().split(/\s+/).filter(Boolean).sort().join(' ') || 'tcp udp' : 'tcp udp', opts = [...this.to, ['*', '手动填写…']], known = !r || this.to.some(t => t[0] === r.dest_ip);
			hl.dialog({ title: r ? '编辑端口转发' : '添加端口转发', ok: '确定', body: `<div class="hl-card">${row('名称', hl.inpH(r?.name, '例如 BT 下载', 'text', 'data-n'))}${row('协议', hl.selH(PROTO, pk, 'data-p'))}${row('外部端口', hl.inpH(r?.src_dport, '51413 或 8000-8010', 'text', 'data-o'))}${row('转发到', `<div class="ctl-group">${hl.selH(opts, known ? r?.dest_ip || opts[0][0] : '*', 'data-t')}${hl.inpH(r?.dest_ip, '192.168.66.20', 'text', `data-ip ${known && this.to.length ? 'hidden' : ''}`)}</div>`)}${row('内部端口', hl.inpH(r?.dest_port, '不填 = 和外部端口一样', 'text', 'data-i'))}</div>${r ? `<div class="ctl-group">${btn('更多选项…', 'ghost', 'data-more')}${btn('删除', 'danger', 'data-del')}</div>` : ''}`,
				onOpen: (d, done) => { const t = $('[data-t]', d), ip = $('[data-ip]', d); t.onchange = () => { ip.hidden = t.value !== '*'; if (!ip.hidden) ip.focus(); };
					if (!r) return; $('[data-del]', d).onclick = () => { uci.remove('firewall', sid); this.track(); this.paint(); done(true); };
					/* 源地址、NAT 环回、日志这些少用的选项:打开 LuCI 自己的编辑框 */
					$('[data-more]', d).onclick = e => hl.run(e.currentTarget, async () => { pg.clean(); const tmp = document.createElement('div'), m = await hl.embed(tmp, 'firewall/forwards'); done(true); hl.modalClosed().then(() => pg.reload()); await m.children.find(s => s.sectiontype === 'redirect').renderMoreOptionsModal(sid); }); },
				onOk: d => { const f = k => $(`[data-${k}]`, d), ip = f('t').value === '*' ? f('ip').value.trim() : f('t').value, n = hosts.net(), o = f('o').value.trim(), i = f('i').value.trim(), all = pk === 'all' && f('p').value === 'all';
					const ok = [hl.check(f('n'), null, false), all || hl.check(f('o'), null, false, port), hl.check(f('i'), null, true, port), f('t').value !== '*' || hl.check(f('ip'), 'ip4addr("nomask")', false, v => hosts.inNet(v, n) && v !== n.ip || '要填 USB 网络里的一台电脑')];
					if (!ok.every(Boolean)) return false;
					const protos = f('p').value.split(' '), span = v => v.split(/[:-]/).map(Number), hit = redirects().find(x => x['.name'] !== sid && on(x) && x.src_dport && protos.some(p => protoText(x).toLowerCase().includes(p)) && (() => { const [a, b = a] = span(o), [c, e = c] = span(x.src_dport); return a <= e && c <= b; })());
					if (hit) throw new Error(`外部端口和「${hit.name || '未命名'}」重复了`);
					const id = sid || uci.add('firewall', 'redirect'); Object.entries({ name: f('n').value.trim(), src: r?.src || 'wan', dest: 'usbmgmt', target: 'DNAT', family: 'ipv4', proto: protos, src_dport: o.replace(':', '-'), dest_ip: ip }).forEach(([k, v]) => uci.set('firewall', id, k, v));
					i ? uci.set('firewall', id, 'dest_port', i.replace(':', '-')) : uci.unset('firewall', id, 'dest_port'); if (!sid) this.last(); this.track(); this.paint(); } }); };
		box.addEventListener('click', e => { const b = e.target.closest('[data-ed]'); if (b) edit(uci.get('firewall', b.dataset.ed)); });
		$('#fwdAdd', root).onclick = () => edit(null);
	}
});
