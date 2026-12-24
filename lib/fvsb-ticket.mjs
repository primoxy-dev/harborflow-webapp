import {parseFlightLine} from './fvsb-service-flow.mjs';

// Only use unambiguous labelled references and single-leg itineraries.
export function ticketFields(text){
 const source=text.toUpperCase().replace(/\s+/g,' ');
 const unique=(re)=>{const values=new Set([...source.matchAll(re)].map(m=>m[1]));return values.size===1?[...values][0]:'';};
 const route=unique(/\b([A-Z0-9]{2}\s*\d{1,4}[A-Z]? [A-Z]{3} [A-Z]{3} \d\d:?\d\d \d\d:?\d\d)\b/g);
 const fields=parseFlightLine(route)||{};
 const pnr=unique(/\b(?:PNR|BOOKING (?:REF(?:ERENCE)?|CODE))\s*[:#-]?\s*([A-Z0-9]{6})\b/g);
 const travelCue=unique(/\bTRAVEL CUE REF(?:ERENCE)?\.?\s*[:#-]?\s*([A-Z0-9]+(?:[-/][A-Z0-9]+)*)\b/g);
 if(pnr)fields.pnr=pnr;
 if(travelCue&&/\d/.test(travelCue))fields.travelCue=travelCue;
 return fields;
}

const airlines={FD:'Thai AirAsia',TG:'Thai Airways',PG:'Bangkok Airways',DD:'Nok Air',SL:'Thai Lion Air',VZ:'Thai Vietjet Air'};
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
function isoDay(input){
 const [day,month,year]=input.split(/[ /-]+/);
 const mm=months.indexOf(month.slice(0,3))+1||Number(month);
 const iso=(year.length===2?'20':'')+year+'-'+String(mm).padStart(2,'0')+'-'+day.padStart(2,'0');
 const date=new Date(iso+'T00:00:00Z');
 return Number.isFinite(+date)&&date.toISOString().startsWith(iso)?iso:'';
}
export function itineraryFields(input){
 const source=String(input||'').slice(0,120000).toUpperCase().replace(/\bADD\s*[-–]\s*ONS\b/g,' ').replace(/\s+/g,' ');
 const normalized=source.replace(/\b([A-Z]{3})\s*(?:→|->|–|-)\s*([A-Z]{3})\b/g,'$1 $2')
   .replace(/\b(\d{2}:?\d{2})\s*[-–]\s*(\d{2}:?\d{2})\b/g,'$1 $2');
 const fields=ticketFields(normalized);
 const single=re=>{
   const matches=new Set(Array.from(source.matchAll(re),m=>m[1]));
   return matches.size===1?[...matches][0]:'';
 };
 const flight=single(/\b(?:FLIGHT(?:\s*(?:NUMBER|NO\.?))?\s*[:#-]?\s*)?([A-Z]{2}\s?\d{1,4})\b(?=\s+(?:[A-Z]{3}\b|\d{1,2}[ -][A-Z]{3}|FROM\b|DEPARTURE\b|ORIGIN\b))/g)
   ||single(/\bFLIGHT(?:\s*(?:NUMBER|NO\.?))?\s*[:#-]?\s*([A-Z0-9]{2}\s?\d{1,4})\b/g);
 if(!fields.flightNo&&flight)fields.flightNo=flight.replace(' ','');
 const route=single(/\b([A-Z]{3}\s*(?:→|->|–|-|TO)\s*[A-Z]{3})\b/g);
 if(route&&!fields.origin){
   const origin=route.slice(0,3),destination=route.slice(-3);
   if(origin!==destination)Object.assign(fields,{origin,destination});
 }
 const labels={
   origin:/\b(?:FROM|ORIGIN)\s*[:\-]?\s*([A-Z]{3})\b/g,
   destination:/\b(?:TO|DESTINATION)\s*[:\-]?\s*([A-Z]{3})\b/g,
   time:/\b(?:DEPARTURE(?: TIME)?|DEP|STD)\s*[:\-]?\s*((?:[01]\d|2[0-3]):?[0-5]\d)\b(?!\s*[AP]M)/g,
   arrivalTime:/\b(?:ARRIVAL(?: TIME)?|ARR|STA)\s*[:\-]?\s*((?:[01]\d|2[0-3]):?[0-5]\d)\b(?!\s*[AP]M)/g,
   pnr:/\b(?:RECORD LOCATOR|AIRLINE REF(?:ERENCE)?|RESERVATION CODE)\s*[:#-]?\s*([A-Z0-9]{6})\b/g,
   travelCue:/\b(?:TRAVEL\s*CUE|TC)\s*(?:REF(?:ERENCE)?\.?|BOOKING REF)\s*[:#-]?\s*([A-Z0-9]*\d[A-Z0-9/-]*)\b/g
 };
 for(const [key,pattern] of Object.entries(labels)){
   const value=single(pattern);
   if(['origin','destination'].includes(key)&&['THE','YOU','OUR','ALL','AND','FOR','ANY','HER','HIM'].includes(value))continue;
   if(!fields[key]&&value)fields[key]=key.toLowerCase().includes('time')?value.replace(/^(\d\d)(\d\d)$/,'$1:$2'):value;
 }
 const day=single(/\b(?:DEPARTURE DATE|TRAVEL DATE|FLIGHT DATE|DATE OF TRAVEL|DATE OF DEPARTURE)\s*:?\s*(?:(?:MON|TUE|WED|THU|FRI|SAT|SUN)[, ]+)?(\d{1,2}[-/ ](?:[A-Z]{3,9}|\d\d)[-/ ](?:20\d\d|\d\d))\b/g)
   ||(fields.flightNo&&single(/\b(\d{1,2}[ -](?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[ -](?:20\d\d|\d\d))\b/g));
 if(day&&isoDay(day))fields.date=isoDay(day);
 const iso=single(/\b(?:DEPARTURE DATE|TRAVEL DATE|FLIGHT DATE)\s*:?\s*(20\d\d-\d\d-\d\d)\b/g);
 if(iso&&isoDay(iso.split('-').reverse().join('-'))===iso)fields.date=iso;
 // Travel Cue puts the sector before the flight number in its itinerary table.
 const table=source.match(/\bSECTOR FLIGHT NO\.? TIMING CLASS DEPARTURE DATE ARRIVAL DATE (.+?) DETAILED ITINERARY\b/);
 if(table){
   const rows=[...table[1].matchAll(/\b([A-Z]{3})\s*[-–]\s*([A-Z]{3}) ([A-Z0-9]{2}\s?\d{1,4}) (\d\d:\d\d)\s*[-–]\s*(\d\d:\d\d) [A-Z ]+? (\d{1,2}-[A-Z]{3}-(?:20)?\d\d) \d{1,2}-[A-Z]{3}-(?:20)?\d\d\b/g)];
   if(rows.length===1&&rows[0][0]===table[1]){
     const [,from,to,no,start,end,dep]=rows[0];
     const leg=parseFlightLine([no,from,to,start,end].join(' '));
     const ref=single(/\bAGENCY REFERENCE\s*:\s*([A-Z0-9/-]{3,40})\b/g);
     if(leg&&isoDay(dep)){
       Object.assign(fields,leg,{date:isoDay(dep)});
       if(!fields.travelCue&&/\d/.test(ref))fields.travelCue=ref;
     }
   }
 }
 const airline=airlines[fields.flightNo?.slice(0,2)];
 if(airline)fields.airline=airline;
 return fields;
}

export function invoiceFields(input){
 const text=String(input||'').slice(0,120000).replace(/\s+/g,' ').toUpperCase();
 const fields={};
 function unique(re){
   const values=new Set(Array.from(text.matchAll(re),m=>m[1]));
   return values.size===1?[...values][0]:'';
 }
 const ref=unique(/\b(?:INVOICE|DOCUMENT|DOC)\s*(?:NO\.?|NUMBER|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]{1,79})\b/g);
 if(/\d/.test(ref))fields.reference=ref;
 const date=unique(/\b(?:INVOICE|DOCUMENT|DOC)\s+DATE\s*:?\s*(20\d\d-\d\d-\d\d|\d{1,2}[-/ ](?:[A-Z]{3,9}|\d{1,2})[-/ ](?:20\d\d|\d\d))\b/g);
 if(date){
   const iso=isoDay(/^20\d\d-/.test(date)?date.split('-').reverse().join('-'):date);
   if(iso)fields.documentDate=iso;
 }
 const currency=unique(/\b(THB|USD|SGD|EUR|GBP)\b/g);
 if(currency)fields.currency=currency;
 const type=unique(/\bBOOKING TYPE\s*:?\s*(CREW CHANGE|TRAINING|SERVICE ENG|VISA)\b/g);
 if(type)fields.bookingType=({'CREW CHANGE':'Crew change',TRAINING:'Training','SERVICE ENG':'Service Eng.',VISA:'VISA'})[type];
 const prices={};
 for(const [,label,amount] of text.matchAll(/\b(BASE FARE|FARE|(?<!TOTAL |NET |TAX |CREDIT )AMOUNT|TAXES|TAX|CREDIT NOTE|TOTAL(?: AMOUNT)?)\s*:?\s*(?:(?:THB|USD|EUR|SGD|GBP)\s*)?([0-9]+(?:,[0-9]{3})*(?:\.\d{1,2})?)(?![\d.,/-])/g)){
   const key=label.startsWith('TOTAL')?'gross':label.startsWith('TAX')?'taxes':label==='CREDIT NOTE'?'credit':'fare';
   const value=Math.round(Number(amount.replaceAll(',',''))*100);
   if(Number.isSafeInteger(value)&&value<=1e12)(prices[key]??=new Set()).add(value);
 }
 for(const key of ['fare','taxes','credit'])if(prices[key]?.size===1)fields[key]=[...prices[key]][0];
 if(prices.gross?.size===1&&fields.fare==null&&!prices.fare&&fields.taxes!=null){
   const fare=[...prices.gross][0]-fields.taxes;
   if(fare>=0)fields.fare=fare;
 }
 return fields;
}

export async function readTicket(file){
 if(!/\.pdf$/i.test(file.name))return {};
 // Same PDF.js version as HarborFlow document import. File bytes stay in the browser during extraction.
 const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
 const pdfjs=await import(base+'pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
 const job=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
 try{
   const pdf=await job.promise;
   return await readTicketPages(pdf);
 }finally{await job.destroy();}
}

export async function readTicketPages(pdf){
   if(pdf.numPages>6)return {};
   const pages=[];
   for(let i=1;i<=pdf.numPages;i++){
     const page=await pdf.getPage(i);
     pages.push((await page.getTextContent()).items.map(item=>item.str).join(' '));
   }
   const text=pages.join(' ');
   return {...itineraryFields(text),...invoiceFields(text)};
}
