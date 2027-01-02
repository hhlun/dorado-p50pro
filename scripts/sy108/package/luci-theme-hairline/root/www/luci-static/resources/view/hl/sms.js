'use strict';
'require udx';
'require hl';
'require menu-hairline as shell';

const { card, row, rowStack, section, advanced, tabs, btn, esc, IC, $, $$ } = hl;
const PEND = 'udx-sms-pending-request', who = r => r.peer || r.number || '未知号码', body = r => r.text ?? r.binary_hex ?? r.decode_error ?? '';
const key = r => r.id != null ? String(r.id) : r.index + ':' + r.pdu_sha256, get = () => Promise.all([L.resolveDefault(udx.getHistory(), {}), L.resolveDefault(udx.getSMS(), {})]);
function when(r) { const t = r.sent_at || r.timestamp || r.received_at; if (t == null) return ''; const d = new Date(typeof t === 'number' ? t * 1000 : t); return isNaN(d) ? String(t) : `${d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '-'}${hl.pad(d.getMonth() + 1)}-${hl.pad(d.getDate())} ${hl.pad(d.getHours())}:${hl.pad(d.getMinutes())}`; }
const SENT = { complete: '已提交给基带', sent: '已提交给基带', failed: '发送失败', pending: '等待确认', uncertain: '结果不确定' };
const line = (r, f) => `<label class="sms-row"><input type="checkbox" class="hl-check" data-k="${esc(key(r))}"><div class="sms-body"><div class="sms-meta"><span class="sms-from">${esc(who(r))}</span><span class="sms-time">${f === 'sent' && r.state && r.state !== 'complete' ? esc(SENT[r.state] || r.state) + ' · ' : ''}${esc(when(r))}</span></div><div class="sms-text">${esc(body(r)).replace(/\n/g, '<br>')}</div></div></label>`;
const pane = (f, tools) => card(`<div class="toolbar"><div class="hl-row-flex"><span class="count" data-count="${f}">正在读取…</span>${f === 'inbox' ? '<span class="hl-tip" id="sCard" role="status" hidden></span>' : ''}</div><div class="hl-row-flex">${tools}${btn('删除所选', 'danger', `data-del="${f}"`)}</div></div><div data-list="${f}"></div>`);

return hl.page({
	load: get,
	html(pg, [h]) {
		const s = h.settings || {}, v = x => ({ get: () => x, set: () => {} });
		return `<div class="hl-collapse" id="sms-new" data-collapsed="true"><div>` + section('写短信', card(row('收件人号码', hl.inpH('', '例如 10086', 'tel', 'id="sNum"')) + rowStack('内容', hl.areaH('', '输入短信内容', 4, 'id="sTxt"'), '<span id="sLen">超过 70 个汉字会拆成多条发送</span>')
				+ row('<span id="sRes" class="hl-muted"></span>', `<div class="ctl-group">${btn('检查发送结果', 'ghost', 'id="sChk"')}${btn(IC.send.replace('<svg', '<svg width="16" height="16"') + ' 发送', 'primary', 'id="sGo"')}</div>`))) + '</div></div>'
			+ section('收发记录', tabs([['收件箱', pane('inbox', btn('收取', 'ghost', 'id="sPull" title="让基带重新读一次短信"'))], ['已发送', pane('sent', '')], ['基带存储', pane('store', '')]]), btn('写短信', 'primary', 'id="sNew" data-collapse="sms-new" aria-expanded="false"'))
			+ advanced('adv-sms', '数量上限、存储位置、清空', card(
				row('收件箱上限', pg.inp(v(String(s.max_count || 150)), { input: 'number', type: 'range(10,150)', required: true, attr: 'id="sMax"' }), '10 到 150 条，满了自动删最旧的') +
				row('已发送上限', pg.inp(v(String(s.max_sent_count || 10)), { input: 'number', type: 'range(1,50)', required: true, attr: 'id="sMaxS"' }), '1 到 50 条') +
				row('存储位置', pg.sel(v(s.direct_receive ? '1' : '0'), [['0', '基带存储'], ['1', '直接接收']], { attr: 'id="sDir"' }), '直接接收:短信不经过基带存储，直接交给系统') +
				['inbox:收件箱', 'sent:已发送', 'store:基带存储'].map(x => x.split(':')).map(([f, n]) => row(`清空${n}`, btn('清空…', 'danger', `data-clear="${f}" data-name="${n}"`))).join('')));
	},
	apply: { text: '应用', async fn(pg) {
		if (!pg.validate()) return; const n = id => $('#' + id, pg.root).value.trim();
		await udx.execute('sms_settings', { max_count: Number(n('sMax')), max_sent_count: Number(n('sMaxS')), direct_receive: n('sDir') === '1' }); await pg.reload(); hl.toast('短信设置已应用');
	} },
	bind(root, first, pg) {
		const rows = { inbox: [], sent: [], store: [] };
		/* 进到这一页就全部算已读,停在本页时新到的也一样;页面在后台没人看时不标。每条本页只试一次,失败不打扰 */
		const tried = new Set(); let marking = false;
		const markRead = async () => {
			if (marking || document.hidden) return; marking = true;
			for (const r of rows.inbox.filter(x => !x.read && x.id != null && !tried.has(x.id))) { tried.add(r.id); await udx.execute('sms_mark_read', { id: r.id }).catch(e => console.warn('sms_mark_read', e)); }
			marking = false; };
		/* SIM 卡腾过位置:每次登录只提醒一次,要等人真的看着收件箱才出现,闪几下就消失 */
		const tip = $('#sCard', root), cardTip = k => {
			const id = L.env.sessionid; if (!k || document.hidden || tip.closest('.tabpanel')?.hidden || hl.session.get('dorado-sms-card') === id) return;
			hl.session.set('dorado-sms-card', id); tip.textContent = `SIM 卡仅留最近 ${k.kept} 条`; tip.hidden = false; setTimeout(() => { tip.hidden = true; }, 8000); };
		const paint = ([h, s]) => {
			Object.assign(rows, { inbox: h.inbox || [], sent: h.sent || [], store: s.messages || [] }); const ts = r => { const t = r.sent_at || r.timestamp || r.received_at; return typeof t === 'number' ? t : Date.parse(t) / 1000 || 0; };
			Object.keys(rows).forEach(f => { rows[f] = [...rows[f]].sort((a, b) => ts(b) - ts(a)); const box = $(`[data-list="${f}"]`, root), sel = new Set($$('input:checked', box).map(i => i.dataset.k));
				const html = rows[f].map(r => line(r, f)).join('') || `<div class="hl-row"><span class="hl-muted">${f === 'store' && s.available === false ? '基带还没有上报存储的短信' : f === 'sent' ? '还没有发过短信' : '没有短信'}</span></div>`;
				if (box._h !== html) { box._h = html; box.innerHTML = html; $$('input', box).forEach(i => { i.checked = sel.has(i.dataset.k); }); } });
			const set = h.settings || {}, cnt = (f, t) => { $(`[data-count="${f}"]`, root).textContent = t; };
			cnt('inbox', `共 ${rows.inbox.length} / ${set.max_count || 150} 条`); cnt('sent', `共 ${rows.sent.length} / ${set.max_sent_count || 10} 条`); cnt('store', `共 ${rows.store.length} 条`);
			shell.smsFeed(h); markRead(); cardTip(h.card);
		};
		paint(first); const load = pg.poll(() => get().then(paint), 5);
		const remove = async (f, all) => {
			const ids = new Set($$(`[data-list="${f}"] input:checked`, root).map(i => i.dataset.k)), items = rows[f].filter(r => all || ids.has(key(r))).map(r => f === 'store' ? { index: r.index, pdu_sha256: r.pdu_sha256 } : { folder: f, id: r.id });
			while (items.length) { const r = await udx.execute('sms_delete_batch', { items: items.splice(0, 50) }); if (!r.complete) { await load(); throw new Error((r.items || []).filter(x => !x.deleted).map(x => x.error).filter(Boolean).join('；') || '部分短信没有删除'); } }
			await load(); };
		$$('[data-del]', root).forEach(b => b.onclick = () => { const f = b.dataset.del, n = $$(`[data-list="${f}"] input:checked`, root).length; n ? hl.confirm(`删除 ${n} 条短信?`, '删除后不能恢复。', '删除', true, () => remove(f, false).then(() => { hl.toast('已删除'); })) : hl.toast('先勾选要删除的短信'); });
		$$('[data-clear]', root).forEach(b => b.onclick = () => { const f = b.dataset.clear; rows[f].length ? hl.confirm(`清空${b.dataset.name}?`, `${rows[f].length} 条短信会全部删除，不能恢复。`, '清空', true, () => remove(f, true).then(() => { hl.toast('已清空'); })) : hl.toast(b.dataset.name + '是空的'); });
		$('#sPull', root).onclick = e => hl.run(e.currentTarget, () => udx.execute('sms_refresh', {}).then(load), '已收取');
		/* 写短信:发送前先记下请求号,断线也能回来查结果,不会重复发 */
		const res = $('#sRes', root), num = $('#sNum', root), txt = $('#sTxt', root), good = () => /^[0-9a-f]{32}$/.test(hl.session.get(PEND) || '') ? hl.session.get(PEND) : null; const nb = $('#sNew', root);
		nb.addEventListener('hl-collapse', e => { nb.textContent = e.detail ? '收起' : '写短信'; if (e.detail) num.focus(); });
		if (good()) { res.textContent = '上一条短信的发送结果还没确认，请先检查'; nb.setOpen(true); }
		txt.addEventListener('input', () => { const t = txt.value, gsm = /^[\x20-\x7e\n\r]*$/.test(t), n = t.length, one = gsm ? 160 : 70, part = gsm ? 153 : 67; $('#sLen', root).textContent = n ? `${n} 字 · ${n <= one ? 1 : Math.ceil(n / part)} 条` : '超过 70 个汉字会拆成多条发送'; });
		$('#sGo', root).onclick = e => { if (good()) return hl.toast('先点「检查发送结果」确认上一条', 4000);
			if (!hl.check(num, null, false, v => /^\+?[0-9*#]{3,20}$/.test(v) || '号码格式不对') || !hl.check(txt, null, false)) return;
			hl.run(e.currentTarget, async () => { const id = udx.randomId(); hl.session.set(PEND, id); res.textContent = '正在发送…';
				try { await udx.execute('sms_send', { number: num.value.trim(), text: txt.value, request_id: id }); hl.session.set(PEND, null); res.textContent = '已提交给基带'; num.value = txt.value = ''; await load(); } catch (x) { res.textContent = x.message; throw x; } }, '已提交给基带'); };
		$('#sChk', root).onclick = e => { const id = good(); if (!id) return void (res.textContent = '没有待确认的短信');
			hl.run(e.currentTarget, async () => { const r = await udx.smsReceipt(id); if (!r.available) { res.innerHTML = `${esc(r.error || '暂时读不到发送结果')} <button type="button" class="hl-btn hl-btn-sm hl-btn-ghost" id="sDrop">不再等待</button>`; $('#sDrop', root).onclick = () => { hl.session.set(PEND, null); res.textContent = ''; }; return; }
				res.textContent = r.state === 'complete' ? '已提交给基带' : r.error || SENT[r.state] || r.state; if (['complete', 'failed'].includes(r.state)) hl.session.set(PEND, null); }); };
	}
});
