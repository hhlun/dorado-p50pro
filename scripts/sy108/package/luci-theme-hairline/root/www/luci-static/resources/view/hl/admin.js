'use strict';
'require rpc';
'require fs';
'require uci';
'require hl';

const { card, row, rowStack, section, reveal, btn, note, esc, $, $$ } = hl;
const setPw = rpc.declare({ object: 'luci', method: 'setPassword', params: ['username', 'password'], expect: { result: false } });
const KEYS = '/etc/dropbear/authorized_keys', D = 'dropbear.main.', B = { on: 'on', off: 'off', def: 'on' };
const KEY_RE = /(ssh-rsa|ssh-dss|ssh-ed25519|ecdsa-sha2-nistp\d+|sk-ecdsa-sha2-nistp256@openssh\.com|sk-ssh-ed25519@openssh\.com) +([A-Za-z0-9+/=]+)(?: +(.*))?$/;
const TYPES = { 'ssh-rsa': 'RSA', 'ssh-dss': 'DSA', 'ssh-ed25519': 'ED25519' };
/* 公钥里开头就写着自己的类型,对得上才算有效 */
function parseKey(line) {
	const m = line.trim().match(KEY_RE); if (!m) return null; let raw; try { raw = atob(m[2]); } catch (e) { return null; }
	const n = (raw.charCodeAt(0) << 24) | (raw.charCodeAt(1) << 16) | (raw.charCodeAt(2) << 8) | raw.charCodeAt(3); if (raw.substr(4, n) !== m[1]) return null;
	return { line: line.trim(), type: TYPES[m[1]] || m[1].replace(/^sk-|@openssh\.com$/g, '').toUpperCase(), name: m[3] || '未命名公钥', short: m[2].length > 40 ? m[2].slice(0, 16) + '…' + m[2].slice(-16) : m[2] };
}

return hl.page({
	configs: ['dropbear', 'network', 'uhttpd'],
	load: () => L.resolveDefault(fs.read(KEYS), '').then(t => ({ lines: (t || '').split('\n').map(l => l.trim()).filter(Boolean) })),
	html(pg, d) {
		const nets = uci.sections('network', 'interface').map(s => s['.name']).filter(n => n !== 'loopback'), names = { usbmgmt: 'USB(usbmgmt)', wan: '蜂窝 IPv4(wan)', wan6: '蜂窝 IPv6(wan6)' };
		const on = uci.get('dropbear', 'main', 'enable') !== '0', keys = d.lines.map((l, i) => [parseKey(l), i]).filter(k => k[0]), more = uci.sections('dropbear', 'dropbear').length > 1;
		/* HTTPS:关着的时候两种地址里只有 http 能用。跳转只在正用 https 打开时能开(证明它是通的),关 https 只在用 http 打开时能关,免得把自己关在门外 */
		const web = L.toArray(uci.get('uhttpd', 'main', 'listen_https')).length > 0, sec = location.protocol === 'https:', jump = hl.truthy(uci.get('uhttpd', 'main', 'redirect_https'));
		const webSet = v => { if (v === '1') { uci.set('uhttpd', 'main', 'listen_https', ['0.0.0.0:443', '[::]:443']); if (jump && !web) uci.set('uhttpd', 'main', 'redirect_https', '0'); } else { uci.unset('uhttpd', 'main', 'listen_https'); if (jump) uci.set('uhttpd', 'main', 'redirect_https', '0'); } };
		/* 固件里 Interface 可以是列表;多于一个时原样显示 */
		return section('网页登录', card(
				row('新密码', pg.inp({ get: () => '', set: () => {} }, { input: 'password', ph: '新密码', attr: 'id="pw1" autocomplete="new-password"' }), '登录这个网页和 SSH 用的都是这个密码') +
				row('确认密码', pg.inp({ get: () => '', set: () => {} }, { input: 'password', ph: '再输入一次', attr: 'id="pw2" autocomplete="new-password"' })) +
				row('HTTPS 访问', pg.sw({ get: () => web ? '1' : '0', set: webSet }, { attr: 'data-reveal="https"', disabled: sec }), sec ? '现在正用 HTTPS 打开。想关掉的话，先关掉自动跳转，再从 http:// 进来' : '证书由设备自己生成，浏览器第一次打开会提示不安全。原来的 http:// 照常能用') +
				reveal('https', web,
					row('自动跳转到 HTTPS', `<div class="ctl-group">${web && !sec && !jump ? `<a class="hl-btn hl-btn-ghost" href="https://${esc(location.hostname)}${esc(location.pathname)}">用 HTTPS 打开</a>` : ''}${pg.sw('uhttpd.main.redirect_https', { disabled: !sec && (!web || !jump) })}</div>`, sec || jump ? '用 http:// 打开时自动转到 https://' : web ? '先用 HTTPS 打开一次，确认进得来，就能开了' : '保存并应用后，用 HTTPS 打开一次就能开了') +
					(web ? row('证书', btn('下载', 'ghost', 'id="crt"'), '这是本机的公开证书。请核对证书指纹后再决定是否信任。') : ''))))
			+ section('SSH 访问', card(
				row('启用 SSH', pg.sw(D + 'enable', { def: '1', attr: 'data-reveal="ssh" id="sshOn"' }), '用终端登录这台设备，也能用 SCP 传文件') +
				reveal('ssh', on,
					row('端口', pg.inp(D + 'Port', { type: 'port', input: 'number', ph: '22' })) +
					row('监听接口', pg.sel({ get: () => L.toArray(uci.get('dropbear', 'main', 'Interface')).join(' '), set: v => { v ? uci.set('dropbear', 'main', 'Interface', v) : uci.unset('dropbear', 'main', 'Interface'); } }, [['', '全部接口'], ...nets.map(n => [n, names[n] || n])]), '只在 USB 上监听，蜂窝网络那一侧就连不进来') +
					row('允许密码登录', pg.sw(D + 'PasswordAuth', { ...B, attr: 'id="sshPw"' })) +
					row('允许 root 用密码登录', pg.sw(D + 'RootPasswordAuth', { ...B, attr: 'id="sshRoot"' })) +
					row('网关端口', pg.sw(D + 'GatewayPorts', { on: 'on', off: 'off', def: 'off' }), '允许其他主机连接本机的 SSH 转发端口') +
					keys.map(([k, i]) => row(`公钥 · ${esc(k.name)}`, btn('删除', 'danger', `data-del="${i}"`), `${k.type} · ${esc(k.short)}`)).join('') +
					rowStack('添加公钥', `<div class="hl-stack">${hl.areaH('', '粘贴 OpenSSH 格式的公钥(ssh-ed25519 AAAA… 或 ssh-rsa …),也可以把公钥文件拖进来', 3, 'id="newKey" spellcheck="false" style="font-family:var(--mono);font-size:13px"')}<div class="ctl-group">${btn('添加公钥', 'primary', 'id="addKey"')}</div></div>`, '加了公钥，就能不输密码直接登录'))))
			+ (more ? note('配置里还有别的 SSH 实例，这里只显示主实例。') : '');
	},
	/* 密码不是 UCI 配置,和 SSH 设置一起在保存时写入 */
	beforeSave(pg) {
		const a = $('#pw1', pg.root), b = $('#pw2', pg.root); if (!a.value && !b.value) return true;
		return hl.check(b, null, false, v => v === a.value.trim() || '两次输入的密码不一样') && hl.check(a, null, false);
	},
	async onSave(pg) {
		const a = $('#pw1', pg.root), b = $('#pw2', pg.root); if (!a.value) return;
		if (!(await setPw('root', a.value.trim()))) throw new Error('密码没有改成'); a.value = b.value = ''; hl.toast('登录密码已更改');
	},
	bind(root, d, pg) {
		const write = lines => { pg.clean(); return fs.write(KEYS, lines.join('\n') + (lines.length ? '\n' : ''), 384).then(() => pg.reload()); }, hasKey = d.lines.some(parseKey);
		$('#sshOn', root).guard = on => on || hl.confirm('关闭 SSH?', '关掉后只能通过这个网页管理设备。保存并应用后生效，已经连着的 SSH 会话会断开。', '关闭 SSH', true);
		['#sshPw', '#sshRoot'].forEach(s => $(s, root).guard = on => on || hasKey || hl.confirm('还没有添加公钥', '现在关掉密码登录，就没有办法用 SSH 登录这台设备了。', '仍然关闭', true));
		const crt = $('#crt', root); if (crt) crt.onclick = e => hl.run(e.currentTarget, async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(await fs.read_direct('/etc/uhttpd.crt', 'blob')); a.download = 'dorado.crt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
		$$('[data-del]', root).forEach(b => b.onclick = () => hl.confirm('删除这个公钥?', `「${esc(parseKey(d.lines[b.dataset.del]).name)}」删除后不能再用它登录。`, '删除', true, () => write(d.lines.filter((x, i) => i !== +b.dataset.del))));
		const box = $('#newKey', root);
		box.ondragover = e => e.preventDefault(); box.ondrop = async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) box.value = (await f.text()).trim(); };
		$('#addKey', root).onclick = e => hl.run(e.currentTarget, async () => {
			const adds = box.value.split('\n').map(x => x.trim()).filter(Boolean); if (!adds.length || !adds.every(parseKey)) throw new Error('公钥格式不对');
			const fresh = adds.filter(x => !d.lines.includes(x)); if (!fresh.length) throw new Error('这个公钥已经加过了'); await write([...d.lines, ...fresh]); hl.toast('已添加公钥');
		});
	}
});
