'use strict';
'require baseclass';
'require view';
'require ui';
'require uci';
'require rpc';
'require dom';
'require validation';
'require poll';

/* Dorado UI 公共积木:界面片段、控件绑定、保存胶囊、弹窗。
   所有写配置都走 LuCI 自己的 uci.save() + ui.changes.apply(true),保留 90 秒自动撤回。 */

/* 固件名:本仓库编译的显示 Dorado v28 (提交号),其他固件照原样显示 */
const firmware = r => {
	const m = /^(v\d[\w.]*)-([0-9a-f]{7,})$/.exec(r?.revision || '');
	return m ? `Dorado ${m[1]} (${m[2]})` : r?.description || [r?.distribution, r?.version, r?.revision].filter(Boolean).join(' ') || '—';
};

/* ---------- 图标 ---------- */
const svg = (d, w = 1.7) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
	status: svg('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>'),
	system: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
	udx: svg('<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M12 18h.01"/><path d="M9 6h6"/>'),
	network: svg('<rect x="9" y="2" width="6" height="6" rx="1.5"/><rect x="2" y="16" width="6" height="6" rx="1.5"/><rect x="16" y="16" width="6" height="6" rx="1.5"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3M12 12V8"/>'),
	refresh: svg('<path d="M21 12a9 9 0 0 0-15-6.7L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15 6.7L21 16"/><path d="M16 16h5v5"/>'),
	sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
	moon: svg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>'),
	search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
	logout: svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'),
	menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
	chev: svg('<path d="m9 18 6-6-6-6"/>'),
	up: svg('<path d="m18 15-6-6-6 6"/>'),
	usb: svg('<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><path d="M4.7 19.3 19 5M21 3l-3 1 2 2zM9.3 7.7 6 11M14 12l3 3M16 14l2-2"/>'),
	lan: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
	cell: svg('<path d="M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 4v16"/>'),
	lock: svg('<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>'),
	info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>'),
	send: svg('<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>'),
	x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
};

/* ---------- 小积木(与预览一致) ---------- */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const card = (inner, cls = '') => `<div class="hl-card ${cls}">${inner}</div>`;
const row = (label, control, desc = '', cls = '') =>
	`<div class="hl-row ${cls}"><div class="hl-row-label"><span>${label}</span>${desc ? `<small>${desc}</small>` : ''}</div><div class="hl-row-control">${control}</div></div>`;
const rowStack = (label, control, desc = '') =>
	`<div class="hl-row hl-row-stack"><div class="hl-row-label"><span>${label}</span>${desc ? `<small>${desc}</small>` : ''}</div>${control}</div>`;
const kv = pairs => `<dl class="hl-kv">${pairs.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
const tableRows = (rows, num = []) => rows.map(r => `<tr>${r.map((c, i) => `<td class="${num.includes(i) ? 'hl-num' : ''}">${c}</td>`).join('')}</tr>`).join('');
const table = (cols, rows, num = [], attr = '') => `<div class="table-wrap"><table class="hl-table" ${attr}><thead><tr>${cols.map((c, i) =>
	`<th class="${num.includes(i) ? 'hl-num' : ''}">${c}</th>`).join('')}</tr></thead><tbody>${tableRows(rows, num)}</tbody></table></div>`;
const btn = (text, kind = '', extra = '') => `<button type="button" class="hl-btn ${kind ? 'hl-btn-' + kind : ''} hl-btn-sm" ${extra}>${text}</button>`;
const state = (text, st = '') => `<span class="hl-state" ${st ? `data-state="${st}"` : ''}>${text}</span>`;
const badge = (text, kind = '') => `<span class="hl-badge ${kind ? 'hl-badge-' + kind : ''}">${kind === 'red' ? '<span class="hl-dot"></span>' : ''}${text}</span>`;
const meter = (pct, level, text, key = '') => { const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
	return `<div class="hl-meter" ${key ? `data-meter="${key}"` : ''}><div class="hl-meter-track"><div class="hl-meter-bar" ${level ? `data-level="${level}"` : ''} style="width:${p}%"></div></div><span class="hl-meter-val">${text ?? p + '%'}</span></div>`; };
const section = (title, body, actions = '') =>
	`<section class="pg-section"><div class="hl-section-head"><h2 class="hl-h2">${title}</h2>${actions}</div>${body}</section>`;
const advanced = (id, hint, body, title = '更多设置', accent = false) => `<section class="pg-section adv-section"><div class="hl-section-head adv-head">
		<div class="adv-title"><h2 class="hl-h2">${title}</h2><span class="hl-muted adv-hint">${hint}</span></div>
		<button type="button" class="hl-square-btn adv-btn${accent ? ' is-accent' : ''}" aria-expanded="false" data-collapse="${id}" data-remember aria-label="展开">${IC.up}</button></div>
	<div class="hl-collapse" id="${id}" data-collapsed="true"><div>${body}</div></div></section>`;
const reveal = (id, on, body) => `<div class="hl-collapse reveal" id="${id}" data-collapsed="${!on}"><div>${body}</div></div>`;
const emptyRow = (text, action = '') => card(`<div class="hl-row"><div class="hl-row-label"><span class="hl-muted">${text}</span></div><div class="hl-row-control">${action}</div></div>`);
const note = html => `<p class="hl-muted tab-note">${html}</p>`;
const spinBox = (text = '正在读取…') => `<div class="hl-row"><span class="dlg-wait hl-muted"><span class="spin"></span>${text}</span></div>`;
let tabSeq = 0;
/* list = [[标题, html, {lazy: fn(panel)}], …];lazy 在第一次切到该标签时执行 */
const tabs = list => {
	const id = 'tb' + (++tabSeq);
	list = list.filter(Boolean);
	list.forEach((t, i) => { if (t[2]?.lazy) lazyTabs.set(`${id}-${i}`, t[2].lazy); });
	return `<div class="pg-tabs" data-tabs="${id}"><div class="hl-chips" role="tablist">${list.map((t, i) =>
		`<button type="button" class="hl-chip" role="tab" aria-selected="${i === 0}" data-tab="${id}-${i}">${t[0]}</button>`).join('')}</div>${list.map((t, i) =>
		`<div class="tabpanel" id="${id}-${i}" ${i ? 'hidden' : ''}>${t[1]}</div>`).join('')}</div>`;
};
const lazyTabs = new Map();
const url = p => L.url('admin/' + p);
const more = (path, text) => `<a class="hl-btn hl-btn-sm hl-btn-ghost" href="${url(path)}">${text} ${IC.chev.replace('<svg', '<svg width="15" height="15"')}</a>`;
const pair = (l1, k1, u1, l2, k2, u2) => `<span class="pair"><span><small>${l1}</small><b data-live="${k1}">—</b><em>${u1}</em></span><span><small>${l2}</small><b data-live="${k2}">—</b><em>${u2}</em></span></span>`;

/* ---------- DOM 与格式 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const fmtBytes = b => { b = +b || 0; const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${i ? b.toFixed(1) : b} ${u[i]}`; };
const fmtVol = b => b >= 1e9 ? [(b / 1e9).toFixed(2), 'GB'] : b >= 1e6 ? [(b / 1e6).toFixed(1), 'MB'] : [(b / 1e3).toFixed(0), 'KB'];
const fmtDur = s => { s = Math.max(0, Math.floor(s)); const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
	return d ? `${d}天 ${h}h ${m}m` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; };
const live = (root, k, v) => $$(`[data-live="${k}"]`, root).forEach(e => { if (e.textContent !== String(v)) e.textContent = v; });
const setMeter = (root, k, pct, text, level) => $$(`[data-meter="${k}"]`, root).forEach(m => { const p = Math.max(0, Math.min(100, Math.round(pct || 0))), bar = $('.hl-meter-bar', m);
	bar.style.width = p + '%'; level ? bar.dataset.level = level : delete bar.dataset.level; $('.hl-meter-val', m).textContent = text ?? p + '%'; });
/* 设备时间:LuCI 约定 unixtime 是真 UTC;显示按设备时区 */
const fmtTime = (epoch, zone) => { try { const p = {}; new Intl.DateTimeFormat('zh-CN', { timeZone: zone || 'UTC', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset' })
	.formatToParts(new Date(epoch * 1000)).forEach(x => p[x.type] = x.value); return `${p.year}年${p.month}月${p.day}日 ${p.timeZoneName} ${pad(p.hour)}:${p.minute}:${p.second}`; } catch (e) { return new Date(epoch * 1000).toLocaleString(); } };
const truthy = v => ['1', 'on', 'true', 'yes', 'enabled'].includes(String(v));
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const session = { get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (e) {} } };

/* ---------- 提示与弹窗 ---------- */
function toast(msg, ms = 2200) {
	const t = $('#toast'); if (!t) return;
	$('span', t).textContent = msg; t.dataset.show = 'true';
	clearTimeout(toast.t); toast.t = setTimeout(() => t.dataset.show = 'false', ms);
}
const openOverlay = o => { o.dataset.open = 'true'; };
const closeOverlay = o => { if (o.dataset.lock === 'true') return; o.dataset.open = 'false'; o.dispatchEvent(new Event('hl-close')); };
/* 通用弹窗:onOk 返回 Promise;返回 false 或抛错则不关。取消返回 null */
function dialog({ title, body = '', ok = '确定', danger = false, cancel = '取消', wide = false, onOpen, onOk, focus = true }) {
	const d = $('#dlg'); d.dataset.lock = 'false';
	d.innerHTML = `<div class="hl-dialog ${wide ? 'dlg-wide' : ''}" role="dialog" aria-modal="true"><h3>${title}</h3>${body}<div class="dlg-err hl-field-error" hidden></div>
		<div class="hl-actions">${cancel ? `<button type="button" class="hl-btn" data-x>${cancel}</button>` : ''}${ok ? `<button type="button" class="hl-btn ${danger ? 'hl-btn-danger-solid' : 'hl-btn-primary'}" data-ok>${ok}</button>` : ''}</div></div>`;
	openOverlay(d);
	return new Promise(resolve => {
		const done = v => { d.removeEventListener('hl-close', cancelled); d.dataset.lock = 'false'; closeOverlay(d); resolve(v); };
		const cancelled = () => { d.removeEventListener('hl-close', cancelled); resolve(null); };
		d.addEventListener('hl-close', cancelled);
		const err = m => { const e = $('.dlg-err', d); if (e) { e.hidden = !m; e.textContent = m || ''; } };
		if ($('[data-x]', d)) $('[data-x]', d).onclick = () => closeOverlay(d);
		if ($('[data-ok]', d)) $('[data-ok]', d).onclick = async ev => {
			const b = ev.currentTarget, old = b.innerHTML; err('');
			try {
				b.disabled = true; b.innerHTML = '<span class="spin"></span>' + old; d.dataset.lock = 'true';
				const r = onOk ? await onOk(d) : true;
				if (r !== false) return done(r ?? true);
			} catch (e) { err(e?.message || String(e)); }
			d.dataset.lock = 'false'; if (b.isConnected) { b.disabled = false; b.innerHTML = old; }
		};
		bindControls(d, null); onOpen?.(d, done);
		if (focus) setTimeout(() => ($('.hl-input, .hl-select', d) || $('[data-ok]', d))?.focus(), 50);
	});
}
const confirmDlg = (title, text, ok, danger, onOk) => dialog({ title, body: `<p>${text}</p>`, ok, danger, onOk });
/* 不能关的等待框;返回关闭函数 */
function busyDlg(title, text) {
	const d = $('#dlg'); d.innerHTML = `<div class="hl-dialog" role="dialog"><h3>${title}</h3><p class="dlg-wait"><span class="spin"></span><span>${text}</span></p></div>`;
	d.dataset.lock = 'true'; openOverlay(d);
	return () => { d.dataset.lock = 'false'; closeOverlay(d); };
}
/* 按钮里跑一个异步动作:转圈、防重复点、失败提示 */
async function run(b, fn, okText) {
	if (b.disabled) return; const old = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spin"></span>' + old;
	try { const r = await fn(); if (okText) toast(okText); return r; }
	catch (e) { toast('没有成功:' + (e?.message || e), 5000); return undefined; }
	finally { if (b.isConnected) { b.innerHTML = old; b.disabled = false; } }
}

/* ---------- 插件卡片:插件页单独放在一个小网页里,样式和脚本都影响不到这边 ---------- */
const plugin = {
	/* pages:插件自己的全部页面,多于一页时卡片里显示标签 */
	pages: [],
	open(title, path, pages = []) {
		const o = $('#plug'); if (!o || o.dataset.open === 'true') return;
		plugin.pages = pages;
		/* 每次换一个新的 iframe:在旧的里面换网址会多出一条浏览记录,返回键就关不掉卡片 */
		const f = E('iframe', { title, src: url(path) }); $('iframe', o)?.remove(); $('.plug-card', o).append(f); $('h3', o).textContent = title; openOverlay(o); document.documentElement.classList.add('has-plug');
		$('[data-close]', o).onclick = () => plugin.close(); history.pushState({ plug: 1 }, ''); f.focus();
	},
	/* back:已经按了浏览器的返回 */
	async close(back) {
		const o = $('#plug'), f = o && $('iframe', o); if (!o || o.dataset.open !== 'true' || plugin.asking) return;
		let dirty = false; try { const d = f.contentDocument; dirty = ($('#savebar', d)?.dataset.show === 'true' && !$('#sbReset', d).hidden) || !!f.contentWindow.doradoEdited; } catch (e) { /* 插件自己跳到了别处 */ }
		if (dirty) { if (back) history.pushState({ plug: 1 }, ''); back = false; plugin.asking = true; const ok = await confirmDlg('还没保存，直接关掉？', '刚才的改动不会生效。', '关掉', true); plugin.asking = false; if (!ok) return; }
		o.dataset.open = 'false'; document.documentElement.classList.remove('has-plug'); f.remove();
		if (!back && history.state?.plug) history.back();
		o.dispatchEvent(new Event('plug-close'));
	}
};
addEventListener('popstate', () => plugin.close(true));
addEventListener('message', e => { if (e.origin === location.origin && e.data === 'dorado-plugin-close') plugin.close(); });

/* ---------- 输入校验:用 LuCI 自己的 datatype 规则 ---------- */
function check(el, type, optional, fn) {
	const v = el.value.trim(); let msg = null;
	if (!v) msg = optional ? null : '不能为空';
	else if (type) { const x = validation.create(el, type, true, null); if (!x.validate()) msg = x.error || '格式不对'; el.removeAttribute('data-tooltip'); }
	if (!msg && v && fn) { const r = fn(v); if (r !== true) msg = r; }
	el.classList.remove('cbi-input-invalid');
	el.setAttribute('aria-invalid', msg ? 'true' : 'false');
	let e = el.parentElement.querySelector(':scope > .hl-field-error');
	if (msg && !e) { e = document.createElement('div'); e.className = 'hl-field-error'; el.after(e); }
	if (e) msg ? e.textContent = msg : e.remove();
	return !msg;
}

/* ---------- 下拉组件(设计规范 .hl-dropdown) ---------- */
function bindDropdown(dd) {
	const btn = $('.hl-dropdown-trigger', dd), list = $('.hl-listbox', dd);
	const opts = () => $$('[role="option"]:not([aria-disabled="true"])', list);
	let active = -1;
	const setActive = i => { const o = opts(); if (!o.length) return; active = (i + o.length) % o.length;
		o.forEach((x, k) => x.classList.toggle('is-active', k === active)); o[active].scrollIntoView({ block: 'nearest' }); };
	const place = () => {
		const r = btn.getBoundingClientRect(), h = list.offsetHeight, up = r.bottom + 4 + h > innerHeight && r.top - 4 - h > 0;
		dd.dataset.drop = up ? 'up' : 'down'; list.style.minWidth = r.width + 'px';
		const w = list.offsetWidth, right = r.left + r.width / 2 > innerWidth / 2; /* 靠右的触发器,列表右对齐 */
		list.style.left = Math.max(8, Math.min(right ? r.right - w : r.left, innerWidth - w - 8)) + 'px'; dd.dataset.align = right ? 'right' : 'left';
		list.style.top = (up ? r.top - 4 - h : r.bottom + 4) + 'px';
	};
	const open = () => { $$('.hl-dropdown[data-open="true"]').forEach(o => o !== dd && o.close());
		dd.dataset.open = 'true'; btn.setAttribute('aria-expanded', 'true'); place(); setActive(opts().findIndex(o => o.getAttribute('aria-selected') === 'true')); };
	const close = () => { dd.dataset.open = 'false'; btn.setAttribute('aria-expanded', 'false'); };
	const pick = o => { const same = o.getAttribute('aria-selected') === 'true';
		$$('[role="option"]', list).forEach(x => x.setAttribute('aria-selected', x === o));
		btn.textContent = o.dataset.label || o.textContent; dd.dataset.value = o.dataset.value; close(); btn.focus();
		if (!same) dd.dispatchEvent(new CustomEvent('change', { detail: o.dataset.value })); };
	dd.close = close;
	btn.addEventListener('click', e => { e.stopPropagation(); dd.dataset.open === 'true' ? close() : open(); });
	list.addEventListener('click', e => { e.stopPropagation(); const o = e.target.closest('[role="option"]'); if (o && o.getAttribute('aria-disabled') !== 'true') pick(o); });
	list.addEventListener('mousemove', e => { const o = e.target.closest('[role="option"]'); if (o) setActive(opts().indexOf(o)); });
	btn.addEventListener('keydown', e => { const isOpen = dd.dataset.open === 'true';
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); isOpen ? setActive(active + (e.key === 'ArrowDown' ? 1 : -1)) : open(); }
		else if ((e.key === 'Enter' || e.key === ' ') && isOpen) { e.preventDefault(); pick(opts()[active]); }
		else if (e.key === 'Escape' || e.key === 'Tab') close(); });
}
const closeDropdowns = () => $$('.hl-dropdown').forEach(d => d.close && d.close());
document.addEventListener('click', closeDropdowns);
addEventListener('resize', closeDropdowns);
addEventListener('scroll', e => { if (!e.target.closest?.('.hl-listbox')) closeDropdowns(); }, { passive: true, capture: true });

const ctlVal = el => el.matches('.hl-switch') ? (el.getAttribute('aria-checked') === 'true' ? '1' : '0')
	: el.matches('.hl-chip') ? (el.getAttribute('aria-pressed') === 'true' ? '1' : '0')
	: el.matches('.hl-dropdown') ? el.dataset.value
	: el.matches('.hl-list') ? $$('input', el).map(i => i.value.trim()).filter(Boolean).join('\n')
	: el.value;

/* 不带绑定的控件片段(弹窗、工具用) */
const swH = (on, extra = '') => `<button type="button" class="hl-switch" role="switch" aria-checked="${!!on}" ${extra}></button>`;
const selH = (opts, val, extra = '') => { opts = opts.map(o => Array.isArray(o) ? o : [o, o]);
	if (val != null && val !== '' && !opts.some(o => String(o[0]) === String(val))) opts = [...opts, [val, `${val}(当前值)`]];
	return `<select class="hl-select" ${extra}>${opts.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(val ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`; };
const inpH = (val = '', ph = '', type = 'text', extra = '') => `<input class="hl-input" type="${type}" value="${esc(val)}" placeholder="${esc(ph)}" ${extra}>`;
const areaH = (val = '', ph = '', rows = 4, extra = '') => `<textarea class="hl-textarea" rows="${rows}" placeholder="${esc(ph)}" ${extra}>${esc(val)}</textarea>`;
const ddH = (label, groups, val, extra = '') => {
	const all = groups.flatMap(g => g[1]); let cur = all.find(o => o[0] === val);
	if (!cur) { cur = val ? [val, `${val}(当前值)`, ''] : all[0]; if (val) groups = [...groups, ['', [cur]]]; }
	return `<div class="hl-dropdown" data-value="${esc(cur[0])}" ${extra}>
		<button class="hl-dropdown-trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-label="${label}">${cur[1]}</button>
		<div class="hl-listbox" role="listbox">${groups.map(([g, opts], i) => `${i ? '<hr>' : ''}${g ? `<div class="hl-listbox-label">${g}</div>` : ''}${opts.map(([v, t, d]) =>
			`<div role="option" data-value="${esc(v)}" data-label="${esc(t)}" data-desc="${esc(d || '')}" aria-selected="${v === cur[0]}"><span class="hl-opt-text">${t}${d ? `<small>${d}</small>` : ''}</span></div>`).join('')}`).join('')}</div></div>`;
};
const listItem = (v, ph) => `<div class="hl-list-item">${inpH(v, ph)}<button type="button" class="hl-square-btn hl-list-del" aria-label="删除">${IC.x}</button></div>`;

/* 通用交互:开关、多选胶囊、下拉、标签、折叠。pg 为空 = 弹窗里用,不参与保存胶囊 */
function bindControls(root, pg) {
	const changed = el => { pg?.touch(el); el.dispatchEvent(new CustomEvent('hl-change', { bubbles: true })); };
	$$('.hl-switch', root).forEach(s => { if (s._b) return; s._b = 1;
		s.set = on => { s.setAttribute('aria-checked', on); if (s.dataset.reveal) document.getElementById(s.dataset.reveal).dataset.collapsed = !on; changed(s); };
		s.addEventListener('click', async () => { if (s.disabled) return; const on = s.getAttribute('aria-checked') !== 'true';
			if (s.guard && !(await s.guard(on))) return; s.set(on); }); });
	$$('.hl-chip[aria-pressed]', root).forEach(c => { if (c._b) return; c._b = 1; c.addEventListener('click', () => { c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); changed(c); }); });
	$$('.hl-dropdown', root).forEach(dd => { if (dd._b) return; dd._b = 1; bindDropdown(dd); dd.addEventListener('change', () => { changed(dd);
		const o = $('[aria-selected="true"]', dd), d = dd.closest('.hl-row')?.querySelector('.hl-row-label small'); if (d && o.dataset.desc) d.textContent = o.dataset.desc; }); });
	$$('input.hl-input, textarea.hl-textarea, select.hl-select', root).forEach(el => { if (el._b || el.closest('.hl-list')) return; el._b = 1;
		el.addEventListener('input', () => changed(el)); if (el.tagName === 'SELECT') el.addEventListener('change', () => changed(el)); });
	$$('.hl-list', root).forEach(l => { if (l._b) return; l._b = 1; const ph = l.dataset.ph || '';
		l.addEventListener('input', () => changed(l));
		l.addEventListener('click', e => {
			if (e.target.closest('.hl-list-del')) { e.target.closest('.hl-list-item').remove(); changed(l); }
			else if (e.target.closest('.hl-list-add')) { $('.hl-list-add', l).parentElement.insertAdjacentHTML('beforebegin', listItem('', ph)); $$('input', l).pop().focus(); } }); });
	$$('[data-tabs]', root).forEach(g => { if (g._b) return; g._b = 1; const btns = $$(':scope > .hl-chips > [data-tab]', g);
		g.pick = (t, quiet) => {
			btns.forEach(x => x.setAttribute('aria-selected', x === t));
			$$(':scope > .tabpanel', g).forEach(p => { const on = p.id === t.dataset.tab; p.hidden = !on;
				if (on) { if (!quiet) { p.classList.remove('view-enter'); void p.offsetWidth; p.classList.add('view-enter'); }
					const lz = lazyTabs.get(p.id); if (lz) { lazyTabs.delete(p.id); lz(p); } } });
		};
		btns.forEach(t => t.addEventListener('click', () => { g.pick(t); pg?.rememberTabs(); }));
		const first = btns.find(b => b.getAttribute('aria-selected') === 'true'), lz = first && lazyTabs.get(first.dataset.tab);
		if (lz) { lazyTabs.delete(first.dataset.tab); lz(document.getElementById(first.dataset.tab)); } });
	const setCollapse = (b, open) => { b.setAttribute('aria-expanded', open); b.setAttribute('aria-label', open ? '收起' : '展开'); const c = document.getElementById(b.dataset.collapse); if (c) c.dataset.collapsed = !open; b.dispatchEvent(new CustomEvent('hl-collapse', { detail: open })); };
	$$('[data-collapse]', root).forEach(b => { if (b._b) return; b._b = 1; const key = 'dorado-open:' + b.dataset.collapse; b.setOpen = o => setCollapse(b, o);
		const head = b.closest('.adv-head'); if (head) head.addEventListener('click', e => { if (!e.target.closest('button,a,input,select,textarea')) b.click(); });
		if (b.hasAttribute('data-remember') && store.get(key) === '1') setCollapse(b, true);
		b.addEventListener('click', () => { const open = b.getAttribute('aria-expanded') !== 'true'; setCollapse(b, open); if (b.hasAttribute('data-remember')) store.set(key, open ? '1' : '0'); }); });
}

/* ---------- 页面:控件 ↔ 配置 绑定 + 保存胶囊 ---------- */
let cur = null, pendingN = 0;

class Page {
	constructor(def) { this.def = def; this.items = new Map(); this.dirty = new Map(); this.seq = 0; this.native = new Set(); this.polls = []; }
	/* ref:'配置.段.选项',或 {get(), set(v)};返回带 data-b 的属性串 */
	reg(ref, o, kind) {
		const id = String(++this.seq); let b = { id, kind, o };
		if (typeof ref === 'string') {
			const p = ref.split('.'), c = p[0], opt = p[p.length - 1], s = p.slice(1, -1).join('.');
			b.get = () => uci.get(c, s, opt); b.set = v => (v == null || v === '' || (Array.isArray(v) && !v.length)) ? uci.unset(c, s, opt) : uci.set(c, s, opt, v);
		} else Object.assign(b, ref);
		let v = b.get ? b.get() : null; if (v == null) v = o.def ?? '';
		b.val = v; this.items.set(id, b); return [b, `data-b="${id}" ${o.attr || ''}`];
	}
	sw(ref, o = {}) { const [b, a] = this.reg(ref, o, 'sw'); const on = o.inv ? !truthy(b.val) : truthy(b.val); return swH(on, `${a} ${o.disabled ? 'disabled' : ''}`); }
	inp(ref, o = {}) { const [b, a] = this.reg(ref, o, 'inp'); return inpH(Array.isArray(b.val) ? b.val.join(' ') : b.val, o.ph || '', o.input || 'text', a); }
	area(ref, o = {}) { const [b, a] = this.reg(ref, o, 'area'); return areaH(b.val, o.ph || '', o.rows || 4, a); }
	sel(ref, opts, o = {}) { const [b, a] = this.reg(ref, o, 'sel'); return selH(opts, b.val, a); }
	dd(ref, label, groups, o = {}) { const [b, a] = this.reg(ref, o, 'dd'); return ddH(label, groups, b.val, a); }
	chip(ref, text, o = {}) { const [b, a] = this.reg(ref, o, 'chip'); return `<button type="button" class="hl-chip" aria-pressed="${truthy(b.val)}" ${a}>${text}</button>`; }
	list(ref, o = {}) { const [b, a] = this.reg(ref, o, 'list'); const v = b.val === '' ? [] : L.toArray(b.val);
		return `<div class="hl-list hl-stack" data-ph="${esc(o.ph || '')}" ${a}>${v.map(x => listItem(x, o.ph || '')).join('')}<div class="ctl-group"><button type="button" class="hl-btn hl-btn-sm hl-btn-outline hl-list-add">${o.add || '添加'}</button></div></div>`; }
	/* 定时刷新:马上跑一次,之后每 s 秒;页面重画时自动停掉旧的。
	   标签页在后台时不问,只每 5 分钟问一次,免得登录过期;回到前台马上刷新 */
	poll(fn, s) { let busy = false, last = 0; const f = () => { if (busy) return Promise.resolve(); busy = true; last = Date.now(); return Promise.resolve().then(fn).catch(() => {}).finally(() => { busy = false; }); };
		const t = () => document.hidden && Date.now() - last < 300000 ? Promise.resolve() : f(); t.now = f;
		this.polls.push(t); f(); poll.add(t, s); return f; }
	/* 控件当前值 → 写入配置用的值 */
	out(b, el) { const v = ctlVal(el), o = b.o;
		if (b.kind === 'sw' || b.kind === 'chip') { const on = (v === '1') !== !!o.inv; return on ? (o.on ?? '1') : (o.off ?? '0'); }
		if (b.kind === 'list') return v ? v.split('\n') : [];
		if (o.multi) return v.trim() ? v.trim().split(/\s+/) : [];
		return b.kind === 'area' ? v : v.trim(); }
	bind(root) { this.root = root; $$('[data-b]', root).forEach(el => { const b = this.items.get(el.dataset.b); if (b) { b.el = el; b.orig = ctlVal(el); el.hlb = b; } }); bindControls(root, this);
		root.addEventListener('widget-change', e => { const m = e.target.closest('.cbi-map'); if (m && !e.target.closest('.modal')) { this.native.add(m); this.bar(); } }); }
	touch(el) { const b = el.hlb; if (!b) return; if (el.getAttribute('aria-invalid') === 'true') this.valid(b);
		ctlVal(el) === b.orig ? this.dirty.delete(b.id) : this.dirty.set(b.id, b); this.bar(); }
	/* 列表类操作(增删一行):动作已写进 uci 内存,用一个标记算作一项更改 */
	mark(key, on = true) { on ? this.dirty.set('#' + key, { mark: true }) : this.dirty.delete('#' + key); this.bar(); }
	/* 盯住某类配置段:和现在相比有没有变(加一条再删掉 = 没变)。返回的函数在每次改动后调用 */
	track(conf, type) { const snap = () => JSON.stringify(uci.sections(conf, type).map(s => Object.entries(s).filter(([k]) => k[0] !== '.').sort())); let was = snap(); const f = () => this.mark(conf + '.' + type, snap() !== was); f.reset = () => { was = snap(); }; return f; }
	get count() { return this.dirty.size + this.native.size; }
	bar() { cur === this && updateBar(); }
	valid(b) { const { o, el } = b; if (!el || el.disabled) return true;
		if (b.kind === 'inp' && (o.type || o.check || o.required)) return check(el, o.type, !o.required, o.check);
		if (b.kind === 'list' && (o.type || o.check)) return $$('input', el).map(i => check(i, o.type, true, o.check)).every(Boolean);
		return true; }
	validate() { const bad = [...this.dirty.values()].filter(b => !b.mark && !this.valid(b)); if (!bad.length) return true;
		const el = bad[0].el, p = el.closest('.tabpanel[hidden]'); if (p) { const t = $(`[data-tab="${p.id}"]`); t?.click(); }
		el.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast('有内容填得不对，请看红色提示'); return false; }
	rememberTabs() { session.set('dorado-tabs', JSON.stringify({ p: L.env.requestpath?.join('/'), t: $$('[data-tabs]', this.root).map(g => $$(':scope > .hl-chips > [data-tab]', g).findIndex(b => b.getAttribute('aria-selected') === 'true')) })); }
	restoreTabs() { try { const s = JSON.parse(session.get('dorado-tabs') || '{}'); if (s.p !== L.env.requestpath?.join('/')) return;
		$$('[data-tabs]', this.root).forEach((g, i) => { const b = $$(':scope > .hl-chips > [data-tab]', g)[s.t[i]]; if (b && s.t[i] > 0) g.pick(b, true); }); } catch (e) {} }
	/* 写进 LuCI 会话(还没生效) */
	async save() {
		if (!this.validate()) return false;
		if (this.def.beforeSave && (await this.def.beforeSave.call(this.def, this)) === false) return false;
		for (const b of this.dirty.values()) if (!b.mark) await b.set(this.out(b, b.el), b.el);
		await this.def.onSave?.call(this.def, this);
		for (const m of this.native) await dom.callClassMethod(m, 'save');
		await uci.save(); ui.changes.renderChangeIndicator(await uci.changes());
		this.dirty.clear(); this.native.clear(); this.items.forEach(b => { if (b.el) b.orig = ctlVal(b.el); }); this.def.saved?.call(this.def, this); updateBar();
		return true;
	}
	async apply() {
		if (this.def.apply) return this.def.apply.fn.call(this.def, this);
		if (!(await this.save())) return;
		this.rememberTabs();
		if (pendingN) ui.changes.apply(true); else { await this.def.afterApply?.call(this.def, this); toast('已保存'); await this.reload(); }
	}
	/* 立即生效的小操作(删公钥之类)做完要重画页面,先确认没有没保存的更改 */
	clean() { if (this.count) throw new Error('请先保存或重置当前没保存的更改'); }
	async reload() { (this.def.configs || []).forEach(c => uci.unload(c)); this.rememberTabs(); await this.draw(await this.fetch()); }
	fetch() { return Promise.all([Promise.all((this.def.configs || []).map(c => L.resolveDefault(uci.load(c)))), Promise.resolve(this.def.load?.call(this.def))]).then(r => r[1]); }
	async draw(data) {
		this.items.clear(); this.dirty.clear(); this.native.clear(); this.polls.splice(0).forEach(f => poll.remove(f)); this.data = data;
		const box = document.createElement('div'); box.className = 'hl-view'; box.innerHTML = this.def.html.call(this.def, this, data);
		/* 先插进页面再绑定(折叠、标签按 id 找元素) */
		if (this.root?.isConnected) { this.root.replaceWith(box); this.finish(box); } else this._pending = box;
		return box;
	}
	finish(box) { cur = this; this.bind(box); this.restoreTabs(); this.def.bind?.call(this.def, box, this.data, this); updateBar(); }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) cur?.polls.forEach(t => t.now?.()); });

function updateBar() {
	const b = $('#savebar'); if (!b) return; const m = cur?.def.apply, n = cur?.count || 0, staged = !n && pendingN > 0;
	$('#dirtyText').innerHTML = staged ? '有更改已保存，还没应用' : `<b>${n}</b> 项更改${m ? '未应用' : '未保存'}`;
	$('#sbReset').hidden = staged; $('#sbRevert').hidden = $('#sbView').hidden = !staged;
	$('#sbSave').hidden = staged || !!m; $('#sbApply').textContent = staged ? '应用' : m ? m.text : '保存并应用';
	b.dataset.show = n || pendingN ? 'true' : 'false';
}
function initBar() {
	/* LuCI 顶部的"未保存更改 N"指示器改由胶囊承担 */
	ui.changes.setIndicator = n => { pendingN = n || 0; updateBar(); };
	const guard = async (id, fn) => { const b = $(id); if (b.disabled) return; b.disabled = true;
		try { await fn(); } catch (e) { toast('没有成功:' + (e?.message || e), 6000); } finally { b.disabled = false; updateBar(); } };
	$('#sbReset').onclick = () => guard('#sbReset', async () => { await cur.reload(); toast('已重置为保存前的值'); });
	$('#sbRevert').onclick = () => confirmDlg('撤销还没应用的更改?', '之前点过「保存」但还没应用的更改会全部丢弃。', '撤销', true, () => { setTimeout(() => ui.changes.revert(), 0); });
	$('#sbView').onclick = () => ui.changes.displayChanges();
	$('#sbSave').onclick = () => guard('#sbSave', async () => { if (await cur.save() && !pendingN) toast('已保存'); });
	$('#sbApply').onclick = () => guard('#sbApply', () => cur?.count ? cur.apply() : ui.changes.apply(true));
	if (ui.changes.changes) ui.changes.renderChangeIndicator(ui.changes.changes);
	updateBar();
}

/* 做一个页面:hl.page({configs, load(), html(pg, data), bind(root, data, pg), apply:{text, fn}}) */
const page = def => {
	const pg = new Page(def);
	return view.extend({
		load: () => pg.fetch(),
		render: data => pg.draw(data).then(box => { queueMicrotask(function wait() { box.isConnected ? pg.finish(box) : setTimeout(wait, 10); }); return box; }),
		handleSave: null, handleSaveApply: null, handleReset: null
	});
};

/* 把 LuCI 原来的页面嵌进一个标签里:样式由主题统一,保存走胶囊。tweak(map) 可去掉重复的部分 */
/* 这版 LuCI 可能给视图分配 Anonymous123Class，用 require 返回的实例识别嵌入页。
   并发加载结束后恢复原函数，并补执行同一期间其他页面的初始化。 */
const deferredViews = new Map();
let originalInit, loadingViews = 0;
function deferInit(...args) { deferredViews.set(this, args); }
async function loadEmbedded(path) {
    if (!loadingViews++) {
        originalInit = view.prototype.__init__;
        view.prototype.__init__ = deferInit;
    }
    try {
        const instance = await window.L.require('view.' + path.replace(/\//g, '.'));
        deferredViews.delete(instance);
        return instance;
    } finally {
        if (--loadingViews === 0) {
            const init = originalInit, pending = Array.from(deferredViews);
            deferredViews.clear();
            if (view.prototype.__init__ === deferInit) view.prototype.__init__ = init;
            for (const [instance, args] of pending) init.apply(instance, args);
        }
    }
}
async function embed(panel, path, tweak) {
	panel.innerHTML = card(spinBox()); const pg = cur, before = new Set(poll.queue || []);
	try {
		const v = await loadEmbedded(path);
		const node = await v.render(await v.load()); const wrap = E('div', { 'class': 'hl-native' }, node); dom.content(panel, wrap);
		(poll.queue || []).filter(q => !before.has(q) && !pg?.polls.includes(q.fn)).forEach(q => pg?.polls.push(q.fn)); /* 原页面自己的定时刷新,跟着本页一起停 */
		const el = $('.cbi-map', wrap), m = el && dom.findClassInstance(el); if (m && tweak) await tweak(m, wrap, v);
		return m;
	} catch (e) { panel.innerHTML = emptyRow('没能载入:' + esc(e.message)); }
}
/* 只留下(或去掉)原页面里的某几类段落,避免同一个选项在一页里出现两次、互相覆盖 */
function dropSections(m, types) { types = [].concat(types); m.children = m.children.filter(s => !types.includes(s.sectiontype)); if (m.children.length < 2) m.tabbed = false; return m.renderContents(); }
/* LuCI 自带的编辑弹窗关掉以后 */
const modalClosed = () => new Promise(res => { const b = document.body, on = () => b.classList.contains('modal-overlay-active'); let seen = on(); const o = new MutationObserver(() => { if (on()) seen = true; else if (seen) { o.disconnect(); setTimeout(res, 50); } }); o.observe(b, { attributes: true, attributeFilter: ['class'] }); });
/* 自己拼的 LuCI 表单(只含几段) */
async function mapInto(panel, m) { panel.innerHTML = card(spinBox()); const node = await m.render(); dom.content(panel, E('div', { 'class': 'hl-native' }, node)); }

/* 下载一段文本 */
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

return baseclass.extend({
	IC, esc, card, row, rowStack, kv, table, tableRows, btn, state, badge, meter, section, advanced, reveal, emptyRow, note, tabs, more, pair, url, spinBox,
	$, $$, firmware, pad, fmtBytes, fmtVol, fmtDur, fmtTime, live, setMeter, truthy, store, session,
	toast, dialog, confirm: confirmDlg, plugin, busy: busyDlg, run, check, openOverlay, closeOverlay, bindControls, ctlVal,
	swH, selH, inpH, areaH, ddH, page, embed, mapInto, dropSections, modalClosed, download, initBar, updateBar
});
