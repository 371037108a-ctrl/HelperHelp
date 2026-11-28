const crypto=require('crypto'),Policy=require('./translation-policy'),Providers=require('./translation-providers'),Language=require('./task-language');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const DAY=86400000,stores=new WeakMap();
const clock=now=>{const d=new Date(now+8*3600000),date=d.toISOString().slice(0,10);return {date,month:date.slice(0,7),nextMonth:Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)-8*3600000};};
function error(code,cause,stage){return Object.assign(Error(code),{code,...(cause?{cause,stage}:{})});}
function configuration(env=process.env){
 let settings={};try{const parsed=JSON.parse(env.TRANSLATION_FREE_CONFIG||'{}');if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))settings=parsed;}catch(e){}
 return Policy.order.map(id=>{
  const c=settings[id]||{},p=Policy.providers[id],integer=Number.isSafeInteger(c.usedBefore)&&c.usedBefore>=0;
  const config={id,...p,accountId:typeof c.accountId==='string'?c.accountId.trim():'',baselineMonth:c.month,baselineUsed:c.usedBefore,exclusive:c.exclusive===true,tier:c.tier,region:env.MS_TRANSLATION_REGION||'',token:''};
  if(id==='volc'){config.key=env.VOLC_TRANSLATION_ACCESS_KEY_ID;config.secret=env.VOLC_TRANSLATION_SECRET_ACCESS_KEY;config.token=env.VOLC_TRANSLATION_SESSION_TOKEN||'';}
  if(id==='ali'){config.key=env.ALI_TRANSLATION_ACCESS_KEY_ID;config.secret=env.ALI_TRANSLATION_ACCESS_KEY_SECRET;config.token=env.ALI_TRANSLATION_SECURITY_TOKEN||'';}
  if(id==='microsoft')config.key=env.MS_TRANSLATION_KEY;
  config.key=String(config.key||'').trim();config.secret=String(config.secret||'').trim();
  const identityValid=config.accountId.length>=4&&config.accountId.length<=512&&!/ACTUAL_|YOUR_|PLACEHOLDER|RESOURCE_ID|SUBSCRIPTION_ID/i.test(config.accountId);
  config.ready=Policy.activeProviders.includes(id)&&!!config.key&&(id==='microsoft'||!!config.secret)&&identityValid&&/^\d{4}-(0[1-9]|1[0-2])$/.test(c.month||'')&&integer&&config.exclusive&&(id!=='microsoft'||c.tier==='F0');
  return config;
 });
}
async function read(ref){try{return (await ref.get()).data||null;}catch(e){if(/DOCUMENT_NOT_EXIST|not found|document.*not.exist|文档不存在/i.test(e.message||e.errMsg||''))return null;throw e;}}
async function ensureStore(db){
 if(!db||typeof db.runTransaction!=='function')throw error('TRANSLATION_QUOTA_STORAGE_UNAVAILABLE');
 if(stores.has(db))return stores.get(db);
 const task=(async()=>{if(typeof db.createCollection==='function')for(const name of ['translationUsage','translationCache'])try{await db.createCollection(name);}catch(e){if(!/DATABASE_COLLECTION_ALREADY_EXIST|ResourceUnavailable\.ResourceExist|already exist|COLLECTION_EXIST|已存在/i.test([e.code,e.errCode,e.message,e.errMsg].filter(Boolean).join(' ')))throw e;}})();
 stores.set(db,task);try{await task;}catch(e){stores.delete(db);throw error('TRANSLATION_QUOTA_STORAGE_UNAVAILABLE',e,'create_store');}
}
function stateId(p){return 'free-'+p.id+'-'+sha(p.accountId).slice(0,32);}
async function reserve(db,p,count,now){
 if(!Number.isSafeInteger(count)||count<=0)throw error('TRANSLATION_INVALID');
 const current=clock(now),id=stateId(p),rolling=p.period==='rolling-33-days',period=rolling?'rolling':current.month;
 try{return await db.runTransaction(async tx=>{
  const anchorRef=tx.collection('translationUsage').doc(id),usageRef=tx.collection('translationUsage').doc(id+'-'+period),anchor=await read(anchorRef),old=await read(usageRef);
  if(!anchor&&(!p.ready||p.baselineMonth!==current.month))return {allowed:false,reason:'baseline_required'};
  if(anchor&&anchor.latestMonth>current.month)return {allowed:false,reason:'clock_reversed'};
  if(!old&&anchor&&(rolling||anchor.latestMonth>=current.month))return {allowed:false,reason:'ledger_missing'};
  if(old&&(old.provider!==p.id||old.accountHash!==sha(p.accountId)||!Number.isSafeInteger(old.reserved)||old.reserved<0))return {allowed:false,reason:'ledger_invalid'};
  if(rolling&&old&&(!old.buckets||Object.values(old.buckets).reduce((sum,n)=>sum+n,0)!==old.reserved))return {allowed:false,reason:'ledger_invalid'};
  // Do not send requests near a calendar boundary on a reservation from the previous month.
  if(!rolling&&current.nextMonth-now<60000)return {allowed:false,reason:'month_boundary'};
  let baseline=old?old.baselineUsed||0:p.baselineUsed,used=old?.reserved||0,buckets=old?.buckets||{},first=!anchor;
  if(!old){baseline=first?p.baselineUsed:0;used=baseline;if(rolling)buckets={[current.date]:baseline};}
  if(p.baselineMonth===current.month&&p.baselineUsed>baseline){const increase=p.baselineUsed-baseline;used+=increase;if(rolling)buckets[current.date]=(buckets[current.date]||0)+increase;baseline=p.baselineUsed;}
  if(rolling){const earliest=new Date(now-32*DAY+8*3600000).toISOString().slice(0,10);buckets=Object.fromEntries(Object.entries(buckets).filter(([day])=>day>=earliest));if(Object.values(buckets).some(n=>!Number.isSafeInteger(n)||n<0))return {allowed:false,reason:'ledger_invalid'};used=Object.values(buckets).reduce((sum,n)=>sum+n,0);}
  if(old?.blockedUntil>now)return {allowed:false,reason:'provider_unavailable'};
  if(!Number.isSafeInteger(used+count)||used+count>p.stopCharacters)return {allowed:false,reason:'exhausted'};
  if(rolling)buckets[current.date]=(buckets[current.date]||0)+count;
  await usageRef.set({data:{provider:p.id,accountHash:sha(p.accountId),period,reserved:used+count,baselineUsed:baseline,...(rolling?{buckets}:{}),limit:p.stopCharacters,requests:(old?.requests||0)+1,updatedAt:now,blockedUntil:old?.blockedUntil||0}});
  await anchorRef.set({data:{provider:p.id,accountHash:sha(p.accountId),latestMonth:current.month,createdAt:anchor?.createdAt||now,updatedAt:now}});
  return {allowed:true,usageId:id+'-'+period,month:current.month};
 });}catch(e){throw error('TRANSLATION_QUOTA_STORAGE_UNAVAILABLE',e,'reserve');}
}
async function block(db,usageId,now,code){
 if(!/HTTP_(401|402|403|429)|AccessDenied|InvalidAccess|Quota|Balance|LimitExceeded/i.test(code))return;
 try{await db.runTransaction(async tx=>{const ref=tx.collection('translationUsage').doc(usageId),fresh=await read(ref);if(fresh)await ref.update({data:{blockedUntil:now+(/429/.test(code)?60000:15*60000)}});});}catch(e){}
}
function valid(text,target){return !!text&&text.length<=1000&&(target==='zh'?/[\u3400-\u9fff]/.test(text):/[A-Za-z]/.test(text));}
function createRouter({db,configs=configuration(),send=Providers.send,now=Date.now,scope='household'}={}){
 async function translate(text,target,{deadline=now()+8000}={}){
  if(!['en','zh','id'].includes(target)||typeof text!=='string'||!text.trim()||text.length>1000)throw error('TRANSLATION_INVALID');
  const enabled=configs.filter(p=>p.ready);if(!enabled.length)throw error('TRANSLATION_UNCONFIGURED');
  await ensureStore(db);
  // Account identities, not rotating access keys, define the billing ledger. Cache entries are household-scoped.
  const cacheId=sha(JSON.stringify([Policy.version,scope,target,text,enabled.map(p=>[p.id,p.accountId])])),token=crypto.randomUUID(),started=now();
  // A cache permission mistake must not expose family notes. Key rotation may invalidate
  // cache ciphertext, but cannot reset the independently account-scoped quota ledger.
  const cacheKey=crypto.createHash('sha256').update(JSON.stringify(enabled.map(p=>[p.id,p.key,p.secret]))).digest();
  const open=saved=>{try{const seal=saved?.sealed;if(!seal)return '';const decipher=crypto.createDecipheriv('aes-256-gcm',cacheKey,Buffer.from(seal.iv,'base64'));decipher.setAuthTag(Buffer.from(seal.tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(seal.data,'base64')),decipher.final()]).toString('utf8');}catch(e){return '';}};
  const seal=value=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',cacheKey,iv),data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return {iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};};
  let claim;try{claim=await db.runTransaction(async tx=>{const ref=tx.collection('translationCache').doc(cacheId),saved=await read(ref),value=open(saved);if(valid(value,target))return {value};if(saved?.leaseUntil>started)return {busy:true};await ref.set({data:{token,leaseUntil:started+30000,target,updatedAt:started}});return {claimed:true};});}catch(e){throw error('TRANSLATION_QUOTA_STORAGE_UNAVAILABLE',e,'cache_claim');}
  if(claim.value)return claim.value;if(claim.busy)throw error('TRANSLATION_IN_PROGRESS');
  let result,last='TRANSLATION_FREE_QUOTA_EXHAUSTED',lastCause,quotaDenied=true;
  try{
   for(const p of enabled){if(now()>=deadline){last='TRANSLATION_DEADLINE';quotaDenied=false;break;}
    // UTF-16 length conservatively counts supplementary Unicode symbols as two characters.
    const reservation=await reserve(db,p,text.length,now());if(!reservation.allowed){if(reservation.reason==='provider_unavailable'){quotaDenied=false;last='TRANSLATION_PROVIDER_UNAVAILABLE';}else if(reservation.reason!=='exhausted'){quotaDenied=false;last='TRANSLATION_QUOTA_SETUP_REQUIRED';}continue;}
    quotaDenied=false;
    if(p.period==='china-calendar-month'&&(clock(now()).month!==reservation.month||clock(now()).nextMonth-now()<60000)){last='TRANSLATION_MONTH_BOUNDARY';continue;}
    try{const translated=Language.cleanTranslation(await send(p,text,target,{deadline}));if(!valid(translated,target))throw error('TRANSLATION_INVALID');result=translated;break;}
    catch(e){lastCause=e;last=String(e.code||e.message||'TRANSLATION_UNAVAILABLE').replace(/[^A-Za-z0-9_.-]/g,'').slice(0,100);await block(db,reservation.usageId,now(),last);}
    // Failed, timed-out and interrupted requests are never refunded: the vendor may have counted them.
   }
   if(!result)throw error(quotaDenied?'TRANSLATION_FREE_QUOTA_EXHAUSTED':last,lastCause,'provider');
   try{await db.runTransaction(async tx=>{const ref=tx.collection('translationCache').doc(cacheId),fresh=await read(ref);if(fresh?.token===token)await ref.set({data:{sealed:seal(result),target,leaseUntil:0,updatedAt:now()}});});}catch(e){/* A counted result remains usable if cache persistence fails. */}
   return result;
  }finally{if(!result)try{await db.runTransaction(async tx=>{const ref=tx.collection('translationCache').doc(cacheId),fresh=await read(ref);if(fresh?.token===token)await ref.update({data:{leaseUntil:0}});});}catch(e){}}
 }
 return {translate};
}
function status(env=process.env){const configs=configuration(env);return {mode:'free-only',order:Policy.order,configured:configs.some(p=>p.ready),providers:configs.map(p=>({id:p.id,configured:p.ready,freeCharacters:p.freeCharacters,stopCharacters:p.stopCharacters,period:p.period,...(p.id==='microsoft'?{requiredTier:'F0'}:{})}))};}
function credentialChecks(id){const p=configuration().find(p=>p.id===id);if(!p)return {};return {keyLength:p.key.length,secretLength:p.secret.length,identical:p.key===p.secret,keyQuoted:/^["']|["']$/.test(p.key),secretQuoted:/^["']|["']$/.test(p.secret),multiline:/[\r\n]/.test(p.key+p.secret),secretMasked:/^[*•●]+$/.test(p.secret),secretLooksLikeAccessKey:/^AK(?:LT|TP)/.test(p.secret),keyLooksLikeAccessKey:/^AK(?:LT|TP)/.test(p.key)};}
module.exports={configuration,createRouter,reserve,clock,status,ensureStore,credentialChecks};
