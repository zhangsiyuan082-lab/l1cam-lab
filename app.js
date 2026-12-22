'use strict';
/* L1CAM Lab Manager V0.2 · 应用外壳：存储适配、保存事务、路由、弹窗、通用交互 */
let state=null, revision=0, Store=null, route={name:'overview',id:''}, navKey='overview';
let modalOk=null;
window.Actions=window.Actions||{};

const $=id=>document.getElementById(id);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const numOrNull=v=>v===''||v==null?null:(Number.isFinite(Number(v))?Number(v):null);
const today=()=>{const d=new Date(),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())};
const uid=p=>(p||'op')+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const fmtTime=iso=>{if(!iso)return '';const d=new Date(iso);return isNaN(d)?String(iso):d.toLocaleString('zh-CN',{hour12:false})};
const qtyText=x=>x.qty==null?'未知':(x.qty+' '+(x.unit||''));
const volText=x=>x.volume==null?'体积未知':(x.volume+' μL');

function blobToDataURL(b){return new Promise((res,rej)=>{const r=new FileReader;r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(b)})}
function dataURLtoBlob(u){const a=u.split(','),mime=(a[0].match(/:(.*?);/)||[])[1]||'application/octet-stream',bin=atob(a[1]||'');let n=bin.length;const arr=new Uint8Array(n);while(n--)arr[n]=bin.charCodeAt(n);return new Blob([arr],{type:mime})}
function download(name,data,type){const blob=data instanceof Blob?data:new Blob([data],{type:type||'application/json'}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}

/* ---------- 存储：唯一入口为本地服务（http://127.0.0.1:8765），数据固定落盘到 lab-manager/data ---------- */
function diskStore(){
  async function j(res){const txt=await res.text();let o=null;try{o=txt?JSON.parse(txt):{}}catch{}if(!res.ok)throw Error((o&&o.error)||('请求失败 HTTP '+res.status));return o||{}}
  return {mode:'disk',label:'本地磁盘 · 数据目录加载中…',
    async load(){const o=await j(await fetch('/api/state'));return {revision:o.revision||0,state:o.state||null}},
    async save(next,base){const o=await j(await fetch('/api/state',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({baseRevision:base,state:next})}));return o.revision},
    async putFile(file){return await j(await fetch('/api/attachments?name='+encodeURIComponent(file.name)+'&type='+encodeURIComponent(file.type||''),{method:'POST',body:file}))},
    fileUrl(f){return '/api/attachments/'+f.id},
    async fileData(f){const r=await fetch('/api/attachments/'+f.id);if(!r.ok)throw Error('附件读取失败: '+f.name);return blobToDataURL(await r.blob())},
    async backups(){const o=await j(await fetch('/api/backups'));return o.backups||[]},
    async snapshot(label){return await j(await fetch('/api/backups',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({label})}))},
    async backupText(name){const r=await fetch('/api/backup/'+encodeURIComponent(name));if(!r.ok)throw Error('读取备份失败');return await r.text()},
    async fullBackup(label){return await j(await fetch('/api/fullbackup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({label})}))},
    async fullBackups(){const o=await j(await fetch('/api/fullbackups'));return o.backups||[]},
    async fullBackupBlob(name){const r=await fetch('/api/fullbackup/'+encodeURIComponent(name));if(!r.ok)throw Error('读取完整备份包失败');return await r.blob()},
    async restoreFull(buf){return await j(await fetch('/api/restore-full',{method:'POST',headers:{'content-type':'application/zip'},body:buf}))},
    async health(){try{return await j(await fetch('/api/health'))}catch{return {}}}};
}
/* ---------- 公网演示模式（静态托管，仅用于展示功能；数据只在当前页面内存，刷新重置，不写任何服务器） ---------- */
function demoStore(){
  let mem=null, rev=0;
  const blobs=new Map();
  const need=()=>{ if(!mem){ mem=Lab.validate(Lab.clone(window.LABCAM_DEMO_DATA?window.LABCAM_DEMO_DATA():SEED)); rev=0; } return mem; };
  const offline=()=>{ throw Error('演示模式不提供磁盘快照 / 完整备份包 / 整库恢复；正式版在本地运行 node server.cjs 时可用') };
  return {mode:'demo',label:'演示模式 · 数据仅存于当前页面内存（刷新重置）',
    async load(){ return {revision:rev,state:need()} },
    async save(next){ mem=next; rev++; return rev },
    async putFile(file){
      const id='att-demo-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
      const ext=(String(file.name||'').match(/\.[\w]{1,10}$/)||[''])[0].toLowerCase();
      blobs.set(id+ext,file);
      return {id,name:file.name,type:file.type||'application/octet-stream',size:file.size,uploadedAt:new Date().toISOString()};
    },
    fileUrl(f){ const b=blobs.get(f.id); return b?URL.createObjectURL(b):(f.data||'') },
    async fileData(f){ const b=blobs.get(f.id); if(!b) throw Error('演示模式的附件只存在于当前页面'); return blobToDataURL(b) },
    async health(){ return {demo:true,dataDir:'（演示模式）仅保存在当前浏览器页面内存',isDefault:true,dbFile:'（演示数据，不写磁盘）',revision:rev,attachments:0,attachmentBytes:0,backups:0,fullBackups:0} },
    async backups(){ return [] },
    snapshot:offline, backupText:offline, fullBackup:offline, fullBackups:async()=>[], fullBackupBlob:offline, restoreFull:offline };
}
async function makeStore(){ if(window.LABCAM_IPAD&&typeof idbStore==='function') return idbStore(); if(window.LABCAM_DEMO) return demoStore(); return diskStore() }

/* ---------- 通用 UI：提示、弹窗、路由 ---------- */
let toastTimer=null;
function toast(msg,type){const t=$('toast');t.textContent=msg;t.className='toast show'+(type==='error'?' err':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.className='toast'},type==='error'?4200:2400)}
function openDialog(title,html,onOk,okText){$('modalTitle').textContent=title;$('modalBody').innerHTML=html;$('modalOk').textContent=okText||'确定';modalOk=onOk;$('modal').hidden=false;const f=$('modalBody').querySelector('input:not([type=hidden]),select,textarea');if(f)setTimeout(()=>f.focus(),30)}
function closeDialog(){$('modal').hidden=true;modalOk=null}
function parseRoute(){const h=(location.hash||'#/overview').replace(/^#\/?/,'');const p=h.split('/');let id=p.slice(1).join('/');try{id=decodeURIComponent(id)}catch{}return {name:p[0]||'overview',id}}
function go(hash){if(location.hash===hash){route=parseRoute();render();window.scrollTo(0,0)}else location.hash=hash}

/* 操作未完成（业务校验/并发冲突等）：以 toast 提示用户，不当作页面未捕获异常 */
function reportError(err){ toast(err&&err.message?err.message:String(err),'error'); try{console.warn('[操作未完成]',err&&err.message?err.message:err)}catch{} }
/* ---------- 保存事务：校验 → 写入 → 审计 → 刷新 ---------- */
async function commit(reason,fn){
  let next=Lab.clone(state);
  next=fn(next)||next;
  next.audit=next.audit||[];
  next.audit.push({time:new Date().toISOString(),kind:reason});
  next.updatedAt=new Date().toISOString();
  Lab.validate(next);
  const rev=await Store.save(next,revision);
  revision=rev;state=next;
  setStatus('已保存 '+new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · '+Store.label);
  toast('已保存：'+reason);
  render();
  return state;
}
function setStatus(msg){
  $('status').textContent=msg||('已保存 '+new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · '+Store.label);
  const sb=$('storeBadge');
  if(Store){const m=Store.mode;sb.textContent=(m==='disk'?'● 磁盘持久化已启用':(m==='idb'?'● iPad 本机存储（IndexedDB）':(m==='demo'?'○ 演示模式（刷新重置）':'○ 离线模式（仅浏览器 IndexedDB）')))+'\n'+Store.label;sb.className='storebadge'+((m==='disk'||m==='idb')?' disk':'');sb.style.whiteSpace='pre-line'}
}

/* ---------- 多端同步（局域网/本机磁盘模式）：定时检查服务端 revision，其他设备保存后自动拉取并重绘 ---------- */
function startAutoSync(){
  if(!Store||Store.mode!=='disk')return;
  let busy=false;
  setInterval(async()=>{
    if(busy||!state)return;
    if($('modal')&&!$('modal').hidden)return;                 /* 正在填写弹窗时不打断 */
    const ae=document.activeElement;
    if(ae&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)&&ae.value)return; /* 正在输入时不打断 */
    busy=true;
    try{
      const h=await Store.health();
      if(h&&typeof h.revision==='number'&&h.revision>revision){
        const loaded=await Store.load();
        if(loaded&&loaded.state&&(loaded.revision||0)>revision){
          state=Lab.validate(loaded.state);revision=loaded.revision||0;
          setStatus('已同步其他设备的修改 '+new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · '+Store.label);
          render(true);
          toast('已同步其他设备的最新修改');
        }
      }
    }catch(e){/* 网络抖动忽略，下个周期再试 */}
    busy=false;
  },4000);
}
/* ---------- 导航与渲染 ---------- */
const NAV=[['overview','实验总览','#/overview'],['inventory','样本库存','#/inventory'],['cells','细胞管理','#/cells'],['wb','WB 工作台','#/wb'],['qpcr','qPCR 工作台','#/qpcr'],['experiments','实验档案','#/experiments'],['tasks','研究任务','#/tasks'],['ledger','库存流水','#/ledger'],['data','数据管理','#/data']];
function renderNav(){
  $('nav').innerHTML=NAV.map(n=>`<a class="navitem${navKey===n[0]?' active':''}" href="${n[2]}">${n[1]}</a>`).join('');
}
function render(keepScroll){
  if(!state)return;
  const map={overview:'overview',inventory:'inventory',cells:'cells',sample:'inventory',wb:'wb',qpcr:'qpcr',exp:'experiments',experiments:'experiments',tasks:'tasks',ledger:'ledger',data:'data'};
  navKey=map[route.name]||'overview';
  renderNav();
  const fn=window.Views&&window.Views[route.name];
  try{ if(fn)fn(route); else if(window.Views)window.Views.overview(route); }
  catch(err){ console.error(err); $('view').innerHTML='<p class="warn">页面渲染出错：'+esc(err.message)+'</p>'; }
  if(!keepScroll) window.scrollTo(0,0);
}

/* ---------- 弹窗与全局事件 ---------- */
$('modal').addEventListener('click',e=>{if(e.target===$('modal')||e.target.closest('[data-close]'))closeDialog()});
$('modalOk').addEventListener('click',async()=>{
  if(!modalOk){closeDialog();return}
  try{const r=await modalOk();if(r!==false)closeDialog()}
  catch(err){reportError(err)}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal').hidden)closeDialog()});
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  const fn=window.Actions[el.dataset.act];if(!fn)return;
  if(el.tagName==='A')e.preventDefault();
  if(el.disabled)return;
  try{await fn(el.dataset.id,el,e)}catch(err){reportError(err)}
});
window.addEventListener('hashchange',()=>{route=parseRoute();render()});

/* 读取 V0.1 留在同源 IndexedDB 的数据（用于本地服务模式首次升级迁移） */
function readLegacyIdb(){
  return new Promise(res=>{
    try{
      const r=indexedDB.open('L1CAM-Lab-Manager',1);
      r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('data'))r.result.createObjectStore('data')};
      r.onerror=()=>res(null);
      r.onsuccess=()=>{const db=r.result;try{const g=db.transaction('data').objectStore('data').get('main');g.onsuccess=()=>res(g.result||null);g.onerror=()=>res(null)}catch{res(null)}};
    }catch{res(null)}
  });
}
/* ---------- 启动 ---------- */
(async function boot(){
  /* 唯一数据入口：本地服务。禁止 file:// 直接打开产生第二套独立库存（IndexedDB） */
  if(location.protocol!=='http:'&&location.protocol!=='https:'){
    $('status').textContent=(window.LABCAM_IPAD?'请通过 https 地址打开（并添加到主屏幕）':'未通过本地服务打开：已停用离线/文件模式');
    $('view').innerHTML=window.LABCAM_IPAD
      ? '<h2>请通过 https 地址打开本系统</h2><p class="warn">直接打开本地 HTML 文件（file://）时浏览器不允许持久保存数据。请使用部署好的 https 链接，在 iPad Safari 里点「分享 → 添加到主屏幕」后使用；数据只保存在当前浏览器本机。</p>'
      : '<h2>请通过本地服务打开本系统</h2><p class="warn">当前是浏览器直接打开文件（file://）或非本机地址。为避免出现第二套独立库存，V0.2 已停用 file:// 离线模式。</p><p>请在 lab-manager 目录运行 <span class="mono">node server.cjs</span>，然后访问 <span class="mono">http://127.0.0.1:8765/lab-manager/index.html</span>。数据统一保存在项目内的 <span class="mono">lab-manager/data/</span>。</p>';
    const nav=$('nav'); if(nav)nav.innerHTML='';
    return;
  }
  try{
    Store=await makeStore();
    const h=await Store.health();
    if(Store.mode==='disk'&&h&&h.dataDir&&!h.demo)Store.label='本地磁盘 · '+h.dataDir;
    const loaded=await Store.load();
    revision=loaded.revision||0;
    const wasV1=loaded.state&&loaded.state.version===1;
    const wasV2=loaded.state&&loaded.state.version===2;
    let inheritedV1=false;
    if(loaded.state){
      state=Lab.validate(loaded.state);
    }else{
      state=Lab.validate(Lab.clone(SEED));
      if(Store.mode==='disk'){
        const legacy=await readLegacyIdb();
        if(legacy&&legacy.state){
          try{state=Lab.validate(Lab.clone(legacy.state));inheritedV1=true}catch(e){console.warn('旧 IndexedDB 数据无法迁移，使用初始化基线',e)}
        }
      }
      if(inheritedV1){
        state.audit.push({time:new Date().toISOString(),kind:'V0.1 自动迁移',reason:'检测到同源浏览器中的 V0.1 数据，已迁移并写入本地磁盘；旧 IndexedDB 保留未删'});
      }else{
        state.audit.push({time:new Date().toISOString(),kind:'首次初始化',reason:'依据 V0.2 初始化基线创建本地数据'});
      }
      try{ revision=await Store.save(state,0); }
      catch(e){
        /* 多端同时首次打开空库：另一台设备已先完成初始化 → 改为读取对方写入的数据，不报错 */
        const l2=await Store.load();
        if(l2&&l2.state){ state=Lab.validate(l2.state); revision=l2.revision||0; inheritedV1=false; }
        else throw e;
      }
    }
    if(wasV1){
      state.audit.push({time:new Date().toISOString(),kind:'V0.1 自动迁移',reason:'V0.1 数据已升级为 V0.3 结构，历史记录保留'});
      revision=await Store.save(state,revision);
    }else if(wasV2){
      /* V0.3 升级：只补充结构/默认值（细胞株新增 OVCAR3、WB 模板、公共条件字段等），保留全部样本/实验/流水/审计/附件与原编号；
         不重置库、不替换示例、不清 IndexedDB；升级前的原始数据库仍由 IndexedDB 旧 revision 保留可回溯 */
      state.audit.push({time:new Date().toISOString(),kind:'V0.3 自动升级',reason:'旧版（V0.2）数据已升级为 V0.3 结构：保留全部样本、实验、库存流水、审计记录、附件及原有内部编号；不根据旧编号推断变性温度。建议立即导出完整备份（ZIP）。'});
      revision=await Store.save(state,revision);
      setTimeout(()=>{try{toast('已升级到 V0.3：原有数据全部保留，建议到「数据管理」导出完整备份（ZIP）')}catch{}},900);
    }
    route=parseRoute();
    /* 演示模式的内存存储是同步 Promise，boot 可能在 views.js 尚未执行时就恢复；等全部脚本/页面就绪再首次渲染。
       不直接等 window load 事件：外部统计脚本或弱网可能长时间不触发 load，改为等待 window.Views 出现（本地脚本，最多等 3 秒），避免启动卡住 */
    if(!window.Views){
      await new Promise(res=>{ let n=0; const t=setInterval(()=>{ n++; if(window.Views||n>=60){ clearInterval(t); res(); } },50); });
    }
    setStatus((Store.mode==='demo'?'演示数据已就绪 · ':Store.mode==='idb'?'本机数据已就绪 · ':'本地数据已就绪 · ')+Store.label+' · 数据版本 V'+state.version+(inheritedV1?' · 已迁移 V0.1 数据':''));
    render();
    startAutoSync();
  }catch(err){
    console.error(err);
    $('status').textContent='初始化失败：'+err.message;
    $('view').innerHTML='<h2>无法打开本地数据</h2><p class="warn">'+esc(err.message)+'</p>'+(window.LABCAM_IPAD
      ?'<p>请刷新页面重试（或彻底关闭应用后重新打开、关闭同一浏览器的其他标签页）。科研数据仍保存在本机 IndexedDB 中，不会因刷新、重启或本提示而丢失。</p>'
      :'<p>建议：在 lab-manager 目录运行 <span class="mono">node server.cjs</span>，然后访问 <span class="mono">http://127.0.0.1:8765/lab-manager/index.html</span>。</p>');
  }
})();
