'use strict';
/* 浏览器端 ZIP 读写（无外部依赖；STORE 写出，读取兼容 STORE 与 DEFLATE；UTF-8 文件名；CRC32 校验）。
   与电脑端 zip.cjs 的完整备份包格式一致，两边生成的备份可互相恢复。
   暴露 window.ZipB = {createZip, readZip, crc32, sha256Hex, toU8} */
(function(){
  const CRC_TABLE=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1);t[n]=c>>>0}return t})();
  function crc32(u8){let c=0xFFFFFFFF;for(let i=0;i<u8.length;i++)c=CRC_TABLE[(c^u8[i])&0xFF]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
  const enc=new TextEncoder(),dec=new TextDecoder('utf-8');
  function toU8(d){
    if(d instanceof Uint8Array) return d;
    if(d instanceof ArrayBuffer) return new Uint8Array(d);
    if(ArrayBuffer.isView(d)) return new Uint8Array(d.buffer,d.byteOffset,d.byteLength);
    return enc.encode(String(d==null?'':d));
  }
  function dosTime(d){
    const time=((d.getHours()&31)<<11)|((d.getMinutes()&63)<<5)|((d.getSeconds()>>1)&31);
    const date=(((Math.max(1980,d.getFullYear())-1980)&127)<<9)|(((d.getMonth()+1)&15)<<5)|(d.getDate()&31);
    return {time,date};
  }
  function createZip(entries,when){
    const now=when?new Date(when):new Date(),dt=dosTime(now);
    const parts=[],centrals=[];let offset=0;
    for(const e of entries){
      const name=enc.encode(String(e.name).replace(/\\/g,'/').replace(/^\/+/,''));
      const data=toU8(e.data);
      const t=e.mtime?dosTime(new Date(e.mtime)):dt;
      const crc=crc32(data);
      const lh=new Uint8Array(30),lv=new DataView(lh.buffer);
      lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint16(8,0,true);
      lv.setUint16(10,t.time,true);lv.setUint16(12,t.date,true);lv.setUint32(14,crc,true);
      lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);lv.setUint16(28,0,true);
      parts.push(lh,name,data);
      const ch=new Uint8Array(46),cv=new DataView(ch.buffer);
      cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);
      cv.setUint16(12,t.time,true);cv.setUint16(14,t.date,true);cv.setUint32(16,crc,true);
      cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);
      cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);
      centrals.push(ch,name);
      offset+=lh.length+name.length+data.length;
    }
    const cdLen=centrals.reduce((a,x)=>a+x.length,0);
    const eocd=new Uint8Array(22),ev=new DataView(eocd.buffer);
    ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
    ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);ev.setUint32(12,cdLen,true);ev.setUint32(16,offset,true);ev.setUint16(20,0,true);
    const out=new Uint8Array(offset+cdLen+22);let p=0;
    for(const x of parts.concat(centrals)){out.set(x,p);p+=x.length}
    out.set(eocd,p);
    return out;
  }
  async function inflateRaw(u8){
    if(typeof DecompressionStream==='function'){
      try{
        const ds=new DecompressionStream('deflate-raw');
        const ab=await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
        return new Uint8Array(ab);
      }catch(e){throw Error('ZIP 解压失败: '+e.message)}
    }
    throw Error('当前浏览器不支持解压 DEFLATE 压缩的 ZIP；本系统导出的完整备份为 STORE 格式，可直接恢复');
  }
  async function readZip(input){
    const buf=input instanceof Uint8Array?input:new Uint8Array(input);
    if(buf.length<22) throw Error('ZIP 文件过小或损坏');
    const dv=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
    let p=buf.length-22;const min=Math.max(0,buf.length-65557);
    while(p>=min&&dv.getUint32(p,true)!==0x06054b50)p--;
    if(p<min) throw Error('不是有效的 ZIP 文件（找不到目录结尾）');
    const count=dv.getUint16(p+10,true),cdSize=dv.getUint32(p+12,true),cdOff=dv.getUint32(p+16,true);
    if(count===0xFFFF||cdSize===0xFFFFFFFF||cdOff===0xFFFFFFFF) throw Error('不支持 ZIP64 格式');
    if(cdOff+cdSize>buf.length) throw Error('ZIP 中央目录越界');
    const entries=[],map={};let o=cdOff;
    for(let i=0;i<count;i++){
      if(o+46>buf.length||dv.getUint32(o,true)!==0x02014b50) throw Error('ZIP 中央目录损坏');
      const flags=dv.getUint16(o+8,true),method=dv.getUint16(o+10,true),crc=dv.getUint32(o+16,true);
      const compSize=dv.getUint32(o+20,true),uncompSize=dv.getUint32(o+24,true);
      const nameLen=dv.getUint16(o+28,true),extraLen=dv.getUint16(o+30,true),cmtLen=dv.getUint16(o+32,true),lho=dv.getUint32(o+42,true);
      if(flags&1) throw Error('不支持加密 ZIP');
      if(compSize===0xFFFFFFFF||uncompSize===0xFFFFFFFF||lho===0xFFFFFFFF) throw Error('不支持 ZIP64 格式');
      const name=dec.decode(buf.subarray(o+46,o+46+nameLen));
      o+=46+nameLen+extraLen+cmtLen;
      if(lho+30>buf.length||dv.getUint32(lho,true)!==0x04034b50) throw Error('ZIP 本地文件头损坏: '+name);
      const ln=dv.getUint16(lho+26,true),le=dv.getUint16(lho+28,true),dataOff=lho+30+ln+le;
      if(dataOff+compSize>buf.length) throw Error('ZIP 数据越界: '+name);
      const raw=buf.subarray(dataOff,dataOff+compSize);
      let data;
      if(method===0) data=raw.slice();
      else if(method===8) data=await inflateRaw(raw);
      else throw Error('不支持的 ZIP 压缩方式('+method+'): '+name);
      if(data.length!==uncompSize||crc32(data)!==crc) throw Error('ZIP 文件校验失败（CRC 不一致）: '+name);
      entries.push({name,data,size:data.length,crc});map[name]=data;
    }
    return {entries,map};
  }
  async function sha256Hex(data){
    if(!(self.crypto&&self.crypto.subtle)) throw Error('当前页面不是安全上下文（需 https 或 localhost），无法计算 SHA-256 校验值');
    const buf=await crypto.subtle.digest('SHA-256',toU8(data));
    const u8=new Uint8Array(buf);let s='';for(const b of u8)s+=b.toString(16).padStart(2,'0');return s;
  }
  window.ZipB={createZip,readZip,crc32,sha256Hex,toU8,decodeText:u8=>dec.decode(u8)};
})();
