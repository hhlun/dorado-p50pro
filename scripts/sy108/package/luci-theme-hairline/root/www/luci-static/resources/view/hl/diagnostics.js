'use strict';
'require fs';
'require uci';
'require hl';

const { card, row, section, btn, esc, $, $$ } = hl;
/* 和原页面同样的命令;-4 / -6 由旁边的下拉决定 */
const CMD = { ping: (h, v) => v === '6' ? ['ping6', ['-c', '5', h]] : ['ping', ['-4', '-c', '5', '-W', '1', h]], trace: (h, v) => v === '6' ? ['traceroute6', ['-q', '1', '-w', '2', '-n', h]] : ['traceroute', ['-4', '-q', '1', '-w', '1', '-n', '-m', '20', h]], dns: h => ['nslookup', [h]] };

return hl.page({
	configs: ['luci'],
	html: () => section('网络诊断', card(
		row('目标', `<div class="ctl-group">${hl.inpH(uci.get('luci', 'diag', 'ping') || 'openwrt.org', '域名或 IP', 'text', 'id="dgHost" autocapitalize="off" spellcheck="false" style="width:220px"')}${hl.selH([['4', 'IPv4'], ['6', 'IPv6']], '4', 'id="dgV" aria-label="IP 版本" style="width:96px"')}${btn('Ping', 'primary', 'data-diag="ping"')}${btn('路由追踪', '', 'data-diag="trace"')}${btn('DNS 查询', '', 'data-diag="dns"')}</div>`)
		+ '<pre class="mono-box" id="dgOut" aria-live="polite" style="border-top:1px solid var(--line-soft)"><span class="hl-muted">选择一个工具开始</span></pre>')),
	bind(root) {
		const out = $('#dgOut', root), host = $('#dgHost', root), all = $$('[data-diag]', root);
		const go = async b => { const h = host.value.trim(); if (!hl.check(host, null, false, v => /^[A-Za-z0-9:][A-Za-z0-9.:_%-]*$/.test(v) || '只填域名或 IP，不要带 http://')) return;
			const [c, a] = CMD[b.dataset.diag](h, $('#dgV', root).value), old = b.innerHTML; all.forEach(x => x.disabled = true); b.innerHTML = '<span class="spin"></span>' + old; out.innerHTML = '<span class="hl-muted">正在运行…</span>';
			try { const t = await fs.exec_direct(c, a, 'text', false, true, e => { if (e.target.response) { out.textContent = e.target.response; out.scrollTop = out.scrollHeight; } }); out.textContent = (t || '').trim() || '没有返回结果，目标可能不通'; }
			catch (e) { out.innerHTML = `<span class="err">没有成功:${esc(e.message || e)}</span>`; } finally { all.forEach(x => x.disabled = false); b.innerHTML = old; } };
		all.forEach(b => b.onclick = () => go(b)); host.onkeydown = e => { if (e.key === 'Enter') go(all[0]); };
	}
});
