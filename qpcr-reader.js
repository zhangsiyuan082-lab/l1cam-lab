'use strict';
// 只读逐孔结果。所有格式共用表头识别和孔位校验，不推算样本身份，也不执行公式。
(function () {
  const maxBytes = 32 * 1024 * 1024;
  const clean = v => String(v ?? '').trim();
  // 部分仪器把 Ct 中的 t 导出成西里尔字母 т。
  const key = v => clean(v).normalize('NFKC').toLowerCase().replace(/т/g,'t').replace(/[\s_-]/g,'');
  const noHeader = '找不到逐孔结果，请提供 Well Position（或 Well）和 Ct（或 Cq）两列。';
  const corrupt = '工作簿损坏或格式不受支持，请重新导出 Results 表或粘贴逐孔数据。';
  const position = /^([A-H])0?([1-9]|1[0-2])$/i;
  const ctHeading = /^(?:ct|cq|c\(t\)|c\(q\)|ct值|cq值|ctvalue|cqvalue|ct\/cq|cq\/ct|cp)$/;

  function headings(row) {
    const h = row.map(key);
    let well = h.findIndex(s => /^(wellposition|welllocation|position|pos|孔位|孔位置|位置)$/.test(s));
    if (well < 0) well = h.findIndex(s => /^(well|孔|孔号)$/.test(s));
    const ct = h.findIndex(s => ctHeading.test(s));
    if (well < 0 || ct < 0) return null;
    if (h.filter(s => ctHeading.test(s)).length > 1 || h.indexOf(h[well], well+1) >= 0)
      throw Error('结果表有多列孔位或 Ct/Cq，需先选定单列再导入。');
    return {
      well, ct,
      sample: h.findIndex(s => /^(samplename|sample|sampleid|样本|样品|样本名|样品名|样本名称|样品名称)$/.test(s)),
      gene: h.findIndex(s => /^(targetname|target|genename|gene|靶标|靶标名称|基因|基因名|目标基因)$/.test(s)),
      omit: h.findIndex(s => /^(omit|omitted|exclude|excluded|排除|剔除|忽略)$/.test(s)),
      task: h.findIndex(s => /^(task|任务)$/.test(s))
    };
  }

  function results(table, sheet, plain = false) {
    const rows = [], seen = new Set(), missing = [], warnings = [];
    let cols;
    const start = table.findIndex(row => row && (cols = headings(row)));
    if (start < 0) {
      if (!plain || !table.length || !table.every(r => r.length === 2 && position.test(clean(r[0])))) return null;
      cols = {well:0, ct:1};
    }
    for (let i = start + 1; i < table.length; i++) {
      const r = table[i];
      if (!r || !r.some(clean)) continue;
      const raw = clean(r[cols.well]), value = clean(r[cols.ct]);
      if (/^\[[^\]]+\]$/.test(clean(r[0])) && r.slice(1).every(x => !clean(x))) {
        if (table.slice(i+1).some(row => row && headings(row)))
          throw Error('文件中有多段结果，请按板次分开导入。');
        break;
      }
      // 部分工作表在空行后还附有手算区域。仅当余下所有行都没有孔位时才忽略。
      if (rows.length && !raw && !table[i-1]?.some(clean) && !table.slice(i).some(row => row && clean(row[cols.well]))) {
        warnings.push('已忽略空行后没有孔位的附表。');
        break;
      }
      if (!raw && !value) continue;
      const m = position.exec(raw);
      if (!m) {
        // QuantStudio 在表格末尾附有分析设置，前两列是键和值。
        if (!value && cols.well === 1 && /^(Analysis Type|Endogenous Control|RQ Min\/Max Confidence Level|Reference Sample)$/i.test(clean(r[0]))) continue;
        throw Error('结果表中有无效孔位，请检查第 ' + (i+1) + ' 行。仅支持 A1–H12 的 96 孔板。');
      }
      const well = m[1].toUpperCase() + Number(m[2]);
      if (plain && start >= 0 && r.slice(table[start].length).some(clean))
        throw Error(well + ' 的列数多于表头，请核对分隔符及小数点。');
      if (seen.has(well)) throw Error('重复孔位 ' + well + '，请先按板次或靶标分开，确保每孔一行。');
      seen.add(well);
      let ct = null, ctStatus = '';
      if (/^(?:undetermined|n\.?d\.?|not detected|未检出|未判定)$/i.test(value)) ctStatus = 'nd';
      else if (/^(?:|--?|未测|未录入|空白|n\/a)$/i.test(value)) {
        ctStatus = 'missing';
        missing.push(well);
      } else {
        const number = value.replace(',', '.');
        if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(number) || !Number.isFinite(+number))
          throw Error(well + ' 的 Ct/Cq 无效，请检查原始数值或填写 ND。');
        ct = +number;
      }
      const flag = clean(r[cols.omit]);
      const omit = /^(true|yes|y|1|是|剔除|排除)$/i.test(flag);
      if (!omit && !/^(false|no|n|0|否|)$/i.test(flag)) throw Error(well + ' 的 Omit 标记无法识别，请核对。');
      rows.push({well, ct, ctStatus, sample:clean(r[cols.sample]), gene:clean(r[cols.gene]), omit, task:clean(r[cols.task])});
    }
    if (!rows.length) throw Error('表头下没有可读取的孔位。');
    if (missing.length) warnings.push(missing.length + ' 孔 Ct/Cq 空白或未测，按缺失处理（' + missing.join('、') + '）。');
    return {rows, warnings, sheet};
  }

  // 保留引号内的分隔符、换行和双引号，也保留最后一个空单元格。
  function delimited(text, sep) {
    const table = [];
    let row = [], field = '', quoted = false, closed = false;
    for (let i=0; i<=text.length; i++) {
      const c = text[i];
      if (closed && c !== sep && c !== '\n' && c !== undefined) {
        if (c === ' ') continue;
        throw Error('引号后的内容无法识别，请检查分隔符。');
      }
      if (quoted) {
        if (c === undefined) throw Error('文本中有未闭合的引号。');
        if (c !== '"') field += c;
        else if (text[i+1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (c === '"' && !field) quoted = true;
      else if (c === sep || c === '\n' || c === undefined) {
        row.push(field);
        field = '';
        closed = false;
        if (c !== sep) {
          table.push(row);
          row = [];
        }
      } else field += c;
    }
    return table;
  }

  function parse(text) {
    const input = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n');
    if (!input.trim()) throw Error('请提供逐孔结果。');
    const lines = input.split('\n');
    // 先按表头选择分隔符，避免文件说明行、样本名中的逗号干扰判断。
    for (const sep of ['\t', ',', ';']) {
      if (!lines.some(line => line.includes(sep) && headings(line.replace(/"/g,'').split(sep)))) continue;
      const data = delimited(input, sep);
      const out = results(data, 'Results', true);
      if (!out) throw Error(noHeader);
      return out;
    }
    const nonempty = lines.filter(s => s.trim());
    const sep = ['\t', ';', ','].find(c => nonempty.every(s => s.includes(c)));
    const data = sep ? delimited(nonempty.join('\n'), sep) : nonempty.map(s => s.trim()
      .replace(/^Well\s+Position\s+/i,'WellPosition ').split(/\s+/));
    // 仅用空格分隔时无法区分多词表头（例如 Ct Mean），只接收清晰的两列。
    if (!sep && data.some(row => row.length !== 2)) throw Error(noHeader);
    const out = results(data, 'Results', true);
    if (!out) throw Error(noHeader);
    return out;
  }

  // 只在选定的工作表中找逐孔结果，绝不跨表拼接孔位。
  function selectSheet(sheets, load) {
    const preferred = sheets.filter(s => /^(results?|结果|实验结果)$/i.test(s.name.trim()));
    let found;
    for (const s of preferred.length ? preferred : sheets) {
      const data = results(load(s), s.name);
      if (!data) continue;
      if (found) throw Error('多个工作表含逐孔结果，请单独导出其中一张表。');
      found = data;
    }
    if (!found) throw Error(noHeader);
    return found;
  }

  function decode(bytes) {
    const bom = bytes[0] * 256 + bytes[1];
    if (bom === 0xfffe || bom === 0xfeff)
      return new TextDecoder(bom === 0xfffe ? 'utf-16le' : 'utf-16be').decode(bytes);
    try { return new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
    catch { return new TextDecoder('gb18030').decode(bytes); }
  }

  async function xlsx(bytes) {
    if (!window.ZipB || typeof DOMParser === 'undefined') throw Error('当前环境无法读取 XLSX，可粘贴 Results 表。');
    const {map} = await window.ZipB.readZip(bytes);
    if (!map['xl/workbook.xml']) throw Error('请选择 Excel 工作簿。如文件是压缩包，请先解压后选择其中的结果表。');
    const xml = file => {
      if (!file || !map[file]) throw Error(corrupt);
      const src = decode(map[file]);
      if (/<!DOCTYPE/i.test(src)) throw Error(corrupt);
      const doc = new DOMParser().parseFromString(src, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw Error(corrupt);
      return doc;
    };
    const all = (node, tag) => Array.from(node.getElementsByTagNameNS('*', tag));
    const rich = node => all(node,'t').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const links = new Map();
    for (const link of all(xml('xl/_rels/workbook.xml.rels'), 'Relationship')) {
      const target = link.getAttribute('Target') || '';
      if (/\/worksheet$/.test(link.getAttribute('Type')) && link.getAttribute('TargetMode') !== 'External')
        links.set(link.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//,''));
    }
    const sheets = all(xml('xl/workbook.xml'), 'sheet').map(s => ({
      name:s.getAttribute('name') || '', path:links.get(Array.from(s.attributes).find(a => a.localName === 'id')?.value)
    })).filter(s => s.path);
    const strings = map['xl/sharedStrings.xml'] ? all(xml('xl/sharedStrings.xml'), 'si').map(rich) : [];
    return selectSheet(sheets, s => {
      const data = [];
      for (const row of all(xml(s.path), 'row')) {
        const cells = [];
        for (const c of all(row,'c')) {
          const ref = /^([A-Z]{1,3})\d+$/.exec(c.getAttribute('r') || '');
          const index = ref ? Array.from(ref[1]).reduce((n,ch) => n*26 + ch.charCodeAt(0)-64,0) - 1 : cells.length;
          const type = c.getAttribute('t');
          const v = all(c,'v')[0]?.textContent ?? '';
          if (type === 's' && (!/^\d+$/.test(v) || strings[+v] === undefined)) throw Error(corrupt);
          if (index >= 16384 || index in cells) throw Error(corrupt);
          cells[index] = type === 's' ? strings[+v] : type === 'inlineStr' ? rich(c) : type === 'b' ? v === '1' : v;
        }
        const n = row.hasAttribute('r') ? +row.getAttribute('r') - 1 : data.length;
        if (!Number.isInteger(n) || n < 0 || n >= 1048576 || n in data) throw Error(corrupt);
        data[n] = cells;
      }
      return data;
    });
  }

  // Excel 97–2003 的复合文档。仅提取 Workbook 流，按 FAT 链访问非连续扇区。
  const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (v,i) => v.getUint16(i,true);
  const u32 = (v,i) => v.getUint32(i,true);
  const unicode = new TextDecoder('utf-16le');
  function workbook(bytes) {
    const file = view(bytes);
    const size = 2 ** u16(file,30);
    if (![512,4096].includes(size) || u16(file,28) !== 0xfffe) throw Error(corrupt);
    const sectors = Math.floor(bytes.length / size) - 1;
    function sector(n) {
      if (n >= sectors) throw Error(corrupt);
      return bytes.subarray(size*(n+1), size*(n+2));
    }
    const fat = [];
    const count = u32(file,44);
    if (count > sectors) throw Error(corrupt);
    for (let i=0; i<109 && fat.length<count; i++) fat.push(view(sector(u32(file,76+i*4))));
    let next = u32(file,68);
    for (let i=0; i<u32(file,72) && fat.length<count; i++) {
      const block = view(sector(next));
      for (let j=0; j<size-4 && fat.length<count; j+=4) fat.push(view(sector(u32(block,j))));
      next = u32(block,size-4);
    }
    function chain(first, length, mini) {
      const blockSize = mini ? 64 : size;
      const seen = new Set(), blocks = [];
      let n = first;
      while (n !== 0xfffffffe) {
        if (seen.has(n) || blocks.length * blockSize >= bytes.length) throw Error(corrupt);
        seen.add(n);
        const part = mini ? mini.pool.subarray(n*64,n*64+64) : sector(n);
        if (part.length !== blockSize) throw Error(corrupt);
        blocks.push(part);
        if (length && blocks.length*blockSize >= length) break;
        if (!mini && !fat[Math.floor(n*4/size)]) throw Error(corrupt);
        n = mini ? u32(mini.fat,n*4) : u32(fat[Math.floor(n*4/size)], n*4%size);
      }
      const total = blocks.length*blockSize;
      if (length > total) throw Error(corrupt);
      const out = new Uint8Array(total);
      blocks.forEach((b,i) => out.set(b, i*blockSize));
      return out.subarray(0,length || total);
    }
    const dir = chain(u32(file,48)), dv = view(dir);
    let book;
    for (let i=0; i<dir.length; i+=128) {
      if (dir[i+66] !== 2) continue;
      const name = unicode.decode(dir.subarray(i,i+Math.min(64,u16(dv,i+64)))).replace(/\0+$/,'');
      if (/^(Workbook|Book)$/i.test(name)) book = [u32(dv,i+116),u32(dv,i+120)];
      if (name === 'EncryptedPackage') throw Error('请另存为未加密的工作簿。');
    }
    if (!book || !book[1]) throw Error(corrupt);
    if (book[1] >= u32(file,56)) return chain(...book);
    return chain(...book, {
      pool: chain(u32(dv,116),u32(dv,120)),
      fat: view(chain(u32(file,60),u32(file,64)*size))
    });
  }

  // BIFF8 的共享字符串可跨多个 CONTINUE 记录，字符宽度也可在续段边界改变。
  function sharedStrings(parts) {
    if (!parts.length) return [];
    const count = u32(parts[0],4);
    let block = 0, off = 8;
    const more = () => {
      if (++block >= parts.length) throw Error(corrupt);
      off = 0;
    };
    const byte = () => {
      if (off === parts[block].byteLength) more();
      return parts[block].getUint8(off++);
    };
    const word = () => byte() + 256*byte();
    const strings = [];
    for (let i=0; i<count; i++) {
      const len = word(), flags = byte();
      const runs = flags & 8 ? word() : 0;
      const ext = flags & 4 ? word() + 65536*word() : 0;
      let wide = flags & 1, s = '';
      for (let j=0; j<len; j++) {
        if (off === parts[block].byteLength) { more(); wide = byte() & 1; }
        s += String.fromCharCode(wide ? word() : byte());
      }
      for (let j=0; j<runs*4 + ext; j++) byte();
      strings.push(s);
    }
    return strings;
  }

  // BIFF8 的 RK 是压缩整数或双精度数的高 30 位，最低位标识是否除以 100。
  function rk(code) {
    const tmp = new DataView(new ArrayBuffer(8));
    tmp.setUint32(4,code & ~3,true);
    return (code & 2 ? code >> 2 : tmp.getFloat64(0,true)) / (code & 1 ? 100 : 1);
  }
  function xls(bytes) {
    const stream = workbook(bytes), dv = view(stream);
    function records(start, consume) {
      for (let p=start; p+4<=stream.length;) {
        const id = u16(dv,p), len = u16(dv,p+2);
        if (id === 0x000a) return;
        if (p+4+len > stream.length) throw Error(corrupt);
        consume(id, new DataView(stream.buffer,stream.byteOffset+p+4,len));
        p += 4 + len;
      }
      throw Error(corrupt);
    }
    if (u16(dv,0) !== 0x0809 || u16(dv,4) !== 0x0600) throw Error(corrupt);
    const sheets = [], sst = [];
    let readingSst = false;
    records(0, (id,d) => {
      if (id === 0x002f) throw Error('请另存为未加密的工作簿。');
      if (id === 0x0085 && d.getUint8(5) === 0) {
        const length = d.getUint8(6), wide = d.getUint8(7) & 1;
        let name = '';
        for (let i=0; i<length; i++) name += String.fromCharCode(wide ? u16(d,8+i*2) : d.getUint8(8+i));
        sheets.push({name, offset:u32(d,0)});
      }
      readingSst = id === 0x00fc || (readingSst && id === 0x003c);
      if (readingSst) sst.push(d);
    });
    const strings = sharedStrings(sst);
    return selectSheet(sheets, s => {
      const data = [];
      records(s.offset, (id,d) => {
        if (![0x00fd,0x0203,0x0205,0x027e,0x00bd,0x0006].includes(id)) return;
        const row = u16(d,0), col = u16(d,2);
        const r = data[row] || (data[row] = []);
        if (id === 0x00fd) {
          const value = strings[u32(d,6)];
          if (value === undefined) throw Error(corrupt);
          r[col] = value;
        } else if (id === 0x0203) r[col] = d.getFloat64(6,true);
        else if (id === 0x0205) r[col] = d.getUint8(7) ? '#ERROR' : !!d.getUint8(6);
        else if (id === 0x027e) r[col] = rk(u32(d,6));
        else if (id === 0x00bd) {
          for (let j=4; j+6<=d.byteLength-2; j+=6) r[col+(j-4)/6] = rk(u32(d,j+2));
        } else if (u16(d,12) !== 0xffff) r[col] = d.getFloat64(6,true);
      });
      return data;
    });
  }

  async function read(file) {
    if (!file || file.size === 0 || typeof file.arrayBuffer !== 'function') throw Error('请选择非空的仪器结果文件。');
    if (file.size > maxBytes) throw Error('文件超过 32 MB，请单独导出 Results 工作表。');
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return xls(bytes);
      if (bytes[0] === 0x50 && bytes[1] === 0x4b) return await xlsx(bytes);
      return parse(decode(bytes));
    } catch (err) {
      if (err instanceof RangeError) throw Error(corrupt);
      throw err;
    }
  }

  window.QpcrReader = {parse, read};
})();
