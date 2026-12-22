import {headers,programs} from './fvsb-medical.mjs';
export const sheetTitle=year=>'FVSB Medical check up at Phyathai 2 Hospital '+year;
export const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const full='January February March April May June July August September October November December'.split(' ');
export const monthHeaders=['Name','Appointment Date','Program','คร 5','Hotel / Date','Traveling Date & Flight','Remark'];
export const valuesRow=values=>({values:values.map(stringValue=>({userEnteredValue:{stringValue}}))});
export function appointmentCell(iso){
 const [day,time]=iso.split(' ');
 const numberValue=Date.parse(day+'T'+(time||'00:00')+':00Z')/86400000+25569;
 if(!Number.isFinite(numberValue))throw Error('Invalid appointment date');
 return {userEnteredValue:{numberValue},userEnteredFormat:{numberFormat:{type:'DATE_TIME',pattern:time?'dd mmm yyyy  hh:mm':'dd mmm yyyy'}}};
}
const color=hex=>Object.fromEntries(['red','green','blue'].map((k,i)=>[k,parseInt(hex.slice(2*i,2*i+2),16)/255]));
const tabColor=m=>color(['087E78','245D89','525C9F','147766'][Math.floor(m/3)]);
export function medicalDimensions(sheetId,limit=200){
 const size=(dimension,startIndex,endIndex,pixelSize)=>({updateDimensionProperties:{range:{sheetId,dimension,startIndex,endIndex},properties:{pixelSize},fields:'pixelSize'}});
 return [
  ...[210,194,196,88,288,223,550].map((w,i)=>size('COLUMNS',i,i+1,w)),
  size('ROWS',0,1,42),size('ROWS',1,2,29),size('ROWS',2,3,34),size('ROWS',3,limit,32)
 ];
}
export function compactStyle(sheetId,limit=200){
 const area=(r,e,c=0,d=7)=>({sheetId,startRowIndex:r,endRowIndex:e,startColumnIndex:c,endColumnIndex:d});
 function fmt(range,bg,fg,bold=false,fontSize=10,horizontalAlignment='LEFT'){
  const userEnteredFormat={backgroundColor:color(bg),textFormat:{fontFamily:'Arial',fontSize,bold,foregroundColor:color(fg)},verticalAlignment:'MIDDLE',horizontalAlignment,wrapStrategy:'WRAP',padding:{top:3,right:7,bottom:3,left:7}};
  return {repeatCell:{range,cell:{userEnteredFormat},fields:'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,horizontalAlignment,wrapStrategy,padding)'}};
 }
 return [
  {updateDimensionProperties:{range:{sheetId,dimension:'ROWS',startIndex:1,endIndex:2},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
  fmt(area(0,1,0,1),'FFFFFF','087971',true,13,'CENTER'),fmt(area(0,1,1,7),'FFFFFF','193750',true,13),
  {updateBorders:{range:area(0,1),bottom:{style:'SOLID_MEDIUM',color:color('19847C')}}},
  fmt(area(2,3),'EAF1F5','26435A',true),
  fmt(area(3,limit),'FFFFFF','29425C',false,9),fmt(area(3,limit,0,1),'FFFFFF','103456',true,9),
  fmt(area(3,limit,1,2),'FFFFFF','24465F',false,9,'CENTER'),fmt(area(3,limit,3,4),'FFFFFF','33485D',true,9,'CENTER'),
  {updateBorders:{range:area(3,limit),innerVertical:{style:'NONE'},innerHorizontal:{style:'SOLID',color:color('DCE6EE')}}},
  {addConditionalFormatRule:{index:2,rule:{ranges:[area(3,limit)],booleanRule:{condition:{type:'CUSTOM_FORMULA',values:[{userEnteredValue:'=ISODD(ROW())'}]},format:{backgroundColor:color('F5F8FB')}}}}}
 ];
}
export function layout(sheetId,year,m,limit=200){
 const area=(r,e,c=0,d=7)=>({sheetId,startRowIndex:r,endRowIndex:e,startColumnIndex:c,endColumnIndex:d});
 const props={sheetId,title:months[m],tabColorStyle:{rgbColor:tabColor(m)},gridProperties:{frozenRowCount:3,frozenColumnCount:1,hideGridlines:true}};
 const band=(row,col,end,title)=>({updateCells:{start:{sheetId,rowIndex:row,columnIndex:col},rows:[valuesRow([title,...Array(end-col-1).fill('')])],fields:'userEnteredValue'}});
 const tag=(value,bg,fg)=>({addConditionalFormatRule:{index:0,rule:{ranges:[area(3,limit,3,4)],booleanRule:{condition:{type:'TEXT_EQ',values:[{userEnteredValue:value}]},format:{backgroundColor:color(bg),textFormat:{bold:true,foregroundColor:color(fg)}}}}}});
 const choices=(col,values)=>({setDataValidation:{range:area(3,limit,col,col+1),rule:{condition:{type:'ONE_OF_LIST',values:values.map(userEnteredValue=>({userEnteredValue}))},showCustomUi:true,strict:true}}});
 return [
  {updateSheetProperties:{properties:props,fields:'title,tabColorStyle,gridProperties(frozenRowCount,frozenColumnCount,hideGridlines)'}},
  band(0,0,1,full[m]+' '+year),band(0,1,7,'Annual Medical Check-up   /   Phyathai 2 Hospital'),
  band(1,0,1,'FPSO Ventures Sdn Bhd'),band(1,1,4,'FSO Suksan Salamander   ·   Medical'),band(1,4,7,'Travel & Logistics'),
  {updateCells:{start:{sheetId,rowIndex:2,columnIndex:0},rows:[valuesRow(monthHeaders)],fields:'userEnteredValue'}},
  ...[area(0,1,1,7),area(1,2,1,4),area(1,2,4,7)].map(range=>({mergeCells:{range,mergeType:'MERGE_ALL'}})),
  ...medicalDimensions(sheetId,limit),
  {repeatCell:{range:area(3,limit,1,2),cell:{userEnteredFormat:{numberFormat:{type:'DATE_TIME',pattern:'dd mmm yyyy  hh:mm'}}},fields:'userEnteredFormat.numberFormat'}},
  choices(2,programs),choices(3,['yes','no']),tag('yes','DBF4E9','096245'),tag('no','EDF1F6','526479'),
  ...compactStyle(sheetId,limit),
  {setBasicFilter:{filter: {range:area(2,limit)}}}
 ];
}
export function cloneMonth(sourceSheetId,newSheetId,year,m){
 return [
  {duplicateSheet:{sourceSheetId,newSheetId,newSheetName:months[m],insertSheetIndex:m}},
  {updateCells:{start:{sheetId:newSheetId,rowIndex:0,columnIndex:0},rows:[valuesRow([full[m]+' '+year])],fields:'userEnteredValue'}},
  {updateSheetProperties:{properties:{sheetId:newSheetId,tabColorStyle:{rgbColor:tabColor(m)}},fields:'tabColorStyle'}}
 ];
}
