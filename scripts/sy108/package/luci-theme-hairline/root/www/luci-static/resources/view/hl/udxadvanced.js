'use strict';
'require udx';
'require hl';

const { card, row, kv, section, tabs, btn, badge, state, table, esc, $, $$ } = hl;
const QUICK = ['AT', 'AT+CFUN?', 'AT+CPIN?', 'AT+COPS?', 'AT+CSQ', 'AT+SPIMEI?', 'AT+CCID', 'AT+CIMI', 'AT+SPLBAND=0', 'AT+SPLBAND=3', 'AT+SPFORCEFRQ=12,3', 'AT+SPFORCEFRQ=16,3', 'AT+CGDCONT?', 'AT+CGEQOSRDP'];
const luhn = v => { if (!/^\d{15}$/.test(v)) return '填 15 位数字'; let s = 0; for (let i = 0; i < 15; i++) { const n = +v[i] * (i % 2 ? 2 : 1); s += Math.floor(n / 10) + n % 10; } return s % 10 ? '校验位不对(Luhn 校验未通过)' : true; };
const run = x => x === 'ready' ? state('运行中') : x ? state(esc(x), 'err') : '—';

return hl.page({
	load: () => udx.getStatus().catch(() => ({})),
	html: (pg, d) => {
		const b = d.board || {}, r = d.runtime || {}, bt = d.boot || {}, rel = b.release || {}, vol = [...(d.ubi || [])].sort((x, y) => x.device.localeCompare(y.device, 'en', { numeric: true }));
		return `<p class="hl-lead">平时用不到的硬件功能都收在这里。</p>` + tabs([
			['AT 终端', section('AT 终端', card(
				row('快捷指令', hl.selH(QUICK, 'AT', 'id="atQ"')) +
				row('AT 指令', `<div class="ctl-group">${hl.inpH('AT', 'AT…', 'text', 'id="atC" autocomplete="off" spellcheck="false" style="width:220px;font-family:var(--mono)"')}${btn('执行', 'primary', 'id="atGo"')}</div>`) +
				row('超时', hl.selH([['5', '5 秒'], ['10', '10 秒'], ['30', '30 秒'], ['60', '60 秒'], ['120', '120 秒']], '10', 'id="atT"')) +
				'<pre class="mono-box" id="atO" aria-live="polite" style="border-top:1px solid var(--line-soft)"><span class="hl-muted">回读结果会显示在这里</span></pre>'), btn('清空', 'ghost', 'id="atX"'))],
			['IMEI', section('IMEI', card('<div id="imL"><div class="hl-row"><span class="hl-muted">点「读取」从基带读出当前的 IMEI</span></div></div>' +
				row('写入 IMEI', `<div class="ctl-group">${hl.selH([['', '先读取']], '', 'id="imS" disabled style="width:120px"')}${hl.inpH('', '输入 15 位 IMEI', 'text', 'id="imV" inputmode="numeric" maxlength="15" style="width:200px"')}${btn('写入', 'danger', 'id="imW" disabled')}</div>`, '写入前会做 Luhn 校验;仅在你清楚后果时使用')), btn('读取', '', 'id="imR"'))],
			['平台信息', section('板级信息', card(kv([['型号', esc(udx.value(b.model))], ['板卡名称', esc(udx.value(b.board_name))], ['系统', esc(udx.value(b.system))], ['固件版本', esc(udx.value(rel.description))], ['内核', esc(udx.value(b.kernel))], ['目标', esc(udx.value(rel.target))]])))
				+ section('平台服务', card(kv([['核心服务', run(r.core)], ['基带服务', run(r.baseband)], ['CP/NV 错误', r.cpnv_error == null ? '—' : r.cpnv_error === 0 ? '无' : esc(r.cpnv_error)]])))
				+ section('DDR 时钟', card(row('DDR 由固件自动管理', badge('只读'), '这里只做监控，不提供调节') + '<div id="ddr"></div>'))
				+ section('启动信息', card(kv([['启动策略', esc(udx.value(bt.policy))], ['启动目标', esc(udx.value(bt.target))], ['根文件系统', esc(udx.value(r.root))], ['根标记', esc(udx.value(bt.root_marker))]])))
				+ section('UBI 卷', card(vol.length ? table(['卷', '名称', '大小'], vol.map(u => [esc(u.device), esc(u.name), hl.fmtBytes(u.data_bytes)]), [2]) : '<div class="hl-row"><span class="hl-muted">读不到</span></div>'))]
		]);
	},
	bind(root, d0, pg) {
		const ddr = d => { const x = (d.ddr || [])[0] || {}, mhz = h => Math.round(h / 1e6), h = kv([['当前频率', x.current_hz ? mhz(x.current_hz) + ' MHz' : '—'], ['可用频率', String(x.available_frequencies || '').split(/\s+/).filter(Boolean).map(mhz).join(' · ') + ' MHz'], ['调节方式', '固件自动(DVFS)']]), b = $('#ddr', root); if (b._h !== h) { b._h = h; b.innerHTML = h; } };
		ddr(d0); pg.poll(() => $('#ddr', root).closest('.tabpanel').hidden ? null : udx.getStatus().then(ddr), 5);
		/* AT 终端 */
		const c = $('#atC', root), o = $('#atO', root), go = $('#atGo', root), out = h => { if ($('.hl-muted', o)) o.innerHTML = ''; o.insertAdjacentHTML('beforeend', (o.innerHTML ? '\n\n' : '') + h); o.scrollTop = o.scrollHeight; };
		$('#atQ', root).onchange = e => { c.value = e.target.value; };
		$('#atX', root).onclick = () => { o.innerHTML = '<span class="hl-muted">回读结果会显示在这里</span>'; };
		const send = async () => { const w = c.value.trim(); if (!w || go.disabled) return; const old = go.innerHTML; go.disabled = true; go.innerHTML = '<span class="spin"></span>执行';
			const ok = t => esc(t.trim()).replace(/(^|\n)OK$/, '$1<span class="ok">OK</span>').replace(/(^|\n)((?:\+CM[ES] )?ERROR[^\n]*)$/, '$1<span class="err">$2</span>');
			try { const r = await udx.execute('at_debug', { command: w, timeout: Number($('#atT', root).value) }); out(`<b>&gt; ${esc(w)}</b>\n${ok(r.response || '')}`); }
			catch (e) { out(`<b>&gt; ${esc(w)}</b>\n${e.result?.response ? ok(e.result.response) + '\n' : ''}<span class="err">${esc(e.message)}</span>`); } finally { go.disabled = false; go.innerHTML = old; } };
		go.onclick = send; c.onkeydown = e => { if (e.key === 'Enter') send(); };
		/* IMEI */
		const s = $('#imS', root), v = $('#imV', root), w = $('#imW', root); let ids = [];
		const show = r => { ids = r.identities || []; $('#imL', root).innerHTML = ids.length ? kv(ids.map(x => ['IMEI ' + x.slot, esc(x.imei)])) : '<div class="hl-row"><span class="hl-muted">基带没有返回 IMEI</span></div>'; s.innerHTML = ids.map(x => `<option value="${esc(x.slot)}">IMEI ${esc(x.slot)}</option>`).join('') || '<option value="">先读取</option>'; s.disabled = ids.length < 2; w.disabled = !ids.length; };
		$('#imR', root).onclick = e => hl.run(e.currentTarget, () => udx.execute('imei_read', {}).then(show), '已读取');
		w.onclick = () => { if (!hl.check(v, null, false, luhn)) return; const old = ids.find(x => String(x.slot) === s.value); hl.confirm('写入 IMEI?', `IMEI ${esc(s.value)}:${esc(old?.imei || '—')} → ${esc(v.value.trim())}。会写进基带，可能影响入网。请先记下原来的号码。`, '写入', true, () => udx.execute('imei_write', { slot: Number(s.value), imei: v.value.trim() }).then(r => { show(r); v.value = ''; hl.toast('已写入'); })); };
	}
});
