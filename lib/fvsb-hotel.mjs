// Drafts use the configured contacts. No guest or billing data lives in the templates.
export function hotelDraft({booking,guest,monthly,month,contact,policy,cc=''}) {
  const b=booking||{}, d=b.details||{}, name=guest?.name||'[Guest]';
  const vendor=b.vendor||'[Hotel]';
  const to=contact?.email||'';
  if(monthly){
    const period=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
    return {to,cc,subject:'SUKSAN SALAMANDER : Rooms Booking at Kantary Hotel for FPSO Ventures crew - '+period,
      body:['Dear Khun '+(contact?.name||'[Coordinator]')+',',
        'Kindly book the rooms at Kantary hotel for FPSO Ventures crew who will be onboard the vessel in '+period+' as per the below details.',
        monthly.map(row=>row.map(v=>String(v??'').replace(/[\r\n\t]/g,' ')).join('\t')).join('\n'),
        'Meal allowance: '+(d.meal||'[confirm amount and responsible party]')].join('\n\n')};
  }
  const park=/park\s*(nine|9)/i.test(vendor), western=/best western|nada/i.test(vendor), sindhorn=/สินธร|sindhorn/i.test(vendor);
  const hotel=park?'The Park Nine Hotel Suvarnabhumi':western?'Best Western Nada Don Mueang Airport Hotel':sindhorn?'Sindhorn Midtown Hotel':vendor;
  const subject=park?'Gulf Agency Company (Thailand) Ltd. / Room booking at The Park Nine Hotel':
    western?"Room booking at Best Western hotel for FVSB's crews on "+[d.checkIn,d.checkOut].join(' - '):
    'Booking '+hotel+' : FSO Suksan Salamander - '+name;
  const request=park?'Please reserve one shuttle seat to Suvarnabhumi Airport on '+d.checkOut+' at [time].':
    western?'Please arrange Box Breakfast and a shuttle seat to Don Mueang Airport on '+d.checkOut+' at [time].':
    sindhorn?'Please do not collect any deposit for our booking.\nBooker: [IHG reference]':'';
  const meals=d.meal||(policy?.limit!=null?'THB '+(policy.limit/100).toLocaleString('en-US')+' / Day / Pax':'[confirm meal policy]');
  return {to,cc,subject,body:['Dear reservation,',
    'Kindly arrange 1 '+(d.room||((park||western)?'single superior':'single'))+' room at '+hotel+' as per the following details.',
    'Guest Name: '+name,'Check in: '+[d.checkIn,d.inTime].join(' ')+'\nCheck out: '+[d.checkOut,d.outTime].join(' ')+' · [flight details]',
    request,'Room '+(park?'without breakfast':'with breakfast')+'. Food and non-alcoholic drinks: '+meals+'.',
    "Alcohol, laundry, telephone and mini bar are for the guest's account.",
    'PLEASE ISSUE INVOICE TO:\n[Company, address and tax ID]','Billing delivery address:\n[Delivery details and PIC]',
    'The invoice settlement will be made by us as usual.','Appreciate your kind confirmation.'].filter(Boolean).join('\n\n')};
}
export function formattedBody(text){
  const safe=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return '<html><body style="font:14px Arial;color:#17273b">'+text.split(/\r?\n\r?\n/).map(p=>{
    if(!p.startsWith('No.\t'))return '<p'+(/^(Please arrange Box|Please reserve|Meal allowance|Billing delivery)/.test(p)?' style="background:#fff190"':'')+'>'+safe(p).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/__(.+?)__/g,'<i>$1</i>').replace(/~~(.+?)~~/g,'<u>$1</u>').replaceAll('\n','<br>')+'</p>';
    return '<table cellspacing="0" cellpadding="5" style="border-collapse:collapse">'+p.split('\n').map((line,i)=>'<tr>'+line.split('\t').map((v,j)=>'<td style="border:1px solid #9ba9b7;'+(i?'':'color:white;background:'+(j===7?'#bc1c21':'#216599'))+'">'+safe(v)+'</td>').join('')+'</tr>').join('')+'</table>';
  }).join('')+'</body></html>';
}
