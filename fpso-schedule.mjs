const dayMs = 86400000;
const excelEpoch = Date.UTC(1899,11,30);
const sectionName = 'REGULAR FVSB OPERATIONS PERSONNEL';
const normalize = value => String(value ?? '').trim().replace(/\s+/g,' ').toUpperCase();
const days = (start, count) => Array.from({length:count}, (_, index) => new Date(start + index * dayMs).toISOString().slice(0,10));
const maxWorkbookSize = 12 * 1024 * 1024;
const maxPartSize = 20 * 1024 * 1024;

// Read only the workbook parts needed for the selected file. No workbook is uploaded.
export function openWorkbookZip(buffer) {
  const zip = new DataView(buffer);
  const size = zip.byteLength;
  const decoder = new TextDecoder();
  const invalid = () => new Error('เปิดไฟล์ .xlsx ไม่สำเร็จ กรุณาเลือกไฟล์ Excel ที่ไม่ได้เข้ารหัส');
  let end = size - 22;
  while (end >= Math.max(0,size - 65557)) {
    if (zip.getUint32(end,true) === 0x06054b50 && end + 22 + zip.getUint16(end + 20,true) === size) break;
    end--;
  }
  if (end < Math.max(0,size - 65557) || zip.getUint32(end + 4,true) !== 0) throw invalid();
  const entries = new Map();
  const total = zip.getUint16(end + 10,true);
  const directory = zip.getUint32(end + 16,true);
  const directoryEnd = directory + zip.getUint32(end + 12,true);
  if (directoryEnd > end) throw invalid();
  let offset = directory;
  for (let i = 0; i < total; i++) {
    if (offset + 46 > directoryEnd || zip.getUint32(offset,true) !== 0x02014b50) throw invalid();
    const nameLength = zip.getUint16(offset + 28,true);
    if (offset + 46 + nameLength > directoryEnd) throw invalid();
    const name = decoder.decode(new Uint8Array(buffer,offset + 46,nameLength));
    entries.set(name,{
      flags:zip.getUint16(offset + 8,true), method:zip.getUint16(offset + 10,true),
      compressed:zip.getUint32(offset + 20,true), size:zip.getUint32(offset + 24,true),
      start:zip.getUint32(offset + 42,true)
    });
    offset += 46 + nameLength + zip.getUint16(offset + 30,true) + zip.getUint16(offset + 32,true);
  }
  return async (name) => {
    const part = entries.get(name);
    if (!part) return '';
    if (part.flags & 1 || part.size > maxPartSize || part.start + 30 > directory || zip.getUint32(part.start,true) !== 0x04034b50) throw invalid();
    const start = part.start + 30 + zip.getUint16(part.start + 26,true) + zip.getUint16(part.start + 28,true);
    if (start + part.compressed > directory || ![0,8].includes(part.method)) throw invalid();
    const bytes = new Uint8Array(buffer,start,part.compressed);
    if (part.method === 0) {
      if (bytes.length !== part.size) throw invalid();
      return decoder.decode(bytes);
    }
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks = [];
    let length = 0;
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > part.size) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(decoder.decode(value,{stream:true}));
    }
    if (length !== part.size) throw invalid();
    return chunks.join('') + decoder.decode();
  };
}

export function documentXml(text) {
  if (!text || /<!DOCTYPE/i.test(text)) throw new Error('โครงสร้างไฟล์ Excel ไม่สมบูรณ์');
  const document = new DOMParser().parseFromString(text,'application/xml');
  if (document.querySelector('parsererror')) throw new Error('โครงสร้างไฟล์ Excel ไม่สมบูรณ์');
  return document;
}

const all = (element, name) => Array.from(element.getElementsByTagNameNS('*',name));
const textRuns = element => all(element,'t').map(node => node.textContent).join('');
function columnNumber(ref) {
  const letters = ref.match(/^[A-Z]+/)?.[0] || '';
  return Array.from(letters).reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64,0);
}

export async function readFvsbSchedule(file, {includePeople = false} = {}) {
  if (file.size > maxWorkbookSize) throw new Error('เลือกไฟล์ Excel ขนาดไม่เกิน 12 MB');
  const readPart = openWorkbookZip(await file.arrayBuffer());
  const [bookText, relationshipsText, stringsText] = await Promise.all([
    readPart('xl/workbook.xml'),readPart('xl/_rels/workbook.xml.rels'),readPart('xl/sharedStrings.xml')
  ]);
  const book = documentXml(bookText);
  const sheet = all(book,'sheet').find(node => normalize(node.getAttribute('name')) === 'MEDCO & FVSB');
  if (!sheet) throw new Error('ไม่พบชีต MEDCO & FVSB');
  const relId = Array.from(sheet.attributes).find(attribute => attribute.localName === 'id')?.value;
  const target = all(documentXml(relationshipsText),'Relationship').find(node => node.getAttribute('Id') === relId)?.getAttribute('Target');
  if (!target || !/^(?:\/xl\/)?worksheets\/[\w.-]+\.xml$/.test(target)) throw new Error('เปิดชีต MEDCO & FVSB ไม่สำเร็จ');
  const source = documentXml(await readPart(target.startsWith('/') ? target.slice(1) : 'xl/' + target));
  const strings = stringsText ? all(documentXml(stringsText),'si').map(textRuns) : [];
  const rows = all(source,'row').map(row => new Map(all(row,'c').flatMap(cell => {
    const type = cell.getAttribute('t');
    const value = all(cell,'v')[0]?.textContent;
    const decoded = type === 's' ? strings[Number(value)] : type === 'inlineStr' ? textRuns(cell) : value;
    return decoded ? [[columnNumber(cell.getAttribute('r') || ''),decoded]] : [];
  })));
  const date1904 = ['1','true'].includes(all(book,'workbookPr')[0]?.getAttribute('date1904'));
  return parseFvsbRows(rows,date1904,{includePeople});
}

export async function parseFvsbRows(rows, date1904 = false, {includePeople = false} = {}) {
  const start = rows.findIndex(row => normalize(row.get(2)) === sectionName);
  if (start < 0) throw new Error('ไม่พบหัวข้อ ' + sectionName);
  const end = rows.findIndex((row,index) => index > start && /^(REGULAR|MEDCO)\b.*\b(PERSONNEL|MANPOWER|VISITORS)\b/.test(normalize(row.get(2))));
  const headerEnd = rows.findIndex(row => normalize(row.get(2)) === 'NAME' && normalize(row.get(4)) === 'POSITION');
  if (headerEnd < 0 || headerEnd >= start) throw new Error('ไม่พบส่วนหัวของตารางวันที่');
  const epoch = date1904 ? Date.UTC(1904,0,1) : excelEpoch;
  let dateColumns;
  for (let index = 0; index < headerEnd; index++) {
    const columns = [...rows[index]].filter(([column,value]) => {
      const serial = Number(value);
      if (column < 5 || !Number.isInteger(serial) || serial < 35000 || serial > 80000) return false;
      const date = new Date(epoch + serial * dayMs);
      return date.getUTCDate() === 1;
    }).sort(([a],[b]) => a-b);
    for (const header of rows.slice(index + 1,headerEnd)) {
      const dates = new Map();
      const seenMonths = new Set();
      for (const [column,serial] of columns) {
        const timestamp = epoch + Number(serial) * dayMs;
        const date = new Date(timestamp);
        const lastDay = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
        const monthDays = days(timestamp,lastDay);
        const month = monthDays[0].slice(0,7);
        if (seenMonths.has(month) || monthDays.some((_,day) => Number(header.get(column+day)) !== day+1 || dates.has(column+day))) {
          dates.clear();
          break;
        }
        seenMonths.add(month);
        monthDays.forEach((day,index) => dates.set(column+index,day));
      }
      if (dates.size > (dateColumns?.size || 0)) dateColumns = dates;
    }
  }
  if (!dateColumns) throw new Error('อ่านคอลัมน์วันที่ไม่สำเร็จ กรุณาตรวจแถวเดือนและเลขวันที่');
  const movements = new Map();
  const people = [];
  let company = '';
  let position = '';
  let slot;
  for (const row of rows.slice(start+1,end < 0 ? undefined : end)) {
    const name = String(row.get(2) ?? '').trim();
    if (!name) continue;
    const number = Number(row.get(1));
    if (Number.isInteger(number) && number > 0) slot = number;
    company = String(row.get(3) ?? '').trim() || company;
    position = String(row.get(4) ?? '').trim() || position;
    const entries = {};
    for (const [column,raw] of row) {
      const date = dateColumns.get(column);
      if (!date) continue;
      const code = normalize(raw);
      if (code !== 'HO' && code !== 'HI') {
        if (includePeople && /^\d+$/.test(code) && Number(code) > 0) entries[date] = Number(code);
        continue;
      }
      if (includePeople) entries[date] = code;
      if (!movements.has(date)) movements.set(date,{HO:[],HI:[]});
      movements.get(date)[code].push(normalize(name));
    }
    if (includePeople) people.push({name,company,position,...(slot === undefined ? {} : {slot}),entries});
  }
  const rounds = {};
  await Promise.all([...movements].map(async ([date,{HO,HI}]) => {
    const bytes = new TextEncoder().encode(JSON.stringify([HO.sort(),HI.sort()]));
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
    rounds[date] = {up:HO.length,down:HI.length,fingerprint};
  }));
  const schedule = {months:[...new Set([...dateColumns.values()].map(date => date.slice(0,7)))].sort(),rounds};
  if (includePeople) schedule.people = people;
  return schedule;
}

export function compareFvsbSchedules(previous, current) {
  if (!previous) return {};
  const overlap = new Set(current.months.filter(month => previous.months.includes(month)));
  const changed = {};
  for (const date of new Set([...Object.keys(previous.rounds),...Object.keys(current.rounds)])) {
    if (!overlap.has(date.slice(0,7))) continue;
    const before = previous.rounds[date];
    const after = current.rounds[date];
    if (!before) changed[date] = 'added';
    else if (!after) changed[date] = 'removed';
    else if (before.fingerprint !== after.fingerprint) changed[date] = 'updated';
  }
  return changed;
}
