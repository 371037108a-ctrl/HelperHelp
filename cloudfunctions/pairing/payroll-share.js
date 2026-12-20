const crypto=require('crypto');
const {joinedAt}=require('./helper-record-scope');
const {isMissing}=require('./collection-status');
const TTL=30*86400000;
const dayTypes=new Set(['work','rest','holiday','overtime','sick','unpaid']);
const scopeId=(house,helper,joined)=>crypto.createHash('sha256').update(JSON.stringify([house,helper,joined])).digest('hex');
const MAX_CENTS=100000000000;
const TYPES=[['上班','#287448'],['休息','#456699'],['公假','#815514'],['加班','#a2472f'],['病假','#77477f'],['無薪假','#596156']];
const fail=(code,message)=>({ok:false,code,message});
const unavailable=()=>fail('PAYROLL_SHARE_UNAVAILABLE','工資單已過期，或你沒有查看權限。');
const setup=()=>fail('PAYROLL_SHARE_SETUP_REQUIRED','工資單轉發尚未啟用，請聯絡管理員。');
const cents=value=>Number.isSafeInteger(value)&&value>=0&&value<=MAX_CENTS;
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
function validDate(s){
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const time=Date.parse(s+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===s;
}
function snapshot(value){
 if(!value||typeof value.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value.period)||
    ![value.start,value.end,value.cutoff].every(validDate)||value.start>value.end||value.cutoff>value.end||
    !value.end.startsWith(value.period+'-')||Date.parse(value.end)-Date.parse(value.start)>31*86400000||
    !Number.isInteger(value.payday)||value.payday<1||value.payday>31||
    !cents(value.total)||!Array.isArray(value.rows)||value.rows.length!==TYPES.length||
    !Array.isArray(value.extras)||value.extras.length>80)throw Error('工資單資料無效');
 const rows=value.rows.map((row,i)=>{
  if(!row||!Number.isInteger(row.count)||row.count<0||row.count>31||
     (row.unit!==null&&!cents(row.unit))||!cents(row.cents)||row.cents!==(row.unit??0)*row.count)throw Error('工資單明細有誤');
  const [label,color]=TYPES[i];
  return {id:'day-'+i,label,color,note:text(row.note,45),count:row.count,unit:row.unit,cents:row.cents};
 });
 const extras=value.extras.map((row,i)=>{
  if(!row||!cents(row.cents)||!row.cents||!text(row.label,32))throw Error('補充金額有誤');
  return {id:'extra-'+i,label:text(row.label,32),note:'',cents:row.cents,color:'#648659'};
 });
 if(rows.concat(extras).reduce((sum,row)=>sum+row.cents,0)!==value.total)throw Error('工資單合計不一致');
 return {period:value.period,start:value.start,end:value.end,cutoff:value.cutoff,payday:value.payday,total:value.total,view:visibleSettings(value.view),
  paid:value.paid===true,pending:value.rows.some(row=>row.unit===null&&row.count>0),rows,extras};
}
function visibleSettings(value){
 if(!value||!cents(value.salary)||!Number.isInteger(value.startDay)||value.startDay<1||value.startDay>31)return null;
 const rest=Array.isArray(value.rest)?Array.from(new Set(value.rest.filter(n=>Number.isInteger(n)&&n>=0&&n<=6))):[];
 const calendar=new Map();
 if(Array.isArray(value.calendar))for(const entry of value.calendar.slice(0,31)){
  if(entry&&Number.isInteger(entry.day)&&entry.day>=1&&entry.day<=31&&dayTypes.has(entry.type))calendar.set(entry.day,{day:entry.day,type:entry.type});
 }
 return {salary:value.salary,startDay:value.startDay,rest,calendar:[...calendar.values()]};
}
const active=(house,helper)=>!!house&&!house.deletedAt&&!!helper&&(
 Array.isArray(house.helperOpenIds)?house.helperOpenIds.includes(helper):(house.helpers||[]).some(person=>person.id===helper));
async function handle({event,id,db,optional,admin,clock=Date.now}){
 if(!id)return fail('AUTH_REQUIRED','請在微信小程序中開啟工資單。');
 const shares=db.collection('payrollShares');
 const now=clock();
 try{
  if(event.action==='listPayrollStatements'){
   const houseId=text(event.householdId,129);
   if(!houseId||houseId.length>128||houseId.includes('/'))return unavailable();
   const house=await optional(db.collection('households').doc(houseId));
   if(!active(house,id))return unavailable();
   const offset=Number(event.offset||0),limit=40;
   if(!Number.isSafeInteger(offset)||offset<0)return unavailable();
   const scope=scopeId(houseId,id,joinedAt(house,id));
   const result=await shares.where({statementScope:scope}).orderBy('_id','asc').skip(offset).limit(limit).get();
   return {ok:true,statements:result.data.map(row=>row.bill),nextOffset:result.data.length===limit?offset+limit:null};
  }
  if(event.action==='createPayrollShare'||event.action==='publishPayrollStatement'){
   const houseId=text(event.householdId,129),helper=text(event.helperId,129);
   if(!houseId||houseId.includes('/')||houseId.length>128||!helper||helper.length>128)return unavailable();
   const house=await optional(db.collection('households').doc(houseId));
   if(!active(house,helper)||!admin(house,id))return fail('PAYROLL_SHARE_FORBIDDEN','只有此家庭的雇主可以轉發給已配對的佣工。');
   let bill;
   try{bill=snapshot(event.bill);}catch(error){return fail('PAYROLL_SHARE_INVALID',error.message);}
   const joined=joinedAt(house,helper),statementScope=scopeId(houseId,helper,joined);
   const archiveId=crypto.createHash('sha256').update(statementScope+'/'+bill.period).digest('hex');
   const isShare=event.action==='createPayrollShare';
   const token=isShare?crypto.randomBytes(18).toString('hex'):null;
   const expiresAt=now+TTL;
   await db.runTransaction(async tx=>{
    const collection=tx.collection('payrollShares'),ref=collection.doc(archiveId);
    const previous=await optional(ref);
    const preserved=isShare&&previous?.bill?.paid&&!bill.paid;
    if(!preserved)await ref.set({data:{statementScope,bill,updatedAt:new Date(now)}});
    if(isShare)await collection.doc(token).set({data:{houseId,helper,joined,createdAt:new Date(now),expiresAt:new Date(expiresAt),bill}});
   });
   return isShare?{ok:true,token,expiresAt}:{ok:true};
  }
  const token=typeof event.token==='string'?event.token:'';
  if(!/^[a-f0-9]{36}$/.test(token))return unavailable();
  const record=await optional(shares.doc(token));
  if(!record||(event.householdId&&record.houseId!==event.householdId)||!(new Date(record.expiresAt).getTime()>now))return unavailable();
  const house=await optional(db.collection('households').doc(record.houseId));
  if(!active(house,record.helper)||joinedAt(house,record.helper)!==record.joined||(!admin(house,id)&&id!==record.helper))return unavailable();
  return {ok:true,bill:record.bill};
 }catch(error){
  if(isMissing(error))return setup();
  console.warn('payroll share storage unavailable',String(error?.errCode||error?.code||'unknown').slice(0,40));
  return fail('PAYROLL_SHARE_RETRY','暫時無法開啟工資單，請稍後重試。');
 }
}
module.exports={handle,snapshot};
