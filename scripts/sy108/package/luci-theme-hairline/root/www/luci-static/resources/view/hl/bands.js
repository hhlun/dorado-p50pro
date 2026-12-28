'use strict';
'require udx';
'require hl';
'require hl.cell as cell';

const { card, row, section, advanced, btn, badge, table, note, esc, $, $$ } = hl;
const LTE = ['B1', 'B3', 'B5', 'B8', 'B34', 'B38', 'B39', 'B40', 'B41'], NR = ['n1', 'n3', 'n5', 'n8', 'n28', 'n41', 'n77', 'n78', 'n79'];
const ACT = { 0: '2G', 1: '2G', 2: '3G', 7: '4G LTE', 11: '5G', 13: '4G / 5G' }, OPST = [['未知'], ['可用'], ['当前', 'ink'], ['禁止', 'red']];
const picked = (c, rat) => { const l = c.band_limits?.[rat] || {}; return l.unrestricted ? [] : l.bands || []; };

return hl.page({
	load: () => cell.status().catch(e => ({ available: false, _error: e.message })),
	html(pg, c) {
		const ch = c.band_choices || {}, sup = rat => c.band_limits?.[rat]?.supported_bands, block = (name, rat, list) => { const on = picked(c, rat), s = sup(rat);
			return `<div class="band-block"><div class="band-label">${name}</div><div class="chip-grid" data-rat="${rat}">${list.map(b => pg.chip({ get: () => on.includes(b) ? '1' : '0', set: () => {} }, b, { attr: `data-band="${b}" ${s && !s.includes(b) ? 'title="基带没有报告支持这个频段"' : ''}` })).join('')}</div></div>`; };
		const op = c.operator || {}, auto = op.selection == null || [0, 4].includes(+op.selection);
		return section('锁定频段', card(block('LTE', 'lte', ch.lte || LTE) + block('NR', 'nr', ch.nr || NR)), `<span class="hl-row-flex">${btn('读取当前锁定', 'ghost', 'id="bRead"')}${btn('全部解锁', 'danger', 'id="bUn"')}</span>`)
			+ note('某个制式一个都不选，表示不锁定该制式。')
			+ section('主小区与邻区', card('<div id="cells"></div>'), `<span class="hl-row-flex">${btn('刷新', '', 'id="cRe"')}${btn('全部解锁', 'danger', 'id="cUn"')}</span>`) + '<p class="hl-muted tab-note" id="cLock"></p>'
			+ advanced('adv-bands', '手动选择运营商、扫描可用运营商', card(
				row('自动选择运营商', pg.sw({ get: () => auto ? '1' : '0', set: () => {} }, { attr: 'id="opAuto"' }), '关闭后从下面的扫描结果里选一个，或手动填写') +
				row('扫描可用运营商', btn('扫描', '', 'id="opScan"'), '需要约 1 分钟，扫描期间数据连接会中断') +
				row('手动填写', `<div class="ctl-group">${hl.inpH('', 'MCC+MNC，如 46000', 'text', 'id="opPlmn" inputmode="numeric" style="width:190px"')}${hl.selH([['7', 'LTE'], ['11', 'NR'], ['13', 'NR + LTE']], '7', 'id="opAct" style="width:130px"')}${btn('注册', '', 'id="opReg"')}</div>`)) + '<div id="ops" style="margin-top:var(--sp-4)"></div>');
	},
	apply: { text: '应用', async fn(pg) {
		const r = pg.root, val = rat => $$(`[data-rat="${rat}"] [aria-pressed="true"]`, r).map(x => x.dataset.band), au = $('#opAuto', r), bandMoved = $$('[data-band]', r).some(e => pg.dirty.has(e.dataset.b));
		if (pg.dirty.has(au.dataset.b) && hl.ctlVal(au) !== '1') { if (!bandMoved) { hl.toast('从扫描结果里选一个运营商，或手动填写后点「注册」', 5000); return; } }
		if (bandMoved) await udx.execute('band_lock', { lte: val('lte'), nr: val('nr') });
		if (pg.dirty.has(au.dataset.b) && hl.ctlVal(au) === '1') await udx.execute('operator_auto', {});
		await pg.reload(); hl.toast('设置已应用');
	} },
	bind(root, c0, pg) {
		let cur = c0; const box = $('#cells', root), d = (x, u) => x == null || x === '' ? '—' : cell.neg(+x) + u;
		const paint = c => { cur = c; const l = (Array.isArray(c.cells) ? c.cells : []).filter(Boolean), lk = c.cell_locks || {};
			const isLk = x => { const k = lk[String(x.rat).toLowerCase()]; return k?.locked && +k.arfcn === +x.arfcn && +k.pci === +x.pci; };
			const h = l.length ? table(['类型', '制式', '频段', 'ARFCN', 'PCI', 'RSRP', 'RSRQ', 'SINR', ''], l.map((x, i) => [x.serving ? badge('主小区', 'ink') : '邻区', esc(String(x.rat).toUpperCase()), esc(udx.value(x.band || x.band_candidates)), esc(udx.value(x.arfcn)), esc(udx.value(x.pci)), d(x.rsrp, ' dBm'), d(x.rsrq, ' dB'), d(x.sinr, ' dB'), isLk(x) ? badge('已锁定') : btn('锁定', 'ghost', `data-lock="${i}"`)]), [3, 4, 5, 6, 7]) : `<div class="hl-row"><span class="hl-muted">${c.available === false ? '蜂窝服务暂时读不到' : c.sim?.state !== 'READY' ? 'SIM 卡未就绪，暂时没有小区信息' : '暂时没有小区信息'}</span></div>`;
			if (box._h !== h) { box._h = h; box.innerHTML = h; }
			const qe = Object.entries(c.cell_query_errors || {}).map(x => x.join(': '));
			$('#cLock', root).textContent = '小区锁定:' + ['lte', 'nr'].map(k => { const y = lk[k] || {}; return `${k.toUpperCase()} ${y.error ? '读取失败(' + y.error + ')' : y.locked ? `ARFCN ${y.arfcn} / PCI ${y.pci}` : y.locked === false ? '未锁定' : '未知'}`; }).join('，') + '。' + (qe.length ? '查询出错:' + qe.join('；') : ''); };
		paint(c0); const load = pg.poll(() => cell.status().then(paint), 5), q = (id, fn) => $('#' + id, root).onclick = fn, st = l => { const t = x => x?.unrestricted ? '不锁定' : (x?.bands || []).join(' / ') || '—'; return `当前:LTE ${t(l?.lte)}，NR ${t(l?.nr)}`; };
		q('bRead', e => hl.run(e.currentTarget, async () => { pg.clean(); await udx.execute('advanced_refresh', {}); await pg.reload(); hl.toast(st(cur.band_limits), 5000); }));
		q('bUn', () => hl.confirm('解锁全部频段?', 'LTE 和 NR 都恢复为不锁定，网络可能会短暂重连。', '解锁', false, async () => { await udx.execute('unlock', { scope: 'bands' }); await pg.reload(); hl.toast('已解锁全部频段'); }));
		q('cRe', e => hl.run(e.currentTarget, () => udx.execute('cells_refresh', {}).then(load), '已刷新'));
		q('cUn', () => hl.confirm('解锁全部小区?', '网络可能会短暂重连。', '解锁', false, async () => { for (const rat of ['lte', 'nr']) await udx.execute('unlock', { scope: 'cells', rat }); await load(); hl.toast('已解锁全部小区'); }));
		box.addEventListener('click', e => { const b = e.target.closest('[data-lock]'); if (!b) return; const x = cur.cells.filter(Boolean)[b.dataset.lock]; hl.confirm('锁定这个小区?', `${esc(String(x.rat).toUpperCase())} · ARFCN ${esc(x.arfcn)} · PCI ${esc(x.pci)}。锁定后离开这个小区的覆盖就会断网，换地方用之前记得解锁。`, '锁定', false, async () => { await udx.execute('cell_lock', { rat: x.rat, arfcn: x.arfcn, pci: x.pci }); await load(); hl.toast('已锁定该小区'); }); });
		const reg = (plmn, act, b) => hl.run(b, async () => { await udx.execute('operator_select', { plmn, act }); await load(); }, '已发起手动注册');
		q('opReg', e => { const i = $('#opPlmn', root); if (hl.check(i, null, false, v => /^\d{5,6}$/.test(v) || '填 5 到 6 位数字')) reg(i.value.trim(), Number($('#opAct', root).value), e.currentTarget); });
		q('opScan', e => hl.run(e.currentTarget, async () => { const r = await udx.execute('operators_scan', {}), l = r.operators || [], o = $('#ops', root);
			o.innerHTML = l.length ? card(table(['运营商', 'PLMN', '制式', '状态', ''], l.map((x, i) => [esc(cell.BRANDS[x.brand] || x.name || x.short_name || x.plmn), esc(x.plmn), esc(ACT[x.act] || x.act), badge(...(OPST[x.status] || OPST[0])), btn('注册', 'ghost', `data-op="${i}"`)]))) : hl.emptyRow('没有扫描到运营商');
			$$('[data-op]', o).forEach(b => b.onclick = () => { const x = l[b.dataset.op]; reg(x.plmn, x.act, b); }); }));
	}
});
