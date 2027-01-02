import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source=await readFile(new URL('../document-import.js',import.meta.url),'utf8');
function createReader(){
  const context={window:{},structuredClone,Date,console};
  vm.runInNewContext(source,context);
  return context.window.HarborFlowDocumentImport;
}
const reader=createReader();

test('mixed upload type detection uses document markers and leaves uncertain files for review',()=>{
  assert.equal(reader.detectDocumentType('PASSPORT / Surname / Given names / Date of birth'),'passport');
  assert.equal(reader.detectDocumentType("SEAFARER'S IDENTIFICATION AND RECORD BOOK"),'seamanBook');
  assert.equal(reader.detectDocumentType('E-TICKET · PNR ZXCVBN · FLIGHT TG 402 · Passport number on file'),'flightTicket');
  assert.equal(reader.detectDocumentType('P<PHLDEMO<<CREW\nSEAMAN BOOK NO: X1234567'),'passport');
  assert.equal(reader.detectDocumentType('P<PHLDEMO<<CREW\nITINERARY FLIGHT TG 402'),'');
  assert.equal(reader.detectDocumentType('DEMO CREW · JOB 123456 · 2026'),'');
});

test('automatic crew import fills blank fields and flags conflicts and uncertain values',()=>{
  const result={type:'passport',confidence:72,nameNeedsTitle:true,
    fields:{name:'ALEX MORGAN',passport:'CD1234567',dob:'1990-04-12',nationality:'CROATIAN'}};
  const {person}=reader.applyToPerson({passport:'AB1234567'},result,{auto:true});
  assert.equal(person.name,'ALEX MORGAN');
  assert.equal(person.dob,'1990-04-12');
  assert.equal(person.passport,'AB1234567');
  const flags=person.documentChecks.passport.fieldsToCheck;
  assert.equal(flags.name.reason,'Title could not be read');
  assert.equal(flags.dob.reason,'Low reading confidence');
  assert.equal(flags.passport.reason,'Differs from the document');
  assert.equal(flags.passportExpiry.reason,'Field could not be read');
});

test('automatic flight import keeps warnings on other flights and clears them on a clearer read',()=>{
  const first={type:'flightTicket',confidence:68,flight:{airline:'TG',number:'402',date:'26SEP',from:'CGK',to:'BKK'}};
  const second={type:'flightTicket',confidence:94,flight:{airline:'TG',number:'403',date:'29SEP',from:'BKK',to:'CGK'}};
  const a=reader.applyToPerson({},first,{auto:true}).person;
  const b=reader.applyToPerson(a,second,{auto:true}).person;
  assert.equal(b.flights.length,2);
  assert.equal(b.documentChecks.flightTicket.fieldsToCheck['flight.0.number'].value,'402');
  const c=reader.applyToPerson(b,{...first,confidence:92},{auto:true}).person;
  assert.equal(c.flights.length,2);
  assert.equal(Object.keys(c.documentChecks.flightTicket.fieldsToCheck).length,0);
});

test('template values fill missing fields without overwriting existing values',()=>{
 const result=reader.applyTemplateValues({fields:{passport:'Z1234567'}},{passport:'Z7654321',dob:'20 OCT 1990',nationality:'PHILIPPINES'});
 assert.equal(result.fields.passport,'Z1234567');assert.equal(result.fields.dob,'1990-10-20');assert.equal(result.fields.nationality,'FILIPINO');assert.ok(result.extractionWarnings.length);
});
test('template rejects malformed document numbers and dates',()=>{
 const result=reader.applyTemplateValues({fields:{}},{passport:'NOTNUMBER',dob:'31 FEB 2020'});
 assert.equal(result.fields.passport,undefined);assert.equal(result.fields.dob,undefined);
});

test('multilingual Croatian labels are not treated as names or passport values',()=>{
  const result=reader.extractFromText('passport',[
    'REPUBLIC OF CROATIA',
    'Country code / Passport No. / Passeport N',
    'PASSPORT P HRV 012345678',
    'Prezime/Sumame/Nom',
    'HORVAT',
    'Ime/Given name/Prénom',
    'MARKO',
    'Drzavljanstvo/Nationality/Nationalité',
    'HRVATSKO',
    'Date of birth/Date de naissance',
    '12.04.1990.',
    'Spol/Sex/Sexe Mjesto/Place of birth',
    'M SPLIT',
    'Date of expiry/Date d expiration',
    '11.04.2032.'
  ].join('\n'),90);
  assert.equal(result.fields.name,'MR. MARKO HORVAT');
  assert.equal(result.fields.passport,'012345678');
  assert.equal(result.fields.nationality,'CROATIAN');
  assert.equal(result.fields.dob,'1990-04-12');
  assert.equal(result.fields.passportExpiry,'2032-04-11');
});

test('a previous passport label cannot supply the current document number',()=>{
  const result=reader.extractFromText('passport','Surname\nKHAN\nGiven Names\nALI\nSex\nM\nPrevious Passport Number\nAB1234567');
  assert.equal(result.fields.name,'MR. ALI KHAN');
  assert.equal(result.fields.passport,'');
});

test('passport document number cannot be an alphabetic surname',()=>{
  const result=reader.extractFromText('passport','PASSPORT\nP\nSurname\nMORGAN\nGiven Names\nALEX\nSex\nM');
  assert.equal(result.fields.passport,'');
});

test('machine-readable birth dates repair OCR O only when the check digit agrees',()=>{
  const result=reader.extractFromText('passport',[
    'P<HRVHORVAT<<MARKO<<<<<<<<<<<<<<<<<<<<<<<<<',
    'L898902C36HRV74O8122M3211142<<<<<<<<<<<<<<08'
  ].join('\n'));
  assert.equal(result.fields.dob,'1974-08-12');
  assert.equal(result.machineChecks[1],true);
});

test('reconciles printed names across crops instead of accepting a truncated labelled value',()=>{
  const mrz='P<HRVHORVAT<<MARKO<<<<<<<<<<<<<<<<<<<<<<<<<\nL898902C36HRV74O8122M3211142<<<<<<<<<<<<<<08';
  const source=reader.reconcilePassportSources([
    {text:`22 ~ MARKO 3 XY\nHORVAT\n${mrz}`,confidence:65},
    {text:`Surname\nHORVAT\nGiven Names\nARKO\n${mrz}`,confidence:75}
  ]);
  const result=reader.extractFromText('passport',source.text,source.confidence);
  assert.equal(result.fields.name,'MR. MARKO HORVAT');
});

test('repairs a filler misread between MRZ surname and given names using the printed values',()=>{
  const source=reader.reconcilePassportSources([
    {text:'Given Names\nMARKO\nHORVAT\nP<HRVHORVAT<K<MARKO<LLLLLLLLLLLLLLLLLLLLLLKL\nL898902C36HRV74O8122M3211142<<<<<<<<<<<<<<08',confidence:65}
  ]);
  const result=reader.extractFromText('passport',source.text,source.confidence);
  assert.equal(result.fields.name,'MR. MARKO HORVAT');
});

test('reconciliation never borrows names from a different passport number',()=>{
  const source=reader.reconcilePassportSources([
    {text:'Surname\nHORVAT\nGiven Names\nMARKO\nP<HRVHORVAT<<MARKO<<<<<<<<<<<<<<<<<<<<<<<<<\nL898902C36HRV74O8122M3211142<<<<<<<<<<<<<<08',confidence:95},
    {text:'Surname\nNOVAK\nGiven Names\nIVAN\nP<HRVNOVAK<<IVAN<<<<<<<<<<<<<<<<<<<<<<<<<<\nAB12345670HRV9001011M3012315<<<<<<<<<<<<<<',confidence:20}
  ]);
  assert.equal(reader.extractFromText('passport',source.text).fields.name,'MR. MARKO HORVAT');
});

test('invalid calendar dates cannot silently roll over to a different month',()=>{
  assert.equal(reader.parseDate('31/02/2030'),'');
  assert.equal(reader.parseDate('01/00/2030'),'');
});

test('reuses one OCR worker for multiple reads within a document and releases it',async()=>{
  const calls={created:0,recognized:0,terminated:0,modes:[]};
  const session={window:{Tesseract:{async createWorker(){
    calls.created++;
    return {async setParameters(parameters){calls.modes.push(parameters.tessedit_pageseg_mode);},async recognize(){calls.recognized++;return {data:{text:'PASSPORT NO: Z1234567\nGIVEN NAMES: ARJUN\nSURNAME: KUMAR\nSEX: M',confidence:95}};},async terminate(){calls.terminated++;}};
  }}},document:{querySelector(){return {};}},structuredClone,Date,console};
  vm.createContext(session);vm.runInContext(source,session);
  const result=await session.window.HarborFlowDocumentImport.read({name:'passport.png',type:'image/png',size:1},'passport');
  assert.equal(result.fields.passport,'Z1234567');
  assert.deepEqual(calls,{created:1,recognized:2,terminated:1,modes:['6','6']});
  const batch=session.window.HarborFlowDocumentImport.createBatchReader();
  await batch.read({name:'first.png',type:'image/png',size:1},'passport');
  await batch.read({name:'second.png',type:'image/png',size:1},'passport');
  await batch.close();
  assert.deepEqual(calls,{created:2,recognized:6,terminated:2,modes:['6','6','6','6','6','6']});
});

test('reads a machine-readable passport and validates its check digits',()=>{
  const result=reader.extractFromText('passport',[
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F1204159ZE184226B<<<<<10'
  ].join('\n'));
  assert.equal(result.fields.name,'MS. ANNA MARIA ERIKSSON');
  assert.equal(result.sex,'F');
  assert.equal(result.fields.passport,'L898902C3');
  assert.equal(result.fields.nationality,'UTO');
  assert.equal(result.fields.dob,'1974-08-12');
  assert.equal(result.fields.passportExpiry,'2012-04-15');
  assert.deepEqual([...result.machineChecks],[true,true,true]);
});

test('formats passport name by sex and maps passport nationality to the dropdown value',()=>{
  const result=reader.extractFromText('passport',[
    'P<THASOMCHAI<<ANAN<KIT<<<<<<<<<<<<<<<<<<<<',
    'AB12345670THA9001011M3012315<<<<<<<<<<<<<<'
  ].join('\n'));
  assert.equal(result.fields.name,'MR. ANAN KIT SOMCHAI');
  assert.equal(result.fields.nationality,'THAI');
  assert.equal(result.nameNeedsTitle,false);
  assert.equal(reader.nationalityChoice('PHL'),'FILIPINO');
  assert.equal(reader.nationalityChoice('THAILAND'),'THAI');
});

test('an uncertain passport sex requires title choice and does not fill the name',()=>{
  const result=reader.extractFromText('passport','GIVEN NAMES: ALEX KIM\nSURNAME: MORGAN\nNATIONALITY: THAILAND\nPASSPORT NO: AA1234567\nDATE OF EXPIRY: 01 JAN 2030',94);
  assert.equal(result.nameNeedsTitle,true);
  assert.equal(result.nameWithoutTitle,'ALEX KIM MORGAN');
  const applied=reader.applyToPerson({},result);
  assert.equal(applied.person.name,undefined);
  assert.match(applied.warnings.join('\n'),/MR\. หรือ MS\./);
});

test('repairs an Indian passport MRZ with OCR filler and a Z read as 2',()=>{
  const result=reader.extractFromText('passport',[
    'REPUBLIC OF INDIA',
    'sm Sumame',
    'io KUMAR',
    'ft Ar / Gvenomet) ad',
    'Wd ARJUN DEV 08',
    'P<INDKUMAR<<ARJUNKDEV<CLLLLLLLLLLLLLLLLLLK',
    '21234567<1IND9001011M3012316<<<<<<<<<<<<<<<<'
  ].join('\n'),57);
  assert.equal(result.fields.name,'MR. ARJUN DEV KUMAR');
  assert.equal(result.fields.passport,'Z1234567');
  assert.equal(result.fields.nationality,'INDIAN');
  assert.equal(result.fields.dob,'1990-01-01');
  assert.equal(result.fields.passportExpiry,'2030-12-31');
  assert.deepEqual([...result.machineChecks],[true,true,true]);
});

test('reads Indian Given Name(s) before Surname from the printed passport fields',()=>{
  const result=reader.extractFromText('passport',[
    'REPUBLIC OF INDIA',
    'Surname: SWAMY',
    'Given Name(s): SREENATH NARAYANA',
    'Nationality: INDIAN',
    'Passport No: Z6975453',
    'Date of Birth: 30/10/1986',
    'Sex: M',
    'Date of Expiry: 05/09/2032'
  ].join('\n'),92);
  assert.equal(result.fields.name,'MR. SREENATH NARAYANA SWAMY');
});

test('restores spaces in a noisy Indian MRZ name from a matching document filename',()=>{
  const result=reader.extractFromText('passport',[
    'REPUBLIC OF INDIA',
    'P<INDSWAMY<<SREENATHKNARAYANAS<<<<<<<<<<<<<<',
    'Z6975453<4IND8610304M3209055<<<<<<<<<<<<<<24'
  ].join('\n'),57,'1.MR. SREENATH NARAYANA SWAMY - PASSPORT.pdf');
  assert.equal(result.fields.name,'MR. SREENATH NARAYANA SWAMY');
});

test('recovers the Indian passport name when printed labels and MRZ separators are misread',()=>{
  const text=[
    'REPUBLIC OF INDIA',
    'SWAMY',
    'fermt am SP / Given Namels',
    'rs AW SREENATH NARAYANA',
    'Date of Birth fo / Sex',
    'Bb amam Ba dha FT',
    'se sumame',
    'SWAMY',
    'feat Given Nomet) 32',
    'SREENATH NARAYANA iS |',
    'fi / Date of Birth fis',
    '30/10/1986 HM =',
    'P<INDSWAMY<<SREENATHKNARAYANAS<CLLLLLLLLLRLK',
    '26975453<4INDB610304M320905505C4069336622<24'
  ].join('\n');
  const result=reader.extractFromText('passport',text,44,'passport-scan.pdf');
  assert.equal(result.fields.name,'MR. SREENATH NARAYANA SWAMY');
  assert.equal(result.fields.dob,'1986-10-30');
});

test('printed surname, given names and middle name override a noisy MRZ name',()=>{
  const result=reader.extractFromText('passport',[
    'Apelyido/Surname',
    'ALPHA',
    'Pangalan/Given names',
    'BRAVO',
    'Panggitnang apelyido/Middle name',
    'CHARLIE',
    'Nasyonalidad/Nationality',
    'FILIPINO',
    'Kasarian/Sex',
    'M',
    'P<PHLALPHA<<BRAVOLLLLLLLLLLLLLLLLLLLLLLLL<<<',
    'X00000000PHL9001011M3012315<<<<<<<<<<<<<<'
  ].join('\n'),95);
  assert.equal(result.fields.name,'MR. BRAVO CHARLIE ALPHA');
  assert.equal(result.fields.nationality,'FILIPINO');
  assert.doesNotMatch(result.fields.name,/[LK]{8,}/);
});

test('an unclear short printed name field is corrected from its matching MRZ field',()=>{
  const result=reader.extractFromText('passport',[
    'Surname: AZ',
    'Given names: BRAVO',
    'Middle name: CHARLIE',
    'Sex: M',
    'P<PHLECHO<<BRAVOLLLLLLLLLLLLLLLLLLLLLLL<<<',
    'X00000000PHL9001011M3012315<<<<<<<<<<<<<<'
  ].join('\n'),95);
  assert.equal(result.fields.name,'MR. BRAVO CHARLIE ECHO');
  assert.match(result.extractionWarnings.join(' '),/MRZ field was used to correct it/);
});

test('fills blank passport fields, warns on expiry, and never overwrites a conflict',t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,10)});
  const reader=createReader();
  const result=reader.extractFromText('passport','Passport No: X1234567\nDate of Expiry: 01 JAN 2027',93);
  result.fileName='passport.jpg';
  const applied=reader.applyToPerson({passport:'KEEP-ME'},result);
  assert.equal(applied.person.passport,'KEEP-ME');
  assert.equal(applied.person.passportExpiry,'2027-01-01');
  assert.match(applied.warnings.join('\n'),/ต่างจากไฟล์/);
  assert.match(applied.warnings.join('\n'),/ไม่เกิน 6 เดือน/);
  assert.equal(applied.person.documentChecks.passport.status,'warning');
  t.mock.timers.setTime(Date.UTC(2027,0,2));
  const expired=reader.applyToPerson({},result);
  assert.match(expired.warnings.join('\n'),/Passport หมดอายุแล้ว/);
  assert.doesNotMatch(expired.warnings.join('\n'),/ไม่เกิน 6 เดือน/);
});

test('reads a seaman book number and adds the missing expiry field',()=>{
  const result=reader.extractFromText('seamanBook','SEAMAN BOOK NO: SB123456\nVALID UNTIL: 01 JAN 2030',95);
  const applied=reader.applyToPerson({},result);
  assert.equal(applied.person.seamanBook,'SB123456');
  assert.equal(applied.person.seamanBookExpiry,'2030-01-01');
  assert.ok(applied.changes.includes('Seaman book expiry'));
});

test('reads an Indian CDC when OCR places both labels before both dates',()=>{
  const result=reader.extractFromText('seamanBook',[
    'GOVERNMENT OF INDIA',
    'Name of Seafarer in ful WME, Wem cocne,. MUM 246810 b',
    '| KUMAR ARJUN DEV. 4 iq coi, MUMBAI',
    'Date of issue Date of expiry',
    '17/12/2020 16/12/2030',
    'Date of birth 01/01/1990',
    'Nationality INDIAN'
  ].join('\n'),42);
  assert.equal(result.fields.name,'ARJUN DEV KUMAR');
  assert.equal(result.fields.seamanBook,'MUM246810');
  assert.equal(result.fields.seamanBookExpiry,'2030-12-16');
});

test('reads CDC No. and matches surname-first Indian renewal scan without trusting sideways noise',()=>{
  const result=reader.extractFromText('seamanBook',[
    'BR EEE 258132: |B=ES',
    'GOVERNMENT OF INDIA',
    'Name of Seafarer in full Ah. wwm/cocne, MUM 135604',
    'SWAMY SREENATH NARAYANA a ot Port of issue MUMBAI',
    'Date of issue Date of expiry',
    '17/12/2016 16/12/2026',
    'SPACE FOR RENEWAL STICKER',
    'a period of Ten years with effect from 21/09/2026'
  ].join('\n'),43);
  assert.equal(result.fields.name,'SREENATH NARAYANA SWAMY');
  assert.equal(result.fields.seamanBook,'MUM135604');
  assert.equal(result.fields.seamanBookExpiry,'');
  assert.match(result.extractionWarnings.join(' '),/confirm the new expiry date/);
});

test('finds Indian CDC name when OCR splits the label, number and name across lines',()=>{
  const result=reader.extractFromText('seamanBook',[
    'GOVERNMENT OF INDIA',
    'Name of Seafarer in ful',
    'sds sem cocne. MUM 135604',
    'MUMBAI',
    'SWAMY SREENATH NARAYANA o_o'
  ].join('\n'),50);
  assert.equal(result.fields.name,'SREENATH NARAYANA SWAMY');
  assert.equal(result.fields.seamanBook,'MUM135604');
});

test('reads the Filipino SRB number from the labelled top-right field',()=>{
  const result=reader.extractFromText('seamanBook','REPUBLIC OF THE PHILIPPINES\nMARITIME INDUSTRY AUTHORITY\nSRB NO. A0578403',94);
  assert.equal(result.fields.seamanBook,'A0578403');
});

test('reads the Filipino seaman book number from the lower legacy field',()=>{
  const result=reader.extractFromText('seamanBook','REPUBLIC OF THE PHILIPPINES\nNAME\nSAMPLE CREW\n1358735\nC1271467',94);
  assert.equal(result.fields.seamanBook,'C1271467');
});

test('treats FILIPINO and PHILIPPINES as the same seaman book profile',()=>{
  const filipino=reader.extractFromText('seamanBook','FILIPINO\nSEAMAN NAME: ALPHA B. CHARLIE\nSRB NO. A0578403',94);
  const philippines=reader.extractFromText('seamanBook','PHILIPPINES\nSEAMAN NAME: ALPHA B. CHARLIE\nSRB NO. A0578403',94);
  assert.equal(filipino.fields.name,'ALPHA CHARLIE');
  assert.equal(filipino.fields.seamanBook,'A0578403');
  assert.equal(filipino.matchStrategy,'given-surname');
  assert.deepEqual(filipino.fields,philippines.fields);
});

test('scores an upright combined Passport and Seaman Book scan above unreadable sideways OCR',()=>{
  const sideways=reader.documentSignal('passport','mw | ll | 11',28);
  const upright=reader.documentSignal('passport',[
    'PASSPORT',
    'P<PHLALPHA<<BRAVO<<<<<<<<<<<<<<<<<<<<<<<<',
    'X12345670PHL9001011M3012315<<<<<<<<<<<<<<',
    'REPUBLIC OF THE PHILIPPINES',
    'MARITIME INDUSTRY AUTHORITY',
    'SRB NO. A0578403'
  ].join('\n'),88);
  assert.ok(upright>sideways);
});

test('merges Passport and Seaman Book fields from a combined scan without changing the requested name',()=>{
  const passport=reader.extractFromText('passport','P<PHLALPHA<<BRAVO<<<<<<<<<<<<<<<<<<<<<<<<\nX12345670PHL9001011M3012315<<<<<<<<<<<<<<',90);
  const seaman=reader.extractFromText('seamanBook','PHILIPPINES\nSEAMAN NAME: BRAVO ALPHA\nSRB NO. A0578403',90);
  const combined=reader.mergeCombinedResults('passport',passport,seaman);
  assert.equal(combined.fields.name,passport.fields.name);
  assert.equal(combined.fields.passport,passport.fields.passport);
  assert.equal(combined.fields.seamanBook,seaman.fields.seamanBook);
});

test('checks the lower-right identity page first in a combined document scan',()=>{
  assert.deepEqual({...reader.combinedIdentityRegions()[0]},{x:.42,y:.58,width:.44,height:.415});
});

test('checks the lower-left passport data page first in a combined document scan',()=>{
  assert.deepEqual({...reader.combinedPassportRegions()[0]},{x:0,y:.56,width:.42,height:.42});
});

test('keeps the labelled Filipino seaman book number below the numeric MARINA number',()=>{
  const result=reader.extractFromText('seamanBook','REPUBLIC OF THE PHILIPPINES\nNAME\nRUEL L. EPE\n1358735\nC1271467',94);
  assert.equal(result.fields.seamanBook,'C1271467');
});

test('reconciles noisy combined-scan passport fields with a valid MRZ',()=>{
  const result=reader.reconcileCombinedPassportFields(
    {surname:'BREEN',given:'RUE',middle:'LABANDERO'},
    {surname:'EPE',given:'KRUEL',checks:[true,true,true]}
  );
  assert.deepEqual({...result},{surname:'EPE',given:'RUEL',middle:'LABANDERO'});
});

test('uses only Filipino given name and surname from a legacy seaman book',()=>{
  const result=reader.extractFromText('seamanBook','REPUBLIC OF THE PHILIPPINES\nNAME\nALPHA B. CHARLIE\nC1271467',94);
  assert.equal(result.fields.name,'ALPHA CHARLIE');
  assert.equal(result.matchStrategy,'given-surname');
});

test('uses only Filipino given name and surname from the new SRB name order',()=>{
  const result=reader.extractFromText('seamanBook','REPUBLIC OF THE PHILIPPINES\nSRB NO. A0578403\nNAME (Last Name, First Name, Middle Name)\nCHARLIE, ALPHA BRAVO',94);
  assert.equal(result.fields.name,'ALPHA CHARLIE');
});

test('creates a flight row from a ticket without replacing existing flights',()=>{
  const result=reader.extractFromText('flightTicket','PASSENGER NAME: DEMO CREW\nFLIGHT: TG 123\nBKK - HKT\n21 OCT 2026\n08:30 09:50\nPNR: DEMO1',96);
  assert.equal(result.fields.name,'DEMO CREW');
  const applied=reader.applyToPerson({flights:[{airline:'SQ',number:'711'}]},result);
  assert.equal(applied.person.flights.length,2);
  assert.deepEqual({...applied.person.flights[1]}, {airline:'TG',number:'123',date:'21OCT',from:'BKK',to:'HKT',departure:'08:30',arrival:'09:50',booking:'DEMO1'});
});

test('reads an Amadeus marine travel ticket and matches surname-first traveler names',()=>{
  reader.setFlightCodeData({
    airlines:[['PR','PHILIPPINE AIRLINES','','PHILIPPINES']],
    airports:[['MNL','NINOY AQUINO INTERNATIONAL AIRPORT','PASAY','PH'],['BKK','SUVARNABHUMI AIRPORT','BANGKOK','TH']]
  });
  const result=reader.extractFromText('flightTicket',[
    'Your trip Booking ref: 5GIPCV Document Issue Date: 22 October 2026',
    'Traveler EPE/RUEL LABANDERO Agency GLOBAL MARINE TRAVEL',
    'Monday 26 October 2026 Philippine Airlines PR 736',
    'Departure 26 October 16:10 Manila, (Ninoy Aquino Intl) (+) Terminal: 1',
    'Arrival 26 October 18:45 Bangkok, (Suvarnabhumi Intl) (+)',
    'Duration 03:35 (Non stop)'
  ].join(' '),96);
  assert.equal(result.fields.name,'RUEL LABANDERO EPE');
  assert.deepEqual({...result.flight},{airline:'PR',number:'736',date:'26OCT',from:'MNL',to:'BKK',departure:'16:10',arrival:'18:45',booking:'5GIPCV'});
});
