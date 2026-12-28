'use strict';
'require form';
'require network';

return network.registerProtocol('udx', {
    getI18n : function() {
        return _('UDX710 cellular');
    },
    getIfname : function() {
        return this._ubus('l3_device') || 'wwan0';
    },
    getPackageName : function() {
        return 'udx-cellular';
    },
    isFloating : function() {
        return true;
    },
    isVirtual : function() {
        return false;
    },
    getDevices : function() {
        return null;
    },
    containsDevice : function(ifname) {
        return network.getIfnameOf(ifname) === this.getIfname();
    },
    renderFormOptions : function(section) {
        var device = section.taboption('general', form.ListValue, 'device', _('Device'));
        device.value('wwan0', 'wwan0');
        device.default = 'wwan0';
        device.rmempty = false;
        var info = section.taboption('general', form.DummyValue, '_cellular_settings',
                                     _('Cellular settings'));
        info.rawhtml = true;
        info.cfgvalue = function() {
            return E('a', {href : L.url('admin', 'udx', 'overview')}, _('Open network management'));
        };
        info.description = _(
			'基带提供 IP 配置。请在 Dorado 中设置 APN 和无线网络，网络接口由 netifd 管理。');
        var metric = section.taboption('advanced', form.Value, 'metric', _('Use gateway metric'));
        metric.datatype = 'uinteger';
        metric.placeholder = '50';
    }
});
