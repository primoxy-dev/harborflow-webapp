export const workflowContacts = {
  inbound:'Inbound crew list · MEDIC',
  outbound:'Outbound crew list · MEDCO',
  flight:'Flight supplier',
  hotel:'Inbound hotel · MEDCO',
  transfer:'Ground transport',
  training:'Training cost reference',
  vessel:'Onboard crew change briefing',
  emergency:'Emergency coordination',
  television:'TrueVisions renewal'
};

export const preparationChecklist = [
  ['inbound','Receive inbound list from MEDIC','inbound'],
  ['outbound','Receive outbound list from MEDCO','outbound'],
  ['date','Verify the helicopter travel date'],
  ['direction','Separate on-signers and off-signers'],
  ['class','Classify Crew, Visitor and SE'],
  ['documents','Review nationalities and identity documents'],
  ['services','Identify required services'],
  ['owner','Assign the Operations PIC'],
  ['captain','Notify the captain with rotation details']
];

export const serviceWorkflow = {
  Flight:[
    ['list','Verify crew list and the travel date'],
    ['number','Record the flight booking number'],
    ['request','Prepare booking request and confirm supporting documents'],
    ['options','Review flight options and prices'],
    ['terms','Review change and cancellation terms'],
    ['ticket','Record e-ticket and booking reference'],
    ['send','Send ticket to personnel'],
    ['manifest','Send helicopter manifest to personnel']
  ],
  Hotel:[
    ['identity','Check personnel type and nationality'],
    ['preference','Confirm hotel requirements'],
    ['payer','Assign booking and room-charge responsibility'],
    ['stay','Check check-in and check-out dates'],
    ['rooming','Send the rooming list'],
    ['meals','Confirm meal policy'],
    ['transfer','Verify airport transfer'],
    ['notify','Send accommodation details to personnel'],
    ['reconcile','Check accommodation costs and payer']
  ],
  Transportation:[
    ['route','Check pickup point, route and destination'],
    ['pickup','Confirm vehicle and pickup schedule'],
    ['notify','Share transfer details with personnel']
  ],
  Training:[
    ['request','Capture training requirement'],
    ['provider','Contact the training provider'],
    ['quote','Obtain course quotation'],
    ['hotel-flight','Collect hotel and flight costs'],
    ['notify','Notify course attendees'],
    ['certificate','Follow up and file the certificate']
  ],
  Medical:[
    ['request','Receive routine medical request'],
    ['identity','Confirm supporting identity document'],
    ['company-form','Confirm company form'],
    ['notify','Notify personnel of the appointment'],
    ['handover','Deliver documents to the client securely']
  ]
};

export const emergencyWorkflow = [
  ['received','Record emergency notification'],
  ['coordinate','Coordinate assistance and transport'],
  ['facility','Record the facility selected for the incident'],
  ['followup','Follow up on incident status'],
  ['notify','Notify relevant contacts'],
  ['outcome','Record the response outcome']
];

export const thaiInboundCrewChecklist = [
  ['Preparation','identity','ตรวจสอบข้อมูลและเอกสารประจำตัว'],
  ['Preparation','date','ยืนยัน Crew Rotation Date'],
  ['Flight','request','ส่งคำขอจองตั๋วให้ Travel Cue'],
  ['Flight','number','กำหนด Booking Running Number'],
  ['Flight','verify','ตรวจสอบเที่ยวบินก่อนขึ้นเรือ'],
  ['Flight','terms','ตรวจสอบราคาและเงื่อนไขยกเลิก'],
  ['Flight','ticket','รับและแนบ E-ticket'],
  ['Hotel','request','ส่งข้อมูลจองโรงแรม'],
  ['Hotel','room','ยืนยัน Room Booking'],
  ['Hotel','meal','ตรวจสอบผู้รับผิดชอบค่าอาหาร'],
  ['Transportation','pickup','ยืนยันรถรับส่งและจุดนัดหมาย'],
  ['Final Check','manifest','ตรวจสอบและแนบ Helicopter Manifest'],
  ['Final Check','send','ส่งรายละเอียดการเดินทางให้ลูกเรือ'],
  ['Final Check','captain','แจ้งกัปตันและผู้เกี่ยวข้อง']
];

export const trueVisionsWorkflow = [
  ['expiry','Check the service expiry before the renewal month'],
  ['provider','Contact the provider for renewal'],
  ['invoice','Record charges after receiving the invoice'],
  ['next','Verify the next annual renewal']
];
