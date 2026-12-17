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

export async function readTicket(file){
 if(!/\.pdf$/i.test(file.name))return {};
 // Same PDF.js version as HarborFlow document import. File bytes stay in the browser during extraction.
 const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
 const pdfjs=await import(base+'pdf.min.mjs');
 pdfjs.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
 const job=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
 try{
   const pdf=await job.promise;
   if(pdf.numPages>6)return {};
   const pages=[];
   for(let i=1;i<=pdf.numPages;i++){
     const page=await pdf.getPage(i);
     pages.push((await page.getTextContent()).items.map(item=>item.str).join(' '));
   }
   return ticketFields(pages.join(' '));
 }finally{await job.destroy();}
}
