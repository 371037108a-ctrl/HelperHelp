const crypto=require('crypto');
function stamp(value){return typeof value==='number'?value:Date.parse(value||'')||0;}
function joinedAt(household,helperId){
 const recorded=stamp((household.helpers||[]).find(person=>person.id===helperId)?.joinedAt);
 return (household.pairingHistory||[]).reduce((latest,event)=>
  event.type==='join_approved'&&event.role==='helper'&&event.applicantId===helperId?Math.max(latest,stamp(event.createdAt||event.at)):latest,recorded);
}
const templates=require('./cleaning-templates.json');
const periods=['daily','weekly','monthly','yearly'];
const weeklyRule={day:7,time:'20:00'};
const actions=['getCleaningChecklist','updateCleaningChecklist','createCleaningShare','getCleaningShare'];
const collection='cleaningChecklists',dayMs=86400000,timezone=8*3600000;
const hash=(...parts)=>crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
const key=(house,helper,joined)=>hash('cleaning',house,helper,joined);
const dateText=date=>new Date(date).toISOString().slice(0,10);
function cycleStart(period,now){
 const d=new Date(now+timezone);
 if(period==='yearly')return Date.UTC(d.getUTCFullYear(),0,1);
 if(period==='monthly')return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);
 const date=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
 return period==='weekly'?date-((d.getUTCDay()+6)%7)*dayMs:date;
}
function cutoff(period,start,rule){
 if(!rule)return 0;
 const d=new Date(start),year=d.getUTCFullYear();
 const [hours,minutes]=rule.time.split(':').map(Number);
 const extra=(hours*60+minutes)*60000-timezone;
 if(period==='daily')return start+extra;
 if(period==='weekly')return start+(rule.day-1)*dayMs+extra;
 const month=period==='yearly'?rule.month-1:d.getUTCMonth();
 const day=rule.day==='last'?new Date(Date.UTC(year,month+1,0)).getUTCDate():rule.day;
 return Date.UTC(year,month,day)+extra;
}
function validRule(period,value){
 if(period==='daily'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value?.time||'')))throw Error('請設定有效的截止時間');
 const day=value.day==='last'?'last':Number(value.day),month=Number(value.month);
 if(period==='weekly'?!(Number.isInteger(day)&&day>=1&&day<=7):day!=='last'&&!(Number.isInteger(day)&&day>=1&&day<=28))throw Error('請選擇截止日期');
 if(period==='yearly'&&!(Number.isInteger(month)&&month>=1&&month<=12))throw Error('請選擇截止月份');
 return {day,time:value.time,...(period==='yearly'?{month}:{})};
}
function rows(state,period){
 return [...templates[period],...(state.custom[period]||[])];
}
function totals(items,done){
 const pending=items.filter(item=>!done.includes(item.id));
 return {completed:items.length-pending.length,total:items.length,pending};
}
function currentItems(state,period){
 const ids=state.assigned[period]||[];
 return rows(state,period).filter(item=>ids.includes(item.id));
}
function freeze(cycle,now){
 if(cycle.report||!cycle.due||now<cycle.due||!cycle.items.length)return false;
 const {completed,total,pending}=totals(cycle.items,cycle.done);
 cycle.report={id:cycle.id,period:cycle.period,start:cycle.start,due:cycle.due,completed,total,pending};
 return true;
}
function periodRule(state,period){
 return period==='weekly'?weeklyRule:state.deadlines[period]||null;
}
function materialize(state,period,now,dailyRule){
 const start=cycleStart(period,now),id=period+'-'+dateText(start),previous=state.cycles.find(c=>c.id===id);
 if(previous)return previous;
 const items=currentItems(state,period),due=cutoff(period,start,period==='daily'?dailyRule:periodRule(state,period));
 return {id,period,start,due,items,done:[],changedAt:0};
}
function saveCycle(state,cycle){
 state.cycles=[cycle,...state.cycles.filter(c=>c.id!==cycle.id)].sort((a,b)=>b.start-a.start).slice(0,48);
}
function present(state,period,view,owner,now,dailyRule){
 const cycle=materialize(state,period,now,dailyRule),assigned=cycle.items.map(x=>x.id);
 const items=(owner?rows(state,period):cycle.items).map(x=>({...x,assigned:assigned.includes(x.id),done:assigned.includes(x.id)&&cycle.done.includes(x.id)}));
 const stat=totals(cycle.items,cycle.done);
 return {id:cycle.id,period,start:dateText(cycle.start),due:cycle.due,rule:periodRule(state,period),weeklyRule,items,completed:stat.completed,total:stat.total,changedAt:cycle.changedAt,reports:owner?state.cycles.filter(c=>c.period===period&&c.report).map(c=>c.report).slice(0,3):[],householdName:view.household.name,helperName:view.helper.name};
}
function authorized(household,actor,helperId,admin){
 const owner=admin(household,actor);
 if(!owner&&actor!==helperId)throw Error('無權查看此清潔清單');
 const helper=(household.helpers||[]).find(x=>x.id===helperId);
 if(!helper||!household.helperOpenIds?.includes(helperId))throw Error('佣工尚未加入此家庭');
 return {owner,helper,joined:joinedAt(household,helperId)};
}
async function handle({event,id,db,mine,admin,optional}){
 const action=event.action;
 const house=String(event.householdId||''),found=house&&await mine(id);
 if(!found||found.household._id!==house)throw Error('請先加入家庭');
 if(action==='getCleaningShare'){
  const token=String(event.token||'');
  if(!/^[0-9a-f]{40}$/.test(token))throw Error('連結無效');
  const saved=await optional(db.collection(collection).doc('share-'+token));
  if(!saved||saved.house!==house||saved.expiresAt<=Date.now())throw Error('清潔進度連結已失效');
  const view=authorized(found.household,id,saved.helperId,admin);
  if(view.joined!==saved.joined)throw Error('清潔進度連結已失效');
  return {ok:true,share:saved.report};
 }
 const helperId=found.role==='helper'?id:String(event.helperId||''),period=String(event.period||'daily');
 if(!periods.includes(period))throw Error('清潔週期無效');
 const now=Date.now();
 return db.runTransaction(async tx=>{
  const household=await optional(tx.collection('households').doc(house));
  if(!household||household.deletedAt)throw Error('家庭不存在');
  const view=authorized(household,id,helperId,admin),ref=tx.collection(collection).doc(key(house,helperId,view.joined));
  const stored=await optional(ref);
  const state={assigned:stored?.assigned||{},deadlines:stored?.deadlines||{},custom:stored?.custom||{},cycles:stored?.cycles||[],assignedSince:stored?.assignedSince||{}};
  const time=household.dailyReportTime||'20:00';
  const dailyRule=household.dailyDigestEnabled!==false?{time}:null;
  let changed=false;
  const weeklyStart=cycleStart('weekly',now);
  for(const cycle of state.cycles){
   if(cycle.period==='weekly'&&cycle.start===weeklyStart&&!cycle.report){
    const due=cutoff('weekly',cycle.start,weeklyRule);
    if(cycle.due!==due){cycle.due=due;changed=true;}
   }
   if(freeze(cycle,now))changed=true;
  }
  const cycle=materialize(state,period,now,dailyRule);
  if(dailyRule&&period==='daily'&&!cycle.report){
   const due=cutoff(period,cycle.start,dailyRule);
   if(cycle.due!==due&&cycle.items.length){cycle.due=due;saveCycle(state,cycle);changed=true;}
  }
  for(const p of periods){
   if(!state.assignedSince[p])continue;
   const prior=materialize(state,p,cycleStart(p,now)-timezone-1,dailyRule);
   if(prior.due&&state.assignedSince[p]<=prior.due&&!state.cycles.some(x=>x.id===prior.id)&&freeze(prior,now)){
    saveCycle(state,prior);changed=true;
   }
  }
  const response=()=>({
   ok:true,
   checklist:present(state,period,{household,...view},view.owner,now,dailyRule),
   daily:present(state,'daily',{household,...view},view.owner,now,dailyRule),
   notices:view.owner?state.cycles.filter(c=>c.report||c.changedAt).map(c=>({id:c.id,period:c.period,changedAt:c.changedAt,...(c.report?{report:c.report}:{})})).slice(0,12):[],
  });
  let activity;
  if(action==='updateCleaningChecklist'){
   const type=event.change;
   if(type==='toggleDone'){
    if(view.owner||typeof event.checked!=='boolean'||event.cycle!==cycle.id||!cycle.items.some(x=>x.id===event.itemId))throw Error('此項目已更新，請重新打開清單');
    if(cycle.done.includes(event.itemId)!==event.checked)activity={kind:'cleaningCompletionChanged',itemId:event.itemId,checked:event.checked};
    cycle.done=cycle.done.filter(item=>item!==event.itemId);
    if(event.checked)cycle.done.push(event.itemId);
    cycle.changedAt=now;
   }else{
    if(!view.owner)throw Error('只有雇主可以安排清潔');
    if(type==='weeklyDay'||(type==='deadline'&&period==='weekly'))throw Error('每週清潔固定於星期日 20:00 截止');
    if(type==='deadline'){
     state.deadlines[period]=validRule(period,event.rule);
     if(!cycle.report)cycle.due=cutoff(period,cycle.start,state.deadlines[period]);
    }else{
     if(period!=='daily'&&!periodRule(state,period))throw Error('請先設定截止時間');
     const active=new Set(state.assigned[period]||[]);
     if(type==='assign'){
      if(typeof event.checked!=='boolean'||!rows(state,period).some(x=>x.id===event.itemId))throw Error('項目不存在');
      const assigned=active.has(event.itemId);
      if(!event.checked&&event.cycle!==cycle.id)throw Error('此清單已更新，請重新打開後再試');
      if(!event.checked&&assigned&&cycle.done.includes(event.itemId)&&event.confirmedCompletionAt!==cycle.changedAt){
       return {...response(),removalConfirmation:{completedAt:cycle.changedAt}};
      }
      if(!event.checked||!assigned)cycle.done=cycle.done.filter(item=>item!==event.itemId);
      if(assigned!==event.checked)activity={kind:'cleaningAssignmentChanged',itemId:event.itemId,checked:event.checked};
      if(event.checked)active.add(event.itemId);else active.delete(event.itemId);
     }else if(type==='add'){
      const zh=String(event.name||'').trim(),en=String(event.english||'').trim(),custom=state.custom[period]||[];
      if(!zh||zh.length>60||en.length>90||custom.length>=30||rows(state,period).some(x=>x.zh.toLowerCase()===zh.toLowerCase()))throw Error('請輸入新的清潔項目名稱');
      const item={id:'custom-'+crypto.randomBytes(8).toString('hex'),zh,en};
      state.custom[period]=[...custom,item];
      active.add(item.id);
      activity={kind:'cleaningAssignmentChanged',itemId:item.id,checked:true};
     }else throw Error('操作無效');
     if(active.size&&!state.assignedSince[period])state.assignedSince[period]=now;
     state.assigned[period]=[...active];
     cycle.items=currentItems(state,period);
    }
   }
   saveCycle(state,cycle);
   changed=true;
  }
  if(action==='getCleaningChecklist'){
   for(const p of periods){
    const item=materialize(state,p,now,dailyRule);
    if(item.items.length&&!state.cycles.some(x=>x.id===item.id)&&(p!=='daily'||p===period)){
     freeze(item,now);
     saveCycle(state,item);
     changed=true;
    }
   }
  }
  if(changed){
   const data={...state};
   if(!stored)await ref.set({data});else await ref.update({data:Object.fromEntries(Object.entries(data).map(([field,value])=>[field,db.command.set(value)]))});
  }
  if(action==='createCleaningShare'){
   if(!view.owner||!cycle.items.length)throw Error('尚無可轉發的清潔項目');
   const stat=totals(cycle.items,cycle.done),token=crypto.randomBytes(20).toString('hex');
   const report={period,start:dateText(cycle.start),householdName:household.name,helperName:view.helper.name,...stat};
   await tx.collection(collection).doc('share-'+token).set({data:{house,helperId,joined:view.joined,report,expiresAt:now+30*dayMs}});
   return {ok:true,token,report};
  }
  return {...response(),...(activity?{activity:{...activity,householdId:house,helperId,helperJoinedAt:view.joined,cycleId:cycle.id,period,due:cycle.due,at:now}}:{})};
 });
}
module.exports={actions,handle,cycleStart,cutoff,validRule};
