(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./task-language'):root.TaskLanguage);if(typeof module==='object'&&module.exports)module.exports=api;else root.TaskShare=api;})(typeof window!=='undefined'?window:this,function(Language){
const cache=new Map();
function time(p){return [p.date,p.time].filter(Boolean).join(' ');}
function bilingual(p){const f=Language.fields(p);return {en:f.titleEn||'English translation unavailable',zh:f.titleZh||'暫無中文譯文'};}
function expensePayload(expense,task){const names=Language.fields(expense),taskNames=Language.fields(task||expense);return {kind:'expense',expenseId:expense.id||'',taskId:expense.taskId||task?.id||'',householdId:expense.householdId||'',helperId:expense.helperId||'',category:expense.category||'other',title:task?.title||expense.title,...taskNames,date:expense.date,time:task?.time||'',amount:expense.amount,payer:expense.payer||'Helper',description:expense.title,descriptionEn:names.titleEn,descriptionZh:names.titleZh,note:expense.note||'',...Language.textFields(expense,'note')};}
function description(p){return Array.from(new Set([p.descriptionEn,p.descriptionZh].map(Language.cleanTranslation).filter(Boolean))).join(' / ')||Language.cleanTranslation(p.description);}
function textLines(p){const names=bilingual(p),when=time(p);return {en:'To-do: '+names.en+' · '+when,zh:'待辦：'+names.zh+' · '+when};}
function shareDateTime(p){const date=/^(\d{4})-(\d{2})-(\d{2})$/.exec(p.date||'');return [date?date[1]+'/'+Number(date[2])+'/'+Number(date[3]):p.date,p.time].filter(Boolean).join(' ');}
function historyLabel(p,now=new Date()){
 const pad=n=>String(n).padStart(2,'0');
 const today=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
 if(p.kind!=='task'||!/^\d{4}-\d{2}-\d{2}$/.test(p.date||'')||p.date>=today)return '';
 if(p.lang==='en')return p.status==='done'?'Past task · Done':'Past task · Not done';
 return p.status==='done'?'历史完成':'历史未完成';
}
function title(p){return shareDateTime(p);}
function imageDetails(p){const names=bilingual(p),normalize=s=>Language.cleanTranslation(s).replace(/[\s/·]+/g,' ').trim().toLowerCase(),titles=new Set([names.en,names.zh,names.en+' / '+names.zh,names.zh+' / '+names.en,p.title].map(normalize)),seen=new Set();return [description(p),Language.both(p,'note')].filter(value=>{const key=normalize(value);if(!key||titles.has(key)||seen.has(key))return false;seen.add(key);return true;}).join(' · ');}
function confirmationLines(p){const names=bilingual(p);return [p.payer||p.employerName,'To-do: '+names.en,'待辦：'+names.zh,'Time / 時間：'+time(p),p.kind==='expense'?'Expense / 花費：HK$ '+(p.amount/100).toFixed(2):'',p.description?'Details / 明細：'+description(p):'',Language.both(p,'note')].filter(Boolean);}
function cardDetails(p){const names=bilingual(p),money=(Number(p.amount||0)/100).toFixed(2),parts=money.split('.');return {payer:p.payer||p.employerName||'',en:names.en,zh:names.zh,date:p.date||'',time:p.time||'',whole:parts[0],decimals:parts[1],money,details:description(p),note:Language.both(p,'note')};}
function lines(ctx,value,maxWidth){const result=[];let line='';for(const c of Array.from(String(value||''))){if(line&&ctx.measureText(line+c).width>maxWidth){result.push(line);line=c;}else line+=c;}if(line)result.push(line);return result;}
function draw(canvas,p){canvas.width=1000;canvas.height=800;const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1000,800);ctx.fillStyle='#edf5e9';ctx.fillRect(0,0,1000,800/3);ctx.textBaseline='alphabetic';
function fit(value,x,y,width,height,maxSize,minSize,color,weight){let size=maxSize,rows;do{ctx.font=(weight||600)+' '+size+'px sans-serif';rows=lines(ctx,value,width);if(rows.length*size*1.3<=height)break;size--;}while(size>minSize);const limit=Math.max(1,Math.floor(height/(size*1.3)));if(rows.length>limit){rows=rows.slice(0,limit);let last=rows[limit-1];while(last&&ctx.measureText(last+'…').width>width)last=last.slice(0,-1);rows[limit-1]=last+'…';}ctx.fillStyle=color;rows.forEach((line,i)=>ctx.fillText(line,x,y+i*size*1.3));}
const label=historyLabel(p);
fit(String((p.kind==='expense'?p.payer:(p.employerName||'Employer')+' to '+(p.helperName||'Helper'))||'Helper Help').trim(),64,116,872,label?110:160,70,30,'#173f30',700);const names=bilingual(p);
if(label){
 const completed=p.status==='done';
 ctx.font='650 35px sans-serif';
 const width=Math.ceil(ctx.measureText(label).width)+48;
 ctx.fillStyle=completed?'#d8ecd2':'#f3e8d2';
 ctx.beginPath();
 ctx.moveTo(88,208);ctx.lineTo(64+width-24,208);
 ctx.arcTo(64+width,208,64+width,232,24);
 ctx.arcTo(64+width,264,64+width-24,264,24);
 ctx.arcTo(64,264,64,240,24);
 ctx.arcTo(64,208,88,208,24);
 ctx.closePath();ctx.fill();
 ctx.fillStyle=completed?'#285840':'#795826';
 ctx.fillText(label,88,247);
}
if(p.kind==='expense'){fit(names.en,64,330,872,100,42,25,'#173f30');fit(names.zh,64,450,872,100,42,25,'#258b59');fit('HK$ '+(p.amount/100).toFixed(2),64,570,872,76,56,32,'#173f30',700);const details=imageDetails(p);if(details)fit(details,64,660,872,108,32,22,'#526b5b',400);}else{fit('To-do: '+names.en,64,350,872,150,48,28,'#173f30');fit('待辦：'+names.zh,64,538,872,150,48,28,'#258b59');fit(time(p),64,750,872,45,30,22,'#6c7e70',400);}return canvas;}
function image(p){const key=JSON.stringify([p.kind,p.payer,p.amount,p.description,p.descriptionEn,p.descriptionZh,p.note,p.noteEn,p.noteZh,p.employerName,p.helperName,p.title,p.titleEn,p.titleZh,p.zh,p.date,p.time,historyLabel(p)]);if(cache.has(key))return cache.get(key);const job=Promise.resolve().then(()=>{if(typeof document!=='undefined')return draw(document.createElement('canvas'),p).toDataURL('image/png');const canvas=draw(wx.createOffscreenCanvas({type:'2d',width:1000,height:800}),p);return new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvas,x:0,y:0,width:1000,height:800,destWidth:1000,destHeight:800,fileType:'png',success:r=>resolve(r.tempFilePath),fail:reject}));});cache.set(key,job);job.catch(()=>cache.delete(key));return job;}
function card(p){p={...p,...Language.fields(p),...Language.textFields(p,'note')};const content={title:title(p),path:'/pages/shared/index?payload='+encodeURIComponent(JSON.stringify(p))};return {...content,promise:image(p).then(imageUrl=>({...content,imageUrl})).catch(()=>content)};}
async function browserShare(p,url,fallback){try{const data=await image(p),blob=await(await fetch(data)).blob(),file=new File([blob],'task.png',{type:'image/png'});const content={title:title(p),text:title(p),url};if(navigator.canShare&&navigator.canShare({files:[file]}))content.files=[file];if(navigator.share)await navigator.share(content);else fallback();}catch(e){if(e.name!=='AbortError')fallback();}}
function appCard(){return {title:'少一點叮囑，多一點安心｜\n幫手幫 HelperHelp',path:'/pages/entry/index',imageUrl:typeof window!=='undefined'?'../assets/share/app-warm.jpg':'/assets/share/app-warm.jpg'};}
return {title,time,historyLabel,bilingual,expensePayload,textLines,confirmationLines,cardDetails,draw,image,card,appCard,browserShare};
});
