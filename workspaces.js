/* Workspace navigation and read-only Service report. */
(() => {
  const sidebar = document.getElementById('primaryNav');
  if (!sidebar) return;
  // A history entry belongs to this tab and survives F5 without changing the URL.
  const resume=history.state?.harborFlow;
  const remember=(workspace,fvsb)=>{
    try { history.replaceState({...history.state,harborFlow:{workspace,fvsb}},''); }
    catch { /* Navigation must also work in restricted browser contexts. */ }
  };
  sidebar.addEventListener('click',event=>{
    const button=event.target.closest('button.nav[data-view]');
    if(button?.classList.contains('active'))remember(button.dataset.view);
  });
  document.addEventListener('harborflow:position',event=>{
    if(event.target.id==='fvsboperations'&&event.target.classList.contains('active'))
    {
      remember('fvsboperations',event.detail);
      const invoice=['invoices','hotelInvoices','transportInvoices'].includes(event.detail.view);
      sidebar.querySelectorAll('[data-fv-invoice]').forEach(el=>el.classList.toggle('active',el.dataset.fvInvoice===event.detail.view));
      sidebar.querySelector('[data-view="fvsboperations"]')?.classList.toggle('active',!invoice);
    }
  });
  document.addEventListener('DOMContentLoaded',()=>{
    if(!resume?.workspace||resume.workspace==='operations')return;
    const button=Array.from(sidebar.querySelectorAll('button.nav[data-view]')).find(b=>b.dataset.view===resume.workspace);
    if(!button||button.disabled||!document.getElementById(resume.workspace))return;
    for(let ancestor=button.parentElement;ancestor&&ancestor!==sidebar;ancestor=ancestor.parentElement){
      if(ancestor.tagName==='DETAILS')ancestor.open=true;
    }
    button.click();
  },{once:true});
  let pendingPosition=resume?.workspace==='fvsboperations'?resume.fvsb:null;
  let fvsbDate = '';
  document.addEventListener('harborflow:fvsb-round',event=>{
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(event.detail?.date || '')) return;
    fvsbDate = event.detail.date;
    sidebar.querySelector('[data-view="fvsboperations"]')?.click();
  });
  const groups = [
    ['Operations', [['operations','Port Call Calendar','▦'],['allservices','Summary report','☷'],['readerdatabase','Reader data base','▧'],['training','Crew Training','◎'],['handover','Operations Handover','✓'],['crewdetails',"Crew's details",'▤'],['fvplanner','Training Planner','▦'],['fvtraining','Training Record','▥'],['fvsboperations','FVSB Operations','▦']]],
    ['Quotation & Payments', [['commercial','Quotation / PDA / FDA','◫'],['pv','Payment Voucher','▧'],['price','Price Master','¤'],['approvals','Approvals','✓']]]
  ];
  const title = document.getElementById('title');
  const crumb = document.getElementById('crumb');
  const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const empty = (heading, note) => `<div class="panel"><h2>${heading}</h2><p>ยังไม่มีตัวอย่างเผยแพร่</p><p class="small">${note}</p></div>`;
  const views = {
    commercial: '<div class="panel" role="status">กำลังโหลด Quotation…</div>',
    pv: empty('Payment Voucher','สาธารณะเห็นเฉพาะตัวอย่างที่เจ้าของเลือกเผยแพร่ · ผู้รับเงิน บัญชีธนาคาร ต้นทุน และหลักฐานจ่ายไม่เปิดสาธารณะ · ดาวน์โหลด PV ต้องลงชื่อเข้าใช้'),
    price: empty('Published selling rates','เผยแพร่เฉพาะราคาขายที่เจ้าของตรวจ · ต้นทุน Supplier, Margin และกฎส่วนลดไม่เปิดสาธารณะ'),
    approvals: empty('Approvals','ข้อมูลการอนุมัติภายในต้องลงชื่อเข้าใช้ · ช่วงทดลองให้เจ้าของอนุมัติเท่านั้น'),
    allservices: '<div class="panel" role="status">กำลังโหลด Summary report…</div>',
    training: '<div class="panel" role="status">กำลังโหลด Crew Training…</div>',
    handover: '<div class="panel" role="status">กำลังโหลด Operations Handover…</div>',
    fvplanner: empty('Training Planner',''),
    fvtraining: '<div class="panel" role="status">Loading Training Record…</div>',
    fvsboperations: '<div class="panel" role="status">Loading FVSB Operations…</div>',
    crewdetails: '<div class="panel" role="status">กำลังโหลดข้อมูลลูกเรือ…</div>',
    readerdatabase: '<div class="panel" role="status">Loading Reader data base…</div>'
  };
  for (const [id, html] of Object.entries(views)) {
    let section = document.getElementById(id);
    if (!section) { section = document.createElement('section'); section.id=id; section.className='view'; document.querySelector('.content').append(section); }
    section.innerHTML=html;
  }
  const anchor = sidebar.querySelector('.group');
  for (const [name, items] of groups) {
    const details=document.createElement('details'); details.className='workspace-group'; details.open=true;
    const summary=document.createElement('summary'); summary.textContent=name; details.append(summary);
    let fpso;
    for (const [id,label,icon] of items) {
      let parent = details;
      let breadcrumb = name;
      if (['handover','crewdetails','fvplanner','fvtraining','fvsboperations'].includes(id)) {
        if (!fpso) {
          fpso = document.createElement('details');
          fpso.className = 'workspace-subgroup';
          const subgroupLabel = document.createElement('summary');
          subgroupLabel.textContent = 'FPSO Ventures';
          subgroupLabel.title = subgroupLabel.textContent;
          fpso.append(subgroupLabel);
          details.append(fpso);
        }
        parent = fpso;
        breadcrumb += ' / FPSO Ventures';
      }
      let button=sidebar.querySelector(`[data-view="${id}"]`);
      if (!button) { button=document.createElement('button'); button.type='button'; button.className='nav'; button.dataset.view=id; }
      button.innerHTML=`<i aria-hidden="true">${icon}</i><span class="nav-label">${label}</span>`; button.setAttribute('aria-label',label); button.title=label;
      button.addEventListener('click',()=>{
        document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===id));
        sidebar.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b===button));
        title.textContent=label; crumb.textContent=breadcrumb+' / '+label;
        if(id!=='operations') document.getElementById('createJob').hidden=true;
        if(id==='allservices') loadReport();
        if(id==='training' && window.HarborFlowTraining) window.HarborFlowTraining.mount(document.getElementById('training'));
        if(id==='handover'){
          const section=document.getElementById('handover');
          void import('./operations-handover.mjs').then(module=>module.openOperationsHandover(section)).catch(()=>{
            section.innerHTML='<div class="panel" role="alert">เปิด Operations Handover ไม่สำเร็จ กรุณาเลือกเมนูอีกครั้ง</div>';
          });
        }
        if (id === 'crewdetails') {
          const section = document.getElementById(id);
          void import('./operations-crew-details.mjs').then(module => module.openCrewDetails(section)).catch(() => {
            section.innerHTML='<div class="panel" role="alert">เปิดข้อมูลลูกเรือไม่สำเร็จ กรุณาลองอีกครั้ง</div>';
          });
        }
        if(id==='fvplanner'){
          document.getElementById('headerMonth').hidden=true;
          const section=document.getElementById(id);
          void import('./fv-planner.mjs').then(m=>m.openPlanner(section)).catch(()=>{
            section.innerHTML='<div class="panel" role="alert">เปิด Training Planner ไม่สำเร็จ กรุณาลองใหม่</div>';
          });
        }
        if(id==='fvtraining'){
          document.getElementById('headerMonth').hidden=true;
          const section=document.getElementById(id);
          void import('./fv-training.mjs').then(m=>m.openTraining(section)).catch(()=>{
            section.innerHTML='<div class="panel" role="alert">เปิด Training Record ไม่สำเร็จ กรุณาลองใหม่</div>';
          });
        }
        if (id === 'fvsboperations') {
          document.getElementById('headerMonth').hidden = true;
          const section = document.getElementById(id);
          const targetDate = fvsbDate;
          const position=targetDate?null:pendingPosition??(section.querySelector('.fi-sheet')?{view:'planner'}:null);
          pendingPosition=null;
          fvsbDate = '';
          void import('./fvsb-operations.mjs').then(module => module.openFvsbOperations(section,targetDate,position)).catch(() => {
            section.innerHTML = '<div class="panel" role="alert">FVSB Operations could not open. Select the menu again to retry.</div>';
          });
        }
        if(id==='readerdatabase') window.HarborFlowReaderDatabase?.open();
        if(id==='commercial') window.HarborFlowQuotation?.open();
        if(id==='price') window.HarborFlowPriceMaster?.open();
        if(window.matchMedia('(max-width: 900px)').matches) document.getElementById('closeNav').click();
      });
      parent.append(button);
      if(id==='fvsboperations')for(const [view,label] of [['invoices','Travel Cue · Invoice'],['hotelInvoices','Hotel Invoice'],['transportInvoices','Transportation Invoice']]){
        const invoice=document.createElement('button');
        invoice.type='button';invoice.className='nav';invoice.dataset.fvInvoice=view;
        invoice.innerHTML='<i aria-hidden="true">▤</i><span class="nav-label">'+label+'</span>';
        invoice.addEventListener('click',()=>{pendingPosition={view};button.click();});
        parent.append(invoice);
      }
    }
    anchor.after(details);
  }
  // Insertion after the same anchor reverses order; put Operations first.
  anchor.after(sidebar.querySelectorAll('.workspace-group')[1]);
  const marketing=sidebar.querySelector('[data-view="marketing"]');
  const business=document.createElement('div'); business.className='group'; business.textContent='Business Development';
  const last=sidebar.querySelectorAll('.workspace-group')[1]; last.after(business); business.after(marketing);
  let request=0, reportData=null, selectedJobId='', selectedYear='', selectedMonth='', linked={}, currentReport=null;
  let reportFormat='pdf';
  const reportSection=document.getElementById('allservices');
  const reportApi=async(action,parameters={})=>{
    const response=await fetch('/api/operations?'+new URLSearchParams({action,...parameters}),{credentials:'same-origin',cache:'no-store'});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(Error(result.error||'โหลดข้อมูลไม่ได้ กรุณาลองใหม่'),{status:response.status});
    return result;
  };
  const availableJobs=()=>[...(reportData?.jobs||[])].sort((a,b)=>String(b.data?.eta||'').localeCompare(String(a.data?.eta||''))||String(a.data?.vessel||'').localeCompare(String(b.data?.vessel||'')));
  const jobPeriod=job=>{const match=String(job?.data?.eta||'').match(/^(\d{4})-(\d{2})/);return {year:match?.[1]||'Unknown',month:match?.[2]||'Unknown'};};
  const monthLabel=value=>value==='Unknown'?'ไม่ระบุเดือน':new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'}).format(new Date(`2020-${value}-01T00:00:00Z`));
  const jobsInPeriod=()=>availableJobs().filter(job=>{const period=jobPeriod(job);return period.year===selectedYear&&period.month===selectedMonth;});
  function renderReport(){
    if(!reportData)return;
    const allJobs=availableJobs();
    if(!allJobs.length){reportSection.innerHTML='<div class="panel hfs-report-shell"><h2>Summary report</h2><p>ยังไม่มี Port Call ในระบบ</p></div>';return;}
    const selected=allJobs.find(job=>job.id===selectedJobId)||allJobs[0],selectedPeriod=jobPeriod(selected);
    if(!selectedYear)selectedYear=selectedPeriod.year;
    const yearJobs=allJobs.filter(job=>jobPeriod(job).year===selectedYear);
    const months=[...new Set(yearJobs.map(job=>jobPeriod(job).month))].sort((a,b)=>b.localeCompare(a));
    if(!months.includes(selectedMonth))selectedMonth=selectedPeriod.year===selectedYear&&months.includes(selectedPeriod.month)?selectedPeriod.month:months[0];
    const jobs=jobsInPeriod();
    if(!jobs.some(job=>job.id===selectedJobId))selectedJobId=jobs[0].id;
    currentReport=window.HarborFlowSummaryReport.build(reportData,selectedJobId,linked);
    const years=[...new Set(allJobs.map(job=>jobPeriod(job).year))].sort((a,b)=>b.localeCompare(a));
    const yearOptions=years.map(year=>`<option value="${escape(year)}" ${year===selectedYear?'selected':''}>${escape(year)} (${allJobs.filter(job=>jobPeriod(job).year===year).length})</option>`).join('');
    const monthOptions=months.map(month=>`<option value="${escape(month)}" ${month===selectedMonth?'selected':''}>${escape(monthLabel(month))} (${yearJobs.filter(job=>jobPeriod(job).month===month).length})</option>`).join('');
    const options=jobs.map(job=>`<option value="${escape(job.id)}" ${job.id===selectedJobId?'selected':''}>${escape([job.data?.vessel||'Unnamed vessel',job.data?.jobNo,job.data?.port,job.data?.eta?.slice(0,10)].filter(Boolean).join(' · '))}</option>`).join('');
    reportSection.innerHTML=`<div class="hfs-report-shell">
      <div class="hfs-report-toolbar">
        <h2>Summary report</h2>
        <div class="hfs-report-actions">
          <button type="button" class="secondary" data-report-refresh>↻ Refresh</button>
          <div class="hfs-export-group">
            <select data-report-format aria-label="Export format"><option value="pdf">PDF</option><option value="xlsx">Excel</option><option value="png">PNG</option></select>
            <button type="button" class="primary" data-report-download>↓ Download</button>
          </div>
        </div>
      </div>
      <div class="hfs-report-filters">
        <label><span>ปี</span><select id="hfsReportYear" aria-label="Select year">${yearOptions}</select></label>
        <label><span>เดือน</span><select id="hfsReportMonth" aria-label="Select month">${monthOptions}</select></label>
        <label class="hfs-job-selector"><span>เรือ / Port Call</span><select id="hfsReportJob" aria-label="Select vessel and Port Call">${options}</select></label>
      </div>
      <p class="hfs-report-feedback" role="status" data-report-feedback></p>
      <div class="hfs-report-paper">${window.HarborFlowSummaryReport.render(currentReport)}</div>
    </div>`;
    reportSection.querySelector('[data-report-format]').value=reportFormat;
  }
  async function loadLinked(own){
    linked={};
    if(reportData?.public)return;
    const jobId=selectedJobId;
    const result={items:new Map(),itemFailures:new Set()};
    const calls=window.HarborFlowSummaryReport.itemServices(reportData,jobId).map(service=>
      reportApi('provisionItems',{serviceId:service.id}).then(data=>result.items.set(service.id,data.items||[]))
        .catch(()=>result.itemFailures.add(service.id))
    );
    if(reportData?.grant?.crewView)calls.push(reportApi('people',{jobId})
      .then(data=>{result.people=data.people||[];}).catch(()=>{result.crewLoadFailed=true;}));
    await Promise.all(calls);
    if(own===request)linked=result;
  }
  async function chooseJob(jobId){
    if(!reportData?.jobs?.some(job=>job.id===jobId))return;
    selectedJobId=jobId;const own=++request;
    currentReport=null;
    reportSection.querySelector('[data-report-download]').disabled=true;
    reportSection.querySelector('[data-report-feedback]').textContent='';
    reportSection.querySelector('.hfs-report-paper').innerHTML='<div class="hfs-report-loading" role="status">กำลังโหลดรายละเอียด Port Call…</div>';
    await loadLinked(own);if(own===request)renderReport();
  }
  async function choosePeriod(year,month){
    selectedYear=year||selectedYear;const yearMonths=[...new Set(availableJobs().filter(job=>jobPeriod(job).year===selectedYear).map(job=>jobPeriod(job).month))].sort((a,b)=>b.localeCompare(a));
    selectedMonth=yearMonths.includes(month)?month:yearMonths[0]||'';const next=jobsInPeriod()[0];if(next)await chooseJob(next.id);else renderReport();
  }
  reportSection.addEventListener('change',event=>{
    if(event.target.matches('[data-report-format]')){reportFormat=event.target.value;return;}
    if(event.target.id==='hfsReportJob'){void chooseJob(event.target.value);return;}
    if(event.target.id==='hfsReportYear'){void choosePeriod(event.target.value,'');return;}
    if(event.target.id==='hfsReportMonth')void choosePeriod(selectedYear,event.target.value);
  });
  reportSection.addEventListener('click',async event=>{
    if(event.target.closest('[data-report-refresh]')){void loadReport();return;}
    const download=event.target.closest('[data-report-download]');
    if(!download||download.disabled||!currentReport)return;
    const own=request,feedback=reportSection.querySelector('[data-report-feedback]');
    download.disabled=true;
    feedback.classList.remove('is-error');
    feedback.textContent='';
    try{await window.HarborFlowSummaryReport.download(currentReport,reportFormat);}
    catch(error){if(own===request){feedback.classList.add('is-error');feedback.textContent=error.message;}}
    finally{if(own===request)download.disabled=false;}
  });
  async function loadReport(){
    const own=++request;reportData=null;currentReport=null;linked={};reportSection.innerHTML=views.allservices;
    try{
      let data;
      try{data=await reportApi('state');}
      catch(error){if(![401,403,503].includes(error.status))throw error;data=await reportApi('publicState');}
      if(own!==request)return;
      reportData=data;
      const jobs=availableJobs();
      if(!jobs.some(job=>job.id===selectedJobId))selectedJobId=jobs[0]?.id||'';
      if(selectedJobId){const period=jobPeriod(jobs.find(job=>job.id===selectedJobId));selectedYear=period.year;selectedMonth=period.month;}
      if(selectedJobId)await loadLinked(own);
      if(own===request)renderReport();
    }catch(error){if(own===request)reportSection.innerHTML='<div class="panel hfs-report-error" role="alert">'+escape(error.message)+' <button type="button" class="secondary" data-report-refresh>ลองอีกครั้ง</button></div>';}
  }
})();
