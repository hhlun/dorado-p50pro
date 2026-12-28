'use strict';
'require view';
'require rpc';
'require poll';

var readCell = rpc.declare({object:'udx.cellular',method:'status',expect:{'':{}},reject:true});
function text(x) {
    return document.createTextNode(x == null || x === '' ? '—' : String(x));
}
function num(x) {
    return x == null || x === '' || !Number.isFinite(+x) ? null : +x;
}
function network(s) {
    var op=s.operator||{}, l=s.registration||{}, n=s.nr_registration||{};
    var brands={china_mobile:'中国移动',china_unicom:'中国联通',china_telecom:'中国电信',china_broadnet:'中国广电'};
    var regs=[n,l], reg=regs.find(r=>r.registered || [1,5].includes(num(r.status))) ||
        regs.find(r=>[2,3].includes(num(r.status))) || regs.find(r=>num(r.status)!=null) || {};
    var roaming=regs.some(r=>r.roaming===true || num(r.status)===5);
    var registered=!!reg.registered || [1,5].includes(num(reg.status));
    var sim=(s.sim||{}).state;
    var state=registered?'已注册':({0:'未注册',2:'正在搜网',3:'注册被拒绝',4:'未知'})[reg.status]||'未知';
    var mode=s.mode || (s.nr_capability||{}).mode;
    var label={lte_only:'仅 LTE',nr_only:'仅 NR',nr_lte:'NR / LTE',nr_lte_wcdma_gsm:'自动',sa_nsa:'SA / NSA',nsa:'NSA',sa:'SA',nsa_only:'仅 NSA',sa_only:'仅 SA',custom:'自定义'};
    var tip=sim==='ABSENT'?'未检测到 SIM 卡':sim==='NOT_READY'?'SIM 卡尚未就绪':
        s.available===false?'蜂窝服务暂不可用':state==='注册被拒绝'?'网络拒绝注册，请检查 SIM 卡和漫游设置。':
        state==='正在搜网'?'正在搜索可用网络…':'';
    return {operator:brands[op.brand]||op.name||op.plmn||brands[op.home_brand],state,tip,
        roaming:registered?(roaming?'是':'否'):null,mode:label[String(mode).toLowerCase()]||mode,
        sim:({ABSENT:'未插卡',NOT_READY:'未就绪',READY:'就绪'})[sim]||sim};
}
function metrics(s,rows) {
    var c=rows.find(r=>r.serving && String(r.rat).toLowerCase()==='nr') || rows.find(r=>r.serving) || {};
    var sig=s.signal||{}, power=num(c.rsrp ?? sig.rsrp), csq=num(sig.csq);
    var pct=csq!=null && csq>=0 && csq<=31 ? Math.round(csq*100/31) :
        power==null?null:Math.round(Math.max(0,Math.min(100,(power+120)*100/60)));
    return [['RSRP',power,'dBm',-120,-60],['RSRQ',num(c.rsrq ?? sig.rsrq),'dB',-20,-3],
            ['SINR',num(c.sinr ?? sig.sinr),'dB',-10,30],['信号强度',pct,'%',0,100]];
}
return view.extend({
    render:function(){
        var css=`
.dor-radio .dr-tools,.dor-radio .dr-toggle{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.dor-radio .dr-tools{margin:0 0 20px;justify-content:flex-end}
.dor-radio .dr-time{margin-right:auto;font-size:13px;color:var(--muted-foreground,inherit)}
.dor-radio .dr-box{overflow:hidden;border-radius:var(--radius-2xl,16px);border:1px solid var(--border,#8883);background:var(--panel-bg,var(--elevated,transparent))}
.dor-radio .dr-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
.dor-radio .dr-tile{padding:16px 18px;min-width:0}
.dor-radio .dr-tile+.dr-tile{border-left:1px solid var(--border,#8883)}
.dor-radio .dr-num{font-size:22px;font-weight:500;line-height:1.45;font-variant-numeric:tabular-nums;margin:6px 0 10px}
.dor-radio .dr-unit{font-size:13px;font-weight:400;margin-left:5px}
.dor-radio .dr-line{background:var(--soft,#8882);height:4px;border-radius:4px;overflow:hidden}
.dor-radio .dr-fill{height:100%;background:var(--accent,#3a83f7);border-radius:inherit}
.dor-radio .dr-note{padding:12px 16px;border-top:1px solid var(--border,#8883);font-size:13px}
.dor-radio .dr-empty{padding:20px 16px;text-align:center}
.dor-radio .dr-pairs{display:grid;grid-template-columns:1fr 1fr}
.dor-radio .dr-pair{display:grid;grid-template-columns:36% 1fr;align-items:center;padding:11px 16px;gap:8px;overflow-wrap:anywhere}
.dor-radio .dr-pair:nth-child(even){border-left:1px solid var(--border,#8883)}
.dor-radio .dr-pair:nth-child(n+3){border-top:1px solid var(--border,#8883)}
.dor-radio .dr-pair:hover,.dor-radio .dr-tile:hover{background:var(--hover,#8881)}
.dor-radio .dr-scroll{overflow-x:auto}
.dor-radio .dr-scroll .table{margin:0;white-space:nowrap}
.dor-radio .dr-scroll .td,.dor-radio .dr-scroll .th{padding-inline:10px}
@media(max-width:680px){
.dor-radio .dr-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.dor-radio .dr-tile:nth-child(3){border-left:0}
.dor-radio .dr-tile:nth-child(n+3){border-top:1px solid var(--border,#8883)}
.dor-radio .dr-pairs{grid-template-columns:1fr}
.dor-radio .dr-pair:nth-child(even){border-left:0}
.dor-radio .dr-pair:nth-child(2){border-top:1px solid var(--border,#8883)}
.dor-radio .dr-time{width:100%}
.dor-radio .dr-tools{justify-content:space-between}
}`;
        function div(cls,children){return E('div',{'class':cls},children);}
        function section(title,children){return E('section',{'class':'cbi-section'},[E('h3',{},[text(title)]),children]);}
        var auto=E('input',{type:'checkbox',role:'switch',id:'dr-auto','class':'cbi-input-checkbox'});
        var stamp=E('span',{'class':'dr-time','aria-live':'polite'},['正在读取…']);
        var refresh=E('button',{type:'button','class':'cbi-button',click:load},['刷新']);
        var area=div('dr-content',[]), busy=false, last='';
        var root=div('dor-radio',[E('style',{},[css]),E('h2',{},['信号看板']),
            div('dr-tools',[stamp,div('dr-toggle',[E('label',{'for':'dr-auto'},['每 10 秒刷新']),
                div('cbi-checkbox',[auto])]),refresh]),area]);
        function renderData(s){
            var rows=Array.isArray(s.cells)?s.cells.filter(Boolean):[], net=network(s);
            var q=metrics(s,rows), body=[div('dr-grid',q.map(function(m){
                var p=m[1]==null?0:Math.max(0,Math.min(100,100*(m[1]-m[3])/(m[4]-m[3])));
                return div('dr-tile',[text(m[0]),div('dr-num',[text(m[1]),E('span',{'class':'dr-unit'},[text(m[1]==null?' ':m[2])])]),
                    div('dr-line',[E('div',{'class':'dr-fill',style:'width:'+p+'%'})])]);
            }))];
            var tip=net.tip || (q.every(m=>m[1]==null)?'等待基带上报信号测量值。':'');
            if(tip)body.push(div('dr-note',[text(tip)]));
            var op=s.operator||{}, plmn=String(op.plmn||'');
            var pairs=[['运营商',net.operator],['注册状态',net.state],['网络模式',net.mode],['漫游',net.roaming],
                ['SIM 卡',net.sim],['APN',(s.profile||{}).apn],['PLMN',plmn],['MCC / MNC',/^\d{5,6}$/.test(plmn)?plmn.slice(0,3)+' / '+plmn.slice(3):null]];
            if(s.imsi)pairs.push(['IMSI',s.imsi],['数据连接',s.pdp_state||s.state]);
            var errors=s.sim_error||s.info_errors;
            if(net.tip && errors && typeof errors==='object' && Object.keys(errors).length){
                body.push(E('details',{'class':'dr-note'},[E('summary',{},['基带详情']),text(Object.entries(errors).map(r=>r.join(' · ')).join('，'))]));
            }else if(net.tip && typeof errors==='string' && errors)body.push(div('dr-note',[text(errors)]));
            var cols=['类型','制式','频段','ARFCN','PCI','RSRP','RSRQ','SINR','TAC','Cell ID'];
            var cells=rows.length?E('table',{'class':'table'},[
                E('thead',{},[E('tr',{'class':'tr'},cols.map(c=>E('th',{'class':'th'},[text(c)])))]),
                E('tbody',{},rows.map(function(r){
                    return E('tr',{'class':'tr'},[r.serving?'主小区':'邻区',String(r.rat||'').toUpperCase(),r.band,r.arfcn,r.pci,r.rsrp,r.rsrq,r.sinr,r.tac,r.cell_id].map(x=>E('td',{'class':'td'},[text(x)])));
                }))]):div('dr-box dr-empty',[text('暂无小区信息')]);
            var scroller=div('dr-scroll',[cells]), old=area.querySelector('.dr-scroll'), offset=old && old.scrollLeft;
            area.replaceChildren(section('信号质量',div('dr-box',body)),
                section('网络概览',div('dr-box dr-pairs',pairs.map(p=>div('dr-pair',[E('span',{},[text(p[0])]),E('span',{},[text(p[1])])])))),
                section('主小区与邻区',scroller));
            if(offset)scroller.scrollLeft=offset;
        }
        function load(){
            if(busy)return;
            busy=refresh.disabled=true;
            return readCell().then(function(s){
                renderData(s);last=new Date().toLocaleTimeString();stamp.textContent='更新于 '+last;
            }).catch(function(){
                stamp.textContent=last?'刷新失败，显示 '+last+' 的数据':'读取失败，请稍后刷新';
            }).finally(function(){busy=refresh.disabled=false;});
        }
        function tick(){if(!root.isConnected || !auto.checked){poll.remove(tick);return;}return load();}
        auto.addEventListener('change',function(){if(auto.checked)poll.add(tick,10);else poll.remove(tick);});
        load();
        return root;
    },
    handleSave:null,handleSaveApply:null,handleReset:null
});
