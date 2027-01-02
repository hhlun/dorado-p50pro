'use strict';
'require udx';
'require hl';
'require hl.cell as cell';

const { card, row, kv, section, tabs, btn, badge, state, table, esc, $, $$ } = hl;
const QUICK = ['AT', 'AT+CFUN?', 'AT+CPIN?', 'AT+COPS?', 'AT+CSQ', 'AT+SPIMEI?', 'AT+CCID', 'AT+CIMI', 'AT+SPLBAND=0', 'AT+SPLBAND=3', 'AT+SPFORCEFRQ=12,3', 'AT+SPFORCEFRQ=16,3', 'AT+CGDCONT?', 'AT+CGEQOSRDP'];
const luhn = v => { if (!/^\d{15}$/.test(v)) return '填 15 位数字'; let s = 0; for (let i = 0; i < 15; i++) { const n = +v[i] * (i % 2 ? 2 : 1); s += Math.floor(n / 10) + n % 10; } return s % 10 ? '校验位不对(Luhn 校验未通过)' : true; };
const run = x => x === 'ready' ? state('运行中') : x ? state(esc(x), 'err') : '—';

/* SIM 卡自带的菜单。文字都来自卡片，一律转义；后端一步一步给出 view，页面只负责画和回答 */
const STK = { waiting: '正在等卡片回应…', removed: '这张卡撤掉了自己的菜单', none: '这张卡没有给出菜单', error: '读取失败' };
const STK_ASK = { 0x10: '打电话', 0x11: '发送业务指令', 0x12: '发送业务指令', 0x13: '发短信', 0x15: '打开网页', 0x20: '响铃', 0x40: '自己联网' };
const STK_ERR = { 'cannot read': '卡片认不出这些字，请换成英文、数字或常用符号', 'Only digits': '这里只能填数字、* 和 #', 'wrong length': '长度不对', 'too long': '太长了', 'moved on': '这一步已经过去了', 'has changed': '卡片的菜单变了，请重新点', 'not ready': 'SIM 卡还没准备好', 'rejected': '卡片没有接受，请稍后再试', 'Another': '正忙着别的事，请稍后再试' };
const stkLine = h => `<div class="hl-row"><span class="hl-muted">${h}</span></div>`;
const stkItem = (x, i) => `<div class="hl-row hl-row-link" role="button" tabindex="0" data-item="${x.id}"><div class="hl-row-label"><span>${esc(x.text || `第 ${i + 1} 项`)}</span></div><span class="stk-go">${hl.IC.chev}</span></div>`;
const stkView = k => {
	k = k || {}; const v = k.view, n = k.notice, open = v && !v.answered, menu = k.state === 'menu' ? k.items || [] : [];
	const name = n && STK_ASK[n.type], said = n && (n.refused || n.text) ? stkLine(n.refused ? `卡片想${name || '用一个这里没有的功能'}，已拒绝${n.text ? '：' + esc(n.text) : ''}` : `${name ? '卡片正在' + name + '：' : ''}${esc(n.text)}`) : '';
	const text = v?.text ? `<div class="hl-row"><span class="stk-text">${esc(v.text)}</span></div>` : '', b = (t, a, val = '') => btn(t, '', `data-act="${a}" data-val="${val}"`), end = h => `<div class="hl-row"><span></span><div class="hl-row-control">${h}</div></div>`;
	let body;
	if (k.busy) body = hl.spinBox(STK.waiting);
	else if (!v) body = menu.length ? menu.map(stkItem).join('') : stkLine((STK[k.state] || '正在等 SIM 卡就绪') + (k.state === 'error' && k.error ? '：' + esc(k.error) : ''));
	else if (v.kind === 'select') body = v.items.map(stkItem).join('');
	else if (v.kind === 'text') body = text + end(b('确定', 'ok') + (open ? b('取消', 'end') : ''));
	else if (v.kind === 'yesno') body = text + end(b('是', 'ok', '1') + b('否', 'ok', '0'));
	else body = text + row(v.digits ? '填数字' : '填内容', hl.inpH(v.fill || '', v.max === 1 ? '1 位' : v.min === v.max ? `${v.max} 位` : v.min ? `${v.min}–${v.max} 位` : `最多 ${v.max} 位`, v.hidden ? 'password' : 'text', `id="stkV" autocomplete="off" spellcheck="false" maxlength="${v.max}"${v.digits ? ' inputmode="tel"' : ''}`)) + end((v.help ? b('说明', 'help') : '') + b('确定', 'ok'));
	return section(esc(v?.title || k.title || '卡片菜单'), card(said + body), open ? `<div class="hl-row-flex">${b('返回', 'back')}${b('退出', 'end')}</div>` : k.busy || v ? '' : btn('重新读取', '', 'data-act="read"'));
};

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
			['SIM 工具箱', '<div id="stkL"></div>' + hl.note('这些内容由 SIM 卡提供。点选以后，卡片可能会自己发短信，运营商也许会收费；想打电话的一律拒绝。')],
			['平台信息', section('板级信息', card(kv([['型号', esc(udx.value(b.model))], ['板卡名称', esc(udx.value(b.board_name))], ['系统', esc(udx.value(b.system))], ['固件版本', esc(hl.firmware(rel))], ['内核', esc(udx.value(b.kernel))], ['目标', esc(udx.value(rel.target))]])))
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
		/* SIM 工具箱 */
		const sl = $('#stkL', root); let stkNow = null, stkBusy = false, stkSeq = 0;
		const stk = k => { stkNow = k || {}; const h = stkView(k); if (sl._h === h) return; sl._h = h; sl.innerHTML = h; $('#stkV', sl)?.focus({ preventScroll: true }); };
		const stkLoad = () => { const n = stkSeq; return cell.status().then(c => { if (n === stkSeq && !stkBusy) stk(c.stk); }); };
		const stkDo = async (op, args) => {
			if (stkBusy) return; stkBusy = true; stkSeq++; const before = stkNow; stk({ ...before, view: null, notice: null, busy: true });
			try { const r = await udx.execute(op, args); stkBusy = false; stk(r); }
			catch (e) { stkBusy = false; const t = String(e?.message || e); hl.toast(Object.entries(STK_ERR).find(([m]) => t.includes(m))?.[1] || '没有成功：' + t, 5000); stk(before); if (!/cannot read|Only digits|wrong length|too long/.test(t)) stkLoad().catch(() => {}); }
		};
		const stkGo = el => {
			const v = stkNow?.view, id = Number(el.dataset.item), act = el.dataset.act;
			if (act === 'read') return stkDo('stk_read', {});
			if (id) return v ? stkDo('stk_reply', { view: v.id, action: 'ok', value: String(id) }) : stkDo('stk_select', { id });
			const inp = $('#stkV', sl), ask = act === 'ok' && inp, value = ask ? inp.value : el.dataset.val || '', len = [...value].length;
			if (ask && (len < v.min || len > v.max)) { inp.setAttribute('aria-invalid', 'true'); return hl.toast(v.min === v.max ? `要填 ${v.max} 位` : `要填 ${v.min} 到 ${v.max} 位`); }
			if (v) { if (ask) v.fill = v.hidden ? '' : value; return stkDo('stk_reply', { view: v.id, action: act, value }); }
		};
		sl.onclick = e => { const el = e.target.closest('[data-item],[data-act]'); if (el) stkGo(el); };
		sl.onkeydown = e => { if (e.isComposing) return; if (e.target.id === 'stkV') { if (e.key === 'Enter') stkGo($('[data-act="ok"]', sl)); } else if (e.target.dataset.item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); stkGo(e.target); } };
		stk(); stkLoad().catch(() => {}); pg.poll(() => sl.closest('.tabpanel').hidden ? null : stkLoad(), 3);
		/* IMEI */
		const s = $('#imS', root), v = $('#imV', root), w = $('#imW', root); let ids = [];
		const show = r => { ids = r.identities || []; $('#imL', root).innerHTML = ids.length ? kv(ids.map(x => ['IMEI ' + x.slot, esc(x.imei)])) : '<div class="hl-row"><span class="hl-muted">基带没有返回 IMEI</span></div>'; s.innerHTML = ids.map(x => `<option value="${esc(x.slot)}">IMEI ${esc(x.slot)}</option>`).join('') || '<option value="">先读取</option>'; s.disabled = ids.length < 2; w.disabled = !ids.length; };
		$('#imR', root).onclick = e => hl.run(e.currentTarget, () => udx.execute('imei_read', {}).then(show), '已读取');
		w.onclick = () => { if (!hl.check(v, null, false, luhn)) return; const old = ids.find(x => String(x.slot) === s.value); hl.confirm('写入 IMEI?', `IMEI ${esc(s.value)}:${esc(old?.imei || '—')} → ${esc(v.value.trim())}。会写进基带，可能影响入网。请先记下原来的号码。`, '写入', true, () => udx.execute('imei_write', { slot: Number(s.value), imei: v.value.trim() }).then(r => { show(r); v.value = ''; hl.toast('已写入'); })); };
	}
});
