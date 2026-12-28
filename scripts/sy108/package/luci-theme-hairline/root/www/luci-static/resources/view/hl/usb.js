'use strict';
'require uci';
'require udx';
'require hl';

const { card, row, kv, section, advanced, state, note, esc, $ } = hl;
const MODES = { ncm: ['NCM(硬件加速)', 'PAMU3 加速;Windows 10 以上、Linux、macOS 推荐'], 'ncm-software': ['NCM(软件模式)', 'CPU 处理;硬件加速不稳定时用'], rndis: ['RNDIS(硬件加速)', 'PAMU3 加速'], 'rndis-software': ['RNDIS(软件模式)', 'CPU 处理;兼容较早的 Windows'], ecm: ['CDC-ECM', 'Linux、macOS 原生支持'] };
const GROUPS = [['NCM', ['ncm', 'ncm-software']], ['RNDIS', ['rndis', 'rndis-software']], ['其他', ['ecm']]];
const SPEED = { 'super-speed-plus': 'SuperSpeed+ 10 Gbit/s', 'super-speed': 'SuperSpeed 5 Gbit/s', 'high-speed': 'High-Speed 480 Mbit/s', 'full-speed': 'Full-Speed 12 Mbit/s' };
const ready = u => !!u && !u.pending && !!MODES[u.profile] && ['0', '1'].includes(String(u.acm));

return hl.page({
	configs: ['udx-usb'],
	load: () => udx.getStatus().then(d => d.usb || {}).catch(() => ({})),
	html(pg, u) {
		const ok = ready(u), sup = Array.isArray(u.profiles) ? u.profiles : Object.keys(MODES), v = x => ({ get: () => x, set: () => {} });
		const groups = GROUPS.map(([g, l]) => [g, l.filter(k => sup.includes(k) || k === u.profile).map(k => [k, ...MODES[k]])]).filter(g => g[1].length);
		return section('USB 状态', card('<div id="uSt"></div>'))
			+ section('USB 模式', card(ok ? row('USB 模式', pg.dd(v(u.profile), 'USB 模式', groups, { attr: 'id="uMode"' }), MODES[u.profile][1], 'usb-mode-row') : row('USB 模式', '<span class="hl-muted">设备正在切换或暂时读不到状态</span>')))
			+ note('<span id="uHint">更改 USB 模式需要重启，连接会短暂断开。</span>')
            + advanced('adv-usb', 'ACM 调试串口', card(row('ACM 认证终端', ok ? pg.sw(v(String(u.acm)), { attr: 'id="uAcm"' }) : hl.swH(false, 'disabled'), '额外增加一个调试串口。只改这一项不用重启，USB 会断开几秒再连上')));
	},
	apply: { text: '应用', async fn(pg) {
		const root = pg.root, mode = $('#uMode', root), sw = $('#uAcm', root);
        if (!mode || !sw) return;
        const p = hl.ctlVal(mode), acm = hl.ctlVal(sw) === '1';
        const now = (await udx.getStatus()).usb;
        if (!ready(now)) throw new Error('USB 状态不可用或正在切换，请稍后再试');
        const changed = u => pg.root !== root || !ready(u) || u.profile !== mode.hlb.orig ||
            String(u.acm) !== sw.hlb.orig || p !== hl.ctlVal(mode) || acm !== (hl.ctlVal(sw) === '1') ||
            (Array.isArray(u.profiles) && p !== u.profile && !u.profiles.includes(p));
        if (changed(now)) throw new Error('设备状态已变，请核对最新设置后再应用');
        if (now.profile === p && (String(now.acm) === '1') === acm) { await pg.reload(); return hl.toast('已经是这个设置'); }
        const boot = now.profile !== p;
        const confirmText = (boot ? MODES[now.profile][0] + ' → ' + MODES[p][0] + '。' : '') +
            'ACM 认证终端将' + (acm ? '开启' : '关闭') + '。' + (boot ? '设备将重启，USB 连接会暂时断开。' : 'USB 会短暂断开后重连。');
        if (!(await hl.confirm(boot ? '应用 USB 设置并重启？' : '应用 ACM 设置？', confirmText, boot ? '应用并重启' : '应用并重连'))) return;
        const latest = (await udx.getStatus()).usb;
        if (changed(latest) || latest.profile !== now.profile || String(latest.acm) !== String(now.acm))
            throw new Error('确认期间设备状态已变，请重新核对');
        const close = hl.busy(boot ? '正在切换 USB 模式' : '正在重新连接 USB', boot ? '设备重启中，连上后这里会自动刷新…' : '稍等几秒…');
		try { await udx.usb(p, acm); close(); await pg.reload(); hl.toast('USB 设置已生效'); } catch (e) { close(); await pg.reload().catch(() => {}); throw e; }
	} },
	bind(root, u0, pg) {
		const box = $('#uSt', root), paint = u => { const h = kv([['连接', u.pending ? state('正在切换', 'pending') : u.state === 'configured' ? state('已连接') : u.state ? state(u.state === 'not attached' ? '没有插到电脑' : esc(u.state), 'off') : '—'], ['USB 速率', esc(SPEED[u.speed] || u.speed || '—')], ['当前模式', esc(MODES[u.profile]?.[0] || u.profile || '—')], ['PAMU3', /\brunning=1\b/.test(u.offload_state || '') ? '运行中' : /\brunning=0\b/.test(u.offload_state || '') ? '未运行' : '—'], ['ACM 认证终端', u.acm == null ? '—' : String(u.acm) === '1' ? '已打开' : '已关闭'], ['设备 MAC', esc(udx.value(u.dev_mac))], ['主机 MAC', esc(udx.value(u.host_mac))], ['序列号', esc(udx.value(u.serial))]]
			.concat(u.result != null && String(u.result) !== '0' ? [['上次切换', state('失败(' + esc(u.result) + ')', 'err')]] : [])); if (box._h !== h) { box._h = h; box.innerHTML = h; } };
		const mode = $('#uMode', root), sw = $('#uAcm', root), hint = $('#uHint', root);
        let live = u0;
        const actions = () => {
            const reboot = mode && hl.ctlVal(mode) !== live.profile;
            this.apply.text = reboot ? '应用并重启' : pg.count ? '应用并重连' : '应用';
            const saved = uci.get('udx-usb','main','profile');
            const msg = !ready(live) ? '正在等待读取 USB 状态…' :
                reboot ? '切换模式会重启设备，USB 连接会暂时断开。' :
                pg.count ? '仅更改 ACM，USB 会短暂断开后重连。' :
                saved && saved !== live.profile && MODES[saved] ? '载入页面时保存的模式为 ' + MODES[saved][0] + '，与当前模式不同。' :
                '更改 USB 模式需要重启，连接会短暂断开。';
            if (hint.textContent !== msg) hint.textContent = msg;
            hl.updateBar();
        };
        const sync = (el, value, set) => {
            const b = el.hlb;
            if (!pg.dirty.has(b.id) && hl.ctlVal(el) !== value) set();
            b.orig = value;
            if (hl.ctlVal(el) === value) pg.dirty.delete(b.id);
        };
        paint(u0); actions();
        root.addEventListener('hl-change', actions);
        pg.poll(async () => {
            const u = (await udx.getStatus()).usb || {};
            if (pg.root !== root) return;
            paint(u);
            if (!ready(u)) { live = u; actions(); return; }
            if (!mode) return pg.draw(u);
            live = u;
            const options = Array.from(mode.querySelectorAll('[role="option"]'));
            const selected = options.find(x => x.dataset.value === u.profile);
            if (!selected && !pg.count) return pg.draw(u);
            if (selected) sync(mode, u.profile, () => {
                options.forEach(o => o.setAttribute('aria-selected', String(o === selected)));
                mode.dataset.value = u.profile;
                $('.hl-dropdown-trigger',mode).textContent = selected.dataset.label;
                const desc = mode.closest('.hl-row')?.querySelector('.hl-row-label small');
                if (desc) desc.textContent = selected.dataset.desc || '';
            });
            sync(sw, String(u.acm), () => sw.setAttribute('aria-checked', String(String(u.acm) === '1')));
            actions();
        }, 5);
    }
});
