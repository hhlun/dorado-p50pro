'use strict';
'require baseclass';
'require rpc';
'require fs';
'require uci';

/* USB 口上的电脑:DHCP 租约 + 邻居表 + 已设的固定地址,合成一张表(局域网、防火墙共用) */
const leases = rpc.declare({ object: 'luci-rpc', method: 'getDHCPLeases', expect: { '': {} } });
const hints = rpc.declare({ object: 'luci-rpc', method: 'getHostHints', expect: { '': {} } });
const macs = h => L.toArray(h.mac).join(' ').split(/\s+/).filter(Boolean).map(m => m.toUpperCase());
const num = ip => ip.split('.').reduce((a, x) => a * 256 + +x, 0);
const net = () => { const raw = String(L.toArray(uci.get('network', 'usbmgmt', 'ipaddr'))[0] || '192.168.66.1'), [ip, bits] = raw.split('/'), mask = uci.get('network', 'usbmgmt', 'netmask');
	const n = bits ? +bits : mask ? mask.split('.').map(x => (+x).toString(2)).join('').replace(/0/g, '').length : 24, size = 2 ** (32 - n), base = Math.floor(num(ip) / size) * size; return { ip, bits: n, size, base }; };
const ipOf = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');

return baseclass.extend({
	macs, num, net, ipOf,
	inNet: (ip, n = net()) => num(ip) > n.base && num(ip) < n.base + n.size - 1,
	async list() {
		const [ls, hh, nb] = await Promise.all([L.resolveDefault(leases(), {}), L.resolveDefault(hints(), {}), L.resolveDefault(fs.exec('/sbin/ip', ['-4', '-j', 'neigh', 'show']), {})]), map = new Map();
		(ls.dhcp_leases || []).forEach(l => { if (l.macaddr) map.set(l.macaddr.toUpperCase(), { mac: l.macaddr.toUpperCase(), ip: l.ipaddr, name: l.hostname, expires: l.expires, lease: true }); });
		let n = []; try { n = JSON.parse(nb.stdout || '[]'); } catch (e) {}
		n.filter(x => x.dev === 'br-usb' && x.lladdr && !(x.state || []).includes('FAILED')).forEach(x => { const k = x.lladdr.toUpperCase(), o = map.get(k) || { mac: k, ip: x.dst }; o.online = true; map.set(k, o); });
		map.forEach(o => { if (!o.name || o.name === '*') o.name = hh[o.mac]?.name || ''; });
		return [...map.values()];
	}
});
