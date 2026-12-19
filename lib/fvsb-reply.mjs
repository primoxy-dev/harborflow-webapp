const validId=value=>typeof value==='string'&&/^<[^<>\s\x00-\x1f]{1,360}@[^<>\s\x00-\x1f]{1,180}>$/.test(value);
export function replyThread(data){
  if(!validId(data?.messageId))return null;
  const ids=Array.isArray(data.references)?data.references.filter(validId):[];
  return {messageId:data.messageId,references:[...new Set(ids.filter(x=>x!==data.messageId))].slice(-15)};
}
export function threadHeaders(thread){
  const t=replyThread(thread);
  return t?['In-Reply-To: '+t.messageId,'References: '+[...t.references,t.messageId].join('\r\n ')]:[];
}
export const replySteps=['flight-reconfirm','flight-issue'];
export function flightReply(template,mail){
  if(!replySteps.includes(template))throw Error('Invalid flight step');
  const request=template==='flight-reconfirm'?
    'Kindly reconfirm the latest fare and flight availability as per the below. Please advise the ticketing deadline.':
    'Kindly issue the tickets as per the confirmed flight details below and send us the E-tickets and Travel Cue reference.';
  const quote=['----- Original Message -----','From: '+mail.from,mail.date?'Date: '+mail.date:'',
    'To: '+mail.to,mail.cc?'Cc: '+mail.cc:'','Subject: '+mail.subject].filter(Boolean).join('\n');
  return {to:mail.replyTo,cc:mail.replyCc,bcc:'',subject:/^re\s*:/i.test(mail.subject)?mail.subject:'RE: '+mail.subject,
    body:'Good day,\n\n'+request+'\n\nThank you.\n\n'+quote+'\n\n'+mail.body,reply:replyThread(mail)};
}
