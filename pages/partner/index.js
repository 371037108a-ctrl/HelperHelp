const {call}=require('../../services/pairing-cloud');
const cloudConfig=require('../../services/cloud-config');
const localConsole=require('./local-console');
const TaskShare=require('../../services/task-share');
const answer={satisfied:'滿意',neutral:'一般',dissatisfied:'不滿意',skipped:'未回答'};
const opportunity={high:'高',medium:'中',low:'低'};
function hkMonth(){return new Date(Date.now()+8*3600000).toISOString().slice(0,7);}
function formatInvoice(items, lang) {
 const money=lang==='en'?'Net receipts':'淨收款',share=lang==='en'?'Commission':'應付分成';
 return items.map(item=>({...item,totalLabel:money+' '+item.currency+' '+(item.amount/100).toFixed(2),
  shareLabel:share+' '+item.currency+' '+(item.commission/100).toFixed(2)}));
}
Page({
 data:{house:'',lang:'zh',month:'',currentMonth:'',loading:true,busy:false,error:'',channel:'',contact:'',report:false,
  headline:'',caption:'',platformForm:{},pool:null},
 onLoad(options){
  const month=hkMonth();
  this.setData({offline:!cloudConfig.env, testRole:'platform', scope:options.scope||'', house:options.house||'',lang:options.lang==='en'?'en':'zh',month,currentMonth:month});
  return this.load();
 },
 onShareAppMessage(event){
  const ref=event?.from==='button'&&event.target?.dataset?.ref;
  const allowed=ref&&this.data.links?.some(link=>link.token===ref&&link.active);
  return allowed?{...TaskShare.appCard(),path:'/pages/entry/index?ref='+encodeURIComponent(ref)}:TaskShare.appCard();
 },
 async load(){
  const {house,month}=this.data;
  const seq=this._loadSeq=(this._loadSeq||0)+1;
  this.setData({loading:true,error:''});
  try{
   const received=this.data.offline && !house ? localConsole(this.data.testRole, month, this.data.currentMonth) : await (house?call('partnerHome',{householdId:house}):call('partnerConsole',{month,scope:this.data.scope}));
   if(seq!==this._loadSeq)return;
   if(!received.enabled)throw Error(this.data.lang==='en'?'Not available yet':'此功能尚未開通');
   if(house){this.setData({agency:received.agency,report:received.report,lead:received.lead,canManage:received.canManage});return;}
   const totals = new Map();
   const platformChannels = (received.platformSummary || []).map(row => {
    const total = totals.get(row.currency) || {currency:row.currency,gross:0,refunds:0,net:0};
    for (const field of ['gross','refunds','net']) total[field] += row[field];
    totals.set(row.currency,total);
    return {...row,grossLabel:(row.gross/100).toFixed(2),commissionLabel:(row.commission/100).toFixed(2)};
   });
   const platformTotals = [...totals.values()].map(row => ({
    currency:row.currency,gross:(row.gross/100).toFixed(2),refunds:(row.refunds/100).toFixed(2),net:(row.net/100).toFixed(2)
   }));
   this.setData({...received,month,platformChannels,platformTotals,reports:received.reports.map(row=>({...row,
    answerLabel:this.data.lang==='en'?({satisfied:'Satisfied',neutral:'Neutral',dissatisfied:'Dissatisfied'}[row.answer]||'Unanswered'):answer[row.answer]||'未回答',
    levelLabel:this.data.lang==='en'?({high:'High',medium:'Medium',low:'Low'}[row.opportunity]||'Insufficient data'):opportunity[row.opportunity]||'資料不足',
    axisLabel:row.axes.map(axis=>axis.name+' '+(axis.value??'—')).join('，')
   })),invoice:formatInvoice(received.invoice,this.data.lang)});
  }catch(error){if(seq===this._loadSeq)this.setData({error:error.message});}
  finally{if(seq===this._loadSeq)this.setData({loading:false},()=>this.drawCharts());}
 },
 changeTestRole(event){
  if(!this.data.offline)return;
  this.setData({testRole:event.currentTarget.dataset.role});
  return this.load();
 },
 async perform(task, refresh=true){
  if(this.data.offline){wx.showToast({title:'離線模式僅供查看',icon:'none'});return;}
  if(this.data.busy)return;
  this.setData({busy:true,error:''});
  try{const result=await task();if(refresh)await this.load();return result;}
  catch(error){this.setData({error:error.message});}
  finally{this.setData({busy:false});}
 },
 changeMonth(event){this.setData({month:event.detail.value});return this.load();},
 input(event){const key=event.currentTarget.dataset.field;this.setData({[key]:event.detail.value});},
 createLink(){return this.perform(()=>call('partnerCreateLink',{channel:this.data.channel}));},
 disableLink(event){return this.perform(()=>call('partnerDisableLink',{refToken:event.currentTarget.dataset.ref}));},
 async refreshReports(){
  const {month,reportCandidates}=this.data;
  return this.perform(async()=>{
   for(const row of reportCandidates)await call('partnerRunReport',{customerCode:row.customerCode,month});
  });
 },
 savePreferences(event){
  const report=event.detail.value;
  if(!report)return this.perform(()=>call('partnerPreferences',{householdId:this.data.house,report:false}));
  const zh=this.data.lang==='zh';
  wx.showModal({
   title:zh?'分享月報給 '+this.data.agency:'Share report with '+this.data.agency,
   content:zh?'月報包括家庭名稱、滿意度和五維使用信號，供該機構跟進服務。你可隨時取消分享。':'The report includes your household name, satisfaction response and usage signals for service follow-up. You can turn sharing off at any time.',
   success:({confirm})=>{if(confirm)this.perform(()=>call('partnerPreferences',{householdId:this.data.house,report:true}));else this.setData({report:false});},
   fail:()=>this.setData({report:false})
  });
 },
 requestLead(){
  const {house,lead,contact,agency,lang}=this.data;
  const candidate=lead?.candidate||agency;
  if(!candidate){wx.showModal({title:lang==='en'?'Request agency matching':'申請配對合作機構',content:lang==='en'?'The platform will suggest an agency. You can choose whether to share your contact details.':'平台會建議合作機構，聯絡資料由你確認後才交給該機構。',success:({confirm})=>{if(confirm)this.perform(()=>call('partnerRequest',{householdId:house}));}});return;}
  if(!contact.trim()){this.setData({error:lang==='en'?'Enter a contact method':'請填寫聯絡方式'});return;}
  wx.showModal({
   title:lang==='en'?'Allow contact from '+candidate:'同意 '+candidate+' 聯絡',
   content:lang==='en'?'Your household name and contact details will be sent to this agency for your request.':'同意後，平台會把家庭名稱及你填寫的聯絡方式交給此機構，供本次服務查詢。',
   success:({confirm})=>{if(confirm)this.perform(()=>call('partnerRequest',{householdId:house,confirmed:true,agencyName:candidate,contact}));}
  });
 },
 withdraw(){return this.perform(()=>call('partnerRequest',{householdId:this.data.house,withdraw:true}));},
 updateLead(event){const {id,status}=event.currentTarget.dataset;return this.perform(()=>call('partnerLeadStatus',{leadId:id,status}));},
 setAd(){const {headline,caption}=this.data;return this.perform(()=>call('partnerSetAd',{headline,caption,enabled:!!headline.trim()}));},
 async exportCsv(event){
  const kind=event.currentTarget.dataset.kind;
  return this.perform(async()=>{
   const result=await call('partnerExport',{month:this.data.month,kind});
   const path=wx.env.USER_DATA_PATH+'/'+result.fileName;
   await new Promise((success,fail)=>wx.getFileSystemManager().writeFile({filePath:path,data:result.csv,encoding:'utf8',success,fail}));
   if(wx.shareFileMessage)wx.shareFileMessage({filePath:path,fileName:result.fileName,fail:error=>{
    if(!String(error.errMsg).includes('cancel'))this.setData({error:this.data.lang==='en'?'Unable to share CSV':'無法分享 CSV'});
   }});
   else wx.setClipboardData({data:result.csv});
  },false);
 },
 async drawCharts(){
  const rows=this.data.reports||[];
  if(!rows.length)return;
  const query=wx.createSelectorQuery();
  query.selectAll('.partner-radar').fields({node:true,size:true});
  query.exec(result=>{
   for(const [index,element] of (result[0]||[]).entries()){
    const row=rows[index],canvas=element.node;
    if(!row||!canvas)continue;
    const ratio=wx.getWindowInfo?.().pixelRatio||1;
    canvas.width=element.width*ratio;canvas.height=element.height*ratio;
    const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);
    const x=element.width/2,y=element.height/2,r=Math.min(x,y)-3;
    if(r<=0)continue;
    function polygon(points,stroke,fill){
     ctx.beginPath();ctx.moveTo(...points[0]);for(const point of points.slice(1))ctx.lineTo(...point);
     ctx.closePath();ctx.strokeStyle=stroke;if(fill){ctx.fillStyle=fill;ctx.fill();}ctx.stroke();
    }
    const point=(index,value)=>[x+r*value*Math.cos(index*2*Math.PI/5-Math.PI/2),y+r*value*Math.sin(index*2*Math.PI/5-Math.PI/2)];
    for(const scale of [.33,.66,1])polygon(row.axes.map((_,i)=>point(i,scale)),'#d8e5d5');
    if(row.axes.every(axis=>axis.value!==null))polygon(row.axes.map((axis,i)=>point(i,axis.value/100)),'#477957','#b2d99d');
    else for(const [i,axis] of row.axes.entries())if(axis.value!==null){
     ctx.beginPath();ctx.arc(...point(i,axis.value/100),2.5,0,2*Math.PI);ctx.fillStyle='#477957';ctx.fill();
    }
   }
  });
 },
 setPlatform(event){const key=event.currentTarget.dataset.field;this.setData({['platformForm.'+key]:event.detail.value});},
 provision(){
  const {agencyId,name,memberId,role,rateBps}=this.data.platformForm;
  return this.perform(()=>call('partnerProvision',{agencyId,name,memberId,role,rateBps:rateBps===''?NaN:Number(rateBps)}));
 },
 async loadPool(){
  return this.perform(async()=>{const result=await call('partnerListPool');this.setData({pool:result,'platformForm.leadId':''});},false);
 },
 chooseLead(event){this.setData({'platformForm.leadId':event.currentTarget.dataset.id});},
 assignLead(){
  const {leadId}=this.data.platformForm;
  return this.perform(async()=>{await call('partnerAssignLead',{leadId});
   this.setData({pool:await call('partnerListPool'),'platformForm.leadId':''});},false);
 },
 confirmInvoice(event){return this.perform(()=>call('partnerSettleMonth',{month:this.data.month,currency:event.currentTarget.dataset.currency,step:'confirm'}));},
 setApprover(event){
  const {approverId}=this.data.platformForm;
  return this.perform(()=>call('partnerSetApprover',{memberId:(approverId||'').trim(),active:event.currentTarget.dataset.active==='grant'}));
 },
 operateInvoice(event){const {agencyId,currency,paymentReference}=this.data.platformForm;return this.perform(()=>call('partnerSettleMonth',{agencyId,month:this.data.month,currency,paymentReference,step:event.currentTarget.dataset.step}));},
 recordPayment(){
  const {eventId,order,householdId,kind,amount,feeAmount,currency}=this.data.platformForm;
  return this.perform(async()=>{
   await call('partnerRecordPayment',{eventId,order,householdId,kind,amount:Number(amount),feeAmount:Number(feeAmount||0),currency});
   wx.showToast({title:'已核對入帳'});
  },false);
 }
});
