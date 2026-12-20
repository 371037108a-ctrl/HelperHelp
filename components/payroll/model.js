const TYPES=[['work','上班','#287448',1],['rest','休息','#456699',1],['holiday','公假','#815514',1],['overtime','加班','#a2472f',3],['sick','病假','#77477f',null],['unpaid','無薪假','#596156',0]];
const DAY=86400000;
const hkToday=(now=Date.now())=>new Date(Math.floor((now+8*3600000)/DAY)*DAY).toISOString().slice(0,10);
const iso=date=>date.toISOString().slice(0,10);
const date=(y,m,n)=>new Date(Date.UTC(y,m,n));
const parts=key=>key.split('-').map(Number);
const monthKey=(key,offset)=>{const [y,m]=parts(key);return iso(date(y,m-1+offset,1)).slice(0,7);};
const monthEnd=(y,m)=>date(y,m,0).getUTCDate();
const money=cents=>(cents/100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
const defaults=()=>({salary:522000,start:18,payday:18,rest:[0],days:{},rates:{},extras:{},saved:{},since:''});
function windowFor(period,start){
 const [y,m]=parts(period);
 if(start===1)return [iso(date(y,m-1,1)),iso(date(y,m,0))];
 return [iso(date(y,m-2,Math.min(start,monthEnd(y,m-1)))),iso(date(y,m-1,Math.min(start-1,monthEnd(y,m))))];
}
function typeFor(store,day){
 return store.days[day]||(store.holidays?.includes(day)?'holiday':store.rest.includes(new Date(day+'T00:00:00Z').getUTCDay())?'rest':'work');
}
function calculate(store,period,today=hkToday()){
 const [start,end]=windowFor(period,store.start);
 const cutoff=end<today?end:today;
 const counts=Object.fromEntries(TYPES.map(([id])=>[id,0]));
 const lower=store.since>start?store.since:start;
 for(let i=Date.parse(lower);i<=Date.parse(cutoff);i+=DAY)counts[typeFor(store,iso(new Date(i)))]++;
 const rows=TYPES.map(([id,label,color,rate])=>{
  const setting=store.rates[id];
  const unit=setting?.mode==='amount'?setting.value:((setting?.value??rate)===null?null:Math.round(store.salary*(setting?.value??rate)/30));
  return {id,label,color,count:counts[id],unit,cents:unit===null?0:unit*counts[id],note:unit===null?(counts[id]?'待確認':'—'):counts[id]+' 日 × '+money(unit)};
 });
 const extras=store.extras[period]||[];
 return {period,start,end,cutoff,payday:store.payday,rows,extras,paid:false,pending:rows.some(r=>r.count&&r.unit===null),
  total:[...rows,...extras].reduce((sum,row)=>sum+row.cents,0)};
}
function calendar(store,period,today){
 const [y,m]=parts(period);
 const offset=(date(y,m-1,1).getUTCDay()+6)%7;
 return Array.from({length:offset+monthEnd(y,m)},(_,i)=>{
  const n=i-offset+1;if(n<1)return {key:'blank-'+i,valid:false};
  const key=iso(date(y,m-1,n));
  const type=TYPES.find(t=>t[0]===typeFor(store,key));
  const weekday=date(y,m-1,n).getUTCDay();
  return {key,day:n,valid:true,weekend:weekday===0||weekday===6,type:type[0],color:key<=today||store.days[key]?type[2]:''};
 });
}
module.exports={TYPES,hkToday,monthKey,money,defaults,calculate,calendar};
