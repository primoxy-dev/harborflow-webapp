import {crewHeaders,readCrewExcel,compareCrew,mergeCrew} from './lib/crew-details-excel.mjs';
import {reportStatus,expiryWarning,medicalDate} from './lib/fvsb-medical.mjs';
const escapeHtml = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateLabel = date => date.slice(8, 10) + '-' + months[Number(date.slice(5, 7)) - 1] + '-' + date.slice(2, 4);
const instance = new WeakMap();
const widths = [4, 15, 12, 3, 4, 5, 4, 18, 12, 11, 12];
const columns = ['NO.', 'NAME', 'RANK', 'DOB', 'AGE', 'Nearest Airport', 'RESIDENCE', 'CONTACT NO.', 'EMAIL'];
const cellLabels = ['No.', 'Name', 'Rank', 'Birth day', 'Birth month', 'Birth year', 'Age', 'Nearest airport', 'Residence', 'Contact no.', 'Email'];
const sizes = ['A4', 'A3', 'letter', 'legal'];
const orientations = ['landscape', 'portrait'];
const marginSides = ['Top', 'Right', 'Bottom', 'Left'];
const initialPrint = { size: 'A4', orientation: 'landscape', Top: 8, Right: 8, Bottom: 8, Left: 8, font: 9, first: 1, last: '', repeat: true, gridlines: true };
const emptyMessage = 'นำเข้าไฟล์ข้อมูลลูกเรือเพื่อแสดงตาราง';

async function request(action, payload) {
  const response = await fetch('/api/operations' + (payload ? '' : '?action=' + action), payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload })
  } : { cache: 'no-store' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(result.error || 'โหลดข้อมูลลูกเรือไม่สำเร็จ'), { status: response.status });
  return result;
}

function rosterHeading(roster, level) {
  return '<header class="hfc-document"><' + level + '>' + escapeHtml(roster.title) + '</' + level +
    '><p><span>Year ' + escapeHtml(roster.year) + '</span><span>Last updated <b>' +
    dateLabel(roster.updated) + '</b></span></p></header>';
}

function rosterTable(rows, spreadsheet, editing = false) {
  const groups = [];
  rows.forEach((row, index) => {
    if (row[2].trim() || !groups.length) groups.push([]);
    groups.at(-1).push({ row, index });
  });
  const letters = spreadsheet ? '<tr class="hfc-letters" aria-hidden="true"><td></td>' +
    widths.map((_, index) => '<td>' + String.fromCharCode(65 + index) + '</td>').join('') + '</tr>' : '';
  const grid = groups.map(group => '<tbody>' + group.map(({ row, index }, groupIndex) =>
    '<tr>' + (spreadsheet ? '<td class="hfc-number">' + (index + 4) + (editing ?
      '<button type="button" data-hfc-remove="' + index + '" aria-label="Remove row ' + (index + 1) + '">×</button>' : '') + '</td>' : '') +
    row.map((value, column) => {
      if (column === 2 && groupIndex && !editing) {
        return spreadsheet ? '<td class="hfc-mobile-rank" data-label="Rank">' + escapeHtml(group[0].row[2]) + '</td>' : '';
      }
      const attributes = column === 2 && !editing ? ' class="hfc-rank" rowspan="' + group.length + '"' :
        ([0, 3, 4, 5, 6].includes(column) ? ' class="hfc-center"' : '');
      return '<td' + attributes + (spreadsheet ? ' data-label="' + cellLabels[column] + '"' : '') + '>' +
        (editing ? '<textarea rows="1" maxlength="500" aria-label="' + cellLabels[column] + ', row ' + (index + 1) +
          '" data-row="' + index + '" data-column="' + column + '">\n' + escapeHtml(value) + '</textarea>' : escapeHtml(value)) + '</td>';
    }).join('') + '</tr>').join('') + '</tbody>').join('');
  return '<table class="hfc-table" aria-label="Crew details"><colgroup>' +
    (spreadsheet ? '<col class="hfc-gutter">' : '') +
    widths.map(width => '<col style="width:' + (spreadsheet ? width * .975 : width) + '%">').join('') + '</colgroup><thead>' +
    letters + '<tr>' + (spreadsheet ? '<td class="hfc-number" aria-hidden="true">3</td>' : '') +
    columns.map(title => title === 'DOB' ? '<th scope="colgroup" colspan="3">DOB</th>' :
      '<th scope="col">' + title + '</th>').join('') + '</tr></thead>' + grid + '</table>';
}

function options(values, current, label = value => value) {
  return values.map(value => '<option value="' + escapeHtml(value) + '"' + (value === current ? ' selected' : '') +
    '>' + escapeHtml(label(value)) + '</option>').join('');
}

function settingsForm(settings, total, open) {
  const number = (label, name, min, max, unit = '') =>
    '<label>' + label + unit + '<input type="number" name="' + name + '" min="' + min + '" max="' + max +
    '" value="' + settings[name] + '"></label>';
  const checkbox = (label, name) => '<label class="hfc-check"><input type="checkbox" name="' + name +
    '"' + (settings[name] ? ' checked' : '') + '>' + label + '</label>';
  return '<details class="hfc-print-settings"' + (open ? ' open' : '') + '><summary>ตั้งค่าการพิมพ์</summary><div class="hfc-page-options">' +
    '<fieldset><legend>Paper</legend><label>Paper size <select name="size">' + options(sizes, settings.size,
      value => ({ letter: 'Letter', legal: 'Legal' })[value] || value) + '</select></label>' +
    '<label>Orientation <select name="orientation">' + options(orientations, settings.orientation,
      value => value === 'landscape' ? 'Landscape' : 'Portrait') + '</select></label></fieldset>' +
    '<fieldset><legend>Margins (mm)</legend>' + marginSides.map(side => number(side, side, 0, 40)).join('') + '</fieldset>' +
    '<fieldset><legend>Table</legend>' + number('Font size', 'font', 6, 16, ' (pt)') +
    checkbox('Repeat column headers', 'repeat') + checkbox('Print gridlines', 'gridlines') + '</fieldset>' +
    '<fieldset><legend>Rows (1–' + total + ')</legend>' + number('First row', 'first', 1, total) +
    number('Last row', 'last', 1, total) + '<small>Leave Last row blank to print to the end.</small></fieldset></div></details>';
}

function printMarkup(roster, settings) {
  const start = settings.first - 1;
  const rows = roster.rows.slice(start, settings.last || undefined);
  if (!rows[0][2].trim()) {
    const prior = roster.rows.slice(0, start).findLast(row => row[2].trim());
    if (prior) rows[0] = rows[0].map((value, column) => column === 2 ? prior[2] : value);
  }
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Crew details</title><style>' +
    '@page{size:' + settings.size + ' ' + settings.orientation + ';margin:' + marginSides.map(side => settings[side] + 'mm').join(' ') + '}' +
    'body{margin:0;color:#142b35;font:' + settings.font + 'pt/1.3 Arial,sans-serif}' +
    '.hfc-document{margin-bottom:10pt}.hfc-document h1{font-size:15pt;margin:0 0 4pt}' +
    '.hfc-document p{display:flex;gap:16pt;margin:0}' +
    'table{width:100%;border-collapse:collapse;table-layout:fixed}' +
    'thead{display:' + (settings.repeat ? 'table-header-group' : 'table-row-group') + '}th,td{' +
    (settings.gridlines ? 'border:0.5pt solid #7f9095;' : '') + 'padding:3pt 3.5pt;overflow-wrap:anywhere;white-space:pre-wrap}' +
    'th{background:#e9f1f1;print-color-adjust:exact;-webkit-print-color-adjust:exact}' +
    'tbody,tr{break-inside:avoid}td.hfc-rank{vertical-align:middle}td.hfc-center{text-align:center}' +
    '</style>' + rosterHeading(roster, 'h1') + rosterTable(rows, false) + '</html>';
}

function pastedRows(text) {
  const rows = [[]];
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (const [match, quoted, plain, end] of normalized.matchAll(/(?:"((?:[^"]|"")*)"|([^\t\n]*))([\t\n]|$)/g)) {
    if (!match && !normalized.endsWith('\t')) break;
    rows.at(-1).push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (end === '\n') rows.push([]);
  }
  return rows;
}

export function openCrewDetails(container, load = request) {
  if (!instance.has(container)) instance.set(container, mount(container, load));
  return instance.get(container)();
}

const paths={
  upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  download:'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
  edit:'M4 16 16 4l4 4L8 20H4zm9-9 4 4',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  print:'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zm11-3h1',
  plane:'m3 14 7-3V4q2-4 4 0v7l7 3v2l-7-1v4l2 2H8l2-2v-4l-7 1z',
  sheet:'M5 3h10l4 4v14H5zM9 11l6 6m0-6-6 6'
};
const icon=key=>'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[key]+'"/></svg>';

function directoryRows(rows){
  let rank='';
  return rows.map((row,index)=>{
    if(row[2].trim()||row.slice(2).every(cell=>!cell.trim()))rank=row[2].trim();
    return {row,rank,index};
  });
}
function directoryTable(people,dates,today,certs){
  const labels=['No.','Name','Rank','DOB','Age','Nearest Airport','Residence','Contact No.','Email'];
  if(dates)labels.push('Medical expiry','คร.5 expiry');
  return '<table class="hfc-directory'+(dates?' hfc-medical':'')+'" aria-label="Crew details"><thead><tr>'+
    labels.map((v,i)=>'<th scope="col">'+(i===5?icon('plane'):'')+v+'</th>').join('')+
    '</tr></thead><tbody>'+people.map(({row:r,rank,index})=>{
      const fields=[r[0],r[1],rank,r.slice(3,6).filter(Boolean).join(' '),r[6],r[7],r[8],r[9],r[10]];
      if(dates)fields.push(dates[index],certs?.[index]);
      return '<tr>'+fields.map((text,i)=>{
        if(i>=9){
          const status=reportStatus([{kind:'Medical',personId:index,expiry:text}],index,today,today);
          const warning=expiryWarning(status);
          return '<td data-label="'+labels[i]+'">'+escapeHtml(medicalDate(text))+
            (warning?'<small class="hfc-expiry '+(status.valid?'soon':'expired')+'">'+escapeHtml(warning)+'</small>':'')+'</td>';
        }
        const safe=escapeHtml(text||'—');
        return '<td data-label="'+labels[i]+'">'+(i===5&&text?'<span>'+safe+'</span>':safe)+'</td>';
      }).join('')+'</tr>';
    }).join('')+'</tbody></table>'+
    (!people.length?'<p class="hfc-empty">ไม่พบลูกเรือที่ตรงกับตัวกรอง</p>':'');
}


function mount(container, load) {
  let query='',rankFilter='';
  function refreshDirectory(){
    const grid=container.querySelector('[data-hfc-directory]');
    if(!grid)return;
    const needle=query.trim().toLowerCase();
    const people=directoryRows(state.roster.rows).filter(({row,rank})=>
      (!rankFilter||rank===rankFilter)&&(!needle||[row[1],rank,...row.slice(7)].some(v=>v.toLowerCase().includes(needle))));
    grid.innerHTML=directoryTable(people,state.medicalDates,today(),state.certs);
    container.querySelector('[data-hfc-total]').textContent=(needle||rankFilter?people.length+' / ':'')+state.roster.rows.length+' คน';
  }
  let state = {};
  const requested=new WeakSet();
  async function readReports(snapshot,previous=Infinity){
    if(!snapshot.roster||requested.has(snapshot))return;
    requested.add(snapshot);
    try{
      const result=await load('fvsb.command',{command:{action:'medical-reports',input:{rosterRevision:snapshot.revision??null}}});
      if(state!==snapshot||!Array.isArray(result?.dates)||result.dates.length!==snapshot.roster.rows.length||
        !snapshot.roster.rows.every((r,i)=>r[1]===result.names?.[i]))return;
      snapshot.canImport=result.canImport;
      const upload=container.querySelector('[data-med-label]');
      if(upload)upload.style.display=result.canImport?'':'none';
      snapshot.medicalDates=result.dates;
      snapshot.certs=result.certs;
      snapshot.reportNotice=result.message;
      if(!draft&&!preview){
        refreshDirectory();
        const notice=container.querySelector('[data-report-notice]');
        if(notice)notice.textContent=result.message||'';
        if(result.pending>0&&result.pending<previous&&container.isConnected){
          requested.delete(snapshot);
          await readReports(snapshot,result.pending);
        }
      }
    }catch(error){
      if(state===snapshot&&error.status!==403&&load===request)message('ตรวจวันหมดอายุ Medical report ไม่สำเร็จ',true);
    }
  }
  let busy = false;
  let printFrame;
  let draft = null;
  let preview = null;
  const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
  let history = [];
  let editedCell;
  const settings = { ...initialPrint };
  const message = (value, error = false) => {
    const status = container.querySelector('.hfc-message');
    if (status) {
      status.textContent = value;
      status.classList.toggle('hfc-error', error);
    }
  };
  function render() {
    const { editable, roster } = state;
    if (preview) {
      const fresh = preview.changes.filter(c => c.index === undefined).length;
      container.innerHTML = '<section class="panel hfc-roster"><header class="hfc-toolbar"><h2>ตรวจสอบข้อมูลลูกเรือ</h2>' +
        '<div class="hfc-actions"><button data-hfc-discard type="button">ยกเลิก</button>' +
        '<button data-hfc-apply class="primary" type="button">บันทึกที่เลือก</button></div></header>' +
        '<p class="hfc-source">' + escapeHtml(preview.name) + ' · ' + escapeHtml(preview.sheet) + ' · แก้ไข ' +
        (preview.changes.length-fresh) + ' คน · ชื่อใหม่ ' + fresh + ' คน</p>' +
        '<p class="hfc-meta">เลือกคนที่ต้องการอัปเดต · ช่องว่างและชื่อที่ไม่ได้อยู่ในไฟล์จะคงข้อมูลเดิม</p>' +
        '<p class="hfc-message" role="status"></p><div class="hfc-diff"><div class="hfc-compare"><span>ข้อมูล</span><span>ค่าเดิม</span><span>→</span><span>ค่าใหม่จาก Excel</span></div>' +
        preview.changes.map((change,i) => '<section><label><input type="checkbox" data-hfc-pick="'+i+'" ' +
          (change.selected?'checked':'')+'><b>'+escapeHtml(change.after[1])+'</b> · '+
          (change.index===undefined?'เพิ่มใหม่':'แก้ไข '+change.fields.length+' ช่อง')+'</label>' +
          change.fields.filter(j=>j!==1).map(j=>'<div><strong>'+crewHeaders[j]+'</strong><span>'+
            escapeHtml(change.before[j]||'—')+'</span><b>→</b><span>'+escapeHtml(change.after[j])+'</span></div>').join('') +
          '</section>').join('')+'</div></section>';
      updateCount();
      return;
    }
    const setupOpen = Boolean(container.querySelector('.hfc-print-settings')?.open);
    const rows = draft ?? roster?.rows;
    const people=directoryRows(rows||[]);
    const ranks=[...new Set(people.map(p=>p.rank).filter(Boolean))].sort();
    if(!ranks.includes(rankFilter))rankFilter='';
    container.innerHTML = '<div class="panel hfc-roster"><header class="hfc-toolbar"><div><h2>Crew’s details</h2>'+
      (roster?'<div class="hfc-meta">'+escapeHtml(roster.title)+' · '+escapeHtml(roster.year)+' · อัปเดต '+dateLabel(roster.updated)+'</div>':'')+
      '</div><div class="hfc-actions">' +
      (editable && !draft ? '<button type="button" data-hfc-export>'+icon('download')+'ดาวน์โหลด Excel</button>' +
        '<label class="hfc-import hfc-xlsx">'+icon('upload')+'อัปโหลด Excel<input type="file" accept=".xlsx" data-hfc-excel></label>' : '') +
      '</div></header>' +
      (!draft?'<div class="hfc-tools">'+(roster?
        '<label class="hfc-find">'+icon('search')+'<input type="search" data-hfc-search aria-label="ค้นหาลูกเรือ" placeholder="ค้นหาชื่อ สนามบิน หรืออีเมล" value="'+escapeHtml(query)+'"></label>'+
        '<select data-hfc-rank aria-label="ตำแหน่ง"><option value="">ทุกตำแหน่ง</option>'+options(ranks,rankFilter)+'</select>'+
        '<span data-hfc-total aria-live="polite"></span>':'')+
        '<div class="hfc-actions">'+(roster&&editable?'<button type="button" data-hfc-edit aria-label="แก้ไขตาราง">'+icon('edit')+'แก้ไขตาราง</button>':'')+
        (roster?'<button type="button" data-hfc-print aria-label="พิมพ์">'+icon('print')+'พิมพ์</button>':'')+
        '</div></div>':'')+
      (!draft&&editable?'<div class="hfc-hint">'+icon('sheet')+'ลากไฟล์ .xlsx มาวางบนตารางเพื่อตรวจสอบก่อนบันทึก'+
        '<label class="hfc-import hfc-json">นำเข้า JSON<input type="file" accept=".json,application/json"></label><label data-med-label style="display:'+(state.canImport?'inline-flex':'none')+'" class="hfc-import hfc-json">นำเข้า Medical จาก Drive<input data-med-import type="file" accept=".json,application/json"></label></div>':'')+
      (roster && !draft ? settingsForm(settings, rows.length, setupOpen) : '') +

      (draft ? '<div class="hfc-editbar"><button type="button" data-hfc-add>Add row</button>' +
        '<button type="button" data-hfc-undo' + (history.length ? '' : ' disabled') + '>Undo</button>' +
        '<button type="button" data-hfc-cancel>Cancel</button><button type="button" class="primary" data-hfc-save>Save changes</button>' +
        '<small>แก้ไขทีละช่อง หรือวางช่วงเซลล์จาก Excel โดยเริ่มที่ช่องที่เลือก</small></div>' : '') +
      '<p class="hfc-message" role="status"></p>' +
      (roster && !draft ? '<div data-hfc-directory></div><small data-report-notice role="status">'+escapeHtml(state.reportNotice||'')+'</small>' : roster ? rosterHeading(roster, 'h3') +
        '<div class="hfc-grid" role="region" aria-label="Crew spreadsheet" tabindex="0">' +
        rosterTable(rows, true, Boolean(draft)) + '</div>' : '<p>' + (editable ? emptyMessage : 'ไม่มีข้อมูลลูกเรือในบัญชีนี้') + '</p>') +
      '</div>';
    refreshDirectory();
    if(roster&&!draft)void readReports(state);
  }

  function updateCount() {
    const n=preview.changes.filter(c=>c.selected).length;
    const save=container.querySelector('[data-hfc-apply]');
    save.disabled=!n;
    save.textContent='บันทึกที่เลือก ('+n+')';
  }
  async function uploadExcel(file) {
    if (!state.editable || busy || draft || preview) return;
    if (!/\.xlsx$/i.test(file.name)) return message('กรุณาเลือกไฟล์ .xlsx',true);
    busy=true;
    message('กำลังตรวจข้อมูล Excel…');
    try {
      const data=await readCrewExcel(file);
      const changes=compareCrew(state.roster?.rows||[],data.rows);
      if (!changes.length) return message('ตรวจแล้ว '+data.rows.length+' คน ข้อมูลตรงกับตารางเดิม');
      preview={changes,name:file.name,sheet:data.sheet};
      render();
    } catch(error) { message(error.message,true); }
    finally {busy=false;}
  }
  for (const name of ['dragenter','dragover','drop','dragleave']) container.addEventListener(name,event=>{
    const zone=container.querySelector('.hfc-roster');
    if(!zone)return;
    if(name==='dragleave'){
      if(!container.contains(event.relatedTarget))zone.classList.remove('hfc-over');
      return;
    }
    const transfer=event.dataTransfer;
    if(!transfer||(!Array.from(transfer.types).includes('Files')&&!transfer.files.length))return;
    event.preventDefault();
    event.stopPropagation();
    const ready=state.editable&&!busy&&!draft&&!preview;
    if(ready&&!zone.classList.contains('hfc-over')&&container.querySelector('.hfc-message.hfc-error'))message('');
    zone.classList.toggle('hfc-over',ready&&name!=='drop');
    if(!ready){
      transfer.dropEffect='none';
      if(name==='drop'&&!busy)message(state.editable?'กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนนำเข้าไฟล์ใหม่':'ไม่มีสิทธิ์แก้ไขข้อมูลลูกเรือ',true);
      return;
    }
    if(name==='drop'){
      const files=transfer.files;
      if(files.length===1)void uploadExcel(files[0]);
      else message('กรุณาเลือกครั้งละหนึ่งไฟล์',true);
    }else transfer.dropEffect='copy';
  },true);

  function remember() {
    history.push(draft.map(row => [...row]));
    if (history.length > 30) history.shift();
    container.querySelector('[data-hfc-undo]').disabled = false;
  }

  function focusCell(row, column) {
    container.querySelector('textarea[data-row="' + row + '"][data-column="' + column + '"]')?.focus();
  }

  container.addEventListener('input', event => {
    const input = event.target;
    if(input.hasAttribute('data-hfc-search')){query=input.value;refreshDirectory();return;}
    if (draft && input.matches('textarea[data-row]')) {
      if (editedCell !== input) remember();
      editedCell = input;
      draft[input.dataset.row][input.dataset.column] = input.value;
    }
  });
  container.addEventListener('focusout', () => { editedCell = null; });
  container.addEventListener('keydown', event => {
    const input = event.target;
    if (!draft || !input.matches('textarea[data-row]') || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey) return;
    const row = Number(input.dataset.row), column = Number(input.dataset.column);
    let next = row * widths.length + column;
    if (event.key === 'Tab') next += event.shiftKey ? -1 : 1;
    else if (event.key === 'Enter' && !event.shiftKey) next += widths.length;
    else return;
    if (next < 0 || next >= draft.length * widths.length) return;
    event.preventDefault();
    focusCell(Math.floor(next / widths.length), next % widths.length);
  });
  container.addEventListener('paste', event => {
    const input = event.target;
    const text = event.clipboardData?.getData('text/plain');
    if (!draft || busy || !input.matches('textarea[data-row]') || !text) return;
    const excelTable = /<table\b/i.test(event.clipboardData.getData('text/html'));
    if (!text.includes('\t') && !(excelTable && /[\r\n]/.test(text))) return;
    event.preventDefault();
    const rows = pastedRows(text);
    const start = Number(input.dataset.row), column = Number(input.dataset.column);
    if (start + rows.length > 500 || rows.some(row => row.length + column > widths.length ||
      row.some(value => value.length > 500))) {
      message('ช่วงที่วางเกินขอบเขตตารางหรือมีข้อความยาวเกิน 500 ตัวอักษรต่อช่อง', true);
      return;
    }
    remember();
    rows.forEach((row, offset) => {
      const target = draft[start + offset] ??= Array(widths.length).fill('');
      row.forEach((value, index) => { target[column + index] = value; });
    });
    render();
    focusCell(start, column);
  });

  container.addEventListener('change', async event => {
    const input = event.target;
    if(input.hasAttribute('data-med-import')){
      const file=input.files?.[0],snapshot=state;
      if(!file)return;
      input.value='';
      try{
        if(file.size>60000)throw Error('ไฟล์ใหญ่เกิน 60 KB');
        const batch=JSON.parse(await file.text());
        if(batch?.format!=='fv-medical-1'||!Array.isArray(batch.files))throw Error('รูปแบบไฟล์ Medical ไม่ถูกต้อง');
        const names=batch.files.filter(v=>v?.addCrew===true).map(v=>v.name);
        if(names.some(n=>typeof n!=='string'||!/^\p{L}[\p{L}\p{M} .'-]{2,99}$/u.test(n)))throw Error('ตรวจสอบชื่อที่จะเพิ่ม');
        const key=n=>n.toLowerCase().trim().split(/\s+/).sort().join(' ');
        const rows=snapshot.roster.rows.slice(),added=[];
        for(const name of names){
          if(rows.some(row=>key(row[1])===key(name)))continue;
          rows.push([String(rows.length+1),name,...Array(9).fill('')]);
          added.push(name);
        }
        if(state!==snapshot||!window.confirm('นำเข้าวันหมดอายุจาก '+batch.files.length+' ไฟล์ใน Google Drive ไปยัง FPSO Ventures?'+(added.length?'\nเพิ่มลูกเรือ '+added.join(', '):'')))return;
        if(added.length){
          const saved=await load('saveCrewDetails',{roster:{...snapshot.roster,rows,updated:today()},revision:snapshot.revision});
          if(state!==snapshot)return;
          Object.assign(snapshot,saved);
        }
        input.disabled=true;
        const result=await load('fvsb.command',{command:{action:'medical-reports',input:{rosterRevision:snapshot.revision??null,batch}}});
        if(state!==snapshot)return;
        state.medicalDates=result.dates;
        state.certs=result.certs;
        state.reportNotice='';
        render();
        message(result.message);
      }catch(e){message(e.message,true);}
      finally{input.disabled=false;}
      return;
    }
    if(input.hasAttribute('data-hfc-rank')){rankFilter=input.value;refreshDirectory();return;}
    if (preview && input.hasAttribute('data-hfc-pick')) {
      preview.changes[Number(input.dataset.hfcPick)].selected=input.checked;
      updateCount();
      return;
    }
    if (input.closest('.hfc-page-options')) {
      if (input.name === 'size' && sizes.includes(input.value) ||
          input.name === 'orientation' && orientations.includes(input.value)) settings[input.name] = input.value;
      if (input.type === 'checkbox') settings[input.name] = input.checked;
      if (input.type === 'number' && input.validity.valid && (input.value !== '' || input.name === 'last')) {
        settings[input.name] = input.value === '' ? '' : Number(input.value);
      }
      return;
    }
    const file = input.files?.[0];
    if (!file || !state.editable || busy) return;
    input.value = '';
    if (input.hasAttribute('data-hfc-excel')) return uploadExcel(file);
    if (file.size > 250_000) { message('ไฟล์ต้องมีขนาดไม่เกิน 250 KB', true); return; }
    busy = true;
    input.disabled = true;
    message('กำลังบันทึกข้อมูลลูกเรือ…');
    try {
      const roster = JSON.parse(await file.text());
      state = await load('saveCrewDetails', { roster, revision: state.revision });
      render();
      message('บันทึกข้อมูลลูกเรือแล้ว');
    } catch (error) { message(error.message, true); }
    finally { busy = false; input.disabled = false; }
  });

  container.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    if (state.editable && button.hasAttribute('data-hfc-export')) {
      window.HarborFlowSummaryReport.downloadCrewDetails([crewHeaders,...(state.roster?.rows||[])]);
      return;
    }
    if (preview && state.editable) {
      if (button.hasAttribute('data-hfc-discard')) {preview=null;render();return;}
      if (!button.hasAttribute('data-hfc-apply')) return;
      busy=true;
      container.querySelectorAll('button,input').forEach(el=>el.disabled=true);
      message('กำลังบันทึก…');
      try {
        const updated=today();
        const rows=mergeCrew(state.roster?.rows||[],preview.changes);
        const roster={version:1,title:'Crew Details',year:updated.slice(0,4),...state.roster,rows,updated};
        const payload={roster,revision:state.revision};
        if(new Blob([JSON.stringify({action:'saveCrewDetails',...payload})]).size>250000)throw Error('ข้อมูลเกิน 250 KB กรุณาตรวจสอบความยาวของข้อมูล');
        const count=preview.changes.filter(c=>c.selected).length;
        state=await load('saveCrewDetails',payload);
        preview=null;
        render();
        message('อัปเดตข้อมูลลูกเรือแล้ว '+count+' คน');
      } catch(error) {render();message(error.message,true);}
      finally {busy=false;}
      return;
    }
    if (!state.roster) return;
    if (button.hasAttribute('data-hfc-edit') && state.editable) {
      draft = state.roster.rows.map(row => [...row]);
      history = [];
      render();
      focusCell(0, 1);
      return;
    }
    if (draft) {
      if (button.hasAttribute('data-hfc-add')) {
        if (draft.length >= 500) { message('เพิ่มได้สูงสุด 500 แถว', true); return; }
        remember();
        draft.push(Array(widths.length).fill(''));
        render();
        focusCell(draft.length - 1, 1);
      }
      if (button.hasAttribute('data-hfc-remove')) {
        if (draft.length === 1) { message('ต้องมีอย่างน้อย 1 แถว', true); return; }
        remember();
        const index = Number(button.dataset.hfcRemove);
        const [removed] = draft.splice(index, 1);
        if (draft[index] && !draft[index][2].trim()) draft[index][2] = removed[2];
        render();
        focusCell(Math.min(index, draft.length - 1), 1);
      }
      if (button.hasAttribute('data-hfc-undo') && history.length) { draft = history.pop(); render(); }
      if (button.hasAttribute('data-hfc-cancel')) { draft = null; render(); }
      if (button.hasAttribute('data-hfc-save')) {
        if (JSON.stringify(state.roster.rows) === JSON.stringify(draft)) { draft = null; render(); return; }
        busy = true;
        container.querySelectorAll('textarea,button').forEach(control => { control.disabled = true; });
        message('กำลังบันทึกข้อมูลลูกเรือ…');
        const updated = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
        try {
          state = await load('saveCrewDetails', { roster: { ...state.roster, rows: draft, updated }, revision: state.revision });
          draft = null;
          render();
          message('บันทึกข้อมูลลูกเรือแล้ว');
        } catch (error) { render(); message(error.message, true); }
        finally { busy = false; }
      }
      return;
    }
    if (!button.hasAttribute('data-hfc-print')) return;
    const invalid = [...container.querySelectorAll('.hfc-page-options input[type="number"]')]
      .some(input => !input.validity.valid || (!input.value && input.name !== 'last'));
    if (invalid || settings.first > (settings.last || state.roster.rows.length) ||
        settings.first > state.roster.rows.length || settings.last > state.roster.rows.length) {
      container.querySelector('.hfc-print-settings').open = true;
      message('ตรวจระยะขอบ ขนาดตัวอักษร และช่วงแถวที่ต้องการพิมพ์', true);
      return;
    }
    message('');
    printFrame?.remove();
    const frame = document.createElement('iframe');
    printFrame = frame;
    frame.className = 'hfc-print-frame';
    frame.title = 'Crew details print preview';
    frame.tabIndex = -1;
    frame.addEventListener('load', () => {
      const win = frame.contentWindow;
      win.addEventListener('afterprint', () => frame.remove(), { once: true });
      win.focus();
      win.print();
    }, { once: true });
    frame.srcdoc = printMarkup(state.roster, settings);
    document.body.append(frame);
  });

  return async () => {
    if (busy || draft || preview) return;
    busy = true;
    container.innerHTML = '<div class="panel" role="status">กำลังโหลดข้อมูลลูกเรือ…</div>';
    try { state = await load('crewDetails'); render(); }
    catch (error) {
      state = {};
      render();
      message(error.status === 401 ? 'ลงชื่อเข้าใช้เพื่อเปิดข้อมูลลูกเรือ' :
        (error.status === 403 ? 'บัญชีนี้ต้องมีสิทธิ์ดูข้อมูลลูกเรือ' : error.message), true);
    } finally { busy = false; }
  };
}
