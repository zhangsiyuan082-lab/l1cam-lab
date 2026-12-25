'use strict';
/* L1CAM Lab Manager V0.2 · 页面与交互 */
(function(){
window.Views=window.Views||{};
const V=$('view');
const EXP_STATUSES=['计划中','样本准备中','执行中','待分析','已完成','失败','待复核','已归档','终止'];
const WB_PARAMS=[['lysis','裂解方式'],['bca','BCA 结果'],['loading','Loading Buffer / 变性条件'],['gelConc','浓缩胶 / 分离胶浓度'],['voltage','电泳电压 / 时间'],['runBuffer','电泳液状态'],['transferMethod','转膜方式'],['membrane','膜类型 / 孔径'],['transferCond','转膜电流 / 电压 / 时间'],['transferBuffer','转膜液 / 冷却'],['transferNote','转膜异常情况'],['block','封闭液 / 时间'],['primary','一抗名称 / 货号 / 稀释'],['primaryCond','一抗孵育条件'],['secondary','二抗 / 条件'],['wash','洗膜条件'],['ecl','ECL / 曝光时间 / 编号']];
const ATTR_FIELDS={
  '活细胞':[['passage','代次'],['confluence','汇合度'],['medium','培养基'],['container','培养容器'],['drug','给药浓度/方案'],['drugStart','首次给药日期'],['drugStop','停药日期'],['lastPassage','最近传代日期']],
  '冻存':[['freezeDate','冻存日期'],['passage','代次'],['cryoMedium','冻存液'],['thawStatus','复苏状态']],
  '蛋白':[['denatTemp','变性温度'],['denatTime','变性时间 min'],['bcaConc','BCA 原始浓度 μg/μL'],['loading','最终 Loading 倍数'],['loadingConfirmed','Loading 倍数已确认'],['loadingStock','Loading 原液倍数'],['rawVolume','原始蛋白体积 μL'],['loadingVol','加入 Loading 体积 μL'],['finalFoldLabel','计算最终倍数'],['finalConc','最终上样浓度 μg/μL'],['freezeThaw','冻融次数']],
  '待上样蛋白':[['loading','已加 Loading 倍数'],['denatTemp','变性温度'],['denatTime','变性时间 min'],['origin','来源原始蛋白']],
  'RNA':[['extractDate','提取日期'],['a260280','A260/A280'],['a260230','A260/A230'],['estimatedUses','估计可用次数'],['history','历史记录备注']],
  'cDNA':[['rtDate','逆转录日期'],['rnaInput','RNA 投入量'],['dilution','稀释倍数'],['estimatedUses','估计可用次数']],
  '细胞沉淀':[['pbsWashed','PBS 清洗'],['lysed','是否裂解'],['collectDate','收集日期']],
  '外购':[['vendor','购买来源'],['product','产品名称'],['arrivalDate','到货日期']],
};

function guard(fn){return async(...a)=>{try{return await fn(...a)}catch(err){toast(err.message||String(err),'error');try{console.warn('[操作未完成]',err&&err.message?err.message:err)}catch{}}}}
const opt=(v,label,cur)=>`<option value="${esc(v)}"${String(cur)==String(v)?' selected':''}>${esc(label)}</option>`;
const sampleLink=id=>`<a href="#/sample/${encodeURIComponent(id)}">${esc(id)}</a>`;
const taskOptions=sel=>'<option value="">（不关联）</option>'+state.tasks.map(t=>`<option value="${esc(t.id)}"${t.id===sel?' selected':''}>${esc(t.id)} · ${esc(t.title||'')}</option>`).join('');
const expOptions=sel=>'<option value="">（不关联实验）</option>'+state.experiments.map(e=>`<option value="${esc(e.id)}"${e.id===sel?' selected':''}>${esc(e.id)} · ${esc(e.title||'')}</option>`).join('');
const fld=(id,label,value,type,extra)=>`<label class="blk"><span>${label}</span><input id="${id}" type="${type||'text'}" value="${esc(value==null?'':value)}" ${extra||''}></label>`;
const txa=(id,label,value)=>`<label class="blk"><span>${label}</span><textarea id="${id}">${esc(value||'')}</textarea></label>`;
function statusChip(s){const ok=['实存','已完成','已归档'].includes(s),bad=['耗尽','报废','丢失','失败','终止'].includes(s),warn=['待复核','待核实'].includes(s);return `<span class="chip ${ok?'ok':bad?'bad':warn?'warn':'info'}">${esc(s)}</span>`}
function fmtAttr(v){if(v===true)return '是';if(v===false)return '否';if(v==null||v==='')return '—';return Array.isArray(v)?v.join(', '):String(v)}
function hashStr(s){let h=0;s=String(s||'');for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h}

/* ================= 局部界面状态 ================= */
let invFilter={kw:'',cell:'',type:'',status:''};
let expFilter={status:'',kw:''};
let ledgerFilter={sample:'',kind:'',kw:''};
let expDraft=null;          // {id, data, dirty}
let tfState=null;           // {kind, rule, srcId}
let tfSeq=1;                // 分装子样本自动编号序号
let backupsCache=[], fullBackupsCache=[], fullBackupsLoaded=false, pendingImport=null, healthInfo=null, backupsLoaded=false;

window.labDraftDirty=()=>!!expDraft?.dirty;
function markDirty(){
  if(!expDraft)return;
  expDraft.dirty=true;expDraft.localSaved=false;
  if($('draftState'))$('draftState').textContent='未保存草稿';
}
const draftKey=id=>'localDraft:'+id;
async function saveLocalDraft(){
  const draft=expDraft,data=Lab.clone(draft.data);
  const base=state.experiments.find(x=>x.id===draft.id);
  await Store.metaPut(draftKey(draft.id),{data,base:JSON.stringify(base),time:new Date().toISOString()});
  if(expDraft===draft&&JSON.stringify(draft.data)===JSON.stringify(data)){
    draft.localSaved=true;draft.dirty=true;render(true);
  }
  toast('已保存本机草稿，不扣库存、不同步');
}
async function offerDraft(draft){
  const record=await Store.metaGet(draftKey(draft.id));
  if(!record||draft!==expDraft||draft.dirty||!$('restoreDraftSlot'))return;
  const b=document.createElement('button');b.id='restoreDraftBtn';$('restoreDraftSlot').replaceChildren(b);
  b.textContent='继续本机草稿 · '+fmtTime(record.time);
  b.onclick=guard(()=>{
    if(draft.dirty&&!confirm('用本机草稿替换当前未保存修改？'))return;
    if(record.base!==JSON.stringify(state.experiments.find(x=>x.id===draft.id))){
      download('draft-'+draft.id+'.json',JSON.stringify(record.data,null,2));
      return toast('正式记录已变化，已导出草稿供对照，未覆盖实验','error');
    }
    draft.data=Lab.clone(record.data);draft.dirty=true;draft.localSaved=true;render(true);
  });
}
function getExpDraft(id){
  const saved=state.experiments.find(e=>e.id===id);
  if(!saved)return null;
  if(!expDraft||expDraft.id!==id)expDraft={id,data:Lab.clone(saved),dirty:false};
  return expDraft;
}

/* ================= 实验总览 ================= */
/* ================= P1 科研数据健康检查（只生成待核查清单，不改数据） ================= */
function healthItemHtml(gid,it){
  let pre='',tail='';
  if(it.opId){ pre=sampleLink(it.sampleId)+' '; tail=` <button class="sm" data-act="healthLink" data-id="${esc(it.opId)}">${it.suggestExp?'关联到 '+esc(it.suggestExp):'关联到实验'}</button>`; }
  else if(it.expId) pre=`<a href="#/exp/${encodeURIComponent(it.expId)}">${esc(it.expId)}</a> `;
  else if(it.sampleId) pre=sampleLink(it.sampleId)+' ';
  const cls=['unlinked','wbActual','wbNoConsume','infoGaps','evidence','dupConsume','nameMismatch','overPlan'].includes(gid)?'warn':(gid==='stockMismatch'?'bad':'info');
  return `<li class="${cls}">${pre}${esc(it.msg)}${tail}</li>`;
}
function healthPanelHtml(){
  const hc=Lab.healthCheck(state);
  let h=`<div class="alertbox" id="health-box" style="margin-top:10px"><div class="row"><b>科研数据健康检查</b>`;
  if(hc.total) h+=`<span class="chip ${hc.warnTotal?'warn':'info'}">${hc.warnTotal?'需处理 '+hc.warnTotal+' 条':'无阻断项'}</span><span class="chip info">待核实 / 提示 ${hc.total-hc.warnTotal} 条</span>`;
  else h+='<span class="chip ok">全部通过</span>';
  h+='<div class="spacer"></div><span class="small muted">只生成待核查清单，不修改任何数据；每次保存后自动重算</span></div>';
  if(!hc.total) h+='<div class="small muted" style="margin-top:4px">已消耗记录均已关联实验；WB 实际参数、样本信息、来源链与原始数据未发现缺口。</div>';
  for(const g of hc.groups){
    if(!g.count) continue;
    const lim=g.id==='unlinked'?30:12;
    h+=`<details class="hc-group"${g.severity==='warn'?' open':''} style="margin-top:6px"><summary><b>${esc(g.title)}</b> <span class="chip ${g.severity==='warn'?'warn':'info'}">${g.count}</span> <span class="small muted">${esc(g.desc)}</span></summary>`;
    h+='<ul>'+g.items.slice(0,lim).map(it=>healthItemHtml(g.id,it)).join('')+(g.count>lim?'<li class="small muted">…另有 '+(g.count-lim)+' 条</li>':'')+'</ul>';
    h+='<div class="row"><span class="small muted">'+esc(g.hint)+'</span>';
    if(g.id==='proteinAttrs') h+='<button class="sm primary" data-act="batchDenat">批量补填变性温度 / Loading</button>';
    if(g.id==='provenance') h+='<button class="sm" data-act="relationImport">来源关系补录（JSON）</button>';
    if(g.id==='unlinked'&&g.items.some(it=>it.suggestExp)) h+='<button class="sm" data-act="healthLinkAll">把明确匹配的消耗关联到实验</button>';
    h+='</div></details>';
  }
  h+='<div class="small" id="hc-backup" style="margin-top:6px"></div></div>';
  return h;
}
function Overview(){
  const cs=Lab.cellSummary(state),al=Lab.alerts(state);
  let h=`<div class="row"><h2 style="margin:0">实验总览</h2><div class="spacer"></div>
    <button data-act="newSample">＋ 样本</button><button data-act="transform" data-id="复苏">复苏</button><button data-act="transform" data-id="传代">传代</button><button data-act="transform" data-id="逆转录">逆转录</button>
    <button class="primary" data-act="newExp" data-id="WB">＋ WB</button><button class="primary" data-act="newExp" data-id="qPCR">＋ qPCR</button></div>`;
  h+=healthPanelHtml();
  if(al.length){
    const warns=al.filter(a=>a.level!=='info'),infos=al.filter(a=>a.level==='info');
    const li=a=>`<li class="${a.level==='info'?'info':'warn'}">${a.sampleId?`<a href="#/sample/${encodeURIComponent(a.sampleId)}">${esc(a.msg)}</a>`:esc(a.msg)}</li>`;
    h+=`<div class="alertbox"><b>库存提醒</b>：<span class="warn">需处理 ${warns.length} 条</span> · 待核实 / 未知 ${infos.length} 条 <span class="small muted">（未知显示为「未知」，不当作 0；点击条目打开样本盘点）</span>`;
    if(warns.length)h+='<ul>'+warns.slice(0,12).map(li).join('')+(warns.length>12?'<li class="small muted">…另有 '+(warns.length-12)+' 条</li>':'')+'</ul>';
    if(infos.length)h+=`<details${warns.length?'':' open'}><summary>待核实 / 未知项（${infos.length}）</summary><ul>${infos.slice(0,30).map(li).join('')}${infos.length>30?'<li class="small muted">…另有 '+(infos.length-30)+' 条</li>':''}</ul></details>`;
    h+='</div>';
  }
  const pack=p=>p.unknown?(p.n?p.n+'+?':'未知'):String(p.n);
  const volS=p=>p.vol?(p.vol+' μL'+(p.volUnknown?'+?':'')):(p.volUnknown&&p.count?'部分未知':'—');
  h+=`<h3>库存总览（仅实存；待到货单列）</h3><div class="tblwrap"><table><thead><tr><th>细胞株</th><th>活细胞</th><th>冻存</th><th>蛋白</th><th>待上样</th><th>RNA</th><th>cDNA</th><th>细胞沉淀</th><th>待到货</th></tr></thead><tbody>${cs.map(c=>`<tr><td><b>${esc(c.cell)}</b> <span class="muted small">${esc(c.name)}</span></td><td>${pack(c.live)}</td><td>${pack(c.frozen)}</td><td>${pack(c.protein)}<br><span class="small muted">${volS(c.protein)}</span></td><td>${pack(c.loaded)}</td><td>${pack(c.rna)}<br><span class="small muted">${volS(c.rna)}</span></td><td>${pack(c.cdna)}<br><span class="small muted">${volS(c.cdna)}</span></td><td>${pack(c.pellet)}</td><td>${c.pending||'—'}</td></tr>`).join('')}</tbody></table></div>`;
  const exps=state.experiments.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).slice(0,8),tasks=state.tasks;
  h+=`<div class="cards"><div class="card"><h4>实验档案</h4>${exps.length?'<table><tbody>'+exps.map(e=>`<tr><td><a href="#/exp/${encodeURIComponent(e.id)}">${esc(e.id)}</a></td><td>${esc(e.type)}</td><td>${esc(e.title||'')}</td><td>${statusChip(e.status)}</td></tr>`).join('')+'</tbody></table>':'<p class="muted small">还没有实验。</p>'}<div class="row" style="margin-top:8px"><a class="btn sm" href="#/experiments">全部实验</a></div></div>
    <div class="card"><h4>研究任务</h4>${tasks.length?'<table><tbody>'+tasks.map(t=>{const n=state.experiments.filter(e=>e.exp===t.id).length;return `<tr><td><b>${esc(t.id)}</b></td><td>${esc(t.title||'')}</td><td>${esc(t.status||'')}</td><td class="small muted">${n} 个实验</td></tr>`}).join('')+'</tbody></table>':'<p class="muted small">还没有研究任务。</p>'}<div class="row" style="margin-top:8px"><a class="btn sm" href="#/tasks">研究任务</a></div></div></div>`;
  const ops=state.operations.slice(-8).reverse();
  h+='<h3>最近操作</h3>'+(ops.length?'<ul class="timeline">'+ops.map(o=>`<li>${esc(fmtTime(o.time))} · <b>${esc(o.kind)}</b> · ${esc(o.sourceId||'')}${o.sourceVolume?' · '+o.sourceVolume+' μL':''}${o.sourceQty?' · '+o.sourceQty+' 个容器':''}${o.products?' → '+o.products.map(sampleLink).join('、'):''}${o.exp?' · '+esc(o.exp):''}${o.reason?' · <span class="muted">'+esc(o.reason)+'</span>':''}</li>`).join('')+'</ul>':'<p class="muted small">暂无操作记录。</p>');
  V.innerHTML=h;
  const hb=$('hc-backup');
  if(hb&&window.IpadApp&&typeof window.IpadApp.getExMeta==='function'){
    window.IpadApp.getExMeta().then(ex=>{
      const el=$('hc-backup'); if(!el) return;
      const at=ex&&ex.lastFullBackupAt;
      if(!at){ el.innerHTML='<span class="warn">⏰ 尚未导出过完整备份（ZIP）。请到「数据管理」导出完整备份并保存到 iPad「文件」App。</span>'; return; }
      const days=(Date.now()-Date.parse(at))/86400000;
      el.innerHTML=days>=7?`<span class="warn">⏰ 距上次完整备份已 ${Math.floor(days)} 天（${esc(fmtTime(at))}）。建议重新导出完整备份。</span>`:`<span class="muted">完整备份：${esc(fmtTime(at))}（revision ${esc(String(ex.lastFullBackupRevision||0))}）</span>`;
    }).catch(()=>{ const el=$('hc-backup'); if(el) el.innerHTML=''; });
  }else if(hb) hb.innerHTML='';
}

/* ================= 样本库存 ================= */
function Inventory(){
  V.innerHTML=`<div class="row"><h2 style="margin:0">样本库存</h2><div class="spacer"></div><button class="primary" data-act="newSample">＋ 新增样本</button></div>
   <p class="warn small">未知 ≠ 0；待到货独立于实存、不计入库存。蛋白样本列表优先显示细胞株 / 变性条件 / 最终浓度 / Loading / 剩余体积，内部编号见详情。数量/体积只能通过流水变更（盘点/入库/消耗/转化），错误用「纠正」追加。</p>
   <div class="toolbar"><input id="if-kw" placeholder="搜索名称 / 内部编号 / 细胞 / 类型 / 备注" value="${esc(invFilter.kw)}">
     <select id="if-cell"><option value="">全部细胞株</option>${state.cellLines.map(c=>opt(c.code,c.code+' · '+c.name,invFilter.cell)).join('')}</select>
     <select id="if-type"><option value="">全部类型</option>${Lab.TYPES.map(t=>opt(t,t,invFilter.type)).join('')}</select>
     <select id="if-status"><option value="">全部状态</option>${['实存','待到货','耗尽','报废','丢失','作废'].map(t=>opt(t,t,invFilter.status)).join('')}</select>
     <button id="if-clear" class="sm">清空筛选</button></div>
   <div id="if-summary" class="small" style="margin:0 0 8px"></div>
   <div id="if-denat-tip"></div>
   <div class="tblwrap"><table class="inv"><thead><tr><th>样本（可读名称）</th><th>细胞株</th><th>类型</th><th>变性条件</th><th>最终浓度</th><th>Loading</th><th>剩余体积</th><th>管数</th><th>状态 / 数据</th><th>最近处理</th><th></th></tr></thead><tbody id="if-rows"></tbody></table></div>`;
  function fill(){
    invFilter.kw=$('if-kw').value.trim().toLowerCase();invFilter.cell=$('if-cell').value;invFilter.type=$('if-type').value;invFilter.status=$('if-status').value;
    const rows=state.samples.filter(x=>{
      if(invFilter.cell&&x.cell!==invFilter.cell)return false;
      if(invFilter.type&&x.type!==invFilter.type)return false;
      if(invFilter.status&&x.status!==invFilter.status)return false;
      if(invFilter.kw){
        const nm=Lab.PROTEIN_TYPES.includes(x.type)?Lab.proteinName(state,x):'';
        if(![x.id,nm,x.cell,x.type,x.line,x.location,x.note,x.sourceId].some(v=>String(v||'').toLowerCase().includes(invFilter.kw)))return false;
      }
      return true;
    });
    /* 状态计数条：用完的样本转「耗尽」仍保留在本库里（可查流水），不会消失；避免误以为库存被清空 */
    const all=state.samples,cnt=st=>all.filter(x=>x.status===st).length;
    const sm=$('if-summary');
    if(sm){
      const parts=[['实存',cnt('实存')],['耗尽',cnt('耗尽')],['报废',cnt('报废')],['丢失',cnt('丢失')],['待到货',cnt('待到货')],['作废',cnt('作废')]];
      sm.innerHTML='本机共 <b>'+all.length+'</b> 个样本：'+parts.map(([k,v])=>k+' '+v).join(' · ')+
        (rows.length!==all.length?'　|　当前筛选显示 '+rows.length+' 个':'')+
        (all.length&&!rows.length?'　<button class="sm" id="if-showall">显示全部样本</button>':'')+
        '<div class="muted">用完/取完（如 WB 上样扣完）的样本不会消失，会自动转为「耗尽」并保留流水；顶部只统计「实存」。整管弃置请用样本页「报废 / 丢失」登记原因。</div>';
      const sa=$('if-showall'); if(sa) sa.onclick=()=>{invFilter={kw:'',cell:'',type:'',status:''};$('if-kw').value='';$('if-cell').value='';$('if-type').value='';$('if-status').value='';fill()};
    }
    const order={实存:0,待到货:1,耗尽:2,报废:3,丢失:3,作废:4};
    rows.sort((a,b)=>(order[a.status]??9)-(order[b.status]??9)||String(a.cell).localeCompare(String(b.cell))||String(a.type).localeCompare(String(b.type))||String(a.id).localeCompare(String(b.id)));
    /* 变性温度未知的蛋白样本提示 + 批量补填入口（不根据旧编号自动推断，只写入用户确认的值） */
    const noDenat=all.filter(x=>Lab.PROTEIN_TYPES.includes(x.type)&&(()=>{const a=x.attrs||{};return !a.denatTemp||!a.loading})());
    const tip=$('if-denat-tip');
    if(tip) tip.innerHTML=noDenat.length?`<div class="alertbox" style="margin:0 0 8px"><b>有 ${noDenat.length} 个蛋白样本变性温度或 Loading 未填：</b><span class="small">${esc(noDenat.slice(0,10).map(x=>x.id).join('、'))}${noDenat.length>10?' 等':''}</span>　<button class="sm primary" data-act="batchDenat">批量补填变性温度 / Loading</button><div class="small muted">按实际做过的条件逐个选择（用完/耗尽的也可以补），保存后可读名称与 WB 泳道即时更新；不确定的保持「未知」。</div></div>`:'';
    $('if-rows').innerHTML=rows.map(x=>{
      const pro=Lab.PROTEIN_TYPES.includes(x.type),a=x.attrs||{};
      const cl=state.cellLines.find(c=>c.code===x.cell);
      const denat=pro?(a.denatTemp?esc(a.denatTemp)+(a.denatTime?' / '+esc(a.denatTime)+' min':''):'<span class="qty-unknown">未知</span>'):'—';
      let conc='—';
      if(pro) conc=x.concentration!=null?(esc(x.concentration)+' '+esc(x.concentrationUnit||'μg/μL')+(a.bcaConc!=null?'<div class="small muted">BCA 原始 '+esc(a.bcaConc)+' '+(esc(a.bcaUnit||'μg/μL'))+'</div>':'')):'<span class="qty-unknown">未知</span>'+(a.bcaConc!=null?'<div class="small muted">BCA 原始 '+esc(a.bcaConc)+'</div>':'');
      else if(x.concentration!=null) conc=esc(x.concentration)+' '+esc(x.concentrationUnit||'');
      const loading=pro?(a.loading?esc(a.loading):'<span class="qty-unknown">未知</span>'):'—';
      const name=pro?Lab.proteinName(state,x):x.id;
      const qty=x.qty==null?'<span class="qty-unknown">未知</span>':x.qty+' '+esc(x.unit||'');
      return `<tr>
      <td><a href="#/sample/${encodeURIComponent(x.id)}">${esc(name)}</a></td><td>${esc(cl?cl.code:x.cell||'—')}</td><td>${esc(x.type)}</td><td>${denat}</td><td>${conc}</td><td>${loading}</td>
      <td>${x.volume==null?'<span class="qty-unknown">未知</span>':x.volume+' μL'}</td>
      <td>${qty}</td>
      <td>${statusChip(x.status)} ${(()=>{const inf=Lab.infoStatus(x);return `<span class="chip ${inf.label==='信息完整'?'ok':'warn'}" title="${esc(inf.missing.length?'缺：'+inf.missing.join('、'):'数量 / 体积 / 浓度 / 变性温度 / Loading 均已确认')}">${esc(inf.label)}</span>`})()}</td>
      <td>${x.sourceId?sampleLink(x.sourceId):'—'}<div class="small muted">${esc(x.last||'')}</div></td>
      <td><a class="btn sm" href="#/sample/${encodeURIComponent(x.id)}">详情</a></td></tr>`;
    }).join('')||'<tr><td colspan="11"><div class="empty">'+(all.length?'没有符合当前筛选的样本（库里共有 '+all.length+' 个，其中耗尽 '+cnt('耗尽')+' 个；点上方「显示全部样本」或「清空筛选」查看）':'还没有样本，点右上角「＋ 新增样本」录入')+'</div></td></tr>';
  }
  $('if-kw').oninput=fill;$('if-cell').onchange=fill;$('if-type').onchange=fill;$('if-status').onchange=fill;
  $('if-clear').onclick=()=>{invFilter={kw:'',cell:'',type:'',status:''};$('if-kw').value='';$('if-cell').value='';$('if-type').value='';$('if-status').value='';fill()};
  fill();
}

/* ================= 细胞管理 ================= */
function cellsPage(){
  const cs=Lab.cellSummary(state);
  const pack=p=>!p.count?'<span class="muted">—</span>':`${p.n}${p.unknown?'<span class="qty-unknown">+?</span>':''} <span class="muted small">${esc(p.count)} 条</span>`;
  const volS=p=>p.count&&(p.vol||p.volUnknown)?`<span class="small muted">${p.vol?(p.vol+' μL'+(p.volUnknown?'+?':'')):'体积未知'}</span>`:'';
  let h=`<div class="row"><h2 style="margin:0">细胞管理</h2><div class="spacer"></div>
    <button data-act="addCellLine">＋ 新增细胞株</button>
    <button data-act="transform" data-id="复苏">复苏（冻存 → 活细胞）</button><button data-act="transform" data-id="传代">传代</button>
    <button data-act="transform" data-id="收集">收集（→ 细胞沉淀）</button><button data-act="transform" data-id="冻存">冻存</button></div>
    <p class="muted small">按细胞株汇总。新增细胞株（如 OVCAR3 或自定义）只进入所有选择器，<b>不会自动生成任何库存</b>。活细胞按「瓶 / 皿」计容器数量，体积未知显示「未知」不当作 0。</p>`;
  if(!cs.length)h+='<div class="empty">暂无细胞株</div>';
  for(const c of cs){
    const items=state.samples.filter(x=>x.cell===c.cell&&x.status!=='作废');
    const live=items.filter(x=>x.type==='活细胞'&&x.status==='实存'),froz=items.filter(x=>x.type==='冻存'&&x.status==='实存'),pend=items.filter(x=>x.status==='待到货');
    h+=`<div class="card" style="margin-top:10px"><div class="row"><h3 style="margin:0">${esc(c.cell)} · ${esc(c.name)}</h3><div class="spacer"></div><span class="small muted">待到货 ${c.pending} 条 · 已耗尽 ${c.exhausted} 条</span></div>
      <div class="tblwrap" style="margin-top:6px"><table><thead><tr><th>活细胞</th><th>冻存</th><th>蛋白</th><th>待上样</th><th>RNA</th><th>cDNA</th><th>细胞沉淀</th></tr></thead><tbody><tr>
        <td>${pack(c.live)} ${volS(c.live)}</td><td>${pack(c.frozen)} ${volS(c.frozen)}</td><td>${pack(c.protein)} ${volS(c.protein)}</td><td>${pack(c.loaded)}</td><td>${pack(c.rna)} ${volS(c.rna)}</td><td>${pack(c.cdna)} ${volS(c.cdna)}</td><td>${pack(c.pellet)}</td></tr></tbody></table></div>`;
    const proItems=items.filter(x=>Lab.PROTEIN_TYPES.includes(x.type));
    if(proItems.length){
      const tc={}; proItems.forEach(x=>{const t=(x.attrs&&x.attrs.denatTemp)||'未知'; tc[t]=(tc[t]||0)+1});
      const ord=['室温','37℃','50℃','55℃','70℃','75℃','95℃','100℃'];
      const tkeys=Object.keys(tc).sort((a,b)=>{const ia=ord.indexOf(a),ib=ord.indexOf(b);return (ia<0?99:ia)-(ib<0?99:ib)});
      h+=`<p class="small" style="margin:6px 0 0">蛋白变性温度（含已耗尽/报废）：${tkeys.map(t=>esc(t)+' ×'+tc[t]).join(' · ')}${tc['未知']?'　<a href="#/inventory" class="small">去库存页补填未知</a>':''}</p>`;
    }
    const recs=live.concat(froz,pend);
    if(recs.length){
      h+='<div class="tblwrap" style="margin-top:8px"><table><thead><tr><th>编号</th><th>类型</th><th>数量</th><th>体积</th><th>状态 / 数据</th><th>培养线 / 容器</th><th>保存位置</th><th>最近处理</th><th>来源</th></tr></thead><tbody>'+
        recs.map(x=>`<tr><td>${sampleLink(x.id)}</td><td>${esc(x.type)}</td><td>${x.qty==null?'<span class="qty-unknown">未知</span>':x.qty+' '+(x.unit||'')}</td><td>${x.volume==null?'<span class="qty-unknown">未知</span>':x.volume+' μL'}</td><td>${statusChip(x.status)} ${(()=>{const inf=Lab.infoStatus(x);return `<span class="chip ${inf.label==='信息完整'?'ok':'warn'}" title="${esc(inf.missing.length?'缺：'+inf.missing.join('、'):'信息完整')}">${esc(inf.label)}</span>`})()}</td><td>${esc(x.line||'—')}</td><td>${esc(x.location||'—')}</td><td class="small">${esc(x.last||'')}</td><td>${x.sourceId?sampleLink(x.sourceId):'—'}</td></tr>`).join('')+'</tbody></table></div>';
    }else h+='<p class="muted small">该细胞株暂无活细胞 / 冻存 / 待到货记录。</p>';
    h+='</div>';
  }
  V.innerHTML=h;
}

/* ================= 样本详情 ================= */
function lineageHtml(x){
  const ln=Lab.lineage(state,x.id),byId=id=>state.samples.find(s=>s.id===id);
  let h='<h3>来源链与衍生（独立追溯记录）</h3>';
  if(!ln.up.length&&!ln.down.length) return h+'<p class="small muted">没有上游来源或下游衍生记录（该样本为起始批次，或来源尚未登记）。逆转录 / 稀释 / 分装 / 加 Loading 等转化选择来源样本后会自动建立来源链；也可在「编辑属性」或「来源关系补录」中登记。</p>';
  if(ln.up.length){
    h+='<div class="tblwrap"><table><thead><tr><th>层级</th><th>来源样本</th><th>操作</th><th>日期</th><th>取用</th><th>产出样本</th><th>说明</th></tr></thead><tbody>';
    ln.up.forEach((e,i)=>{
      const prod=byId(e.sampleId);
      h+=`<tr><td>${i+1}</td><td>${e.sourceExists?sampleLink(e.sourceId):'<span class="chip bad">来源缺失 '+esc(e.sourceId)+'</span>'}</td><td>${esc(e.via||'—')}</td><td class="small">${esc(e.date||(e.time||'').slice(0,10))}</td><td>${e.sourceVolume!=null&&e.sourceVolume>0?e.sourceVolume+' μL':(e.sourceQty?e.sourceQty+' 个容器':'—')}</td><td>${sampleLink(e.sampleId)}${e.productVolume!=null?' · '+e.productVolume+' μL':''}${e.productQty!=null&&prod?' · '+e.productQty+' '+(prod.unit||'个'):''}</td><td class="small muted">${esc(e.reason||'')}</td></tr>`;
    });
    h+='</tbody></table></div>';
  }
  if(ln.down.length){
    h+='<p class="small" style="margin-top:6px"><b>下游衍生样本（'+ln.down.length+'）</b>：'+ln.down.map(id=>{const d=byId(id);return d?sampleLink(id)+'（'+esc(d.type)+'，现 '+esc(volText(d))+'）':esc(id)}).join('、')+'</p>';
  }
  h+='<p class="small muted">来源关系来自样本的 sourceId 与对应操作流水（取用体积 / 操作类型 / 日期），不依赖备注文字；批量导入的样本可在 JSON 里填写 sourceId。</p>';
  return h;
}
function batchHtml(x){
  if(!x.batchId) return '';
  const sibs=Lab.batchSiblings(state,x.id),all=[x].concat(sibs);
  let h=`<h3>同批次样本（批次 ${esc(x.batchId)}）</h3><div class="tblwrap"><table><thead><tr><th>编号</th><th>类型</th><th>数量</th><th>当前体积</th><th>初始体积</th><th>状态</th></tr></thead><tbody>`;
  h+=all.map(y=>`<tr><td>${sampleLink(y.id)}${y.id===x.id?' <span class="chip info">当前</span>':''}</td><td>${esc(y.type)}</td><td>${esc(qtyText(y))}</td><td>${esc(volText(y))}</td><td>${y.initialVolume!=null?y.initialVolume+' μL':'—'}</td><td>${statusChip(y.status)}</td></tr>`).join('');
  h+='</tbody></table></div><p class="small muted">同一批次（同一管分装 / 同一批逆转录或稀释）的每个样本独立计量，互不覆盖；批次只用于分组核对与汇总。</p>';
  return h;
}
function Sample(r){
  const x=state.samples.find(s=>s.id===r.id);
  if(!x){V.innerHTML='<div class="empty">样本不存在。<a href="#/inventory">返回样本库存</a></div>';return}
  const mass=Lab.totalMass(x),isPro=Lab.PROTEIN_TYPES.includes(x.type),a=x.attrs||{},inf=Lab.infoStatus(x);
  let h=`<div class="row"><h2 style="margin:0">${esc(isPro?Lab.proteinName(state,x):x.id)}</h2>${isPro?`<span class="chip">内部编号 ${esc(x.id)}</span>`:''}<span class="chip">${esc(x.cell)}</span><span class="chip info">${esc(x.type)}</span>${statusChip(x.status)}<span class="chip ${inf.label==='信息完整'?'ok':'warn'}" title="${esc(inf.missing.length?'缺：'+inf.missing.join('、'):'数量 / 体积 / 浓度 / 变性温度 / Loading 均已确认')}">信息：${esc(inf.label)}</span><div class="spacer"></div><a class="btn" href="#/inventory">返回库存</a></div>`;
  h+=`<div class="card" style="margin-top:12px"><h4>当前库存</h4><div class="kv">
    <div><b>容器数量</b>${x.qty==null?'<span class="qty-unknown">未知</span>':x.qty+' '+(x.unit||'')}</div>
    <div><b>当前体积</b>${x.volume==null?'<span class="qty-unknown">未知</span>':x.volume+' μL'}</div>
    <div><b>${isPro?'最终上样浓度':'浓度'}</b>${x.concentration==null?'<span class="qty-unknown">未知</span>':x.concentration+' '+(x.concentrationUnit||'')}</div>
    ${isPro?`<div><b>BCA 原始浓度</b>${a.bcaConc==null?'<span class="qty-unknown">未知</span>':esc(a.bcaConc)+' '+(esc(a.bcaUnit||'μg/μL'))}</div><div><b>变性条件</b>${a.denatTemp?esc(a.denatTemp)+(a.denatTime?' / '+esc(a.denatTime)+' min':''):'<span class="qty-unknown">未知</span>'}</div><div><b>Loading</b>${a.loading?esc(a.loading)+(a.loadingConfirmed?' <span class="chip ok">已确认</span>':''):'<span class="qty-unknown">未知</span>'}</div>`:''}
    <div><b>计算总量</b>${mass?mass.value+' '+mass.unit:'—（体积或浓度未知）'}</div>
    <div><b>最近盘点</b>${esc(x.lastInventoryDate||'—')}</div><div><b>最近处理</b>${esc(x.last||'—')}</div>
    <div><b>来源</b>${x.sourceId?sampleLink(x.sourceId):'—'}</div><div><b>批次号</b>${esc(x.batchId||'—')}</div><div><b>信息完整度</b>${esc(inf.label)}${inf.missing.length?' <span class="small warn">（缺：'+esc(inf.missing.join('、'))+'）</span>':' <span class="small muted">（数量 / 体积 / 浓度 / 变性 / Loading 均已确认）</span>'}</div><div><b>保存位置</b>${esc(x.location||'—')}</div>
    <div><b>培养线</b>${esc(x.line||'—')}</div><div><b>备注</b>${esc(x.note||'—')}</div></div>
    <div class="row">
      ${(x.status==='实存'||x.status==='待到货')?`<button class="primary" data-act="checkSample" data-id="${esc(x.id)}">${x.status==='待到货'?'确认到货':'盘点'}</button>`:''}
      ${x.status==='实存'?`<button data-act="consumeSample" data-id="${esc(x.id)}">消耗</button><button data-act="stockInSample" data-id="${esc(x.id)}">入库</button><button data-act="disposeSample" data-id="${esc(x.id)}" title="整管或部分废弃 / 找不到">报废 / 丢失</button>`:''}
      <button data-act="editSample" data-id="${esc(x.id)}">编辑属性</button></div>`;
  const kinds=[];
  if(x.type==='冻存')kinds.push('复苏');
  if(x.type==='活细胞')kinds.push('传代','冻存','收集','蛋白提取','RNA提取');
  if(x.type==='细胞沉淀')kinds.push('蛋白提取','RNA提取');
  if(x.type==='RNA')kinds.push('逆转录');
  if(x.type==='蛋白')kinds.push('加Loading');
  if(Lab.LIQUID.includes(x.type))kinds.push('分装','稀释');
  if(x.status==='实存'&&kinds.length)h+=`<div class="row" style="margin-top:8px"><span class="small muted">样本转化：</span>${kinds.map(k=>`<button data-act="transform" data-id="${k}" data-src="${esc(x.id)}">${k}</button>`).join('')}</div>`;
  h+='</div>';
  const attrs=ATTR_FIELDS[x.type]||[];
  const attrKeys=attrs.length?attrs:Object.keys(x.attrs||{}).map(k=>[k,k]);
  if(attrKeys.length)h+='<div class="card" style="margin-top:12px"><h4>实验属性（'+esc(x.type)+'）</h4><div class="kv">'+attrKeys.map(([k,l])=>`<div><b>${esc(l)}</b>${esc(fmtAttr(x.attrs[k]))}</div>`).join('')+'</div>'+(x.attrs.history?'<div class="small muted">历史记录：'+esc(x.attrs.history)+'</div>':'')+'</div>';
  h+=lineageHtml(x)+batchHtml(x);
  const expIds=new Set();
  for(const o of state.operations)if(o.exp&&(o.sourceId===x.id||(o.products||[]).includes(x.id)))expIds.add(o.exp);
  for(const e of state.experiments){if((e.wb&&e.wb.gels||[]).some(g=>(g.lanes||[]).some(l=>l.sampleId===x.id))||Object.values(e.wells||{}).some(w=>w.sample===x.id))expIds.add(e.id)}
  if(expIds.size)h+='<h3>关联实验</h3><div class="row">'+[...expIds].map(id=>`<a class="btn sm" href="#/exp/${encodeURIComponent(id)}">${esc(id)}</a>`).join('')+'</div>';
  const ops=state.operations.filter(o=>o.sourceId===x.id||(o.products||[]).includes(x.id)).slice().reverse();
  h+='<h3>操作时间线</h3>';
  if(!ops.length)h+='<p class="muted small">暂无操作记录。</p>';
  else h+='<ul class="timeline">'+ops.map(o=>{
    const asSrc=o.sourceId===x.id,parts=[];
    if(asSrc&&o.sourceQty)parts.push('扣减 '+o.sourceQty+' 个容器');
    if(asSrc&&o.sourceVolume)parts.push('扣减 '+o.sourceVolume+' μL');
    if(o.products&&o.products.includes(x.id))parts.push('作为产物产生'+(o.sourceId?'（来源 '+o.sourceId+'）':''));
    if(asSrc&&o.products&&o.products.length)parts.push('→ '+o.products.join('、'));
    return `<li><b>${esc(o.kind)}</b> · ${esc(fmtTime(o.time))}${parts.length?' · '+esc(parts.join('；')):''}${o.exp?' · 实验 <a href="#/exp/'+encodeURIComponent(o.exp)+'">'+esc(o.exp)+'</a>':''}${o.reason?'<br><span class="muted">'+esc(o.reason)+'</span>':''}</li>`;
  }).join('')+'</ul>';
  const txs=state.transactions.filter(t=>t.sampleId===x.id).slice().reverse();
  const dlt=v=>v==null?'':(v>0?'+'+v:String(v));
  h+='<h3>库存流水</h3><div class="tblwrap"><table><thead><tr><th>时间</th><th>类型</th><th>数量Δ</th><th>数量后</th><th>体积Δ</th><th>体积后</th><th>实验</th><th>原因</th><th></th></tr></thead><tbody>'+txs.map(t=>{
    const canFix=((t.qtyDelta||0)<0||(t.volumeDelta||0)<0)&&t.kind!=='纠正'&&t.opId!=='seed'&&t.opId!=='migrate';
    return `<tr><td class="small">${esc(fmtTime(t.time))}</td><td>${esc(t.kind)}</td><td>${dlt(t.qtyDelta)}</td><td>${t.qtyAfter==null?'':t.qtyAfter}</td><td>${dlt(t.volumeDelta)}</td><td>${t.volumeAfter==null?'':t.volumeAfter}</td><td class="small">${esc(t.exp||'')}</td><td class="small">${esc(t.reason||'')}</td><td>${canFix?`<button class="sm" data-act="correctTx" data-id="${esc(t.id)}">纠正</button>`:''}</td></tr>`;
  }).join('')+'</tbody></table></div>';
  V.innerHTML=h;
}

/* ================= 样本操作弹窗 ================= */
function addCellLineDialog(){
  openDialog('新增细胞株',`
   <p class="small muted">只新增到细胞株选择器（如 OVCAR3 或自定义细胞株），<b>不会自动生成任何活细胞 / 冻存 / 蛋白库存</b>。</p>
   <div class="row"><label class="blk"><span>名称 *</span><input id="cl-name" placeholder="如 OVCAR3 / 小鼠原代细胞"></label>
    <label class="blk"><span>简称（用于下拉与编号，如 OV3）</span><input id="cl-code" placeholder="可空：自动生成"></label></div>`,
  async()=>{
    const name=$('cl-name').value.trim(),code=$('cl-code').value.trim();
    if(!name)throw Error('请填写细胞株名称');
    await commit('新增细胞株 '+name,s=>Lab.addCellLine(s,{name,code}));
  },'新增细胞株');
}
function newSampleDialog(){
  const cellsHtml=state.cellLines.map(c=>`<option value="${esc(c.code)}">${esc(c.code)} · ${esc(c.name)}</option>`).join('');
  const ymd=today().replace(/-/g,'').slice(2);
  openDialog('新增样本 · 蛋白快速录入（默认）',`
   <div class="row"><label class="blk"><span>样本类型</span><select id="ns-type">${Lab.TYPES.map(t=>opt(t,t,'蛋白')).join('')}</select></label>
    <label class="blk"><span>细胞株</span><select id="ns-cell">${cellsHtml}</select></label>
    <label class="blk"><span>管数</span><input id="ns-qty" type="number" step="any" value="1" style="width:80px"></label>
    <input type="hidden" id="ns-unit" value="管"></div>
   <details style="margin:4px 0 8px"><summary class="small">找不到细胞株？新增细胞株（只进选择器，不自动生成库存）</summary>
    <div class="row" style="margin-top:6px"><label class="blk"><span>细胞株名称</span><input id="ns-nc-name" placeholder="如 OVCAR3"></label>
    <label class="blk"><span>简称（可空自动生成）</span><input id="ns-nc-code" placeholder="如 OV3"></label></div></details>
   <div id="ns-pro">
     <div class="card" style="background:#f7fbfb;padding:8px 10px;margin-bottom:8px"><span class="small muted">自动生成可读名称（无需手写编号；内部编号自动生成，详情里可见）</span><div id="ns-name-preview" style="font-weight:600;margin-top:2px"></div></div>
     <div class="row"><label class="blk"><span>变性温度</span><select id="ns-denat">${Lab.DENAT_TEMPS.map(v=>opt(v,v,'100℃')).join('')}<option value="__custom">自定义…</option></select></label>
      <label class="blk"><span>自定义变性温度</span><input id="ns-denat-custom" placeholder="如 65℃" disabled></label>
      <label class="blk"><span>变性时间 min（选填）</span><input id="ns-denat-time" type="number" step="any" value="5" placeholder="如 5"></label>
      <label class="blk"><span>BCA 原始浓度 μg/μL（选填）</span><input id="ns-bca" type="number" step="any" placeholder="未知留空"></label></div>
     <div class="small muted" style="margin:-2px 0 8px">变性条件默认 <b>100℃ / 5 min</b>（常规条件，可改选下拉中其它温度或自定义）；不确定可选「未知」，系统不推断。</div>
     <div class="row"><label class="blk"><span>最终 Loading 倍数</span><select id="ns-loading">${['1×','1.5×','2×','5×','未加','未知'].map(v=>opt(v,v,'1×')).join('')}<option value="__custom">自定义…</option></select></label>
      <label class="blk"><span>自定义倍数</span><input id="ns-loading-custom" placeholder="如 3×" disabled></label>
      <label class="inline" style="align-self:flex-end;padding-bottom:8px"><input type="checkbox" id="ns-load-ok"> 已确认最终 Loading 倍数（默认 1× 需确认）</label></div>
     <details style="margin:4px 0"><summary class="small">可选：由配比自动计算最终 Loading 倍数、总体积与最终浓度（区分 BCA 原始浓度与最终上样浓度）</summary>
      <div class="row" style="margin-top:6px"><label class="blk"><span>原始蛋白体积 μL</span><input id="ns-raw" type="number" step="any" placeholder="如 100"></label>
       <label class="blk"><span>Loading 原液倍数</span><input id="ns-stock" value="5×" placeholder="如 5×" style="width:90px"></label>
       <label class="blk"><span>加入 Loading 体积 μL</span><input id="ns-loadvol" type="number" step="any" placeholder="如 25"></label>
       <label class="blk"><span>加 Loading 后总体积 μL（可空，自动算）</span><input id="ns-total" type="number" step="any" placeholder="自动"></label></div>
      <div id="ns-calc-out" class="small muted"></div></details>
     <div class="row"><label class="blk"><span>制备日期</span><input id="ns-date" type="date" value="${today()}"></label>
      <label class="blk"><span>内部编号（高级：留空自动生成）</span><input id="ns-pid" placeholder="自动 P${ymd}-01"></label></div>
   </div>
   <div id="ns-gen" hidden>
     <div class="row"><label class="blk"><span>唯一编号 *</span><input id="ns-id" placeholder="如：A-live-T25-2"></label>
      <label class="blk"><span>状态</span><select id="ns-status">${opt('实存','实存','实存')}${opt('待到货','待到货','实存')}</select></label>
      <label class="blk"><span>体积 μL（留空=未知）</span><input id="ns-vol" type="number" step="any"></label>
      <label class="blk"><span>浓度（可空）</span><input id="ns-conc" type="number" step="any"></label></div>
     <div class="row"><label class="blk"><span>培养线</span><input id="ns-line" list="cultureLines" value="待确认"></label>
      <label class="blk"><span>保存位置</span><input id="ns-loc"></label></div>
   </div>
   <label class="blk"><span>备注 / 来源（选填）</span><input id="ns-note" style="width:100%"></label>
   <p class="small muted" id="ns-hint"></p>`,
  async()=>{
    const type=$('ns-type').value; let newId='';
    if(Lab.PROTEIN_TYPES.includes(type)){
      let cell=$('ns-cell').value;
      const ncName=$('ns-nc-name').value.trim(),ncCode=$('ns-nc-code').value.trim();
      let denat=$('ns-denat').value; if(denat==='__custom')denat=$('ns-denat-custom').value.trim();
      if(denat==='未知')denat='';
      let loading=$('ns-loading').value; if(loading==='__custom')loading=$('ns-loading-custom').value.trim();
      const a={type,cell,denatTemp:denat,denatTime:$('ns-denat-time').value,bcaConc:$('ns-bca').value,loading,loadingConfirmed:$('ns-load-ok').checked,
        rawVolume:$('ns-raw').value,loadingStock:$('ns-stock').value.trim(),loadingVol:$('ns-loadvol').value,totalVolume:$('ns-total').value,
        qty:$('ns-qty').value,prepDate:$('ns-date').value,note:$('ns-note').value.trim(),id:$('ns-pid').value.trim()};
      await commit('新增蛋白样本',s0=>{
        let s=s0;
        if(ncName){ s=Lab.addCellLine(s,{name:ncName,code:ncCode}); cell=s.cellLines[s.cellLines.length-1].code; }
        const ns=Lab.addProtein(s,Object.assign({},a,{cell}));
        newId=ns.samples[ns.samples.length-1].id; return ns;
      });
    }else{
      const id=$('ns-id').value.trim();if(!id)throw Error('编号必填');
      const qty=numOrNull($('ns-qty').value),vol=numOrNull($('ns-vol').value),conc=numOrNull($('ns-conc').value),status=$('ns-status').value;
      const now=new Date().toISOString(),unit=$('ns-unit').value.trim()||'份';
      const ncName=$('ns-nc-name').value.trim(),ncCode=$('ns-nc-code').value.trim();
      await commit('新增样本 '+id,s0=>{
        let s=s0;let cell=$('ns-cell').value;
        if(ncName){ s=Lab.addCellLine(s,{name:ncName,code:ncCode}); cell=s.cellLines[s.cellLines.length-1].code; }
        if(s.samples.some(x=>x.id===id))throw Error('编号已存在: '+id);
        const x={id,code:id,cell,type,status,qty,unit,initialQty:qty,volume:vol,initialVolume:vol,concentration:conc,
          concentrationUnit:conc==null?null:(type==='RNA'||type==='cDNA'?'ng/μL':'μg/μL'),dataStatus:qty==null?'待核实':'已确认',
          lastInventoryDate:qty==null?null:today(),sourceId:null,sourceOpId:null,prepDate:'',line:$('ns-line').value.trim(),location:$('ns-loc').value.trim(),
          note:$('ns-note').value.trim(),last:'新增样本',drug:'',attrs:{},createdAt:now,updatedAt:now};
        s.samples.push(x);
        s.transactions.push({id:uid('tx'),time:now,opId:uid('op'),sampleId:id,kind:'期初',qtyDelta:qty,qtyAfter:qty,volumeDelta:vol,volumeAfter:vol,exp:'',reason:'新增样本期初'});
        return s;
      });
      newId=id;
    }
    go('#/sample/'+encodeURIComponent(newId));
  },'新增');
  const typeSel=$('ns-type');
  function proCalcNow(){
    let loading=$('ns-loading').value; if(loading==='__custom')loading=$('ns-loading-custom').value.trim();
    return Lab.proteinCalc({rawVolume:$('ns-raw').value,loadingStock:$('ns-stock').value.trim(),loadingVol:$('ns-loadvol').value,bcaConc:$('ns-bca').value,loading});
  }
  function refreshPro(){
    let denat=$('ns-denat').value; if(denat==='__custom')denat=$('ns-denat-custom').value.trim();
    if(denat==='未知')denat='';
    const calc=proCalcNow(),out=$('ns-calc-out');
    if(calc.totalVolume!=null||calc.finalFoldLabel||calc.finalConc!=null){
      if(calc.finalFoldLabel){
        const sel=$('ns-loading'),exists=[...sel.options].some(o=>o.value===calc.finalFoldLabel);
        if(exists){sel.value=calc.finalFoldLabel;$('ns-loading-custom').disabled=true;}
        else{sel.value='__custom';$('ns-loading-custom').disabled=false;$('ns-loading-custom').value=calc.finalFoldLabel;}
        $('ns-load-ok').checked=true;
      }
      out.innerHTML='自动计算：'+(calc.totalVolume!=null?'最终体积 <b>'+calc.totalVolume+' μL</b>':'')+(calc.dilutionFactor!=null?' · 原蛋白浓度 ×'+calc.dilutionFactor:'')+(calc.finalConc!=null?' · 最终上样浓度 <b>'+calc.finalConc+' μg/μL</b>':'')+(calc.finalFoldLabel?' · 最终 Loading <b>'+calc.finalFoldLabel+'</b>':'');
    }else out.innerHTML='填写「原始蛋白体积 + Loading 原液倍数 + 加入 Loading 体积」后自动计算（例：100 μL + 25 μL 5× → 最终 125 μL，原浓度×0.8，最终 1×）；缺数据保持未知，不推断。';
    let loading=$('ns-loading').value; if(loading==='__custom')loading=$('ns-loading-custom').value.trim();
    const total=numOrNull($('ns-total').value),vol=total!=null?total:calc.totalVolume;
    const cl=state.cellLines.find(c=>c.code===$('ns-cell').value),cellName=cl?(cl.name||cl.code):'';
    const bca=numOrNull($('ns-bca').value);
    let fconc=calc.finalConc!=null?calc.finalConc:(loading==='未加'?bca:null);
    const parts=[cellName||'细胞株',denat||'温度未知',fconc!=null?fconc+'μg/μL':'浓度未知',(loading&&loading!=='未知')?loading:'Loading未知',vol!=null?vol+' μL':'体积未知'];
    $('ns-name-preview').textContent=parts.join('－');
  }
  function syncMode(){
    const pro=Lab.PROTEIN_TYPES.includes(typeSel.value);
    $('ns-pro').hidden=!pro;$('ns-gen').hidden=pro;
    $('ns-unit').value=pro?'管':($('ns-unit').value||'份');
    $('ns-hint').textContent=pro?'蛋白样本无需手写编号：内部编号自动生成，列表显示可读名称；不知的项留空显示「未知」，系统不推断。最终 Loading 倍数为 1× 等数值时必须勾选确认。':'非蛋白样本沿用基础登记（编号必填）。';
    if(pro)refreshPro();
  }
  typeSel.onchange=syncMode;
  $('ns-cell').onchange=refreshPro;
  $('ns-denat').onchange=()=>{$('ns-denat-custom').disabled=$('ns-denat').value!=='__custom';refreshPro()};
  $('ns-loading').onchange=()=>{const c=$('ns-loading').value==='__custom';$('ns-loading-custom').disabled=!c;$('ns-load-ok').checked=false;refreshPro()};
  ['ns-denat-custom','ns-loading-custom','ns-load-ok'].forEach(id=>{$(id).oninput=refreshPro;if($(id).type==='checkbox')$(id).onchange=refreshPro});
  ['ns-raw','ns-stock','ns-loadvol','ns-te','ns-bca','ns-total','ns-denat-time'].forEach(id=>{if($(id))$(id).oninput=refreshPro});
  $('ns-load-ok').onchange=refreshPro;
  syncMode();
}
function denatOptionsHtml(cur){
  const c=cur||'',list=Lab.DENAT_TEMPS.filter(v=>v!=='未知');
  let o='<option value="">未知 / 未填</option>';
  for(const v of list) o+=`<option value="${esc(v)}"${c===v?' selected':''}>${esc(v)}</option>`;
  if(c&&list.indexOf(c)<0) o+=`<option value="${esc(c)}" selected>${esc(c)}（当前）</option>`;
  o+='<option value="__custom">自定义…</option>';
  return o;
}
function loadingOptionsHtml(cur){
  const c=cur||'',list=['1×','1.5×','2×','3×','5×','未加'];
  let o='<option value="">未知 / 未填</option>';
  for(const v of list) o+=`<option value="${esc(v)}"${c===v?' selected':''}>${esc(v)}</option>`;
  if(c&&c!=='未知'&&list.indexOf(c)<0) o+=`<option value="${esc(c)}" selected>${esc(c)}（当前）</option>`;
  return o;
}
function batchDenatDialog(){
  const miss=x=>{const a=x.attrs||{};return !a.denatTemp||!a.loading};
  const list=state.samples.filter(x=>Lab.PROTEIN_TYPES.includes(x.type)&&miss(x));
  if(!list.length){toast('没有变性温度或 Loading 未填的蛋白样本');return}
  const rows=list.map(x=>{const a=x.attrs||{};return `<tr><td><b>${esc(x.id)}</b><div class="small muted">${esc(Lab.proteinName(state,x))}</div></td><td>${esc(x.status)}</td>
    <td><select data-bd data-bdid="${esc(x.id)}">${denatOptionsHtml(a.denatTemp||'')}</select> <input data-bd-custom placeholder="自定义" style="width:70px" disabled></td>
    <td><select data-bdl data-bdlid="${esc(x.id)}">${loadingOptionsHtml(a.loading||'')}</select></td></tr>`}).join('');
  openDialog('批量补填变性温度 / Loading（'+list.length+' 个未填全）',`
   <p class="small muted">下面是变性温度或最终 Loading 倍数还没填的蛋白样本（含已耗尽）。请按你实际做过的条件选择：<b>系统不会根据旧编号或配比自动推断</b>，只写入你在这里确认的值；内部编号仅作对照。</p>
   <div class="row"><label class="blk"><span>统一变性时间 min（选填，应用到本次所有填了温度的行）</span><input id="bd-time" type="number" step="any" placeholder="如 5；留空=不改"></label>
     <button class="sm" type="button" id="bd-load-1x">全部 Loading 设为 1×（5× 原液按比例加）</button></div>
   <div class="tblwrap"><table><thead><tr><th>内部编号 / 当前可读名称</th><th>状态</th><th>变性温度</th><th>最终 Loading 倍数</th></tr></thead><tbody>${rows}</tbody></table></div>
   <p class="small muted">保持「未知 / 未填」的行不变；选了 Loading 的行会同时标记「Loading 倍数已确认」。</p>`,
  async()=>{
    const pickedT=[],pickedL=[];
    $('modalBody').querySelectorAll('select[data-bd]').forEach(sel=>{
      let v=sel.value;
      if(v==='__custom'){ const c=sel.parentElement.querySelector('[data-bd-custom]'); v=c?c.value.trim():''; }
      const id=sel.dataset.bdid||'';
      if(id&&v&&v!=='未知') pickedT.push([id,v]);
    });
    $('modalBody').querySelectorAll('select[data-bdl]').forEach(sel=>{
      const v=sel.value,id=sel.dataset.bdlid||'';
      if(id&&v&&v!=='未知') pickedL.push([id,v]);
    });
    if(!pickedT.length&&!pickedL.length) throw Error('请至少为一个样本选择变性温度或 Loading 倍数');
    const tm=$('bd-time').value, t=tm===''?null:Number(tm);
    const ids=new Set(pickedT.map(x=>x[0]).concat(pickedL.map(x=>x[0])));
    await commit('批量确认变性温度 / Loading（'+ids.size+' 个样本）',s=>{
      const now=new Date().toISOString();
      for(const [id,v] of pickedT){ const y=s.samples.find(q=>q.id===id); if(!y) continue; y.attrs=y.attrs||{}; y.attrs.denatTemp=v; if(t!=null&&Number.isFinite(t)) y.attrs.denatTime=t; y.updatedAt=now; }
      for(const [id,v] of pickedL){ const y=s.samples.find(q=>q.id===id); if(!y) continue; y.attrs=y.attrs||{}; y.attrs.loading=v; y.attrs.loadingConfirmed=true; y.updatedAt=now; }
      return s;
    });
  },'保存 '+list.length+' 个样本');
  $('modalBody').querySelectorAll('select[data-bd]').forEach(sel=>{
    sel.onchange=()=>{ const c=sel.parentElement.querySelector('[data-bd-custom]'); if(c){ c.disabled=sel.value!=='__custom'; if(c.disabled)c.value=''; } };
  });
  const b1x=$('bd-load-1x'); if(b1x) b1x.onclick=()=>{ $('modalBody').querySelectorAll('select[data-bdl]').forEach(sel=>{ sel.value='1×'; }); };
}
function editSampleDialog(id){
  const x=state.samples.find(s=>s.id===id);if(!x)throw Error('样本不存在');
  const isPro=Lab.PROTEIN_TYPES.includes(x.type),xa=x.attrs||{};
  const keys=(ATTR_FIELDS[x.type]||[]).filter(([k])=>!(isPro&&(k==='denatTemp'||k==='denatTime')));
  const cells=state.cellLines.map(c=>opt(c.code,c.code+' · '+c.name,x.cell)).join('');
  openDialog('编辑样本属性 · '+x.id,`
   <p class="small muted">数量 / 体积只能通过「盘点 / 入库 / 消耗 / 转化」流水修改（保留追溯），不在此处直接覆盖。</p>
   <div class="row"><label class="blk"><span>细胞株</span><select id="es-cell">${cells}</select></label>
    <label class="blk"><span>样本类型</span><select id="es-type">${Lab.TYPES.map(t=>opt(t,t,x.type)).join('')}</select></label>
    <label class="blk"><span>单位</span><input id="es-unit" value="${esc(x.unit||'')}" style="width:70px"></label>
    <span class="small muted">信息完整度（自动）：${esc(Lab.infoStatus(x).label)}${Lab.infoStatus(x).missing.length?'（缺：'+esc(Lab.infoStatus(x).missing.join('、'))+'）':''}</span></div>
   <div class="row"><label class="blk"><span>批次号（选填；同批分装 / 同批逆转录共用）</span><input id="es-batch" value="${esc(x.batchId||'')}" placeholder="如 1209-RNA-A"></label>
    <label class="blk"><span>来源样本编号（上游，选填）</span><input id="es-source" list="es-source-list" value="${esc(x.sourceId||'')}" placeholder="${x.type==='cDNA'?'如 RNA 编号':(x.type==='RNA'?'如细胞沉淀编号':'留空')}"></label></div>
   <datalist id="es-source-list">${state.samples.filter(y=>y.id!==x.id).map(y=>`<option value="${esc(y.id)}">${esc(y.type)} · ${esc(y.cell)} · ${esc(y.status)}</option>`).join('')}</datalist>
   <div class="row"><label class="blk"><span>浓度</span><input id="es-conc" type="number" step="any" value="${x.concentration==null?'':x.concentration}"></label>
    <label class="blk"><span>浓度单位</span><input id="es-cu" value="${esc(x.concentrationUnit||'')}" placeholder="ng/μL 或 μg/μL"></label>
    <label class="blk"><span>培养线</span><input id="es-line" list="cultureLines" value="${esc(x.line||'')}"></label>
    <label class="blk"><span>保存位置</span><input id="es-loc" value="${esc(x.location||'')}"></label></div>
   <div class="row"><label class="blk"><span>给药方案 / 药物信息</span><input id="es-drug" value="${esc(x.drug||'')}" style="width:260px"></label>
    <label class="blk"><span>制备日期</span><input id="es-prep" type="date" value="${esc(x.prepDate||'')}"></label></div>
   <label class="blk"><span>备注</span><textarea id="es-note">${esc(x.note||'')}</textarea></label>
   ${isPro?`<h4>变性条件（${esc(x.type)}）</h4><div class="row"><label class="blk"><span>变性温度</span><select id="es-denat">${denatOptionsHtml(xa.denatTemp||'')}</select></label>
     <label class="blk"><span>自定义温度（选「自定义」时填）</span><input id="es-denat-custom" placeholder="如 65℃" disabled></label>
     <label class="blk"><span>变性时间 min</span><input id="es-denat-time" type="number" step="any" value="${xa.denatTime==null?'':esc(xa.denatTime)}" placeholder="未知留空"></label></div>`:''}
   <h4>分类属性（${esc(x.type)}）</h4><div class="params">${keys.map(([k,l])=>`<label>${esc(l)}<input data-attr="${esc(k)}" value="${esc(x.attrs[k]==null?'':fmtAttr(x.attrs[k]))}"></label>`).join('')||'<span class="muted small">该类型无预设属性</span>'}</div>`,
  async()=>{
    const attrs={};
    $('modalBody').querySelectorAll('[data-attr]').forEach(inp=>{
      const k=inp.dataset.attr,v=inp.value.trim(),old=x.attrs[k];
      if(v===''){return}
      if(old===true||old===false){const low=v.toLowerCase();attrs[k]=(low==='是'||low==='true'||low==='1')?true:(low==='否'||low==='false'||low==='0')?false:v}
      else if(typeof old==='number'&&Number.isFinite(Number(v)))attrs[k]=Number(v);
      else attrs[k]=v;
    });
    if(isPro){
      let dt=$('es-denat').value; if(dt==='__custom')dt=$('es-denat-custom').value.trim();
      attrs.denatTemp=(dt&&dt!=='未知')?dt:'';
      const tv=$('es-denat-time').value;
      attrs.denatTime=tv===''?null:Number(tv);
    }
    await commit('编辑样本 '+x.id,s=>{
      const y=s.samples.find(v=>v.id===x.id);if(!y)throw Error('样本不存在');
      y.cell=$('es-cell').value;y.type=$('es-type').value;y.unit=$('es-unit').value.trim()||y.unit;
      y.concentration=numOrNull($('es-conc').value);y.concentrationUnit=$('es-cu').value.trim()||null;y.line=$('es-line').value.trim();y.location=$('es-loc').value.trim();
      y.drug=$('es-drug').value.trim();y.prepDate=$('es-prep').value;y.note=$('es-note').value.trim();y.attrs=attrs;y.updatedAt=new Date().toISOString();
      s=Lab.setProvenance(s,{sampleId:x.id,sourceId:$('es-source').value.trim(),batchId:$('es-batch').value.trim()});
      return s;
    });
  });
  const ed=$('es-denat'); if(ed) ed.onchange=()=>{$('es-denat-custom').disabled=$('es-denat').value!=='__custom'};
}
function checkSample(id){
  const x=state.samples.find(s=>s.id===id);if(!x)throw Error('样本不存在');
  const pend=x.status==='待到货';
  openDialog((pend?'确认到货':'盘点')+' · '+x.id,`
   <p class="small muted">当前：数量 ${x.qty==null?'未知':x.qty+(x.unit||'')} · 体积 ${x.volume==null?'未知':x.volume+' μL'} · 浓度 ${x.concentration==null?'未知':x.concentration+(x.concentrationUnit||'')}</p>
   <div class="row"><label class="blk"><span>盘点后容器数量 ${pend?'*':''}</span><input id="ck-qty" type="number" step="any" value="${x.qty==null?'':x.qty}"></label>
    <label class="blk"><span>盘点后体积 μL</span><input id="ck-vol" type="number" step="any" value="${x.volume==null?'':x.volume}" placeholder="留空=不改"></label>
    <label class="blk"><span>浓度</span><input id="ck-conc" type="number" step="any" value="${x.concentration==null?'':x.concentration}" placeholder="留空=不改"></label></div>
   <label class="blk"><span>原因 / 日期 *</span><input id="ck-reason" placeholder="${pend?'如：12.24 到货 2 管':'如：实物盘点 / 复核体积'}"></label>`,
  async()=>{
    const a={opId:uid('op'),sampleId:x.id,reason:$('ck-reason').value.trim()};
    if($('ck-qty').value!=='')a.qty=$('ck-qty').value;
    if($('ck-vol').value!=='')a.volume=$('ck-vol').value;
    if($('ck-conc').value!==''&&$('ck-conc').value!==String(x.concentration==null?'':x.concentration)){a.concentration=$('ck-conc').value;a.concentrationUnit=x.concentrationUnit||((x.type==='RNA'||x.type==='cDNA')?'ng/μL':'μg/μL')}
    await commit((pend?'确认到货 ':'盘点 ')+x.id,s=>Lab.inventoryCheck(s,a));
  },'保存');
}
function stockInSample(id){
  const x=state.samples.find(s=>s.id===id);if(!x)throw Error('样本不存在');
  openDialog('入库 · '+x.id,`
   <p class="small muted">当前：${esc(qtyText(x))} · ${esc(volText(x))}。入库为增量（+）。</p>
   <div class="row"><label class="blk"><span>新增容器数量</span><input id="si-qty" type="number" step="any" placeholder="可空"></label>
    <label class="blk"><span>新增体积 μL</span><input id="si-vol" type="number" step="any" placeholder="可空"></label></div>
   <label class="blk"><span>原因 / 来源 *</span><input id="si-reason" placeholder="如：新分装/新提取入库"></label>
   <label class="blk"><span>关联实验</span><select id="si-exp">${expOptions('')}</select></label>`,
  async()=>{
    await commit('入库 '+x.id,s=>Lab.stockIn(s,{opId:uid('op'),sampleId:x.id,qty:Number($('si-qty').value)||0,volume:Number($('si-vol').value)||0,reason:$('si-reason').value.trim(),exp:$('si-exp').value}));
  },'确认入库');
}
function consumeSample(id){
  const x=state.samples.find(s=>s.id===id);if(!x)throw Error('样本不存在');
  if(x.status!=='实存')throw Error('样本状态为「'+x.status+'」，不能消耗');
  const purposes=Lab.opPurposes(x.type);
  const opts=purposes.map(p=>`<option value="${esc(p[0])}" data-tk="${esc(p[1])}">${esc(p[0])}${p[1]?'（转 '+esc(p[1])+' 登记）':''}</option>`).join('');
  openDialog('出库 / 消耗 · '+x.id,`
   <p class="small muted">当前：${esc(qtyText(x))} · ${esc(volText(x))}。按体积取用只扣体积、容器数量不变；取完一管再填容器数量。<b>常规用途直接选下拉，用途即原因，无需手写理由</b>；只有选「其他」才需要填写说明；报废 / 丢失 / 纠错请在样本页单独操作。</p>
   <div class="row"><label class="blk"><span>用途 *</span><select id="cs-purpose">${opts}</select></label>
    <label class="blk"><span>消耗容器数量</span><input id="cs-qty" type="number" step="any" placeholder="可空，如 1"></label>
    <label class="blk"><span>消耗体积 μL</span><input id="cs-vol" type="number" step="any" placeholder="如 15"></label></div>
   <div id="cs-other-wrap" hidden><label class="blk"><span>用途说明 *（仅「其他」必填）</span><input id="cs-reason" placeholder="如：做银染 / 送质谱 / 借出"></label></div>
   <label class="blk"><span>关联实验（可选；也可之后在实验工作台导入「待关联消耗记录」）</span><select id="cs-exp">${expOptions('')}</select></label>
   <p class="small muted" id="cs-hint"></p>`,
  async()=>{
    const sel=$('cs-purpose'),purpose=sel.value,tk=(sel.selectedOptions[0]&&sel.selectedOptions[0].dataset.tk)||'';
    if(tk){ transformDialog(tk,x.id,purpose); return false; } /* 分装 / 逆转录 / 稀释等复用已有转化登记 */
    const a={opId:uid('op'),sampleId:x.id,purpose,qty:Number($('cs-qty').value)||0,volume:Number($('cs-vol').value)||0,reason:$('cs-reason').value.trim(),exp:$('cs-exp').value};
    if(purpose==='其他'&&!a.reason)throw Error('选择「其他」时请填写用途说明');
    await commit('消耗 '+x.id+'（'+purpose+'）',s=>Lab.consume(s,a));
  },'确认');
  const sync=()=>{
    const sel=$('cs-purpose'),purpose=sel.value,tk=(sel.selectedOptions[0]&&sel.selectedOptions[0].dataset.tk)||'';
    $('cs-other-wrap').hidden=purpose!=='其他';
    $('cs-hint').textContent=tk?('「'+purpose+'」会打开样本转化登记：扣减来源并自动生成新样本（'+tk+'），保留来源关系与流水。'):(purpose==='WB上样'?'「WB上样」会记为待关联消耗记录：之后在 WB 工作台建好实验后可直接导入这些历史消耗并分配到泳道/孔位，不重复扣减。':'无需填写理由，直接确认即可。');
  };
  $('cs-purpose').onchange=sync;sync();
}
function disposeSample(id){
  const x=state.samples.find(s=>s.id===id);if(!x)throw Error('样本不存在');
  if(x.status!=='实存')throw Error('样本状态为「'+x.status+'」，只有「实存」样本可以登记报废/丢失');
  openDialog('报废 / 丢失登记 · '+x.id,`
   <p class="small muted">当前：${esc(qtyText(x))} · ${esc(volText(x))}。报废=人为废弃（污染/失败/过期等）；丢失=找不到。<b>与「耗尽」不同</b>：耗尽是用完，报废/丢失是样本被废弃或遗失，流水与状态分开记录。</p>
   <div class="row"><label class="blk"><span>处理类型 *</span><select id="dp-kind">${opt('报废','报废（废弃/污染/失效）','报废')}${opt('丢失','丢失（找不到）','报废')}</select></label>
    <label class="blk"><span>数量（整管；留空=不按数量）</span><input id="dp-qty" type="number" step="any" value="${x.qty==null?'':x.qty}"></label>
    <label class="blk"><span>体积 μL（留空=不按体积）</span><input id="dp-vol" type="number" step="any" value="${x.volume==null?'':x.volume}"></label></div>
   <p class="small muted">默认填写全部剩余量=整份核销；只填其中一项时，剩余不可用部分会自动核销并记入流水（autoCleared）。</p>
   <label class="blk"><span>原因 *</span><input id="dp-reason" placeholder="如：反复冻融污染报废 / 盒内未找到"></label>
   <label class="blk"><span>关联实验</span><select id="dp-exp">${expOptions('')}</select></label>`,
  async()=>{
    const a={opId:uid('op'),kind:$('dp-kind').value,sampleId:x.id,reason:$('dp-reason').value.trim(),exp:$('dp-exp').value};
    if($('dp-qty').value!=='')a.qty=Number($('dp-qty').value)||0;
    if($('dp-vol').value!=='')a.volume=Number($('dp-vol').value)||0;
    await commit((a.kind)+' '+x.id,s=>Lab.dispose(s,a));
  },'确认处理');
}
function correctTxDialog(txId){
  const t=state.transactions.find(v=>v.id===txId);if(!t)throw Error('流水不存在');
  if(t.kind==='纠正')throw Error('纠正流水不能再次纠正，请对原流水纠正');
  const corrQ=state.transactions.filter(c=>c.kind==='纠正'&&c.corrects===txId).reduce((n,c)=>n+(c.qtyDelta||0),0);
  const corrV=state.transactions.filter(c=>c.kind==='纠正'&&c.corrects===txId).reduce((n,c)=>n+(c.volumeDelta||0),0);
  const effQ=-((t.qtyDelta||0)+corrQ),effV=-((t.volumeDelta||0)+corrV);
  openDialog('纠正流水 · '+t.sampleId,`
   <p class="small muted">原流水：${esc(fmtTime(t.time))} · ${esc(t.kind)} · 数量Δ ${t.qtyDelta==null?'—':t.qtyDelta} · 体积Δ ${t.volumeDelta==null?'—':t.volumeDelta} μL · ${esc(t.reason||'')}。原记录保留，纠正以追加流水方式体现。</p>
   <div class="row"><label class="blk"><span>该次实际消耗容器数量</span><input id="fx-qty" type="number" step="any" value="${effQ>0?effQ:''}" placeholder="留空=不改"></label>
    <label class="blk"><span>该次实际消耗体积 μL</span><input id="fx-vol" type="number" step="any" value="${effV>0?effV:''}" placeholder="留空=不改"></label></div>
   <label class="blk"><span>纠正原因 *</span><input id="fx-reason" placeholder="如：实际仅用 10 μL，之前误记 15 μL"></label>`,
  async()=>{
    const a={opId:uid('op'),txId:t.id,reason:$('fx-reason').value.trim()};
    if($('fx-qty').value!=='')a.qty=$('fx-qty').value;
    if($('fx-vol').value!=='')a.volume=$('fx-vol').value;
    await commit('纠正流水 '+t.sampleId,s=>Lab.correctConsume(s,a));
  },'确认纠正');
}

/* ================= 样本转化弹窗 ================= */
function productRow(rule,src,init){
  const t=init||{},unitPh=rule.unit||(src&&src.unit)||'';
  return `<div class="prow">
    <input data-p="id" placeholder="产物编号 *" value="${esc(t.id||'')}">
    <input data-p="qty" type="number" step="any" title="容器数量" placeholder="数量" value="${esc(t.qty==null?1:t.qty)}">
    <input data-p="unit" title="单位" placeholder="${esc(unitPh)}" value="${esc(t.unit||'')}">
    <input data-p="volume" type="number" step="any" title="体积 μL" placeholder="${rule.useVolume?'体积 μL*':'体积 μL(可空)'}" value="${esc(t.volume==null?'':t.volume)}">
    <input data-p="concentration" type="number" step="any" title="浓度" placeholder="浓度(可空)" value="${esc(t.concentration==null?'':t.concentration)}">
    <button type="button" data-act="tfRemoveRow" title="移除">×</button></div>`;
}
function tfRecalc(){
  const st=tfState;if(!st)return;
  const src=state.samples.find(x=>x.id===st.srcId);
  const hint=$('tf-srchint');
  if(hint)hint.textContent=src?`当前：${qtyText(src)} · ${volText(src)} · 浓度 ${src.concentration==null?'未知':src.concentration+' '+(src.concentrationUnit||'')}`:'';
  if(st.kind==='稀释'||st.kind==='加Loading'){
    const sv=Number($('tf-sv')&&$('tf-sv').value)||0,ex=Number($('tf-extra')&&$('tf-extra').value)||0;
    if(sv>0){
      const vol=Lab.r3(sv+ex),conc=src&&src.concentration!=null?Lab.r3(src.concentration*sv/vol):null;
      const box=$('tf-prods');if(!box)return;
      box.querySelectorAll('.prow').forEach(row=>{
        const vEl=row.querySelector('[data-p=volume]'),cEl=row.querySelector('[data-p=concentration]');
        if(vEl)vEl.value=vol;if(cEl)cEl.value=conc==null?'':conc;
      });
    }
  }
}
/* 分装：自动生成子样本编号（母样本编号 + -S序号），避免手工输入重复/漏填；可在行内修改 */
function tfNextId(srcId,skip){
  const used=new Set(state.samples.map(x=>x.id));(skip||[]).forEach(i=>used.add(i));
  for(let n=tfSeq;n<tfSeq+2000;n++){const id=srcId+'-S'+n;if(!used.has(id)){tfSeq=n+1;return id}}
  return srcId+'-S'+Date.now();
}
function transformDialog(kind,srcId,prefillReason){
  const rule=Lab.RULES[kind];if(!rule)throw Error('未知操作: '+kind);
  const elig=state.samples.filter(x=>x.status==='实存'&&(!rule.from||rule.from.includes(x.type)));
  if(!elig.length)throw Error('没有可用于「'+kind+'」的实存样本');
  const src=srcId?state.samples.find(x=>x.id===srcId):elig[0];
  if(!src)throw Error('来源样本不存在');
  tfState={kind,rule,srcId:src.id};tfSeq=1;
  const srcOpts=elig.map(x=>`<option value="${esc(x.id)}"${x.id===src.id?' selected':''}>${esc(x.id)} · ${esc(x.cell)} · ${esc(x.type)} · ${x.qty==null?'数量未知':x.qty+(x.unit||'')} · ${x.volume==null?'体积未知':x.volume+' μL'}</option>`).join('');
  let initRows='';
  if(kind==='逆转录')initRows=productRow(rule,src,{volume:20});
  else if(kind==='分装')initRows=productRow(rule,src,{id:tfNextId(src.id)})+productRow(rule,src,{id:tfNextId(src.id)});
  else if(kind==='传代')initRows=productRow(rule,src,{})+productRow(rule,src,{});
  else initRows=productRow(rule,src,{});
  openDialog(kind+(srcId?' · '+src.id:''),`
   ${srcId?'':`<label class="blk"><span>来源样本</span><select id="tf-src">${srcOpts}</select></label>`}
   <div id="tf-srchint" class="small muted" style="margin-bottom:6px"></div>
   <div class="row">
    ${rule.useQty?`<label class="blk"><span>${kind==='传代'?'扣减来源容器数（0=保留原皿，1=关闭原皿）':'扣减来源容器数量'}</span><input id="tf-sq" type="number" step="any" value="${kind==='传代'?0:(rule.minQty||0)}" style="width:100px"></label>`:''}
    ${rule.useVolume?`<label class="blk"><span>扣减来源体积 μL ${kind==='分装'?'（留空=按产物体积合计）':''}</span><input id="tf-sv" type="number" step="any" style="width:130px"></label>`:''}
    ${(kind==='稀释'||kind==='加Loading')?`<label class="blk"><span>${kind==='稀释'?'加入稀释液体积 μL':'加入 Loading 体积 μL'}</span><input id="tf-extra" type="number" step="any" style="width:130px"></label>`:''}
    <label class="blk"><span>日期</span><input id="tf-date" type="date" value="${today()}"></label></div>
   <div class="small" style="margin:6px 0 4px">产物（${rule.multi?'可登记多个，用「添加产物」增加':kind==='逆转录'?'cDNA 不自动继承 RNA 浓度，浓度未知请留空':kind==='分装'?'子样本编号已按「母样本编号-S序号」自动生成，可修改；每个子样本都会保留母样本来源':kind==='传代'?'可登记多个培养瓶/皿：「添加产物」增加；每个产物都会保留母样本来源':'1 个'}）</div>
   <div id="tf-prods">${initRows}</div>
   <button type="button" class="sm" data-act="tfAddRow">＋ 添加产物</button>
   <label class="blk"><span>原因 / 说明 *</span><input id="tf-reason" value="${esc(prefillReason||'')}" placeholder="${kind==='逆转录'?'如：取 1 μL RNA 逆转录为 20 μL cDNA':kind==='加Loading'?'如：15 μL 蛋白 + 5 μL Loading':kind==='分装'?'如：100 μL 分装为两管 30 μL':kind==='传代'?'如：1:2 传代，分耐药维持线与无药实验线':'操作说明'}"></label>
   <label class="blk"><span>关联实验</span><select id="tf-exp">${expOptions('')}</select></label>`,
  async()=>{
    const st=tfState,sid=$('tf-src')?$('tf-src').value:st.srcId,s=state.samples.find(x=>x.id===sid);
    const products=[];
    const box=$('tf-prods');
    (box?box.querySelectorAll('.prow'):[]).forEach(row=>{
      const g=k=>row.querySelector('[data-p="'+k+'"]').value.trim();
      const id=g('id'),vol=g('volume'),conc=g('concentration');
      if(!id&&!vol)return;
      products.push({id,qty:g('qty'),unit:g('unit'),volume:vol,concentration:conc});
    });
    const a={opId:uid('op'),kind:st.kind,sourceId:sid,date:$('tf-date').value,reason:$('tf-reason').value.trim(),exp:$('tf-exp').value,products};
    if($('tf-sq'))a.sourceQty=Number($('tf-sq').value)||0;
    if($('tf-sv'))a.sourceVolume=Number($('tf-sv').value)||0;
    if(st.kind==='加Loading'&&a.sourceVolume&&$('tf-extra'))a.sourceVolume=Number($('tf-sv').value)||0;
    if(st.kind==='加Loading'||st.kind==='稀释'){ /* tfRecalc 已按 取用体积+加入体积 回填产物体积与浓度 */ }
    if(st.kind==='稀释'||st.kind==='加Loading'){
      a.products.forEach(p=>{if(p.concentration!==''&&p.concentrationUnit===undefined)p.concentrationUnit=s&&s.concentrationUnit||null});
      a.products=a.products.map(p=>{const c={...p};if(c.concentration!==''&&c.concentration!=null&&s)c.concentrationUnit=s.concentrationUnit||null;return c});
    }
    await commit(st.kind+' '+sid,s0=>Lab.transform(s0,a));
  },kind==='传代'?'确认传代':'确认'+kind);
  if($('tf-src'))$('tf-src').onchange=()=>{tfState.srcId=$('tf-src').value;tfRecalc()};
  ['tf-sv','tf-extra'].forEach(id=>{if($(id))$(id).oninput=tfRecalc});
  tfRecalc();
}

/* ================= 实验列表 / 新建 ================= */
function rtBenchSummary(d){
  const b=d.rtBench,rt=b?.rt;
  const stage=rt?.mode==='cdna'?'已有 cDNA':rt?.mode==='rna'?(rt.finished?'逆转录已完成':'逆转录待完成'):'模板来源待确认';
  const summary=b
    ? '上样单快照 · '+stage+' · 已安排 '+Object.keys(b.items||{}).length+' 孔'
    : '从 RNA 开始，或选用已有 cDNA。逐孔勾选后，可在本机继续。';
  return `<div class="row ipad-bar" style="margin:12px 0 0;gap:12px">
    <button type="button" id="openRTBench" class="primary" style="min-height:44px;font-weight:600">逆转录与逐孔上样</button>
    <div style="flex:1 1 230px;overflow-wrap:anywhere"><b>${esc(summary)}</b>
      <div>${b?'最新勾选进度请打开上样单查看。':''}上样单独立记录，不改动下方孔位和 Ct。</div>
    </div></div>`;
}
function openRTBench(d){
  const dialog=document.createElement('dialog');
  dialog.id='rtBenchDialog';
  dialog.setAttribute('aria-labelledby','rtBenchTitle');
  dialog.innerHTML=`<style>
    #rtBenchDialog{width:min(1520px,98vw);height:97vh;height:97dvh;max-width:100vw;max-height:100dvh;border:0;border-radius:14px;overflow:hidden;padding:0;color:var(--ink);background:var(--bg);box-shadow:0 16px 56px #082e3a44}
    #rtBenchDialog[open]{display:flex;flex-direction:column}
    #rtBenchDialog::backdrop{background:#062d38aa}
    #rtBenchDialog header{padding:9px 16px;background:var(--panel);border-bottom:1px solid var(--line)}
    #rtBenchDialog button{min-height:44px}
    #rtBenchDialog iframe{display:block;width:100%;flex:1;min-height:0;border:none}
    #rtBenchTitle{font-size:16px;flex:1 1 180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--brand)}
    #rtBenchInfo{margin:3px 0 0;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
    @media(max-width:680px){
      #rtBenchDialog{width:100vw;height:100vh;height:100dvh;border-radius:0;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
      #rtBenchDialog header{padding:6px 10px}
      #rtBenchDialog #rtBenchTitle{flex-basis:80px}
      #rtBenchDialog button{font-size:14px;padding:6px 9px}
    }
  </style>
  <header><div class="row">
    <strong id="rtBenchTitle">${d?esc(d.id)+' · 逆转录与逐孔上样':'独立上样单 · 练习 / 新建'}</strong>
    ${d?'<button type="button" id="rtBenchSave" class="primary" disabled>写入本机草稿</button>':''}
    <button type="button" id="rtBenchClose" autofocus>关闭</button>
  </div><p id="rtBenchInfo" role="status" aria-live="polite">正在打开上样单…</p></header>`;
  const frame=document.createElement('iframe'),save=dialog.querySelector('#rtBenchSave'),info=dialog.querySelector('#rtBenchInfo');
  const hint=d?'勾选进度留在本机。写入草稿会保存当前上样单和本次实验的其他修改。保存实验后，已登录账号可同步。':'独立上样单仅保存在本机，不关联实验，也不会同步。';
  const loadError='上样单未载入，可能仍在使用旧缓存。请关闭后联网刷新平台，再重新打开。';
  function status(message,error=false){
    info.textContent=message;
    info.style.color=error?'var(--danger)':'';
  }
  function loadFailed(message){
    frame.hidden=true;
    frame.style.display='none';
    if(save)save.disabled=true;
    status(message,true);
  }
  frame.title='逆转录与逐孔上样';
  frame.style.visibility='hidden';
  frame.onerror=()=>loadFailed(loadError);
  frame.onload=()=>{
    if(!dialog.open)return;
    try{
      const api=frame.contentWindow;
      if(typeof api?.currentRTBoard!=='function'||(d&&typeof api.connectExperiment!=='function'))return loadFailed(loadError);
      if(d&&api.connectExperiment(Lab.clone({id:d.id,title:d.title,wells:d.wells||{},board:d.rtBench||null}))!==true)return loadFailed(loadError);
      frame.style.visibility='visible';
      if(save)save.disabled=false;
      status(hint);
    }catch(err){loadFailed(err.name==='SecurityError'?loadError:err.message||loadError)}
  };
  if(save)save.onclick=async()=>{
    save.disabled=true;
    try{
      if(expDraft?.data!==d)throw Error('实验已切换，请关闭后从当前实验重新打开上样单。');
      const board=Lab.clone(frame.contentWindow.currentRTBoard());
      if(!board?.rt||!board.items)throw Error('上样单数据不完整，请先检查逆转录和孔位设置。');
      if($('restoreDraftBtn')&&!expDraft.localSaved&&!confirm('本机已有一份未恢复的草稿。用当前实验和上样单替换这份本机草稿吗？'))return;
      d.rtBench=board;
      markDirty();
      await saveLocalDraft();
      status('已写入本机草稿，未同步。继续勾选后请再次写入。关闭后可点「保存实验」更新正式记录。');
    }catch(err){status('未写入本机草稿。'+(err.message||String(err)),true)}
    finally{save.disabled=false}
  };
  const close=()=>dialog.close();
  dialog.querySelector('#rtBenchClose').onclick=close;
  dialog.onclose=()=>{window.removeEventListener('hashchange',close);dialog.remove()};
  frame.src='./qpcr-bench.html';
  dialog.append(frame);
  document.body.append(dialog);
  dialog.showModal();
  window.addEventListener('hashchange',close);
}
function expListPage(type,title,desc){
  V.innerHTML=`<div class="row"><h2 style="margin:0">${title}</h2><div class="spacer"></div>
    ${type!=='qPCR'?'<button class="primary" data-act="newExp" data-id="WB">＋ 新建 WB 实验</button>':''}
    ${type==='qPCR'?'<button type="button" id="practiceRTBench" style="min-height:44px">练习 / 新建上样单</button>':''}
    ${type!=='WB'?'<button class="primary" data-act="newExp" data-id="qPCR">＋ 新建 qPCR 实验</button>':''}</div>
    <p class="muted small">${desc||''}</p>
    <div class="toolbar"><input id="ef-kw" placeholder="搜索编号 / 标题 / 任务 / 目的" value="${esc(expFilter.kw)}">
      <select id="ef-status"><option value="">全部状态</option>${EXP_STATUSES.map(s=>opt(s,s,expFilter.status)).join('')}</select></div>
    <div class="tblwrap"><table><thead><tr><th>编号</th><th>类型</th><th>标题</th><th>日期</th><th>关联任务</th><th>状态</th><th>附件</th><th>更新时间</th><th></th></tr></thead><tbody id="ef-rows"></tbody></table></div>`;
  function fill(){
    expFilter.kw=$('ef-kw').value.trim().toLowerCase();expFilter.status=$('ef-status').value;
    const rows=state.experiments.filter(e=>{
      if(type&&e.type!==type)return false;
      if(expFilter.status&&e.status!==expFilter.status)return false;
      if(expFilter.kw&&![e.id,e.title,e.exp,e.purpose].some(v=>String(v||'').toLowerCase().includes(expFilter.kw)))return false;
      return true;
    }).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.id).localeCompare(String(a.id)));
    $('ef-rows').innerHTML=rows.map(e=>`<tr><td><a href="#/exp/${encodeURIComponent(e.id)}"><b>${esc(e.id)}</b></a></td><td>${esc(e.type)}</td><td>${esc(e.title||'')}</td><td>${esc(e.date||'')}</td><td>${esc(e.exp||'—')}</td><td>${statusChip(e.status)}</td><td>${(e.files||[]).length}</td><td class="small muted">${esc(fmtTime(e.updatedAt||e.createdAt))}</td><td><a class="btn sm" href="#/exp/${encodeURIComponent(e.id)}">打开</a></td></tr>`).join('')||'<tr><td colspan="9"><div class="empty">暂无匹配的实验</div></td></tr>';
  }
  if(type==='qPCR')$('practiceRTBench').onclick=guard(()=>openRTBench());
  if(type==='WB'&&window.loadLocalBcaReview){
    const anchor=$('ef-kw').closest('.toolbar');
    window.loadLocalBcaReview().then(note=>{
      if(!note||!anchor.isConnected)return;
      const block=document.createElement('details'),title=document.createElement('summary'),body=document.createElement('p');
      block.className='ipad-bar';
      const lines=note.trim().split(/\r?\n/);
      title.textContent=lines.shift()+' · 仅本机';
      title.style.cssText='cursor:pointer;font-weight:600';
      body.textContent=lines.join('\n')+'\n未写入库存或上样浓度，不参与同步。';
      body.style.whiteSpace='pre-line';block.append(title,body);anchor.before(block);
    }).catch(()=>{});
  }
  $('ef-kw').oninput=fill;$('ef-status').onchange=fill;fill();
}
function newExpDialog(type){
  const prefix=type==='WB'?'WB':'QPCR',ymd=today().replace(/-/g,'');
  let n=1,id;do{id=prefix+'-'+ymd+'-'+String(n).padStart(2,'0');n++}while(state.experiments.some(e=>e.id===id));
  openDialog('新建 '+(type==='WB'?'WB':'qPCR')+' 实验',`
   <label class="blk"><span>实验编号 *</span><input id="ne-id" value="${id}"></label>
   <label class="blk"><span>标题</span><input id="ne-title" placeholder="如：L1CAM 在 A-D 中的表达"></label>
   <div class="row"><label class="blk"><span>日期</span><input id="ne-date" type="date" value="${today()}"></label>
    <label class="blk"><span>关联任务</span><select id="ne-exp">${taskOptions('')}</select></label></div>
   <label class="blk"><span>实验目的（可后补）</span><input id="ne-purpose"></label>`,
  async()=>{
    const eid=$('ne-id').value.trim();if(!eid)throw Error('实验编号必填');
    const now=new Date().toISOString();
    const wb=type==='WB'
      ?{gels:[],params:{},actual:{},common:Lab.clone(Lab.getWbTemplate(state)),actualConfirmed:false,actualConfirmedAt:null,stageConfirm:{}}
      :{gels:[],params:{},actual:{}};
    const exp={id:eid,type,title:$('ne-title').value.trim()||'新实验',date:$('ne-date').value,exp:$('ne-exp').value,status:'计划中',purpose:$('ne-purpose').value.trim(),
      plan:'',actual:'',result:'',quality:'',review:'',conclusion:'',next:'',
      wb,wells:{},files:[],reference:'GAPDH',control:'',analysis:null,log:[],consumedOpIds:[],consumeLinks:[],createdAt:now,updatedAt:now};
    await commit('新建实验 '+eid,s=>{if(s.experiments.some(e=>e.id===eid))throw Error('实验编号已存在: '+eid);s.experiments.push(exp);return s});
    expDraft=null;
    go('#/exp/'+encodeURIComponent(eid));
  },'创建');
}

/* ================= 实验工作台（WB / qPCR） ================= */
const cesc=v=>{try{return (typeof CSS!=='undefined'&&CSS.escape)?CSS.escape(String(v)):String(v).replace(/["\\]/g,'\\$&')}catch{return String(v)}};
function laneHtml(l,gi,li){
  const x=l.sampleId?state.samples.find(s=>s.id===l.sampleId):null;
  const shortName=x&&Lab.PROTEIN_TYPES.includes(x.type)?(((state.cellLines.find(c=>c.code===x.cell)||{}).name||x.cell)+(x.attrs&&x.attrs.denatTemp?' '+x.attrs.denatTemp:'')):'';
  const t=l.marker?'Marker':(shortName||l.sampleId||l.label||'—');
  const mass=l.marker?'':(l.loadMass!=null?'实际'+l.loadMass+'μg':((l.loadVolume!=null||l.targetMass!=null)?'实际待确认':''));
  const sub=l.marker?'':[l.loadVolume?l.loadVolume+'μL':'',l.targetMass!=null?'目标'+l.targetMass+'μg':'',mass,l.denatureTemp?l.denatureTemp+'℃':'',l.note?'※':''].filter(Boolean).join('/');
  const tip=l.marker?'Marker 泳道（不参与消耗估算）':((x?Lab.proteinName(state,x):'')+(l.sampleId?'（'+l.sampleId+(x?' · '+x.status:'')+'）':'')+(l.conc!=null?' · 浓度 '+l.conc+' μg/μL':' · 浓度未知')+(l.concNote?'（'+l.concNote+'）':'')+(l.bioRep?' · 生物学重复 '+l.bioRep:'')+(l.note?' · 特殊条件：'+l.note:''));
  return `<button type="button" class="lane${l.marker?' marker':''}${l.sampleId?' has':''}" data-act="wbLane" data-id="${gi},${li}" title="点击编辑泳道 · ${esc(tip)}"><span class="lnum">${l.n}</span><span class="ltxt">${esc(t)}</span><span class="lsub">${esc(sub)}</span></button>`;
}

/* ---------- WB 步骤计时 / 倒计时（按计划条件自动生成；保存在本机 localStorage） ---------- */
let wbTimer=null,wbTimerInt=null,wbBeepCtx=null;
const timerKey=id=>'l1cam-wb-timer:'+id;
function fmtDur(ms){const sec=Math.max(0,Math.round(ms/1000)),h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60,p=n=>String(n).padStart(2,'0');return h?h+':'+p(m)+':'+p(s):p(m)+':'+p(s)}
function timerStepsFor(expId){
  const e=(expDraft&&expDraft.data&&expDraft.data.id===expId)?expDraft.data:state.experiments.find(x=>x.id===expId);
  return e?Lab.wbSteps(e,Lab.getWbTemplate(state)):[];
}
function ensureTimerSteps(t,expId,rebuild){
  const defs=timerStepsFor(expId);
  if(rebuild||!Array.isArray(t.steps)||!t.steps.length){t.steps=defs.map(s=>({key:s.key,label:s.label,min:s.min,startedAt:null,endsAt:null,done:false}));t.activeKey=null;t.alarmedKey=null;return}
  /* 合并新步骤（如新增的「做胶」）并保持计划顺序；已有的计时状态保留 */
  const old=new Map(t.steps.map(s=>[s.key,s]));
  const merged=[];
  for(const d of defs){ const o=old.get(d.key); merged.push(o||{key:d.key,label:d.label,min:d.min,startedAt:null,endsAt:null,done:false}); old.delete(d.key); }
  for(const o of old.values()) merged.push(o);
  if(merged.length!==t.steps.length||merged.some((s,i)=>s.key!==t.steps[i].key)) t.steps=merged;
}
function loadTimer(expId){
  if(wbTimer&&wbTimer.expId===expId)return wbTimer;
  let t=null;try{t=JSON.parse(localStorage.getItem(timerKey(expId))||'null')}catch{}
  if(!t||typeof t!=='object')t={expId,steps:[],activeKey:null,alarmedKey:null};
  t.expId=expId;ensureTimerSteps(t,expId,false);wbTimer=t;return t;
}
function saveTimer(){if(!wbTimer)return;try{localStorage.setItem(timerKey(wbTimer.expId),JSON.stringify(wbTimer))}catch{}}
function wbNextLabel(t,s){const i=t.steps.findIndex(x=>x.key===s.key);for(let j=i+1;j<t.steps.length;j++)if(!t.steps[j].done)return t.steps[j].label;return '后续步骤 / 记录结果'}
function wbTimerBoxHtml(d){
  const t=loadTimer(d.id),now=Date.now();
  const active=t.activeKey?t.steps.find(s=>s.key===t.activeKey&&s.startedAt&&!s.done):null;
  const overdue=active&&active.endsAt-now<=0;
  let h=`<h3>步骤计时 / 倒计时 <span class="muted small"> 按当前计划条件自动生成（可改分钟数）；到点提示下一步</span></h3><div id="wb-timer-box">`;
  if(overdue)h+=`<div class="alertbox" id="wb-timer-alert" style="background:#fff4e5"><b>⏰ 「${esc(active.label)}」已到时间！</b> 请进入下一步：<b>${esc(wbNextLabel(t,active))}</b> <span class="muted small">（已超时 <span data-cd-over="${esc(active.key)}">${esc(fmtDur(-(active.endsAt-now)))}</span>）</span></div>`;
  if(!t.steps.length)h+='<p class="muted small">当前实验条件里没有可解析的时间（做胶时间、浓缩胶/分离胶 min、转膜/封闭/一抗/二抗时间）；先在公共条件中填写时间后点「按当前条件刷新步骤时长」，或到「数据管理」完善 WB 模板。</p>';
  else{
    h+=`<p class="small muted">每一步到规定时间会发出提示音并弹出提醒（保持页面在前台或已添加到主屏；首次开始会请求通知权限）。超时后显示「+超时」。计时保存在本机，刷新页面不会丢。</p>
     <div class="tblwrap"><table><thead><tr><th>步骤</th><th>规定时间 min</th><th>状态</th><th>倒计时</th><th>操作</th></tr></thead><tbody>`;
    t.steps.forEach((s,i)=>{
      const run=s.startedAt&&!s.done,rem=run?s.endsAt-now:0;
      let st='待开始',cd='—';
      if(s.done)st='<span class="chip ok">已完成</span>';
      else if(run){st=rem>0?'<span class="chip info">进行中</span>':'<span class="chip bad">已到时间 / 超时</span>';cd=`<b class="wb-cd${rem<=0?' over':''}" data-cd="${esc(s.key)}">${esc(rem>0?fmtDur(rem):'+'+fmtDur(-rem))}</b>`;}
      h+=`<tr><td>${i+1}. ${esc(s.label)}</td><td><input type="number" step="any" data-tmin="${esc(s.key)}" value="${s.min}" style="width:80px" ${run?'disabled':''}></td><td>${st}</td><td>${cd}</td><td>
        ${s.done?`<button class="sm" data-act="wbTimerStart" data-id="${esc(s.key)}">重新开始</button>`:(run?`<button class="sm" data-act="wbTimerDone" data-id="${esc(s.key)}">完成 / 下一步</button>`:`<button class="sm primary" data-act="wbTimerStart" data-id="${esc(s.key)}">开始</button>`)}
        </td></tr>`;
    });
    h+=`</tbody></table></div><div class="row"><button class="sm" data-act="wbTimerRebuild">按当前条件刷新步骤时长</button><button class="sm" data-act="wbTimerReset">全部重置</button><span class="small muted">已完成 ${t.steps.filter(s=>s.done).length}/${t.steps.length}</span></div>`;
  }
  h+='</div>';return h;
}
function ensureBeepCtx(){try{if(!wbBeepCtx){const C=window.AudioContext||window.webkitAudioContext;if(C)wbBeepCtx=new C()}if(wbBeepCtx&&wbBeepCtx.state==='suspended')wbBeepCtx.resume()}catch{}}
function wbBeep(){try{if(!wbBeepCtx)return;for(let i=0;i<3;i++){const o=wbBeepCtx.createOscillator(),g=wbBeepCtx.createGain();o.connect(g);g.connect(wbBeepCtx.destination);o.frequency.value=880;g.gain.value=0.08;const t0=wbBeepCtx.currentTime+i*0.35;o.start(t0);o.stop(t0+0.18)}}catch{}}
function wbAlarm(s,t){
  try{wbBeep()}catch{}
  const msg='⏰ 「'+s.label+'」已到时间，请进入下一步：'+wbNextLabel(t,s);
  try{toast(msg,'error')}catch{}
  try{if(window.Notification&&Notification.permission==='granted')new Notification('L1CAM WB 步骤计时',{body:msg,tag:'wb-'+t.expId+'-'+s.key})}catch{}
  try{if($('modal').hidden)render(true)}catch{}
}
function wbTimerTick(){
  const t=wbTimer;if(!t||!t.activeKey)return;
  const s=t.steps.find(x=>x.key===t.activeKey);if(!s||!s.startedAt||s.done)return;
  const rem=s.endsAt-Date.now(),el=document.querySelector('[data-cd="'+s.key+'"]');
  if(el)el.textContent=rem>0?fmtDur(rem):'+'+fmtDur(-rem);
  const over=document.querySelector('[data-cd-over="'+s.key+'"]');
  if(over&&rem<=0)over.textContent=fmtDur(-rem);
  if(rem<=0&&t.alarmedKey!==s.key){t.alarmedKey=s.key;saveTimer();wbAlarm(s,t)}
}
function startTimerClock(){if(wbTimerInt)return;wbTimerInt=setInterval(wbTimerTick,500);wbTimerTick()}
function gelCondSummary(c){return [c.gelPct&&('胶 '+c.gelPct),(c.stackV||c.stackMin)?('浓缩 '+(c.stackV||'?')+'V '+(c.stackMin||'?')+'min'):'',(c.sepV||c.sepMin)?('分离 '+(c.sepV||'?')+'V '+(c.sepMin||'?')+'min'):'',c.transferMode,c.transferCur,c.transferTime,c.membrane].filter(Boolean).join(' · ')}
function wbGelOverrideDialog(gi){
  const d=expDraft.data,g=d.wb.gels[gi];if(!g)throw Error('胶不存在');
  const tpl=Lab.getWbTemplate(state),common=Lab.wbCommonOf(d,tpl,false),ov=g.override||{};
  openDialog('单独修改条件 · '+(g.name||('胶'+(gi+1))),`
   <p class="small muted">默认继承本次实验公共条件；只填写与公共条件<b>不同</b>的差异项，留空表示沿用公共条件。覆盖只作用于「${esc(g.name||('胶'+(gi+1)))}」，不影响其他胶与公共条件。</p>
   <div class="params">${Lab.WB_CONDS.filter(([k])=>k!=='castMin').map(([k,l])=>`<label>${esc(l)}<input data-gov="${k}" value="${esc(ov[k]||'')}" placeholder="${esc('公共：'+(common[k]||'未填'))}"></label>`).join('')}</div>`,
  async()=>{
    const next={};$('modalBody').querySelectorAll('[data-gov]').forEach(inp=>{const v=inp.value.trim();if(v)next[inp.dataset.gov]=v});
    g.override=next;markDirty();render(true);
  },'保存覆盖');
}
/* 按样本汇总泳道里可推算的实际上样质量；浓度未知的泳道计入 pending */
function wbMassSummary(d){
  const map={};
  for(const g of ((d.wb&&d.wb.gels)||[])) for(const l of (g.lanes||[])){
    if(l.marker||!l.sampleId||(l.loadVolume==null&&l.loadMass==null&&l.targetMass==null)) continue;
    const m=map[l.sampleId]=map[l.sampleId]||{mass:0,any:false,pending:false,dev:false};
    if(l.loadMass!=null){ m.mass=Lab.r3(m.mass+l.loadMass); m.any=true; }
    if((l.loadVolume!=null||l.targetMass!=null)&&l.loadMass==null) m.pending=true;
    if(l.targetMass!=null&&l.loadMass!=null&&Math.abs(l.loadMass-l.targetMass)>Math.max(0.5,Math.abs(l.targetMass)*0.1)) m.dev=true;
  }
  return map;
}
function wbBoardHtml(d){
  const w=d.wb||(d.wb={gels:[],params:{},actual:{},common:{}}),tpl=Lab.getWbTemplate(state);
  let h='<h3>WB 泳道设计（可视化）</h3><p class="muted small">点击泳道设置 样本 / 实际上样体积 / 目标上样量 / 最终浓度 / 变性条件；<b>实际上样质量只在浓度已知时按「最终浓度×体积」自动计算</b>，浓度未知时显示「待确认」——目标上样量是计划值，不会被当成实测质量。设计阶段不扣库存，状态改为「执行中」后点「确认实际消耗」才写入库存流水。</p>';
  const gels=w.gels||[];
  if(!gels.length)h+='<div class="empty">还没有胶。点击下方按钮添加一块胶（默认 10 孔，Marker 在第 1 泳道）。</div>';
  gels.forEach((g,gi)=>{
    const ov=g.override||{},ovN=Object.keys(ov).filter(k=>ov[k]!==''&&ov[k]!=null).length;
    const eff=Lab.wbGelConds(d,gi,tpl,false);
    h+=`<div class="gel"><div class="gelhead"><b>${esc(g.name||('胶'+(gi+1)))}</b><span class="chip ${ovN?'warn':'ok'}">${ovN?('单独修改 '+ovN+' 项'):'使用公共条件'}</span><span class="muted small">${(g.lanes||[]).length} 孔</span>
      <button class="sm" data-act="wbGelOverride" data-id="${gi}">单独修改条件</button>${ovN?`<button class="sm" data-act="wbGelReset" data-id="${gi}">恢复使用公共条件</button>`:''}
      <button class="sm" data-act="wbAddLane" data-id="${gi}">＋泳道</button><button class="sm" data-act="wbDelGel" data-id="${gi}">删除胶</button></div>
      <div class="small muted" style="margin:2px 0 4px">生效条件：${esc(gelCondSummary(eff)||'—')}</div>
      <div class="lanes">${(g.lanes||[]).map((l,li)=>laneHtml(l,gi,li)).join('')}</div></div>`;
  });
  h+='<div class="row"><button data-act="wbAddGel" data-id="10">＋ 添加胶（10 孔）</button><button data-act="wbAddGel" data-id="15">＋ 添加胶（15 孔）</button></div>';
  /* 本次实验公共条件（计划值）：所有胶默认继承 */
  h+=`<h3>本次实验公共条件（计划值）<span class="muted small"> 所有胶默认继承；新建实验已自动载入个人模板</span></h3>
   <div class="row"><button class="sm" data-act="wbLoadTemplate">载入个人常规模板（计划）</button><button class="sm" data-act="wbSaveTemplate">把当前公共条件保存为个人模板</button><span class="small muted">修改个人模板不会改变任何历史实验</span></div>
   <div class="params" style="margin-top:6px">${Lab.WB_CONDS.map(([k,l])=>`<label>${esc(l)}<input data-wbc="${k}" value="${esc((w.common||{})[k]||'')}" placeholder="${esc('模板：'+(tpl[k]||''))}"></label>`).join('')}</div>`;
  const legs=Object.keys(w.legacyParams||{});
  if(legs.length)h+=`<details style="margin-top:6px"><summary class="small">旧版参数（升级保留，只读）</summary><div class="kv small">${legs.map(k=>`<div><b>${esc(k)}</b>${esc(String(w.legacyParams[k]||'—'))}</div>`).join('')}</div></details>`;
  /* 实际执行：V0.4 改为「阶段级确认」——七个阶段逐个标记（未执行/已执行/部分确认/参数未知/暂停/终止），
     实际值只在对应阶段确认后填写；未确认阶段不把计划/模板当实际事实。 */
  const wst=Lab.wbActualStatus(d);
  h+=`<h3>实际执行条件（阶段级确认） <span class="chip ${wst.level==='complete'?'ok':wst.level==='none'?'warn':'warn'}">${esc(wst.label)}</span></h3>
   <p class="small muted">计划 / 模板只是计划值，<b>确认前不会当作实际事实</b>。按阶段逐个标记执行状态：<b>未执行</b>=没做；<b>已执行</b>=按计划做了；<b>部分确认</b>=做了但部分参数没记；<b>参数未知</b>=做了但参数未知；<b>暂停/终止</b>=该阶段中断。只有「已执行 / 部分 / 未知」的阶段才填写实际值。</p>
   <div class="stages">`;
  for(const st of Lab.WB_STAGES){
    const info=Lab.wbStageInfo(d,st.key);
    const stateChipCls=info.state==='confirmed'?'ok':info.state==='unconfirmed'?'':info.state==='terminated'?'bad':info.state==='paused'?'warn':'warn';
    const open=(info.state!=='unconfirmed');
    h+=`<details class="stage"${open?' open':''}>
      <summary><b>${esc(st.label)}</b> <span class="chip ${stateChipCls}">${esc(Lab.stageStateLabel(info.state))}</span><span class="muted small"> 计划：${st.conds.map(k=>esc((w.common||{})[k]||'—')).join(' · ')}</span></summary>
      <div class="row" style="margin:6px 0">
        <select data-stage-state="${st.key}">${['unconfirmed','confirmed','partial','unknown','paused','terminated'].map(v=>`<option value="${v}"${info.state===v?' selected':''}>${esc(Lab.stageStateLabel(v))}</option>`).join('')}</select>
        ${['partial','unknown'].includes(info.state)?`<span class="muted small">参数未知项（逗号分隔键，如 stackV,stackMin）</span><input data-stage-unknown="${st.key}" value="${esc((info.unknownParams||[]).join(','))}" placeholder="留空=全部参数都未知" style="width:200px">`:''}
      </div>
      <div class="params">${st.conds.map(k=>{const av=String((w.actual||{})[k]||''),changed=av!==''&&av!==String((w.common||{})[k]||'');const lb=(Lab.WB_CONDS.find(x=>x[0]===k)||[k,k])[1];return `<label>${esc(lb)}${changed?' <span class="chip warn">已改</span>':(!av?' <span class="chip info">未填</span>':'')}<input data-wba="${k}" value="${esc(av)}" placeholder="${esc('计划：'+((w.common||{})[k]||'未填'))}" ${info.state==='unconfirmed'?'disabled':''}></label>`}).join('')}</div>
    </details>`;
  }
  h+=`</div>`;
  {
    const dev=Lab.wbDeviations(d),chg=dev.filter(x=>x.changed).length,unf=dev.filter(x=>x.unfilled).length;
    if(dev.length) h+=`<details style="margin-top:6px"${(wst.level!=='complete'&&wst.level!=='none')?' open':''}><summary>计划 vs 实际 对照（偏差 ${chg} 项${unf?' · 实际未填 '+unf+' 项':''}${wst.level==='none'?' · 实际未确认，仅列计划值':''}）</summary><div class="tblwrap"><table><thead><tr><th>条件</th><th>计划值</th><th>实际值</th><th>状态</th></tr></thead><tbody>${dev.map(x=>`<tr><td>${esc(x.label)}</td><td>${esc(x.plan||'—')}</td><td>${wst.level==='none'?'<span class="muted">（未确认）</span>':(x.actual?esc(x.actual):'<span class="qty-unknown">未填</span>')}</td><td>${wst.level==='none'?'—':(x.changed?'<span class="chip warn">已改</span>':(x.actual?'<span class="chip ok">一致</span>':'<span class="chip info">未填</span>'))}</td></tr>`).join('')}</tbody></table></div><div class="small muted">计划值不会被实际修改覆盖；实际为空表示该项未执行或未记录，不按计划值补齐。</div></details>`;
  }
  h+=wbTimerBoxHtml(d);
  const est=Lab.wbEstimate(d),ms=wbMassSummary(d),cov=Lab.expCoverage(d,state);
  h+='<h3>预计消耗、上样质量核对与实际扣库存</h3>';
  if(!est.length)h+='<div class="empty">尚未在泳道中填写「样本 + 上样体积」，无法估算消耗。</div>';
  else{
    h+='<div class="tblwrap"><table><thead><tr><th>样本</th><th>预计上样体积</th><th>实际上样质量（最终浓度×体积）</th><th>当前库存</th><th>已关联历史消耗 / 可扣减</th></tr></thead><tbody>'+est.map(it=>{
      const x=state.samples.find(s=>s.id===it.sampleId),m=ms[it.sampleId],c=cov[it.sampleId];
      const nm=x&&Lab.PROTEIN_TYPES.includes(x.type)?Lab.proteinName(state,x):it.sampleId;
      const massTxt=!m||(!m.any&&!m.pending)?'—':((m.any?m.mass+' μg':'')+(m.pending?(m.any?' + ':'')+'<span class="warn">待确认（浓度未知）</span>':'')+(m.dev?' <span class="chip warn">与目标相差&gt;10%</span>':''));
      const coverTxt=c?(c.whole?'<span class="chip ok">已关联整管消耗（不按体积）</span>':'<span class="chip ok">已关联历史消耗 '+c.volume+' μL</span>'):'';
      let okTxt;
      if(!x)okTxt='<span class="chip bad">样本不存在</span>';
      else if(c&&(c.whole||c.volume+1e-9>=it.volume))okTxt=coverTxt;
      else if(x.status!=='实存')okTxt=(coverTxt?coverTxt+'<br>':'')+'<span class="chip bad">'+esc(x.status)+'：确认时需勾选导入其历史消耗记录</span>';
      else if(x.volume!=null&&x.volume+1e-9>=it.volume-(c?.volume||0))okTxt=(coverTxt?coverTxt+'<br>':'')+'<span class="chip ok">可扣（余 '+Lab.r3(x.volume-it.volume+(c?.volume||0))+' μL）</span>';
      else okTxt=(coverTxt?coverTxt+'<br>':'')+'<span class="chip bad">'+(x.volume==null?'可登记取用量，余量待核':'余量不足')+'</span>';
      return `<tr><td>${sampleLink(it.sampleId)}${nm!==it.sampleId?'<div class="small muted">'+esc(nm)+'</div>':''}</td><td>${it.volume} μL</td><td>${massTxt}</td><td>${x?esc(qtyText(x))+' · '+esc(volText(x))+' · 状态 '+esc(x.status)+' · 浓度 '+(x.concentration==null?'<span class="qty-unknown">未知</span>':x.concentration+' '+(x.concentrationUnit||'')):'<span class="warn">样本不存在</span>'}</td><td>${okTxt||'—'}</td></tr>`;
    }).join('')+'</tbody></table></div>';
    h+='<p class="small muted">扣库存只按「实际上样体积」扣减，不改变容器数量；样本浓度未知时不会计算实际上样质量。先出库后建 WB 时，可在确认弹窗导入历史「待关联消耗记录」，系统只扣未被覆盖的部分，不重复扣减。</p>';
    h+='<button id="assignLane">按泳道关联历史消耗</button>';
    const links=d.consumeLinks||[];
    if(links.length){
      h+='<div class="tblwrap" style="margin-top:6px"><table><thead><tr><th>已关联的历史消耗记录</th><th>样本</th><th>分配量</th><th>说明</th><th></th></tr></thead><tbody>'+links.map(l=>{const op=state.operations.find(o=>o.id===l.opId);return `<tr><td class="small">${esc(l.opId)}${op?' · '+esc(fmtTime(op.time))+' · '+esc(op.reason||''):''}</td><td>${sampleLink(l.sampleId)}</td><td>${l.whole?'整管核销（不按体积）':l.volume+' μL'}</td><td class="small">${esc(l.note||'')}</td><td><button class="sm" data-act="wbUnlinkConsume" data-id="${esc(l.opId)}">取消关联</button></td></tr>`}).join('')+'</tbody></table></div>';
      h+='<p class="small muted">取消实验关联 ≠ 撤销实际消耗：只解除与本实验的关联，库存流水与扣减保持不变；错误通过纠正流水处理。</p>';
    }
    h+=`<div class="row"><button class="primary" data-act="wbConfirmConsume">登记实际消耗（可关联历史流水）</button><span class="muted small">已确认/已关联批次：${(d.consumedOpIds||[]).length?(d.consumedOpIds||[]).map(esc).join('、'):'无'}</span></div>`;
  }
  return h;
}
function tableHtml(head,rows,emptyMsg){
  if(!rows.length)return '<div class="empty">'+(emptyMsg||'无数据')+'</div>';
  return '<div class="tblwrap"><table><thead><tr>'+head.map(h=>`<th>${h}</th>`).join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')+'</tbody></table></div>';
}
function qpBoardHtml(d){
  const q=Lab.qpcr(d,state.settings);
  let h=QpcrPlate.html(d,state)+`<div class="row">
    <button class="sm" data-act="qpCsv" data-id="raw">导出 原始Ct表.csv</button><button class="sm" data-act="qpCsv" data-id="qc">导出 质量控制表.csv</button>
    <button class="sm" data-act="qpCsv" data-id="results">导出 ΔCt/相对表达.csv</button><button class="sm" data-act="qpCsv" data-id="bio">导出 生物学样本汇总.csv</button></div>
    <p class="muted small">相对表达按 2^-ΔΔCt 计算，假设扩增效率约 100%。</p>`;
  h+=`<h3>质量控制提示 <span class="muted small">（阈值：技术复孔 SD ≤ ${state.settings.techSdLimit}；NTC/No-RT Ct ≥ ${state.settings.ntcCtLimit}；可在「数据管理」调整）</span></h3>`;
  if(!q.warnings.length)h+='<p class="muted small">暂无质控提示（仍需人工核查熔解曲线、扩增效率与生物学重复）。</p>';
  else h+='<div class="alertbox"><ul>'+q.warnings.map(w=>`<li class="${w.level==='info'?'info':'warn'}">${esc(w.msg)}</li>`).join('')+'</ul></div>';
  h+='<h4>技术复孔汇总（Ct 均值 / SD）</h4>'+tableHtml(['样本','靶标','生物学样本','技术孔数','孔位','均值 Ct','SD','状态 / 提示'],q.rows.map(r=>[esc(r.sample),esc(r.gene),esc(r.bioRep||'—'),r.n,esc(r.wells.join(' ')),r.mean,r.sd,r.flags.length?'<span class="warn">'+esc(r.flags.join('；'))+'</span>':'—']),'暂无有效孔位数据');
  h+='<h4>相对表达结果（探索性 2^-ΔΔCt）<span class="muted small"> 内参：'+esc(d.reference||'未设')+' · 校准样本：'+esc(d.control||'未设')+'（对照值 = 校准样本全部生物学重复的平均 ΔCt） · 方法：2^-ΔΔCt（效率按 100% 假设）</span></h4>'+tableHtml(['样本','靶标','生物学样本','技术孔数 n','ΔCt','ΔΔCt','Fold (2^-ΔΔCt)','提示'],q.results.map(r=>[esc(r.sample),esc(r.gene),esc(r.bioRep||'—'),r.n,r.deltaCt,r.deltaDeltaCt==null?'—':r.deltaDeltaCt,r.fold==null?'—':r.fold,r.flags.length?'<span class="warn">'+esc(r.flags.join('；'))+'</span>':'—']),'尚无可计算结果（需设置内参并导入有效 Ct）');
  if(q.results.length&&!q.results.some(r=>r.fold!==null))h+='<p class="small muted">未设置校准样本，或校准样本缺少同一生物学样本编号下的「内参 + 靶标」数据，仅输出 ΔCt。</p>';
  h+='<h4>生物学样本分组（描述性汇总，不做显著性检验）</h4>'+tableHtml(['样本','靶标','各生物学样本 Fold','独立生物学样本数','平均 Fold','SD（跨样本）','说明'],q.bio.map(b=>[esc(b.sample),esc(b.gene),esc(b.groups.map(g=>(g.bioRep||'-')+':'+g.fold).join(' ')),b.nBio,b.meanFold,b.sdFold==null?'—':b.sdFold,b.note?'<span class="warn">'+esc(b.note)+'</span>':'—']),'暂无 Fold 结果可分组');
  return h;
}
function laneDialog(gi,li){
  const d=expDraft.data,g=d.wb.gels[gi],l=g.lanes[li];
  /* WB 上样只接受蛋白类样本（蛋白 / 待上样蛋白）；RNA、cDNA、冻存细胞、活细胞等不能直接上样。
     兼容：若旧泳道曾引用非蛋白样本，仍把该样本保留在列表里（标红提示），避免打开旧记录时被悄悄清空 */
  const all=state.samples.filter(x=>x.status!=='作废');
  const proAll=all.filter(x=>Lab.PROTEIN_TYPES.includes(x.type)).sort((a,b)=>(a.status==='实存'?0:1)-(b.status==='实存'?0:1));
  let samples=proAll;
  const legacyNonPro=!!(l.sampleId&&!proAll.some(x=>x.id===l.sampleId)&&all.some(x=>x.id===l.sampleId));
  if(legacyNonPro){ const old=all.find(x=>x.id===l.sampleId); samples=proAll.concat([{...old,__legacyNonPro:true}]); }
  const src=all.find(x=>x.id===l.sampleId);
  const srcNonPro=!!(src&&!Lab.PROTEIN_TYPES.includes(src.type));
  const preConc=l.conc!=null?l.conc:(src&&src.concentration!=null?src.concentration:'');
  const preNote=l.concNote||((l.conc==null&&src&&src.concentration!=null)?'样本记录浓度':'');
  const disp=x=>Lab.PROTEIN_TYPES.includes(x.type)?Lab.proteinName(state,x):(x.id+' · '+x.type+'（非蛋白，历史记录）');
  const opts='<option value="">（无样本）</option>'+(samples.length?samples.map(x=>`<option value="${esc(x.id)}"${l.sampleId===x.id?' selected':''}>${esc(disp(x))} · ${esc(x.status)}${x.volume==null?' · 体积未知':' · '+x.volume+' μL'} · 浓度 ${x.concentration==null?'未知':x.concentration+' '+(x.concentrationUnit||'')}</option>`).join(''):'');
  openDialog('编辑泳道 · '+g.name+' #'+l.n,`
   ${proAll.length?'':'<p class="small warn">库存里还没有「蛋白 / 待上样蛋白」样本，无法选择上样样本。请先到「样本库存 → 新增样本」录入蛋白样本（或对 RNA / 细胞登记「提蛋白 / 加 Loading」转化）。</p>'}
   ${srcNonPro?`<p class="small warn">当前泳道引用的是「${esc(src.type)}」样本 ${esc(src.id)}，不是蛋白样本，不能用于 WB 上样；请改选蛋白样本（保存时会拦截）。</p>`:''}
   <div class="params">
    <label>泳道标记<input id="ln-label" value="${esc(l.label||'')}" placeholder="如 Marker / 空"></label>
    <label>上样样本（仅蛋白 / 待上样蛋白；含已耗尽历史样本）<select id="ln-sample">${opts}</select></label>
    <label>实际上样体积 μL<input id="ln-vol" type="number" step="any" value="${l.loadVolume==null?'':l.loadVolume}" placeholder="如 10"></label>
    <label>目标上样量 μg（计划）<input id="ln-target" type="number" step="any" value="${l.targetMass==null?'':l.targetMass}" placeholder="如 20，仅计划值"></label>
    <label>检测/样本浓度 μg/μL（最终上样液）<input id="ln-conc" type="number" step="any" value="${preConc===''?'':preConc}" placeholder="未知请留空"></label>
    <label>BCA / 浓度来源<input id="ln-concnote" value="${esc(preNote)}" placeholder="如 BCA 20261222 / 记录编号"></label>
    <label>变性温度 ℃<input id="ln-temp" type="number" step="any" value="${l.denatureTemp==null?'':l.denatureTemp}"></label>
    <label>变性时间 min<input id="ln-time" type="number" step="any" value="${l.denatureTime==null?'':l.denatureTime}"></label>
    <label>实验组别<input id="ln-group" value="${esc(l.group||'')}"></label>
    <label>技术重复<input id="ln-tech" value="${esc(l.techRep==null?'':l.techRep)}"></label>
    <label>生物学重复<input id="ln-bio" value="${esc(l.bioRep==null?'':l.bioRep)}"></label>
    <label>泳道特殊条件 / 备注<input id="ln-note" value="${esc(l.note||'')}" placeholder="如：单独 15 min 转膜 / 上样 15 μL"></label></div>
   <div class="card" style="margin:8px 0;padding:8px 10px"><span class="small muted">实际上样质量（自动，不可手填；只由 最终浓度×体积 推算）</span><div id="ln-massout" class="small" style="margin-top:2px"></div></div>
   <p class="small muted" id="ln-hint" style="margin-top:8px"></p>
   <label class="inline" style="margin-top:8px"><input type="checkbox" id="ln-marker" ${l.marker?'checked':''}> Marker 泳道（不参与消耗估算与质量计算）</label>`,
  async()=>{
    const upd={label:$('ln-label').value.trim(),sampleId:$('ln-sample').value,loadVolume:numOrNull($('ln-vol').value),targetMass:numOrNull($('ln-target').value),conc:numOrNull($('ln-conc').value),concNote:$('ln-concnote').value.trim(),
      denatureTemp:numOrNull($('ln-temp').value),denatureTime:numOrNull($('ln-time').value),group:$('ln-group').value.trim(),techRep:$('ln-tech').value.trim(),bioRep:$('ln-bio').value.trim(),note:$('ln-note').value.trim(),marker:$('ln-marker').checked};
    if(upd.marker)upd.sampleId='';
    if(upd.sampleId){
      const sel=state.samples.find(x=>x.id===upd.sampleId);
      if(sel&&!Lab.PROTEIN_TYPES.includes(sel.type))
        throw Error('WB 泳道上样样本必须是「蛋白」或「待上样蛋白」：「'+sel.id+'」是 '+sel.type+'，不能用于 WB 上样。RNA / cDNA / 细胞请先走对应的提蛋白、逆转录或加 Loading 流程。');
    }
    Object.assign(l,upd);delete l.loadMass;Lab.wbNormalizeLane(l);markDirty();render(true);
  });
  const info=()=>{
    const sid=$('ln-sample').value,s=state.samples.find(x=>x.id===sid),lv=numOrNull($('ln-vol').value),cc=numOrNull($('ln-conc').value),tm=numOrNull($('ln-target').value);
    const mk=$('ln-marker').checked;
    const out=$('ln-massout'),hint=$('ln-hint');if(!out)return;
    if(mk){out.innerHTML='—（Marker）';}
    else if(cc!=null&&lv!=null)out.innerHTML='<b>'+Lab.r3(cc*lv)+' μg</b>（= 浓度 '+cc+' × 体积 '+lv+'）';
    else if(lv!=null||tm!=null)out.innerHTML='<span class="warn">待确认</span>（浓度未知，不能由体积换算实际上样质量）';
    else out.innerHTML='—';
    if(hint){
      let t='';
      if(s&&!Lab.PROTEIN_TYPES.includes(s.type))t+='<span class="warn">该样本类型为「'+esc(s.type)+'」，不是蛋白样本，不能用于 WB 上样；请改选「蛋白 / 待上样蛋白」样本（保存时会拦截）。</span> ';
      else if(s&&s.status!=='实存')t+='<span class="warn">样本状态「'+esc(s.status)+'」：仅作历史补录引用，不能新增实际消耗；确认 WB 消耗时需导入并关联其历史消耗记录。</span> ';
      if(!s) t+='样本记录：未选择。';
      else t+='样本记录最终浓度：'+(s.concentration!=null?'<b>'+s.concentration+' '+(s.concentrationUnit||'')+'</b>':'<span class="qty-unknown">未知</span>')+(s.attrs&&s.attrs.denatTemp?' · 变性温度 '+esc(s.attrs.denatTemp):'')+(s.attrs&&s.attrs.loading?' · Loading '+esc(s.attrs.loading):'')+'。';
      t+=' 目标上样量只是计划；实际上样质量仅在浓度已知时自动计算。'+(cc!=null&&s&&s.concentration==null?' 本次填写的浓度只记录在该泳道，如需写回样本库存请到样本详情「编辑属性」。':'');
      hint.innerHTML=t;
    }
  };
  ['ln-vol','ln-conc','ln-target'].forEach(id=>{if($(id))$(id).oninput=info});
  $('ln-sample').onchange=()=>{const s=state.samples.find(x=>x.id===$('ln-sample').value);if(s&&s.concentration!=null&&!$('ln-conc').value){$('ln-conc').value=s.concentration;if(!$('ln-concnote').value)$('ln-concnote').value=s.attrs&&s.attrs.bcaConc!=null?('BCA 原始 '+s.attrs.bcaConc+'，折算最终浓度'):'样本最终浓度'}info()};
  $('ln-marker').onchange=info;
  info();
}
async function saveExp(){
  const d=expDraft;if(!d)return;
  const chk=Lab.expCheck(d.data);
  if(chk.errors.length)throw Error('实验记录校验未通过：'+chk.errors.join('；'));
  const now=new Date().toISOString();
  await commit('保存实验 '+d.id,s=>{
    const e=s.experiments.find(x=>x.id===d.id);if(!e)throw Error('实验不存在');
    const prevStatus=e.status,draft=Lab.clone(d.data);
    draft.consumedOpIds=e.consumedOpIds||[];draft.consumeLinks=Lab.clone(e.consumeLinks||[]);
    if(draft.type==='qPCR')draft.analysisMeta={method:'2^-ΔΔCt',efficiency:'假设≈100%',reference:draft.reference||'',control:draft.control||'',computedAt:now};
    for(const l of draft.consumeLinks.filter(x=>x.gelId&&x.laneId)){
      const gel=draft.wb.gels.find(g=>g.id===l.gelId);
      const lane=gel?.lanes.find((v,i)=>String(v.n??i+1)===String(l.laneId));
      if(!lane||lane.marker||lane.sampleId!==l.sampleId)throw Error('泳道与已关联消耗不符，请先取消对应关联');
    }
    Object.assign(e,draft);e.updatedAt=now;
    if(prevStatus!==e.status)e.log.push({time:now,from:prevStatus,to:e.status});
    return s;
  });
  const saved=state.experiments.find(x=>x.id===d.id);
  if(Store.mode==='idb')Store.metaPut(draftKey(d.id),null).catch(()=>toast('实验已保存，本机旧草稿未清除','error'));
  expDraft={id:d.id,data:Lab.clone(saved),dirty:false};
  render(true);
}
function assignLane(d){
  if(expDraft.dirty||Lab.PLAN_STATUSES.includes(d.status))throw Error('请先保存实验并确认已进入执行阶段');
  const pairs=[];
  d.wb.gels.forEach((g,gi)=>g.lanes.forEach((l,li)=>{
    if(!l.sampleId||l.marker)return;
    for(const o of state.operations){
      if(o.kind!=='消耗'||o.items?.length||o.sourceId!==l.sampleId||(o.exp&&o.exp!==d.id))continue;
      const vol=Lab.consumeOpVolume(o),left=Lab.r3(vol-Lab.allocatedVolume(state,o.id));
      if(vol?left<=0:o.allocations?.length)continue;
      pairs.push({gi,li,o,whole:!vol,label:(g.name||g.id)+' · 泳道 '+l.n+' · '+l.sampleId+' · '+o.id+' · '+(vol?'可分配 '+left+' μL':'整管')});
    }
  }));
  if(!pairs.length)throw Error('没有与当前泳道样本匹配的可分配历史流水');
  openDialog('关联已扣库存的流水','<label class="blk">胶、泳道与流水<select id="lanePair">'+pairs.map((p,i)=>'<option value="'+i+'">'+esc(p.label)+'</option>').join('')+'</select></label><label class="blk">分配体积 μL（整管留空）<input id="laneVol" type="number" step="any"></label><select id="laneUse"><option value="loaded">上样</option><option value="discarded">丢弃（不抵上样量）</option><option value="exhausted">上样用尽</option></select>',async()=>{
    const p=pairs[Number($('lanePair').value)],disposition=$('laneUse').value;
    const args={expId:d.id,opId:p.o.id,gelIndex:p.gi,laneIndex:p.li,volume:Number($('laneVol').value),disposition,note:p.label.split(' · ').slice(0,2).join(' · ')+' · '+$('laneUse').selectedOptions[0].textContent};
    await commit('泳道关联 '+p.o.id,s=>Lab.linkConsumeToLane(s,args));expDraft=null;render(true);
  },'确认关联，不再扣库存');
}
function confirmWbConsume(){
  const d=expDraft;if(!d)return;
  if(d.dirty)throw Error('请先保存实验，再登记实际消耗。本机草稿不会扣库存');
  const e=d.data,est=Lab.wbEstimate(e),cov=Lab.expCoverage(e,state);
  if(Lab.PLAN_STATUSES.includes(e.status))throw Error('当前状态为「'+e.status+'」：请先把实验状态改为「执行中」或之后并保存，再确认实际消耗（计划阶段不扣库存）');
  if(!est.length)return toast('泳道中还没有填写「样本 + 上样体积」','error');
  const rows=est.map(it=>{
    const x=state.samples.find(s=>s.id===it.sampleId),c=cov[it.sampleId];
    const covered=c?(c.whole?it.volume:Math.min(it.volume,c.volume)):0;
    const need=Lab.r3(Math.max(0,it.volume-covered));
    const exhaustedOut=!x||x.status!=='实存';
    const un=Lab.unlinkedConsumes(state,{sampleId:it.sampleId});
    const nm=x?esc(Lab.PROTEIN_TYPES.includes(x.type)?Lab.proteinName(state,x):it.sampleId):esc(it.sampleId);
    const opRows=un.length?un.map(o=>{
      const whole=!(o.volume>0);
      const def=whole?0:Math.min(o.remaining!=null?o.remaining:o.volume,need||it.volume);
      return `<label class="inline" style="display:flex;gap:6px;margin:2px 0;align-items:center"><input type="checkbox" data-imp-op="${esc(o.opId)}" data-imp-sample="${esc(it.sampleId)}" ${whole?'data-imp-whole="1"':'data-imp-max="'+(o.remaining!=null?o.remaining:o.volume)+'"'}>
       <span class="small">${esc(fmtTime(o.time))} · ${esc(o.reason||'消耗')} · ${whole?('整管 ×'+o.qty+'（不按体积；关联后覆盖该样本本次全部上样）'):('实际消耗 '+o.volume+' μL，未分配 '+(o.remaining!=null?o.remaining:o.volume)+' μL')}${whole?'':' <input type="number" step="any" data-imp-vol="'+esc(o.opId)+'" value="'+def+'" style="width:72px"> μL'}</span></label>`;
    }).join(''):'<span class="small muted">无该样本的历史待关联消耗记录</span>';
    return `<div class="card" style="margin:8px 0;padding:8px 10px" data-need-card="${esc(it.sampleId)}">
      <div><b>${nm}</b> <span class="small muted">(${esc(it.sampleId)} · ${esc(x?x.status:'样本不存在')}${x&&x.volume!=null?' · 当前 '+x.volume+' μL':(x?' · 体积未知':'')})</span></div>
      <div class="small" style="margin:2px 0">预计上样 <b>${it.volume} μL</b>${c?(' · 已关联历史消耗 '+(c.whole?'整管核销':c.volume+' μL')):''} · <span data-need-txt="${esc(it.sampleId)}">还需新扣减 <b>${need}</b> μL</span></div>
      ${un.length?`<details ${un.length<=3?'open':''}><summary class="small">导入该样本的历史待关联消耗记录（${un.length} 条，含已耗尽样本）</summary>${opRows}</details>`:''}
      <div data-newrow="${esc(it.sampleId)}" ${need>0&&!exhaustedOut?'':'hidden'} style="margin-top:4px">${exhaustedOut?`<span class="warn small" data-need-warn="${esc(it.sampleId)}">样本状态「${esc(x?x.status:'不存在')}」：不能新增消耗；需勾选导入历史消耗记录覆盖剩余 ${need} μL</span>`:`<label class="inline">本次实际取用 μL <input type="number" step="any" data-vol="${esc(it.sampleId)}" value="${need}" style="width:90px"></label>${x.volume==null?`<label class="blk">余量未知，请选择<select data-use="${esc(it.sampleId)}"><option value="">请选择实际情况</option><option value="partial">部分取用，剩余体积待核</option>${x.qty===1?'<option value="whole">最后一管已用完，标记耗尽</option>':''}<option value="skip">本次暂不登记</option></select></label>`:""}`}</div>
    </div>`;
  }).join('');
  openDialog('确认实际消耗 · '+e.id,`
   <p class="small muted">先出库后建 WB：可在每个样本下勾选历史「待关联消耗记录」导入并分配；系统只扣「尚未被历史消耗覆盖」的部分，<b>不会重复扣减</b>。样本已耗尽时只能用历史消耗记录关联。重复确认不会重复扣减；若某样本因此取走最后一管，管内剩余体积视为随管核销并记入流水。</p>
   ${rows}
   <label class="blk"><span>本次新扣减原因 / 说明</span><input id="wb-c-reason" value="WB 实际上样消耗"></label>`,
  async()=>{
    const mb=$('modalBody');
    const linkOps=[];
    mb.querySelectorAll('[data-imp-op]').forEach(cb=>{
      if(!cb.checked)return;
      const opId=cb.dataset.impOp,sampleId=cb.dataset.impSample,whole=cb.dataset.impWhole==='1';
      let vol=0;
      if(!whole){
        const inp=mb.querySelector('[data-imp-vol="'+cesc(opId)+'"]');vol=Number(inp&&inp.value)||0;
        if(vol<=0)throw Error('请填写 '+sampleId+' 的历史消耗导入分配体积');
        const mx=Number(cb.dataset.impMax)||0;if(mx&&vol>mx+1e-9)throw Error(sampleId+' 的导入分配体积 '+vol+' μL 超过该消耗记录尚未分配的量 '+mx+' μL');
      }
      linkOps.push({opId,sampleId,whole,volume:vol});
    });
    const items=[];
    for(const it of est){
      const c=cov[it.sampleId];
      let covered=c?(c.whole?it.volume:Math.min(it.volume,c.volume)):0;
      for(const l of linkOps.filter(x=>x.sampleId===it.sampleId))covered=Lab.r3(covered+(l.whole?it.volume:l.volume));
      const need=Lab.r3(Math.max(0,it.volume-Math.min(it.volume,covered)));
      if(need<=0)continue;
      const inp=mb.querySelector('[data-vol="'+cesc(it.sampleId)+'"]');
      const v=inp?(Number(inp.value)||0):0;
      if(!Number.isFinite(v)||v>need+0.000001)throw Error("新扣减量超过未覆盖体积 "+need+" μL");
      const choice=mb.querySelector('[data-use="'+cesc(it.sampleId)+'"]');
      const mode=choice?choice.value:'measured';
      if(!mode)throw Error(it.sampleId+' 请先选择实际取用情况');
      if(mode==='skip')continue;
      if(v>0)items.push({sampleId:it.sampleId,volume:v,mode});
      else{
        const x=state.samples.find(s=>s.id===it.sampleId);
        throw Error('样本 '+(x?x.id:it.sampleId)+' 仍有 '+need+' μL 未被历史消耗覆盖'+(x&&x.status!=='实存'?'（状态「'+x.status+'」，不能新增消耗；请勾选导入其历史消耗记录）':'，请填写本次新扣减体积'));
      }
    }
    if(!linkOps.length&&!items.length)throw Error('没有新增消耗：已覆盖或暂不登记，未扣库存');

    const opId='consume:'+e.id+':'+crypto.randomUUID();
    const reason=$('wb-c-reason').value.trim()||('实验消耗 '+e.id);
    await commit('确认 WB 实际消耗 '+e.id,s=>{
      let ns=s;
      for(const l of linkOps)ns=Lab.linkConsumeToExp(ns,{expId:e.id,opId:l.opId,links:l.whole?[]:[{volume:l.volume,note:'WB 上样分配'}]});
      if(items.length)ns=Lab.consumeForExperiment(ns,{opId,expId:e.id,items,reason});
      const ee=ns.experiments.find(x=>x.id===e.id);
      const draft=Lab.clone(d.data);draft.consumedOpIds=ee.consumedOpIds;draft.consumeLinks=Lab.clone(ee.consumeLinks||[]);
      Object.assign(ee,draft);ee.updatedAt=new Date().toISOString();
      return ns;
    });
    const saved=state.experiments.find(x=>x.id===e.id);
    expDraft={id:e.id,data:Lab.clone(saved),dirty:false};
    render(true);
  },'确认');
  const mb=$('modalBody');
  const recalc=ev=>{
    for(const it of est){
      const c=cov[it.sampleId];
      let covered=c?(c.whole?it.volume:Math.min(it.volume,c.volume)):0;
      mb.querySelectorAll('[data-imp-op]').forEach(cb=>{
        if(!cb.checked||cb.dataset.impSample!==it.sampleId)return;
        if(cb.dataset.impWhole==='1'){covered=Lab.r3(covered+it.volume);return}
        const inp=mb.querySelector('[data-imp-vol="'+cesc(cb.dataset.impOp)+'"]');const v=Number(inp&&inp.value)||0,mx=Number(cb.dataset.impMax)||0;
        covered=Lab.r3(covered+Math.min(v,mx||v));
      });
      const need=Lab.r3(Math.max(0,it.volume-Math.min(it.volume,covered)));
      const txt=mb.querySelector('[data-need-txt="'+cesc(it.sampleId)+'"]');if(txt)txt.innerHTML='还需新扣减 <b>'+need+'</b> μL';
      const row=mb.querySelector('[data-newrow="'+cesc(it.sampleId)+'"]');if(row)row.hidden=need<=0;
      const warn=mb.querySelector('[data-need-warn="'+cesc(it.sampleId)+'"]');
      if(warn)warn.textContent='样本状态「'+((state.samples.find(s=>s.id===it.sampleId)||{}).status||'不存在')+'」：不能新增消耗；需勾选导入历史消耗记录覆盖剩余 '+need+' μL';
      const vol=mb.querySelector('[data-vol="'+cesc(it.sampleId)+'"]');
      if(vol&&(!ev||ev.target.matches('[data-imp-op],[data-imp-vol]')))vol.value=need>0?need:0;
    }
  };
  mb.oninput=recalc;mb.onchange=recalc;
  recalc();
}
function ExpPage(r){
  const e=getExpDraft(r.id);
  if(!e){V.innerHTML='<div class="empty">实验不存在或已删除。<a href="#/experiments">返回实验档案</a></div>';return}
  const d=e.data,isWB=d.type==='WB',chk=Lab.expCheck(d),stg=Lab.expStage(d),wst=isWB?Lab.wbActualStatus(d):null;
  let h=`<div class="row"><h2 style="margin:0">${esc(d.id)} · ${isWB?'WB 工作台':'qPCR 工作台'}</h2><span id="draftState" class="chip">${e.localSaved?'本机草稿已保存':e.dirty?'未保存草稿':'已保存'}</span><span id="restoreDraftSlot"></span><div class="spacer"></div><button id="saveDraftBtn">保存草稿</button><button class="primary" id="saveExpBtn">保存实验</button><button id="discardExpBtn">放弃草稿</button></div>`;
  h+=`<div class="row" style="margin-top:8px;gap:6px"><span class="small muted">计划 / 实际 / 结果（分开记录）：</span>
    <span class="chip ${stg.hasPlan?'ok':'info'}">计划：${stg.hasPlan?'已保存':'未填'}</span>
    <span class="chip ${stg.hasActual?(wst&&wst.level!=='complete'?'warn':'ok'):'warn'}">${esc(stg.actualLabel)}</span>
    <span class="chip ${stg.hasResult?'ok':'info'}">结果：${stg.hasResult?'已填':'未填'}</span>
    <span class="chip ${(d.files||[]).length?'ok':'info'}">附件 ${(d.files||[]).length}</span>
    <span class="chip info">阶段：${esc(stg.stage)}</span></div>`;
  if(d.type==='qPCR')h+=rtBenchSummary(d);
  h+=`<div class="params" style="margin-top:12px">
    <label>标题<input id="xm-title" value="${esc(d.title||'')}"></label>
    <label>日期<input id="xm-date" type="date" value="${esc(d.date||'')}"></label>
    <label>关联任务<select id="xm-exp">${taskOptions(d.exp)}</select></label>
    <label>状态<select id="xm-status">${EXP_STATUSES.map(v=>opt(v,v,d.status)).join('')}</select></label>
    <label>实验目的<input id="xm-purpose" value="${esc(d.purpose||'')}"></label>
    ${isWB?'':`<label>数据性质（qPCR 结果）<select id="xm-datakind">${[['','未注明'],['实测','实测（仪器导出）'],['模拟','模拟/排练（非正式结果）']].map(x=>opt(x[0],x[1],d.dataKind||'')).join('')}</select></label>`}
    <label>原始数据来源<input id="xm-datasource" value="${esc(d.dataSource||'')}" placeholder="${isWB?'原始图片文件名 / 仪器导出':'仪器导出文件 / 运行编号'}" style="min-width:220px"></label></div>`;
  if(chk.errors.length||chk.warnings.length){
    h+='<div class="alertbox" style="margin-top:8px"><b>记录一致性核对</b>'+(chk.errors.length?'<div class="warn"><b>保存前必须处理（'+chk.errors.length+'）：</b><ul>'+chk.errors.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'<div class="small">无阻断项</div>');
    if(chk.warnings.length)h+='<details'+(chk.errors.length?'':' open')+'><summary>提示（'+chk.warnings.length+' 条，不阻断保存）</summary><ul>'+chk.warnings.map(x=>'<li class="info">'+esc(x)+'</li>').join('')+'</ul></details>';
    h+='</div>';
  }else h+='<p class="small muted" style="margin-top:6px">记录一致性核对：通过（无阻断项 / 无提示）。</p>';
  h+=isWB?wbBoardHtml(d):qpBoardHtml(d);
  h+=`<h3>结果、质量评价与复盘</h3><div class="paramgrid">
    <div>${txa('xm-result','结果与证据说明',d.result)}${txa('xm-quality','质量评价 / 质控核查',d.quality)}${txa('xm-review','失败复盘：观察到的问题 / 已确认原因 / 尚未证实的推测',d.review)}</div>
    <div>${txa('xm-conclusion','结论',d.conclusion)}${txa('xm-next','下一步计划 / 下次修改变量',d.next)}${txa('xm-plan','计划参数（文字，保留原始设计）',d.plan)}${txa('xm-actual','实际执行（文字）',d.actual)}</div></div>`;
  h+=`<h3>原始数据与附件 <span class="muted small">（原文件保存在 data/attachments/，不嵌入数据库）</span></h3>
    <div class="row"><select id="expFileRole" style="width:auto"><option value="原始图片">原始图片（WB 膜/胶图等）</option><option value="原始仪器导出">原始仪器导出（qPCR 文件等）</option><option value="其他附件">其他附件</option></select><input type="file" id="expFiles" multiple><span class="muted small">支持任意文件；PNG/JPEG/WebP/GIF 可直接预览，TIFF/CSV/仪器导出文件可下载查看。原始文件保留原字节，不被裁剪图覆盖。</span></div><div class="attgrid">`;
  (d.files||[]).forEach((f,i)=>{
    const url=(Store.fileUrl&&typeof Store.fileUrl==='function')?Store.fileUrl(f):(f.data||'');
    const isImg=/^image\/(png|jpe?g|webp|gif)$/i.test(f.type||'');
    h+=`<div class="att">${isImg?`<a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="${esc(f.name||'')}"></a>`:''}<div class="nm">${esc(f.name||'附件')}</div><div class="muted small">${f.role?'<span class="chip info">'+esc(f.role)+'</span> ':''}${f.size?Math.max(1,Math.round(f.size/1024))+' KB':''}</div><div class="row" style="margin-top:4px"><a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener" download="${esc(f.name||'file')}">${isImg?'打开原图':'下载'}</a><button class="sm danger" data-act="delFile" data-id="${i}">移除</button></div></div>`;
  });
  h+='</div>';
  if(d.analysis&&!isWB)h+=`<details style="margin-top:8px"><summary>已保存的计算结果快照（旧版格式）</summary><pre>${esc(JSON.stringify(d.analysis,null,2))}</pre></details>`;
  if(d.log&&d.log.length)h+='<h3>状态变更记录</h3><ul class="timeline">'+d.log.slice().reverse().map(l=>`<li>${esc(fmtTime(l.time))} · ${esc(l.from)} → ${esc(l.to)}</li>`).join('')+'</ul>';
  V.innerHTML=h;

  /* 绑定：元信息 */
  const bindInput=(id,fn)=>{const el=$(id);if(el)el.oninput=()=>{fn(el.value);markDirty()}};
  bindInput('xm-title',v=>d.title=v);bindInput('xm-date',v=>d.date=v);bindInput('xm-purpose',v=>d.purpose=v);
  $('xm-exp').onchange=()=>{d.exp=$('xm-exp').value;markDirty()};
  /* 状态 / 数据性质会直接影响一致性校验，改动后立即重绘以刷新核对框 */
  $('xm-status').onchange=()=>{d.status=$('xm-status').value;markDirty();render(true)};
  if($('xm-datakind'))$('xm-datakind').onchange=()=>{d.dataKind=$('xm-datakind').value;markDirty();render(true)};
  if($('xm-datasource'))$('xm-datasource').oninput=()=>{d.dataSource=$('xm-datasource').value;markDirty()};
  bindInput('xm-result',v=>d.result=v);bindInput('xm-quality',v=>d.quality=v);bindInput('xm-review',v=>d.review=v);
  bindInput('xm-conclusion',v=>d.conclusion=v);bindInput('xm-next',v=>d.next=v);bindInput('xm-plan',v=>d.plan=v);bindInput('xm-actual',v=>d.actual=v);
  $('saveDraftBtn').onclick=guard(saveLocalDraft);
  if(d.type==='qPCR')$('openRTBench').onclick=guard(()=>openRTBench(d));
  if(Store.mode==='idb')offerDraft(e).catch(err=>toast(err.message,'error'));
  $('saveExpBtn').onclick=guard(saveExp);
  $('discardExpBtn').onclick=guard(async()=>{if(!confirm('放弃本实验的修改，并清除本机草稿？'))return;await Store.metaPut(draftKey(d.id),null);expDraft=null;render(true)});
  if(isWB){
    if($('assignLane'))$('assignLane').onclick=guard(()=>assignLane(d));
    V.querySelectorAll('[data-wbc]').forEach(inp=>{inp.oninput=()=>{d.wb.common=Object.assign({},d.wb.common||{});d.wb.common[inp.dataset.wbc]=inp.value;markDirty()}});
    V.querySelectorAll('[data-wba]').forEach(inp=>{inp.oninput=()=>{d.wb.actual=Object.assign({},d.wb.actual||{});d.wb.actual[inp.dataset.wba]=inp.value;markDirty()}});
    V.querySelectorAll('[data-stage-state]').forEach(sel=>{sel.onchange=()=>{const key=sel.dataset.stageState;const sc=d.wb.stageConfirm=d.wb.stageConfirm||{};sc[key]=sc[key]||{state:'unconfirmed',confirmedAt:'',unknownParams:[]};const prev=sc[key].state;sc[key].state=sel.value;if(sel.value==='unconfirmed'){sc[key].confirmedAt='';sc[key].needsReconfirm=true;}else{sc[key].confirmedAt=new Date().toISOString();sc[key].needsReconfirm=false;if(sel.value==='confirmed'){const stage=Lab.WB_STAGES.find(x=>x.key===key);d.wb.actual=d.wb.actual||{};for(const k of (stage?stage.conds:[])){if(d.wb.actual[k]===undefined||d.wb.actual[k]===null||String(d.wb.actual[k]).trim()==='')d.wb.actual[k]=String((d.wb.common||{})[k]||'');}}}markDirty();render(true)}});
    V.querySelectorAll('[data-stage-unknown]').forEach(inp=>{inp.oninput=()=>{const key=inp.dataset.stageUnknown;const sc=d.wb.stageConfirm=d.wb.stageConfirm||{};sc[key]=sc[key]||{state:'unknown',confirmedAt:new Date().toISOString(),unknownParams:[]};sc[key].unknownParams=inp.value.split(/[,，\s]+/).map(x=>x.trim()).filter(Boolean);markDirty()}});
    V.querySelectorAll('[data-tmin]').forEach(inp=>{inp.onchange=()=>{const t=loadTimer(d.id),s=t.steps.find(x=>x.key===inp.dataset.tmin);if(s&&!s.startedAt){s.min=Math.max(1,Number(inp.value)||1);saveTimer();render(true)}}});
    if(wbTimer&&wbTimer.expId===d.id)startTimerClock();
  }else{
    const rEl=$('qp-ref'),cEl=$('qp-ctrl');
    if(rEl)rEl.oninput=()=>{d.reference=rEl.value.trim();markDirty()};
    if(cEl)cEl.oninput=()=>{d.control=cEl.value.trim();markDirty()};
    QpcrPlate.bind(d,{change(){markDirty();render(true)},current:()=>expDraft?.data===d,attach:f=>Store.putFile(f)});
  }
  const fi=$('expFiles');
  if(fi)fi.onchange=guard(async()=>{
    const files=[...fi.files];if(!files.length)return;fi.value='';
    const role=$('expFileRole')?$('expFileRole').value:'其他附件';
    const ups=[];for(const f of files){const u=await Store.putFile(f);u.role=role;ups.push(u)}
    d.files=[...(d.files||[]),...ups];markDirty();
    await saveExp();
    toast('已上传 '+ups.length+' 个附件（'+role+'）并保存');
  });
}

/* ================= P1 健康检查动作：关联历史消耗、来源关系补录 ================= */
function healthLinkDialog(opId){
  const u=Lab.unlinkedConsumes(state).find(o=>o.opId===opId);
  if(!u) throw Error('该消耗记录已关联实验或不存在');
  const whole=!(u.volume>0);
  const exps=state.experiments.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const cand=exps.map(e=>{
    let hint='',vol=null;
    if(e.type==='WB'){ const hit=Lab.wbEstimate(e).find(t=>t.sampleId===u.sampleId); if(hit&&hit.volume>0){ vol=hit.volume; hint='预计上样 '+hit.volume+' μL'; } }
    return {e,hint,vol};
  });
  const def=cand.find(c=>c.hint)||null;
  const rem=u.remaining!=null?u.remaining:u.volume;
  const defVol=whole?0:Math.min(rem,(def&&def.vol)||rem);
  const opts='<option value="">（请选择实验）</option>'+cand.map(c=>`<option value="${esc(c.e.id)}"${def&&def.e.id===c.e.id?' selected':''}>${esc(c.e.id)} · ${esc(c.e.type)} · ${esc(c.e.title||'')} · ${esc(c.e.status)}${c.e.date?' · '+esc(c.e.date):''}${c.hint?' · '+esc(c.hint):''}</option>`).join('');
  openDialog('关联历史消耗到实验 · '+u.sampleId,`
    <p class="small muted">该消耗记录已经扣过库存（${whole?('整管 '+u.qty+' 个'):('消耗 '+u.volume+' μL')} · ${esc(u.purpose||u.reason||'')}），这里只建立与实验的关联，<b>不会再次扣减库存</b>。</p>
    <div class="params"><label>样本<input value="${esc(u.sampleId)}" disabled></label><label>实验<select id="hl-exp">${opts}</select></label>
    ${whole?'<label>分配方式<input value="整管核销（不按体积）" disabled></label>':`<label>分配到本次实验的体积 μL<input id="hl-vol" type="number" step="any" value="${defVol}" placeholder="不超过剩余 ${rem}"></label>`}</div>
    <div class="small muted">${whole?'整管消耗关联后表示该样本本次全部上样由此记录覆盖。':'未分配的体积可在以后关联到其它实验；同一消耗记录可拆分到多条泳道。'}</div>`,
  async()=>{
    const expId=$('hl-exp').value; if(!expId) throw Error('请选择要关联的实验');
    const links=whole?[]:[{volume:Number($('hl-vol').value)||0,note:'总览健康检查关联'}];
    if(!whole&&links[0].volume<=0) throw Error('请填写分配体积（大于 0）');
    await commit('关联历史消耗 '+u.sampleId+' → '+expId,s=>Lab.linkConsumeToExp(s,{expId,opId,links}));
  },'确认关联');
}
function healthLinkAllDialog(){
  const un=Lab.unlinkedConsumes(state),plan=[];
  for(const o of un){
    const x=o.sample; if(!x||!Lab.PROTEIN_TYPES.includes(x.type)) continue;
    for(const e of state.experiments){
      if(e.type!=='WB') continue;
      const hit=Lab.wbEstimate(e).find(t=>t.sampleId===x.id); if(!hit||!(hit.volume>0)) continue;
      const cov=Lab.expCoverage(e,state)[x.id],covered=cov?(cov.whole?hit.volume:Math.min(hit.volume,cov.volume)):0;
      const need=Lab.r3(hit.volume-covered); if(need<=0) continue;
      if(o.volume>0){
        const vol=Math.min(o.remaining!=null?o.remaining:o.volume,need);
        if(vol>0) plan.push({opId:o.opId,sampleId:x.id,expId:e.id,whole:false,volume:vol,note:'健康检查：匹配 WB 泳道 '+hit.volume+' μL'});
      }else plan.push({opId:o.opId,sampleId:x.id,expId:e.id,whole:true,volume:0,note:'健康检查：匹配 WB 泳道（整管）'});
      break;
    }
  }
  if(!plan.length){ toast('没有能明确匹配到 WB 泳道的历史消耗记录'); return; }
  openDialog('批量关联历史消耗（'+plan.length+' 条匹配）',`
    <p class="small muted">只列出「样本在某个 WB 实验泳道里有上样体积」的明确匹配；关联只建立追溯关系，<b>不扣库存、不改数量体积</b>，之后可逐条取消关联。</p>
    <div class="tblwrap"><table><thead><tr><th>样本</th><th>消耗记录</th><th>关联实验</th><th>分配</th></tr></thead><tbody>${plan.map(p=>`<tr><td>${sampleLink(p.sampleId)}</td><td class="small">${esc(p.opId)}</td><td>${esc(p.expId)}</td><td>${p.whole?'整管核销':p.volume+' μL'}</td></tr>`).join('')}</tbody></table></div>`,
  async()=>{
    await commit('健康检查批量关联历史消耗（'+plan.length+' 条）',s=>{
      let ns=s;
      for(const p of plan){
        const op=ns.operations.find(o=>o.id===p.opId);
        if(!op||op.exp) continue;
        try{ ns=Lab.linkConsumeToExp(ns,{expId:p.expId,opId:p.opId,links:p.whole?[]:[{volume:p.volume,note:p.note}]}); }catch(err){ try{console.warn('[关联跳过]',p.opId,err&&err.message)}catch{} }
      }
      return ns;
    });
  },'确认关联 '+plan.length+' 条');
}
function relationImportDialog(){
  const demo=JSON.stringify({format:Lab.REL_IMPORT_FORMAT,version:1,importId:'rel-'+today().replace(/-/g,'')+'-01',relations:[{sampleId:'A-cDNA-1209',sourceId:'A-RNA-1209',batchId:'1209-cDNA-A'}]},null,2);
  openDialog('来源关系补录（JSON）',`
    <p class="small muted">对已经录入的样本补 <b>来源样本 sourceId</b> 与 <b>批次 batchId</b>（不改数量、体积与库存流水）。格式：<span class="mono">${esc(Lab.REL_IMPORT_FORMAT)}</span>，relations 每项：{sampleId, sourceId?, batchId?}；来源必须已存在，不能自引用或形成循环，同一 importId 只能执行一次。</p>
    <label class="blk"><span>粘贴 JSON（示例内容请替换为实际关系）</span><textarea id="rel-text" style="min-height:170px">${esc(demo)}</textarea></label>
    <div class="small muted">保存前会先完整校验并列出将要写入的关系，确认后才保存。</div>`,
  async()=>{
    let obj; try{obj=JSON.parse($('rel-text').value)}catch(err){throw Error('JSON 解析失败：'+err.message)}
    const p=Lab.previewRelationImport(state,obj);
    const txt=p.changed.map(id=>{const x=p.state.samples.find(v=>v.id===id);return id+' → 来源 '+(x.sourceId||'（无）')+(x.batchId?' · 批次 '+x.batchId:'');}).join('\n');
    if(!confirm('将补录 '+p.changed.length+' 个样本的来源 / 批次关系：\n'+txt+'\n\n确认保存？')) return false;
    await commit('来源关系补录 '+p.importId,s=>Lab.applyRelationImport(s,obj));
  },'校验并保存');
}

/* ================= 操作 Actions ================= */
Object.assign(window.Actions,{
  newSample:guard(newSampleDialog),
  addCellLine:guard(addCellLineDialog),
  editSample:guard(editSampleDialog),
  batchDenat:guard(batchDenatDialog),
  healthLink:guard(healthLinkDialog),
  healthLinkAll:guard(healthLinkAllDialog),
  relationImport:guard(relationImportDialog),
  checkSample:guard(checkSample),
  stockInSample:guard(stockInSample),
  consumeSample:guard(consumeSample),
  disposeSample:guard(disposeSample),
  correctTx:guard(correctTxDialog),
  transform:guard((kind,el)=>transformDialog(kind,el.dataset.src||'')),
  tfAddRow:guard(()=>{if(!tfState)return;const box=$('tf-prods');const src=state.samples.find(x=>x.id===tfState.srcId);
    const skip=box?[...box.querySelectorAll('[data-p=id]')].map(i=>i.value.trim()).filter(Boolean):[];
    const init=tfState.kind==='分装'?{id:tfNextId(tfState.srcId,skip)}:{};
    box.insertAdjacentHTML('beforeend',productRow(tfState.rule,src,init));tfRecalc()}),
  tfRemoveRow:guard((_,el)=>{const row=el.closest('.prow'),box=$('tf-prods');if(!row||!box)return;if(box.children.length>1)row.remove();else row.querySelectorAll('input').forEach(i=>{if(i.dataset.p!=='qty')i.value=''})}),
  newExp:guard(newExpDialog),
  wbAddGel:guard(n=>{const d=expDraft&&expDraft.data;if(!d)return;const count=d.wb.gels.length+1;
    d.wb.gels.push({id:uid('gel'),name:'胶'+count,override:{},actualOverride:{},lanes:Array.from({length:Number(n)||10},(_,i)=>({n:i+1,marker:i===0,label:i===0?'Marker':'',sampleId:'',loadVolume:null,targetMass:null,conc:null,concNote:'',denatureTemp:null,denatureTime:null,group:'',techRep:1,bioRep:1,note:''}))});
    markDirty();render(true)}),
  wbDelGel:guard(gi=>{if(!expDraft)return;if(!confirm('删除这块胶？'))return;expDraft.data.wb.gels.splice(Number(gi),1);markDirty();render(true)}),
  wbAddLane:guard(gi=>{const g=expDraft.data.wb.gels[Number(gi)];const n=g.lanes.reduce((m,l)=>Math.max(m,l.n||0),0)+1;g.lanes.push({n,marker:false,label:'',sampleId:'',loadVolume:null,targetMass:null,conc:null,concNote:'',denatureTemp:null,denatureTime:null,group:'',techRep:1,bioRep:1,note:''});markDirty();render(true)}),
  wbLane:guard(v=>{const [gi,li]=String(v).split(',').map(Number);laneDialog(gi,li)}),
  wbConfirmConsume:guard(confirmWbConsume),
  wbGelOverride:guard(gi=>wbGelOverrideDialog(Number(gi))),
  wbGelReset:guard(gi=>{const g=expDraft&&expDraft.data.wb.gels[Number(gi)];if(!g)return;g.override={};markDirty();render(true)}),
  wbLoadTemplate:guard(()=>{if(!expDraft)return;expDraft.data.wb.common=Lab.clone(Lab.getWbTemplate(state));markDirty();render(true);toast('已载入个人 WB 常规模板作为本次计划值（尚未保存实验）')}),
  wbSaveTemplate:guard(async()=>{if(!expDraft)return;const c=Lab.clone(expDraft.data.wb.common||{});if(!confirm('把当前公共条件保存为个人 WB 常规实验模板？\n以后新建 WB 会自动载入为计划值；不会改变任何历史实验。'))return;await commit('保存 WB 常规模板',s0=>{s0.wbTemplate=Object.assign(Lab.clone(Lab.DEFAULT_WB_TEMPLATE),c);return s0});if(expDraft)render(true)}),
  wbConfirmActual:guard(()=>{if(!expDraft)return;Lab.wbConfirmActualPlan(expDraft.data);markDirty();render(true);toast('已按计划确认实际执行条件；如有微调，直接修改对应项')}),
  wbUnlinkConsume:guard(async opId=>{if(!expDraft)return;const eid=expDraft.data.id;if(!confirm('取消该消耗记录与本实验的关联？\n只解除实验关联，不会撤销实际消耗、不会改动库存流水（错误请用纠正流水处理）。'))return;await commit('取消消耗关联 '+opId,s=>Lab.unlinkConsumeFromExp(s,{expId:eid,opId}));const saved=state.experiments.find(x=>x.id===eid);if(saved&&expDraft&&expDraft.id===eid){expDraft.data.consumedOpIds=Lab.clone(saved.consumedOpIds||[]);expDraft.data.consumeLinks=Lab.clone(saved.consumeLinks||[])}render(true)}),
  wbTimerStart:guard(key=>{const d=expDraft&&expDraft.data;if(!d)return;const t=loadTimer(d.id);for(const s of t.steps)if(s.key!==key&&s.startedAt&&!s.done)s.done=true;const s=t.steps.find(x=>x.key===key);if(!s)return;ensureBeepCtx();try{if(window.Notification&&Notification.permission==='default')Notification.requestPermission().catch(()=>{})}catch{}const now=Date.now();s.startedAt=new Date(now).toISOString();s.endsAt=now+s.min*60000;s.done=false;t.activeKey=key;t.alarmedKey=null;saveTimer();startTimerClock();render(true)}),
  wbTimerDone:guard(key=>{const d=expDraft&&expDraft.data;if(!d)return;const t=loadTimer(d.id);const s=t.steps.find(x=>x.key===key);if(s)s.done=true;if(t.activeKey===key)t.activeKey=null;saveTimer();render(true);if(s)toast('已完成「'+s.label+'」'+(t.activeKey?'':'，下一步：'+wbNextLabel(t,s)))}),
  wbTimerReset:guard(()=>{const d=expDraft&&expDraft.data;if(!d)return;const t=loadTimer(d.id);for(const s of t.steps){s.startedAt=null;s.endsAt=null;s.done=false}t.activeKey=null;t.alarmedKey=null;saveTimer();render(true)}),
  wbTimerRebuild:guard(()=>{const d=expDraft&&expDraft.data;if(!d)return;const t=loadTimer(d.id);ensureTimerSteps(t,d.id,true);saveTimer();render(true);toast('已按当前条件刷新步骤时长')}),
  qpCsv:guard(k=>{const d=expDraft.data;const csv=Lab.qpcrCsv(d,state.settings)[k];if(csv==null)throw Error('未知导出类型');download((d.id||'qPCR')+'_'+k+'.csv',csv,'text/csv;charset=utf-8');toast('已导出 '+k+'.csv')}),
  delFile:guard(idx=>{if(!expDraft)return;expDraft.data.files.splice(Number(idx),1);markDirty();render(true);toast('已从草稿移除附件，点击「保存实验」生效')}),
  saveExp:guard(saveExp),
  discardExp:guard(()=>{expDraft=null;render(true)}),
});

/* ================= 研究任务 ================= */
function tasksPage(){
  let h=`<div class="row"><h2 style="margin:0">研究任务</h2><div class="spacer"></div><button class="primary" data-act="newTask">＋ 新建任务</button></div>
   <p class="muted small">研究任务（如 EXP01）汇总研究问题、设计、所需样本/实验、进度、已有证据与缺口；实验档案可关联到任务。</p>`;
  for(const t of state.tasks){
    const exps=state.experiments.filter(e=>e.exp===t.id),done=exps.filter(e=>['已完成','已归档'].includes(e.status)).length,pct=exps.length?Math.round(done/exps.length*100):0;
    h+=`<div class="card" style="margin-bottom:10px"><div class="row"><h4 style="margin:0">${esc(t.id)} · ${esc(t.title||'')}</h4><span class="chip ${t.status==='已完成'?'ok':t.status==='暂停'?'warn':'info'}">${esc(t.status||'')}</span><div class="spacer"></div><button class="sm" data-act="editTask" data-id="${esc(t.id)}">编辑</button></div>
      <div class="kv"><div><b>研究问题</b>${esc(t.question||'—')}</div><div><b>实验目的</b>${esc(t.purpose||'—')}</div><div><b>进度</b>${esc(t.progress||'—')}</div><div><b>已有证据</b>${esc(t.evidence||'—')}</div><div><b>尚缺证据</b>${esc(t.gaps||'—')}</div><div><b>结论</b>${esc(t.conclusion||'—')}</div></div>
      <div class="row"><span class="small muted">关联实验 ${exps.length} 个 · 已完成/已归档 ${done}</span><div class="wbar" style="width:120px"><i style="width:${pct}%"></i></div><span class="small">${pct}%</span></div>
      ${exps.length?'<div class="small" style="margin-top:6px">'+exps.map(e=>`<a href="#/exp/${encodeURIComponent(e.id)}">${esc(e.id)}</a>（${esc(e.status)}）`).join(' · ')+'</div>':''}
      ${t.design?'<details><summary>实验设计</summary><div class="small" style="white-space:pre-wrap">'+esc(t.design)+'</div></details>':''}
      ${t.requiredSamples?'<div class="small muted">所需样本：'+esc(t.requiredSamples)+'</div>':''}
      ${t.requiredExperiments?'<div class="small muted">所需实验：'+esc(t.requiredExperiments)+'</div>':''}</div>`;
  }
  if(!state.tasks.length)h+='<div class="empty">还没有研究任务。</div>';
  V.innerHTML=h;
}
function taskDialog(id){
  const t=id?state.tasks.find(v=>v.id===id):null;
  openDialog(t?'编辑研究任务 · '+t.id:'新建研究任务',`
   <div class="row"><label class="blk"><span>任务编号 *</span><input id="tk-id" value="${esc(t?t.id:'EXP'+String(state.tasks.length+1).padStart(2,'0'))}" ${t?'disabled':''}></label>
    <label class="blk"><span>标题<input id="tk-title" value="${esc(t?t.title||'':'')}" style="width:320px"></span></label>
    <label class="blk"><span>状态</span><select id="tk-status">${['未开始','进行中','暂停','已完成'].map(v=>opt(v,v,t?t.status:'进行中')).join('')}</select></label></div>
   ${txa('tk-question','研究问题',t&&t.question)}${txa('tk-purpose','实验目的',t&&t.purpose)}${txa('tk-design','实验设计',t&&t.design)}
   <div class="row"><label class="blk"><span>所需样本</span><input id="tk-rs" value="${esc(t?t.requiredSamples||'':'')}"></label>
    <label class="blk"><span>所需实验</span><input id="tk-re" value="${esc(t?t.requiredExperiments||'':'')}"></label></div>
   ${txa('tk-progress','当前进度',t&&t.progress)}${txa('tk-evidence','已有证据',t&&t.evidence)}${txa('tk-gaps','尚缺证据',t&&t.gaps)}${txa('tk-conclusion','最终结论',t&&t.conclusion)}`,
  async()=>{
    const tid=($('tk-id').value||'').trim();if(!tid)throw Error('任务编号必填');
    const data={id:tid,title:$('tk-title').value.trim(),status:$('tk-status').value,question:$('tk-question').value.trim(),purpose:$('tk-purpose').value.trim(),design:$('tk-design').value,
      requiredSamples:$('tk-rs').value.trim(),requiredExperiments:$('tk-re').value.trim(),progress:$('tk-progress').value.trim(),evidence:$('tk-evidence').value.trim(),gaps:$('tk-gaps').value.trim(),conclusion:$('tk-conclusion').value.trim()};
    await commit((t?'编辑':'新建')+'任务 '+tid,s=>{
      if(t){const i=s.tasks.findIndex(v=>v.id===tid);if(i<0)throw Error('任务不存在');s.tasks[i]=data}
      else{if(s.tasks.some(v=>v.id===tid))throw Error('任务编号已存在');s.tasks.push(data)}
      return s;
    });
  });
}
Object.assign(window.Actions,{newTask:guard(()=>taskDialog(null)),editTask:guard(id=>taskDialog(id))});

/* ================= 库存流水 ================= */
function ledgerPage(){
  const kinds=[...new Set(['期初','入库','消耗','盘点','纠正',...Object.keys(Lab.RULES)])];
  const ops=state.operations.slice(-60).reverse();
  const opsRows=ops.map(o=>`<tr><td class="small">${esc(fmtTime(o.time))}</td><td>${esc(o.kind)}</td><td>${esc(o.sourceId||'')}</td><td>${esc(o.sourceQty||'')}${o.sourceQty&&o.sourceVolume?' / ':''}${esc(o.sourceVolume?o.sourceVolume+' μL':'')}</td><td class="small">${o.products?o.products.map(sampleLink).join('、'):''}</td><td class="small">${esc(o.exp||'')}</td><td class="small">${esc(o.reason||'')}</td></tr>`).join('')||'<tr><td colspan="7"><div class="empty">暂无操作记录</div></td></tr>';
  const audit=state.audit.slice(-80).reverse().map(a=>`<li>${esc(fmtTime(a.time))} · ${esc(a.kind)}${a.reason?' · '+esc(a.reason):''}</li>`).join('');
  V.innerHTML=`<h2>库存流水与操作记录</h2><p class="muted small">所有库存变化以流水记录保留；错误通过「纠正」追加，不覆盖历史。当前库存 = 期初 + 入库 − 消耗 ± 纠正 + 转化扣减/产出。</p>
   <div class="toolbar"><input id="lf-sample" placeholder="样本编号" value="${esc(ledgerFilter.sample)}"><select id="lf-kind"><option value="">全部类型</option>${kinds.map(k=>opt(k,k,ledgerFilter.kind)).join('')}</select><input id="lf-kw" placeholder="实验 / 原因关键词" value="${esc(ledgerFilter.kw)}"></div>
   <div class="tblwrap"><table><thead><tr><th>时间</th><th>样本</th><th>类型</th><th>数量Δ</th><th>数量后</th><th>体积Δ μL</th><th>体积后 μL</th><th>实验</th><th>原因</th><th></th></tr></thead><tbody id="lf-rows"></tbody></table></div>
   <details><summary>操作记录（operations，最近 60 条）</summary><div class="tblwrap"><table><thead><tr><th>时间</th><th>操作</th><th>来源</th><th>扣减</th><th>产物</th><th>实验</th><th>原因</th></tr></thead><tbody>${opsRows}</tbody></table></div></details>
   <details><summary>修改审计日志（最近 80 条）</summary><ul class="timeline">${audit||'<li>暂无</li>'}</ul></details>`;
  function fill(){
    ledgerFilter.sample=$('lf-sample').value.trim().toLowerCase();ledgerFilter.kind=$('lf-kind').value;ledgerFilter.kw=$('lf-kw').value.trim().toLowerCase();
    const rows=state.transactions.slice().reverse().filter(t=>{
      if(ledgerFilter.sample&&!String(t.sampleId).toLowerCase().includes(ledgerFilter.sample))return false;
      if(ledgerFilter.kind&&t.kind!==ledgerFilter.kind)return false;
      if(ledgerFilter.kw&&![t.exp,t.reason].some(v=>String(v||'').toLowerCase().includes(ledgerFilter.kw)))return false;
      return true;
    });
    const dlt=v=>v==null?'':(v>0?'+'+v:String(v));
    $('lf-rows').innerHTML=rows.slice(0,400).map(t=>{
      const canFix=((t.qtyDelta||0)<0||(t.volumeDelta||0)<0)&&t.kind!=='纠正';
      return `<tr><td class="small">${esc(fmtTime(t.time))}</td><td>${sampleLink(t.sampleId)}</td><td>${esc(t.kind)}${t.corrects?'<div class="small muted">→ 纠正 '+esc(t.corrects)+'</div>':''}</td><td>${dlt(t.qtyDelta)}</td><td>${t.qtyAfter==null?'':t.qtyAfter}</td><td>${dlt(t.volumeDelta)}</td><td>${t.volumeAfter==null?'':t.volumeAfter}</td><td class="small">${esc(t.exp||'')}</td><td class="small">${esc(t.reason||'')}</td><td>${canFix?`<button class="sm" data-act="correctTx" data-id="${esc(t.id)}">纠正</button>`:''}</td></tr>`;
    }).join('')||'<tr><td colspan="10"><div class="empty">没有匹配的流水</div></td></tr>';
  }
  $('lf-sample').oninput=fill;$('lf-kind').onchange=fill;$('lf-kw').oninput=fill;fill();
}

/* ================= 数据管理 ================= */
function refreshHealth(){
  if(!Store)return;
  Store.health().then(x=>{x=x||{};const a=JSON.stringify(x),b=JSON.stringify(healthInfo);
    if(a!==b){healthInfo=x;if(route.name==='data'&&$('view'))render(true)}}).catch(()=>{});
}
async function loadBackups(force){
  if(!Store||Store.mode!=='disk'){backupsCache=[];fillBackupList();return}
  try{backupsCache=await Store.backups();backupsLoaded=true}catch(err){toast('读取备份列表失败：'+err.message,'error')}
  fillBackupList();
}
async function loadFullBackups(){
  if(!Store||typeof Store.fullBackups!=='function'){fullBackupsCache=[];fillFullList();return}
  try{fullBackupsCache=await Store.fullBackups();fullBackupsLoaded=true}catch(err){toast('读取完整备份包列表失败：'+err.message,'error')}
  fillFullList();
}
function fillFullList(){
  const el=$('fb-list');if(!el)return;
  if(!fullBackupsCache.length){el.innerHTML='<div class="empty">'+(fullBackupsLoaded?'暂无完整备份包':'加载中…')+'</div>';return}
  el.innerHTML='<table><thead><tr><th>时间</th><th>文件（ZIP：数据库 + 附件 + manifest）</th><th>大小</th><th>操作</th></tr></thead><tbody>'+fullBackupsCache.map(b=>`<tr><td class="small">${esc(fmtTime(b.time))}</td><td class="mono small">${esc(b.name)}</td><td class="small">${Math.max(1,Math.round(b.size/1024))} KB</td><td class="row"><button class="sm" data-act="downloadFullBackup" data-id="${esc(b.name)}">下载 ZIP</button><button class="sm danger" data-act="restoreFullBackup" data-id="${esc(b.name)}">恢复</button></td></tr>`).join('')+'</tbody></table>';
}
function fillBackupList(){
  const el=$('bk-list');if(!el)return;
  if(Store.mode!=='disk'){el.innerHTML='<div class="empty">离线模式无磁盘备份：请使用完整导出，或改用本地服务</div>';return}
  if(!backupsCache.length){el.innerHTML='<div class="empty">'+(backupsLoaded?'暂无备份':'加载中…')+'</div>';return}
  el.innerHTML='<table><thead><tr><th>时间</th><th>类型</th><th>文件</th><th>大小</th><th>操作</th></tr></thead><tbody>'+backupsCache.map(b=>`<tr><td class="small">${esc(fmtTime(b.time))}</td><td><span class="chip ${b.locked?'warn':''}">${b.kind==='manual'?'手动·锁定':b.kind==='daily'?'每日':'自动'}</span></td><td class="mono small">${esc(b.name)}</td><td class="small">${Math.max(1,Math.round(b.size/1024))} KB</td><td class="row"><button class="sm" data-act="downloadBackup" data-id="${esc(b.name)}">下载</button><button class="sm danger" data-act="restoreBackup" data-id="${esc(b.name)}">恢复</button></td></tr>`).join('')+'</tbody></table>';
}
async function fullBackupObject(){
  const out=Lab.clone(state);out.exportedAt=new Date().toISOString();
  if(Store.mode==='disk')for(const e of out.experiments)for(const f of e.files||[])if(!f.data){try{f.data=await Store.fileData(f)}catch(err){f.dataError=err.message}}
  return out;
}
async function exportFullBackup(){const obj=await fullBackupObject();download('L1CAM-v0.2-backup-'+Date.now()+'.json',JSON.stringify(obj),'application/json');toast('已导出完整 JSON 备份（含附件）')}
async function importBackupFile(file){
  const raw=JSON.parse(await file.text());const wasV1=raw.version===1;
  let st=Lab.validate(Lab.clone(raw));
  if(!confirm('将用该备份替换当前全部数据'+(wasV1?'（V0.1 备份，将自动迁移结构；）':'（')+'样本 '+st.samples.length+'，实验 '+st.experiments.length+'）。继续？'))return;
  download('L1CAM-before-import-'+Date.now()+'.json',JSON.stringify(await fullBackupObject(),null,2));
  if(Store.mode==='disk'){
    for(const e of st.experiments){const files=[];for(const f of e.files||[]){if(f.data){const blob=dataURLtoBlob(f.data);const meta=await Store.putFile(new File([blob],f.name||((f.id||'file')+'.bin'),{type:f.type||blob.type}));files.push(meta)}else files.push(f)}e.files=files}
  }
  st.audit.push({time:new Date().toISOString(),kind:wasV1?'V0.1 备份迁移导入':'备份恢复',reason:'来源文件 '+file.name});
  await commit('导入/恢复备份 '+file.name,s=>st);
  expDraft=null;
}
async function restoreBackup(name){
  if(!confirm('将用备份 '+name+' 替换当前全部数据。恢复前会自动下载当前备份（服务端也会自动保留快照）。继续？'))return;
  const obj=JSON.parse(await Store.backupText(name));const st=Lab.validate(obj.state||obj);
  download('L1CAM-before-restore-'+Date.now()+'.json',JSON.stringify(await fullBackupObject(),null,2));
  st.audit.push({time:new Date().toISOString(),kind:'备份恢复',reason:'来源快照 '+name});
  await commit('从快照恢复 '+name,s=>st);
  expDraft=null;
}
async function restoreFullBackup(name){
  if(!confirm('将用完整备份包 '+name+' 替换当前全部数据，并同时恢复包内全部附件（当前数据库与附件会被覆盖；恢复前服务端会自动留底：JSON 快照 + 当前完整包）。继续？'))return;
  const blob=await Store.fullBackupBlob(name);
  const r=await Store.restoreFull(blob);
  toast('已恢复完整备份包：样本 '+r.samples+'，实验 '+r.experiments+'，附件 '+r.attachments+'；恢复前已留底 '+(r.preFullBackup||r.preSnapshot||'—'));
  setTimeout(()=>location.reload(),1200);
}
async function importFullBackupFile(file){
  if(!/\.zip$/i.test(file.name||''))throw Error('请选择 .zip 完整备份包（.json 文件请在下方「JSON 备份」中导入/恢复）');
  if(!confirm('将用 '+file.name+'（'+Math.max(1,Math.round(file.size/1024))+' KB）替换当前全部数据并恢复附件。继续？'))return;
  const r=await Store.restoreFull(file);
  toast('已从 '+file.name+' 恢复：样本 '+r.samples+'，实验 '+r.experiments+'，附件 '+r.attachments+'；恢复前已留底 '+(r.preFullBackup||r.preSnapshot||'—'));
  setTimeout(()=>location.reload(),1200);
}
function dataPage(){
  const s=state, hh=healthInfo||{};
  let h='<h2>数据管理</h2>';
  h+=`<div class="card"><h4>存储与持久化</h4>`;
  if(hh.demo){
    h+=`<div class="kv">
    <div><b>当前模式</b>公网演示版（纯静态页面；数据仅保存在当前浏览器页面内存，刷新即恢复示例数据，<b>不写入任何服务器</b>）</div>
    <div><b>与正式版的区别</b>正式版用 <span class="mono">node server.cjs</span> 在本机运行：数据写入项目内 <span class="mono">lab-manager/data/</span> 并显示绝对路径，附件落盘、重启后仍在，支持 JSON 快照与 ZIP 完整科研备份包（含附件与 SHA-256 校验）恢复。本页面不含任何真实样本与实验数据。</div></div>
    <p class="small muted">可以随意操作体验：盘点 / 消耗 / 报废·丢失 / 分装 / WB 泳道与上样质量核对 / qPCR 排板与记录一致性核对 / CSV 导出 / 增量导入 / 状态摘要。刷新页面后全部恢复为示例数据。</p></div>`;
  }else if(!hh.dataDir){
    h+='<p class="small muted">正在从本地服务读取数据目录信息…</p>';
  }else{
    const kb=(hh.attachmentBytes||0)/1024;
    h+=`<div class="kv">
    <div><b>当前模式</b>本地服务（唯一入口；已停用 file:// 离线/IndexedDB 模式，不会产生两套独立库存）</div>
    <div><b>数据目录（绝对路径）</b><span class="mono" id="data-dir">${esc(hh.dataDir)}</span> ${hh.isDefault?'<span class="chip ok">默认：项目内 lab-manager/data</span>':'<span class="chip bad">非默认目录</span>'}</div>
    <div><b>数据库文件</b><span class="mono">${esc(hh.dbFile||'')}</span></div>
    <div><b>数据版本 / revision</b>V${s.version} · 页面 revision ${revision} · 磁盘 revision ${hh.revision}</div>
    <div><b>样本 / 实验 / 流水</b>${s.samples.length} / ${s.experiments.length} / ${s.transactions.length}</div>
    <div><b>附件 / 备份</b>附件 ${hh.attachments} 个（${kb.toFixed(1)} KB） · JSON 快照 ${hh.backups} 个 · 完整备份包 ${hh.fullBackups} 个</div>
    <div><b>多端同步</b>${hh.lan?'<span class="chip ok">局域网模式已开启</span> 同一 Wi-Fi/热点下用 '+(hh.lanUrls||[]).map(u=>'<span class="mono">'+esc(u)+'</span>').join(' 或 ')+' 打开；任一设备保存后，其他设备约 4 秒内自动同步（正在填弹窗或输入时不打断）。<b>仅限可信局域网，请勿在公共 Wi-Fi 使用。</b>':'仅本机可访问。需要手机 / 平板 / 其他电脑一起用：启动时加 <span class="mono">--lan</span>（<span class="mono">node server.cjs --lan</span>），同一 Wi-Fi 下即可多端打开并自动同步。'}</div></div>`;
    if(!hh.isDefault)h+=`<p class="small warn" id="data-dir-warn">⚠ 当前数据目录由环境变量 LAB_DATA_DIR 指向「${esc(hh.overrideEnv||hh.dataDir)}」，属于测试/临时演练环境，<b>不是正式数据目录</b>。正式使用请去掉该环境变量后用 node server.cjs 启动，数据将写入 ${esc(hh.defaultDataDir||'lab-manager/data')}。</p>`;
    else h+='<p class="small muted">正式数据目录固定在 L1CAM 科研总库项目内（lab-manager/data，与 core.js / seed.js 同级），不随启动位置或系统临时目录变化；关闭浏览器、重启服务后数据与附件仍在。</p>';
  }
  if(!hh.demo)h+='<p class="small muted">每次保存都会原子写入 database.json，写入前自动保留上一版 JSON 快照（自动快照保留最近 20 个）；附件原始字节保存在 data/attachments/，不嵌入数据库；每日首次打开生成当日快照。V0.1 的浏览器数据在首次打开时自动迁移；V0.1 导出的 JSON 备份可在下方「JSON 备份」中导入迁移。</p></div>';
  if(!hh.demo){
  h+=`<div class="card" style="margin-top:12px" id="fb-card"><h4>完整科研备份包（ZIP：database.json + attachments + manifest 校验）</h4>
    <p class="small muted">一个 ZIP 同时包含：数据库 <span class="mono">database.json</span>、<span class="mono">data/attachments/</span> 下全部原始附件、<span class="mono">manifest.json</span>（格式版本、数据结构版本、备份时间、revision、每个文件的大小与 SHA-256）。用于换机、归档与完整恢复；<b>恢复时会同时恢复附件</b>，恢复前服务端自动留底（JSON 快照 + 当前完整包）。完整包保存在 data/fullbackups/，自动保留最近 30 个。</p>
    <div class="row"><button id="fb-now" class="primary">生成完整备份包（ZIP）</button><button id="fb-refresh">刷新列表</button><span class="muted small">「锁定手动快照」也会同时生成一份完整包。</span></div>
    <div class="tblwrap" id="fb-list"><div class="empty">加载中…</div></div>
    <div class="row" style="margin-top:8px"><label class="btn">从 ZIP 完整备份包恢复…<input type="file" id="restoreFullFile" accept=".zip,application/zip" hidden></label><span class="small muted">恢复为整库替换（数据库 + 附件）；先校验 manifest 与逐文件 SHA-256，校验不通过不会写入。</span></div></div>`;
  }
  h+=`<div class="card" style="margin-top:12px"><h4>提醒与质控阈值</h4><div class="row">
    <label class="inline">复孔 SD 上限 <input id="st-sd" type="number" step="any" value="${s.settings.techSdLimit}" style="width:80px"></label>
    <label class="inline">NTC / No-RT Ct 阈值 <input id="st-ntc" type="number" step="any" value="${s.settings.ntcCtLimit}" style="width:80px"></label>
    <label class="inline">低体积提醒 μL <input id="st-vol" type="number" step="any" value="${s.settings.lowVolume}" style="width:80px"></label>
    <label class="inline">低数量提醒 <input id="st-qty" type="number" step="any" value="${s.settings.lowQty}" style="width:70px"></label>
    <button id="st-save">保存阈值</button></div>${hh.demo?'<p class="small muted">演示模式下阈值仅在当前页面生效，刷新恢复默认。</p>':''}</div>`;
  if(!hh.demo)h+=`<div class="card" style="margin-top:12px"><h4>磁盘备份与恢复（${Store.mode==='disk'?'自动快照 + 手动锁定':'离线模式不可用'}）</h4>
    <div class="row"><button id="bk-now" class="primary">立即锁定一份快照</button><button id="bk-refresh">刷新备份列表</button>
    <span class="muted small">自动/每日快照保留最近 20 个；手动锁定快照不自动清理；附件独立保存，不随快照清理删除；恢复前自动备份当前数据。</span></div>
    <div class="tblwrap" id="bk-list"><div class="empty">加载中…</div></div></div>`;
  h+=`<div class="card" style="margin-top:12px"><h4>完整备份（JSON，含附件）与导入 / 恢复</h4>
    <div class="row"><button id="ex-full" class="primary">导出完整 JSON 备份</button>
    <label class="btn">选择 JSON 备份文件（V0.2 或 V0.1）<input type="file" id="restoreFile" accept=".json,application/json" hidden></label></div>
    <p class="small muted">导出包含全部样本、流水、实验、附件（dataURL 内嵌）与审计记录，可用于换机/换浏览器恢复。导入 V0.1 备份会自动迁移结构并保留历史与附件；恢复为整库替换，恢复前先自动下载当前备份。</p></div>`;
  h+=`<div class="card" style="margin-top:12px"><h4>增量导入（ChatGPT 等生成的结构化 JSON）</h4>
    <p class="small muted">格式：<span class="mono">format:"${Lab.IMPORT_FORMAT}"</span>，<span class="mono">version:1</span>，必填唯一 <span class="mono">importId</span>；operations 中每项必须带全局唯一 <span class="mono">opId</span>。重复批次 / 重复 opId 会被拒绝，不会重复扣库存。先「验证并预览」→ 核对库存变化 →「确认导入」。</p>
    <textarea id="imp-text" style="min-height:130px" placeholder='{"format":"${Lab.IMPORT_FORMAT}","version":1,"importId":"2026-12-22-01","operations":[{"opId":"op-20261222-01","kind":"消耗","sampleId":"AD-P","volume":15,"reason":"WB 上样","exp":"WB-20261222-01"}]}'></textarea>
    <div class="row" style="margin-top:6px"><button id="imp-example">填入示例</button><button class="primary" id="imp-preview">验证并预览</button><button id="imp-apply" disabled>确认导入</button></div>
    <div id="imp-preview-box"></div>
    <details><summary>支持的操作类型与字段说明</summary><pre>操作类型（kind）：
· 消耗：{opId, kind:"消耗", sampleId, qty?, volume?, reason, exp?}
· 入库：{opId, kind:"入库", sampleId, qty?, volume?, reason, exp?}
· 盘点/确认到货：{opId, kind:"盘点", sampleId, qty?, volume?, concentration?, concentrationUnit?, reason}
· 纠正：{opId, kind:"纠正", txId, qtyDelta?, volumeDelta?, reason}
· 复苏/冻存/传代/收集/蛋白提取/RNA提取/逆转录/分装/稀释/加Loading：
  {opId, kind:"逆转录", sourceId, sourceQty?, sourceVolume?, reason, exp?, date?, products:[{id, qty?, unit?, volume?, concentration?, concentrationUnit?, line?, location?, note?}]}
  规则：复苏(冻存→活细胞，扣 sourceQty)；传代(活细胞→活细胞，sourceQty=0 保留原皿/1 关闭原皿)；分装(总体积=products 体积合计，或显式 sourceVolume)；逆转录(RNA→cDNA，sourceVolume=所用 RNA μL，产物浓度不自动继承)；加Loading(蛋白→待上样蛋白，sourceVolume=取用蛋白 μL，产物 volume=蛋白+Loading)。
示例见「填入示例」。</pre></details></div>`;
  h+=`<div class="card" style="margin-top:12px"><h4>科研状态摘要（交给 ChatGPT 用，避免上传整库）</h4>
    <div class="row"><button id="sum-gen" class="primary">生成摘要</button><button id="sum-copy">复制</button><button id="sum-dl">下载 .md</button></div>
    <textarea id="sum-text" style="min-height:170px;margin-top:8px" readonly placeholder="点击「生成摘要」"></textarea></div>`;
  h+='<div class="card" style="margin-top:12px"><h4>增量导入日志</h4>';
  if(!s.imports.length)h+='<p class="muted small">尚无增量导入记录。</p>';
  else h+='<div class="tblwrap"><table><thead><tr><th>时间</th><th>importId</th><th>操作ID</th></tr></thead><tbody>'+s.imports.slice().reverse().map(i=>`<tr><td class="small">${esc(fmtTime(i.time))}</td><td class="mono small">${esc(i.importId)}</td><td class="mono small">${esc((i.ops||[]).join(', '))}</td></tr>`).join('')+'</tbody></table></div>';
  h+='</div>';
  V.innerHTML=h;

  /* bindings */
  $('st-save').onclick=guard(async()=>{
    const sd=Number($('st-sd').value),ntc=Number($('st-ntc').value),vol=Number($('st-vol').value),qty=Number($('st-qty').value);
    if(![sd,ntc,vol,qty].every(Number.isFinite))throw Error('阈值必须为数字');
    await commit('修改提醒/质控阈值',s0=>{s0.settings={techSdLimit:sd,ntcCtLimit:ntc,lowVolume:vol,lowQty:qty};return s0});
  });
  if($('bk-now'))$('bk-now').onclick=guard(async()=>{
    openDialog('锁定一份手动快照','<label class="blk"><span>快照标签（便于以后识别，可空）</span><input id="bk-label" placeholder="如：WB 第一批完成 / 论文图 3 定稿"></label><p class="small muted">将同时生成：JSON 数据库快照（backups/）+ 完整科研备份包 ZIP（fullbackups/，含全部附件与 manifest 校验）。</p>',async()=>{
      const label=$('bk-label').value.trim()||'snapshot';
      const r=await Store.snapshot(label);
      const name=(r&&r.name)||r;
      toast('已锁定快照 '+name+(r&&r.full?'，并生成完整备份包 '+r.full.name:''));
      backupsLoaded=false;fullBackupsLoaded=false;dataPage();
    },'锁定');
  });
  if($('bk-refresh'))$('bk-refresh').onclick=guard(()=>{backupsLoaded=false;loadBackups()});
  if($('fb-now'))$('fb-now').onclick=guard(async()=>{
    openDialog('生成完整科研备份包（ZIP）','<label class="blk"><span>备份标签（便于识别，可空）</span><input id="fb-label" placeholder="如：WB 第一批完成 / 论文图 3 定稿"></label><p class="small muted">将打包当前数据库 + 全部附件 + manifest 校验信息（文件大小 / SHA-256），保存到数据目录 fullbackups/。</p>',async()=>{
      const label=$('fb-label').value.trim()||'backup';
      const r=await Store.fullBackup(label);
      toast('已生成完整备份包 '+r.name+'（'+r.files+' 个文件，附件 '+r.attachments+' 个，'+Math.max(1,Math.round(r.size/1024))+' KB）');
      fullBackupsLoaded=false;await loadFullBackups();refreshHealth();
    },'生成');
  });
  if($('fb-refresh'))$('fb-refresh').onclick=guard(()=>loadFullBackups());
  if($('restoreFullFile'))$('restoreFullFile').onchange=guard(async e=>{const f=e.target.files[0];e.target.value='';if(f)await importFullBackupFile(f)});
  $('ex-full').onclick=guard(exportFullBackup);
  $('restoreFile').onchange=guard(async e=>{const f=e.target.files[0];e.target.value='';if(f)await importBackupFile(f)});
  $('imp-example').onclick=()=>{
    const ex={format:Lab.IMPORT_FORMAT,version:1,importId:'demo-'+uid('imp'),operations:[
      {opId:uid('op'),kind:'盘点',sampleId:'AD-P',qty:1,volume:100,reason:'实物盘点示例（1 管 100 μL）'},
      {opId:uid('op'),kind:'消耗',sampleId:'AD-P',volume:40,reason:'示例：WB 上样取用（按实际用量修改）',exp:'WB-20261222-01'}
    ]};
    $('imp-text').value=JSON.stringify(ex,null,2);pendingImport=null;$('imp-apply').disabled=true;$('imp-preview-box').innerHTML='';
  };
  $('imp-preview').onclick=guard(()=>{
    let obj;try{obj=JSON.parse($('imp-text').value)}catch(err){throw Error('JSON 解析失败：'+err.message)}
    const p=Lab.previewImport(state,obj);
    pendingImport=obj;
    const dlt=(a,b)=>a==null&&b==null?'':(a==null?'（新增 '+(b==null?'未知':b)+'）':(a+' → '+(b==null?'未知':b)));
    $('imp-preview-box').innerHTML=`<div class="card" style="background:#f7fbfb"><b>批次 ${esc(p.importId)}</b> · ${p.ops.length} 个操作 · 待变更 ${p.changes.length} 条
      <div class="tblwrap"><table><thead><tr><th>样本</th><th>数量</th><th>体积 μL</th></tr></thead><tbody>${p.changes.map(c=>`<tr><td>${esc(c.sampleId)}${c.created?' <span class="chip info">新增</span>':''}</td><td>${esc(dlt(c.qtyBefore,c.qtyAfter))}</td><td>${esc(dlt(c.volumeBefore,c.volumeAfter))}</td></tr>`).join('')||'<tr><td colspan="3">无库存变化</td></tr>'}</tbody></table></div>
      <div class="small muted">确认后才会真正保存；此预览不会修改数据。</div></div>`;
    $('imp-apply').disabled=false;
  });
  $('imp-apply').onclick=guard(async()=>{
    if(!pendingImport)throw Error('请先「验证并预览」');
    const obj=pendingImport;
    if(!confirm('确认执行增量导入批次 '+obj.importId+'（'+obj.operations.length+' 个操作）？'))return;
    pendingImport=null;$('imp-apply').disabled=true;
    await commit('增量导入 '+obj.importId,s0=>Lab.applyImport(s0,obj));
    const ta=$('imp-text');if(ta)ta.value='';const box=$('imp-preview-box');if(box)box.innerHTML='';
  });
  $('sum-gen').onclick=()=>{$('sum-text').value=Lab.summary(state)};
  $('sum-copy').onclick=guard(async()=>{const t=$('sum-text');if(!t.value)t.value=Lab.summary(state);await navigator.clipboard.writeText(t.value);toast('已复制状态摘要')});
  $('sum-dl').onclick=()=>{const t=$('sum-text');if(!t.value)t.value=Lab.summary(state);download('L1CAM-状态摘要-'+today()+'.md',t.value,'text/markdown')};
  loadBackups(false);
  loadFullBackups();
  refreshHealth();
}
Object.assign(window.Actions,{
  downloadBackup:guard(async name=>{const txt=await Store.backupText(name);download(name,txt,'application/json')}),
  restoreBackup:guard(restoreBackup),
  downloadFullBackup:guard(async name=>{const blob=await Store.fullBackupBlob(name);download(name,blob,'application/zip');toast('已开始下载 '+name)}),
  restoreFullBackup:guard(restoreFullBackup),
});

/* ================= 路由视图注册 ================= */
window.Views={
  overview:Overview,
  inventory:Inventory,
  cells:cellsPage,
  sample:Sample,
  experiments:()=>expListPage('','实验档案','全部实验档案；WB 与 qPCR 共用同一档案入口，支持按状态与关键词筛选。'),
  wb:()=>expListPage('WB','WB 工作台','可视化泳道设计、计划 / 实际参数分离、确认实际消耗后才扣库存。'),
  qpcr:()=>expListPage('qPCR','qPCR 工作台','打开实验可记录逆转录、逐孔上样和 Ct。练习用的独立上样单仅保存在本机。'),
  exp:ExpPage,
  tasks:tasksPage,
  ledger:ledgerPage,
  data:dataPage,
};
})();
