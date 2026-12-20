const TYPES=[['work','上班','#287448',1],['rest','休息','#456699',1],['holiday','公假','#815514',1],['overtime','加班','#a2472f',3],['sick','病假','#77477f',null],['unpaid','無薪假','#596156',0]];
const DAY=86400000;
const hkToday=(now=Date.now())=>new Date(Math.floor((now+8*3600000)/DAY)*DAY).toISOString().slice(0,10);
const iso=date=>date.toISOString().slice(0,10);
const date=(y,m,n)=>new Date(Date.UTC(y,m,n));
const parts=key=>key.split('-').map(Number);
const monthKey=(key,offset)=>{const [y,m]=parts(key);return iso(date(y,m-1+offset,1)).slice(0,7);};
const monthEnd=(y,m)=>date(y,m,0).getUTCDate();
const money=cents=>(cents/100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
const defaults=()=>({salary:522000,start:1,payBasis:'fixed30',payday:18,rest:[0],days:{},rates:{},extras:{},saved:{},since:''});
function cycleStart(period,start){
 const [y,m]=parts(period);
 return date(y,m-1,Math.min(start,monthEnd(y,m)));
}
function windowFor(period,start){
 const first=cycleStart(start===1?period:monthKey(period,-1),start);
 const next=cycleStart(start===1?monthKey(period,1):period,start);
 return [iso(first),iso(new Date(next-DAY))];
}
function periodFor(day,start){
 const month=day.slice(0,7);
 return start!==1&&day>=iso(cycleStart(month,start))?monthKey(month,1):month;
}
function typeFor(store,day){
 return store.days[day]||(store.holidays?.includes(day)?'holiday':store.rest.includes(new Date(day+'T00:00:00Z').getUTCDay())?'rest':'work');
}
function recordedType(store,day,today){
 return day<=today?typeFor(store,day):'';
}
function calculate(store,period,today=hkToday()){
 const [start,end]=windowFor(period,store.start);
 const cutoff=end<today?end:today;
 const counts=Object.fromEntries(TYPES.map(([id])=>[id,0]));
 for(let i=Date.parse(start);i<=Date.parse(cutoff);i+=DAY){
  const type=recordedType(store,iso(new Date(i)),today);
  if(type)counts[type]++;
 }
 const [year,month]=parts(period);
 const payBasis=store.payBasis==='actual'?'actual':'fixed30';
 const divisor=payBasis==='actual'?monthEnd(year,month):30;
 const baseDaily=store.salary/divisor;
 const unitFor=(id,rate,base)=>{
  const setting=store.rates[id];
  if(setting?.mode==='amount')return setting.value;
  const factor=setting?.value??rate;
  return factor===null?null:Math.round(base*factor);
 };
 const workDaily=unitFor('work',1,baseDaily);
 const rows=TYPES.map(([id,label,color,rate])=>{
  const unit=id==='work'?workDaily:unitFor(id,rate,id==='holiday'?workDaily:baseDaily);
  return {id,label,color,count:counts[id],unit,cents:unit===null?0:unit*counts[id],note:unit===null?counts[id]+' 日'+(counts[id]?' · 待確認':''):counts[id]+' 日 × '+money(unit)};
 });
 const extras=store.extras[period]||[];
 return {period,start,end,cutoff,payday:store.payday,payBasis,divisor,rows,extras,paid:false,pending:rows.some(r=>r.count&&r.unit===null),
  total:[...rows,...extras].reduce((sum,row)=>sum+row.cents,0)};
}
function calendar(store,period,today){
 const [y,m]=parts(period);
 const offset=(date(y,m-1,1).getUTCDay()+6)%7;
 return Array.from({length:offset+monthEnd(y,m)},(_,i)=>{
  const n=i-offset+1;if(n<1)return {key:'blank-'+i,valid:false};
  const key=iso(date(y,m-1,n));
  const type=TYPES.find(t=>t[0]===recordedType(store,key,today));
  const weekday=date(y,m-1,n).getUTCDay();
  return {key,day:n,valid:true,weekend:weekday===0||weekday===6,type:type?.[0]||'',color:type?.[2]||''};
 });
}
module.exports={TYPES,hkToday,monthKey,periodFor,windowFor,money,defaults,calculate,calendar};
