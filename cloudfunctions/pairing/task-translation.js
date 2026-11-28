const Language=require('./task-language');
const Quota=require('./translation-quota');
const configured=()=>Quota.status().configured;
async function request(text,target,context={}){return Quota.createRouter({db:context.db,scope:context.houseId||'diagnostic',...(context.provider?{configs:Quota.configuration().filter(p=>p.id===context.provider)}:{})}).translate(text,target,{deadline:context.deadline||Date.now()+8000});}
async function enrich(task,translate=request,context={}){
 const fields=Language.fields(task),missing=!fields.titleEn?'en':!fields.titleZh?'zh':'';
 if(!missing)return {...fields,translationStatus:'ready',translationError:'',translationRetryAt:0};
 if(!configured())return {...fields,translationStatus:'unconfigured'};
 if(task.translationRetryAt>Date.now())return {...fields,translationStatus:'failed',translationRetryAt:task.translationRetryAt};
 try{const value=Language.cleanTranslation(await translate(task.title,missing,context));if(!value||value.length>1000||missing==='en'&&!/[A-Za-z]/.test(value)||missing==='zh'&&!/[\u3400-\u9fff]/.test(value))throw Error('TRANSLATION_INVALID');return {...fields,[missing==='en'?'titleEn':'titleZh']:value,translationStatus:'ready',translationError:'',translationRetryAt:0};}
 catch(e){const error=String(e.code||e.message||'TRANSLATION_UNAVAILABLE'),quota=error==='TRANSLATION_FREE_QUOTA_EXHAUSTED',busy=error==='TRANSLATION_IN_PROGRESS';return {...fields,...(context.diagnostic&&context.provider?{credentialFormat:Quota.credentialChecks(context.provider)}:{}),...(context.diagnostic&&e.cause?{diagnostic:{stage:e.stage,code:String(e.cause.code||e.cause.errCode||''),message:String(e.cause.providerDetail?.message||e.cause.errMsg||e.cause.message||'').slice(0,240)}}:{}),translationStatus:quota?'quota_exhausted':busy?'pending':'failed',translationError:/^[A-Z0-9_.-]+$/i.test(error)?error.slice(0,100):'TRANSLATION_UNAVAILABLE',translationRetryAt:Date.now()+(quota?60*60000:busy?2000:15*60000)};}
}
async function enrichTasks({tasks,db,houseId,taskRef,optional,mine,id,budget=2,fields=['title','note','reason','proposed','historicalCorrectionReason']}){
 const output=[],deadline=Date.now()+12000;let providerBlocked=false;
 for(const task of tasks){if(task.deletedAt){output.push(task);continue;}const patches=[];
  for(const key of fields){if(key!=='title'&&!(key in task))continue;const values=Language.textFields(task,key),prefix=key==='title'?'translation':key+'Translation',statusKey=prefix+'Status',retryKey=prefix+'RetryAt',errorKey=prefix+'Error',needs=!!String(task[key]||'').trim()&&(!values[key+'En']||!values[key+'Zh']);let changes={...values,[statusKey]:needs?(configured()?'pending':'unconfigured'):'ready'};
   if(needs&&task[retryKey]>Date.now())changes={...changes,[statusKey]:task[statusKey]||'failed'};
   else if(needs&&configured()&&!providerBlocked&&budget>0&&Date.now()<deadline){budget--;const translated=await enrich({title:task[key],titleEn:values[key+'En'],titleZh:values[key+'Zh']},undefined,{db,houseId,deadline});changes={...values,[key+'En']:translated.titleEn,[key+'Zh']:translated.titleZh,[statusKey]:translated.translationStatus,[retryKey]:translated.translationRetryAt||0,[errorKey]:translated.translationError||''};if(/TRANSLATION_(?:HTTP_(?:401|402|403|429)|FREE_QUOTA_EXHAUSTED|QUOTA_STORAGE_UNAVAILABLE|QUOTA_SETUP_REQUIRED|DEADLINE)/.test(translated.translationError||''))providerBlocked=true;}
   if(Object.keys(changes).some(k=>changes[k]!==task[k]))patches.push({key,source:task[key],changes});
  }
  if(!patches.length){output.push(task);continue;}const access=await mine(id);if(!access||access.household._id!==houseId)throw Error('家庭关系已解除');
  const current=await db.runTransaction(async tx=>{const ref=taskRef(tx,houseId,task.id),fresh=await optional(ref);if(!fresh||fresh.deletedAt)return fresh;const changes={};for(const patch of patches)if(fresh[patch.key]===patch.source)Object.assign(changes,patch.changes);const merged={...fresh,...changes};if(merged.historicalCorrectionReason&&merged.historicalCorrectionReason===fresh.historicalCorrectionReason&&(changes.historicalCorrectionReasonEn!==undefined||changes.historicalCorrectionReasonZh!==undefined))changes.history=(fresh.history||[]).map(entry=>entry.correctionReason===merged.historicalCorrectionReason?{...entry,correctionReasonEn:merged.historicalCorrectionReasonEn||'',correctionReasonZh:merged.historicalCorrectionReasonZh||''}:entry);if(Object.keys(changes).length)await ref.update({data:changes});return {...fresh,...changes};});output.push(current?{...current,cloudSynced:true}:task);
 }return output;
}
async function localizeIndonesianTasks(tasks,{db,houseId,dates,target}){
 if(!configured())return tasks;
 const deadline=Date.now()+10000;
 const readable=tasks.filter(task=>!task.deletedAt&&dates.includes(task.date));
 const targets=[];
 for(const task of readable){
  for(const key of ['title','note','reason','proposed'])if(task[key]&&(target==='id'||task[key+'Id']===task[key]))targets.push([task,key,key+(target==='id'?'Id':'En')]);
  for(const note of task.employerNotes||[])if(note.text&&(target==='id'||note.textId===note.text))targets.push([note,'text',target==='id'?'textId':'textEn']);
 }
 // The shared quota router caches each source and target within this household.
 const values=new Map();
 for(const [record,key,destination] of targets){
  if(Date.now()>=deadline)break;
  if(record[destination]&&(target==='id'||record[destination]!==record[key]))continue;
  const text=record[key];
  if(!values.has(text)){
   try{values.set(text,await request(text,target,{db,houseId,deadline}));}catch(error){
    if(/QUOTA|DEADLINE|HTTP_(401|402|403|429)/.test(error.code||error.message||''))break;
    values.set(text,'');
   }
  }
  if(values.get(text))record[destination]=values.get(text);
 }
 return tasks;
}
module.exports={configured,enrich,enrichTasks,localizeIndonesianTasks,status:Quota.status};
