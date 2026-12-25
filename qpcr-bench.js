'use strict';
const el=id=>document.getElementById(id), rows=[...'ABCDEFGH'], ids=rows.flatMap(r=>Array.from({length:12},(_,i)=>r+(i+1)));
const hues=['#d2f0e7','#ffe5cc','#e7dff9','#d6eafa','#fff0b1','#fadce6','#dbedc9','#d0ecf1','#eedccb','#dcdff5','#e1efd9','#fbe3de'];
const stages=['分预混液','加 NTC 水','加模板'], steps=['预混液','NTC 水','模板'], columns=['2× Mix','正向引物 F','反向引物 R','参比染料','无酶水','模板 / 水','额外份数'];
let storeKey='rt-qplate-independent-v1',fmt=n=>Number(n.toFixed(3)),esc=x=>String(x).replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
function fresh(name,genes,items,water,vol,example=false){
  return {id:Date.now().toString(36)+Math.random().toString(36).slice(2),name,genes,items,water,vol,example,stage:0,marks:{},mixChecks:{},log:[],memo:''}
}
function example(){
  const items={}; ['样本 1','样本 2','样本 3','样本 4','NTC'].forEach((sample,i)=>{
    [2,6].forEach((c,g)=>{for(let j=0;j<(i===4?4:3);j++)items[rows[i+1]+(c+j)]={sample,g}})
  });return fresh('练习板 · 4 份 × 2 引物',['目标基因','内参'],items,[],[10,.4,.4,.4,6.8,2,2],true)
}
let db={plates:[example()],active:0},noSave=false,problem=false;
try{const raw=localStorage.getItem(storeKey);if(raw){let saved=JSON.parse(raw);if(!Array.isArray(saved.plates)||!saved.plates[saved.active])throw Error();db=saved}}
catch{noSave=true}
let b=db.plates[db.active];
const all=()=>ids.filter(k=>b.items[k]),ntc=p=>p.sample==='NTC',reagent=()=>fmt(b.vol.slice(0,5).reduce((a,v)=>a+v,0)),overall=()=>fmt(reagent()+b.vol[5]);
function sequence(s){
  let a=all(); if(s===1)a=a.filter(k=>ntc(b.items[k]));if(s===2)a=a.filter(k=>!ntc(b.items[k]));
  if(s===0||s===1)a.sort((a,z)=>b.items[a].g-b.items[z].g);
  if(s===2){const order=[...new Set(a.map(k=>b.items[k].sample))];a.sort((a,z)=>order.indexOf(b.items[a].sample)-order.indexOf(b.items[z].sample))}
  return a
}
const state=(s,k)=>b.marks[s+'_'+k]||'',done=(s,k)=>state(s,k)==='yes',uncertain=(s,k)=>state(s,k)==='check';
const ready=(s,k)=>!s||done(0,k);
function status(s){let a=sequence(s),n=a.filter(k=>done(s,k)).length;return {a,n,pending:a.filter(k=>!state(s,k)&&ready(s,k)),held:a.filter(k=>uncertain(s,k)),complete:a.length===n}}
function save(){
  b.touched=Date.now();
  if(!noSave){try{localStorage.setItem(storeKey,JSON.stringify(db));problem=false}catch{problem=true}}
  el('save').textContent=noSave||problem?'未能自动保存，请点备份':'已在本机浏览器保存';el('save').classList.toggle('alert',noSave||problem)
}
function sync(){setupRT(b);renderRT();render();save()}
function addMark(s,k,v){
  const old=state(s,k);if(v===old||!sequence(s).includes(k)||!ready(s,k))return;
  const second=ntc(b.items[k])?1:2;
  if(!s&&v!=='yes'&&state(second,k)){alert('这个孔已有第二步加样记录。请先核对并更正该记录，再改预混液。');return}
  b.log.push({s,k,v,old,at:Date.now()});b.marks[s+'_'+k]=v;sync()
}
function undo(){
  const x=b.log.pop();if(!x)return;b.marks[x.s+'_'+x.k]=x.old;b.stage=x.s;sync()
}
function ask(title,desc,actions){
  el('reviewTitle').textContent=title;el('reviewText').textContent=desc;const a=el('reviewActions');a.replaceChildren();
  for(const [label,fn] of [['取消',null],...actions]){let btn=document.createElement('button');btn.textContent=label;btn.onclick=()=>{el('review').close();if(fn)fn()};a.append(btn)}
  a.lastChild.className='primary';el('review').showModal()
}
function review(s,k){
  const p=b.items[k],t=k+' · '+p.sample+' · '+b.genes[p.g]+' · '+steps[s];
  if(uncertain(s,k))ask(t,'先核实这一孔的实际情况。无法确认就保留待核对，避免重复添加。',[['确认没加，回到待加',()=>addMark(s,k,'')],['确认已加',()=>addMark(s,k,'yes')]]);
  else if(done(s,k))ask(t,'这里已标为完成。仅在确定记录有误时更改。',[['标为待核对',()=>addMark(s,k,'check')],['取消勾选',()=>addMark(s,k,'')]]);
  else addMark(s,k,'yes')
}
const bar=(s,t)=>'<button class="step '+(b.stage===s?'on':'')+'" data-phase="'+s+'" aria-pressed="'+(b.stage===s)+'"><span>'+(s+1)+'</span>'+stages[s]+' <i>'+t.n+' / '+t.a.length+'</i><s><b style="width:'+(t.a.length?t.n/t.a.length*100:0)+'%"></b></s></button>';
function switchStage(s){b.stage=s;sync()}
function render(){
  const s=b.stage,list=all(),summary=stages.map((_,i)=>status(i)),t=summary[s],k=t.pending[0],p=b.items[k],prev=b.log.at(-1),controls=summary[1].a.length;
  const unresolved=summary.flatMap((v,i)=>v.held.map(j=>[i,j]));
  el('picker').innerHTML=db.plates.map((j,i)=>'<option value="'+i+'" '+(b.id===j.id?'selected':'')+'>'+esc(j.name)+'</option>').join('');
  el('printtitle').textContent=b.name+(b.example?' · 示例，非实际记录':'');
  el('badge').textContent=b.example?'练习示例':'本机记录';
  el('headtip').textContent=b.example?'孔位仅作示例，尚未核对今天的实板。点“新建板”可改孔位。':'以实际加样为准。'+(b.water.length?'仅装水的 '+b.water.length+' 孔不计入 NTC。':'');
  if(linked)el('headtip').textContent='与当前实验的样本和孔位对应，配方请按实物核对。';
  el('steps').innerHTML=summary.map((v,i)=>bar(i,v)).join('');
  el('hold').hidden=!k;el('undo').disabled=!prev;el('undo').textContent=prev?'撤销 '+prev.k:'撤销';
  el('undo').title=prev?'撤销最近的记录 · '+steps[prev.s]+' '+prev.k:'还没有记录';
  const next=el('advance');next.hidden=false;next.disabled=false;next.onclick=null;
  let prior=prev?'上次记录　'+prev.k+' '+steps[prev.s]+({yes:' ✓',check:' 待核对','':' 已取消'}[prev.v]):'加完再点确认，每次只记录一孔';
  if(k){
    let gene=b.genes[p.g],detail=s===0?gene+' 预混液':s===1?'无核酸酶水':minusName(p.sample)?bare(p.sample)+' −RT 对照液':p.sample+' cDNA';
    el('prefix').textContent='下一孔';el('pos').textContent=k;
    el('instruction').textContent=detail+'　'+(s===0?reagent():b.vol[5])+' µL';
    el('last').textContent=(s===0?'用于 '+p.sample:'对应 '+gene)+'　 ·　'+prior;
    next.textContent='✓ 已加 '+k;next.onclick=()=>addMark(s,k,'yes');el('hold').onclick=()=>addMark(s,k,'check')
  }else if(t.held.length){
    el('prefix').textContent='待核对';el('pos').textContent=t.held.length+' 孔';el('instruction').textContent='先核实标问号的孔，避免重复加样';el('last').textContent=prior;next.textContent='核对 '+t.held[0];next.onclick=()=>review(s,t.held[0])
  }else if(!t.complete){
    el('prefix').textContent='待确认';el('pos').textContent='第 1 步';el('instruction').textContent='剩余孔还没有预混液完成记录';el('last').textContent='先核对孔内实际情况，再继续。';next.textContent='回到预混液';next.onclick=()=>switchStage(0)
  }else{
    const remaining=summary.findIndex(v=>!v.complete);
    el('prefix').textContent='已记录';el('pos').textContent=remaining<0?'全部':t.n+' 孔';el('instruction').textContent=remaining<0?'上样记录已齐，请按实板复核':(t.a.length?stages[s]+'已记完':'本板未设'+stages[s].slice(1));el('last').textContent=prior;
    next.textContent=remaining<0?'备份本板':'转到 '+stages[remaining];next.onclick=remaining<0?backup:()=>switchStage(remaining)
  }
  el('flags').innerHTML=unresolved.length?'待核对，先不要补加　'+unresolved.map(([i,j])=>'<button data-review="'+i+'_'+j+'">'+j+' · '+steps[i]+'</button>').join(''):'';
  const neg=list.filter(k=>minusName(b.items[k].sample)).length;el('total').textContent=list.length+' 孔　·　'+(list.length-controls-neg)+' 样本孔 ＋ '+controls+' NTC ＋ '+neg+' No-RT';
  el('legend').innerHTML=b.genes.map((v,g)=>'<span class="chip"><em style="--col:'+hues[g%hues.length]+'"></em>'+esc(v)+'</span>').join('')+'<span class="chip">每孔 '+overall()+' µL</span>';
  el('route').textContent=['按引物分装，先按行，再从左到右。','只向 NTC 孔加水，纯水孔不计入。','同一样本的各靶标依次加完，再换下一管。'][s];
  drawPlate(s,t,k);recipe();
  el('memo').value=b.memo;el('printmemo').textContent=b.memo;el('notepanel').classList.toggle('nomemo',!b.memo)
}

function drawPlate(s,t,k){
  const list=all(),printMark=(i,j)=>done(i,j)?'☑':uncertain(i,j)?'？':'□';
  let html='<div class="corner">行 / 样本</div>'+Array.from({length:12},(_,i)=>'<div class="number '+(k&&+k.slice(1)===i+1?'active':'')+'">'+(i+1)+'</div>').join('');
  for(let r of rows){
    const inRow=list.filter(j=>j[0]===r),names=[...new Set(inRow.map(j=>b.items[j].sample))];
    const same=names.length===1, label=same?names[0]:names.length?'多样本':'';
    const empty=!inRow.length&&!b.water.some(v=>v[0]===r);
    html+='<div class="label '+(k&&k[0]===r?'active':'')+'" title="'+esc(names.join(' / '))+'"><b>'+r+'</b><span>'+esc(label)+'</span></div>';
    for(let i=1;i<=12;i++){
      const j=r+i, q=b.items[j];
      if(!q){
        html+=b.water.includes(j)?'<button class="well water" disabled><span class="pos">'+j+'</span><span class="tgt">仅水</span></button>':'<div class="pad '+(empty?'low':'')+'">·</div>';continue
      }
      const second=ntc(q)?1:2;
      const kind=!t.a.includes(j)?'idle':!ready(s,j)?'stopped':done(s,j)?'done':uncertain(s,j)?'check':j===k?'now':'';
      const mark=({idle:'',stopped:'−',done:'✓',check:'?',now:'›'})[kind]||'';
      const title=j+' · '+q.sample+' · '+b.genes[q.g]+' / '+(done(0,j)?'预混液已记':uncertain(0,j)?'预混液待核对':'预混液未记')+' / '+steps[second]+(done(second,j)?'已记':uncertain(second,j)?'待核对':'未记');
      html+='<button type="button" data-well="'+j+'" data-ctl="'+Number(ntc(q))+'" class="well '+kind+'" style="--col:'+hues[q.g%hues.length]+'" '+(['idle','stopped'].includes(kind)?'disabled':'')+' title="'+esc(title)+'" aria-label="'+esc(title)+'" aria-pressed="'+done(s,j)+'"><span class="pos">'+j+'</span><span class="mark">'+mark+'</span><span class="tgt">'+esc((same?'':q.sample+' / ')+b.genes[q.g])+'</span><span class="printOnly">'+printMark(0,j)+'液 '+printMark(second,j)+(ntc(q)?'水':'样')+'</span></button>'
    }
  }
  el('plate').innerHTML=html;el('printkey').textContent='每孔分两次勾选。液 = 对应预混液 '+reagent()+' µL　　样 = 对应 cDNA 或 −RT 对照液 '+b.vol[5]+' µL　　水 = NTC 用无酶水 '+b.vol[5]+' µL　　？= 待核对，请勿直接补加。'
}
function recipe(){
  const list=all(),v=b.vol;
  el('mixhint').textContent='每种多配 '+v[6]+' 份　·　配完一项勾一项，模板另加';
  const names=['引物','孔数 + 余量','2× Mix','正向 F','反向 R','参比染料','无酶水','每管合计'];
  let h='<thead><tr>'+names.map(name=>'<th>'+name+'</th>').join('')+'</tr></thead><tbody>';
  for(let g=0;g<b.genes.length;g++){
    const gene=b.genes[g],active=list.filter(j=>b.items[j].g===g);if(!active.length)continue;
    let count=active.length+v[6];const blanks=active.filter(j=>ntc(b.items[j])).length;
    h+='<tr style="--col:'+hues[g%hues.length]+'"><td>'+esc(gene)+'</td><td title="'+(active.length-blanks)+' 样本 + '+blanks+' NTC">'+active.length+' + '+v[6]+' = '+count+'</td>';
    for(let i=0;i<5;i++){
      const id=g+'_'+i,check=b.mixChecks[id];
      h+='<td>'+(v[i]?'<label><input type="checkbox" aria-label="'+esc(gene+' '+columns[i])+'" data-component="'+id+'" '+(check?'checked':'')+'><span class="printOnly">'+(check?'☑':'□')+'</span>'+fmt(count*v[i])+'</label>':'—')+'</td>'
    }
    h+='<td><b>'+fmt(count*reagent())+'</b></td></tr>'
  }
  el('mix').innerHTML=h+'</tbody>';
  const samples=[...new Set(list.map(j=>b.items[j].sample))];
  el('formula').textContent='每孔 '+v[0]+' Mix + '+v[1]+' F + '+v[2]+' R + '+v[3]+' 参比 + '+v[4]+' 水 = '+reagent()+' µL 预混液，另加 '+v[5]+' µL cDNA、−RT 对照液或 NTC 用水。';
  el('required').innerHTML='<b>净用量</b>　'+samples.map(x=>esc(x==='NTC'?'NTC 用水':x)+' '+fmt(list.filter(j=>b.items[j].sample===x).length*v[5])+' µL').join('　·　')+'。另留移液余量。<br>'+(b.example?'AQ601 配方示例，按 10 µM 引物、另加 50× 参比计算。请核对实物，Mix 已含参比时勿重复加。':'请按实际试剂核对引物浓度和参比要求。')
}
function backup(){
  const blob=new Blob([JSON.stringify({format:'qpcr-bench-v1',plate:b},null,2)],{type:'application/json'});
  const link=document.createElement('a');link.download=b.name.replace(/[^\u4e00-\u9fa5a-z0-9\-_.]/gi,'_')+'-'+Date.now()+'.json';link.href=URL.createObjectURL(blob);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
function put(board){db.plates.push(board);db.active=db.plates.length-1;b=board;sync();window.scrollTo(0,0)}
function nameFree(str){
  let name=str,i=2;while(db.plates.some(p=>p.name===name))name=str+' ('+(i++)+')';return name
}
function validRecipe(v){return Array.isArray(v)&&v.length===7&&v.every(n=>Number.isFinite(n)&&n>=0&&n<=100&&Math.abs(n*1000-Math.round(n*1000))<1e-7)&&v[0]>0&&v[1]>0&&v[2]>0&&v[5]>0&&Number.isInteger(v[6])}
function restore(raw){
  let obj=JSON.parse(raw),d=obj.plate;const string=x=>typeof x==='string'&&x.trim()&&x.length<=140;
  const onlyRT=d&&d.rt&&Array.isArray(d.rt.tubes)&&d.rt.tubes.length>0;
  if(obj.format!=='qpcr-bench-v1'||!d||!string(d.name)||!Array.isArray(d.genes)||(!d.genes.length&&!onlyRT)||d.genes.length>32||!d.genes.every(string)||!validRecipe(d.vol)||!Array.isArray(d.water)||!d.water.every(k=>ids.includes(k))||typeof d.memo!=='string'||![0,1,2].includes(d.stage)||!d.items||(!Object.keys(d.items).length&&!onlyRT))throw Error();
  for(const [key,p] of Object.entries(d.items))if(!ids.includes(key)||d.water.includes(key)||!string(p.sample)||!Number.isInteger(p.g)||!d.genes[p.g])throw Error();
  const validLog=a=>[0,1,2].includes(a.s)&&ids.includes(a.k)&&d.items[a.k]&&['yes','check',''].includes(a.v)&&['yes','check',''].includes(a.old);
  if(!Array.isArray(d.log)||!d.log.every(validLog)||!d.marks||!d.mixChecks||Object.values(d.marks).some(v=>!['yes','check',''].includes(v)))throw Error();
  setupRT(d);d.id=Date.now().toString(36);d.name=nameFree(d.name+' · 恢复');put(d)
}
function group(arr){
  const parts=[];let start,last;
  for(let j of [...arr,undefined]){
    if(last&&(!j||j[0]!==last[0]||Number(j.slice(1))!==Number(last.slice(1))+1)){
      parts.push(start===last?start:start+'-'+last);start=null
    }
    if(!start)start=j;last=j
  }return parts.join(' ')
}
function expand(str){
  if(!str.trim())return [];
  return str.trim().toUpperCase().replace(/\s*[-–—~～至]\s*/g,'-').split(/[\s,，;；、]+/).filter(Boolean).flatMap(x=>{
    const m=x.match(/^([A-H])(1[0-2]|[1-9])(?:-([A-H]?)(1[0-2]|[1-9]))?$/);
    if(!m||m[3]&&m[3]!==m[1]||m[4]&&+m[4]<+m[2])throw Error('请核对孔位 '+x+'，范围请写成 B2-B4。');
    return Array.from({length:Number(m[4]||m[2])-Number(m[2])+1},(_,i)=>m[1]+(Number(m[2])+i))
  })
}
function drawEditor(genes,samples){
  const inp=(v,tag)=>'<input aria-label="'+esc(tag)+'" value="'+esc(v)+'" maxlength="320">';
  el('editgrid').innerHTML='<thead><tr><th>样本名 / NTC</th>'+genes.map((g,i)=>'<th>'+inp(g,'引物 '+(i+1))+'</th>').join('')+'<th></th></tr></thead><tbody>'+samples.map((arr,i)=>'<tr>'+arr.map((v,j)=>'<td>'+inp(v,(j?genes[j-1]+' 孔位':'样本名')+' 第'+(i+1)+'行')+'</td>').join('')+'<td><button class="remove" aria-label="移除第'+(i+1)+'行">×</button></td></tr>').join('')+'</tbody>'
}
function readEditor(){
  const list=q=>[...q.querySelectorAll('input')].map(z=>z.value.trim());
  return {genes:list(el('editgrid').tHead),samples:[...el('editgrid').tBodies[0].rows].map(list)}
}
function makeDraft(){
  const {genes,samples}=readEditor(),items={},water=expand(el('water').value),vol=[...el('composition').querySelectorAll('input')].map(z=>z.value===''?NaN:Number(z.value));
  if(!genes.every(g=>g&&g.length<=35)||new Set(genes.map(g=>g.toUpperCase())).size!==genes.length)throw Error('请为每列填写不同的引物名（35 字以内）。');
  if(!validRecipe(vol))throw Error('请核对配方。余量填整数，Mix、两种引物、模板均应大于 0。');
  if(new Set(water).size!==water.length)throw Error('仅装水的孔位重复了。');
  for(const [name,...cells] of samples){
    let sample=name.toUpperCase()==='NTC'?'NTC':name;
    if(!name&&!cells.some(Boolean))continue;
    if(!name||name.length>60)throw Error('请核对样本名（60 字以内）。');
    if(!cells.some(Boolean))throw Error(name+' 还没有设置孔位。');
    if(/^(水|纯水|无酶水|water|h2o)$/i.test(name))throw Error('只有水的孔请填在下面的“仅装水的孔”中。');
    if(/^(no[ -]?rt|[−-]rt|nrt)$/i.test(name))throw Error('请写出对应样本名，例如 样本1_NoRT。');
    cells.forEach((v,g)=>expand(v).forEach(k=>{
      if(items[k]||water.includes(k))throw Error(k+' 被重复分配，请核对。');
      items[k]={sample,g}
    }))
  }
  const arr=Object.values(items);
  for(const p of arr)if(minusName(p.sample)&&!arr.some(x=>x.sample===bare(p.sample)&&!ntc(x)))throw Error('找不到 '+p.sample+' 对应的样本。');
  if(!arr.some(q=>!ntc(q)&&!minusName(q.sample)))throw Error('请至少安排一个样本孔。');
  if(!genes.every((_,g)=>arr.some(p=>p.g===g)))throw Error('还有引物列没有设置孔位。');
  const missing=genes.filter((_,g)=>!arr.some(p=>ntc(p)&&p.g===g));
  el('draftsum').textContent=arr.length+' 个反应孔，含 '+arr.filter(ntc).length+' 个 NTC，'+arr.filter(p=>minusName(p.sample)).length+' 个 No-RT。每孔 '+fmt(vol.slice(0,6).reduce((x,y)=>x+y,0))+' µL。'+(missing.length?'未设 NTC 的引物有 '+missing.join('、')+'。':'');
  const name=el('name').value.trim();
  if(!name)throw Error('请填写板名。');
  if(Math.abs(vol.slice(0,6).reduce((x,y)=>x+y,0)-2*vol[0])>1e-6)throw Error('请核对 2× Mix 用量，应为每孔总体积的一半。');
  return fresh(nameFree(name),genes,items,water,vol)
}
function preview(){
  el('editerror').textContent='';el('draftsum').textContent='';el('start').disabled=false;
  try{return makeDraft()}catch(e){el('editerror').textContent=e.message;el('start').disabled=true}
}
function openEditor(){
  const list=all(),samples=[...new Set(list.map(j=>b.items[j].sample))];
  const time=new Date();el('name').value=nameFree(time.getFullYear()+'-'+String(time.getMonth()+1).padStart(2,'0')+'-'+String(time.getDate()).padStart(2,'0')+' · qPCR');
  if(!list.length){samples.push(...b.rt.tubes.map(t=>t.name),...b.rt.tubes.filter(t=>t.minus).map(t=>t.name+'_NoRT'),'NTC');el('name').value=nameFree(b.name+' · qPCR')}
  el('editorHint').textContent=list.length?'复制布局为新板，勾选归零，原板单独保留。':'同名样本会带入逆转录记录，原管单单独保留。';
  const draftGenes=b.genes.length?b.genes:['目标基因','内参'];drawEditor(draftGenes,samples.map(x=>[x,...draftGenes.map((_,g)=>group(list.filter(j=>b.items[j].sample===x&&b.items[j].g===g)))]));
  el('water').value=group(b.water);el('composition').innerHTML=columns.map((z,i)=>'<label>'+z+'<input type="number" min="0" max="100" step="'+(i===6?'1':'0.1')+'" value="'+b.vol[i]+'"></label>').join('');
  preview();el('editor').showModal()
}
el('editor').oninput=preview;
let recentTap=-1000;
document.addEventListener('click',e=>{
  if(!e.isTrusted||!e.target.closest('#advance,#hold,[data-action="tickNext"]'))return;
  const now=performance.now();
  if(now-recentTap<450){e.preventDefault();e.stopImmediatePropagation();return}
  recentTap=now
},true);
el('addrow').onclick=()=>{const {genes,samples}=readEditor();samples.push(['',...genes.map(()=>'')]);drawEditor(genes,samples);preview();el('editgrid').tBodies[0].lastElementChild.querySelector('input').focus()};
el('addcol').onclick=()=>{const {genes,samples}=readEditor();if(genes.length>=32)return;genes.push('');drawEditor(genes,samples.map(a=>a.concat('')));preview();el('editgrid').tHead.querySelectorAll('input')[genes.length-1].focus()};
el('dropcol').onclick=()=>{const {genes,samples}=readEditor();if(genes.length<2)return;if(samples.some(a=>a.at(-1))&&!confirm('从新板草稿移除最后一列孔位？'))return;drawEditor(genes.slice(0,-1),samples.map(a=>a.slice(0,-1)));preview()};
el('editgrid').onclick=e=>{const r=e.target.closest('button.remove');if(r){r.closest('tr').remove();preview()}};
el('cancelEdit').onclick=()=>el('editor').close();
el('start').onclick=()=>{const v=preview();if(v&&rtCarry(v)){el('editor').close();put(v)}};
el('new').onclick=openEditor;
el('picker').onchange=e=>{db.active=+e.target.value;b=db.plates[db.active];sync()};
el('undo').onclick=undo;
el('plate').onclick=e=>{const a=e.target.closest('[data-well]');if(a&&!a.disabled)review(b.stage,a.dataset.well)};
el('steps').onclick=e=>{const a=e.target.closest('[data-phase]');if(a)switchStage(+a.dataset.phase)};
el('flags').onclick=e=>{if(e.target.dataset.review){const [i,j]=e.target.dataset.review.split('_');review(+i,j)}};
el('mix').onchange=e=>{const d=e.target.dataset.component;if(d){b.mixChecks[d]=e.target.checked;save();e.target.nextElementSibling.textContent=e.target.checked?'☑':'□'}};
el('memo').oninput=e=>{b.memo=e.target.value;el('printmemo').textContent=b.memo;el('notepanel').classList.toggle('nomemo',!b.memo);save()};
el('print').onclick=()=>window.print();el('export').onclick=backup;el('import').onclick=()=>el('file').click();
el('file').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{restore(await f.text())}catch{alert('未能识别上样单备份，请选择本页面导出的 JSON 文件。')}e.target.value=''};

// The plate and its RT record travel together. Only user confirmations mark work done.
const minusName=x=>/(?:[ _-]no[ _-]?rt|[ _]−rt)$/i.test(x),
      bare=x=>x.replace(/(?:[ _-]no[ _-]?rt|[ _]−rt)$/i,'').trim();
const rtNames=board=>[...new Set(ids.map(k=>board.items[k]).filter(p=>p&&!ntc(p)).map(p=>bare(p.sample)).filter(Boolean))];
let linked=null;
const rtTube=name=>({name,conc:'',minus:false,plusChecks:[],minusChecks:[]});
function setupRT(board){
  const old=board.rt,hasMarks=board.log.length||Object.values(board.mixChecks).some(Boolean);
  const d={mode:hasMarks?'cdna':'rna',tab:hasMarks?'q':'rt',kit:'AU341',ng:'500',vol:'20',mix:'4',enzyme:'1',control:'1',temp:'50',mins:'5',stop:'85',stopMins:'2',hold:'4',source:'',take:'',water:'',finished:false,verified:false,tubes:[]};
  if(old)Object.assign(d,old);
  if(!Array.isArray(d.tubes))throw Error('逆转录记录格式错误');
  const names=rtNames(board);
  if(!names.length)names.push(...d.tubes.map(t=>t.name));
  d.tubes=names.map(name=>{
    const t=d.tubes.find(z=>z.name===name)||rtTube(name);
    if(!name||typeof name!=='string'||!Array.isArray(t.plusChecks)||!Array.isArray(t.minusChecks))throw Error('请核对逆转录管名和进度');
    if(Object.values(board.items).some(p=>minusName(p.sample)&&bare(p.sample)===name))t.minus=true;
    return t
  });
  board.rt=d;return d
}
function rtState(){
  const r=b.rt,units=[],plan=all().filter(k=>minusName(b.items[k].sample));
  const ok=x=>x!==''&&Number.isFinite(+x)&&+x>0&&+x<=1e7;
  const minus=r.tubes.filter(t=>t.minus).length;
  const mixOK=String(r.kit).trim()&&[r.ng,r.vol,r.mix,r.enzyme,...(minus?[r.control]:[])].every(ok);
  const program=[r.temp,r.stop,r.hold].every(x=>x!==''&&+x>=0&&+x<=100)&&[r.mins,r.stopMins].every(ok);
  const au=/^AU341\b/i.test(String(r.kit).trim());
  const match=!au||(+r.mix*5===+r.vol&&+r.enzyme*20===+r.vol&&(!minus||+r.control*20===+r.vol));
  r.tubes.forEach((t,i)=>{
    for(const neg of t.minus?[false,true]:[false]){
      const name=t.name+(neg?' −RT':' +RT'),v=neg?r.control:r.enzyme,
        raw=ok(t.conc)&&mixOK?+r.ng/+t.conc:NaN,amt=fmt(raw),rest=fmt(+r.vol-amt-(+r.mix)-(+v)),
        reason=!mixOK?'请核对配方':!match?'核对试剂比例':!ok(t.conc)?'待填浓度':amt<=0?'取量过小':raw>+r.vol-(+r.mix)-(+v)+1e-9?'体积超限':'',
        steps=[['RNA',amt],['无酶水',rest],['Reaction Mix',+r.mix],[neg?'No RT Control Mix':'Enzyme Mix',+v]],
        checks=neg?t.minusChecks:t.plusChecks,needed=steps.map((_,k)=>k).filter(k=>k!==1||rest!==0),
        valid=!reason,complete=valid&&needed.every(j=>checks[j]===true);
      units.push({i,neg,t,name,steps,checks,reason,valid,complete,needed,amt,rest})
    }
  });
  const next=units.find(u=>!u.complete),step=next?.needed.find(j=>!next.checks[j]);
  const complete=units.filter(u=>u.complete).length,ready=!!units.length&&!next&&program&&!!r.verified;
  return {units,plan,minus,program,next,step,ready,complete,match,mixOK}
}
const rtInput=(key,label,type='number')=>'<input autocomplete="off" data-rt="'+key+'" aria-label="'+esc(label)+'" '+(type==='number'?'type="number" min="0" step="any" inputmode="decimal"':'type="text" maxlength="140"')+' value="'+esc(b.rt[key])+'">';
const rtField=(key,label,type)=>'<label>'+label+rtInput(key,label,type)+'</label>';
const rtTick=(key,value,label,off,focus='',tag=label)=>'<label class="tick '+focus+'"><input type="checkbox" aria-label="'+esc(tag)+'" data-tick="'+key+'" '+(value?'checked':'')+' '+(off?'disabled':'')+'>'+esc(label)+'</label>';
function rtDetails(){
  const r=b.rt,take=+r.take,water=+r.water,any=r.take!==''||r.water!=='';
  const valid=r.take!==''&&r.water!==''&&take>0&&take<=1e5&&water>=0&&water<=1e5&&(r.mode==='cdna'||take<=+r.vol);
  let msg=!any?'未登记稀释。若用原液，可填写实际取量，水填 0。':!valid?'请核对取量与加水量。':'每管得到 '+fmt(take+water)+' µL 工作液，稀释 '+fmt((take+water)/take)+' 倍。';
  if(valid){
    const short=r.tubes.filter(t=>all().filter(k=>b.items[k].sample===t.name).length*b.vol[5]>take+water+1e-9);
    if(short.length)msg+=' 计划用量不足的样本有 '+short.map(t=>t.name).join('、')+'。'
  }
  return '<div class="rtTail"><b>cDNA 来源与工作液</b> <small>选填，每个样本按相同体积记录</small><div class="rtLine">'+rtField('source','来源 / 批号','text')+rtField('take','取 cDNA 母液 (µL)')+rtField('water','另加水 (µL)')+'</div><p style="margin-top:6px" class="'+(any&&!valid?'alert':'muted')+'">'+esc(msg)+'</p></div>'
}
function renderRT(){
  const r=b.rt,{units,plan,minus,program,next,step,ready,complete,match,mixOK}=rtState();
  const cdna=r.mode==='cdna',rt=r.tab==='rt',panel=el('rtPanel'),isEmpty=!all().length;
  if(!ready)r.finished=false;
  const lock=!cdna&&!r.finished;
  el('goRT').setAttribute('aria-pressed',rt);el('goQ').setAttribute('aria-pressed',!rt);
  el('rtStat').textContent=cdna?'已有 cDNA':r.finished?'已确认完成':complete+' / '+units.length+' 管配好';
  el('qStat').textContent=isEmpty?'待排板':(status(1).n+status(2).n)+' / '+all().length+' 孔已加模板或水';
  const nav=el('qSection');nav.hidden=rt;panel.hidden=!rt;panel.dataset.only=isEmpty?'yes':'no';
  el('qWork').dataset.print='02　qPCR 上样　·　'+b.name+(b.example?'　/　示例，非实际记录':'');
  el('rtBlock').hidden=!(lock||isEmpty);
  el('rtBlock').innerHTML=(isEmpty?(linked?'本实验尚未排板。先将逆转录写入草稿，回实验页面排板后再打开。':'还没有 qPCR 孔位。点“设置孔位”继续。'):'')+(lock?' 逆转录未确认完成，可先核对排板。已有 cDNA 可在第一步切换。':'');
  el('qWork').hidden=isEmpty;el('qWork').inert=lock;
  el('qWork').style.opacity=lock?'.80':'1';
  el('planQ').hidden=!!linked||!isEmpty;
  el('newRT').hidden=!!linked;el('new').hidden=!!linked;el('picker').hidden=!!linked;el('import').hidden=!!linked;
  el('plateTitle').textContent=linked?b.name:'RT-qPCR 上样单';
  let h='<div class="row rtTop"><h2>01　逆转录 <small>RNA → cDNA</small></h2><div class="rtToggle"><button data-action="rna" aria-pressed="'+!cdna+'">从 RNA 开始</button><button data-action="cdna" aria-pressed="'+cdna+'">已有 cDNA，跳过逆转录</button></div></div>';
  if(cdna){
    h+='<p style="margin-top:12px">使用现成 cDNA。原有逆转录记录保留，不会自动标为完成。</p>'+rtDetails()+'<div class="rtTail row"><small>只有实际准备的无逆转录酶对照液才能用于 No-RT 孔。</small><button class="primary" data-action="next">进入 qPCR →</button></div>';
    rtPatch(panel,h);return
  }
  h+='<div class="row"><h3>每管配方 <small>体积单位 µL</small></h3><span class="muted">AU341 分装版示例 · 按实际试剂修改</span></div><div class="rtFields">'+rtField('kit','试剂盒','text')+rtField('ng','目标 RNA (ng)')+rtField('vol','每管总体积')+rtField('mix','Reaction Mix')+rtField('enzyme','+RT 酶混合液')+rtField('control','−RT 对照混合液')+'</div>';
  h+='<div class="rtRun"><strong>程序</strong><label>逆转录 '+rtInput('temp','逆转录温度')+' ℃ '+rtInput('mins','逆转录分钟')+' 分</label><b>→</b><label>失活 '+rtInput('stop','失活温度')+' ℃ '+rtInput('stopMins','失活分钟')+' 分</label><b>→</b><label>'+rtInput('hold','保持温度')+' ℃ 保持</label></div>';
  h+='<div class="row" style="margin-top:9px">'+rtTick('verified',r.verified,'已核对本批试剂和程序',!mixOK||!match||!program||r.finished)+'<small>示例中 5× Reaction Mix 与 20× 酶分装。−RT 用配套对照液替换酶。</small></div>';
  if(!mixOK||!match||!program)h+='<div class="rtWarn">'+(!match?'AU341 示例中 Reaction Mix 占总体积 1/5，酶或配套对照液占 1/20。':'请填写有效的配方和程序，温度为 0–100 ℃，时间大于 0。')+'</div>';
  const doing=next?.valid&&r.verified&&program;
  const lead=!units.length?'先登记本批 RNA 样本':r.finished?'逆转录程序已确认完成':!r.verified?'先核对本批配方和程序':!next?'配液已齐，等程序结束后再确认':next.name+'　'+(next.reason||next.steps[step][0]+' '+next.steps[step][1]+' µL');
  h+='<div class="rtBanner"><div class="rtNext"><small>'+complete+' / '+units.length+' 管配好　·　'+(r.tubes.length)+' 管 +RT，'+minus+' 管 −RT</small><b>'+esc(lead)+'</b></div>';
  if(doing)h+='<button data-action="tickNext">已加 '+esc(next.steps[step][0])+' ✓</button>';
  if(ready&&!r.finished)h+='<button data-action="finish">确认程序已结束</button>';
  if(r.finished)h+='<button data-action="reopen" class="mini">更正记录</button><button data-action="next">进入 qPCR →</button>';
  if(!units.length)h+='<button data-action="names">登记 RNA 样本</button>';
  h+='</div><div class="row"><h3>按管记录 <small>浓度填实际吸取的 RNA 工作液，单位 ng/µL</small></h3>'+(isEmpty&&units.length?'<button class="mini" data-action="names">编辑样本名</button>':'')+'</div>';
  if(units.length){
    h+='<div class="scroll" id="rtScroll"><table><thead><tr><th>样本 / 管</th><th>RNA 浓度</th><th>配对 −RT</th><th>RNA µL</th><th>水 µL</th><th>Mix µL</th><th>酶 / 对照 µL</th><th>进度</th></tr></thead><tbody>';
    for(const [idx,u] of units.entries()){
      const {t,i,valid,neg}=u,planned=plan.filter(k=>bare(b.items[k].sample)===t.name);
      h+='<tr class="'+(neg?'rtNo ':'')+(u===next?'rtCurrent':'')+'"><td><strong>'+esc(u.name)+'</strong></td><td>'+(neg?'同上':'<input data-conc="'+i+'" type="number" class="numberIn" min="0" step="any" aria-label="'+esc(t.name)+' RNA 工作液浓度" placeholder="待填" inputmode="decimal" value="'+esc(t.conc)+'">')+'</td><td>'+(neg?(planned.length?esc(group(planned)):'未排孔'):rtTick('minus-'+i,t.minus,'',!!planned.length||r.finished,'',t.name+' 配对 No-RT'))+'</td>';
      u.steps.forEach(([title,n],j)=>{
        const gap='<span class="screen">—</span><span class="printOnly">□ '+(j<2?'______':(j===3?(neg?'对照 ':'酶 '):'')+n)+'</span>';
        h+='<td>'+(!valid?(mixOK&&match&&u.reason==='待填浓度'?gap:'—'):n===0?'0':rtTick(idx+'-'+j,u.checks[j],(j===3?(neg?'对照 ':'酶 '):'')+n,!r.verified||r.finished||!program,u===next&&j===step?'rtActive':'',u.name+' '+title+' '+n+' µL'))+'</td>'
      });
      h+='<td class="'+(valid?'':'alert')+'">'+(u.reason|| (u.complete?'✓ 配好':u.needed.filter(i=>u.checks[i]).length+' / '+u.needed.length))+'</td></tr>';
    }
    h+='</tbody></table></div>'
  }
  const unpaired=units.filter(u=>u.neg&&!plan.some(k=>bare(b.items[k].sample)===u.t.name)).map(u=>u.t.name);
  if(unpaired.length)h+='<p class="rtWarn">已列出 '+esc(unpaired.join('、'))+' 的 −RT 管，尚无相应 qPCR 孔。'+(linked?'请回实验排板，选择 No-RT 并填写对应样本名。':'排板时在对应样本名后加 _NoRT，另填孔位。')+'</p>';
  h+='<p class="muted" style="margin-top:8px">同一样本的不同引物、技术复孔共用一管 +RT。−RT 另配一管，NTC 只在 qPCR 时加水。取量按目标量 ÷ 浓度计算，水补足总体积。数值以移液器可实现的精度为准。</p>';
  h+=rtDetails()+'<div class="rtTail row"><small>勾选会自动保存在当前浏览器。点已勾项目可更正。</small><button data-action="next" class="primary">'+(r.finished?'进入 qPCR':'查看 qPCR 排板')+' →</button></div>';
  h+='<div class="printOnly rtHand"><strong>程序与交接</strong>　'+(r.finished?'☑':'□')+' 已确认程序结束　　开始 ________　　结束 ________　　操作人 ____________<br>另配的 No-RT 管名及对应 qPCR 孔位 _________________________________________________________________<br>暂停时记下样本、管号和已加的最后一项 _____________________________________________________________</div>';
  const left=el('rtScroll')?.scrollLeft||0;
  rtPatch(panel,h);
  if(el('rtScroll'))el('rtScroll').scrollLeft=left;
  if(r.finished)panel.querySelectorAll('[data-conc],[data-rt]:not([data-rt="take"],[data-rt="source"],[data-rt="water"])').forEach(a=>a.disabled=true)
}

function rtShow(tab){
  b.rt.tab=tab;sync();window.scrollTo(0,0)
}
el('goQ').onclick=()=>rtShow('q');
el('goRT').onclick=()=>rtShow('rt');
el('planQ').onclick=()=>{openEditor();el('name').value=b.name;preview()};
function rtEditNames(create){
  el('rtSetup').dataset.create=create?'1':'0';
  el('rtName').value=create?nameFree(new Date().toLocaleDateString()+' · 逆转录'):b.name;
  el('rtName').disabled=!!linked;
  el('rtNames').value=create?'':b.rt.tubes.map(t=>t.name).join('\n');
  el('rtErr').textContent='';el('rtSetup').showModal()
}
el('newRT').onclick=()=>rtEditNames(true);
el('rtCancel').onclick=()=>el('rtSetup').close();
el('rtOK').onclick=()=>{
  const name=el('rtName').value.trim(),names=el('rtNames').value.split('\n').map(x=>x.trim()).filter(Boolean),
    create=el('rtSetup').dataset.create==='1';
  if(!name||!names.length||names.length>96||names.some(n=>n.length>52||/^(ntc|no.?rt|[−-]rt|水|纯水|无酶水)$/i.test(n)||minusName(n))||new Set(names).size!==names.length){
    el('rtErr').textContent='请填批次名和 1–96 个不重复的样本名。每个最多 52 字，对照不单列。';return
  }
  const a=create?fresh(nameFree(name),b.genes.slice(),{},[],b.vol.slice()):b;
  if(create)setupRT(a);
  const changed=a.rt.tubes.some(t=>!names.includes(t.name));
  if(changed&&!confirm('移除未列出的样本及其逆转录记录？请先备份重要记录。'))return;
  if(changed||a.rt.tubes.length!==names.length)a.rt.finished=false;
  a.rt.tubes=names.map(n=>a.rt.tubes.find(t=>t.name===n)||rtTube(n));
  if(!create)a.name=name;
  el('rtSetup').close();if(create)put(a);else sync()
};
const anyCheck=t=>t.plusChecks.some(Boolean)||t.minusChecks.some(Boolean);
function clearCheck(t){t.plusChecks=[];t.minusChecks=[]}
function recordRT(u,j,value){
  if(!u||!u.valid||!b.rt.verified||b.rt.finished||!u.needed.includes(j))return;
  u.checks[j]=value;sync()
}
el('rtPanel').onclick=e=>{
  const action=e.target.closest('button')?.dataset.action,r=b.rt;
  if(!action)return;
  const {ready,next,step}=rtState();
  if(action==='next')return rtShow('q');
  if(action==='names')return rtEditNames(false);
  if(action==='rna'||action==='cdna')r.mode=action;
  if(action==='tickNext')return recordRT(next,step,true);
  if(action==='finish'&&ready)r.finished=true;
  if(action==='reopen'&&confirm('重新打开逆转录记录进行核对？原来的勾选和上样进度都会保留。'))r.finished=false;
  sync()
};
el('rtPanel').onchange=e=>{
  const a=e.target,key=a.dataset.tick,r=b.rt;
  if(!key)return;
  if(key==='verified')r.verified=a.checked;
  else if(key.startsWith('minus-')){
    const t=r.tubes[+key.split('-')[1]];
    if(!a.checked&&t.minusChecks.some(Boolean)&&!confirm('取消这管 No-RT 并清除它的配液勾选？'))return sync();
    t.minus=a.checked;t.minusChecks=[]
  }else{
    const [i,j]=key.split('-').map(Number);
    return recordRT(rtState().units[i],j,a.checked)
  }
  sync()
};
el('rtPanel').oninput=e=>{
  const a=e.target,r=b.rt,{rt:key,conc:index}=a.dataset;
  if(!key&&index==null)return;
  const local=key&&['source','take','water'].includes(key),t=r.tubes[index];
  if(!local){
    const affected=t?[t]:r.tubes;
    if(affected.some(anyCheck)&&!confirm('修改后需重新核对'+(t?'这份样本':'本批各管')+'的配液量。清除涉及的配液勾选？')){a.value=t?t.conc:r[key];return}
    affected.forEach(clearCheck);r.finished=false;
    if(!t)r.verified=false
  }
  if(t)t.conc=a.value;else r[key]=a.value;
  save();if(key==='source')return;
  // Keep the input itself mounted for decimal typing and mobile keyboards.
  rtTyping=a;renderRT();rtTyping=null
};
function rtPatch(panel,h){
  if(!rtTyping){panel.innerHTML=h;return}
  const temp=document.createElement('div');temp.innerHTML=h;
  const block=rtTyping.closest('.rtFields,.rtRun,.rtLine,#rtScroll');
  if(!block){panel.innerHTML=h;return}
  if(block.id==='rtScroll'){
    const oldRows=block.querySelectorAll('tbody tr');
    temp.querySelectorAll('tbody tr').forEach((row,i)=>{
      const tr=oldRows[i];tr.className=row.className;
      for(let n=3;n<row.cells.length;n++)tr.cells[n].replaceWith(row.cells[n].cloneNode(true))
    })
  }
  for(const cls of ['.rtBanner','.rtTail p','.row:has([data-tick="verified"])']){
    const prev=panel.querySelector(cls),now=temp.querySelector(cls);
    if(prev&&now)prev.replaceWith(now)
  }
  if(block.id!=='rtScroll'&&temp.querySelector('#rtScroll'))el('rtScroll').replaceWith(temp.querySelector('#rtScroll'));
  panel.querySelectorAll('.rtWarn').forEach(x=>x.remove());
  for(const warn of temp.querySelectorAll('.rtWarn'))panel.querySelector('.rtBanner').after(warn);
  el('rtStat').textContent=b.rt.mode==='cdna'?'已有 cDNA':rtState().complete+' / '+rtState().units.length+' 管配好'
}
let rtTyping=null;
function rtCarry(v){
  if(!all().length&&b.rt.tubes.length){
    const names=rtNames(v),lost=b.rt.tubes.filter(t=>!names.includes(t.name)).map(t=>t.name);
    if(lost.length&&!confirm('以下样本未排孔，将只保留在原管单中。继续？\n'+lost.join('、')))return false;
    v.rt=JSON.parse(JSON.stringify(b.rt));setupRT(v);
    v.rt.tab=v.rt.mode==='cdna'||v.rt.finished?'q':'rt';
  }
  return true
}
function addMinus(){
  const {genes,samples}=readEditor(),extra=[];
  for(const [s] of samples)if(s&&!/^ntc$/i.test(s)&&!minusName(s)&&!samples.some(a=>minusName(a[0])&&bare(a[0])===s)&&!extra.some(z=>z[0]===s+'_NoRT'))extra.push([s+'_NoRT',...genes.map(()=>'')]);
  if(!extra.length)return;
  drawEditor(genes,samples.concat(extra));preview();
  el('editgrid').tBodies[0].rows[samples.length].cells[1].querySelector('input').focus()
}
el('addnrt').onclick=addMinus;
el('editMix').onclick=()=>{
  const started=Object.values(b.marks).some(Boolean)||Object.values(b.mixChecks).some(Boolean);
  el('editRecipe').innerHTML=columns.map((label,i)=>'<label>'+label+'<input type="number" min="0" step="any" value="'+b.vol[i]+'" '+(started?'disabled':'')+'></label>').join('');
  el('mixErr').textContent=started?'本板已有勾选，原配方只读。':'';
  el('mixOK').disabled=started;el('mixSetup').showModal()
};
el('mixOK').onclick=()=>{
  const v=[...el('editRecipe').querySelectorAll('input')].map(a=>a.value===''?NaN:+a.value);
  if(!validRecipe(v)||Math.abs(v.slice(0,6).reduce((s,n)=>s+n,0)-2*v[0])>1e-6){
    el('mixErr').textContent='请核对体积和 2× Mix 比例。额外份数为非负整数。';return
  }
  b.vol=v;el('mixSetup').close();sync()
};
el('mixCancel').onclick=()=>el('mixSetup').close();
function signature(board){
  return JSON.stringify(ids.filter(k=>board.items[k]).map(k=>[k,board.items[k].sample,board.genes[board.items[k].g]]))
}
function fromExperiment(input){
  const items={},genes=[];
  for(const [k,w] of Object.entries(input.wells||{})){
    if(!w||!(w.sample||w.kind||w.gene))continue;
    const gene=String(w.gene||'').trim(),name=String(w.sample||'').trim(),rep=String(w.bioRep||'').trim();
    const ctl=w.kind==='NTC'||/^ntc$/i.test(name),neg=w.kind==='NRT'||minusName(name)||/^no.?rt$/i.test(name);
    if(!ids.includes(k)||!gene||(!ctl&&!name)||(!ctl&&neg&&/^(no.?rt|nrt|[−-]rt)$/i.test(name)))throw Error('请先补齐 '+k+' 的引物和样本名。No-RT 填对应样本名并指定对照类型。');
    const base=neg?bare(name):name;
    const sample=ctl?'NTC':base+(rep&&rep!==base?' · '+rep:'')+(neg?'_NoRT':'');
    if(!genes.includes(gene))genes.push(gene);
    items[k]={sample,g:genes.indexOf(gene)}
  }
  const list=Object.values(items);
  for(const p of list)if(minusName(p.sample)&&!list.some(x=>x.sample===bare(p.sample)))throw Error('找不到 '+p.sample+' 的配对样本。请核对 No-RT 与样本的名称和生物学编号。');
  const base=fresh(String(input.title||input.id),genes,items,[],[10,.4,.4,.4,6.8,2,2]);
  setupRT(base);return base
}
window.connectExperiment=input=>{
  const base=fromExperiment(input),key='rtBench-v1:'+String(input.id);
  let cached;
  try{cached=JSON.parse(localStorage.getItem(key)||'null')?.plates?.[0]}catch{throw Error('无法读取原有勾选，未覆盖本地记录。')}
  let saved=cached&&(!input.board||(+cached.touched||0)>=(+input.board.touched||0))?cached:input.board;
  if(saved){
    saved=JSON.parse(JSON.stringify(saved));
    if(saved.example||!validRecipe(saved.vol)||!saved.rt||!Array.isArray(saved.rt.tubes))throw Error('原逆转录草稿需要核对，未覆盖。');
    if(signature(saved)===signature(base))Object.assign(base,saved,{name:base.name});
    else{
      const missing=rtNames(base).length?saved.rt.tubes.filter(t=>!rtNames(base).includes(t.name)):[];
      const started=saved.log?.length||Object.values(saved.mixChecks||{}).some(Boolean);
      if((missing.length||started)&&!confirm('实验孔位或样本已变。仅沿用同名样本的逆转录信息，并另存旧记录。qPCR 勾选将从头开始。是否继续？'))throw Error('已保留原记录，请先核对排板。');
      if(missing.length||started)localStorage.setItem(key+':prior:'+Date.now(),JSON.stringify(saved));
      base.rt=saved.rt;base.vol=saved.vol;base.memo=saved.memo||'';setupRT(base)
    }
  }
  linked=String(input.id);storeKey=key;db={plates:[base],active:0};b=base;sync();
  return true
};
window.currentRTBoard=()=>{
  if(!linked||b.example)throw Error('请从对应的实验打开上样单。');
  if(!b.rt.tubes.length)throw Error('先登记本批 RNA 样本，或在实验中设置孔位。');
  return JSON.parse(JSON.stringify(b))
};


sync()
