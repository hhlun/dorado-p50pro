'use strict';
'require baseclass';
'require ui';
'require rpc';
'require poll';
'require hl';

/* 外壳:导航、搜索、深浅色、退出、保存胶囊、新短信提醒 */
const { $, $$, IC, esc } = hl;
const THEME = 'dorado-theme', CAP = 'dorado-sms-capsule';
const ICONS = { status: IC.status, system: IC.system, udx: IC.udx, network: IC.network };
/* 不在导航里、但能打开的 LuCI 原页面 */
const EXTRA = { 'network/dhcp': 'DHCP 全部选项', 'network/dns-full': 'DNS 全部选项', 'status/nftables': '防火墙实际规则', 'system/leds': 'LED', 'system/admin/uhttpd': '网页服务' };
const TITLES = { 'status/overview': '状态' };
const smsHistory = rpc.declare({ object: 'udx.cellular', method: 'sms_history_status', expect: { '': {} } });
/* 壳子断电会丢时间:登录后把浏览器的时间报给它,由它判断可不可信、要不要用 */
const offerClock = rpc.declare({ object: 'dorado.clock', method: 'offer', params: ['time'] });

/* 在插件卡片里打开 */
const EMBED = 'embed' in document.documentElement.dataset;

let NAV = [], ALL = [], here = '';
const link = p => L.url('admin/' + p);

/* 导航滑块:鼠标进入导航区后跟着鼠标走(弹簧物理,略带磁吸和拉伸),移出回到当前页;点击才跳转 */
function navFollow(nav) {
	const ind = $('.hl-nav-indicator', nav), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
	let x = 0, w = 0, vx = 0, vw = 0, tx = 0, tw = 0, raf = 0, last = 0, ready = false, hover = null, mx = 0;
	const target = () => {
		const el = hover || $('[aria-current="page"]', nav);
		if (!el) { tw = 0; return; }
		ind.classList.toggle('is-alert', el.classList.contains('has-alert')); /* 有未看短信时,气泡停在 Dorado 上变浅红 */
		const pull = hover ? Math.max(-6, Math.min(6, (mx - (el.offsetLeft + el.offsetWidth / 2)) * 0.12)) : 0; /* 磁吸:往鼠标方向偏一点 */
		tx = el.offsetLeft + pull; tw = el.offsetWidth;
	};
	const draw = () => {
		const sq = Math.min(Math.abs(vx) / 6000, 0.07); /* 移动越快越扁一点,像液体 */
		ind.style.width = Math.max(0, w) + 'px';
		ind.style.transform = `translateX(${x}px) scaleY(${1 - sq})`;
	};
	const step = t => {
		const dt = Math.min((t - last) / 1000, 1 / 30); last = t;
		const ax = 420 * (tx - x) - 30 * vx, aw = 300 * (tw - w) - 26 * vw; /* 宽度弹簧略软 → 移动时自然拉长 */
		vx += ax * dt; vw += aw * dt; x += vx * dt; w += vw * dt; draw();
		if (Math.abs(tx - x) + Math.abs(tw - w) + Math.abs(vx) + Math.abs(vw) > 0.3) raf = requestAnimationFrame(step);
		else { x = tx; w = tw; vx = vw = 0; draw(); raf = 0; }
	};
	const go = () => {
		target();
		if (!ready || still) { x = tx; w = tw; ready = true; draw(); return; }
		if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
	};
	nav.dataset.follow = '';
	nav.addEventListener('pointermove', e => {
		const r = nav.getBoundingClientRect(); mx = e.clientX - r.left;
		hover = e.target.closest('.hl-nav-item') || hover; go();
	});
	nav.addEventListener('pointerleave', () => { hover = null; go(); });
	return go;
}
let navGo = null;
const placeIndicator = () => { const nav = $('#nav'); if (nav) (navGo ||= navFollow(nav))(); };

/* ---------- 新短信提醒:只认短信自己的 read,不另外记状态。登录后胶囊最多弹一次;有未读时 Dorado 图标变粉、子菜单带数字;进短信页 = 全部已读(sms.js 负责写回设备) ---------- */
const SMS = { unseen: 0, from: '' };
const smsCount = p => p === 'udx/sms' && SMS.unseen ? `<span class="pop-count">${SMS.unseen}</span>` : '';
function smsFeed(history) {
	const fresh = (Array.isArray(history?.inbox) ? history.inbox : []).filter(r => !r.read), names = [...new Set(fresh.map(r => r.peer || r.number || '未知号码'))];
	const inPage = here === 'udx/sms'; if (inPage && fresh.length) hl.session.set(CAP, '1');
	SMS.unseen = inPage ? 0 : fresh.length; SMS.from = names[0] ? names[0] + (names.length > 1 ? ' 等' : '') : '';
	smsShow();
}
function smsShow() {
	const n = SMS.unseen, cap = $('#smscap'); if (!cap) return;
	const udx = NAV.find(s => s.id === 'udx');
	$$('#nav [data-sec="udx"]').forEach(a => { a.classList.toggle('has-alert', n > 0); a.href = link(n > 0 ? 'udx/sms' : `udx/${udx.pages[0].name}`); });
	$('#mNavBtn').classList.toggle('has-alert', n > 0); popSec = null; placeIndicator();
	const show = n > 0 && hl.session.get(CAP) !== '1';
	if (show) $('#smscapText').textContent = `${n} 条新短信 · ${SMS.from}`;
	cap.dataset.show = show ? 'true' : 'false';
}
const smsPoll = () => L.resolveDefault(smsHistory(), {}).then(smsFeed);

/* ---------- 悬停子菜单 ---------- */
let popTimer, popSec = null;
const pageLink = p => `<a href="${link(p.path)}" ${here === p.path ? 'aria-current="page"' : ''}>${esc(p.title)}${smsCount(p.path)}</a>`;
function showPop(a) {
	const s = NAV.find(x => x.id === a.dataset.sec), pop = $('#navPop'); if (!s) return;
	if (popSec !== s.id) { pop.innerHTML = `<div class="nav-pop-label">${esc(s.label)}</div>` + s.pages.map(pageLink).join(''); popSec = s.id; }
	const r = a.getBoundingClientRect();
	pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + 'px'; pop.style.top = r.bottom + 8 + 'px'; pop.dataset.open = 'true';
}
const hidePop = () => { $('#navPop').dataset.open = 'false'; popSec = null; };

/* ---------- 深浅色:默认跟随系统;点到和系统一样的颜色 = 回到跟随系统 ---------- */
const sysDark = matchMedia('(prefers-color-scheme: dark)'), sysTheme = () => sysDark.matches ? 'dark' : 'light';
function applyTheme(t) { document.documentElement.dataset.theme = t; $('.i-sun').style.display = t === 'dark' ? 'none' : ''; $('.i-moon').style.display = t === 'dark' ? '' : 'none'; }
function setTheme(t) { hl.store.set(THEME, t === sysTheme() ? null : t); applyTheme(t); }

function buildShell() {
	$('#shellBtns').innerHTML = `<button class="hl-icon-btn m-nav-btn" id="mNavBtn" aria-label="菜单">${IC.menu}</button>
		<button class="hl-icon-btn" aria-label="刷新" id="refreshBtn">${IC.refresh}</button>
		<button class="hl-icon-btn" aria-label="切换深浅色" id="themeBtn"><span class="i-sun">${IC.sun}</span><span class="i-moon" style="display:none">${IC.moon}</span></button>
		<button class="hl-icon-btn" aria-label="搜索" id="searchBtn">${IC.search}</button>
		<button class="hl-icon-btn" aria-label="退出" id="logoutBtn">${IC.logout}</button>`;
	$('#nav').insertAdjacentHTML('beforeend', NAV.map(s => `<a class="hl-nav-item" data-sec="${s.id}" href="${link(s.pages[0].path)}" ${here.split('/')[0] === s.id ? 'aria-current="page"' : ''}>${ICONS[s.id] || IC.info}${esc(s.label)}</a>`).join(''));
	document.body.insertAdjacentHTML('beforeend', `
	<div class="hl-savebar" id="savebar"><span class="hl-savebar-text"><span class="hl-savebar-dot"></span><span id="dirtyText"></span></span>
		<button class="hl-btn" id="sbView" hidden>查看</button><button class="hl-btn hl-btn-danger" id="sbRevert" hidden>撤销</button><button class="hl-btn hl-btn-danger" id="sbReset">重置</button><button class="hl-btn" id="sbSave">保存</button><button class="hl-btn hl-btn-primary" id="sbApply">保存并应用</button></div>
	<div class="hl-savebar sms-cap" id="smscap" role="status"><span class="hl-savebar-text"><span class="hl-savebar-dot sms-dot"></span><span id="smscapText"></span></span><button class="hl-btn hl-btn-primary" id="smscapGo">查看</button></div>
	<div class="hl-toast" id="toast" role="status"><span></span></div>
	<div class="overlay" id="plug" data-lock="true"><div class="plug-card" role="dialog" aria-modal="true"><div class="plug-head"><h3></h3><button type="button" class="hl-icon-btn" aria-label="关闭" data-close>${IC.x}</button></div></div></div>
	<div class="overlay" id="dlg"></div>
	<div class="overlay" id="pal"><div class="palette"><div class="palette-in">${IC.search}<input id="palIn" placeholder="搜索页面…" autocomplete="off"><kbd>Esc</kbd></div><div class="palette-list" id="palList"></div></div></div>
	<div class="overlay" id="msheet"><div class="m-sheet" id="msheetIn"></div></div>`);
}

function bindShell() {
	const nav = $('#nav'), pop = $('#navPop');
	$$('.hl-nav-item', nav).forEach(a => {
		a.addEventListener('mouseenter', () => { clearTimeout(popTimer); popTimer = setTimeout(() => showPop(a), popSec ? 0 : 90); });
		a.addEventListener('mouseleave', () => { clearTimeout(popTimer); popTimer = setTimeout(hidePop, 140); });
		a.addEventListener('focus', () => showPop(a));
	});
	pop.addEventListener('mouseenter', () => clearTimeout(popTimer));
	pop.addEventListener('mouseleave', () => { popTimer = setTimeout(hidePop, 140); });
	addEventListener('resize', () => { placeIndicator(); hidePop(); });
	document.fonts?.ready.then(placeIndicator);

	$('#refreshBtn').onclick = () => location.reload();
	$('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
	const saved = hl.store.get(THEME); applyTheme(saved === 'dark' || saved === 'light' ? saved : sysTheme());
	sysDark.addEventListener('change', () => { if (!hl.store.get(THEME)) applyTheme(sysTheme()); });
	$('#logoutBtn').onclick = () => hl.confirm('退出登录?', '会回到登录页。', '退出', false, () => { hl.session.set(CAP, null); hl.session.set('dorado-tabs', null); location.href = link('logout'); return new Promise(() => {}); });

	/* 搜索面板(Ctrl/⌘ + K) */
	const pal = $('#pal'), palIn = $('#palIn'), palList = $('#palList'); let act = 0;
	const renderPal = () => {
		const q = palIn.value.trim().toLowerCase(), hits = ALL.filter(x => !q || (x.title + x.sec + x.path + (x.words || '')).toLowerCase().includes(q));
		act = Math.min(act, Math.max(hits.length - 1, 0));
		palList.innerHTML = hits.length ? hits.map((x, i) => `<a href="${x.href || link(x.path)}" class="${i === act ? 'is-active' : ''}"><span>${esc(x.title)}</span><span>${esc(x.sec)}</span></a>`).join('') : '<div class="palette-empty">没有匹配的页面</div>';
	};
	const openPal = () => { palIn.value = ''; act = 0; renderPal(); hl.openOverlay(pal); setTimeout(() => palIn.focus(), 30); };
	$('#searchBtn').onclick = openPal;
	palIn.oninput = () => { act = 0; renderPal(); };
	palIn.onkeydown = e => {
		const n = $$('a', palList).length;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); act = (act + (e.key === 'ArrowDown' ? 1 : -1) + n) % Math.max(n, 1); renderPal(); $('.is-active', palList)?.scrollIntoView({ block: 'nearest' }); }
		else if (e.key === 'Enter') $('.is-active', palList)?.click();
	};
	palList.addEventListener('mousemove', e => { const a = e.target.closest('a'); if (a) { $$('a', palList).forEach(x => x.classList.toggle('is-active', x === a)); act = $$('a', palList).indexOf(a); } });

	/* 手机菜单 */
	const ms = $('#msheet');
	$('#mNavBtn').onclick = () => { $('#msheetIn').innerHTML = NAV.map(s => `<h4>${esc(s.label)}</h4>` + s.pages.map(pageLink).join('')).join(''); hl.openOverlay(ms); };
	ms.addEventListener('click', e => { if (e.target === ms) hl.closeOverlay(ms); });

	[$('#dlg'), pal].forEach(o => o.addEventListener('mousedown', e => { if (e.target === o) hl.closeOverlay(o); }));
	document.addEventListener('keydown', e => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); pal.dataset.open === 'true' ? hl.closeOverlay(pal) : openPal(); }
		if (e.key === 'Escape') {
			const open = $$('.overlay[data-open="true"]:not(#plug)'); open.forEach(hl.closeOverlay); hidePop();
			if (!open.length && !e.defaultPrevented) EMBED ? parent.postMessage('dorado-plugin-close', location.origin) : hl.plugin.close();
		}
	});
	$('#smscap').addEventListener('click', e => { hl.session.set(CAP, '1'); if (e.target.closest('#smscapGo')) location.href = link('udx/sms'); else smsShow(); });
}

/* 搜索时多认几个词 */
const WORDS = { 'network/lan': 'dhcp ip 地址 租约 网关', 'network/firewall': '端口转发 dmz nat ping', 'network/advanced': '路由 route', 'network/network': 'wan wan6 usb mtu', 'system/admin': '密码 ssh 公钥', 'system/system': '主机名 时区 ntp 语言',
	'system/plugins': '安装 卸载 apk 软件包 esim euicc 小白卡', 'system/advanced': '启动项 计划任务 定时重启 挂载 公钥 cron', 'system/maintenance': '刷机 固件 升级 重启 recovery 备份 恢复出厂', 'udx/cellular': 'apn 漫游 飞行模式 信号 sim', 'udx/bands': '锁频 锁小区 运营商', 'udx/usb': 'ncm rndis ecm acm', 'udx/advanced': 'at imei ddr ubi', 'status/realtime': '流量 进程 连接 温度 cpu', 'status/syslog': 'dmesg 内核日志' };

function init(tree) {
	const req = L.env.requestpath || []; here = req.slice(1).join('/'); const node = tree.children?.admin;
	/* 导航栏只放系统自己的页面,别的软件包带来的都归「插件」 */
	const own = p => p.action?.type === 'view' && /^hl\//.test(p.action.path);
	NAV = ui.menu.getChildren(node).filter(n => n.title && n.name !== 'logout').map(n => ({ id: n.name, label: _(n.title),
		pages: ui.menu.getChildren(n).filter(p => p.title && own(p)).map(p => ({ name: p.name, path: `${n.name}/${p.name}`, title: _(p.title) })) })).filter(s => s.pages.length);
	ALL = NAV.flatMap(s => s.pages.map(p => ({ ...p, sec: s.label, words: WORDS[p.path] })));
	Object.entries(node?.children || {}).forEach(([id, n]) => id !== 'logout' && ui.menu.getChildren(n).filter(p => p.title && !own(p)).forEach(p => {
		const path = `${id}/${p.name}`; ALL.push({ path, title: _(p.title), sec: '插件', href: link('system/plugins') + '#' + path }); }));
	/* 访问的是目录(如 admin/status)时,以实际落到的页面为准 */
	if (!ALL.some(p => p.path === here) && L.env.dispatchpath) { const d = L.env.dispatchpath.slice(1).join('/'); if (ALL.some(p => p.path === d)) here = d; }
	const sec = NAV.find(s => s.id === here.split('/')[0]), pg = ALL.find(p => p.path === here) || ALL.find(p => here.startsWith(p.path + '/'));
	const title = EXTRA[here] || pg?.title || document.title.split(' | ')[1] || '';
	$('#crumb').innerHTML = `${esc(sec?.label || '')}${IC.chev}${esc(title)}`; $('#pageTitle').textContent = TITLES[here] || title;
	buildShell(); hl.initBar(); bindShell(); placeIndicator();
	/* 卡片里的插件有几页:它的页面可能放在菜单任何地方,名单由插件页给 */
	if (EMBED) {
		const at = L.env.dispatchpath?.slice(1).join('/'), find = path => path.split('/').reduce((n, k) => n && ui.menu.getChildren(n).find(c => c.name === k), node);
		const kids = (parent.doradoPages?.() || []).map(path => [path, find(path)]).filter(([, n]) => n?.title);
		const on = kids.map(k => k[0]).filter(p => [here, at].some(h => h === p || h?.startsWith(p + '/'))).sort((a, b) => b.length - a.length)[0];
		if (kids.length > 1) { const t = $('#tabmenu'); t.className = 'hl-chips'; t.style.display = ''; t.innerHTML = kids.map(([path, n]) => `<a class="hl-chip" role="tab" aria-selected="${path === on}" href="${link(path)}">${esc(_(n.title))}</a>`).join(''); }
		/* LuCI 自带的表单不走胶囊:改过又没点保存,关卡片前要问一句 */
		document.addEventListener('widget-change', e => { if (e.target.closest('.cbi-map')) window.doradoEdited = true; });
		document.addEventListener('click', e => { if (e.target.closest('.cbi-page-actions')) window.doradoEdited = false; }, true);
		return;
	}
	window.doradoPages = () => hl.plugin.pages;
	/* 第三方插件页面的三级标签 */
	const l3 = sec && node.children[sec.id]?.children?.[here.split('/')[1]];
	if (l3 && here.split('/').length > 2) { const kids = ui.menu.getChildren(l3).filter(k => k.title);
		if (kids.length > 1) { const t = $('#tabmenu'); t.className = 'hl-chips'; t.style.display = ''; t.innerHTML = kids.map(k => `<a class="hl-chip" role="tab" aria-selected="${here.split('/')[2] === k.name}" href="${link(here.split('/').slice(0, 2).join('/') + '/' + k.name)}">${esc(_(k.title))}</a>`).join(''); } }
	if (hl.session.get('dorado-clock') !== L.env.sessionid) offerClock(Math.floor(Date.now() / 1000)).then(() => hl.session.set('dorado-clock', L.env.sessionid)).catch(() => {});
	if (NAV.some(s => s.id === 'udx') && here !== 'udx/sms') { smsPoll(); poll.add(smsPoll, 15); }
}

return baseclass.extend({
	__init__() { ui.menu.load().then(init); },
	/* 短信页自己拿到数据后喂给外壳,省一次请求 */
	smsFeed
});
