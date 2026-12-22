/* 96 孔排板。选区与撤销只驻留在草稿界面，实验数据仍复用原 wells 格式。 */
(function(root){
'use strict';
const rows=[...'ABCDEFGH'], cols=Array.from({length:12},(_,i)=>i+1);
const all=rows.flatMap(r=>cols.map(c=>r+c)), ui=new WeakMap();
const blank=()=>({sample:'',gene:'',bioRep:'',kind:'',ct:null,ctStatus:'missing',exclude:false,excludeReason:''});
const measured=t=>!!t&&(Number.isFinite(t.ct)||t.ctStatus==='nd'||(t.ct===null&&!t.ctStatus&&!!(t.sample||t.gene||t.kind)));
const value=t=>Number.isFinite(t?.ct)?String(t.ct):measured(t)?'ND':'';
const norm=s=>String(s||'').trim().toUpperCase();
function rect(a,b){
  const [i,j]=[a[0],b[0]].sort(),[m,n]=[+a.slice(1),+b.slice(1)].sort((x,y)=>x-y);
  return all.filter(w=>w[0]>=i&&w[0]<=j&&+w.slice(1)>=m&&+w.slice(1)<=n);
}
function fill(wells,ids,edit,single){
  const next={...wells};
  for(const id of ids){
    const old=wells[id], t={...blank(),...old};
    if(!single&&measured(old)&&!edit.unlock)continue;
    if(single||edit.kind!=='keep')t.kind=edit.kind;
    if(single||edit.sample)t.sample=edit.sample;
    if(single||edit.gene)t.gene=edit.gene;
    if(single||edit.bioRep)t.bioRep=edit.bioRep;
    if(!single&&edit.sample&&edit.sample!==old?.sample&&!edit.bioRep)t.bioRep='';
    if(!t.bioRep&&t.sample&&!t.kind)t.bioRep=t.sample;
    if(single){
      for(const f of ['ct','ctStatus','exclude','excludeReason'])t[f]=edit[f];
    }
    if(!t.gene&&!t.sample&&!t.kind&&!t.exclude&&!measured(t))delete next[id];
    else next[id]=t;
  }
  return next;
}
function match(wells,records){
  return records.map(r=>{
    const t=wells[r.well], tags=[];
    const kind=/NO.?RT|NRT/i.test(r.task)?'NRT':/NTC|NO.?TEMPLATE/i.test(r.task)?'NTC':'';
    const skip=r.ctStatus==='missing';
    const extra=!t||!(t.sample||t.kind||t.gene);
    const mismatch=!extra&&((r.sample&&t.sample&&norm(r.sample)!==norm(t.sample))||
      (r.gene&&t.gene&&norm(r.gene)!==norm(t.gene))||(kind&&kind!==(t.kind||'')));
    const replace=measured(t)&&value(t)!==value(r);
    if(skip)tags.push('空值跳过');
    if(extra)tags.push('未排板');
    if(mismatch)tags.push('名称或类型不同');
    if(replace)tags.push('已有 '+value(t));
    if(r.omit||t?.exclude)tags.push('排除');
    const merged={...blank(),...t,ct:r.ct,ctStatus:r.ctStatus||''};
    if(!merged.sample&&!merged.kind)merged.sample=r.sample||'';
    if(!merged.gene)merged.gene=r.gene||'';
    if(extra&&!merged.kind)merged.kind=kind;
    if(!merged.bioRep&&merged.sample&&!merged.kind)merged.bioRep=merged.sample;
    if(r.omit||!merged.gene||(!merged.sample&&!merged.kind)){
      merged.exclude=true;
      merged.excludeReason=merged.excludeReason||(r.omit?'仪器标记 Omit':'缺样本或引物，待核对');
      if(!tags.includes('排除'))tags.push('排除');
    }
    return {r,t,merged,skip,extra,mismatch,replace,tags};
  });
}
const used=(item,opt)=>!item.skip&&(!item.extra||opt.extra)&&(!item.mismatch||opt.mismatch)&&(!item.replace||opt.replace);
const optList=xs=>[...new Set(xs.filter(Boolean))].map(s=>'<option value="'+esc(s)+'"></option>').join('');
const tint=s=>s==='L1CAM'?'#e1e3fc':s==='GAPDH'?'#ffe8c7':s?['#d5efea','#e3e6fb','#fce8d5','#ebdef4','#dceafa','#f6dfe6','#dfedd1','#fbefc8'][[...s].reduce((a,c)=>a*31+c.charCodeAt(0),0)&7]:'#fff';
function cell(w,t){
  const s=t.kind==='NRT'?'No-RT':t.kind||t.sample||'',g=t.gene||'',v=value(t);
  const desc=[w,s,g,t.bioRep,v&&'Ct '+v,t.exclude&&'排除 '+(t.excludeReason||'')].filter(Boolean).join(' · ');
  return `<button type="button" class="qp-well ${t.exclude?'qp-omit':''}" data-w="${w}" data-act="qpWell" data-id="${w}" title="${esc(desc)}" aria-label="${esc(desc)}" style="--sample:${tint(s)};--target:${tint(g)}"><span>${w}${t.exclude?' ×':''}<strong>${esc(v)}</strong></span><b>${esc(s)}</b><em>${esc(g)}</em></button>`;
}
function html(d,st){
  const hist=st.experiments.filter(e=>e.type==='qPCR').flatMap(e=>Object.values(e.wells||{})).concat(Object.values(d.wells));
  const cards=st.samples.filter(s=>s.type==='cDNA'&&s.status==='实存');
  const choices=optList([...cards.map(s=>s.cell),...cards.map(s=>s.id),...hist.map(t=>t.sample)]);
  const primers=optList(['L1CAM','GAPDH',d.reference,...hist.map(t=>t.gene)]);
  return `<section id="qplate">
  <div class="qp-line"><h3>qPCR 排板与结果 <small>96 孔</small></h3>
  <button id="qp-map">导出排板 CSV</button><button class="primary" id="qp-upload">↑ 导入仪器结果</button>
  <input hidden type="file" id="qp-file" accept=".xls,.xlsx,.csv,.tsv,.txt"></div>
  <div class="qp-line qp-top"><label>内参 <input id="qp-ref" list="qp-genes" value="${esc(d.reference||'')}" placeholder="GAPDH"></label>
  <label>校准样本 <input id="qp-ctrl" list="qp-samples" value="${esc(d.control||'')}" placeholder="样本名"></label>
  <span class="muted small">支持拖入 XLS、XLSX、CSV 或 TSV</span>
  <button id="qp-paste">粘贴 Ct 表</button></div>
  <div id="qp-input" hidden><textarea id="qp-ct" rows="4" placeholder="从 Excel 复制带表头的 Well、Ct 两列或整张结果表"></textarea><button id="qp-parse">预览粘贴内容</button></div>
  <div id="qp-preview" hidden></div>
  <div class="qp-panel">
  <div class="qp-line qp-tools"><b id="qp-count" aria-live="polite"></b><span class="muted small">拖动框选 · 点行列全选 · Ctrl / ⌘ 加选 · Shift 连选</span>
  <button id="qp-none">取消选择</button><button id="qp-undo">撤销上一步</button></div>
  <div class="qp-form">
  <label>样本<input id="qw-sample" list="qp-samples" autocomplete="off"></label>
  <label>引物 / 靶标<input id="qw-gene" list="qp-genes" autocomplete="off"></label>
  <label>生物学样本编号<input id="qw-bio" placeholder="默认与样本名相同"></label>
  <label>孔类型<select id="qw-kind"><option value="keep">保持原样</option><option value="">样本</option><option value="NTC">NTC</option><option value="NRT">No-RT</option></select></label>
  <button id="qp-fill" class="primary" data-act="qpApplyWell">应用到选区</button></div>
  <datalist id="qp-samples">${choices}</datalist><datalist id="qp-genes">${primers}</datalist>
  <div class="qp-line qp-fast"><span>常用引物</span><button data-gene="L1CAM">L1CAM</button><button data-gene="GAPDH">GAPDH</button>
  <span id="qp-tip" class="small muted"></span><button id="qp-clear">清空选中孔</button></div>
  <div class="qp-line qp-one" id="qp-one" hidden>
  <label>Ct <input type="number" min="0" step="any" id="qw-ct" placeholder="待录入"></label>
  <label><input type="checkbox" id="qw-nd">未检出 ND</label>
  <label><input type="checkbox" id="qw-exclude">排除计算</label>
  <input id="qw-exreason" placeholder="排除原因" aria-label="排除原因"></div>
  <label id="qp-lock" hidden><input type="checkbox" id="qp-unlock">允许更改已有 Ct / ND 孔的排板信息</label>
  <div class="qp-scroll"><div class="qp-grid" aria-label="96 孔排板">
  <button data-axis="*" aria-label="选择全板">全</button>${cols.map(c=>'<button data-axis="'+c+'">'+c+'</button>').join('')}
  ${rows.map(r=>'<button data-axis="'+r+'">'+r+'</button>'+cols.map(c=>cell(r+c,d.wells[r+c]||{})).join('')).join('')}</div></div>
  <div class="qp-foot small muted">每孔上行为样本，下行为引物，右上角为 Ct。× 表示已排除。相同样本、引物和生物学编号按技术复孔汇总，独立样本请分别填编号。排板和导入只改草稿，核对后点「保存实验」。</div>
  </div></section>`;
}

function bind(d,env){
  const box=$('qplate'),grid=box.querySelector('.qp-grid'),nodes=[...grid.querySelectorAll('[data-w]')];
  const u=ui.get(d)||{sel:new Set(),anchor:null,undo:null,scroll:0};
  ui.set(d,u);
  const field=n=>$('qw-'+n);
  const run=fn=>async e=>{try{await fn(e)}catch(err){toast(err.message||String(err),'error')}};
  const current=()=>box.isConnected&&env.current();
  const changed=msg=>{u.scroll=box.querySelector('.qp-scroll').scrollLeft;env.change();toast(msg)};
  box.querySelector('.qp-scroll').scrollLeft=u.scroll;
  function paint(final){
    const sel=u.sel, n=sel.size, ids=all.filter(w=>sel.has(w));
    for(const node of nodes)node.setAttribute('aria-pressed',String(sel.has(node.dataset.w)));
    const area=n>1&&rect(ids[0],ids.at(-1)).length===n&&rect(ids[0],ids.at(-1)).every(w=>sel.has(w));
    $('qp-count').textContent=n?'已选 '+n+' 孔'+(n===1?' · '+ids[0]:area?' · '+ids[0]+'–'+ids.at(-1):''):'尚未选孔';
    if(!final)return;
    const one=n===1, t=one?d.wells[ids[0]]||blank():blank();
    for(const k of ['sample','gene','bioRep']){const f=field(k==='bioRep'?'bio':k);f.value=t[k]||'';f.placeholder=k==='bioRep'?'默认同样本名':one?(k==='gene'?'如 L1CAM':'输入或选择'):'留空保持原值'}
    field('kind').value=one?t.kind||'':'keep';
    field('kind').options[0].disabled=one;
    field('ct').value=Number.isFinite(t.ct)?t.ct:'';
    field('nd').checked=field('ct').disabled=value(t)==='ND';
    field('exclude').checked=!!t.exclude;field('exreason').value=t.excludeReason||'';
    $('qp-one').hidden=!one;
    const count=ids.filter(w=>measured(d.wells[w])).length;
    $('qp-lock').hidden=one||!count;$('qp-unlock').checked=false;
    $('qp-tip').textContent=one?'可单独编辑 Ct 和排除原因':count?'已保护 '+count+' 个有结果的孔':'可先按行填样本，再按列填引物。留空不改。';
    $('qp-fill').disabled=$('qp-none').disabled=$('qp-clear').disabled=!n;
    $('qp-fill').textContent=one?'应用到该孔':n?'应用到 '+n+' 孔':'应用到选区';
    $('qp-undo').disabled=!u.undo;
  }
  function select(ids,base,remove){
    u.sel=new Set(base);
    for(const w of ids)if(remove)u.sel.delete(w);else u.sel.add(w);
  }
  let drag=null;
  grid.onpointerdown=e=>{
    const b=e.target.closest('[data-w]');if(!b||e.button!==0||drag)return;
    e.preventDefault();
    const w=b.dataset.w, add=e.ctrlKey||e.metaKey, start=e.shiftKey&&u.anchor||w;
    drag={id:e.pointerId,start,base:add?new Set(u.sel):[],old:u.sel,remove:add&&u.sel.has(w),end:w};
    grid.setPointerCapture(e.pointerId);
    select(rect(start,w),drag.base,drag.remove);paint(false);
  };
  grid.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const w=document.elementFromPoint(e.clientX,e.clientY)?.closest('#qplate [data-w]')?.dataset.w;
    if(w&&drag.end!==w){drag.end=w;select(rect(drag.start,w),drag.base,drag.remove);paint(false)}
  };
  grid.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    grid.onpointermove(e);u.anchor=drag.start;drag=null;paint(true);
  };
  grid.onlostpointercapture=grid.onpointercancel=e=>{if(drag&&drag.id===e.pointerId){u.sel=drag.old;drag=null;paint(true)}};
  grid.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const axis=b.dataset.axis,w=b.dataset.w;
    if(!axis&&(!w||e.detail))return;
    const ids=axis?all.filter(i=>axis==='*'||i[0]===axis||i.slice(1)===axis):rect(e.shiftKey&&u.anchor||w,w);
    const add=e.ctrlKey||e.metaKey;
    select(ids,add?u.sel:[],add&&ids.every(i=>u.sel.has(i)));u.anchor=e.shiftKey&&u.anchor||ids[0];paint(true);
  };
  $('qp-none').onclick=()=>{u.sel.clear();u.anchor=null;paint(true)};
  for(const b of box.querySelectorAll('[data-gene]'))b.onclick=()=>{field('gene').value=b.dataset.gene};
  field('nd').onchange=()=>{field('ct').disabled=field('nd').checked;if(field('nd').checked)field('ct').value=''};
  function saveWells(next){
    const diff=all.filter(w=>JSON.stringify(next[w])!==JSON.stringify(d.wells[w]));
    if(!diff.length)return toast('没有需要修改的孔');
    if(diff.some(w=>measured(d.wells[w]))&&!confirm('选区内已有测量结果，确定修改这些孔吗？'))return;
    u.undo={wells:d.wells};d.wells=next;changed('已更新 '+diff.length+' 孔 · 草稿');
  }
  $('qp-fill').onclick=run(()=>{
    if(!u.sel.size)return;
    const read=n=>field(n).value.trim();
    const edit={sample:read('sample'),gene:read('gene'),bioRep:read('bio'),kind:read('kind'),unlock:$('qp-unlock').checked};
    if(u.sel.size===1){
      const raw=read('ct'), nd=field('nd').checked;
      if(field('ct').validity.badInput||raw&&(!Number.isFinite(+raw)||+raw<0))throw Error('请输入有效的非负 Ct');
      Object.assign(edit,{ct:nd||!raw?null:+raw,ctStatus:nd?'nd':raw?'':'missing',exclude:field('exclude').checked,excludeReason:read('exreason')});
      const prev=d.wells[[...u.sel][0]];
      if(prev&&edit.sample!==prev.sample&&edit.bioRep===prev.sample)edit.bioRep=edit.sample;
    }else if(!edit.sample&&!edit.gene&&!edit.bioRep&&edit.kind==='keep')throw Error('请填写要应用的样本、引物或孔类型');
    saveWells(fill(d.wells,u.sel,edit,u.sel.size===1));
  });
  box.querySelector('.qp-form').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.target.tagName==='INPUT'){e.preventDefault();$('qp-fill').click()}};
  $('qp-clear').onclick=()=>{
    if(!confirm('清空选中 '+u.sel.size+' 孔的排板及 Ct？仅修改当前草稿。'))return;
    const next={...d.wells};for(const w of u.sel)delete next[w];saveWells(next);
  };
  $('qp-undo').onclick=()=>{
    if(!u.undo)return;
    const {wells,added,prior,after}=u.undo;
    d.wells=wells;
    if(added)d.files=d.files.filter(f=>f.id!==added);
    if(prior)for(const key of Object.keys(prior))if(d[key]===after[key])d[key]=prior[key];
    u.undo=null;changed('已撤销上一步排板或导入');
  };
  $('qp-map').onclick=()=>{
    const quote=v=>'"'+String(v||'').replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
    const lines=all.map(w=>{const t=d.wells[w]||{};return [w,t.sample,t.gene,t.bioRep,t.kind||((t.sample||t.gene)?'UNKNOWN':''),value(t),t.exclude?'1':'0'].map(quote).join(',')});
    download(d.id+'-排板.csv','\uFEFFWell Position,Sample Name,Target Name,BioSample,Task,Ct,Omit\r\n'+lines.join('\r\n'),'text/csv;charset=utf-8');
  };
  paint(true);
  const preview=$('qp-preview');
  let seq=0;
  async function inspect(file){
    const ticket=++seq;
    preview.hidden=false;preview.textContent='正在本机读取…';
    try{
      const data=file?await QpcrReader.read(file):QpcrReader.parse($('qp-ct').value);
      if(!current()||seq!==ticket)return;
      const items=match(d.wells,data.rows), count=k=>items.filter(i=>!i.skip&&i[k]).length;
      const active=items.filter(i=>!i.skip);
      if(!active.length)throw Error('未找到有数值或明确标为 ND 的孔，草稿未修改');
      const options=[['extra','接收未排板孔，沿用文件中的名称'],['mismatch','名称或类型不同，仍按孔位导入并保留排板名称'],['replace','覆盖已有的不同 Ct 或 ND']];
      preview.innerHTML=`<b>导入预览 · ${esc(file?.name||'粘贴的结果')} ${esc(data.sheet||'')}</b>
      <p>${active.length} 孔有结果（含 ${active.filter(i=>i.r.ctStatus==='nd').length} 个 ND），跳过 ${items.length-active.length} 个空值。缺少必要标签的孔将排除计算。</p>
      ${(data.warnings||[]).map(w=>'<p class="warn">'+esc(w)+'</p>').join('')}
      ${options.filter(([k])=>count(k)).map(([k,title])=>'<label><input type="checkbox" id="qp-opt-'+k+'">'+title+'（'+count(k)+' 孔）</label>').join('')}
      <div class="qp-review"><table><thead><tr><th>孔</th><th>原排板</th><th>仪器样本 / 引物</th><th>Ct</th><th>处理</th></tr></thead><tbody>
      ${items.map(i=>'<tr><td>'+i.r.well+'</td><td>'+esc([i.t?.sample||i.t?.kind,i.t?.gene].filter(Boolean).join(' / ')||'—')+'</td><td>'+esc([i.r.sample,i.r.gene].filter(Boolean).join(' / ')||'—')+'</td><td>'+esc(value(i.r)||'—')+'</td><td></td></tr>').join('')}</tbody></table></div>
      <div class="qp-line"><select id="qp-source" aria-label="数据性质"><option value="实测">实测</option><option value="模拟">模拟 / 排练</option></select><span id="qp-note" class="small"></span>
      <button class="primary" id="qp-accept"></button><button id="qp-close">取消</button></div>`;
      $('qp-source').value=d.dataKind==='模拟'?'模拟':'实测';
      const moving=()=>['计划中','样本准备中'].includes(d.status)&&$('qp-source').value==='实测';
      let accepted;
      function check(){
        const opt=Object.fromEntries(options.map(([k])=>[k,$('qp-opt-'+k)?.checked]));
        accepted=items.filter(i=>used(i,opt));
        const trs=preview.querySelectorAll('tbody tr');
        items.forEach((i,j)=>{
          const ok=used(i,opt);
          trs[j].classList.toggle('qp-skip',!ok);
          trs[j].lastElementChild.textContent=[ok?'导入':'跳过',...i.tags].join(' · ');
        });
        $('qp-note').textContent=(moving()?'草稿将转为执行中。':'')+(file?'原文件随实验保存。':'请填写原始数据来源。')+'同名样本默认按同一生物学编号处理。';
        $('qp-accept').disabled=!accepted.length;$('qp-accept').textContent='导入 '+accepted.length+' 孔到草稿';
      }
      preview.onchange=check;check();
      $('qp-close').onclick=()=>{seq++;preview.hidden=true;preview.replaceChildren()};
      $('qp-accept').onclick=run(async e=>{
        const btn=e.currentTarget, chosen=accepted,kind=$('qp-source').value,move=moving();
        if(!chosen.length||!current())return;
        if(chosen.some(i=>i.replace||i.mismatch)&&!confirm('含名称不一致或将覆盖已有结果的孔。确认按孔位导入？'))return;
        btn.disabled=true;
        try{
          let added;
          if(file){
            const sha=await ZipB.sha256Hex(await file.arrayBuffer());
            if(!(d.files||[]).some(f=>f.sha256===sha)){
              added=await env.attach(file);added.role='原始仪器导出';
            }
          }
          if(!current()||seq!==ticket||chosen!==accepted)throw Error('预览或页面已变，请重新核对后导入');
          const next={...d.wells};for(const i of chosen)next[i.r.well]=i.merged;
          const prior={status:d.status,dataKind:d.dataKind,dataSource:d.dataSource};
          const after={...prior,dataKind:kind};
          if(move)after.status='执行中';
          if(file)after.dataSource=[...new Set([...(d.dataSource||'').split('；'),file.name].filter(Boolean))].join('；');
          u.undo={wells:d.wells,added:added?.id,prior,after};
          if(added)d.files=[...(d.files||[]),added];
          Object.assign(d,after,{wells:next});
          changed('已导入 '+chosen.length+' 孔到草稿，请核对后保存实验');
        }finally{btn.disabled=false}
      });
    }catch(e){if(current()&&ticket===seq)preview.textContent='未导入 · '+e.message}
  }
  $('qp-upload').onclick=()=>$('qp-file').click();
  $('qp-file').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)inspect(f)};
  $('qp-paste').onclick=()=>{$('qp-input').hidden=!$('qp-input').hidden};
  $('qp-parse').onclick=()=>inspect(null);
  box.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();box.classList.add('qp-drop')}};
  box.ondragleave=e=>{if(!box.contains(e.relatedTarget))box.classList.remove('qp-drop')};
  box.ondrop=e=>{e.preventDefault();box.classList.remove('qp-drop');if(e.dataTransfer.files.length!==1)return toast('请每次导入一个结果文件','error');inspect(e.dataTransfer.files[0])};
}
root.QpcrPlate={html,bind,rect,fill,match,used};
})(typeof window!=='undefined'?window:globalThis);
