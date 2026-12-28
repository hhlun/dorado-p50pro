'use strict';
'require rpc';
'require fs';
'require uci';
'require hl';

const { card, tabs, btn, esc, $, $$ } = hl;
const readLog = rpc.declare({ object: 'log', method: 'read', params: ['lines', 'stream', 'oneshot'], expect: { log: [] } });
const FAC = ['kern', 'user', 'mail', 'daemon', 'auth', 'syslog', 'lpr', 'news', 'uucp', 'cron', 'authpriv', 'ftp', 'ntp', 'security', 'console', 'cron', 'local0', 'local1', 'local2', 'local3', 'local4', 'local5', 'local6', 'local7'];
const SEV = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];
const tools = k => `<div class="toolbar"><div class="hl-row-flex">${hl.selH([['7', '全部级别'], ['4', '仅警告及以上'], ['3', '仅错误']], '7', `data-lv="${k}" aria-label="级别" style="width:170px"`)}${hl.inpH('', '筛选文字…', 'text', `data-q="${k}" aria-label="筛选文字" style="width:200px"`)}</div><div class="hl-row-flex">${btn('刷新', '', `data-re="${k}"`)}${btn('下载', 'outline', `data-dl="${k}"`)}</div></div>`;

return hl.page({
	configs: ['system'],
	html: () => tabs([['系统日志', card(tools('sys') + '<pre class="mono-box" id="log-sys" tabindex="0"><span class="hl-muted">正在读取…</span></pre>')], ['内核日志', card(tools('ker') + '<pre class="mono-box" id="log-ker" tabindex="0"><span class="hl-muted">正在读取…</span></pre>')]]),
	bind(root, data, pg) {
		const zone = uci.get('system', '@system[0]', 'zonename') || 'UTC', rows = { sys: [], ker: [] }, host = uci.get('system', '@system[0]', 'hostname') || 'dorado';
		const fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }), df = { format: d => { const p = {}; fmt.formatToParts(d).forEach(x => p[x.type] = x.value); return `${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; } };
		const load = {
			sys: () => readLog(1000, false, true).then(l => l.map(e => ({ t: df.format(new Date(e.time)), lv: e.priority & 7, tag: `${FAC[e.priority >> 3] || '?'}.${SEV[e.priority & 7]}`, m: e.msg }))),
			ker: () => fs.exec_direct('/bin/dmesg', ['-r']).then(t => t.trim().split('\n').map(l => { const m = l.match(/^<(\d+)>\[\s*([\d.]+)\]\s?(.*)$/); return m ? { t: `[${m[2].padStart(12)}]`, lv: m[1] & 7, tag: '', m: m[3] } : { t: '', lv: 6, tag: '', m: l }; }))
		};
		const pick = k => { const lv = +$(`[data-lv="${k}"]`, root).value, q = $(`[data-q="${k}"]`, root).value.trim().toLowerCase(); return rows[k].filter(r => r.lv <= lv && (!q || (r.tag + ' ' + r.m).toLowerCase().includes(q))); };
		const draw = k => {
			const b = $('#log-' + k, root), end = !b._seen || b.scrollTop + b.clientHeight >= b.scrollHeight - 30, l = pick(k);
			const h = l.length ? l.map(r => { const g = r.tag ? `  ${r.lv <= 4 ? `<span class="err">${r.tag}</span>` : r.tag}` : ''; return `<b>${esc(r.t)}</b>${g}  ${r.lv <= 3 ? `<span class="err">${esc(r.m)}</span>` : esc(r.m)}`; }).join('\n') : '<span class="hl-muted">没有符合条件的日志</span>';
			if (b._h === h) return; b._h = h; b.innerHTML = h; if (end) b.scrollTop = b.scrollHeight; if (b.clientHeight) b._seen = 1; /* 停在底部时自动跟随 */
		};
		const get = k => load[k]().then(r => { rows[k] = r; draw(k); }).catch(e => { $('#log-' + k, root).textContent = '读取失败:' + e.message; });
		const vis = k => !$('#log-' + k, root).closest('.tabpanel').hidden, tick = pg.poll(() => get(vis('sys') ? 'sys' : 'ker'), 5);
		$$('[data-tab]', root).forEach(t => t.addEventListener('click', () => { const k = vis('sys') ? 'sys' : 'ker'; if (rows[k].length) { $('#log-' + k, root)._h = null; draw(k); } tick(); }));
		$$('[data-lv]', root).forEach(s => s.onchange = () => draw(s.dataset.lv)); $$('[data-q]', root).forEach(s => s.oninput = () => draw(s.dataset.q));
		$$('[data-re]', root).forEach(b => b.onclick = () => hl.run(b, () => get(b.dataset.re), '已刷新'));
		$$('[data-dl]', root).forEach(b => b.onclick = () => { const k = b.dataset.dl; hl.download(`${host}-${k === 'sys' ? 'syslog' : 'dmesg'}.txt`, pick(k).map(r => [r.t, r.tag, r.m].filter(Boolean).join('  ')).join('\n') + '\n'); });
	}
});
