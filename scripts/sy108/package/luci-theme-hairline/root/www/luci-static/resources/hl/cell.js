'use strict';
'require baseclass';
'require rpc';

/* 蜂窝状态的解读:运营商、注册、制式、信号。概览、蜂窝网络、频段页共用 */
const num = x => x == null || x === '' || !Number.isFinite(+x) ? null : +x;
const BRANDS = { china_mobile: '中国移动', china_unicom: '中国联通', china_telecom: '中国电信', china_broadnet: '中国广电' };
const STATES = { pdp_active: '数据已连接', idle: '数据未连接', uncertain: '连接状态不确定', waiting_sim: '等待 SIM 卡', waiting_radio: '等待射频开启', waiting_registration: '正在搜网', waiting_attachment: '等待附着数据网络', connecting: '正在连接' };
const SIM = { READY: '就绪', ABSENT: '未插卡', NOT_READY: '未就绪', UNKNOWN: '未知', SIM_PIN: '需要 PIN', SIM_PUK: '需要 PUK' };
const MODES = { auto: ['nr_lte', 'sa_nsa'], sa: ['nr_only', 'sa_only'], nsa: ['nr_lte', 'nsa_only'], lte: ['lte_only', 'sa_nsa'], all: ['nr_lte_wcdma_gsm', 'sa_nsa'] };
const statusRPC = rpc.declare({ object: 'udx.cellular', method: 'status', expect: { '': {} }, reject: true });

function modeOf(c) {
	return c.mode === 'lte_only' ? 'lte' : c.mode === 'nr_only' ? 'sa' : c.mode === 'nr_lte_wcdma_gsm' ? 'all' : c.nr_capability?.mode === 'nsa_only' ? 'nsa' : 'auto';
}
function serving(c) {
	const s = (Array.isArray(c.cells) ? c.cells : []).filter(x => x && x.serving);
	return s.find(x => String(x.rat).toLowerCase() === 'nr') || s[0] || null;
}
function info(c) {
	c = c || {}; const op = c.operator || {}, l = c.registration || {}, n = c.nr_registration || {}, regs = [n, l];
	const isReg = r => !!r.registered || [1, 5].includes(num(r.status));
	const reg = regs.find(isReg) || regs.find(r => [2, 3].includes(num(r.status))) || regs.find(r => num(r.status) != null) || {};
	const registered = isReg(reg), roaming = registered && regs.some(r => r.roaming === true || num(r.status) === 5), sim = c.sim?.state;
	const cell = serving(c), nrSa = isReg(n) && !isReg(l), rat = cell ? String(cell.rat).toLowerCase() : null;
	const tech = !registered ? null : nrSa || (rat === 'nr' && !isReg(l)) ? '5G SA' : rat === 'nr' ? (isReg(n) ? '5G' : '5G NSA') : rat === 'lte' ? '4G LTE' : null;
	const regText = registered ? (roaming ? '已注册(漫游)' : '已注册') : ({ 0: '未注册', 2: '正在搜网', 3: '注册被拒绝' })[num(reg.status)] || '未知';
	const slot = c.physical_sim?.slot, off = c.available === false;
	/* 漫游被数据漫游开关拦住:后端仍报 connecting,但不会去连 */
	const roamOff = !off && c.radio_enabled !== false && !c.service_stopped && roaming && c.roaming_allowed === false && c.state !== 'pdp_active';
	/* 该连却没连的原因;主动关掉的不算异常 */
	const reason = off ? '蜂窝服务暂时读不到' : c.radio_enabled === false ? '飞行模式已打开' : c.service_stopped ? '蜂窝服务已停止'
		: sim === 'ABSENT' ? '没有检测到 SIM 卡' : sim === 'NOT_READY' ? 'SIM 卡未就绪' : sim === 'SIM_PIN' || sim === 'SIM_PUK' ? 'SIM 卡' + SIM[sim]
		: num(reg.status) === 3 ? '网络拒绝注册，请检查 SIM 卡和漫游设置' : !registered ? '正在搜索网络' : roamOff ? '漫游中，数据漫游已关闭' : c.state !== 'pdp_active' ? (STATES[c.state] || c.state || '数据未连接') : '';
	const wanted = c.radio_enabled !== false && c.automatic_connect !== false && !off && !roamOff;
	return { operator: BRANDS[op.brand] || op.name || op.plmn || BRANDS[op.home_brand] || null, plmn: op.plmn, registered, roaming, regText, sim, simText: SIM[sim] || sim || '未知',
		simName: slot == null ? null : 'SIM ' + (slot + 1), cell, tech, band: cell ? (cell.band || [].concat(cell.band_candidates || []).join(' / ')) : null, bw: cell?.bandwidth_mhz,
		connected: c.state === 'pdp_active', dataText: roamOff ? '数据漫游已关闭' : STATES[c.state] || c.state || '未知', reason, wanted, roamOff, waiting: ['connecting', 'waiting_registration', 'waiting_attachment', 'waiting_radio'].includes(c.state) };
}
const RANGE = { rsrp: [-125, -70], rsrq: [-20, -3], sinr: [-5, 30] };
function metrics(c) {
	const x = serving(c || {}) || {}, s = c?.signal || {}, out = {};
	Object.keys(RANGE).forEach(k => { let v = num(x[k] ?? s[k]); if (k === 'rsrp' && v != null && v <= -140) v = null;
		const [lo, hi] = RANGE[k], pct = v == null ? null : Math.max(4, Math.min(100, Math.round((v - lo) / (hi - lo) * 100)));
		out[k] = { v, pct, word: pct == null ? '' : pct >= 70 ? '好' : pct >= 40 ? '中' : '差', bars: pct == null ? 0 : Math.ceil(pct / 20) }; });
	return out;
}
const neg = v => v == null ? '—' : String(Math.round(v * 10) / 10).replace('-', '−');

return baseclass.extend({ num, BRANDS, STATES, SIM, MODES, modeOf, serving, info, metrics, neg, status: statusRPC });
