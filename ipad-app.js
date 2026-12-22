'use strict';
/* L1CAM Lab Manager · iPad 本地版应用层
   在 views.js 之后加载：覆盖「数据管理」页为三导出 + 恢复/合并入口，并负责备份提醒、PWA 注册。
   不联网、不调用 AI、不向任何服务器上传数据；数据只在当前浏览器的 IndexedDB。 */
(function(){
  const V=$('view');
  const ipadGuard=fn=>async(...a)=>{try{return await fn(...a)}catch(err){toast(err.message||String(err),'error');try{console.warn('[iPad 操作未完成]',err&&err.message?err.message:err)}catch{}}};
  const pad2=n=>String(n).padStart(2,'0');
  function stamp(){const d=new Date();return d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+'-'+pad2(d.getHours())+pad2(d.getMinutes())+pad2(d.getSeconds())}
  const clone=o=>JSON.parse(JSON.stringify(o));
  const arrBuf=file=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error||Error('读取文件失败'));r.readAsArrayBuffer(file)});

  /* ---------------- 导出元信息（锚点、上次导出、提醒） ---------------- */
  async function getExMeta(){ return (await Store.metaGet('exportMeta'))||{}; }
  async function setExMeta(patch){ const cur=await getExMeta(); const next=Object.assign({},cur,patch); await Store.metaPut('exportMeta',next); return next; }
  function reminder(ex,rev){
    if(!ex||!ex.lastFullBackupAt) return {due:true,text:'尚未导出过完整备份。请到「数据管理」导出完整备份（ZIP），并保存到 iPad「文件」App。'};
    const days=(Date.now()-Date.parse(ex.lastFullBackupAt))/86400000;
    if(days>=7) return {due:true,text:'距离上次完整备份已 '+Math.floor(days)+' 天。浏览器数据可能被系统清理，请导出完整备份。'};
    const n=rev-(ex.lastFullBackupRevision||0);
    if(n>=30) return {due:true,text:'已有 '+n+' 次修订未做完整备份（上次备份 revision '+ex.lastFullBackupRevision+'）。请导出完整备份。'};
    return {due:false,text:'完整备份：'+fmtTime(ex.lastFullBackupAt)+'（revision '+(ex.lastFullBackupRevision||0)+'）'};
  }

  /* ---------------- 导出 1：最新科研状态（Markdown） ---------------- */
  function buildStatusMd(s,rev,ex){
    const L=[];
    const pack=p=>p.unknown?(p.n?p.n+'+未知':'未知'):String(p.n);
    const vol=v=>v?(' / '+v+' μL'):'';
    const clean=t=>String(t==null?'':t).replace(/\s+/g,' ').trim();
    L.push('# L1CAM 科研状态摘要（iPad 导出）','');
    L.push('- 导出时间：'+new Date().toLocaleString('zh-CN',{hour12:false}));
    L.push('- 数据修订版本：revision '+rev+' · 数据结构 V'+(s.version||2));
    L.push('- 来源：iPad 实验工作台（浏览器本机 IndexedDB；不联网）');
    L.push('- 说明：只汇总本机已录入内容；「未知 / 待核实」单列，不能当作 0、阴性或已完成。','');
    L.push('## 1. 当前库存（仅实存；待到货单列）','');
    const cs=Lab.cellSummary(s);
    if(cs.length){
      L.push('| 细胞株 | 活细胞 | 冻存 | 蛋白 | 待上样 | RNA | cDNA | 沉淀 | 待到货 |','|---|---|---|---|---|---|---|---|---|');
      for(const c of cs) L.push('| '+c.cell+(c.name&&c.name!==c.cell?' ('+c.name+')':'')+' | '+pack(c.live)+' | '+pack(c.frozen)+' | '+pack(c.protein)+vol(c.protein.vol)+' | '+pack(c.loaded)+' | '+pack(c.rna)+vol(c.rna.vol)+' | '+pack(c.cdna)+vol(c.cdna.vol)+' | '+pack(c.pellet)+' | '+c.pending+' |');
    } else L.push('（尚无样本记录）');
    L.push('','### 样本明细（实存 / 待到货）','');
    const live=s.samples.filter(x=>x.status==='实存'||x.status==='待到货');
    if(live.length){
      for(const x of live){
        const isPro=(x.type==='蛋白'||x.type==='待上样蛋白');
        const parts=['**'+x.id+'**'];
        if(isPro){
          const a=x.attrs||{};
          parts.push('名称 '+Lab.proteinName(s,x),'细胞 '+x.cell,'类型 '+x.type,'状态 '+x.status,(x.qty==null?'数量未知':x.qty+' '+(x.unit||'')));
          if(x.volume!=null) parts.push(x.volume+' μL'); else parts.push('体积未知');
          if(a.denatTemp) parts.push('变性 '+a.denatTemp+(a.denatTime?' '+a.denatTime+' min':'')); else parts.push('变性温度未知');
          if(a.bcaConc!=null) parts.push('BCA 原始浓度 '+a.bcaConc+' '+(a.bcaUnit||'μg/μL'));
          parts.push('最终上样浓度 '+(x.concentration!=null?x.concentration+' '+(x.concentrationUnit||'μg/μL'):'未知'));
          parts.push('Loading '+(a.loading||'未知'));
        }else{
          parts.push('细胞 '+x.cell,'类型 '+x.type,'状态 '+x.status,(x.qty==null?'数量未知':x.qty+' '+(x.unit||'')));
          if(x.volume!=null) parts.push(x.volume+' μL');
          else if(Lab.LIQUID&&Lab.LIQUID.indexOf(x.type)>=0) parts.push('体积未知');
          if(x.concentration!=null) parts.push(x.concentration+' '+(x.concentrationUnit||''));
        }
        if(x.sourceId) parts.push('来源 '+x.sourceId);
        if(x.note) parts.push('备注 '+clean(x.note));
        L.push('- '+parts.join(' · '));
      }
    } else L.push('（无）');

    L.push('','## 2. 已确认实验结果','');
    const conf=s.experiments.filter(e=>e.dataKind==='实测'&&e.result&&String(e.result).trim());
    if(conf.length){
      for(const e of conf) L.push('- **'+e.id+'** '+e.type+' · '+e.title+' · '+(e.date||'日期未填')+' · '+e.status+' · 实测 · 来源：'+(e.dataSource||'未填')+' · 结果：'+clean(e.result).slice(0,300)+(e.conclusion?' · 结论：'+clean(e.conclusion).slice(0,200):''));
    } else L.push('（暂无已确认的实测结果：必须是「实测」且已填写结果；计划、进行中、模拟数据不计入。）');

    L.push('','## 3. 在研实验（计划中 / 样本准备中 / 执行中 / 待分析 / 待复核）','');
    const run=s.experiments.filter(e=>!['已完成','失败','已归档'].includes(e.status));
    if(run.length){
      for(const e of run) L.push('- **'+e.id+'** '+e.type+' · '+e.title+' · '+e.status+' · '+(e.date||'日期未填')+(e.exp?' · 任务 '+e.exp:'')+(e.result?' · 已有结果文字：'+clean(e.result).slice(0,160):'')+(e.next?' · 下一步：'+clean(e.next).slice(0,160):''));
    } else L.push('（无）');

    L.push('','## 4. 研究任务','');
    if(s.tasks.length){
      for(const t of s.tasks) L.push('- **'+t.id+'** '+t.title+' · '+(t.status||'')+(t.question?' · 问题：'+clean(t.question).slice(0,160):'')+(t.progress?' · 进度：'+clean(t.progress).slice(0,200):'')+(t.gaps?' · 缺口：'+clean(t.gaps).slice(0,200):''));
    } else L.push('（尚无研究任务）');

    L.push('','## 5. 待办事项与下一步','');
    const todos=[];
    for(const e of s.experiments){ if(e.next&&String(e.next).trim()) todos.push('- 实验 '+e.id+'（'+e.title+'）下一步：'+clean(e.next).slice(0,240)); }
    for(const e of s.experiments){ if(['计划中','样本准备中'].includes(e.status)) todos.push('- 实验 '+e.id+' 尚未执行（'+e.title+'，'+e.status+'）'); }
    for(const t of s.tasks){ if(t.next&&String(t.next).trim()) todos.push('- 任务 '+t.id+' 下一步：'+clean(t.next).slice(0,240)); if(t.gaps&&String(t.gaps).trim()&&t.status!=='已完成') todos.push('- 任务 '+t.id+' 待补缺口：'+clean(t.gaps).slice(0,240)); }
    L.push(todos.length?todos.join('\n'):'（暂无明确记录的待办）');

    L.push('','## 6. 未知 / 待核实信息（不能当作 0 或阴性）','');
    const unk=[];
    for(const x of s.samples){
      if(['耗尽','作废','报废','丢失'].includes(x.status)) continue;
      if(x.qty==null) unk.push('- 样本 '+x.id+' 数量未知');
      if(x.volume==null&&Lab.LIQUID&&Lab.LIQUID.indexOf(x.type)>=0) unk.push('- 样本 '+x.id+' 体积未知');
      if(x.concentration==null&&['RNA','cDNA','蛋白'].includes(x.type)) unk.push('- 样本 '+x.id+' 浓度未记录');
      if(x.dataStatus==='待核实') unk.push('- 样本 '+x.id+' 数据状态待核实');
    }
    for(const a of Lab.alerts(s)){ if(a.level!=='warn'&&a.msg) unk.push('- '+clean(a.msg)); }
    const seen=new Set(); const unk2=unk.filter(x=>{if(seen.has(x))return false;seen.add(x);return true});
    L.push(unk2.length?unk2.slice(0,80).join('\n'):'（无）');

    L.push('','## 7. 最新修订与导出信息','');
    L.push('- 修订版本：revision '+rev+'；数据 updatedAt：'+(s.updatedAt||'—'));
    L.push('- 审计记录条数：'+(s.audit||[]).length+'；最近 5 条：');
    for(const a of (s.audit||[]).slice(-5).reverse()) L.push('  - '+(a.time||'')+' · '+(a.kind||'')+(a.reason?' · '+clean(a.reason).slice(0,160):''));
    L.push('- 上次完整备份：'+(ex&&ex.lastFullBackupAt?fmtTime(ex.lastFullBackupAt)+'（revision '+(ex.lastFullBackupRevision||0)+'）':'尚未备份 —— 请尽快导出完整备份'));

    L.push('','## 8. 科研数据健康检查（只读检查清单，不代表数据被修改）','');
    const hc=Lab.healthCheck(s,{lastBackupAt:(ex&&ex.lastFullBackupAt)||null});
    if(!hc.total) L.push('（未发现待核查项）');
    else{
      L.push('需处理 '+hc.warnTotal+' 条 · 待核实 / 提示 '+(hc.total-hc.warnTotal)+' 条；处理入口：iPad 应用「实验总览 → 科研数据健康检查」。','');
      for(const g of hc.groups){
        if(!g.count) continue;
        L.push('### '+g.title+'（'+g.count+'）','');
        for(const it of g.items.slice(0,40)) L.push('- '+[it.sampleId,it.expId,it.msg].filter(Boolean).join(' · ')+(it.volume>0&&g.id==='unlinked'&&it.remaining!=null?'（未分配 '+it.remaining+' μL）':''));
        if(g.items.length>40) L.push('- …另有 '+(g.count-40)+' 条');
        L.push('');
      }
    }
    return L.join('\n');
  }

  async function exportStatus(){
    const ex=await getExMeta(), now=new Date().toISOString();
    const md=buildStatusMd(state,revision,ex);
    download('L1CAM-科研状态-'+stamp()+'.md',md,'text/markdown;charset=utf-8');
    await setExMeta({lastStatusExportAt:now,lastStatusRevision:revision});
    toast('已导出最新科研状态（Markdown）：'+(md.length/1024).toFixed(1)+' KB，可发给 ChatGPT 分析');
    refreshIpadChrome();
  }

  /* ---------------- 导出 2：新增 / 修订记录（增量 JSON，可去重合并） ---------------- */
  const DELTA_KEYS=['samples','transactions','operations','experiments','tasks','imports'];
  function anchorSnapshot(s,rev,at){
    const o={at,revision:rev,auditLast:''};
    for(const k of DELTA_KEYS) o[k]=clone(s[k]||[]);
    for(const a of (s.audit||[])){ if(String(a.time||'')>o.auditLast) o.auditLast=String(a.time||'') }
    return o;
  }
  function diffList(list,oldList){
    const old=new Map((oldList||[]).map(x=>[x.id,JSON.stringify(x)]));
    const created=[],updated=[];
    for(const x of (list||[])){
      if(!old.has(x.id)) created.push(x);
      else if(old.get(x.id)!==JSON.stringify(x)) updated.push(x);
    }
    return {created,updated};
  }
  function buildDelta(s,rev,anchor){
    const A=anchor||{samples:[],transactions:[],operations:[],experiments:[],tasks:[],imports:[],auditLast:''};
    const d={format:'l1cam-delta',version:1,exportId:'delta-'+stamp().replace(/-/g,'')+'-'+Math.random().toString(36).slice(2,8),
      exportedAt:new Date().toISOString(),baseRevision:anchor?(anchor.revision||0):0,revision:rev,since:anchor?(anchor.at||null):null,
      counts:{},records:{}};
    let total=0;
    for(const k of DELTA_KEYS){
      const r=diffList(s[k]||[],A[k]||[]);
      d.records[k]={created:r.created,updated:r.updated};
      d.counts[k]={created:r.created.length,updated:r.updated.length};
      total+=r.created.length+r.updated.length;
    }
    const auditNew=(s.audit||[]).filter(a=>String(a.time||'')>String(A.auditLast||''));
    d.counts.audit=auditNew.length; d.records.audit=auditNew;
    d.totalRecords=total;
    return d;
  }
  async function exportDelta(){
    const ex=await getExMeta(), now=new Date().toISOString();
    const anchor=ex.deltaAnchor||null;
    const d=buildDelta(state,revision,anchor);
    download('L1CAM-新增记录-'+stamp()+'.json',JSON.stringify(d,null,2),'application/json');
    await setExMeta({lastDeltaExportAt:now,lastDeltaRevision:revision,deltaAnchor:anchorSnapshot(state,revision,now)});
    toast('已导出增量记录（'+(d.totalRecords)+' 条新增/修订'+(anchor?'':'；首次导出含全部已有记录')+'），可用于更新科研总库');
    refreshIpadChrome();
  }
  function mergeDelta(baseState,delta){
    if(!delta||delta.format!=='l1cam-delta'||delta.version!==1||!delta.records) throw Error('不是有效的增量记录文件（需要 format=l1cam-delta, version=1）');
    const s=Lab.clone(baseState);
    const stats={created:0,updated:0,skipped:0};
    for(const k of DELTA_KEYS){
      if(!Array.isArray(s[k])) s[k]=[];
      const list=s[k], byId=new Map(list.map((x,i)=>[x.id,i]));
      const inc=delta.records[k]||{created:[],updated:[]};
      const applyOne=(x,preferNewer)=>{
        if(!x||!x.id) return 'skipped';
        const i=byId.get(x.id);
        if(i==null){ list.push(Lab.clone(x)); byId.set(x.id,list.length-1); return 'created'; }
        if(JSON.stringify(list[i])===JSON.stringify(x)) return 'skipped';
        if(preferNewer){ const a=String(list[i].updatedAt||''),b=String(x.updatedAt||''); if(a&&(!b||b<a)) return 'skipped'; }
        list[i]=Lab.clone(x); return 'updated';
      };
      /* 无论 created 还是 updated：本机已有同编号记录时，若本机 updatedAt 更新则跳过（避免用旧批次快照回退新数据） */
      for(const x of (inc.created||[])) stats[applyOne(x,true)]++;
      for(const x of (inc.updated||[])) stats[applyOne(x,true)]++;
    }
    Lab.validate(s);
    return {state:s,stats};
  }
  async function importDeltaFile(file){
    let delta; try{ delta=JSON.parse(await file.text()) }catch(e){ throw Error('增量记录文件不是有效 JSON：'+e.message) }
    if(!delta||delta.format!=='l1cam-delta') throw Error('这不是「新增实验记录」增量文件（format 应为 l1cam-delta）');
    const ex=await getExMeta(); const applied=ex.appliedDeltas||{};
    if(delta.exportId&&applied[delta.exportId]) throw Error('该增量批次（'+delta.exportId+'）已于 '+fmtTime(applied[delta.exportId])+' 导入过；按编号去重，无需重复导入');
    const pre=mergeDelta(state,delta);
    if(!pre.stats.created&&!pre.stats.updated){ toast('该增量文件没有新的记录（全部已存在或内容相同）'); return; }
    if(!confirm('合并增量记录？\n新增 '+pre.stats.created+' 条，更新 '+pre.stats.updated+' 条，相同跳过 '+pre.stats.skipped+' 条。\n将按唯一编号去重合并到本机库（不会删除本机已有记录）。')) return;
    let stats=pre.stats;
    await commit('合并增量记录 '+(delta.exportId||''),s0=>{ const r=mergeDelta(s0,delta); stats=r.stats; return r.state; });
    const applied2=Object.assign({},applied); if(delta.exportId) applied2[delta.exportId]=new Date().toISOString();
    await setExMeta({appliedDeltas:applied2});
    toast('已合并增量：新增 '+stats.created+'，更新 '+stats.updated+'，跳过 '+stats.skipped);
  }

  /* ---------------- 导出 3：完整科研备份（ZIP：database.json + attachments + manifest/SHA-256） ---------------- */
  async function buildFullZip(label){
    const s=state,rev=revision,createdAt=new Date().toISOString();
    const dbBuf=ZipB.toU8(JSON.stringify({revision:rev,state:s,updatedAt:createdAt}));
    const entries=[{name:'manifest.json',data:new Uint8Array(0),mtime:createdAt},{name:'database.json',data:dbBuf,mtime:createdAt}];
    const files=[{path:'database.json',size:dbBuf.length,sha256:await ZipB.sha256Hex(dbBuf)}];
    const recs=await Store.listFileRecs();
    const have=new Set(recs.map(r=>r.meta.id));
    const missing=[];
    for(const e of s.experiments||[]) for(const f of (e.files||[])) if(f&&f.id&&!f.data&&!have.has(f.id)) missing.push(e.id+' / '+(f.name||f.id));
    if(missing.length) throw Error('有 '+missing.length+' 个附件在本机缺失（'+missing.slice(0,3).join('；')+' 等），无法生成完整备份；请先在对应实验里重新上传该附件');
    const atts=[];
    for(const r of recs){
      const meta=r.meta||{}; const file=String(meta.file||((meta.id||'att')+'.bin'));
      if(!/^[\w][\w.-]*$/.test(file)||file.includes('..')) throw Error('附件文件名非法: '+file);
      const buf=new Uint8Array(await r.blob.arrayBuffer());
      const sha=await ZipB.sha256Hex(buf);
      atts.push({file,sha256:sha});
      files.push({path:'attachments/'+file,size:buf.length,sha256:sha});
      entries.push({name:'attachments/'+file,data:buf,mtime:meta.uploadedAt||createdAt});
    }
    const manifest={format:'l1cam-fullbackup',version:1,app:'L1CAM Lab Manager (iPad PWA)',stateVersion:s.version||2,createdAt,revision:rev,label:String(label||'backup'),
      counts:{samples:s.samples.length,experiments:s.experiments.length,transactions:s.transactions.length,operations:s.operations.length,tasks:s.tasks.length,attachments:atts.length},
      attachments:atts,files};
    entries[0]={name:'manifest.json',data:ZipB.toU8(JSON.stringify(manifest,null,2)),mtime:createdAt};
    const zip=ZipB.createZip(entries,createdAt);
    const safe=String(label||'backup').replace(/[^\w\u4e00-\u9fa5-]+/g,'_').slice(0,40)||'backup';
    return {blob:new Blob([zip],{type:'application/zip'}),name:'L1CAM-full-'+stamp()+'-'+safe+'.zip',size:zip.length,files:files.length,attachments:atts.length,manifest};
  }
  async function exportFullZip(){
    const label=prompt('完整备份标签（便于以后识别，可留空）','backup');
    if(label===null) return;
    const r=await buildFullZip(label.trim()||'backup');
    download(r.name,r.blob,'application/zip');
    const now=new Date().toISOString();
    await setExMeta({lastFullBackupAt:now,lastFullBackupRevision:revision});
    toast('已导出完整备份 '+r.name+'（'+r.files+' 个文件，附件 '+r.attachments+' 个，'+(r.size/1024/1024).toFixed(2)+' MB）；请保存到 iPad「文件」App');
    refreshIpadChrome();
  }

  /* ---------------- 从完整备份 ZIP 恢复（整库替换，逐文件校验） ---------------- */
  async function restoreFromZipBuffer(buf,sourceName){
    const z=await ZipB.readZip(buf);
    if(!z.map['manifest.json']) throw Error('备份包缺少 manifest.json');
    let man; try{ man=JSON.parse(ZipB.decodeText(z.map['manifest.json'])) }catch{ throw Error('manifest.json 解析失败') }
    if(!man||man.format!=='l1cam-fullbackup'||man.version!==1) throw Error('不是有效的完整科研备份包（manifest 格式不符）');
    if(!z.map['database.json']) throw Error('备份包缺少 database.json');
    const checked=async p=>{
      const f=(man.files||[]).find(x=>x.path===p); if(!f) throw Error('manifest 未登记文件: '+p);
      const d=z.map[p]; if(!d) throw Error('备份包缺少文件: '+p);
      if(d.length!==f.size) throw Error('校验失败（大小不一致）: '+p);
      if((await ZipB.sha256Hex(d))!==f.sha256) throw Error('校验失败（sha256 不一致）: '+p);
      return d;
    };
    const dbBuf=await checked('database.json');
    for(const e of z.entries){ if(e.name.startsWith('attachments/')&&!(man.files||[]).some(f=>f.path===e.name)) throw Error('备份包含未登记附件: '+e.name); }
    let db; try{ db=JSON.parse(ZipB.decodeText(dbBuf)) }catch{ throw Error('database.json 解析失败') }
    const st=Lab.validate(db.state||db);
    /* 兼容旧版完整备份：旧 stateVersion（V0.1/V0.2）在 validate 时已升级到当前结构；仅拒绝比当前程序更新的包 */
    if(man.stateVersion!=null&&Number(man.stateVersion)>Number(st.version)) throw Error('数据结构版本不一致：备份包为 V'+man.stateVersion+'，当前程序为 V'+st.version+'（请更新程序后再恢复）');
    if(man.stateVersion!=null&&Number(man.stateVersion)<Number(st.version)) st.audit.push({time:new Date().toISOString(),kind:'旧版完整备份升级',reason:'从 V'+man.stateVersion+' 完整备份恢复并升级为 V'+st.version+'：保留全部样本/实验/流水/审计/附件/原编号'});
    const known=new Map();
    for(const e of st.experiments||[]) for(const f of (e.files||[])) if(f&&f.id) known.set(f.id,f);
    const MIME={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',tif:'image/tiff',tiff:'image/tiff',csv:'text/csv',txt:'text/plain',json:'application/json'};
    const list=[];
    for(const a of (man.attachments||[])){
      const file=String(a.file||'');
      if(!/^[\w][\w.-]*$/.test(file)||file.includes('..')) throw Error('附件文件名非法: '+file);
      const data=await checked('attachments/'+file);
      const dot=file.lastIndexOf('.'); const id=dot>0?file.slice(0,dot):file, ext=(dot>0?file.slice(dot):'').toLowerCase();
      const k=known.get(id)||{};
      const meta={id,name:k.name||file,type:k.type||MIME[ext.slice(1)]||'application/octet-stream',size:data.length,uploadedAt:k.uploadedAt||man.createdAt||new Date().toISOString(),sha256:a.sha256||await ZipB.sha256Hex(data),file};
      list.push({meta,blob:new Blob([data],{type:meta.type})});
    }
    for(const [id,f] of known){ if(!f.data&&!list.some(x=>x.meta.id===id)) throw Error('备份包缺少状态中引用的附件: '+(f.name||id)); }
    /* 恢复前留底当前数据（JSON，不含附件） */
    try{ const ex=await getExMeta(); ex.preRestore={time:new Date().toISOString(),revision:revision,state:clone(state)}; await Store.metaPut('exportMeta',ex); }catch{}
    const newRev=(revision||0)+1;
    await Store.replaceAll(st,newRev,list);
    return {state:st,revision:newRev,attachments:list.length};
  }
  async function restoreZipFile(file){
    if(!/\.zip$/i.test(file.name||'')) throw Error('请选择 .zip 完整备份包');
    if(!confirm('将用 '+file.name+' 替换本机全部数据并恢复包内全部附件（当前数据会被覆盖，恢复前会在本机留一份当前 JSON 数据快照）。继续？')) return;
    const r=await restoreFromZipBuffer(await arrBuf(file),file.name);
    toast('已恢复完整备份：样本 '+r.state.samples.length+'，实验 '+r.state.experiments.length+'，附件 '+r.attachments+' 个；页面即将刷新');
    setTimeout(()=>location.reload(),1400);
  }
  /* 兼容：从 JSON 备份恢复（V0.2/V0.1；附件须为内嵌 dataURL） */
  async function restoreJsonFile(file){
    let obj; try{ obj=JSON.parse(await file.text()) }catch(e){ throw Error('JSON 解析失败：'+e.message) }
    if(obj&&obj.format==='l1cam-delta') throw Error('这是增量记录文件，请在「导入增量记录（合并）」里使用');
    if(!confirm('将用 '+file.name+' 替换本机全部数据。JSON 备份需内嵌附件（完整 JSON 导出）才能恢复附件；若附件未内嵌会提示。继续？')) return;
    const raw=obj&&obj.state?obj.state:obj; const st=Lab.validate(raw);
    const list=[]; const known=new Map();
    for(const e of st.experiments||[]) for(const f of (e.files||[])) if(f&&f.id) known.set(f.id,f);
    for(const [id,f] of known){
      if(f.data&&/^data:/i.test(f.data)){
        const blob=dataURLtoBlob(f.data); const ext=(String(f.name||'').match(/\.[\w]{1,10}$/)||[''])[0].toLowerCase();
        const file=id+ext; const buf=await blob.arrayBuffer();
        const meta={id,name:f.name||file,type:f.type||blob.type||'application/octet-stream',size:buf.byteLength,uploadedAt:f.uploadedAt||new Date().toISOString(),sha256:await ZipB.sha256Hex(buf),file};
        list.push({meta,blob}); f.data=undefined; delete f.data; Object.assign(f,{id,name:meta.name,type:meta.type,size:meta.size,uploadedAt:meta.uploadedAt,file});
      }else if(!list.some(x=>x.meta.id===id)) throw Error('JSON 备份中附件「'+(f.name||id)+'」未内嵌原始数据，无法恢复附件；请改用 ZIP 完整备份');
    }
    try{ const ex=await getExMeta(); ex.preRestore={time:new Date().toISOString(),revision:revision,state:clone(state)}; await Store.metaPut('exportMeta',ex); }catch{}
    const newRev=(revision||0)+1;
    await Store.replaceAll(st,newRev,list);
    toast('已从 JSON 备份恢复：样本 '+st.samples.length+'，实验 '+st.experiments.length+'，附件 '+list.length+' 个；页面即将刷新');
    setTimeout(()=>location.reload(),1400);
  }

  /* ---------------- 数据管理页（覆盖 Views.dataPage） ---------------- */
  let pendingOpsImp=null,pendingStockImp=null;
  function ipadDataPage(){
    const s=state;
    const hh={};
    let h='<h2>数据管理</h2>';
    h+=`<div class="card"><h4>本机存储（iPad 浏览器 IndexedDB）</h4>
      <p class="small muted" id="ipad-store-info">读取中…</p>
      <p class="small" id="ipad-remind">—</p>
      <div class="alertbox" style="margin-top:8px"><b>重要：</b>数据只保存在这台设备的这个浏览器里，不联网、不上传任何服务器。清除 Safari 网站数据、删除主屏幕图标或更换设备都可能丢数据——<b>请定期导出完整备份（ZIP）并存到 iPad「文件」App / iCloud 云盘</b>。日常发给 ChatGPT 分析只需用「导出最新科研状态」。</div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>① 导出最新科研状态（Markdown · 日常发给 ChatGPT）</h4>
      <p class="small muted">包含当前库存、已确认实验结果、在研实验、研究任务、待办事项、未知/待核实信息与最新修订版本。不含原始附件，体积小；平时发这个即可。</p>
      <div class="row"><button id="ex-status" class="primary">导出最新科研状态</button><span class="small muted" id="ex-last-status">—</span></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>② 导出新增实验记录（JSON · 更新科研总库）</h4>
      <p class="small muted">只包含「上次导出之后」新增及修订的记录：样本、库存流水、操作、实验、任务、导入日志（每条都有唯一编号）。电脑端归档时可用下面的「导入增量记录」按编号去重合并；同一批次重复导入会自动跳过。</p>
      <div class="row"><button id="ex-delta" class="primary">导出新增实验记录</button><span class="small muted" id="ex-last-delta">—</span></div>
      <div class="row" style="margin-top:8px"><label class="btn">导入增量记录（合并，去重）…<input type="file" id="imp-delta-file" accept=".json,application/json" hidden></label><span class="small muted">选择之前导出的「新增记录」JSON；按唯一编号新增/更新，不删除本机已有记录。</span></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>③ 导出完整科研备份（ZIP · 定期归档与恢复）</h4>
      <p class="small muted">一个 ZIP 同时包含：<span class="mono">database.json</span>、<span class="mono">data/attachments</span> 全部原始附件（原字节，不压缩）、<span class="mono">manifest.json</span>（格式版本、数据结构版本、备份时间、revision、每个文件大小与 SHA-256）。可在本页「从完整备份恢复」整库替换；恢复前会逐文件校验，校验不通过不会写入。电脑端 V0.2 的完整备份也兼容。</p>
      <div class="row"><button id="ex-full" class="primary">导出完整备份（ZIP）</button><span class="small muted" id="ex-last-full">—</span></div>
      <div class="row" style="margin-top:8px"><label class="btn">从完整备份 ZIP 恢复（整库替换）…<input type="file" id="restoreFullZipFile" accept=".zip,application/zip" hidden></label><span class="small muted">会覆盖当前本机数据与附件；当前数据会先在本机留一份 JSON 快照。</span></div>
      <details style="margin-top:8px"><summary>其他：从旧版 JSON 备份恢复 / 导出完整 JSON</summary>
        <div class="row" style="margin-top:6px"><label class="btn">从 JSON 备份恢复…<input type="file" id="restoreJsonFile" accept=".json,application/json" hidden></label><button id="ex-json">导出完整 JSON（含附件 dataURL，兼容旧流程）</button></div>
        <p class="small muted">JSON 恢复要求附件已内嵌（dataURL）；日常归档优先用 ZIP 完整备份。</p>
      </details></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>本机自动留底（误删 / 误覆盖找回）</h4>
      <p class="small muted">每次保存前，系统会自动把上一版数据留在本机（最多保留最近 4 版）；执行「从完整备份恢复」前也会留一份。发现数据少了、空了或不对时，在这里点「恢复此版」即可回到之前的状态。<b>恢复本身也会先把当前状态留底</b>，所以点错了还能再找回来；恢复不联网、不需要重新导入。</p>
      <div id="auto-snaps-box"><p class="small muted">读取中…</p></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>提醒与质控阈值</h4><div class="row">
      <label class="inline">复孔 SD 上限 <input id="st-sd" type="number" step="any" value="${s.settings.techSdLimit}" style="width:90px"></label>
      <label class="inline">NTC / No-RT Ct 阈值 <input id="st-ntc" type="number" step="any" value="${s.settings.ntcCtLimit}" style="width:90px"></label>
      <label class="inline">低体积提醒 μL <input id="st-vol" type="number" step="any" value="${s.settings.lowVolume}" style="width:90px"></label>
      <label class="inline">低数量提醒 <input id="st-qty" type="number" step="any" value="${s.settings.lowQty}" style="width:80px"></label>
      <button id="st-save">保存阈值</button></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>WB 常规实验模板（个人默认条件）</h4>
      <p class="small muted">新建 WB 实验时自动把模板复制为「本次实验公共条件（计划值）」，所有胶默认继承；每块胶可单独修改差异项；实际执行需点「实际按计划确认」后才写入实际记录。<b>修改模板不会改变任何历史实验。</b></p>
      <div class="params">${Lab.WB_CONDS.map(([k,l])=>`<label>${esc(l)}<input data-tpl="${k}" value="${esc((s.wbTemplate||{})[k]||'')}"></label>`).join('')}</div>
      <div class="row" style="margin-top:6px"><button id="tpl-save" class="primary">保存为个人模板</button><button id="tpl-reset">恢复默认模板</button><span class="small muted">模板只影响以后新建的 WB 实验</span></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>批量导入库存清单（JSON · 一次新增多条样本）</h4>
      <p class="small muted">用于一次录入一批新样本（如 12.9 提取的 RNA / 逆转录 cDNA / 冻存细胞）：每条给出编号、细胞株代码、类型、数量、体积、浓度、制备日期、备注。<b>只新增样本并写入「期初」流水，不删除、不覆盖现有样本</b>；同 importId 或重复编号会被拒绝；留空的字段显示「未知」，不推断。先「验证并预览」→ 核对 →「确认导入」。</p>
      <textarea id="simp-text" style="min-height:110px" placeholder='{"format":"${Lab.STOCK_IMPORT_FORMAT}","version":1,"importId":"stock-20261209-01","reason":"12.9 提取","samples":[{"id":"A-RNA-1209","cell":"A","type":"RNA","qty":1,"unit":"份","volume":48,"prepDate":"2026-12-09","note":"12.9 提取；浓度约 1000+ ng/μL"}]}'></textarea>
      <div class="row" style="margin-top:6px"><label class="btn">选择 JSON 文件填入…<input type="file" id="simp-file" accept=".json,application/json" hidden></label><span class="small muted">也可把之前给出的 .json 文件存到「文件」App 后从这里读入，自动填入文本框</span></div>
      <div class="row" style="margin-top:6px"><button class="primary" id="simp-preview">验证并预览</button><button class="primary" id="simp-apply" disabled>确认导入</button></div>
      <div id="simp-preview-box"></div></div>`;
    h+=`<div class="card" style="margin-top:12px"><h4>增量导入（库存操作 · ChatGPT 等生成的结构化 JSON）</h4>
      <p class="small muted">格式：<span class="mono">format:"${Lab.IMPORT_FORMAT}"</span>，<span class="mono">version:1</span>，必填唯一 <span class="mono">importId</span>；operations 中每项必须带全局唯一 <span class="mono">opId</span>。重复批次 / 重复 opId 会被拒绝，不会重复扣库存。先「验证并预览」→ 核对库存变化 →「确认导入」。</p>
      <textarea id="imp-text" style="min-height:120px" placeholder='{"format":"${Lab.IMPORT_FORMAT}","version":1,"importId":"2026-12-22-01","operations":[{"opId":"op-20261222-01","kind":"消耗","sampleId":"AD-P","volume":15,"reason":"WB 上样","exp":"WB-20261222-01"}]}'></textarea>
      <div class="row" style="margin-top:6px"><button id="imp-example">填入示例</button><button class="primary" id="imp-preview">验证并预览</button><button id="imp-apply" disabled>确认导入</button></div>
      <div id="imp-preview-box"></div></div>`;
    h+='<div class="card" style="margin-top:12px"><h4>增量导入日志</h4>';
    if(!s.imports.length) h+='<p class="muted small">尚无增量导入记录。</p>';
    else h+='<div class="tblwrap"><table><thead><tr><th>时间</th><th>importId</th><th>操作ID</th></tr></thead><tbody>'+s.imports.slice().reverse().map(i=>`<tr><td class="small">${esc(fmtTime(i.time))}</td><td class="mono small">${esc(i.importId)}</td><td class="mono small">${esc((i.ops||[]).join(', '))}</td></tr>`).join('')+'</tbody></table></div>';
    h+='</div>';
    V.innerHTML=h;

    $('ex-status').onclick=ipadGuard(exportStatus);
    $('ex-delta').onclick=ipadGuard(exportDelta);
    $('ex-full').onclick=ipadGuard(exportFullZip);
    $('imp-delta-file').onchange=ipadGuard(async e=>{const f=e.target.files[0];e.target.value='';if(f)await importDeltaFile(f);render(true)});
    $('restoreFullZipFile').onchange=ipadGuard(async e=>{const f=e.target.files[0];e.target.value='';if(f)await restoreZipFile(f)});
    $('restoreJsonFile').onchange=ipadGuard(async e=>{const f=e.target.files[0];e.target.value='';if(f)await restoreJsonFile(f)});
    $('ex-json').onclick=ipadGuard(async()=>{
      const next=Lab.clone(state);
      for(const e of next.experiments||[]) for(const f of (e.files||[])) if(f.id&&!f.data){ try{f.data=await Store.fileData(f)}catch(err){f.dataError=err.message} }
      download('L1CAM-v0.2-backup-'+stamp()+'.json',JSON.stringify({format:'l1cam-full-json',version:1,exportedAt:new Date().toISOString(),state:next},null,2),'application/json');
      toast('已导出完整 JSON（含附件 dataURL）');
    });
    $('st-save').onclick=ipadGuard(async()=>{
      const sd=Number($('st-sd').value),ntc=Number($('st-ntc').value),vol=Number($('st-vol').value),qty=Number($('st-qty').value);
      if(![sd,ntc,vol,qty].every(Number.isFinite)) throw Error('阈值必须为数字');
      await commit('修改提醒/质控阈值',s0=>{s0.settings={techSdLimit:sd,ntcCtLimit:ntc,lowVolume:vol,lowQty:qty};return s0});
    });
    $('tpl-save').onclick=ipadGuard(async()=>{
      const t={}; document.querySelectorAll('#view [data-tpl]').forEach(inp=>{t[inp.dataset.tpl]=inp.value.trim()});
      await commit('保存 WB 常规模板',s0=>{s0.wbTemplate=Object.assign(Lab.clone(Lab.DEFAULT_WB_TEMPLATE),t);return s0;});
    });
    $('tpl-reset').onclick=ipadGuard(async()=>{
      if(!confirm('恢复默认 WB 模板？（不会改变任何历史实验）')) return;
      await commit('恢复默认 WB 模板',s0=>{s0.wbTemplate=Lab.clone(Lab.DEFAULT_WB_TEMPLATE);return s0;});
    });
    $('simp-file').onchange=ipadGuard(async e=>{
      const f=e.target.files[0]; e.target.value=''; if(!f) return;
      const txt=await f.text();
      $('simp-text').value=txt; pendingStockImp=null; $('simp-apply').disabled=true; $('simp-preview-box').innerHTML='';
      toast('已读入 '+f.name+'，请点「验证并预览」');
    });
    $('simp-preview').onclick=ipadGuard(()=>{
      let obj; try{obj=JSON.parse($('simp-text').value)}catch(err){throw Error('JSON 解析失败：'+err.message)}
      const p=Lab.previewStockImport(state,obj); pendingStockImp=obj;
      $('simp-preview-box').innerHTML=`<div class="card" style="background:#f7fbfb"><b>库存清单 ${esc(p.importId)}</b> · 将新增 ${p.created.length} 个样本
        <div class="tblwrap"><table><thead><tr><th>编号</th><th>细胞株</th><th>类型</th><th>数量</th><th>体积 μL</th><th>浓度</th><th>制备日期</th><th>备注</th></tr></thead><tbody>${p.changes.map(c=>{const x=p.state.samples.find(v=>v.id===c.sampleId)||{};return `<tr><td class="mono small">${esc(x.id)}</td><td>${esc(x.cell)}</td><td>${esc(x.type)}</td><td>${x.qty==null?'未知':x.qty+' '+esc(x.unit||'')}</td><td>${x.volume==null?'未知':x.volume}</td><td>${x.concentration==null?'<span class="qty-unknown">未知</span>':esc(x.concentration)+' '+esc(x.concentrationUnit||'')}</td><td>${esc(x.prepDate||'—')}</td><td class="small">${esc(x.note||'')}</td></tr>`}).join('')}</tbody></table></div>
        <div class="small muted">确认后才会真正保存；此预览不会修改数据。</div></div>`;
      $('simp-apply').disabled=false;
    });
    $('simp-apply').onclick=ipadGuard(async()=>{
      if(!pendingStockImp) throw Error('请先「验证并预览」');
      const obj=pendingStockImp;
      if(!confirm('确认新增 '+obj.samples.length+' 个样本（批次 '+obj.importId+'）？\n只新增样本，不会改动现有库存。')) return;
      pendingStockImp=null; $('simp-apply').disabled=true;
      await commit('批量导入库存清单 '+obj.importId,s0=>Lab.applyStockImport(s0,obj));
      const ta=$('simp-text'); if(ta) ta.value=''; const box=$('simp-preview-box'); if(box) box.innerHTML='';
    });
    $('imp-example').onclick=()=>{
      const ids=(state.samples[0]&&state.samples[0].id)||'SAMPLE-1';
      const ex={format:Lab.IMPORT_FORMAT,version:1,importId:'demo-'+uid('imp'),operations:[{opId:uid('op'),kind:'盘点',sampleId:ids,qty:1,volume:100,reason:'示例：实物盘点（按实际修改）'}]};
      $('imp-text').value=JSON.stringify(ex,null,2);pendingOpsImp=null;$('imp-apply').disabled=true;$('imp-preview-box').innerHTML='';
    };
    $('imp-preview').onclick=ipadGuard(()=>{
      let obj; try{obj=JSON.parse($('imp-text').value)}catch(err){throw Error('JSON 解析失败：'+err.message)}
      const p=Lab.previewImport(state,obj); pendingOpsImp=obj;
      const dlt=(a,b)=>a==null&&b==null?'':(a==null?'（新增 '+(b==null?'未知':b)+'）':(a+' → '+(b==null?'未知':b)));
      $('imp-preview-box').innerHTML=`<div class="card" style="background:#f7fbfb"><b>批次 ${esc(p.importId)}</b> · ${p.ops.length} 个操作 · 待变更 ${p.changes.length} 条
        <div class="tblwrap"><table><thead><tr><th>样本</th><th>数量</th><th>体积 μL</th></tr></thead><tbody>${p.changes.map(c=>`<tr><td>${esc(c.sampleId)}${c.created?' <span class="chip info">新增</span>':''}</td><td>${esc(dlt(c.qtyBefore,c.qtyAfter))}</td><td>${esc(dlt(c.volumeBefore,c.volumeAfter))}</td></tr>`).join('')||'<tr><td colspan="3">无库存变化</td></tr>'}</tbody></table></div>
        <div class="small muted">确认后才会真正保存；此预览不会修改数据。</div></div>`;
      $('imp-apply').disabled=false;
    });
    $('imp-apply').onclick=ipadGuard(async()=>{
      if(!pendingOpsImp) throw Error('请先「验证并预览」');
      const obj=pendingOpsImp;
      if(!confirm('确认执行增量导入批次 '+obj.importId+'（'+obj.operations.length+' 个操作）？')) return;
      pendingOpsImp=null;$('imp-apply').disabled=true;
      await commit('增量导入 '+obj.importId,s0=>Lab.applyImport(s0,obj));
      const ta=$('imp-text');if(ta)ta.value='';const box=$('imp-preview-box');if(box)box.innerHTML='';
    });
    refreshIpadChrome();
    fillAutoSnapsBox();
  }

  /* ---------------- 本机自动留底：列出并一键恢复 ---------------- */
  const snapCount=st=>{try{const s=st||{};return '样本 '+((s.samples||[]).length)+' · 实验 '+((s.experiments||[]).length)+' · 流水 '+((s.transactions||[]).length)+' · 操作 '+((s.operations||[]).length)}catch{return ''}};
  async function fillAutoSnapsBox(){
    const box=$('auto-snaps-box'); if(!box) return;
    try{
      const snaps=(await Store.metaGet('autoSnaps'))||[];
      const ex=await getExMeta(); const pre=ex.preRestore||null;
      const rows=[];
      if(pre&&pre.state) rows.push({idx:'pre',time:pre.time,rev:pre.revision,state:pre.state,label:'恢复备份前留底'});
      snaps.forEach((sn,i)=>{ if(sn&&sn.state) rows.push({idx:'auto:'+i,time:sn.time,rev:sn.revision,state:sn.state,label:'自动留底'}); });
      rows.sort((a,b)=>String(b.time||'').localeCompare(String(a.time||'')));
      if(!rows.length){ box.innerHTML='<p class="small muted">暂无留底（第一次保存或执行恢复之后会自动产生）。</p>'; return; }
      box.innerHTML='<div class="tblwrap"><table><thead><tr><th>时间</th><th>类型</th><th>版本</th><th>内容</th><th></th></tr></thead><tbody>'+rows.map(r=>`<tr><td class="small">${esc(fmtTime(r.time))}</td><td class="small">${esc(r.label)}</td><td class="small">rev ${esc(String(r.rev))}</td><td class="small">${esc(snapCount(r.state))}</td><td><button class="sm" data-snap="${esc(r.idx)}">恢复此版</button></td></tr>`).join('')+'</tbody></table></div>';
      box.querySelectorAll('[data-snap]').forEach(b=>{ b.onclick=ipadGuard(()=>restoreSnap(b.dataset.snap)); });
    }catch(e){ box.innerHTML='<p class="small muted">读取留底失败：'+esc(e.message)+'</p>'; }
  }
  async function restoreSnap(idx){
    let snap=null;
    if(idx==='pre'){ const ex=await getExMeta(); if(ex.preRestore&&ex.preRestore.state) snap=ex.preRestore; }
    else{ const i=Number(String(idx).replace('auto:','')); const snaps=(await Store.metaGet('autoSnaps'))||[]; const s=snaps[i]; if(s&&s.state) snap=s; }
    if(!snap) throw Error('该留底不存在或已被新的留底替换');
    const st=snap.state;
    if(!confirm('恢复到 '+fmtTime(snap.time)+' 的留底（revision '+snap.revision+'；'+snapCount(st)+'）？\n\n当前数据会被覆盖，但覆盖前会自动把当前状态再留一份，可在本列表找回。')) return;
    const next=Lab.validate(clone(st));
    next.audit=next.audit||[];
    next.audit.push({time:new Date().toISOString(),kind:'从本机留底恢复',reason:'恢复 '+fmtTime(snap.time)+'（revision '+snap.revision+'）的状态；恢复前的状态已自动留底'});
    next.updatedAt=new Date().toISOString();
    const rev=await Store.save(next,revision);
    revision=rev; state=next;
    toast('已恢复到 '+fmtTime(snap.time)+' 的留底（样本 '+next.samples.length+'，实验 '+next.experiments.length+'）');
    render();
  }
  window.Views.data=ipadDataPage; window.Views.dataPage=ipadDataPage;

  /* ---------------- 顶部提示与数据页状态刷新 ---------------- */
  let chromeBusy=false;
  async function refreshIpadChrome(){
    if(chromeBusy||!Store||Store.mode!=='idb'||!state) return;
    chromeBusy=true;
    try{
      const ex=await getExMeta();
      const setT=(id,txt)=>{const el=$(id);if(el)el.textContent=txt};
      setT('ex-last-status', ex.lastStatusExportAt?('上次导出：'+fmtTime(ex.lastStatusExportAt)+'（revision '+(ex.lastStatusRevision||0)+'）'):'尚未导出');
      setT('ex-last-delta', ex.lastDeltaExportAt?('上次导出：'+fmtTime(ex.lastDeltaExportAt)+'（revision '+(ex.lastDeltaRevision||0)+'）'):'尚未导出（首次会包含全部已有记录）');
      setT('ex-last-full', ex.lastFullBackupAt?('上次完整备份：'+fmtTime(ex.lastFullBackupAt)+'（revision '+(ex.lastFullBackupRevision||0)+'）'):'尚未做过完整备份');
      const rem=reminder(ex,revision);
      const bw=$('backup-warn');
      if(bw){ if(rem.due){bw.hidden=false;bw.innerHTML='⏰ '+esc(rem.text)+' <a href="#/data">去数据管理导出完整备份 →</a>'} else bw.hidden=true; }
      const rw=$('ipad-remind'); if(rw) rw.innerHTML=rem.due?('<span class="warn">⏰ '+esc(rem.text)+'</span>'):('<span class="muted">'+esc(rem.text)+'</span>');
      const si=$('ipad-store-info');
      if(si){
        const h=await Store.health();
        let est=''; if(h.storage){ est=' · 浏览器已用约 '+Math.round((h.storage.usage||0)/1024)+' KB'+(h.storage.quota?' / 可用配额约 '+Math.round(h.storage.quota/1048576)+' MB':''); }
        si.textContent='本机 IndexedDB：revision '+h.revision+' · 样本 '+state.samples.length+' · 实验 '+state.experiments.length+' · 附件 '+h.attachments+' 个（'+Math.max(0,Math.round(h.attachmentBytes/1024))+' KB）'+est+' · 数据结构 V'+(state.version||2);
      }
    }catch(e){/* 忽略 */}
    chromeBusy=false;
  }

  /* 包装全局 render，让每次重绘后刷新顶部提示/备份提醒 */
  const _render=render;
  render=function(keep){ _render(keep); refreshIpadChrome().catch(()=>{}); };
  window.addEventListener('hashchange',()=>setTimeout(refreshIpadChrome,60));
  setTimeout(refreshIpadChrome,500);
  setInterval(refreshIpadChrome,30000);

  /* ---------------- PWA：Service Worker 注册 + 持久存储申请 ---------------- */
  if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol)){
    window.addEventListener('load',()=>{ navigator.serviceWorker.register('sw.js').catch(err=>{ try{console.warn('Service Worker 注册失败（仍可正常使用，只是无离线缓存）',err&&err.message)}catch{} }); });
  }
  try{ if(navigator.storage&&navigator.storage.persist) navigator.storage.persist().catch(()=>{}); }catch{}

  /* 导出给测试脚本使用（不影响界面） */
  window.IpadApp={buildStatusMd,buildDelta,mergeDelta,buildFullZip,restoreFromZipBuffer,reminder,exportStatus,exportDelta,exportFullZip,getExMeta};
})();
