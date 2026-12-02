import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {homedir} from 'node:os';

const require=createRequire(path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'));
const {chromium}=require('playwright');
const root=process.cwd(),out=path.join(root,'output','summary-report-qa');
const job={id:'fictional-job',data:{vessel:'MV DEMO STAR',jobNo:'DEMO-001',port:'Laem Chabang / A1',principal:'Demo Shipping',eta:'2026-10-21T08:00',etd:'2026-10-22T18:00',status:'Arrived',pic:'demo'}};
const otherJobs=[
  {id:'fictional-september',data:{vessel:'MV SEPTEMBER',jobNo:'DEMO-SEP',port:'Map Ta Phut / SPM',eta:'2026-09-10T08:00',status:'Sailed'}},
  {id:'fictional-previous-year',data:{vessel:'MV PREVIOUS YEAR',jobNo:'DEMO-2025',port:'Sriracha / Thaioil',eta:'2025-12-10T08:00',status:'Sailed'}}
];
const services=[
  {id:'service-crew',job_id:job.id,seq:1,data:{type:'Crew Change',status:'In Progress',description:'Two signers, one hotel',pic:'demo',plannedStart:'2026-10-21T09:00',supplierConfirmed:true,details:{boardingPoint:'Gangway A'},checklist:[{text:'Confirm flights',done:true,actor:'demo',completedAt:'2026-10-20T11:00'},{text:'Confirm transport',done:false}]}} ,
  {id:'service-water',job_id:job.id,seq:2,data:{type:'Fresh Water',status:'Waiting',description:'Water supply',supplier:'Demo Water',details:{requestedQuantity:'100',actualQuantity:'80',unit:'MT',receipt:'WATER-001'}}},
  {id:'service-provision',job_id:job.id,seq:3,data:{type:'Provision & Store',status:'Not Started'}},
  {id:'service-cash',job_id:job.id,seq:4,data:{type:'Cash to Master',status:'In Progress',details:{paymentVoucher:{header:{number:'PV-001'},pricing:{currency:'USD',amount:'1000'}}}}},
  {id:'service-empty',job_id:job.id,seq:5,data:{type:'UWI & UWC',status:'Not Started'}},
  {id:'service-visitor',job_id:job.id,seq:6,data:{type:'Visitor',status:'Waiting',details:{purpose:'Technical meeting',boardingPoint:'Berth A1'}}},
  {id:'service-sire',job_id:job.id,seq:7,data:{type:'SIRE Inspector',status:'Completed',details:{inspectionDate:'2026-10-21T13:00',company:'Demo Inspection'}}},
  {id:'service-surveyor',job_id:job.id,seq:8,data:{type:'Surveyor',status:'In Progress',details:{surveyType:'Bunker survey',company:'Demo Survey'}}},
  {id:'service-shipment',job_id:job.id,seq:9,data:{type:'Ship Spare & Courier & Offland',status:'In Progress',details:{awbBl:'AWB-DEMO-01'}}},
  {id:'service-medical',job_id:job.id,seq:10,data:{type:'Medical Visit',status:'Waiting',details:{appointment:'2026-10-21T14:30',coordinator:'Demo coordinator'}}},
  {id:'service-sscec',job_id:job.id,seq:11,data:{type:'SSCEC',status:'Completed',details:{certificateReference:'SSCEC-DEMO-01'}}},
  {id:'service-garbage',job_id:job.id,seq:12,data:{type:'Garbage & Sludge',status:'Completed',supplier:'Demo Disposal',details:{actualQuantity:'2',unit:'m³',wasteType:'Sludge',disposalCertificate:'DISP-DEMO-01'}}},
  {id:'service-others',job_id:job.id,seq:13,data:{type:'Others',status:'Not Started'}}
];
const people=[
  {id:'person-1',kind:'crew',data:{name:'FICTIONAL ON SIGNER',category:'On-signers',nationality:'THAI',rank:'Master',dob:'1990-01-02',passport:'TEST-ON',passportExpiry:'2030-01-02',seamanBook:'TEST-SB',immigration:{codes:{OKTB:true,VISA:true}},serviceIds:['service-crew'],flights:[{airline:'TG',number:'123',date:'21OCT',from:'BKK',to:'HKT',departure:'08:30',arrival:'09:50',booking:'DEMO1'}]}},
  {id:'person-2',kind:'crew',data:{name:'FICTIONAL OFF SIGNER',category:'Off-signers',nationality:'FILIPINO',rank:'Chief Engineer',serviceIds:['service-crew'],flights:[{airline:'SQ',number:'711',date:'22OCT',from:'BKK',to:'SIN',departure:'18:05',arrival:'21:30',booking:'DEMO2'}]}}
];
const serviceItems=[
  ['service-provision',[
    {data:{category:'Provision',description:'Bottled water',quantity:'8',unit:'Case',supplier:'Demo Supply',price:'1200',currency:'THB',customerConfirmed:true,supplierConfirmed:true}},
    {data:{category:'Provision',description:'Fresh fruit',quantity:'4',unit:'Box',supplier:'Demo Supply',price:'600',currency:'THB',customerConfirmed:true,supplierConfirmed:true}},
    {data:{category:'Store',description:'Mooring gloves',quantity:'12',unit:'Pair',supplier:'Demo Supply',price:'240',currency:'THB',customerConfirmed:true,supplierConfirmed:true}}
  ]],
  ['service-shipment',[
    {data:{category:'Ship Spare',description:'Pump gasket',quantity:'2',unit:'Set',deliveryPoint:'Berth',customerConfirmed:true}},
    {data:{category:'Courier',description:'Document envelope',quantity:'1',unit:'Package',supplier:'Demo Courier',price:'250',currency:'THB',customerConfirmed:true}},
    {data:{category:'Offland',description:'Motor for shore repair',quantity:'1',unit:'Unit',deliveryPoint:'Anchorage',supplierConfirmed:true}}
  ]]
];
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  let publicOnly=false;
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://harborflow.test/**',async route=>{
    const url=new URL(route.request().url());
    const json=value=>route.fulfill({contentType:'application/json',body:JSON.stringify(value)});
    if(url.pathname==='/api/operations'){
      const action=url.searchParams.get('action');
      if(action==='state')return publicOnly?route.fulfill({status:401,contentType:'application/json',body:'{"error":"Sign in required"}'}):json({login:'demo',grant:{role:'owner',crewView:true,visitorView:true},jobs:[job,...otherJobs],services});
      if(action==='publicState')return json({public:true,jobs:[{id:job.id,data:{vessel:job.data.vessel,port:job.data.port,eta:job.data.eta,status:job.data.status}}],services:services.map(service=>({id:service.id,job_id:job.id,seq:service.seq,data:{type:service.data.type,status:service.data.status}}))});
      if(action==='people')return json({people});
      if(action==='provisionItems'){
        const items=new Map(serviceItems).get(url.searchParams.get('serviceId'));
        assert.ok(items);
        return json({items});
      }
      return json({});
    }
    if(url.pathname==='/api/knowledge')return json({data:{terminals:[]}});
    const file=path.resolve(root,'.'+url.pathname.replace(/\/$/,'/index.html'));
    if(!file.startsWith(root+path.sep))return route.abort();
    try{return route.fulfill({body:await readFile(file),contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html'});}
    catch{return route.fulfill({status:404,body:''});}
  });
  await page.goto('https://harborflow.test/');
  await page.locator('[data-view="allservices"]').click();
  const content=page.locator('.hfs-report-content');
  await content.waitFor();
  assert.equal(await content.getByRole('heading',{name:'Services',exact:true}).count(),0);
  assert.equal(await content.locator('.hfs-report-crew .hfs-grid-section').count(),2);
  assert.equal(await content.getByRole('columnheader',{name:'Passport',exact:true}).count(),2);
  assert.match(await content.getByRole('row').filter({hasText:'FICTIONAL ON SIGNER'}).innerText(),/TEST-ON[\s\S]*TEST-SB[\s\S]*OKTB, VISA/);
  assert.equal(await page.locator('#hfsReportYear').inputValue(),'2026');
  assert.equal(await page.locator('#hfsReportMonth').inputValue(),'10');
  assert.match(await content.innerText(),/FICTIONAL ON SIGNER[\s\S]*TG 123[\s\S]*BKK[\s\S]*HKT/);
  assert.match(await content.innerText(),/FICTIONAL OFF SIGNER[\s\S]*SQ 711[\s\S]*BKK[\s\S]*SIN/);
  const otherServices=content.locator('.hfs-service-sheet');
  assert.equal(await otherServices.locator('tbody .hfs-sheet-row').count(),16);
  assert.deepEqual(await otherServices.locator('.hfs-service-band').allTextContents(),[
    'Fresh Water','Provision','Store','Cash to Master','UWI & UWC','Visitor','SIRE Inspector','Surveyor',
    'Ship Spare','Courier','Offland','Medical Visit','SSCEC','Garbage & Sludge','Others'
  ]);
  for(const [heading,number] of [
    ['Store',4],['Cash to Master',5],['UWI & UWC',6],['Visitor',7],['SIRE Inspector',8],['Surveyor',9],
    ['Offland',12],['Medical Visit',13],['SSCEC',14],['Garbage & Sludge',15],['Others',16]
  ]){
    const group=otherServices.locator('tbody').filter({has:page.getByRole('rowheader',{name:heading,exact:true})});
    assert.deepEqual(await group.locator('.hfs-sheet-row > td:first-child').allTextContents(),[String(number)]);
  }
  await otherServices.getByText('Provision',{exact:true}).waitFor();
  assert.match(await otherServices.innerText(),/Fresh Water[\s\S]*Actual: 80[\s\S]*WATER-001[\s\S]*Mooring gloves[\s\S]*THB 240[\s\S]*Cash to Master[\s\S]*USD 1000[\s\S]*PV-001/);
  assert.match(await otherServices.innerText(),/Provision\s+2\s+Bottled water[\s\S]*3\s+Fresh fruit[\s\S]*Store[\s\S]*Mooring gloves/);
  assert.match(await otherServices.innerText(),/UWI & UWC[\s\S]*Not Started[\s\S]*Ship Spare[\s\S]*Courier[\s\S]*Document envelope[\s\S]*Offland[\s\S]*Motor for shore repair/);
  assert.doesNotMatch(await content.innerText(),/Confirm flights|Provision & Store|Ship Spare & Courier & Offland/);
  await page.locator('[data-report-format]').selectOption('xlsx');
  await page.locator('#hfsReportMonth').selectOption('09');
  await page.locator('.hfs-vessel-title h2').filter({hasText:'MV SEPTEMBER'}).waitFor();
  assert.equal(await page.locator('[data-report-format]').inputValue(),'xlsx');
  assert.equal(await page.locator('#hfsReportJob option').count(),1);
  await page.locator('#hfsReportYear').selectOption('2025');
  await page.locator('.hfs-vessel-title h2').filter({hasText:'MV PREVIOUS YEAR'}).waitFor();
  await page.locator('#hfsReportYear').selectOption('2026');await page.locator('#hfsReportMonth').selectOption('10');
  await page.locator('.hfs-vessel-title h2').filter({hasText:'MV DEMO STAR'}).waitFor();
  await mkdir(out,{recursive:true});
  await page.screenshot({path:path.join(out,'desktop.png'),fullPage:true});
  const pdfData=await page.evaluate(async({job,services,people,serviceItems})=>{
    const exporter=window.HarborFlowSummaryReport;
    const items=new Map(serviceItems);
    const report=exporter.build({jobs:[job],services,grant:{crewView:true}},job.id,{people,items});
    const {filename,blob}=exporter.createPdf(report);
    const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
    return {filename,base64:btoa(binary)};
  },{job,services,people,serviceItems});
  const pdf=Buffer.from(pdfData.base64,'base64');
  await writeFile(path.join(out,'sample.pdf'),pdf);
  assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  assert.match(pdfData.filename,/DEMO-001\.PDF$/);
  const extraExports=await page.evaluate(async({job,services,people,serviceItems})=>{
    const items=new Map(serviceItems);
    const report=window.HarborFlowSummaryReport.build({jobs:[job],services,grant:{crewView:true,visitorView:true}},job.id,{people,items});
    const outputs=[window.HarborFlowSummaryReport.createExcel(report),await window.HarborFlowSummaryReport.createImage(report)];
    return Promise.all(outputs.map(async output=>{const bytes=new Uint8Array(await output.blob.arrayBuffer());let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);return {filename:output.filename,base64:btoa(binary)};}));
  },{job,services,people,serviceItems});
  await writeFile(path.join(out,'sample.xlsx'),Buffer.from(extraExports[0].base64,'base64'));assert.match(extraExports[0].filename,/DEMO-001\.XLSX$/);
  await writeFile(path.join(out,'sample.png'),Buffer.from(extraExports[1].base64,'base64'));assert.match(extraExports[1].filename,/DEMO-001\.PNG$/);
  const downloadPromise=page.waitForEvent('download');
  await page.locator('[data-report-format]').selectOption('pdf');
  await page.locator('[data-report-download]').click();
  assert.match((await downloadPromise).suggestedFilename(),/DEMO-001\.PDF$/);
  await page.locator('[data-report-format]').selectOption('xlsx');const excelPromise=page.waitForEvent('download');await page.locator('[data-report-download]').click();assert.match((await excelPromise).suggestedFilename(),/DEMO-001\.XLSX$/);
  await page.locator('[data-report-format]').selectOption('png');const imagePromise=page.waitForEvent('download');await page.locator('[data-report-download]').click();assert.match((await imagePromise).suggestedFilename(),/DEMO-001\.PNG$/);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  const table=content.locator('.hfs-table-scroll').first();
  assert.equal(await table.evaluate(element=>element.scrollWidth>element.clientWidth),true);
  const stickyName=table.getByRole('rowheader').first();
  assert.equal(await stickyName.evaluate(element=>getComputedStyle(element).position),'sticky');
  await page.screenshot({path:path.join(out,'mobile.png'),fullPage:true});
  publicOnly=true;
  await page.locator('[data-report-refresh]').click();
  await page.locator('.hfs-report-note').filter({hasText:'PUBLIC SUMMARY'}).waitFor();
  const publicText=await page.locator('.hfs-report-paper').innerText();
  assert.match(publicText,/PUBLIC SUMMARY/);
  assert.doesNotMatch(publicText,/FICTIONAL ON SIGNER|FICTIONAL OFF SIGNER|Demo Water|Confirm flights|DEMO-001/);
  assert.equal(await content.locator('.hfs-grid-section').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Summary report: year/month Port Call filters, grouped on/off signers with flights, PDF/XLSX/PNG exports, mobile layout');
}finally{await browser.close();}
