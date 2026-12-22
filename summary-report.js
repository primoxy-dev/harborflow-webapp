/* Read-only port call report. Crew data is limited to the current account's grant. */
(() => {
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const compact=(values,separator=' · ')=>values.filter(Boolean).join(separator);
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const personDate=value=>{
    const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? match[3]+'-'+months[Number(match[2])-1]+'-'+match[1] : value||'';
  };
  const dateTime=value=>{
    const match=String(value||'').match(/^(\d{4}-\d{2}-\d{2})(?:(?:T| )(\d{2}:\d{2}))?/);
    return match ? compact([personDate(match[1]),match[2]],' ') : value||'';
  };
  const immigrationCodes=['OKTB','VISA','VISA-C','VOA','BG','EX'];
  const columns=[
    {label:'No.',width:27,excelWidth:6},
    {label:'Name – Surname',width:133,excelWidth:31},
    {label:'Rank',width:69,excelWidth:20},
    {label:'Nationality',width:74,excelWidth:19},
    {label:'Date of birth',width:72,excelWidth:16},
    {label:'Passport',width:58,excelWidth:16},
    {label:'Passport expiry',width:70,excelWidth:18},
    {label:'Seaman book',width:59,excelWidth:16},
    {label:'Flight details',width:128,excelWidth:37},
    {label:'Immigration / Notes',width:96,excelWidth:29}
  ];
  const serviceColumns=[
    {label:'No.',width:27},{label:'Service / Item',width:132},{label:'Status',width:68},
    {label:'Supplier',width:74},{label:'Quantity',width:61},{label:'Unit',width:48},
    {label:'Price / Amount',width:72},{label:'Reference',width:83},
    {label:'Schedule',width:103},{label:'Details',width:118}
  ];
  const itemServiceCategories=new Map([
    ['Provision & Store',['Provision','Store']],
    ['Provisions',['Provision','Store']],
    ['Ship Spare & Courier & Offland',['Ship Spare','Courier','Offland']]
  ]);
  const serviceDetailFields=[
    ['purpose','Purpose'],['boardingPoint','Boarding point'],['company','Company'],
    ['surveyType','Survey type'],['visitType','Visit type'],['deliveryPoint','Delivery point'],
    ['shipment','Shipment'],['consignee','Consignee'],['deliveryToVessel','Delivery'],
    ['wasteType','Waste type'],['workScope','Work scope'],['contractor','Contractor'],
    ['coordinator','Coordinator'],['arrivalFormalities','Arrival formalities'],
    ['departureFormalities','Departure formalities'],['authority','Authority'],['boatPurpose','Boat purpose'],
    ['pickupPoint','Pickup point'],['transportPurpose','Transport purpose'],['customDetails','']
  ];
  const asText=value=>value===null||value===undefined?'':String(value).trim();
  const tagged=(label,value)=>asText(value)?label+' '+asText(value):'';
  const priced=(currency,amount)=>asText(amount)?compact([currency,asText(amount)],' '):'';
  const jobServices=(data,jobId)=>(data.services||[])
    .filter(service=>service.job_id===jobId&&!service.removed_at).sort((a,b)=>a.seq-b.seq);
  const itemServices=(data,jobId)=>data.public?[]:jobServices(data,jobId).filter(service=>itemServiceCategories.has(service.data?.type));

  function recordServiceRows(services,linked){
    const byType=new Map();
    function add(title,row){
      const key=title.toLowerCase();
      if(!byType.has(key))byType.set(key,{title,items:[]});
      byType.get(key).items.push(row);
    }
    for(const {id,data={}} of services){
      const {type,status='Not Started',supplier,description,notes}=data;
      if(type==='Crew Change')continue;
      const title=asText(type)||'Service';
      const categories=itemServiceCategories.get(type);
      const details=data.details||{};
      const voucher=details.paymentVoucher;
      const references=compact([
        tagged('Receipt:',details.receipt),tagged('AWB / B/L:',details.awbBl),tagged('Voucher:',voucher?.header?.number),
        tagged('Certificate:',details.certificateReference||details.disposalCertificate),tagged('Permit:',details.permitReference)
      ],'\n');
      const schedule=compact([
        tagged('Actual:',compact([dateTime(data.actualStart),dateTime(data.actualEnd)],' – ')),
        tagged('Planned:',compact([dateTime(data.plannedStart),dateTime(data.plannedEnd)],' – ')),
        tagged('Appointment:',dateTime(details.appointment)),tagged('Inspection:',dateTime(details.inspectionDate))
      ],'\n');
      const quantity=compact([tagged('Actual:',details.actualQuantity),tagged('Requested:',details.requestedQuantity)],'\n');
      const amount=priced(voucher?.pricing?.currency,voucher?.pricing?.amount)||priced(details.currency,details.amount);
      const summary=compact([
        ...serviceDetailFields.map(([field,label])=>label?tagged(label+':',details[field]):asText(details[field])),
        tagged('Pay to:',voucher?.header?.payTo||details.recipient),notes,
        linked.itemFailures?.has(id)&&'Could not load saved items. Refresh to retry.'
      ],'\n');
      const shared=[supplier||'',quantity,details.unit||'',amount,references,schedule,summary];
      if(!categories){
        add(title,[description||'',status,...shared]);
        continue;
      }
      const items=linked.items?.get(id)||[];
      const categoryNames=[...new Set([...categories,...items.map(({data})=>asText(data?.category)||'Other items')])];
      for(const [index,category] of categoryNames.entries()){
        const entries=items.filter(({data})=>(asText(data?.category)||'Other items')===category);
        if(!entries.length){
          if(!items.length&&index===0&&(description||shared.some(Boolean))){
            add(category,[compact(['Shared service details',description]),status,...shared]);
          }else{
            const detail=linked.itemFailures?.has(id)?'Could not load saved items.':'No items recorded.';
            add(category,['',items.length?'':status,'','','','','','',detail]);
          }
          continue;
        }
        for(const {data:item} of entries){
          add(category,[
            item.description,status,item.supplier||supplier||'',asText(item.quantity),item.unit||'',
            priced(item.currency,item.price),references,compact([personDate(item.deliveryDate),item.deliveryTime],' ')||schedule,
            compact([
              item.deliveryPoint,tagged('Customer confirmed:',item.customerConfirmed?'Yes':'No'),
              tagged('Supplier confirmed:',item.supplierConfirmed?'Yes':'No'),item.notes
            ],'\n')
          ]);
        }
      }
    }
    const rows=[],bands=new Map();
    for(const {title,items} of byType.values()){
      bands.set(rows.length,{title,count:items.length});
      for(const item of items)rows.push([rows.length+1,...item]);
    }
    return {rows,bands};
  }

  function flightSummary(flight){
    const flightNo=compact([flight?.airline,flight?.number],' ');
    return compact([
      flightNo,compact([flight?.from,flight?.to],' → '),flight?.date,
      compact([flight?.departure,flight?.arrival],'–'),
      flight?.booking&&'PNR '+flight.booking
    ]);
  }
  function crewRow({data:person},index){
    const immigration=person.immigration;
    const flags=immigrationCodes.filter(code=>immigration?.codes?.[code]||
      (code==='VISA'&&immigration?.visa)||(code==='OKTB'&&immigration?.oktb));
    const flights=(Array.isArray(person.flights)?person.flights:[]).map(flightSummary).filter(Boolean);
    return [
      index+1, person.name||'Unnamed crew', person.rank||'', person.nationality||'', personDate(person.dob),
      person.passport||'', personDate(person.passportExpiry), person.seamanBook||'', flights.join('\n'),
      compact([flags.join(', '),immigration?.notes],'\n')
    ];
  }
  function build(data,jobId,linked={}){
    const record=(data.jobs||[]).find(item=>item.id===jobId);
    if(!record)throw Error('Port Call not found');
    const job=record.data||{};
    const publicView=Boolean(data.public);
    const services=jobServices(data,jobId);
    const crewAvailable=!publicView&&Boolean(data.grant?.crewView)&&!linked.crewLoadFailed;
    const groups=[];
    if(crewAvailable){
      const crewServices=new Set(services.filter(service=>service.data?.type==='Crew Change').map(service=>service.id));
      const crew=(linked.people||[]).filter(person=>person.kind==='crew'&&Array.isArray(person.data?.serviceIds)&&person.data.serviceIds.some(id=>crewServices.has(id)));
      for(const [title,category] of [['On-signers',/^on[- ]?signers?$/i],['Off-signers',/^off[- ]?signers?$/i]]){
        groups.push({title,kind:'crew',columns,rows:crew.filter(person=>category.test(person.data.category)).map(crewRow)});
      }
    }
    const details=[
      ['Job No.',publicView?'':String(job.jobNo??'')],['Port / Terminal',job.port],['Principal',publicView?'':job.principal],
      ['ETA',dateTime(job.eta)],['ETD',publicView?'':dateTime(job.etd)],['PIC',publicView?'':job.pic]
    ].filter(([,value])=>Boolean(value));
    if(!publicView)groups.push({title:'Other services',kind:'services',columns:serviceColumns,...recordServiceRows(services,linked)});
    return {
      publicView,crewAvailable,crewLoadFailed:Boolean(linked.crewLoadFailed),groups,details,
      job:{vessel:job.vessel||'Unnamed vessel',jobNo:publicView?'':job.jobNo,status:job.status||''},
      generatedAt:new Date().toLocaleString('en-GB',{timeZone:'Asia/Bangkok',dateStyle:'medium',timeStyle:'short'})
    };
  }
  const emptyMessage=report=>report.publicView?'Sign in to view the crew list.':
    report.crewLoadFailed?'Could not load the crew list. Refresh and try again.':'Crew view permission is required to see the roster.';
  const reportNote=report=>compact([report.publicView?'PUBLIC SUMMARY':'','Updated '+report.generatedAt+' (Bangkok)']);
  const countLabel=count=>count+' '+(count===1?'person':'people');
  const groupCount=group=>group.kind==='crew'?countLabel(group.rows.length):group.rows.length+' '+(group.rows.length===1?'entry':'entries');
  const groupEmpty=group=>group.kind==='crew'?'No crew listed.':'No other services recorded.';
  function renderGroup(group){
    const {title,rows,columns:tableColumns}=group;
    const on=title==='On-signers';
    const id=group.kind==='services'?'hfsOtherServices':on?'hfsOnSigners':'hfsOffSigners';
    function renderRows(items,heading=''){
      return '<tbody>'+heading+items.map(row=>'<tr class="hfs-sheet-row">'+row.map((value,index)=>{
        const content=group.kind==='services'&&index===2&&hasCellValue(value)?
          '<span class="hfs-sheet-status" data-status="'+escape(value)+'">'+escape(value)+'</span>':
          hasCellValue(value)?escape(value):'<span class="hfs-cell-empty">—</span>';
        return index===1&&hasCellValue(value)?'<th scope="row">'+content+'</th>':'<td>'+content+'</td>';
      }).join('')+'</tr>').join('')+'</tbody>';
    }
    const body=group.bands?[...group.bands].map(([start,band])=>renderRows(
      rows.slice(start,start+band.count),
      '<tr class="hfs-service-band"><th scope="rowgroup" colspan="'+tableColumns.length+'"><span>'+escape(band.title)+'</span></th></tr>'
    )).join(''):renderRows(rows);
    return '<section class="hfs-grid-section '+(group.kind==='services'?'hfs-service-sheet':on?'on-signers':'off-signers')+'">'+
      '<h4 id="'+id+'">'+title+'<span>'+groupCount(group)+'</span></h4>'+
      (rows.length?'<div class="hfs-table-scroll" role="region" aria-labelledby="'+id+'" tabindex="0"><table><colgroup>'+
        tableColumns.map(column=>'<col style="width:'+(column.width/gridWidth*100)+'%">').join('')+'</colgroup><thead><tr>'+
        tableColumns.map(column=>'<th scope="col">'+escape(column.label)+'</th>').join('')+'</tr></thead>'+
        body+'</table></div>':'<p class="hfs-empty">'+groupEmpty(group)+'</p>')+'</section>';
  }
  const hasCellValue=value=>value!==''&&value!==null&&value!==undefined;
  function render(report){
    const {job}=report;
    return '<header class="hfs-report-vessel"><div class="hfs-vessel-title"><h2>'+escape(job.vessel)+'</h2>'+
      (job.status?'<span>'+escape(job.status)+'</span>':'')+'</div></header>'+
      (report.details.length?'<dl class="hfs-report-meta">'+report.details.map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+escape(value)+'</dd></div>').join('')+'</dl>':'')+
      '<div class="hfs-report-content">'+
      (report.groups.some(group=>group.rows.length)?'<p class="hfs-scroll-hint">Swipe the table to see all columns.</p>':'')+
      (report.crewAvailable?'<section class="hfs-report-crew"><h3>Crew change</h3>'+
        report.groups.filter(group=>group.kind==='crew').map(renderGroup).join('')+'</section>':'<p class="hfs-empty">'+emptyMessage(report)+'</p>')+
      report.groups.filter(group=>group.kind==='services').map(renderGroup).join('')+
      '<p class="hfs-report-note">'+escape(reportNote(report))+'</p></div>';
  }

  const paperWidth=842,paperHeight=595,inset=28,gridWidth=paperWidth-inset*2;
  const lineHeight=12,groupHeight=22,headingHeight=30,bandHeight=21,footerHeight=34;
  const colors={ink:'#173442',muted:'#486473',line:'#d2dfe6',header:'#10313f',on:'#e0f2ed',off:'#e7eef7'};
  const font=(size,bold=false)=>(bold?'bold ':'')+size+'px Arial, sans-serif';

  function wrap(ctx,value,max){
    return String(value).split(/\r?\n/).flatMap(paragraph=>{
      const lines=[];
      let line='';
      for(const word of paragraph.trim().split(/\s+/)){
        const joined=line?line+' '+word:word;
        if(ctx.measureText(joined).width<=max){line=joined;continue;}
        if(line)lines.push(line);
        line='';
        for(const char of word){
          if(line&&ctx.measureText(line+char).width>max){lines.push(line);line='';}
          line+=char;
        }
      }
      lines.push(line);
      return lines;
    });
  }
  function layout(report){
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.font=font(20,true);
    const title=wrap(ctx,report.job.vessel,gridWidth-(report.job.status?162:24));
    ctx.font=font(10,true);
    const status=report.job.status?wrap(ctx,report.job.status,125):[];
    const bannerHeight=Math.max(22*title.length+31,12*status.length+25);
    ctx.font=font(10);
    const meta=report.details.map(([key,value])=>({key,lines:wrap(ctx,value,gridWidth/3-20)}));
    const metaRows=[];
    for(let i=0;i<meta.length;i+=3){
      const cells=meta.slice(i,i+3);
      metaRows.push({cells,height:23+lineHeight*Math.max(...cells.map(cell=>cell.lines.length))});
    }
    const headerHeight=inset+bannerHeight+metaRows.reduce((height,row)=>height+row.height,0)+12+(report.crewAvailable?0:22);
    ctx.font=font(8,true);
    const groups=report.groups.map(group=>{
      ctx.font=font(8,true);
      const headings=group.columns.map(column=>wrap(ctx,column.label,column.width-12));
      const data=group.rows.map((row,index)=>{
        const cells=row.map((value,column)=>{
          ctx.font=font(9,column===1);
          return wrap(ctx,hasCellValue(value)?value:'—',group.columns[column].width-12);
        });
        return {cells,index,band:group.bands?.get(index),lineCount:Math.max(...cells.map(cell=>cell.length))};
      });
      return {...group,headings,data};
    });
    return {title,status,bannerHeight,metaRows,headerHeight,groups};
  }

  function paginate(groups,available){
    const pages=[[]];
    let remaining=available;
    const newPage=()=>{pages.push([]);remaining=available;};
    for(const group of groups){
      const groupSpace=groupHeight+headingHeight;
      const firstRowHeight=group.data.length?group.data[0].lineCount*lineHeight+11+(group.data[0].band?bandHeight:0):31;
      if(remaining<Math.min(groupSpace+firstRowHeight,available)&&pages.at(-1).length)newPage();
      let section={group,rows:[]};
      pages.at(-1).push(section);
      remaining-=groupSpace;
      if(!group.data.length){
        remaining-=8;
        continue;
      }
      for(const {cells,index,lineCount,band} of group.data){
        if(band){
          const bandBlock=group.data.slice(index,index+band.count)
            .reduce((height,row)=>height+row.lineCount*lineHeight+11,bandHeight);
          if(bandBlock>remaining&&bandBlock<=available-groupSpace){
            if(!section.rows.length)pages.at(-1).pop();
            newPage();
            section={group,rows:[]};
            pages.at(-1).push(section);
            remaining-=groupSpace;
          }
        }
        let offset=0;
        while(offset<lineCount){
          const bandSpace=band&&offset===0?bandHeight:0;
          const room=Math.floor((remaining-11-bandSpace)/lineHeight);
          if(room<1||(offset===0&&room<lineCount&&lineCount*lineHeight+11+bandSpace<=available-groupSpace)){
            newPage();
            section={group,rows:[]};
            pages.at(-1).push(section);
            remaining-=groupSpace;
            continue;
          }
          const take=Math.min(room,lineCount-offset),height=take*lineHeight+11;
          section.rows.push({cells:cells.map(cell=>cell.slice(offset,offset+take)),index,height,band:bandSpace?band.title:''});
          remaining-=height+bandSpace;
          offset+=take;
        }
      }
      remaining-=12;
    }
    return pages;
  }

  function draw(report,reportLayout,sections,{height=paperHeight,scale=3.5,page,numberOfPages}={}){
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(paperWidth*scale);
    canvas.height=Math.round(height*scale);
    const ctx=page&&window.HarborFlowVectorPdf?window.HarborFlowVectorPdf.captureContext(canvas):canvas.getContext('2d');
    ctx.scale(scale,scale);
    ctx.textBaseline='top';
    function fill(x,y,width,height,color){ctx.fillStyle=color;ctx.fillRect(x,y,width,height);}
    function text(value,x,y,{size=9,color=colors.ink,bold=false}={}){
      ctx.font=font(size,bold);
      ctx.fillStyle=color;
      ctx.fillText(String(value),x,y);
    }

    const {title,status,bannerHeight,metaRows,headerHeight}=reportLayout;
    fill(0,0,paperWidth,height,'#fff');
    fill(inset,inset,gridWidth,bannerHeight,colors.header);
    text('SUMMARY REPORT',inset+12,inset+9,{size:8,color:'#c0e1e4',bold:true});
    title.forEach((line,index)=>text(line,inset+12,inset+23+index*22,{size:20,color:'#fff',bold:true}));
    status.forEach((line,index)=>text(line,paperWidth-inset-137,inset+13+index*12,{size:10,color:'#e3f5f6',bold:true}));
    let y=inset+bannerHeight;
    for(const {cells,height:rowHeight} of metaRows){
      const width=gridWidth/3;
      fill(inset,y,gridWidth,rowHeight,'#f2f7fa');
      cells.forEach(({key,lines},index)=>{
        const x=inset+index*width+10;
        text(key,x,y+6,{size:8,color:colors.muted,bold:true});
        lines.forEach((line,i)=>text(line,x,y+17+i*lineHeight,{size:10}));
      });
      y+=rowHeight;
    }
    y=headerHeight;
    if(!report.crewAvailable)text(emptyMessage(report),inset,y-18,{color:colors.muted});
    for(const {group,rows} of sections){
      fill(inset,y,gridWidth,groupHeight,group.kind==='services'?'#e2ebef':group.title==='On-signers'?colors.on:colors.off);
      text(group.title,inset+8,y+6,{size:11,bold:true});
      text(groupCount(group),paperWidth-inset-58,y+7,{color:colors.muted});
      y+=groupHeight;
      if(!group.rows.length){
        text(groupEmpty(group),inset+8,y+6,{color:colors.muted});
        y+=31;
        continue;
      }
      drawRow(group.columns,group.headings,headingHeight,true,0);
      for(const row of rows){
        if(row.band){
          fill(inset,y,gridWidth,bandHeight,'#e3edf2');
          text(row.band,inset+8,y+5,{bold:true});
          y+=bandHeight;
        }
        drawRow(group.columns,row.cells,row.height,false,row.index);
      }
      y+=12;
    }
    fill(inset,height-27,gridWidth,0.6,colors.line);
    text(reportNote(report),inset,height-20,{size:8,color:colors.muted});
    if(page)text(page+' / '+numberOfPages,paperWidth-inset-30,height-20,{size:8,color:colors.muted});
    return canvas;

    function drawRow(tableColumns,cells,rowHeight,heading,index){
      fill(inset,y,gridWidth,rowHeight,heading?'#edf3f7':index%2?'#f7fafb':'#fff');
      let x=inset;
      cells.forEach((lines,column)=>{
        fill(x,y,0.6,rowHeight,colors.line);
        lines.forEach((line,i)=>text(line,x+6,y+6+i*lineHeight,{size:heading?8:9,bold:heading||column===1}));
        x+=tableColumns[column].width;
      });
      fill(x-0.6,y,0.6,rowHeight,colors.line);
      fill(inset,y+rowHeight-0.6,gridWidth,0.6,colors.line);
      y+=rowHeight;
    }
  }

  const safeName=report=>String(report.job.jobNo||report.job.vessel||'PORT-CALL').replace(/[\\/:*?"<>|\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,90);
  function createPdf(report){
    const exporter=window.HarborFlowVectorPdf;
    if(!exporter?.fromCanvases)throw Error('PDF exporter unavailable');
    const reportLayout=layout(report);
    const height=Math.max(paperHeight,reportLayout.headerHeight+footerHeight+140);
    const sections=paginate(reportLayout.groups,height-reportLayout.headerHeight-footerHeight);
    const pages=sections.map((section,index)=>draw(report,reportLayout,section,{height,page:index+1,numberOfPages:sections.length}));
    return {filename:'SERVICE SUMMARY - '+safeName(report)+'.PDF',blob:exporter.fromCanvases(pages,{width:paperWidth,height})};
  }
  function createImage(report){
    const reportLayout=layout(report);
    const total=reportLayout.groups.reduce((sum,group)=>sum+groupHeight+headingHeight+12+
      (group.data.length?group.data.reduce((height,row)=>height+row.lineCount*lineHeight+11+(row.band?bandHeight:0),0):31),0);
    const height=Math.max(290,reportLayout.headerHeight+total+footerHeight);
    const [sections]=paginate(reportLayout.groups,total+24);
    const canvas=draw(report,reportLayout,sections,{height,scale:Math.min(3.5,16000/height)});
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve({filename:'SERVICE SUMMARY - '+safeName(report)+'.PNG',blob}):reject(Error('Image exporter unavailable')),'image/png'));
  }
  const xmlEscape=value=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
    .replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));
  const columnName=index=>{let result='';for(let number=index+1;number;number=Math.floor((number-1)/26))result=String.fromCharCode(65+(number-1)%26)+result;return result;};
  function workbookRows(report){
    const rows=[];
    const merges=['A1:J1','A2:J2'];
    const add=(values,style=0)=>rows.push(values.map(value=>({value,style})));
    add(['SUMMARY REPORT'],2);
    add([report.job.vessel],1);
    const fields=[...report.details,...(report.job.status?[['Job status',report.job.status]]:[])];
    for(const field of fields)add(['',...field],4);
    if(!report.crewAvailable)add(['',emptyMessage(report)]);
    for(const group of report.groups){
      add([]);
      add(['',group.title,groupCount(group),...Array(columns.length-3).fill('')],2);
      if(group.rows.length){
        add(group.columns.map(column=>column.label),3);
        group.rows.forEach((row,index)=>{
          const band=group.bands?.get(index);
          if(band){
            const rowNumber=rows.length+1;
            add(['',band.title,...Array(columns.length-2).fill('')],3);
            merges.push('B'+rowNumber+':J'+rowNumber);
          }
          add(row,index%2?6:5);
        });
      }else add(['',groupEmpty(group)]);
    }
    add([]);
    add(['',reportNote(report)],4);
    return {rows,merges};
  }
  function zipStore(files){
    const encoder=new TextEncoder(),parts=[],central=[];let offset=0;
    const u16=value=>new Uint8Array([value&255,(value>>>8)&255]),u32=value=>new Uint8Array([value&255,(value>>>8)&255,(value>>>16)&255,(value>>>24)&255]);
    const table=Array.from({length:256},(_,index)=>{let value=index;for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;return value>>>0;});
    const crc32=bytes=>{let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;};
    for(const [name,content] of Object.entries(files)){
      const nameBytes=encoder.encode(name),data=typeof content==='string'?encoder.encode(content):content,crc=crc32(data);
      const local=[u32(0x04034b50),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(nameBytes.length),u16(0),nameBytes,data];
      parts.push(...local);const size=local.reduce((sum,item)=>sum+item.length,0);
      central.push(...[u32(0x02014b50),u16(20),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(nameBytes.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),nameBytes]);offset+=size;
    }
    const centralSize=central.reduce((sum,item)=>sum+item.length,0),count=Object.keys(files).length;
    return new Blob([...parts,...central,u32(0x06054b50),u16(0),u16(0),u16(count),u16(count),u32(centralSize),u32(offset),u16(0)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  function createExcel(report){
    return {filename:`SERVICE SUMMARY - ${safeName(report)}.XLSX`,blob:gridWorkbook(workbookRows(report),columns)};
  }
  function roomingWorkbook(values){
    const rows=values.map((row,i)=>row.map(value=>({value,style:!i?2:i%2?5:6})));
    return gridWorkbook({rows,merges:[]},[7,32,20,31,16,16,13,18,40].map(excelWidth=>({excelWidth})),'Rooming list');
  }
  function gridWorkbook({rows,merges},columns,name='Summary report'){
    const mergedCells=merges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('');
    const sheetRows=rows.map((row,rowIndex)=>{
      const cells=row.map(({value,style},index)=>{
        const ref=columnName(index)+(rowIndex+1);
        if(typeof value==='number')return '<c r="'+ref+'" s="'+style+'"><v>'+value+'</v></c>';
        return '<c r="'+ref+'" t="inlineStr" s="'+style+'"><is><t xml:space="preserve">'+xmlEscape(value)+'</t></is></c>';
      }).join('');
      const isCrewRow=row[0]?.style===5||row[0]?.style===6;
      const lineCount=isCrewRow?Math.max(...row.map(({value},index)=>String(value).split(/\r?\n/).reduce(
        (count,line)=>count+Math.max(1,Math.ceil(line.length/(columns[index].excelWidth-2))),0))):1;
      const height=isCrewRow?' ht="'+Math.min(409,6+lineCount*15)+'" customHeight="1"':'';
      return '<row r="'+(rowIndex+1)+'"'+height+'>'+cells+'</row>';
    }).join('');
    const sheetColumns=columns.map(({excelWidth},index)=>'<col min="'+(index+1)+'" max="'+(index+1)+'" width="'+excelWidth+'" customWidth="1"/>').join('');
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary report" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Arial"/></font>
    <font><b/><sz val="16"/><color rgb="FF10233D"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF334155"/><name val="Arial"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF10313F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEDF3F7"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF7FAFB"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2"><border/><border><left style="thin"><color rgb="FFD2DFE6"/></left><right style="thin"><color rgb="FFD2DFE6"/></right><top style="thin"><color rgb="FFD2DFE6"/></top><bottom style="thin"><color rgb="FFD2DFE6"/></bottom></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyAlignment="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyAlignment="1" applyFill="1" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`,
      'xl/worksheets/sheet1.xml':`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane xSplit="2" ySplit="2" topLeftCell="C3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${sheetColumns}</cols><sheetData>${sheetRows}</sheetData><mergeCells count="${merges.length}">${mergedCells}</mergeCells><pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`
    };
    files['xl/workbook.xml']=files['xl/workbook.xml'].replace('Summary report',name);
    if(!merges.length)files['xl/worksheets/sheet1.xml']=files['xl/worksheets/sheet1.xml'].replace('<mergeCells count="0"></mergeCells>','');
    return zipStore(files);
  }
  function saveDownload({filename,blob}){
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),300000);return filename;
  }
  function downloadPdf(report) {
    return saveDownload(createPdf(report));
  }
  async function download(report,format){
    const output=format==='xlsx'?createExcel(report):format==='png'?await createImage(report):createPdf(report);
    return saveDownload(output);
  }
  function downloadCrewDetails(values){
    const rows=values.map((row,i)=>row.map(value=>({value,style:!i?2:i%2?5:6})));
    const columns=[8,34,34,14,16,14,9,32,30,24,42].map(excelWidth=>({excelWidth}));
    saveDownload({filename:'Crew Details.xlsx',blob:gridWorkbook({rows,merges:[]},columns,'Crew Details')});
  }
  window.HarborFlowSummaryReport={downloadCrewDetails,roomingWorkbook,build,render,itemServices,createPdf,createExcel,createImage,downloadPdf,download};
})();

