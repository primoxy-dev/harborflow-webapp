import {compareFvsbSchedules,readFvsbSchedule} from './fpso-schedule.mjs';

const WORKFLOW_MARKUP = `
<div id="fpso-crew-desk" lang="th">
  <section class="panel intro" aria-label="Crew change">
    <div class="bar">
      <div><h2>วางแผนรอบเปลี่ยนลูกเรือ</h2><p class="sub">อู่ตะเภา (UTP) · ทบทวนตารางทุกจันทร์และพฤหัสบดี</p></div>
      <span class="badge pending" id="fpso-source-badge">ข้อมูลจำลอง · บันทึกในเบราว์เซอร์นี้</span>
    </div>
  </section>
  <div class="work">
    <nav class="tabs" aria-label="มุมมอง">
      <button type="button" data-workflow-view="flow">Flow รอบงาน</button>
      <button type="button" data-workflow-view="calendar">ปฏิทินเดือน</button>
      <button type="button" data-workflow-view="planner">ตารางลูกเรือเต็มเดือน</button>
      <button type="button" data-workflow-view="crew">ลูกเรือและงานจอง</button>
    </nav>
    <div id="fpso-pickers"></div>
    <div id="fpso-main"></div>
    <div class="feedback" role="status" id="fpso-feedback"></div>
  </div>
  <dialog id="fpso-dialog" aria-labelledby="fpso-dialog-title"></dialog>
</div>
`;

export function openWorkflow(section) {
  if (section.querySelector('#fpso-crew-desk')) return;
  if (!document.getElementById('harborflow-fpso-workflow-style')) {
    const link = document.createElement('link');
    link.id = 'harborflow-fpso-workflow-style';
    link.rel = 'stylesheet';
    link.href = new URL('./fpso-workflow.css', import.meta.url);
    document.head.append(link);
  }
  section.innerHTML = WORKFLOW_MARKUP;
  const root = section.querySelector('#fpso-crew-desk');
  const find = (selector) => root.querySelector(selector);
  const pickers = find('#fpso-pickers');
  const main = find('#fpso-main');
  const dialog = find('#fpso-dialog');
  const feedback = find('#fpso-feedback');
  const markers = {mail:'✉', users:'▤', 'shield-check':'✓', luggage:'▧', 'list-checks':'☷', helicopter:'↕', 'git-branch':'◇', 'arrow-right':'→'};
  const icon = (name) => markers[name] ? `<span class="node-mark" aria-hidden="true">${markers[name]}</span>` : '';
  const safe = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
  const iso = (date) => date.toISOString().slice(0, 10);
  const at = (date) => new Date(date + 'T12:00:00Z');
  const plusDays = (date, days) => iso(new Date(at(date).valueOf() + days * 86400000));
  const shortDate = (date) => new Intl.DateTimeFormat('th-TH-u-ca-gregory', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'
  }).format(at(date));
  function monthRounds(month) {
    const dates = [];
    for (let date = month + '-01'; date.startsWith(month); date = plusDays(date, 1)) {
      if ([2,5].includes(at(date).getUTCDay())) dates.push(date);
    }
    return dates;
  }
  const taskTypes = {
    hotel: {title:'โรงแรม', icon:'bed-double', fields:['โรงแรม / ประเภทห้อง','วันที่เช็กอิน','วันที่เช็กเอาต์','เลขอ้างอิง / รายละเอียดห้อง']},
    flight: {title:'ตั๋วเครื่องบิน', icon:'plane', fields:['เส้นทาง / เที่ยวบิน','วันที่เดินทาง','เวลาท้องถิ่น','PNR / รายละเอียด']},
    medical: {title:'ตรวจสุขภาพ', icon:'heart-pulse', fields:['สถานพยาบาล','วันนัด','เวลานัด','เลขนัด / รายละเอียด']},
    training: {title:'อบรม', icon:'graduation-cap', fields:['หลักสูตร / ผู้จัด','วันเริ่มอบรม','เวลานัด','เลขนัด / สถานที่']},
    ride: {title:'รถรับ–ส่ง', icon:'car-front', fields:['จุดรับ → จุดส่ง','วันรับ–ส่ง','เวลารับ','รถ / คนขับ / เลขอ้างอิง']}
  };
  const taskKeys = Object.keys(taskTypes);
  const nodeTypes = {
    inbox:['รับตารางลูกค้า','mail'], roster:['ตรวจรายชื่อขึ้น–ลง','users'],
    eligibility:['เช็กสุขภาพและอบรม','shield-check'], logistics:['จัดที่พักและเดินทาง','luggage'],
    manifest:['ยืนยันรายชื่อส่งลูกค้า','list-checks'], departure:['ขึ้น–ลงเรือผ่าน UTP','helicopter'],
    custom:['งานเพิ่มเติม','git-branch']
  };
  const defaults = [
    {id:'inbox',x:.03,y:23,status:'done',note:'ตรวจวันบิน สถานที่ และจำนวนที่นั่งจากตารางล่าสุดของลูกค้า'},
    {id:'roster',x:.99,y:23,status:'done',note:'ระบุผู้ขึ้นเรือและลงเรือ รวมถึงผู้เดินทางภายนอก'},
    {id:'eligibility',x:.03,y:124,status:'pending',note:'ตรวจวันหมดอายุของเอกสารขาขึ้น และติดตามรายการที่หมดอายุหรือยังไม่ระบุวัน'},
    {id:'logistics',x:.99,y:124,status:'pending',note:'จัดโรงแรมและตั๋วตามรายบุคคล แล้วนัดรถตามจุดรับและเวลาเดินทาง'},
    {id:'manifest',x:.03,y:225,status:'todo',note:'ตรวจรายการค้างก่อนยืนยันรายชื่อกับลูกค้า'},
    {id:'departure',x:.99,y:225,status:'todo',note:'บันทึกการขึ้นและลงเรือตามรายชื่อที่เดินทางจริง'}
  ].map((node) => ({...node, type:node.id, title:nodeTypes[node.id][0]}));
  const edges = [
    {id:'e1',from:'inbox',to:'roster',rule:'all',note:''},
    {id:'e2',from:'roster',to:'eligibility',rule:'all',note:''},
    {id:'e3',from:'eligibility',to:'logistics',rule:'clear',note:'ตรวจวันหมดอายุเทียบกับวันขึ้นเรือ'},
    {id:'e4',from:'logistics',to:'manifest',rule:'booked',note:''},
    {id:'e5',from:'manifest',to:'departure',rule:'all',note:''}
  ];
  const rules = {
    all:'ดำเนินการตามลำดับ',
    due:'เป็นขาขึ้น และต้องตรวจสุขภาพหรืออบรม',
    clear:'ขาขึ้นมีเอกสารที่ใช้ได้ หรือเป็นขาลง',
    booked:'รายการเดินทางที่จำเป็นยืนยันครบ'
  };
  const nodeStatus = {todo:'ยังไม่เริ่ม',pending:'กำลังดำเนินการ',done:'เสร็จแล้ว'};
  const taskStatus = {todo:'รอจัดงาน',pending:'รอยืนยัน',confirmed:'ยืนยันแล้ว',skip:'ไม่ต้องจัด'};
  const names = ['ณัฐพล','ศุภชัย','พิมพ์ชนก','ธีรภัทร','วรากร','ชลธิชา','กิตติพงศ์','อรทัย','ภาณุ','สุเมธ','สุพัตรา','ปรีชา','ศิริพร','ศรัณย์','วิภา','ธนา','มาลินี','กรวิชญ์','ปกรณ์','รัชนี','นภัส','อาทร','สุภาวดี','วีรพล','บุษบา','นรินทร์','มณีรัตน์','ชาญชัย','ปราณี','นนท์','พัชรา','พงศธร','อรพรรณ','คมสัน','ขวัญใจ','อนุชา','จารุวรรณ','ณรงค์','อภิญญา','สิทธิชัย'];
  const homes = ['สงขลา','เชียงใหม่','ระยอง','กรุงเทพฯ','ภูเก็ต','ชลบุรี'];
  const staff = names.map((name, index) => ({
    id:`c${index}`, name, ref:`FV-${String(index + 1).padStart(3,'0')}`,
    home:homes[index % homes.length], source:'staff'
  }));
  const usesFlight = (home) => !['กรุงเทพฯ','ระยอง','ชลบุรี'].includes(home);
  function initialRound(date) {
    const offset = Math.max(0,monthRounds(date.slice(0,7)).indexOf(date)) * 4;
    return {
      nodes: defaults.map((node) => ({...node,status:!schedule && at(date).getUTCDay() === 5 ? node.status : 'todo'})),
      edges: structuredClone(edges), members: schedule ? [] :
        Array.from({length:8}, (_, index) => ({
          id:staff[(offset + index) % staff.length].id,
          direction:index < 4 ? 'up' : 'down',
          medicalUntil:plusDays(date, index === 0 ? -2 : 80),
          trainingUntil:plusDays(date, index === 1 ? -1 : 160)
        })).concat(at(date).getUTCDay() === 2 ? [{
          id:'guest', name:'ปาริชาติ', home:'ระยอง', company:'Marine Services', source:'guest',
          direction:'up', medicalUntil:'', trainingUntil:''
        }] : []),
      emails:{}, bookings:{}
    };
  }
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Asia/Bangkok', year:'numeric', month:'2-digit', day:'2-digit'
  }).format(new Date());
  const scheduleKey = 'harborflow.fpso.schedule.v1';
  let schedule;
  try { schedule = JSON.parse(localStorage.getItem(scheduleKey)); }
  catch { schedule = null; }
  const shifts = month => schedule ? Object.keys(schedule.rounds).filter(date => date.startsWith(month)).sort() : monthRounds(month);
  const suggestedRound = month => shifts(month).find(date => date >= today) || shifts(month)[0] || '';
  const month = today.slice(0,7);
  const data = {month,date:suggestedRound(month),view:'flow',rounds:{}};
  let calendarDate = data.date || month + '-01';
  let plannerDate = calendarDate;
  let plannerPerson = null;
  let plannerMovesOnly = false;
  let importSequence = 0;
  const storageKey = (date) => 'harborflow.fpso.work-flow.v1.' + date;
  function getRound(date) {
    let overrides = data.rounds[date];
    if (!overrides) {
      try { overrides = JSON.parse(localStorage.getItem(storageKey(date))) || {}; }
      catch { overrides = {}; }
    }
    return {...initialRound(date),...structuredClone(overrides)};
  }
  const round = () => getRound(data.date);
  let storageFailed = false;
  function put(next) {
    const initial = initialRound(data.date);
    const changes = Object.fromEntries(Object.entries(next).filter(([key,value]) =>
      JSON.stringify(value) !== JSON.stringify(initial[key])));
    data.rounds[data.date] = changes;
    try {
      localStorage.setItem(storageKey(data.date),JSON.stringify(changes));
      storageFailed = false;
    } catch {
      storageFailed = true;
    }
  }
  let selected = 'eligibility';
  let personId = '';
  let editing = false;
  let source = '';
  let motion = null;
  let suppressClick = false;
  let lastTrigger = null;
  function save(message = '') {
    feedback.textContent = storageFailed && message ? message + ' · เก็บไว้จนกว่าจะปิดหน้านี้' : message;
  }
  function members(r) {
    return r.members.map((member) => ({...staff.find((entry) => entry.id === member.id),...member}));
  }
  function required(key, member) {
    if (key === 'medical' || key === 'training') {
      return member.direction === 'up' && (!member[key + 'Until'] || member[key + 'Until'] < data.date);
    }
    if (key === 'flight' || key === 'hotel') return usesFlight(member.home);
    return true;
  }
  function booking(r, member, key) {
    const old = r.bookings[member.id]?.[key];
    if (old) return old;
    return {status:required(key,member) ? 'todo' : 'skip', a:'',b:'',c:'',d:''};
  }
  const taskBadge = (status) => `<span class="badge ${status}">${safe(taskStatus[status])}</span>`;
  const nodeBadge = (status) => `<span class="badge ${status}">${safe(nodeStatus[status])}</span>`;
  const dateLine = (date) => `รอบ ${shortDate(date)}`;
  const direction = (person) => person.direction === 'up' ? 'ขึ้นเรือ' : 'ลงเรือ';
  const options = (values, selectedValue) => Object.entries(values).map(([value, label]) =>
    `<option value="${safe(value)}" ${value === selectedValue ? 'selected' : ''}>${safe(label)}</option>`).join('');
  const field = (label,name,value,type = 'text',attributes = '') =>
    `<label>${label}<input name="${name}" type="${type}" value="${safe(value)}" ${attributes}></label>`;
  function renderPickers() {
    const dates = shifts(data.month);
    const choices = Object.fromEntries(dates.map(date => [date,dateLine(date)]));
    if (data.date && schedule?.changes[data.date] === 'removed') choices[data.date] = dateLine(data.date) + ' · รอบเดิม';
    pickers.innerHTML = `<div class="pickers">${field('เดือนปฏิบัติงาน','month',data.month,'month','min="2000-01" max="2099-12"')}
      ${['flow','crew'].includes(data.view) && Object.keys(choices).length ? `<label>รอบขึ้น–ลงเรือ<select name="round">${options(choices,data.date)}</select></label>` : ''}
      </div>`;
  }
  const changeLabels = {added:'เพิ่มรอบ',removed:'หายจากฉบับใหม่',updated:'รายการเปลี่ยน'};
  const movementText = round => `HO ${round.up} · HI ${round.down}`;
  const importControl = () => `<label class="schedule-import"><span>${schedule ? 'นำเข้า Excel ฉบับใหม่' : 'นำเข้าตาราง Excel'}</span>
    <input type="file" name="fvsb-schedule" accept=".xlsx"></label>`;
  const weekdayShort = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];
  const isReviewDay = date => [1,4].includes(at(date).getUTCDay());
  const plannerBadge = value => value === 'HO' || value === 'HI'
    ? `<b class="planner-badge ${value.toLowerCase()}">${value}</b>`
    : (value === undefined ? '<span class="planner-none">–</span>' : `<span class="planner-day-number">${safe(value)}</span>`);

  function renderPlanner({jump = false} = {}) {
    const left = find('.planner-scroll')?.scrollLeft || 0;
    const people = schedule?.people;
    const covered = schedule?.months.includes(data.month);
    const title = `<div class="panel-top bar"><div><h2>ตารางลูกเรือเต็มเดือน</h2>
      <p class="sub">REGULAR FVSB OPERATIONS PERSONNEL${schedule ? ' · ฉบับ ' + shortDate(schedule.revision) : ''}</p></div>${importControl()}</div>`;
    if (!people?.length || !covered) {
      const message = !people?.length
        ? 'นำเข้าไฟล์ Excel เพื่อแสดงรายชื่อ ตำแหน่ง และแผนรายวัน'
        : 'เดือนนี้อยู่นอกช่วงวันที่ของไฟล์ล่าสุด';
      main.innerHTML = `<section class="panel">${title}<div class="panel-body"><p>${message}</p></div></section>`;
      return;
    }
    const first = data.month + '-01';
    const next = plusDays(first,32).slice(0,7) + '-01';
    const last = Number(plusDays(next,-1).slice(-2));
    const allDays = Array.from({length:last},(_, index) => plusDays(first,index));
    const dates = plannerMovesOnly ? allDays.filter(date => schedule.rounds[date]) : allDays;
    if (!dates.includes(plannerDate)) {
      plannerDate = dates[0] || first;
      plannerPerson = null;
    }
    const slots = [];
    people.forEach((person,index) => {
      const number = person.slot ?? Math.floor(index / 2) + 1;
      const company = person.company || '—';
      const position = person.position || '—';
      const last = slots.at(-1);
      if (!last || last.number !== number || last.company !== company || last.position !== position) {
        slots.push({number,company,position,people:[]});
      }
      slots.at(-1).people.push({person,index});
    });
    const summary = ['HO','HI'].map(code => {
      const crew = people.filter(person => person.entries[plannerDate] === code);
      return `<div>${plannerBadge(code)} <strong>${crew.length} คน</strong><p class="sub">${crew.map(person => safe(person.name)).join(' · ') || 'ไม่มีรายการ'}</p></div>`;
    }).join('');
    const focused = people[plannerPerson ?? -1];
    const header = dates.map(date => {
      const weekday = at(date).getUTCDay();
      return `<th scope="col" class="${isReviewDay(date) ? 'planner-review ' : ''}${schedule.rounds[date] ? 'planner-movement ' : ''}${date === plannerDate ? 'planner-selected' : ''}">
        <button type="button" data-planner-date="${date}" aria-label="${shortDate(date)}" aria-pressed="${date === plannerDate && plannerPerson === null}">
          <strong>${Number(date.slice(-2))}</strong><small>${weekdayShort[weekday]}</small></button></th>`;
    }).join('');
    const positionHues = new Map();
    const groupRows = slots.map(({number,company,position,people:members}) => {
      const key = position.trim().replace(/\s+/g,' ').toUpperCase();
      if (!positionHues.has(key)) positionHues.set(key,(192 + positionHues.size*137.508)%360);
      return `<tbody class="planner-slot" style="--role-hue:${positionHues.get(key).toFixed(1)}">
      ${members.map(({person,index:personIndex},rowIndex) => `<tr>
        ${rowIndex === 0 ? `<td class="planner-no" rowspan="${members.length}">${safe(number)}</td>` : ''}
        <th class="planner-names" scope="row">${safe(person.name)}</th>
        ${rowIndex === 0 ? `<td class="planner-company" rowspan="${members.length}">${safe(company)}</td>
        <td class="planner-position" rowspan="${members.length}">${safe(position)}</td>` : ''}
        ${dates.map(date => {
          const value = person.entries[date];
          return `<td class="${date === plannerDate ? 'planner-selected' : ''}"><button type="button" data-planner-date="${date}" data-planner-person="${personIndex}"
            aria-label="${safe(person.name)} · ${shortDate(date)} · ${safe(value ?? 'ไม่มีรายการ')}" aria-pressed="${date === plannerDate && plannerPerson === personIndex}">${plannerBadge(value)}</button></td>`;
        }).join('')}</tr>`).join('')}
      </tbody>`;
    }).join('');
    main.innerHTML = `<section class="panel">${title}<div class="panel-body">
      <div class="bar">
        ${dates.length ? `<label>เลือกวันที่<select name="planner-date">${options(Object.fromEntries(dates.map(date => [date,shortDate(date)])),plannerDate)}</select></label>` : '<p>เดือนนี้ไม่มีรายการ HO / HI</p>'}
        <label class="planner-filter"><input type="checkbox" name="planner-moves" ${plannerMovesOnly ? 'checked' : ''}> เฉพาะวันมี HO / HI</label></div>
      <div class="planner-detail" aria-live="polite"><div class="bar"><div><h3>${shortDate(plannerDate)}</h3>${focused ? `<p class="sub">${safe(focused.name)} · ${safe(focused.entries[plannerDate] ?? 'ไม่มีรายการ')}</p>` : ''}</div>
        ${schedule.rounds[plannerDate] ? `<button type="button" class="primary" data-round="${plannerDate}">เปิด Flow รอบนี้</button>
          <button type="button" class="secondary" data-fvsb-date="${plannerDate}">เปิดรอบใน FVSB Operations</button>` : ''}</div><div class="planner-counts">${summary}</div></div>
      ${dates.length ? `<p class="sub">${people.length} คน · ${dates.length} วัน · เลื่อนตารางเพื่อดูวันถัดไป</p>
        <div class="planner-scroll"><table style="--planner-days:${dates.length}" aria-label="ตารางลูกเรือเต็มเดือน ตามลำดับใน Excel">
          <thead><tr><th scope="col" class="planner-no">No.</th><th scope="col" class="planner-names">Name</th>
            <th scope="col" class="planner-company">Company</th><th scope="col" class="planner-position">Position</th>${header}</tr></thead>${groupRows}</table></div>` : ''}
      <div class="planner-legend sub"><span>สีพื้นรายชื่อ · ตำแหน่ง</span><span>หัววันที่สีเหลือง · ทบทวน จ. / พฤ.</span><span>หัววันที่สีเขียว · วันมี HO / HI</span>
        <span>${plannerBadge('HO')} ${plannerBadge('HI')} รหัสจาก Excel</span></div>
    </div></section>`;
    const scroller = find('.planner-scroll');
    if (!scroller) return;
    scroller.scrollLeft = left;
    if (jump) {
      const cell = scroller.querySelector(`thead [data-planner-date="${plannerDate}"]`);
      const pinned = [...scroller.querySelectorAll('thead th')].filter(column => getComputedStyle(column).position === 'sticky');
      const offset = pinned.reduce((width,column) => width + column.offsetWidth,0);
      if (cell) scroller.scrollLeft += cell.getBoundingClientRect().left - scroller.getBoundingClientRect().left - offset - 4;
    }
  }

  function renderCalendar() {
    const dates = shifts(data.month);
    const first = data.month + '-01';
    const offset = (at(first).getUTCDay() + 6) % 7;
    const nextMonth = plusDays(first,32).slice(0,7);
    const lastDay = Number(plusDays(nextMonth + '-01',-1).slice(-2));
    const isCovered = schedule?.months.includes(data.month);
    const selectedDay = calendarDate.startsWith(data.month) ? calendarDate : first;
    const movements = schedule?.rounds[selectedDay];
    const revision = schedule?.changes[selectedDay];
    const previous = schedule?.previousCounts?.[selectedDay];
    const currentRound = dates.includes(selectedDay);
    const localChanges = Object.keys(schedule?.changes || {}).filter(date => date.startsWith(data.month)).length;
    const reviewDay = date => [1,4].includes(at(date).getUTCDay());
    const cells = Array.from({length:Math.ceil((offset + lastDay) / 7) * 7}, (_,index) => {
      const day = index + 1 - offset;
      if (day < 1 || day > lastDay) return '<span aria-hidden="true" class="schedule-empty"></span>';
      const date = plusDays(first,day-1);
      const movement = schedule?.rounds[date];
      const change = schedule?.changes[date];
      const sampleRound = !schedule && dates.includes(date);
      const review = reviewDay(date);
      const label = [shortDate(date),movement && movementText(movement),sampleRound && 'รอบตัวอย่าง',
        review && 'ทบทวนตาราง',change && changeLabels[change]].filter(Boolean).join(' · ');
      return `<button type="button" data-calendar-date="${date}" aria-label="${safe(label)}" aria-pressed="${date === selectedDay}" ${date === today ? 'aria-current="date"' : ''}>
        <span class="schedule-day">${day}${review ? '<span class="schedule-dot" aria-hidden="true"></span>' : ''}</span>
        ${movement ? `<span class="schedule-movement"><span>HO ${movement.up}</span><span>HI ${movement.down}</span></span>` : ''}
        ${sampleRound ? '<span class="schedule-sample">ตัวอย่าง</span>' : ''}
        ${change ? `<span class="schedule-change" data-change="${change}" aria-hidden="true">${{added:'+',removed:'−',updated:'~'}[change]}</span>` : ''}
      </button>`;
    }).join('');
    main.innerHTML = `<section class="panel"><div class="panel-top bar schedule-header">
      <div><h2>รอบขึ้น–ลงเรือในเดือน</h2><p class="sub">REGULAR FVSB OPERATIONS PERSONNEL</p></div>
      ${importControl()}</div>
      <div class="panel-body">
        <div class="bar schedule-summary"><div>${schedule
          ? `<strong>ฉบับ ${shortDate(schedule.revision)}</strong><p class="sub">${safe(schedule.source)}</p>`
          : '<strong>ยังไม่มีตาราง Excel</strong><p class="sub">รอบที่แสดงเป็นตัวอย่าง</p>'}</div>
          <span class="badge">${dates.length} ${schedule ? 'วันมีรอบ' : 'รอบตัวอย่าง'}${localChanges ? ` · เปลี่ยน ${localChanges} วัน` : ''}</span></div>
        ${schedule && !isCovered ? '<p class="sub">เดือนนี้อยู่นอกช่วงวันที่ของไฟล์ล่าสุด</p>' : ''}
        <div class="schedule-legend sub"><span><span class="schedule-dot" aria-hidden="true"></span> ทบทวนตาราง (จันทร์ / พฤหัสบดี)</span>
          ${schedule ? '<span>HO / HI ตามรหัสในไฟล์</span>' : ''}
          ${localChanges ? '<span>+ เพิ่ม · − หาย · ~ เปลี่ยน</span>' : ''}</div>
        <div class="schedule-grid" aria-label="ปฏิทินเดือน">
          ${['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.'].map(day => `<span class="schedule-weekday" aria-hidden="true">${day}</span>`).join('')}${cells}
        </div>
        <div class="schedule-detail bar"><div><h3>${shortDate(selectedDay)}</h3><p class="sub">
          ${movements ? movementText(movements) : currentRound ? 'รอบตัวอย่าง' : revision === 'removed' ? 'ฉบับล่าสุดไม่มีรอบในวันนี้' : 'ไม่มีรอบในวันนี้'}
          ${reviewDay(selectedDay) ? ' · วันทบทวนตาราง' : ''}</p>
          ${previous ? `<p class="sub">ฉบับก่อน ${movementText(previous)}</p>` : ''}
          ${revision ? `<span class="badge pending">${changeLabels[revision]}</span>` : ''}</div>
          ${currentRound || revision === 'removed' ? `<button type="button" class="primary" data-round="${selectedDay}">${currentRound ? 'เปิด Flow รอบนี้' : 'เปิด Flow เดิม'}</button>` : ''}</div>
      </div></section>`;
  }
  function renderFlow(r) {
    const crew = members(r);
    const done = r.nodes.filter((node) => node.status === 'done').length;
    const active = r.nodes.find((node) => node.id === selected) || r.nodes[0];
    selected = active?.id || '';
    const height = Math.max(310,...r.nodes.map((node) => node.y + 85));
    const buttons = r.nodes.map((node) => `<div class="node ${node.id === selected ? 'selected' : ''}" data-node="${node.id}">
      <button type="button" class="node-main" data-action="select-node" data-id="${node.id}" aria-label="${safe(node.title)} · ${nodeStatus[node.status]}" aria-pressed="${node.id === selected}">
        ${icon(nodeTypes[node.type][1])}<span><b>${safe(node.title)}</b><small>${nodeStatus[node.status]}</small></span></button>
      ${editing ? `<button type="button" class="port" data-action="port" data-id="${node.id}" aria-pressed="${source === node.id}" aria-label="เชื่อมจาก ${safe(node.title)}"></button>` : ''}</div>`).join('');
    main.innerHTML = `<div class="facts">
      <div class="fact">${icon('mail')} ${schedule ? 'ตารางฉบับ' : 'ตารางลูกค้า'} <b>${shortDate(schedule?.revision || plusDays(data.date,-1))}</b></div>
      <div class="fact">${icon('clock-3')} เดินทาง <b>${shortDate(data.date)}</b></div>
      ${schedule?.rounds[data.date] ? `<div class="fact"><b>${movementText(schedule.rounds[data.date])}</b> ตาม Excel</div>` : ''}
      <div class="fact">${icon('users')} <b>${crew.filter((p) => p.direction === 'up').length} ขึ้น · ${crew.filter((p) => p.direction === 'down').length} ลง</b> ในรายการจัดงาน</div>
    </div><div class="split"><section class="panel">
      <div class="bar panel-top"><div><h2>ขั้นตอนรอบงาน</h2><p class="sub">เสร็จแล้ว ${done} จาก ${r.nodes.length} ขั้น</p></div>
      <div class="actions">
        ${editing ? `<button type="button" data-action="new-node">${icon('plus')} เพิ่มขั้น</button>` : ''}
        <button type="button" data-action="edit-mode" aria-pressed="${editing}">${icon(editing ? 'check' : 'pencil')} ${editing ? 'เสร็จสิ้น' : 'แก้ไข Flow'}</button>
      </div></div>
      <div class="canvas ${editing ? 'editing' : ''}" style="height:${height}px"><svg class="wires" aria-hidden="true"><defs><marker id="fpso-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7z" fill="currentColor"></path></marker></defs><g></g></svg>${buttons}</div>
      <div class="hint sub">${editing ? 'ลากขั้นเพื่อย้าย · ลากจุดเชื่อมไปยังขั้นปลายทาง หรือกดจุดแล้วเลือกขั้น' : 'เลือกขั้นเพื่อดูรายละเอียด เงื่อนไข และอีเมล'}</div>
    </section><aside class="panel" aria-label="รายละเอียดขั้นตอน">${active ? inspector(r,active,crew) : ''}</aside></div>`;
    arrange(r);
  }
  function matchCount(rule, r, crew) {
    const isDue = (person) => required('medical',person) || required('training',person);
    const predicates = {
      all:() => true,
      due:isDue,
      clear:(person) => !isDue(person),
      booked:(person) => ['hotel','flight','ride'].every((key) => ['skip','confirmed'].includes(booking(r,person,key).status))
    };
    return crew.filter(predicates[rule]).length;
  }
  function inspector(r, node, crew) {
    const outgoing = r.edges.filter((edge) => edge.from === node.id);
    return `<div class="panel-top bar"><div><div class="sub">รายละเอียดขั้นตอน</div><h2>${safe(node.title)}</h2></div>${nodeBadge(node.status)}</div>
      <div class="panel-body">
        <p class="sub rule">${safe(node.note || 'ยังไม่มีรายละเอียด')}</p>
        <div class="actions"><button type="button" class="primary" data-action="email">${icon('mail-plus')} ${r.emails[node.id] ? 'เปิดร่างอีเมล' : 'Compose email'}</button>
        <button type="button" data-action="edit-node">แก้รายละเอียด</button></div>
        ${['roster','eligibility','logistics'].includes(node.type) ? `<button type="button" data-workflow-view="crew">${icon('users')} เปิดลูกเรือและงานจอง</button>` : ''}
        <div><h3>เส้นไปขั้นถัดไป</h3><div class="edge-list">
          ${outgoing.length ? outgoing.map((edge) => `<button type="button" data-action="edit-edge" data-id="${edge.id}">${icon('arrow-right')}<span>
            <b>${safe(r.nodes.find((target) => target.id === edge.to).title)}</b><br><small>${safe(rules[edge.rule])} · ${matchCount(edge.rule,r,crew)}/${crew.length} คน</small>
            ${edge.note ? `<br><small>${safe(edge.note)}</small>` : ''}</span></button>`).join('') : '<small>ไม่มีขั้นถัดไป</small>'}
        </div></div>
        ${editing && r.nodes.length > 1 ? '<button type="button" data-action="new-edge">เพิ่มเส้นเชื่อม</button>' : ''}
      </div>`;
  }
  function renderCrew(r) {
    const crew = members(r);
    const person = crew.find((entry) => entry.id === personId) || crew[0];
    personId = person?.id || '';
    const guestCount = crew.filter((entry) => entry.source === 'guest').length;
    main.innerHTML = `<div class="roster"><section class="panel">
      <div class="panel-top"><h2>รายชื่อรอบนี้</h2><p class="sub">ในบริษัท ${crew.length - guestCount} จาก ${staff.length} คน · ภายนอก ${guestCount} คน</p></div>
      <div class="panel-body"><button type="button" data-action="add-person">${icon('user-plus')} เพิ่มคนเข้ารอบ</button><div class="people">
      ${crew.map((entry) => `<button type="button" data-action="person" data-id="${entry.id}" aria-pressed="${entry.id === personId}">
        ${icon(entry.source === 'guest' ? 'user-round-plus' : 'user-round')} <span><b>${safe(entry.name)}</b><br><small>${direction(entry)} · ${entry.source === 'guest' ? 'ภายนอก' : entry.ref} · ${safe(entry.home)}</small></span></button>`).join('')}
      </div></div></section>
      ${person ? `<section class="panel">
        <div class="panel-top bar"><div><h2>${safe(person.name)} · ${direction(person)}</h2>
          <p class="sub">${safe(person.company || person.ref)} · ต้นทาง / ปลายทาง ${safe(person.home)}</p></div>
          <button type="button" data-action="edit-person">แก้รายละเอียด</button></div>
        <div class="panel-body">
          <p class="sub">สุขภาพใช้ได้ถึง ${safe(person.medicalUntil || 'ยังไม่ระบุ')} · อบรมใช้ได้ถึง ${safe(person.trainingUntil || 'ยังไม่ระบุ')}</p>
          <div>${taskKeys.map((key) => {
            const task = taskTypes[key];
            const item = booking(r,person,key);
            return `<div class="booking"><div><h3>${safe(task.title)} ${taskBadge(item.status)}</h3><p class="sub">${[item.a,item.b,item.c,item.d].filter(Boolean).map(safe).join(' · ') || (required(key,person) ? 'ต้องจัดตามเงื่อนไขตัวอย่าง' : 'ไม่มีรายการที่ต้องจัดตามเงื่อนไขตัวอย่าง')}</p></div>
              <button type="button" data-action="booking" data-id="${key}" aria-label="จัดงาน ${safe(task.title)}">${icon(task.icon)} จัดงาน</button></div>`;
          }).join('')}</div>
        </div></section>` : ''}</div>`;
  }
  function render() {
    const r = data.date ? round() : null;
    root.querySelectorAll('.tabs button').forEach((button) => {
      if (button.dataset.workflowView === data.view) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    });
    renderPickers();
    find('#fpso-source-badge').textContent = schedule ? 'ตาราง Excel · บันทึกในเบราว์เซอร์นี้' : 'ข้อมูลจำลอง · บันทึกในเบราว์เซอร์นี้';
    if (data.view === 'calendar') renderCalendar();
    else if (data.view === 'planner') renderPlanner();
    else if (!r) main.innerHTML = '<section class="panel panel-body"><p>เดือนนี้ไม่มีรอบในตาราง</p><div><button type="button" data-workflow-view="calendar">เปิดปฏิทินเดือน</button></div></section>';
    else if (data.view === 'crew') renderCrew(r);
    else renderFlow(r);

  }
  function arrange(r) {
    const canvas = find('.canvas');
    if (!canvas) return;
    const boxes = {};
    for (const node of r.nodes) {
      const element = canvas.querySelector(`[data-node="${node.id}"]`);
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const range = Math.max(0, canvas.clientWidth - width - 28);
      const x = 10 + node.x * range;
      element.style.left = x + 'px';
      element.style.top = node.y + 'px';
      boxes[node.id] = {x,y:node.y,width,height};
    }
    const lines = r.edges.map((edge) => {
      const a = boxes[edge.from];
      const b = boxes[edge.to];
      let path;
      if (Math.abs(a.y - b.y) >= 75) {
        const down = b.y > a.y;
        const start = down ? a.y + a.height : a.y;
        const end = down ? b.y - 4 : b.y + b.height + 4;
        const middle = (start + end) / 2;
        path = `M ${a.x + a.width/2} ${start} V ${middle} H ${b.x + b.width/2} V ${end}`;
      } else {
        const right = b.x > a.x;
        const start = right ? a.x + a.width : a.x;
        const end = right ? b.x - 4 : b.x + b.width + 4;
        const middle = (start + end) / 2;
        path = `M ${start} ${a.y + a.height/2} H ${middle} V ${b.y + b.height/2} H ${end}`;
      }
      return `<path class="wire" d="${path}" marker-end="url(#fpso-arrow)"></path>`;
    });
    if (motion?.kind === 'port' && motion.moved) {
      const box = boxes[motion.id];
      lines.push(`<path class="wire preview" d="M ${box.x + box.width} ${box.y + box.height/2} L ${motion.x} ${motion.y}"></path>`);
    }
    canvas.querySelector('svg g').innerHTML = lines.join('');
  }
  new ResizeObserver(() => { if (data.date) arrange(motion?.round || round()); }).observe(main);
  let submitDialog;
  let deleteDialog;
  function popup(title, context, fields, submit, remove, outlook = false, saveLabel = 'บันทึก') {
    lastTrigger = document.activeElement;
    submitDialog = submit;
    deleteDialog = remove;
    dialog.innerHTML = `<div class="bar panel-top"><div><h2 id="fpso-dialog-title">${safe(title)}</h2>
      <p class="sub">${safe(context)}</p></div><button type="button" data-action="close" aria-label="ปิด">${icon('x')}</button></div>
      <form>${fields}<div class="error" role="alert"></div><div class="bar">
        <div>${remove ? '<button type="button" data-action="delete">ลบเส้นเชื่อม</button>' : ''}</div>
        <div class="actions"><button type="button" data-action="close">ยกเลิก</button>
          ${outlook ? '<button type="submit" name="outlook">เปิดใน Outlook</button>' : ''}
          <button class="primary" type="submit">${safe(saveLabel)}</button></div>
      </div></form>`;
    dialog.showModal();

  }
  dialog.addEventListener('submit', (event) => {
    event.preventDefault();
    const result = submitDialog(Object.fromEntries(new FormData(event.target)), event.submitter?.name);
    if (result?.error) {
      dialog.querySelector('.error').textContent = result.error;
      return;
    }
    dialog.close();
    render();
    save(result?.message || 'บันทึกแล้ว');
  });
  dialog.addEventListener('close', () => {
    if (lastTrigger?.isConnected) lastTrigger.focus();
  });
  const selectField = (label,name,values,value) => `<label>${label}<select name="${name}">${options(values,value)}</select></label>`;
  const area = (label,name,value,max = 700) => `<label>${label}<textarea name="${name}" maxlength="${max}">${safe(value)}</textarea></label>`;
  const makeId = () => globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  function nodeDialog(r, current) {
    const node = current || {id:makeId(),type:'custom',title:'',status:'todo',note:'',x:.23,y:Math.max(...r.nodes.map((entry) => entry.y)) + 96};
    popup(current ? 'แก้รายละเอียดขั้นตอน' : 'เพิ่มขั้นตอน',dateLine(data.date),
      field('ชื่อขั้น','title',node.title,'text','required maxlength="65"') +
      selectField('สถานะ','status',nodeStatus,node.status) + area('รายละเอียด / สิ่งที่ต้องตรวจ','note',node.note),
      (values) => {
        if (!values.title.trim()) return {error:'ระบุชื่อขั้นตอน'};
        Object.assign(node,values,{title:values.title.trim()});
        if (!current) r.nodes.push(node);
        put(r);
        selected = node.id;
      });
  }
  function edgeDialog(r, from, to, current) {
    const start = r.nodes.find((node) => node.id === from);
    const targets = Object.fromEntries(r.nodes.filter((node) => node.id !== from).map((node) => [node.id,node.title]));
    if (!start || !Object.keys(targets).length) return;
    const edge = current || {id:makeId(),from,to:to || Object.keys(targets)[0],rule:'all',note:''};
    popup(current ? 'แก้เส้นเชื่อม' : 'เพิ่มเส้นเชื่อม',`จาก ${start.title} · ${dateLine(data.date)}`,
      selectField('ขั้นปลายทาง','to',targets,edge.to) + selectField('เงื่อนไขรายคน','rule',rules,edge.rule) +
      area('หมายเหตุเงื่อนไข','note',edge.note,350),
      (values) => {
        if (r.edges.some((other) => other.id !== edge.id && other.from === from && other.to === values.to && other.rule === values.rule)) {
          return {error:'มีเส้นเชื่อมปลายทางและเงื่อนไขนี้แล้ว'};
        }
        Object.assign(edge,values);
        if (!current) r.edges.push(edge);
        put(r);
        selected = from;
        source = '';
      },current ? () => {
        r.edges = r.edges.filter((other) => other.id !== edge.id);
        put(r);
      } : null);
  }
  function emailDialog(r, node) {
    const draft = r.emails[node.id] || {
      to:'', cc:'', subject:`FPSO Ventures | ${node.title} | ${data.date}`,
      body:`สวัสดีครับ/ค่ะ\n\nขอประสานงานเรื่อง${node.title} สำหรับ ${dateLine(data.date)} ที่อู่ตะเภา\n\nขอบคุณครับ/ค่ะ`
    };
    popup('Compose email',`${node.title} · ${dateLine(data.date)}`,
      field('Send to','to',draft.to,'text','maxlength="350"') + field('CC','cc',draft.cc,'text','maxlength="350"') +
      field('Subject','subject',draft.subject,'text','maxlength="200"') + area('Body','body',draft.body,2200),
      (values, action) => {
        const recipients = (list) => list.split(/[;,]/).map((address) => address.trim()).filter(Boolean);
        const to = recipients(values.to);
        const cc = recipients(values.cc);
        if (action === 'outlook' && [...to,...cc].some((address) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))) {
          return {error:'ตรวจอีเมลในช่อง Send to และ CC ใช้จุลภาคหรืออัฒภาคคั่นแต่ละที่อยู่'};
        }
        r.emails[node.id] = values;
        put(r);
        if (action === 'outlook') {
          const url = new URL('https://outlook.office.com/mail/deeplink/compose');
          if (to.length) url.searchParams.set('to',to.join(';'));
          if (cc.length) url.searchParams.set('cc',cc.join(';'));
          url.searchParams.set('subject',values.subject);
          url.searchParams.set('body',values.body);
          window.open(url.toString(),'_blank','noopener,noreferrer');
        }
        return {message:'บันทึกร่างอีเมลสำหรับขั้นตอนนี้แล้ว'};
      },null,true);
  }
  function personDialog(r, current, guest = false) {
    const available = Object.fromEntries(staff.filter((entry) => !r.members.some((member) => member.id === entry.id))
      .map((entry) => [entry.id,`${entry.ref} · ${entry.name} · ${entry.home}`]));
    guest ||= current?.source === 'guest' || !Object.keys(available).length && !current;
    const identity = current || guest ?
      field('ชื่อ','name',current?.name,'text','required maxlength="45"') +
      field('จังหวัดต้นทาง / ปลายทาง','home',current?.home,'text','required maxlength="45"') +
      (guest ? field('บริษัท / หน่วยงาน','company',current?.company,'text','maxlength="55"') : '') :
      selectField('รายชื่อในบริษัท','id',available,Object.keys(available)[0]);
    const switcher = current ? '' : `<div class="actions">
      <button type="button" data-action="person-staff" aria-pressed="${!guest}" ${Object.keys(available).length ? '' : 'disabled'}>ในบริษัท</button>
      <button type="button" data-action="person-guest" aria-pressed="${guest}">บุคคลภายนอก</button>
    </div>`;
    const details = selectField('ทิศทาง','direction',{up:'ขึ้นเรือ',down:'ลงเรือ'},current?.direction || 'up') +
      `<div class="fields">${field('สุขภาพใช้ได้ถึง','medicalUntil',current?.medicalUntil,'date')}
      ${field('อบรมใช้ได้ถึง','trainingUntil',current?.trainingUntil,'date')}</div>`;
    popup(current ? 'แก้รายละเอียดลูกเรือ' : 'เพิ่มคนเข้ารอบ',dateLine(data.date),switcher + identity + details,(values) => {
      if ((current || guest) && (!values.name.trim() || !values.home.trim())) return {error:'ระบุชื่อและจังหวัด'};
      const entry = {id:makeId(),source:guest ? 'guest' : 'staff',...values};
      if (current) {
        const stored = r.members.find((member) => member.id === current.id);
        Object.assign(stored,values);
        personId = stored.id;
      } else {
        r.members.push(entry);
        personId = entry.id;
      }
      put(r);
    });
  }
  function bookingDialog(r, member, key) {
    const task = taskTypes[key];
    const item = booking(r,member,key);
    const labels = task.fields;
    popup(task.title,`${member.name} · ${direction(member)} · ${member.home} · ${dateLine(data.date)}`,
      selectField('สถานะ','status',taskStatus,item.status) +
      field(labels[0],'a',item.a,'text','maxlength="100"') +
      `<div class="fields">${field(labels[1],'b',item.b,'date')}${field(labels[2],'c',item.c,key === 'hotel' ? 'date' : 'time')}</div>` +
      field(labels[3],'d',item.d,'text','maxlength="150"'),
      (values) => {
        if (['confirmed','pending'].includes(values.status) && (!values.a.trim() || !values.b)) {
          return {error:'ระบุรายละเอียดและวันที่'};
        }
        if (key === 'hotel' && values.b && values.c && values.c < values.b) {
          return {error:'วันเช็กเอาต์ต้องตรงกับหรือหลังวันเช็กอิน'};
        }
        r.bookings[member.id] ||= {};
        r.bookings[member.id][key] = values;
        put(r);
        return {message:`บันทึกงาน${task.title}ของ ${member.name} แล้ว`};
      });
  }
  function changeRound(date) {
    data.date = date;
    source = '';
    selected = 'eligibility';
    personId = '';
  }
  async function stageSchedule(input) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    const sequence = ++importSequence;
    save('กำลังอ่านตาราง Excel…');
    try {
      const parsed = await readFvsbSchedule(file,{includePeople:true});
      if (sequence !== importSequence) return;
      if (!['calendar','planner'].includes(data.view)) return;
      const changes = compareFvsbSchedules(schedule,parsed);
      const totals = Object.values(changes);
      const labels = Object.entries(changeLabels).map(([key,label]) => `${label} ${totals.filter(change => change === key).length} วัน`);
      const previousCounts = Object.fromEntries(Object.keys(changes).flatMap(date => {
        const before = schedule?.rounds[date];
        return before ? [[date,{up:before.up,down:before.down}]] : [];
      }));
      const fileDate = file.name.match(/Updated\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
      const timestamp = fileDate ? Date.parse(`${fileDate[1]} ${fileDate[2]} ${fileDate[3]} UTC`) : NaN;
      const date = Number.isFinite(timestamp) ? iso(new Date(timestamp)) : today;
      save();
      popup('ตรวจตารางก่อนนำเข้า',file.name,
        field('วันที่ของตารางฉบับนี้','revision',date,'date','required min="2000-01-01" max="2099-12-31"') +
        `<p class="sub">${parsed.people.length} คน · ${parsed.months.length} เดือน · ${Object.keys(parsed.rounds).length} วันที่มี HO หรือ HI</p>` +
        (schedule ? `<p class="sub">${labels.join(' · ')}</p>` : '<p class="sub">ใช้ฉบับนี้เป็นฐานเปรียบเทียบสำหรับครั้งถัดไป</p>'),
        ({revision}) => {
          if (schedule && revision < schedule.revision) return {error:'วันที่ของไฟล์เก่ากว่าฉบับที่ใช้อยู่'};
          const next = {...parsed,changes,previousCounts,revision,source:file.name};
          try { localStorage.setItem(scheduleKey,JSON.stringify(next)); }
          catch { return {error:'บันทึกตารางในเบราว์เซอร์ไม่ได้ ตารางฉบับเดิมยังใช้งานได้'}; }
          schedule = next;
          if (!schedule.months.includes(data.month)) {
            data.month = schedule.months.find(month => month >= today.slice(0,7)) || schedule.months.at(-1);
          }
          changeRound(suggestedRound(data.month));
          calendarDate = data.date || data.month + '-01';
          plannerDate = calendarDate;
          plannerPerson = null;
          return {message:'ใช้ตาราง Excel ฉบับใหม่แล้ว'};
        },null,false,'ใช้ตารางฉบับนี้');
    } catch (error) {
      if (sequence === importSequence) save(error.message || 'อ่านตาราง Excel ไม่สำเร็จ');
    }
  }
  root.addEventListener('change', (event) => {
    const {name,value} = event.target;
    if (name === 'fvsb-schedule') {
      void stageSchedule(event.target);
      return;
    }
    if (name === 'planner-date' || name === 'planner-moves') {
      if (name === 'planner-date') plannerDate = value;
      else plannerMovesOnly = event.target.checked;
      plannerPerson = null;
      renderPlanner({jump:name === 'planner-date'});
      find(`[name="${name}"]`)?.focus({preventScroll:true});
      return;
    }
    if (name === 'month' && event.target.validity.valid && /^\d{4}-\d{2}$/.test(value)) {
      data.month = value;
      changeRound(suggestedRound(value));
      calendarDate = data.date || value + '-01';
      plannerDate = calendarDate;
      plannerPerson = null;
    } else if (name === 'round') changeRound(value);
    else return;
    render();
    save();
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !root.contains(button)) return;
    if (button.dataset.fvsbDate) {
      root.dispatchEvent(new CustomEvent('harborflow:fvsb-round',{bubbles:true,detail:{date:button.dataset.fvsbDate}}));
      return;
    }
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    const {workflowView:view,id,action,round:date,calendarDate:day,plannerDate:planDay,plannerPerson:planPerson} = button.dataset;
    if (planDay) {
      plannerDate = planDay;
      plannerPerson = planPerson === undefined ? null : Number(planPerson);
      renderPlanner();
      const target = planPerson === undefined ? ':not([data-planner-person])' : `[data-planner-person="${planPerson}"]`;
      find(`[data-planner-date="${planDay}"]${target}`)?.focus({preventScroll:true});
      return;
    }
    if (day) {
      calendarDate = day;
      renderCalendar();
      find(`[data-calendar-date="${day}"]`)?.focus();
      return;
    }
    if (view || date) {
      if (date) changeRound(date);
      data.view = view || 'flow';
      source = '';
      render();
      save();
      return;
    }
    if (action === 'close') {
      dialog.close();
      return;
    }
    if (!data.date) return;
    const r = round();
    const node = r.nodes.find((entry) => entry.id === selected);
    const person = members(r).find((entry) => entry.id === personId);
    switch (action) {
      case 'delete':
        deleteDialog?.();
        dialog.close();
        render();
        save('ลบเส้นเชื่อมแล้ว');
        break;
      case 'edit-mode':
        editing = !editing;
        source = '';
        render();
        break;
      case 'select-node':
        if (source && source !== id) {
          const from = source;
          source = '';
          render();
          edgeDialog(r,from,id);
        } else {
          selected = id;
          source = '';
          render();
          find(`[data-node="${id}"] .node-main`)?.focus();
        }
        break;
      case 'port':
        source = source === id ? '' : id;
        selected = id;
        render();
        find(`[data-node="${id}"] .port`)?.focus();
        break;
      case 'new-node': nodeDialog(r); break;
      case 'edit-node': nodeDialog(r,node); break;
      case 'new-edge': edgeDialog(r,selected); break;
      case 'edit-edge': {
        const edge = r.edges.find((entry) => entry.id === id);
        edgeDialog(r,edge.from,edge.to,edge);
        break;
      }
      case 'email': emailDialog(r,node); break;
      case 'person':
        personId = id;
        render();
        find(`.people [data-id="${id}"]`)?.focus();
        break;
      case 'add-person': personDialog(r); break;
      case 'edit-person': personDialog(r,person); break;
      case 'person-guest':
      case 'person-staff':
        dialog.close();
        personDialog(r,null,action === 'person-guest');
        break;
      case 'booking': bookingDialog(r,person,id); break;
    }
  });
  main.addEventListener('pointerdown', (event) => {
    if (!editing || !event.isPrimary || event.button !== 0) return;
    const button = event.target.closest('.node button');
    if (!button) return;
    const canvas = find('.canvas');
    const r = round();
    const node = r.nodes.find((entry) => entry.id === button.dataset.id);
    motion = {kind:button.classList.contains('port') ? 'port' : 'node',id:node.id,node,round:r,
      canvas,button,startX:event.clientX,startY:event.clientY,origX:node.x,origY:node.y,moved:false};
    button.setPointerCapture(event.pointerId);
  });
  main.addEventListener('pointermove', (event) => {
    if (!motion || !event.isPrimary) return;
    const dx = event.clientX - motion.startX;
    const dy = event.clientY - motion.startY;
    motion.moved ||= Math.hypot(dx,dy) > 5;
    if (!motion.moved) return;
    const {canvas,node,button} = motion;
    if (motion.kind === 'node') {
      const max = Math.max(1,canvas.clientWidth - button.parentElement.offsetWidth - 28);
      node.x = Math.max(0,Math.min(1,motion.origX + dx/max));
      node.y = Math.max(5,Math.min(canvas.clientHeight - 69,motion.origY + dy));
    } else {
      const rect = canvas.getBoundingClientRect();
      motion.x = event.clientX - rect.left;
      motion.y = event.clientY - rect.top;
    }
    arrange(motion.round);
  });
  main.addEventListener('pointerup', (event) => {
    if (!motion || !event.isPrimary) return;
    const current = motion;
    motion = null;
    if (!current.moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (current.kind === 'node') {
      put(current.round);
      arrange(current.round);
      save('บันทึกตำแหน่งขั้นตอนแล้ว');
    } else {
      const hit = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-node]')?.dataset.node;
      arrange(current.round);
      if (hit && hit !== current.id) edgeDialog(current.round,current.id,hit);
    }
  });
  main.addEventListener('pointercancel', () => {
    if (!motion) return;
    const current = motion;
    motion = null;
    current.node.x = current.origX;
    current.node.y = current.origY;
    arrange(current.round);
  });
  render();
}
