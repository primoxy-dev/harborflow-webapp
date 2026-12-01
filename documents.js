/* Crew Change document drafts. Private data stays behind current account permissions. */
(() => {

  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dateOnly = value => /^\d{4}-\d{2}-\d{2}/.test(String(value ?? '')) ? String(value).slice(0, 10) : '';
  const localDate = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const displayDate = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '[not set]';
    const [year, month, day] = value.split('-').map(Number);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return '[not set]';
    return `${String(day).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][month - 1]}-${String(year).slice(-2)}`;
  };
  const labels = { oktb: 'OKTB', permit: 'Terminal Permit', loi: 'LOI' };
  const row = (label, value) => `<div class="hfd-field"><span>${escape(label)}</span><strong>${escape(value || 'ยังไม่มีข้อมูล')}</strong></div>`;
  const contexts = new Map();
  const activeBindings = new Set();
  const activeSavers = new Set();
  let formState;
  let account = null, generation = 0;
  const keys = { hfdContact: 'contact', hfdPhone: 'phone', hfdSigner: 'signer' };
  async function get(params) {
    const response = await fetch('/api/documents?' + new URLSearchParams(params), { credentials: 'same-origin', cache: 'no-store' });
    const body = await response.json();
    if (!response.ok) { const error = new Error(body.error || 'โหลดข้อมูลไม่ได้'); error.status = response.status; error.body=body; throw error; }
    return body;
  }
  function message(host, text, failed = false) {
    const el = host.querySelector('#hfdSaveStatus');
    if (el) { el.textContent = text; el.classList.toggle('hfd-save-error', failed); }
  }
  function accountState(login) {
    if (account?.login !== login) account = { login, values: {}, saved: {}, queue: Promise.resolve(), canSave: false, blocked: false, pending: 0, loaded: false };
    return account;
  }
  function remember(host, profile, patch) {
    Object.assign(profile.values, patch);
    if (profile.localOnly) { message(host, 'แก้ร่างบนเครื่องแล้ว · กดบันทึกร่างเพื่อเก็บไว้ ไม่มีการส่งขึ้นเซิร์ฟเวอร์'); return; }
    if (!profile.loaded || !profile.canSave || profile.blocked) return;
    message(host, 'กำลังบันทึก…');
    profile.pending++;
    const gen = generation;
    profile.queue = profile.queue.then(async () => {
      if (generation !== gen || account !== profile || profile.blocked) return;
      const changed = Object.fromEntries(Object.entries(patch).filter(([key, value]) => value !== (profile.saved[key] || '')));
      if (!Object.keys(changed).length) return;
      const base = Object.fromEntries(Object.keys(changed).map(key => [key, profile.saved[key] || '']));
      const response = await fetch('/api/documents', { method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'savePreferences', login: profile.login, patch: changed, base}) });
      const data = await response.json();
      if (!response.ok) {
        profile.blocked = true;
        if ([401,403].includes(response.status)) { clear(); host.replaceChildren(); }
        throw Error(data.error || 'บันทึกไม่สำเร็จ');
      }
      if (generation === gen && account === profile) Object.assign(profile.saved, data.preferences);
    }).catch(error => { profile.blocked = true; message(host, error.message + ' · กรุณาเปิดแท็บใหม่ก่อนลองอีกครั้ง', true); }).finally(() => {
      profile.pending--;
      if (generation === gen && account === profile && !profile.blocked && profile.pending === 0) message(host, 'บันทึกข้อมูลผู้ติดต่อและลายเซ็นแล้ว · ใช้อัตโนมัติครั้งต่อไป');
    });
  }
  function flightKey(flight) {
    return JSON.stringify(['airline','number','date','from','to','departure','arrival'].map(key => (flight[key] || '').toUpperCase()));
  }
  function groups(people) {
    const result = new Map();
    for (const person of people) for (const flight of person.flights || []) {
      if (!Object.values(flight).some(Boolean)) continue;
      const key = flightKey(flight);
      if (!result.has(key)) result.set(key, { flight, ids: [], names: [], bookings: [] });
      const group = result.get(key);
      if (!group.ids.includes(person.id)) { group.ids.push(person.id); group.names.push(person.name); }
      if (flight.booking && !group.bookings.includes(flight.booking)) group.bookings.push(flight.booking);
    }
    return [...result.values()];
  }
  let airlineNamesPromise;
  function loadAirlineNames() {
    if (!airlineNamesPromise) airlineNamesPromise=fetch('/data/flight-codes.json',{cache:'force-cache'})
      .then(response=>response.ok?response.json():null)
      .then(data=>new Map((data?.airlines||[]).map(row=>[String(row[0]).toUpperCase(),String(row[1]||row[0])])))
      .catch(()=>new Map());
    return airlineNamesPromise;
  }
  function selectedAirline(preview, ctx, names) {
    const selected=preview.people.filter(person=>ctx.selected.has(person.id));
    const airlines=[...new Set(selected.flatMap(person=>person.flights||[]).map(flight=>String(flight.airline||'').trim().toUpperCase()).filter(Boolean))];
    return airlines.map(code=>names.get(code)||code).join(' / ');
  }
  function personSelection(preview, ctx) {
    const flightGroups = groups(preview.people);
    return '<fieldset class="hfd-crew-select"><legend>เลือกลูกเรือสำหรับ OKTB</legend><div class="hfd-selection-actions"><button type="button" class="hfo-btn" data-select-crew="all">เลือกทั้งหมด</button><button type="button" class="hfo-btn" data-select-crew="none">ล้างการเลือก</button></div>' +
      preview.people.map(person => '<label><input type="checkbox" data-oktb-person="' + escape(person.id) + '" ' + (ctx.selected.has(person.id) ? 'checked' : '') + '><span>' + escape(person.name) + ' · ' + escape(person.category) + '</span></label>').join('') +
      (preview.people.length ? '' : '<p>ยังไม่มีลูกเรือใน Crew members ของ Service นี้</p>') +
      (flightGroups.length ? '<div class="hfd-flight-groups"><span>เลือกผู้โดยสารเที่ยวบินเดียวกัน</span>' + flightGroups.map((group, i) => '<button type="button" class="hfo-btn" data-flight-group="' + i + '">' + escape([group.flight.airline, group.flight.number, group.flight.date, group.flight.from + ' → ' + group.flight.to].filter(Boolean).join(' · ')) + ' (' + group.ids.length + ' คน)</button>').join('') + '</div>' : '') +
      '<p id="hfdSelectionCount">' + ctx.selected.size + ' คนที่เลือก</p></fieldset>';
  }
  function personalRows(people) {
    return people.length ? people.map((person, index) => '<tr><td>' + (index + 1) + '</td><td>' + escape(person.name) + '</td><td>' + escape(person.nationality) + '</td><td>' + escape(person.rank) + '</td><td>' + displayDate(dateOnly(person.dob)) + '</td><td>' + escape(person.seamanBook) + '</td><td>' + escape(person.passport) + '</td><td>' + displayDate(dateOnly(person.passportExpiry)) + '</td></tr>').join('') : '<tr><td colspan="8">กรุณาเลือกลูกเรือเพื่อทำ OKTB</td></tr>';
  }
  function flightRows(people) {
    const flights = groups(people);
    return flights.length ? '<table aria-label="Flight Details"><thead><tr><th>Airline / Flight</th><th>Date</th><th>From</th><th>To</th><th>Departure</th><th>Arrival</th><th>PNR</th></tr></thead><tbody>' +
      flights.map(({flight, bookings}) => '<tr><td>' + escape([flight.airline, flight.number].filter(Boolean).join(' ')) + '</td><td>' + escape(/^\d{4}-/.test(flight.date) ? displayDate(dateOnly(flight.date)) : flight.date) + '</td><td>' + escape(flight.from) + '</td><td>' + escape(flight.to) + '</td><td>' + escape(flight.departure) + '</td><td>' + escape(flight.arrival) + '</td><td>' + escape(bookings.join(' / ')) + '</td></tr>').join('') + '</tbody></table>' : '<p>No flights recorded for selected crew</p>';
  }
  function genericPreview(preview) {
    const people = preview.people.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>ลำดับ</th><th>ประเภท</th><th>Passport</th><th>Seaman book</th><th>Flights</th></tr></thead><tbody>${preview.people.map((person, index) => `<tr><td>${index + 1}</td><td>${escape(person.category)}</td><td>${person.hasPassport ? 'มีข้อมูล (ปกปิด)' : 'ยังไม่มี'}</td><td>${person.hasSeamanBook ? 'มีข้อมูล (ปกปิด)' : 'ยังไม่มี'}</td><td>${person.flightCount}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small">ไม่มีรายชื่อสำหรับเอกสารประเภทนี้</p>';
    return `<div class="hfd-paper"><div class="hfd-paperhead"><div><small>DRAFT PREVIEW · NOT APPROVED</small><h2>${escape(preview.title)}</h2></div><span class="hfd-badge">ข้อมูลปกปิด</span></div>
      <div class="hfd-fields">${row('Job No.', preview.job.jobNo)}${row('Vessel', preview.job.vessel)}${row('Port', preview.job.port)}${row('ETA', preview.job.eta)}${row('Principal', preview.job.principal)}</div>
      <div class="hfd-counts">Crew ${preview.counts.crew} · Visitor ${preview.counts.visitors} · Car ${preview.counts.car} · Boat ${preview.counts.boat}</div>
      ${preview.type !== 'loi' ? `<h3>Crew members and Visitors</h3>${people}` : ''}
      <h3>ต้องตรวจสอบก่อนออกเอกสาร</h3><ul>${preview.requirements.map(item => `<li>${escape(item)}</li>`).join('')}</ul>
      <p class="hfd-warning">${escape(preview.notice)}</p><button type="button" class="secondary" disabled>ดาวน์โหลด · รอขั้นอนุมัติจากเจ้าของ</button></div>`;
  }
  function documentWorkspace(type, form, paper, hint = '') {
    const disabled = hint ? ' disabled' : '';
    return `<div class="hfo-toolbar hfd-document-toolbar">
      <h3>${labels[type]}</h3>
      <div class="hfo-actions hfd-pdf-actions">
        <button type="button" class="hfo-btn primary" data-download-${type} aria-describedby="hfdPdfHint"${disabled}>Download PDF</button>
        <button type="button" class="hfo-btn" data-save-${type} aria-describedby="hfdPdfHint"${disabled}>Save as</button>
      </div>
      <p id="hfdPdfHint" class="hfd-pdf-hint" data-pdf-hint role="status">${hint}</p>
    </div>
    <div class="hfd-document-layout">
      <div class="hfd-document-form">${form}</div>
      <section class="hfd-document-preview" aria-labelledby="hfdPdfHeading">
        <div class="hfd-pdf-preview-toolbar"><h4 id="hfdPdfHeading">PDF Live</h4><button type="button" class="hfo-btn" data-pdf-zoom>Zoom in</button></div>
        <div class="hfd-oktb-sheet-wrap">${paper}</div>
      </section>
    </div>`;
  }
  function oktbPreview(preview, ctx, profile, airlineNames) {
    const issueDate = ctx.issueDate ?? localDate();
    const arrivalDate = ctx.arrivalDate ?? dateOnly(preview.job.eta);
    ctx.issueDate = issueDate; ctx.arrivalDate = arrivalDate;
    const vessel = escape(preview.job.vessel || '[Vessel from Job]');
    const port = escape((preview.job.port || '[Port from Job]').toUpperCase());
    const selectedPeople = preview.people.filter(person => ctx.selected.has(person.id));
    ctx.airline = selectedAirline(preview, ctx, airlineNames);
    const peopleRows = personalRows(selectedPeople);
    const flightLines = flightRows(selectedPeople);
    const saved = profile.values;
    const disabled = profile.canSave ? '' : 'disabled';
    const form = `${personSelection(preview, ctx)}<details class="hfd-oktb-settings"><summary>Document details</summary><div class="hfd-oktb-editor" aria-label="OKTB draft details">
      <label>To · ชื่อสายการบิน<input id="hfdAirline" type="text" readonly placeholder="Select crew with flight details" value="${escape(ctx.airline || '')}"></label>
      <label>Date · วันที่ออกเอกสาร<input id="hfdIssueDate" type="date" value="${issueDate}"></label>
      <label>วันเรือเข้า · on<input id="hfdArrivalInput" type="date" value="${escape(arrivalDate)}"></label>
      <label>Contact person<input id="hfdContact" type="text" autocomplete="off" placeholder="Contact name" maxlength="200" value="${escape(saved.contact || '')}" ${disabled}></label>
      <label>เบอร์โทร<input id="hfdPhone" type="tel" autocomplete="off" placeholder="Telephone" maxlength="200" value="${escape(saved.phone || '')}" ${disabled}></label>
      <label>ชื่อผู้ลงนาม<input id="hfdSigner" type="text" autocomplete="off" placeholder="Authorized signatory" maxlength="200" value="${escape(saved.signer || '')}" ${disabled}></label>
      <label>ภาพลายเซ็นสำหรับตรวจร่างเท่านั้น<input id="hfdSignature" type="file" accept="image/png,image/jpeg" ${disabled}>${profile.canSave?'<button type="button" class="hfo-btn" data-clear-signature>ลบลายเซ็นที่จำไว้</button>':''}</label>
      <p class="hfd-oktb-editor-note">Vessel และ Port มาจาก Job · Personal Details และ Flight Details มาจากลูกเรือที่เลือกใน Crew members · ข้อมูลผู้ติดต่อและลายเซ็นจำตามบัญชี</p><p id="hfdSaveStatus" role="status" class="hfd-oktb-editor-note">ใช้ข้อมูลผู้ติดต่อและลายเซ็นที่บันทึกไว้ล่าสุด</p></div></details>
      <p class="hfd-warning">${escape(preview.notice)} ข้อมูลผู้ติดต่อและลายเซ็นบันทึกส่วนตัวตามบัญชีผู้ใช้</p>`;
    const paper = `<article class="hfd-oktb-page" aria-label="OKTB sample letter">
        <header class="hfd-oktb-letterhead"><span class="hfd-oktb-logo" role="img" aria-label="GAC logo"></span><div><h2>BANGKOK, THAILAND</h2><p>GULF AGENCY COMPANY (THAILAND) LTD.</p><p class="hfd-oktb-address">26/30-31 9th Floor, Orakarn Building, Soi Chidlom, Ploenchit Road, Lumpinee, Pathumwan, Bangkok 10330</p><p>Tel +66-2-650 7400&nbsp; Fax +66-2-650 7401&nbsp; E-mail shipping.thailand@gac.com</p></div></header>
        <div class="hfd-oktb-field"><span>Date</span><span>:</span><span id="hfdIssuedDate">${displayDate(issueDate)}</span></div>
        <div class="hfd-oktb-field"><span>To</span><span>:</span><span id="hfdAirlineOut">${escape(ctx.airline || '[airline not set]')}</span></div>
        <div class="hfd-oktb-field"><span>Attn</span><span>:</span><span>All concern</span></div>
        <p class="hfd-oktb-re">Re&nbsp;&nbsp;&nbsp; : &nbsp; "OK TO BOARD MESSAGE/ GUARANTEE LETTER"</p>
        <p>Gulf Agency Company (Thailand) Ltd., as agent for Vessel "${vessel}"<br>The Vessel above will arrive at&nbsp; <b>${port}</b> on&nbsp; <span id="hfdArrivalDate">${displayDate(arrivalDate)}</span></p>
        <p>We would hereby confirm that the under mentioned person is/are scheduled to embark the said vessel on <span id="hfdEmbarkDate">${displayDate(arrivalDate)}</span>, we confirm meeting following personnel arriving Bangkok</p>
        <h3>Personal Details</h3><table class="hfd-personal-table" aria-label="Personal Details"><colgroup><col style="width:6%"><col style="width:27%"><col style="width:10%"><col style="width:10%"><col style="width:13%"><col style="width:12%"><col style="width:11%"><col style="width:11%"></colgroup><thead><tr><th>No.</th><th>Name - Surname</th><th>Nationality</th><th>Rank</th><th>Date of Birth</th><th>Seaman Book</th><th>Passport</th><th>Expire</th></tr></thead><tbody id="hfdPersonalRows">${peopleRows}</tbody></table>
        <div class="hfd-oktb-flights"><b>Flight Details:</b><div id="hfdFlightRows">${flightLines}</div></div>
        <p>Please provide with your valuable assistance for departure as per the above flight details<br>and should you require further clarification, please do not hesitate to contact<br><b id="hfdContactOut">${escape(saved.contact || '[contact not set]')}</b> on Tel : <span id="hfdPhoneOut">${escape(saved.phone || '[phone not set]')}</span></p>
        <p>Thank you for your kind co-operation.</p><p>Your faithfully</p>
        <div class="hfd-oktb-signature"><img id="hfdSignatureOut" alt="Draft signature preview" ${saved.signature?`src="${escape(saved.signature)}"`:'hidden'}><span id="hfdSignaturePlaceholder" ${saved.signature?'hidden':''}>Signature pending owner approval</span></div>
        <p class="hfd-oktb-signoff"><span id="hfdSignerOut">${escape(saved.signer || '[signatory not set]')}</span><br>Gulf Agency Company (Thailand) Ltd.<br>As Agents Only</p>
        <div class="hfd-oktb-watermark">SAMPLE · NOT APPROVED</div>
      </article>`;
    return documentWorkspace('oktb', form, paper, selectedPeople.length ? '' : 'Select at least one crew member to enable PDF actions.');
  }
  function clear() {
    for(const saver of activeSavers)saver.dispose();activeSavers.clear();
    for(const controller of activeBindings)controller.abort();
    activeBindings.clear();
    generation++;
    contexts.clear();
    account = null;
  }
  function updateSelected(host, preview, ctx, airlineNames) {
    const selected = preview.people.filter(person => ctx.selected.has(person.id));
    host.querySelector('#hfdPersonalRows').innerHTML = personalRows(selected);
    host.querySelector('#hfdFlightRows').innerHTML = flightRows(selected);
    host.querySelector('#hfdSelectionCount').textContent = selected.length + ' คนที่เลือก';
    ctx.airline=selectedAirline(preview,ctx,airlineNames);
    host.querySelector('#hfdAirline').value=ctx.airline;
    host.querySelector('#hfdAirlineOut').textContent=ctx.airline||'[airline not set]';
    setPdfAvailability(host,'oktb',selected.length?'':'Select at least one crew member to enable PDF actions.');
    host.querySelectorAll('[data-oktb-person]').forEach(input => { input.checked = ctx.selected.has(input.dataset.oktbPerson); });
  }
  function showSignature(host, signature) {
    const image = host.querySelector('#hfdSignatureOut');
    const placeholder = host.querySelector('#hfdSignaturePlaceholder');
    if (!image) return;
    if (signature) image.src = signature; else image.removeAttribute('src');
    image.hidden = !signature; placeholder.hidden = Boolean(signature);
  }
  async function readSignature(file) {
    if (!['image/png','image/jpeg'].includes(file.type) || file.size > 2000000) throw Error('ใช้ไฟล์ PNG/JPEG ขนาดไม่เกิน 2 MB');
    const bitmap = await createImageBitmap(file);
    try {
      if (!bitmap.width || !bitmap.height) throw Error('อ่านภาพลายเซ็นไม่ได้');
      const scale = Math.min(1, 900 / bitmap.width, 350 / bitmap.height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/png');
      if (data.length > 700000) throw Error('ภาพลายเซ็นใหญ่เกินไป กรุณาเลือกภาพที่เล็กลง');
      return data;
    } finally { bitmap.close(); }
  }
  let embassies=[],missionModel;
  const missionFields=[['name','ชื่อสถานทูต'],['address','ที่อยู่'],['phone','โทรศัพท์'],['fax','แฟกซ์'],['general','Email · general inquiries'],['visa','Email · visa inquiries']];
  function missionFieldValue(mission,key){
    return ['general','visa'].includes(key)?mission?.emails?.[key]?.join(' / ')||'':mission?.[key]||'';
  }
  function missionSummary(ctx){
    const entry=ctx.embassySnapshot;
    if(!entry)return ctx.embassy==='other'?'กรอกรายละเอียดการติดต่อใน Document details':'เลือกสถานทูตเพื่อดูรายละเอียดการติดต่อ';
    const contacts=missionFields.slice(1).filter(([key])=>missionFieldValue(entry,key));
    const list=contacts.length?`<dl>${contacts.map(([key,label])=>`<div><dt>${escape(label)}</dt><dd>${escape(missionFieldValue(entry,key))}</dd></div>`).join('')}</dl>`:'';
    const source=missionModel?.missionSourceUrl(entry.sourceUrl);
    const canFill=missionModel?.canFillMissionContacts(entry,missionModel?.selectedMission(ctx.embassy,null,embassies));
    return `<strong>${escape(entry.name)}</strong>${list}
      <small>${entry.status==='verified'?'ตรวจจากแหล่งทางการ '+escape(displayDate(entry.verifiedAt)):'ตรวจช่องว่างและรายละเอียดก่อนใช้'}</small>
      <div class="hfd-mission-links">
        ${source?`<a id="hfdEmbassySource" href="${escape(source)}" target="_blank" rel="noopener noreferrer">แหล่งข้อมูลทางการ ↗</a>`:''}
        ${canFill?'<button class="hfo-btn" type="button" data-fill-mission>เติมช่องว่างจากทำเนียบ</button>':''}
      </div>`;
  }
  function missionLines(ctx){
    const lines=missionModel?.missionContactLines(ctx.embassySnapshot);
    return lines?.length?lines:[ctx.embassy==='other'?ctx.customEmbassy:ctx.embassy].filter(Boolean);
  }
  const loiFields = [['name','Name - Surname'],['surname','Surname'],['givenName','Given name'],['dob','Date of Birth'],['placeOfBirth','Place of Birth'],['nationality','Nationality'],['passport','Passport No.'],['passportIssued','Issued (Passport)'],['passportExpiry','Expiry'],['seamanBook','Seamans book'],['seamanBookIssued','Issued (Seamans book)']];
  let permitModel;
  function permitPaperTables(ctx) {
    return permitModel.visiblePermitTables(ctx.permitDraft).map(table=>`<section class="hfd-permit-table-block"><h3>${escape(table.title)}</h3><table><thead><tr>${table.headers.map(h=>'<th>'+escape(h)+'</th>').join('')}</tr></thead><tbody>${table.rows.map(r=>'<tr>'+r.cells.map((c,i)=>'<td'+(table.fields[i]==='name'?' class="hfd-permit-name"':'')+'>'+escape(c||'\u00a0')+'</td>').join('')+'</tr>').join('')}</tbody></table></section>`).join('');
  }
  function permitEditorTitle(table) {
    return table.title.trim() || permitModel.PERMIT_TABLES.find(group=>group.key===table.key)?.title || 'Boarding Officer / Driver';
  }
  function permitEditorRow(table,row,index) {
    const defaultHeaders=permitModel.PERMIT_TABLES.find(group=>group.key===table.key).headers;
    return `<fieldset class="hfd-permit-row">
      <legend>แถว ${index+1}</legend>
      <div class="hfd-permit-row-fields">${row.cells.map((value,column)=>{
        const isName=table.fields[column]==='name';
        const id=`permit-${table.key}-${row.id}-${column}`;
        return `<div class="hfd-permit-field ${isName?'hfd-name-cell':''}">
          <label for="${id}" data-permit-column-label="${column}">${escape(table.headers[column] || defaultHeaders[column])}</label>
          <input id="${id}" data-permit-cell="${table.key}" data-row="${row.id}" data-col="${column}" maxlength="300" value="${escape(value)}"
            ${isName?`data-permit-name="${table.key}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="names-${row.id}" autocomplete="off" placeholder="ค้นหาหรือพิมพ์ชื่อ"`:''}>
          ${isName?`<div class="hfd-name-options" role="listbox" id="names-${row.id}" hidden></div>`:''}
        </div>`;
      }).join('')}</div>
      <button type="button" class="hfo-btn danger" data-permit-remove="${table.key}" data-row="${row.id}" aria-label="ลบแถว ${index+1}">ลบแถว</button>
    </fieldset>`;
  }
  function permitEditor(table,columnsOpen=false) {
    return `<section class="hfd-permit-editor-table" data-permit-table="${table.key}" aria-labelledby="hfdPermitGroupTitle">
      <header class="hfd-permit-group-header">
        <div><h3 id="hfdPermitGroupTitle">${escape(permitEditorTitle(table))}</h3><span class="hfd-permit-row-count">${table.rows.length} แถว</span></div>
        <button type="button" class="hfo-btn hfd-permit-add" data-permit-add="${table.key}">+ เพิ่มแถว</button>
      </header>
      <div class="hfd-permit-group-body">
          <details class="hfd-permit-column-settings" ${columnsOpen?'open':''}>
            <summary>แก้ชื่อและหัวคอลัมน์</summary>
            <div class="hfd-permit-column-fields">
              <label>ชื่อหัวข้อของตาราง<input data-permit-title="${table.key}" maxlength="120" value="${escape(table.title)}"></label>
              ${table.headers.map((value,column)=>`<label>คอลัมน์ ${column+1}<input data-permit-header="${table.key}" data-col="${column}" maxlength="80" value="${escape(value)}"></label>`).join('')}
            </div>
          </details>
        ${table.rows.map((row,index)=>permitEditorRow(table,row,index)).join('') || '<p class="hfd-permit-empty">ยังไม่มีแถว</p>'}
      </div>
    </section>`;
  }
  function permittedEditorTables(preview,ctx) {
    return ctx.permitDraft.tables.filter(table=>['on','off'].includes(table.key)?preview.scope?.crewView:preview.scope?.visitorView);
  }
  function repaintPermitEditor(host,table){
    const panel=host.querySelector('#hfdPermitEditors');
    const columnsOpen=Boolean(panel.querySelector(`[data-permit-table="${table.key}"] .hfd-permit-column-settings[open]`));
    panel.innerHTML=permitEditor(table,columnsOpen);
    for(const button of host.querySelectorAll('[data-permit-group]')){
      const active=button.dataset.permitGroup===table.key;
      button.setAttribute('aria-pressed',String(active));
      if(active)button.querySelector('.hfd-permit-count').textContent=table.rows.length;
    }
    setDocumentEditability(host);
  }
  function nameSuggestions(host,input,preview,ctx){
    const table=ctx.permitDraft.tables.find(t=>t.key===input.dataset.permitName),list=host.querySelector('#'+input.getAttribute('aria-controls'));
    const choices=permitModel.personChoices(table,preview.people,input.value);list.innerHTML=choices.map((p,i)=>`<button type="button" role="option" id="${list.id}-${i}" data-permit-choice="${escape(p.id)}" data-table="${table.key}" data-row="${input.dataset.row}">${escape(p.label)}</button>`).join('');
    list.hidden=!choices.length;input.setAttribute('aria-expanded',String(choices.length>0));input.dataset.choiceIndex='-1';input.removeAttribute('aria-activedescendant');
  }
  function closePermitNames(host,input){
    host.querySelector('#'+input.getAttribute('aria-controls')).hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function setDocumentEditability(host){
    if(!host._hfdCanEdit)return;
    for(const el of host.querySelectorAll('[data-permit-cell],[data-permit-title],[data-permit-header],[data-permit-add],[data-permit-remove],[data-permit-choice]')){
      const key=el.dataset.permitCell||el.dataset.permitTitle||el.dataset.permitHeader||el.dataset.permitAdd||el.dataset.permitRemove||el.dataset.table;el.disabled=!host._hfdCanEdit[['on','off'].includes(key)?'crew':'visitor'];
    }
    for(const el of host.querySelectorAll('[data-oktb-person],[data-select-crew],[data-flight-group],#hfdLoiPerson,[data-loi-field]'))el.disabled=!host._hfdCanEdit.crew;
    for(const el of host.querySelectorAll('[data-mission-field],[data-fill-mission]'))el.disabled=!host._hfdCanEdit.common;
    for(const id of ['hfdIssueDate','hfdArrivalInput','hfdPermitDate','hfdPermitSubject','hfdEmbassy','hfdCustomEmbassy','hfdLoiTitle']){const el=host.querySelector('#'+id);if(el)el.disabled=!host._hfdCanEdit.common;}
  }
  function refreshPermit(host,ctx){
    host.querySelector('#hfdPermitTables').innerHTML=permitPaperTables(ctx);
    host.querySelector('#hfdPermitSubjectOut').textContent=ctx.permitDraft.subject;
  }
  function permitPreview(preview,ctx,profile) {
    ctx.issueDate ??= localDate();ctx.permitDate ??= dateOnly(preview.job.eta);
    const scope=JSON.stringify(preview.scope);
    if(ctx.permitScope!==scope){ctx.permitDraft=permitModel.applyPermitDefaults(permitModel.newPermitDraft(),preview.scope?.visitorView?ctx.permitDefaults?.defaults:null);ctx.permitScope=scope;}
    ctx.permitDraft=permitModel.revalidateDraft(ctx.permitDraft||permitModel.newPermitDraft(),preview.people);
    permitModel.normalizePermitHeaders(ctx.permitDraft);
    const tables=permittedEditorTables(preview,ctx);
    const activeTable=tables.find(table=>table.key===ctx.activePermitTable)||tables[0];
    ctx.activePermitTable=activeTable?.key;
    const saved=profile.values,disabled=profile.canSave?'':'disabled';
    const form = `<p class="hfd-notice">ร่างทดลอง · ใช้รายชื่อสมมติที่ได้รับสิทธิ์ดู · การแก้ตารางไม่เปลี่ยน Crew members หรือ Job</p>
      <details class="hfd-oktb-settings hfd-permit-settings"><summary>Document details</summary><div class="hfd-oktb-editor hfd-permit-editor">
        <label class="hfd-permit-subject">Subject<input id="hfdPermitSubject" maxlength="500" value="${escape(ctx.permitDraft.subject)}"></label>
        <label>Vessel · มาจาก Job<input readonly value="${escape(preview.job.vessel)}"></label>
        <label>at · Port / Terminal จาก Job<input readonly value="${escape(permitModel.permitLocation(preview.job))}"></label>
        <label>Date · วันที่ออกเอกสาร<input id="hfdIssueDate" type="date" value="${escape(ctx.issueDate)}"></label>
        <label>on · วันที่เข้าดำเนินการ<input id="hfdPermitDate" type="date" value="${escape(ctx.permitDate)}"></label>
        <label>Contact person<input id="hfdContact" maxlength="200" value="${escape(saved.contact||'')}" ${disabled}></label>
        <label>เบอร์โทร<input id="hfdPhone" maxlength="200" value="${escape(saved.phone||'')}" ${disabled}></label>
        <label>ชื่อผู้ลงนาม<input id="hfdSigner" maxlength="200" value="${escape(saved.signer||'')}" ${disabled}></label>
        <label>ภาพลายเซ็นสำหรับตรวจร่าง<input id="hfdSignature" type="file" accept="image/png,image/jpeg" ${disabled}>${profile.canSave?'<button type="button" class="hfo-btn" data-clear-signature>ลบลายเซ็นที่จำไว้</button>':''}</label>
      </div></details><p id="hfdSaveStatus" role="status">ข้อมูลผู้ติดต่อใช้ค่าที่จำไว้ตามบัญชี</p>
      <details class="hfd-oktb-settings hfd-permit-people" ${ctx.permitPeopleOpen!==false?'open':''}>
        <summary class="hfd-permit-disclosure"><span>People and tables</span><span class="hfd-permit-count">${tables.length} กลุ่ม</span></summary>
        ${activeTable?`<div class="hfd-permit-workbench">
          <div class="hfd-permit-group-list" role="group" aria-label="เลือกกลุ่มข้อมูล">
            ${tables.map(table=>`<button type="button" data-permit-group="${table.key}" aria-controls="hfdPermitEditors" aria-pressed="${table===activeTable}">
              <span class="hfd-permit-group-title">${escape(permitEditorTitle(table))}</span><span class="hfd-permit-count">${table.rows.length}</span>
            </button>`).join('')}
          </div>
          <div id="hfdPermitEditors">${permitEditor(activeTable)}</div>
        </div>`:'<p class="hfd-permit-empty">ไม่มีตารางที่เปิดดูได้</p>'}
      </details>
      <p class="hfd-warning">ร่างยังไม่อนุมัติ ห้ามใช้ยื่นจริง · หัวข้อและแถวที่แก้ใช้ในร่างนี้ ไม่บันทึกข้อมูลบุคคลกลับ Job</p>`;
    const paper = `<article class="hfd-oktb-page hfd-permit-page" aria-label="Terminal Permit draft">
        <div class="hfd-loi-letterhead"><div class="hfd-oktb-logo" role="img" aria-label="GAC"></div><div><b>บริษัท กัลฟ เอเจนซี่ คัมปะนี (ประเทศไทย) จำกัด</b><p>GULF AGENCY COMPANY (THAILAND) LTD.</p><p>26/30-31 9th Floor, Orakarn Building, Soi Chidlom, Ploenchit Road, Lumpinee, Pathumwan, Bangkok 10330</p><p>Tel +66-2-650 7400 &nbsp; Fax +66-2-650 7401 &nbsp; E-mail shipping.thailand@gac.com</p></div></div>
        <p class="hfd-permit-issued"><span id="hfdIssuedDate">${displayDate(ctx.issueDate)}</span></p>
        <div data-permit-letter-body>
        <p class="hfd-permit-subject-line">Subject: <span id="hfdPermitSubjectOut">${escape(ctx.permitDraft.subject)}</span></p><p class="hfd-permit-salutation">Dear Marine Operation Division</p>
        <p class="hfd-permit-intro">Gulf Agency Company (Thailand) LTD. has been appointed of the subject vessel "${escape(preview.job.vessel||'[Vessel not set in Job]')}"</p>
        <p>at ${escape(permitModel.permitLocation(preview.job))} on <span id="hfdPermitDateOut">${displayDate(ctx.permitDate)}</span> during her operations</p>
        <div id="hfdPermitTables">${permitPaperTables(ctx)}</div>
        <p class="hfd-permit-closing">We would be grateful to terminal approve permission.</p>
        </div>
        <div class="hfd-permit-signoff"><p>Thank you &amp; Best regards,</p><div class="hfd-oktb-signature"><img id="hfdSignatureOut" alt="Draft signature preview" ${saved.signature?`src="${escape(saved.signature)}"`:'hidden'}><span id="hfdSignaturePlaceholder" ${saved.signature?'hidden':''}>Signature pending owner approval</span></div><p>(<span id="hfdSignerOut">${escape(saved.signer||'[signatory not set]')}</span>)<br>Operations Coordinator, Shipping Services<br>Mobile: <span id="hfdPhoneOut">${escape(saved.phone||'[phone not set]')}</span><br>As Agents Only</p></div>
        <div class="hfd-oktb-watermark">SAMPLE · NOT APPROVED</div>
      </article>`;
    return documentWorkspace('permit', form, paper);
  }
  function loiPerson(preview,ctx) {
    const person=preview.people.find(person=>person.id===ctx.loiPersonId);
    return person?{...person,...ctx.loiDetails?.[person.id]}:null;
  }
  function loiPreview(preview,ctx,profile) {
    ctx.issueDate ??= localDate();
    if(!Object.hasOwn(ctx,'loiPersonId'))ctx.loiPersonId=preview.people.find(person=>person.category==='On-signers')?.id||preview.people[0]?.id||'';
    if(ctx.loiPersonId&&!preview.people.some(person=>person.id===ctx.loiPersonId))ctx.loiPersonId='';
    ctx.loiDetails ||= {};
    const person=loiPerson(preview,ctx),saved=profile.values,disabled=profile.canSave?'':'disabled';
    // Reuse only the logo markup; the LOI letterhead follows the uploaded template.
    const logo='<div class="hfd-oktb-logo" role="img" aria-label="GAC"></div>';
    const value=key=>escape(person?.[key]||'[not set]');
    const form = `<p class="hfd-notice">${escape(preview.notice)}</p>
      <div class="hfd-oktb-editor hfd-loi-editor"><div class="hfd-loi-recipient-fields">
        <label>To · สถานทูตไทย<select id="hfdEmbassy"><option value="">เลือกสถานทูต</option>${embassies.map(item=>`<option value="${escape(item.id)}" ${ctx.embassy===item.id?'selected':''}>${escape(item.name)}${item.status==='incomplete'?' · ข้อมูลติดต่อยังไม่ครบ':''}</option>`).join('')}<option value="other" ${ctx.embassy==='other'?'selected':''}>สถานทูตอื่น · ระบุชื่อ</option></select></label>
        <label id="hfdCustomEmbassyLabel" ${ctx.embassy==='other'?'':'hidden'}>ชื่อสถานทูตและเมือง/ประเทศ<input id="hfdCustomEmbassy" maxlength="200" value="${escape(ctx.customEmbassy||'')}"></label>
        <label>ลูกเรือสำหรับ LOI · หนึ่งคนต่อฉบับ<select id="hfdLoiPerson"><option value="">เลือกลูกเรือ</option>${preview.people.map(p=>`<option value="${escape(p.id)}" ${p.id===ctx.loiPersonId?'selected':''}>${escape(p.name)} · ${escape(p.category)}</option>`).join('')}</select></label>
      </div><section class="hfd-mission-summary" id="hfdMissionSummary" aria-label="รายละเอียดสถานทูต">${missionSummary(ctx)}</section></div>
      <details class="hfd-oktb-settings hfd-loi-settings"><summary>Document details</summary><div class="hfd-oktb-editor hfd-loi-editor">
        ${missionFields.map(([key,label])=>`<label>${label}<input data-mission-field="${key}" maxlength="1000" value="${escape(missionFieldValue(ctx.embassySnapshot,key))}"></label>`).join('')}
        <label>Date · วันที่ออกเอกสาร<input id="hfdIssueDate" type="date" value="${ctx.issueDate}"></label>
        <label>Contact person<input id="hfdContact" maxlength="200" value="${escape(saved.contact||'')}" ${disabled}></label>
        <label>เบอร์โทร<input id="hfdPhone" maxlength="200" value="${escape(saved.phone||'')}" ${disabled}></label>
        <label>ชื่อผู้ลงนาม<input id="hfdSigner" maxlength="200" value="${escape(saved.signer||'')}" ${disabled}></label>
        <label>ตำแหน่งผู้ลงนาม<input id="hfdLoiTitle" maxlength="200" value="${escape(ctx.loiTitle||'Operations Coordinator, Shipping Services')}"></label>
        <label>ภาพลายเซ็นสำหรับตรวจร่าง<input id="hfdSignature" type="file" accept="image/png,image/jpeg" ${disabled}>${profile.canSave?'<button type="button" class="hfo-btn" data-clear-signature>ลบลายเซ็นที่จำไว้</button>':''}</label>
      </div></details>
      <details class="hfd-oktb-settings" data-loi-personal ${ctx.loiPersonalOpen?'open':''}><summary>ตรวจ Personal Detail · ${escape(person?.name||'ยังไม่ได้เลือก')}</summary>
        <p>กรอก Surname และ Given name ให้ตรงหนังสือเดินทาง ไม่แยกชื่ออัตโนมัติ · ช่องเพิ่มเติมใช้ในร่างนี้ ไม่แก้ Crew members</p>
        <div class="hfd-oktb-editor">${loiFields.map(([key,label])=>`<label>${label}<input data-loi-field="${key}" maxlength="200" value="${escape(person?.[key]||'')}" ${person?'':'disabled'}></label>`).join('')}</div>
      </details>
      <p id="hfdSaveStatus" class="hfd-save-status" role="status">${profile.canSave?'ข้อมูลผู้ติดต่อและลายเซ็นจะจำไว้ในบัญชีนี้':'ดูร่างเท่านั้น · ไม่มีสิทธิ์แก้ค่าเริ่มต้น'}</p>
      <p class="hfd-notice">ข้อความรับผิดชอบตามต้นแบบ LOI ต้องให้เจ้าของตรวจและอนุมัติ · ห้ามใช้ร่างยื่นจริง</p>`;
    const paper = `<article class="hfd-oktb-page hfd-loi-page" aria-label="Invitation letter">
        <div class="hfd-loi-letterhead">${logo}<div><b>บริษัท กัลฟ เอเจนซี่ คัมปะนี (ประเทศไทย) จำกัด</b><p>GULF AGENCY COMPANY (THAILAND) LTD.</p><p>26/30-31 9th Floor, Orakarn Building, Soi Chidlom, Ploenchit Road, Lumpinee, Pathumwan, Bangkok 10330</p><p>Tel +66-2-650 7400 &nbsp; Fax +66-2-650 7401 &nbsp; E-mail &nbsp; shipping.thailand@gac.com</p></div></div>
        <h2 class="hfd-loi-heading">INVITATION LETTER</h2>
        <p>Date : <span id="hfdIssuedDate">${displayDate(ctx.issueDate)}</span><br>To : <span id="hfdEmbassyOut">${missionLines(ctx).map(escape).join('<br>')||'[select embassy]'}</span></p>
        <div class="hfd-loi-addressee-gap"></div>
        <p>From : Gulf Agency Company (Thailand) Ltd.</p><p>Subject : VISA Issuance</p><br>
        <p>Dear Sirs,</p><p class="hfd-loi-intro">This is to advise that the following person is arriving to Thailand for visit the vessel "${escape(preview.job.vessel||'[Vessel from Job]')}"<br>Thailand, ${escape((preview.job.port||'[Port from Job]').toUpperCase())}</p>
        <h3>Personal Detail :</h3><div class="hfd-loi-personal">${loiFields.map(([key,label])=>`<div>${label.replace(' (Passport)','').replace(' (Seamans book)','')} : <span data-loi-out="${key}">${value(key)}</span></div>`).join('')}</div>
        <p class="hfd-loi-undertaking">On arrival in Thailand, We will meet the above named and assist them in joining the vessel. We will also be responsible for the maintenance and hotel arrangement during his stays in Thailand prior join vessel and arrange for his repatriation to home town in case he is unbable to join vessel.</p>
        <p>We, Gulf Agency Company(Thailand) Ltd. Are sponsoring him at the airport<br>Expenses to be incurred during his stays in Thailand, it will be responed by our company</p>
        <div class="hfd-loi-signoff"><p>Yours Faithfully,</p><div class="hfd-oktb-signature"><img id="hfdSignatureOut" alt="Draft signature preview" ${saved.signature?`src="${escape(saved.signature)}"`:'hidden'}><span id="hfdSignaturePlaceholder" ${saved.signature?'hidden':''}>Signature pending owner approval</span></div>
        <p>(<span id="hfdSignerOut">${escape(saved.signer||'[signatory not set]')}</span>)</p><p><span id="hfdLoiTitleOut">${escape(ctx.loiTitle||'Operations Coordinator, Shipping Services')}</span><br>Mobile: <span id="hfdPhoneOut">${escape(saved.phone||'[phone not set]')}</span><br>As Agents Only, E.&amp;.O.E.</p></div>
        <div class="hfd-oktb-watermark">SAMPLE · NOT APPROVED</div>
      </article>`;
    return documentWorkspace('loi', form, paper, loiPdfHint(person, ctx.embassy && (ctx.embassy !== 'other' || ctx.customEmbassy)));
  }
  function loiPdfHint(person, embassy) {
    if (!person && !embassy) return 'Select a crew member and an embassy to enable PDF actions.';
    if (!person) return 'Select a crew member to enable PDF actions.';
    return embassy ? '' : 'Select or enter an embassy to enable PDF actions.';
  }
  function setPdfAvailability(host, type, hint) {
    host.querySelector('[data-pdf-hint]').textContent=hint;
    host.querySelectorAll(`[data-download-${type}],[data-save-${type}]`).forEach(button=>{button.disabled=Boolean(hint);});
  }
  function updateLoiEmbassy(host,ctx) {
    const custom=ctx.embassy==='other',text=ctx.embassySnapshot?.name||(custom?ctx.customEmbassy:ctx.embassy);
    host.querySelector('#hfdCustomEmbassyLabel').hidden=!custom;
    host.querySelector('#hfdEmbassyOut').innerHTML=missionLines(ctx).map(escape).join('<br>')||'[select embassy]';
    host.querySelector('#hfdMissionSummary').innerHTML=missionSummary(ctx);
    for(const input of host.querySelectorAll('[data-mission-field]'))input.value=missionFieldValue(ctx.embassySnapshot,input.dataset.missionField);
    setDocumentEditability(host);
    setPdfAvailability(host,'loi',loiPdfHint(ctx.loiPersonId,text));
  }
  function bindPdfPreview(host, signal) {
    const viewport=host.querySelector('.hfd-oktb-sheet-wrap');
    if (!viewport) return;
    const paper=viewport.querySelector('.hfd-oktb-page');
    const stage=document.createElement('div');
    stage.className='hfd-pdf-stage';
    paper.before(stage);
    stage.append(paper);

    const button=host.querySelector('[data-pdf-zoom]');
    let zoomed=false;
    function resize() {
      const width=viewport.clientWidth;
      if (!width) return;
      const paperWidth=paper.offsetWidth;
      const scale=zoomed ? Math.min(1, width*2/paperWidth) : Math.min(1, width/paperWidth);
      stage.style.setProperty('--hfd-preview-scale',scale);
      stage.style.setProperty('--hfd-preview-width',Math.floor(paperWidth*scale)+'px');
      stage.style.setProperty('--hfd-preview-height',Math.ceil(paper.offsetHeight*scale)+'px');
      button.hidden=width>=paperWidth;
    }
    button.addEventListener('click',()=>{
      zoomed=!zoomed;
      button.textContent=zoomed?'Fit to width':'Zoom in';
      resize();
      if (!zoomed) viewport.scrollLeft=0;
    },{signal});
    const observer=new ResizeObserver(resize);
    observer.observe(viewport);
    observer.observe(paper);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    resize();
  }
  function bind(host, preview, ctx, profile, options, airlineNames) {
    const get = options.localTransport?.get || window.HarborFlowDocuments.request;
    async function choosePdfDestination(suggestedName){
      host.inert=true;
      if(typeof window.showSaveFilePicker!=='function')return;
      try{
        // Open the picker during the click, before waiting for saves or rendering.
        const handle=await window.showSaveFilePicker({
          suggestedName,types:[{description:'PDF document',accept:{'application/pdf':['.pdf']}}]
        });
        return account===profile&&host.isConnected?handle:null;
      }catch(error){
        if(error.name==='AbortError')return null;
        throw error;
      }
    }
    async function downloadReady(){
      host.inert=true;
      await profile.queue;if(profile.blocked)throw Error('ค่าเริ่มต้นยังบันทึกไม่สำเร็จ กรุณาตรวจและลองใหม่');
      if(options.localTransport)return 'sample';
      const {prepareDocumentDownload}=await import('./document-downloads.mjs');
      const fresh=await prepareDocumentDownload({flush:()=>host._hfdSaver.flush(),current:()=>host._hfdSaver.snapshot(),hasPending:()=>host._hfdSaver.hasPending()||profile.pending>0,login:options.login,load:async()=>{
        const state=await get({action:'documentState',jobId:options.jobId,serviceId:options.serviceId||'',type:options.type});
        if(JSON.stringify(state.preview.scope)!==JSON.stringify(preview.scope)){clear();host.replaceChildren();throw Error('สิทธิ์ Crew/Visitor เปลี่ยน กรุณาเปิดเอกสารใหม่');}return state;
      }});
      if(account!==profile||!host.isConnected)throw Error('เอกสารถูกปิดหรือบัญชีเปลี่ยน');
      if(JSON.stringify(fresh.preview.scope)!==JSON.stringify(preview.scope)){clear();host.replaceChildren();throw Error('สิทธิ์ Crew/Visitor เปลี่ยน กรุณาเปิดเอกสารใหม่');}
      return 'final';
    }
    if(host._hfdBindings){host._hfdBindings.abort();activeBindings.delete(host._hfdBindings);}
    const controller=new AbortController();host._hfdBindings=controller;activeBindings.add(controller);
    bindPdfPreview(host,controller.signal);
    host.querySelector('.hfd-permit-people')?.addEventListener('toggle',event=>{ctx.permitPeopleOpen=event.target.open;},{signal:controller.signal});
    host.addEventListener('focusin',event=>{if(event.target.dataset.permitName&&!event.target.disabled)nameSuggestions(host,event.target,preview,ctx);},{signal:controller.signal});
    host.addEventListener('focusout',event=>{
      const input=event.target;
      if(!input.dataset.permitName||input.closest('.hfd-name-cell').contains(event.relatedTarget))return;
      closePermitNames(host,input);
    },{signal:controller.signal});
    host.addEventListener('pointerdown',event=>{if(event.target.closest('[data-permit-choice]'))event.preventDefault();},{signal:controller.signal});
    host.addEventListener('keydown',event=>{
      const input=event.target;if(!input.dataset.permitName)return;const list=host.querySelector('#'+input.getAttribute('aria-controls'));
      if(event.key==='Escape'){closePermitNames(host,input);return;}
      if(list.hidden){
        if(!['ArrowDown','ArrowUp'].includes(event.key))return;
        nameSuggestions(host,input,preview,ctx);
      }
      const choices=[...list.querySelectorAll('button')];if(!choices.length)return;
      let index=Number(input.dataset.choiceIndex??-1);
      if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();index=(index+(event.key==='ArrowDown'?1:-1)+choices.length)%choices.length;input.dataset.choiceIndex=String(index);choices.forEach((b,i)=>b.setAttribute('aria-selected',String(i===index)));input.setAttribute('aria-activedescendant',choices[index].id);}
      if(event.key==='Enter'&&index>=0){event.preventDefault();choices[index].click();}
    },{signal:controller.signal});
    host.addEventListener('input', event => {
      const target = event.target;
      if(options.type==='permit'){
        if(target.id==='hfdPermitSubject'){ctx.permitDraft.subject=target.value;refreshPermit(host,ctx);}
        if(target.id==='hfdPermitDate'){ctx.permitDate=target.value;host.querySelector('#hfdPermitDateOut').textContent=displayDate(target.value);host._hfdPermitMail?.refresh();}
        const key=target.dataset.permitTitle||target.dataset.permitHeader||target.dataset.permitCell;
        if(key){const table=ctx.permitDraft.tables.find(t=>t.key===key);
          if(target.dataset.permitTitle){
            table.title=target.value;
            const title=permitEditorTitle(table);
            host.querySelector('#hfdPermitGroupTitle').textContent=title;
            host.querySelector(`[data-permit-group="${key}"] .hfd-permit-group-title`).textContent=title;
          }else if(target.dataset.permitHeader){
            const column=Number(target.dataset.col);
            table.headers[column]=target.value;
            const label=target.value || permitModel.PERMIT_TABLES.find(group=>group.key===key).headers[column];
            for(const item of target.closest('[data-permit-table]').querySelectorAll(`[data-permit-column-label="${column}"]`))item.textContent=label;
          }
          else table.rows.find(r=>r.id===target.dataset.row).cells[Number(target.dataset.col)]=target.value;
          if(target.dataset.permitName){permitModel.setManualName(table,table.rows.find(r=>r.id===target.dataset.row),target.value);nameSuggestions(host,target,preview,ctx);}
          refreshPermit(host,ctx);
        }
      }
      const fields = { hfdAirline:'hfdAirlineOut', hfdContact:'hfdContactOut', hfdPhone:'hfdPhoneOut', hfdSigner:'hfdSignerOut' };
      const output = host.querySelector('#' + fields[target.id]);
      if (output) output.textContent = target.value || '[not set]';
      if (target.id === 'hfdAirline') ctx.airline = target.value;
      if (target.id === 'hfdCustomEmbassy') { ctx.customEmbassy=target.value.trim(); updateLoiEmbassy(host,ctx); }
      if(target.dataset.missionField){
        const key=target.dataset.missionField;
        ctx.embassySnapshot ||= {id:ctx.embassy||'other',kind:'embassy',name:ctx.customEmbassy||'',address:'',phone:'',fax:'',emails:{general:[],visa:[]},sourceUrl:'',verifiedAt:'',status:'incomplete'};
        if(['general','visa'].includes(key))ctx.embassySnapshot.emails[key]=target.value.split('/').map(v=>v.trim()).filter(Boolean);else ctx.embassySnapshot[key]=target.value;
        ctx.embassySnapshot.status='incomplete';updateLoiEmbassy(host,ctx);
      }
      if (target.id === 'hfdLoiTitle') { ctx.loiTitle=target.value;host.querySelector('#hfdLoiTitleOut').textContent=target.value||'[not set]'; }
      if (target.dataset.loiField) {
        ctx.loiDetails[ctx.loiPersonId] ||= {};
        ctx.loiDetails[ctx.loiPersonId][target.dataset.loiField]=target.value;
        host.querySelector('[data-loi-out="'+target.dataset.loiField+'"]').textContent=target.value||'[not set]';
      }
      if (target.id === 'hfdIssueDate') { ctx.issueDate = target.value; host.querySelector('#hfdIssuedDate').textContent = displayDate(target.value); }
      if (target.id === 'hfdArrivalInput') { ctx.arrivalDate = target.value; for (const id of ['hfdArrivalDate','hfdEmbarkDate']) host.querySelector('#' + id).textContent = displayDate(target.value); }
      queueDocument(host,ctx,options);
    },{signal:controller.signal});
    host.addEventListener('change', async event => {
      const target = event.target;
      if (target.id === 'hfdEmbassy') {ctx.embassy=target.value;ctx.embassySnapshot=missionModel?.selectedMission(ctx.embassy,null,embassies)||null;updateLoiEmbassy(host,ctx);}
      if (target.id === 'hfdLoiPerson') {host.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);ctx.loiPersonId=target.value;ctx.loiPersonalOpen=true;queueDocument(host,ctx,options);try{await host._hfdSaver?.flush();await mount(host,options);}catch(e){message(host,e.message,true);}return;}
      if (keys[target.id]) remember(host, profile, { [keys[target.id]]:target.value });
      if (target.dataset.oktbPerson) {
        if (target.checked) ctx.selected.add(target.dataset.oktbPerson); else ctx.selected.delete(target.dataset.oktbPerson);
        updateSelected(host, preview, ctx, airlineNames);
      }
      queueDocument(host,ctx,options);
      if (target.id === 'hfdSignature' && profile.canSave) {
        const file = target.files?.[0];
        if (!file) return;
        const gen = generation;
        try {
          const signature = await readSignature(file);
          if (gen !== generation || !host.isConnected || account !== profile) return;
          showSignature(host, signature);
          remember(host, profile, { signature });
        } catch(error) { message(host, error.message, true); }
      }
    },{signal:controller.signal});
    host.addEventListener('click', async event => {
      const target = event.target.closest('button');
      if (!target) return;
      if(target.dataset.permitGroup){
        const table=permittedEditorTables(preview,ctx).find(table=>table.key===target.dataset.permitGroup);
        if(table&&ctx.activePermitTable!==table.key){
          ctx.activePermitTable=table.key;
          repaintPermitEditor(host,table);
        }
        return;
      }
      if(target.hasAttribute('data-fill-mission')){
        if(!host._hfdCanEdit?.common)return;
        const latest=missionModel.selectedMission(ctx.embassy,null,embassies);
        ctx.embassySnapshot=missionModel.fillMissingMissionContacts(ctx.embassySnapshot,latest);
        updateLoiEmbassy(host,ctx);
        queueDocument(host,ctx,options);
        return;
      }
      if(target.dataset.permitChoice){
        const table=ctx.permitDraft.tables.find(t=>t.key===target.dataset.table),r=table.rows.find(r=>r.id===target.dataset.row),person=permitModel.tablePeople(table,preview.people).find(p=>p.id===target.dataset.permitChoice);
        permitModel.choosePerson(table,r,person);repaintPermitEditor(host,table);refreshPermit(host,ctx);queueDocument(host,ctx,options);
        const input=host.querySelector(`[data-permit-name="${table.key}"][data-row="${r.id}"]`);
        if(input){input.focus();closePermitNames(host,input);}
        return;
      }
      if(target.dataset.permitAdd||target.dataset.permitRemove){
        const table=ctx.permitDraft.tables.find(t=>t.key===(target.dataset.permitAdd||target.dataset.permitRemove));
        let addedRow;
        if(target.dataset.permitAdd){if(table.rows.length>=100){message(host,'จำกัด 100 แถวต่อกลุ่มในช่วงทดลอง',true);return;}addedRow=permitModel.blankRow(table,table.rows.length);table.rows.push(addedRow);}
        else table.rows=table.rows.filter(r=>r.id!==target.dataset.row);
        repaintPermitEditor(host,table);refreshPermit(host,ctx);queueDocument(host,ctx,options);
        const group=host.querySelector(`[data-permit-table="${table.key}"]`);
        const field=addedRow && (group.querySelector(`[data-permit-name][data-row="${addedRow.id}"]`) || group.querySelector(`[data-permit-cell][data-row="${addedRow.id}"]`));
        (field||group.querySelector('[data-permit-add]')).focus();
        return;
      }
      if(target.hasAttribute('data-download-permit')||target.hasAttribute('data-save-permit')||target.hasAttribute('data-compose-permit')){
        const composing=target.hasAttribute('data-compose-permit');let outlook=null,url='',includeBody=true;
        try{
          if(composing){
            if(!host._hfdPermitMail)throw Error('Email editor is not ready.');
            url=host._hfdPermitMail.composeUrl({includeBody:false});
            try{url=host._hfdPermitMail.composeUrl();}
            catch(error){
              if(!(error instanceof RangeError))throw error;
              if(!window.confirm('The Body is too long for the Outlook link. Open Outlook with To, CC and Subject so you can paste the Body manually?'))return;
              includeBody=false;
            }
            outlook=window.open('about:blank','_blank');if(!outlook)throw Error('Allow pop-ups to open Outlook.');outlook.opener=null;
          }
          const pdf=window.HarborFlowOktbPdf;
          const fileHandle=target.hasAttribute('data-save-permit')?await choosePdfDestination(pdf.permitFileName(preview.job.vessel)):undefined;
          if(fileHandle===null)return;
          const outputMode=await downloadReady();
          const fresh=await get({action:'preview',jobId:options.jobId,serviceId:options.serviceId,type:'permit'});
          if(account!==profile||fresh.login!==options.login)throw Error('บัญชีเปลี่ยน กรุณาเปิดเอกสารใหม่');
          if(JSON.stringify(fresh.preview.scope)!==JSON.stringify(preview.scope)){
            clear();host.replaceChildren();throw Error('สิทธิ์ Crew/Visitor เปลี่ยน กรุณาเปิดเอกสารใหม่');
          }
          if(JSON.stringify(fresh.preview.job)!==JSON.stringify(preview.job)||JSON.stringify(fresh.preview.people)!==JSON.stringify(preview.people))throw Error('ข้อมูล Job หรือรายชื่อเปลี่ยน กรุณาเปิดแท็บใหม่และตรวจตารางก่อนดาวน์โหลด');
          if(preview.scope?.visitorView){const current=await get({action:'permitDefaults'});if(current.login!==options.login||current.version!==ctx.permitDefaults.version)throw Error('ค่าเริ่มต้นเปลี่ยน กรุณาเปิดเอกสารใหม่และตรวจร่างก่อนดาวน์โหลด');}
          await pdf.downloadPermit({outputMode,preview,ctx,profile:profile.values,logo:host.querySelector('.hfd-oktb-logo'),page:host.querySelector('.hfd-oktb-page'),fileHandle});
          message(host,fileHandle?'บันทึก PDF ลงในเครื่องแล้ว':'ดาวน์โหลด PDF แล้ว');
          if(outlook){outlook.location.href=url;host._hfdPermitMail.status(includeBody?'PDF downloaded. Review the Body in Outlook, paste the table and attach the PDF.':'PDF downloaded. Copy the Body and table into Outlook, then attach the PDF.');}
        }catch(error){if(outlook)outlook.close();if([401,403].includes(error.status)){clear();host.innerHTML='<p role="alert">สิทธิ์ถูกถอน กรุณาลงชื่อเข้าใช้และตรวจสิทธิ์อีกครั้ง</p>';}else if(host._hfdPermitMail&&composing)host._hfdPermitMail.status(error.message||'Could not prepare PDF.',true);else if(host.querySelector('#hfdSaveStatus'))message(host,error.message||'สร้าง PDF ไม่สำเร็จ',true);else host.textContent=error.message;}finally{host.inert=false;}
        return;
      }
      if (target.dataset.selectCrew) {
        ctx.selected = target.dataset.selectCrew === 'all' ? new Set(preview.people.map(person => person.id)) : new Set();
        updateSelected(host, preview, ctx, airlineNames);
        queueDocument(host,ctx,options);
      }
      if (target.hasAttribute('data-flight-group')) {
        const group = groups(preview.people)[Number(target.dataset.flightGroup)];
        ctx.selected = new Set(group.ids);
        updateSelected(host, preview, ctx, airlineNames);
        queueDocument(host,ctx,options);
      }
      if (target.hasAttribute('data-clear-signature') && profile.canSave) { showSignature(host, ''); remember(host, profile, {signature:''}); }
      if (target.hasAttribute('data-download-oktb') || target.hasAttribute('data-save-oktb')) {
        const selected=preview.people.filter(person=>ctx.selected.has(person.id));
        if(!selected.length)return;
        try {
          const pdf=window.HarborFlowOktbPdf;
          const fileHandle=target.hasAttribute('data-save-oktb')?await choosePdfDestination(pdf.fileName(selected,preview.job.vessel)):undefined;
          if(fileHandle===null||account!==profile||!host.isConnected)return;
          const outputMode=await downloadReady();
          await pdf.download({outputMode,preview,people:selected,ctx,profile:profile.values,logo:host.querySelector('.hfd-oktb-logo'),page:host.querySelector('.hfd-oktb-page'),fileHandle});
          message(host,fileHandle?'บันทึก PDF ลงในเครื่องแล้ว':'ดาวน์โหลด PDF แล้ว');
        }
        catch(error){if([401,403].includes(error.status)){clear();host.innerHTML='<p role="alert">สิทธิ์ถูกถอน กรุณาตรวจสิทธิ์อีกครั้ง</p>';}else message(host,error.message||'สร้าง PDF ไม่สำเร็จ',true);}finally{host.inert=false;}
      }
      if (target.hasAttribute('data-download-loi')||target.hasAttribute('data-save-loi')) {
        const person=loiPerson(preview,ctx),embassy=ctx.embassySnapshot?.name||(ctx.embassy==='other'?ctx.customEmbassy:ctx.embassy);
        if(!person||!embassy)return;
        try {
          const pdf=window.HarborFlowOktbPdf;
          const fileHandle=target.hasAttribute('data-save-loi')?await choosePdfDestination(pdf.loiFileName(person,preview.job.vessel)):undefined;
          if(fileHandle===null)return;
          const outputMode=await downloadReady();
          const fresh=await get({action:'preview',jobId:options.jobId,serviceId:options.serviceId,type:'loi'});
          if(account!==profile||fresh.login!==options.login)throw Error('บัญชีเปลี่ยน กรุณาเปิดเอกสารใหม่');
          const original=preview.people.find(p=>p.id===ctx.loiPersonId),current=fresh.preview.people.find(p=>p.id===ctx.loiPersonId);
          if(!current||JSON.stringify(current)!==JSON.stringify(original)||JSON.stringify(fresh.preview.job)!==JSON.stringify(preview.job))throw Error('ข้อมูล Job หรือลูกเรือเปลี่ยน กรุณาเปิดแท็บใหม่และตรวจร่างก่อนดาวน์โหลด');
          await pdf.downloadLoi({outputMode,preview,person,ctx:{...ctx,embassy,missionContactLines:missionLines(ctx)},profile:profile.values,logo:host.querySelector('.hfd-oktb-logo'),page:host.querySelector('.hfd-oktb-page'),fileHandle});
          message(host,fileHandle?'บันทึก PDF ลงในเครื่องแล้ว':'ดาวน์โหลด PDF แล้ว');
        }
        catch(error){
          if([401,403].includes(error.status)){clear();host.innerHTML='<p role="alert">สิทธิ์ Crew ถูกถอน กรุณาลงชื่อเข้าใช้และตรวจสิทธิ์อีกครั้ง</p>';}
          else message(host,error.message||'สร้าง PDF ไม่สำเร็จ',true);
        }finally{host.inert=false;}
      }
      if (target.hasAttribute('data-document-retry')) mount(host, options);
    },{signal:controller.signal});
  }
  async function mount(host, options) {
    if (!host) return;
    if(host._hfdSaver){try{await host._hfdSaver.flush();}catch(e){message(host,e.message,true);return;}activeSavers.delete(host._hfdSaver);host._hfdSaver.dispose();host._hfdSaver=null;}
    const gen = generation;
    const profile = accountState(options.login);
    profile.localOnly = Boolean(options.localTransport);
    const get = options.localTransport?.get || window.HarborFlowDocuments.request;
    const key = [options.login, options.jobId, options.serviceId, options.type].join(':');
    if (!contexts.has(key)) contexts.set(key, {});
    const ctx = contexts.get(key);
    if (options.initialDraft && !ctx.restored) {
      Object.assign(ctx, structuredClone(options.initialDraft));
      if (Array.isArray(ctx.selected)) ctx.selected = new Set(ctx.selected);
      ctx.restored = true;
    }
    host.innerHTML = '<p role="status">กำลังโหลด ' + escape(labels[options.type]) + '…</p>';
    try {
      // Finish this account's pending saves before reloading its defaults.
      await profile.queue;
      const [data, prefs, airlineNames] = await Promise.all([
        get({action:options.localTransport?'preview':'documentState', jobId:options.jobId, serviceId:options.serviceId||'', type:options.type}),
        ['oktb','loi','permit'].includes(options.type) ? get({action:'preferences'}).catch(error=>{if(options.type==='permit' && error.status===403)return {login:options.login,preferences:{},canSave:false};throw error;}) : Promise.resolve(null),
        options.type === 'oktb' && !options.localTransport ? loadAirlineNames() : Promise.resolve(new Map())
      ]);
      if (gen !== generation || !host.isConnected || account !== profile) return;
      if (data.login !== options.login || (prefs && prefs.login !== options.login)) throw Error('บัญชีเปลี่ยน กรุณาเปิดเอกสารใหม่');
      if (prefs) {
        profile.values = { ...prefs.preferences }; profile.saved = { ...prefs.preferences };
        profile.canSave = prefs.canSave; profile.loaded = true; profile.blocked = false;
        const available = new Set(data.preview.people.map(person => person.id));
        ctx.selected = ctx.selected ? new Set([...ctx.selected].filter(id => available.has(id))) : new Set(data.preview.people.filter(person => person.category === 'On-signers').map(person => person.id));
      }
      if(options.type==='permit')permitModel=await import('./permit-draft.mjs');
      if(options.type==='permit'&&data.preview.scope?.visitorView){
        const defaults=await get({action:'permitDefaults'});
        if(defaults.login!==options.login)throw Error('บัญชีเปลี่ยน กรุณาเปิดเอกสารใหม่');
        ctx.permitDefaults=defaults;
      }
      if(gen!==generation||!host.isConnected||account!==profile)return;
      if(options.type==='loi'&&!options.localTransport){
        missionModel=await import('./lib/thai-missions.mjs');
        const response=await fetch('/data/thai-missions.json',{cache:'no-store'});
        if(!response.ok)throw Error('โหลดรายชื่อสถานทูตไม่สำเร็จ');
        embassies=missionModel.validateMissionDirectory(await response.json());
      }
      if(!options.localTransport){
        const modules=await Promise.all([import('./document-autosave.mjs'),import('./document-form-state.mjs')]);formState=modules[1];
        if(gen!==generation||!host.isConnected||account!==profile)return;
        if(options.type==='permit'){
          ctx.permitDraft=permitModel.applyPermitDefaults(permitModel.newPermitDraft(),data.preview.scope?.visitorView?ctx.permitDefaults?.defaults:null);
          ctx.permitScope=JSON.stringify(data.preview.scope);
        }
        formState.applyDocumentSections(ctx,options.type,data.sections);host._hfdCanEdit=data.canEdit;
        if(options.type==='loi'&&ctx.embassy&&ctx.embassy!=='other')ctx.embassySnapshot=missionModel.selectedMission(ctx.embassy,ctx.embassySnapshot,embassies);
        const saver=modules[0].createDocumentAutosave({load:async()=>data,
          save:async input=>{
            if(gen!==generation||account!==profile||!host.isConnected)throw Error('Document closed or account changed');
            const response=await fetch('/api/documents',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'saveDocumentSection',login:options.login,jobId:options.jobId,serviceId:options.serviceId||null,type:options.type,...input})});
            const body=await response.json();if(!response.ok){const e=Error(body.error||'บันทึกไม่สำเร็จ');e.status=response.status;e.body=body;throw e;}return body;
          },
          onState:(state,error)=>{
            const text={unsaved:'ยังไม่บันทึก',saving:'กำลังบันทึก…',saved:'บันทึกแล้ว',error:'บันทึกไม่สำเร็จ',conflict:'ข้อมูลเปลี่ยนจากอีกเครื่อง ต้องตรวจความต่าง'}[state];
            const status=host.querySelector('#hfdDocSaveStatus');if(status)status.textContent=text+(error?' · '+error.message:'');message(host,text,['error','conflict'].includes(state));
            if([401,403].includes(error?.status)){clear();host.innerHTML='<p role="alert">สิทธิ์ถูกถอน กรุณาตรวจสิทธิ์ก่อนเปิดเอกสารใหม่</p>';}
          },onConflict:conflict=>{
            if(conflict.error.body?.preview&&JSON.stringify(conflict.error.body.preview.scope)!==JSON.stringify(data.preview.scope)){
              clear();host.innerHTML='<p role="alert">สิทธิ์ Crew/Visitor เปลี่ยน กรุณาเปิดเอกสารใหม่</p>';return;
            }
            showDocumentConflict(host,ctx,options,conflict);
          }
        });await saver.load();host._hfdSaver=saver;activeSavers.add(saver);
      }
      host.innerHTML = options.type === 'oktb' ? oktbPreview(data.preview, ctx, profile, airlineNames) : options.type === 'loi' ? loiPreview(data.preview,ctx,profile) : options.type==='permit'?permitPreview(data.preview,ctx,profile):genericPreview(data.preview);
      bind(host, data.preview, ctx, profile, options, airlineNames);
      if(!options.localTransport){
        host.querySelectorAll('.hfd-oktb-watermark').forEach(el=>el.remove());
        host.querySelectorAll('.hfd-notice').forEach(el=>{if(/ห้ามใช้|ยังไม่อนุมัติ/.test(el.textContent))el.textContent='ระบบทดลอง · ใช้ข้อมูลสมมติเท่านั้น · ตรวจรายละเอียดก่อนดาวน์โหลด';});
        host.querySelectorAll('#hfdSignaturePlaceholder').forEach(el=>el.textContent='Signature');
      }
      setDocumentEditability(host);
      if(!options.localTransport){
        const status=document.createElement('p');status.id='hfdDocSaveStatus';status.role='status';status.textContent='โหลดข้อมูลส่วนกลางแล้ว';(host.querySelector('.hfd-document-form') || host).prepend(status);
        if(!Object.values(data.canEdit).some(Boolean))host.querySelectorAll('input:not([readonly]),select,textarea,button:not([data-pdf-zoom],[data-download-oktb],[data-save-oktb],[data-download-permit],[data-save-permit],[data-download-loi],[data-save-loi],[data-permit-group])').forEach(el=>el.disabled=true);
        host._hfdSourceFingerprint=data.sourceFingerprint;
        host._hfdScope=data.preview.scope;
        host._hfdQueuedSections=formState.encodeDocumentContext(ctx,options.type);
      }
      if(options.type==='permit'&&!options.localTransport){
        const {mountPermitMail}=await import('./permit-mail.mjs');
        if(gen!==generation||!host.isConnected||account!==profile)return;
        host._hfdPermitMail=await mountPermitMail(host,{preview:data.preview,ctx,login:options.login,get});
      }
    } catch(error) {
      if (gen !== generation || !host.isConnected) return;
      if ([401,403].includes(error.status)) { clear(); }
      host.innerHTML = '<p role="alert">' + escape(error.message) + '</p><button type="button" class="hfo-btn" data-document-retry>ลองใหม่</button>';
      host.querySelector('[data-document-retry]').addEventListener('click', () => mount(host, options));
    }
  }
  function snapshot(options) {
    const ctx = contexts.get([options.login, options.jobId, options.serviceId, options.type].join(':')) || {};
    return { draft: JSON.parse(JSON.stringify(ctx, (_, value) => value instanceof Set ? [...value] : value)), preferences: { ...(account?.values || {}) } };
  }
  window.HarborFlowDocuments = { mount, clear, snapshot, request: get, readSignature };
  function queueDocument(host,ctx,options){
    if(!host._hfdSaver||!formState)return;const sections=formState.encodeDocumentContext(ctx,options.type);
    for(const [section,data] of Object.entries(sections))if(host._hfdCanEdit?.[section]){
      const previous=host._hfdQueuedSections?.[section]||{},patch=Object.fromEntries(Object.entries(data).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(previous[key])));
      if(Object.keys(patch).length){host._hfdSaver.change(section,patch);}
    }
    host._hfdQueuedSections=structuredClone(sections);
  }
  async function showDocumentConflict(host,ctx,options,conflict){
    const area=document.createElement('section');area.className='hfd-conflict';area.setAttribute('role','alert');
    area.innerHTML='<h3>ตรวจความต่างก่อนบันทึก</h3><p>ระบบหยุด autosave แล้ว ไม่มีการเขียนทับอัตโนมัติ</p><button type="button" class="hfo-btn">โหลดข้อมูลล่าสุดเพื่อเปรียบเทียบ</button>';
    host.querySelector('.hfd-conflict')?.remove();host.prepend(area);
    area.querySelector('button').onclick=async()=>{
      try{
        const fresh=await get({action:'documentState',jobId:options.jobId,serviceId:options.serviceId||'',type:options.type});
        if(JSON.stringify(fresh.preview.scope)!==JSON.stringify(host._hfdScope)){clear();host.innerHTML='<p role="alert">สิทธิ์ Crew/Visitor เปลี่ยน กรุณาเปิดเอกสารใหม่</p>';return;}
        if(fresh.login!==options.login||!fresh.canEdit[conflict.section])throw Error('บัญชีหรือสิทธิ์เปลี่ยน กรุณาเปิดเอกสารใหม่');
        const shared=fresh.sections.find(s=>s.section===conflict.section)?.data||{},choices=[];
        area.replaceChildren();const heading=document.createElement('h3');heading.textContent='เลือกค่าทีละฟิลด์';area.append(heading);
        if(fresh.sourceFingerprint!==host._hfdSourceFingerprint){const source=document.createElement('pre');source.textContent='ต้นทางเดิมต้องทบทวน · ข้อมูลต้นทางล่าสุด:\n'+JSON.stringify(fresh.preview,null,2);area.append(source);}
        function diff(original,remote,local,path){
          if(JSON.stringify(remote)===JSON.stringify(local))return;
          if(local&&remote&&typeof local==='object'&&typeof remote==='object'&&Array.isArray(local)===Array.isArray(remote)&&(!Array.isArray(local)||local.length===remote.length)){
            for(const k of new Set([...Object.keys(remote),...Object.keys(local)]))diff(original?.[k],remote[k],local[k],[...path,k]);return;
          }
          const row=document.createElement('div'),text=document.createElement('pre'),select=document.createElement('select');
          text.textContent=path.join('.')+'\nเดิม: '+JSON.stringify(original)+'\nส่วนกลาง: '+JSON.stringify(remote)+'\nของคุณ: '+JSON.stringify(local);
          select.innerHTML='<option value="">เลือกค่า</option><option value="shared">ส่วนกลาง</option><option value="local">ของคุณ</option>';row.append(text,select);area.append(row);choices.push({path,select,remote,local});
        }
        for(const key of Object.keys(conflict.local))diff(conflict.original[key],shared[key],conflict.local[key],[key]);
        const confirm=document.createElement('button');confirm.textContent='ยืนยันค่าที่เลือก';confirm.className='hfo-btn';area.append(confirm);
        confirm.onclick=()=>{
          if(choices.some(c=>!c.select.value)){message(host,'เลือกค่าทุกฟิลด์ก่อน',true);return;}
          const patch=structuredClone(conflict.local);for(const c of choices){let parent=patch;for(const k of c.path.slice(0,-1))parent=parent[k]??={};const key=c.path.at(-1),value=c.select.value==='local'?c.local:c.remote;if(value===undefined)delete parent[key];else parent[key]=structuredClone(value);}
          formState.applyDocumentSections(ctx,options.type,[{section:conflict.section,data:patch}]);host._hfdSourceFingerprint=fresh.sourceFingerprint;
          host._hfdSaver.resolve(conflict.section,patch,fresh);area.remove();host._hfdSaver.flush().then(()=>mount(host,options)).catch(e=>message(host,e.message,true));
        };
      }catch(e){message(host,e.message,true);}
    };
  }
  window.addEventListener('beforeunload',event=>{if([...activeSavers].some(s=>s.hasPending())){event.preventDefault();event.returnValue='';}});
  // Delay UI navigation until pending document writes succeed, without intercepting downloads.
  let replaying=false;
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-tab],[data-open-job],[data-open-service],[data-back-job],[data-close],.nav');
    if(replaying||!button||![...activeSavers].some(s=>s.hasPending()))return;
    event.preventDefault();event.stopImmediatePropagation();
    try{await Promise.all([...activeSavers].map(s=>s.flush()));replaying=true;button.click();}catch(e){document.querySelector('#hfdDocSaveStatus')?.replaceChildren(document.createTextNode('ยังเปลี่ยนหน้าไม่ได้ · '+e.message));}finally{replaying=false;}
  },true);
})();
