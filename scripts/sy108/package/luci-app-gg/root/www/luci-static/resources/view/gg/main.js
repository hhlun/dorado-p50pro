'use strict';
'require rpc';
'require hl';

const { $, card, section, row, btn, note } = hl;
const status = rpc.declare({object: 'dorado.gg', method: 'status'});
const start = rpc.declare({object: 'dorado.gg', method: 'start', params: ['confirm', 'provider']});
const reasons = {
	ready: '请确认当前卡是 giffgaff，归属网不能唯一识别品牌。',
	sim: '未识别到支持的英国归属网。', data: '请先关闭移动数据和数据漫游。',
	network: '请等待中国大陆 4G 漫游注册。', usb: '请使用 NCM 连接。',
	apn: '请检查 APN。', used: '本次开机已有流量，请重启壳子后再试。',
	offload: '请先关闭硬件流量卸载。', recovery: '开机恢复未启用，请重新安装插件。', tools: '请检查系统依赖和防火墙。',
	busy: '任务执行中，请稍后刷新。', failed: '启动失败，请刷新状态。'
};
const results = {
	idle: '尚未执行', pending: '正在执行', ok: '下载完成，请到运营商账户核对消费。',
	unsafe: '未确认恢复，请重启壳子并检查移动数据和漫游开关。',
	failed: '未完成，请检查注册和拨号。', trace: '出口查询失败。',
	country: '未确认英国出口，已停止。', download: '下载失败。', limit: '已触发保护。'
};
return hl.page({
	load: () => status(),
	html() {
		return section('GG 保号', card(
			row('状态', '<span id="ggCheck"></span>') +
			row('上次结果', '<span id="ggResult"></span>') +
			row('下载服务', '<select id="ggService"><option value="">请选择</option><option value="cloudflare">Cloudflare · 120 KB</option></select>') +
			row(btn('刷新状态', '', 'id="ggRefresh"'), btn('执行一次', 'primary', 'id="ggStart"'))
		)) + note('查询出口也会产生费用。仅英国出口下载。执行时暂停互联网转发，请保持供电，不要切换 SIM 或卸载插件。');
	},
	bind(root, initial, pg) {
		const go = $('#ggStart', root), service = $('#ggService', root);
		let current = initial;
		function show(s) {
			current = s;
			$('#ggCheck', root).textContent = reasons[s.check] || '未知';
			$('#ggResult', root).textContent = (results[s.result] || '未知') + ' · 已用流量 ' + s.bytes + ' B';
			go.disabled = !service.value || s.check !== 'ready' || s.result === 'ok';
		}
		service.onchange = () => show(current);
		$('#ggRefresh', root).onclick = () => status().then(show);
		go.onclick = () => hl.confirm('确认使用 giffgaff 卡？', '将临时允许漫游并连接移动数据，产生费用。256 KiB 是保护阈值，实际费用以运营商为准。', '执行一次', false, () => {
			go.disabled = true;
			return start('GG120', service.value).then(show);
		});
		show(initial);
		pg.poll(() => current.result === 'pending' ? status().then(show) : undefined, 3);
	}
});
