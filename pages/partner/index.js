const categoryExamples=require('./category-examples');
const {call}=require('../../services/pairing-cloud');
const cloudConfig=require('../../services/cloud-config');
const localConsole=require('./local-console');
const revenueSample=require('./revenue-sample');
const TaskShare=require('../../services/task-share');
const answer={satisfied:'滿意',neutral:'一般',dissatisfied:'不滿意',skipped:'未回答'};
const opportunity={high:'高',medium:'中',low:'低'};
function hkMonth(){return new Date(Date.now()+8*3600000).toISOString().slice(0,7);}
function formatInvoice(items, lang) {
 const money=lang==='en'?'Net receipts':'淨收款',share=lang==='en'?'Commission':'應付分成';
 return items.map(item=>({...item,totalLabel:money+' '+item.currency+' '+(item.amount/100).toFixed(2),
  shareLabel:share+' '+item.currency+' '+(item.commission/100).toFixed(2)}));
}
const money=(value,currency)=> (currency==='HKD'?'HK$':currency+' ')+(value/100).toFixed(2);
function revenueChart(row,prior,isCommission){
 const field=isCommission?'commission':'gross', previous=prior?.[row.currency]?.[field];
 const current=row[field], scale=Math.max(1,current,previous||0);
 const change=previous>0?(current/previous-1)*100:null;
 return {amount:money(current,row.currency),prior:previous==null?'上月暫無資料':'上月 '+money(previous,row.currency),
  hasPrior:previous!=null,outer:previous==null?360:360*Math.max(0,current)/scale,inner:360*Math.max(0,previous||0)/scale,
  change:change==null?'本月':(change>0?'+':'')+change.toFixed(1)+'%',
  comparison:previous==null?'上月無資料':change==null?'上月金額為零':'較上月'};
}
const fsManager=()=>wx.getFileSystemManager();
function priorMonth(month){
 const date=new Date(month+'-01T00:00:00Z');date.setUTCMonth(date.getUTCMonth()-1);return date.toISOString().slice(0,7);
}
function operationalChart(section,values,previous,comparisonError=false){
 const index=section==='natural'?0:3, value=values?.[index],prior=previous?.[index];
 if(value==null)return null;
 const unit=index===0?' 戶':' 人',scale=Math.max(1,value,prior||0);
 const change=prior>0?(value/prior-1)*100:null;
 return {amount:value+unit,prior:prior==null?(comparisonError?'暫無法取得上月數據':'上月暫無資料'):'上月 '+prior+unit,
  hasPrior:prior!=null,outer:prior==null?360:360*value/scale,inner:360*(prior||0)/scale,
  change:change==null?'本月':(change>0?'+':'')+change.toFixed(1)+'%',
  comparison:prior==null?'':change==null?'上月為零':'較上月'};
}
function businessChart(totals,priorCommission){
 const total=totals?.find(row=>row.currency==='HKD')||totals?.[0]||{currency:'HKD',commission:0};
 const previous=Object.fromEntries(Object.entries(priorCommission||{}).map(([currency,commission])=>[currency,{commission}]));
 return revenueChart(total,previous,true);
}
function conversionChart(value,prior){
 if(value==null)return null;
 const scale=Math.max(1,value,prior||0),delta=prior==null?null:value-prior;
 return {amount:value.toFixed(1)+'%',prior:prior==null?'上月暫無資料':'上月 '+prior.toFixed(1)+'%',
  hasPrior:prior!=null,outer:prior==null?360:360*value/scale,inner:360*(prior||0)/scale,
  change:delta==null?'本月':(delta>0?'+':'')+delta.toFixed(1)+' 點',comparison:delta==null?'':'較上月'};
}
const acquisitionChannels=[
 {key:'institution',label:'機構推薦',color:'#286344',track:'#e4eee4'},
 {key:'influencer',label:'大 V 推薦',color:'#7953a0',track:'#eee7f5'},
 {key:'direct',label:'自然流量',color:'#a16a28',track:'#f3e9da'}
];
function acquisitionView(totals,days){
 const total=acquisitionChannels.reduce((sum,channel)=>sum+(totals[channel.key]||0),0);
 return {total,days,channels:acquisitionChannels.map(channel=>{
  const count=totals[channel.key]||0;
  return {...channel,count,arc:total?count/total*360:0};
 })};
}
function acquisitionExample(month,currentMonth,values){
 if(!values)return null;
 const [year,number]=month.split('-').map(Number);
 const length=month===currentMonth?Number(new Date(Date.now()+8*3600000).toISOString().slice(8,10)):new Date(Date.UTC(year,number,0)).getUTCDate();
 const totals={direct:values[0],institution:values[1],influencer:month===currentMonth?8:5};
 const days=Array.from({length},(_,index)=>({day:index+1,direct:0,institution:0,influencer:0}));
 if(length){
  acquisitionChannels.forEach(({key},index)=>{
   for(let i=0;i<totals[key];i++)days[(i*i+index*7+i*5)%length][key]++;
  });
 }
 return acquisitionView(totals,days);
}
const operationsLabels=['自然新增家庭','機構推薦新增家庭','日活用戶（DAU）','月活用戶（MAU）','日活家庭','月活家庭','月活雇主','月活佣工','本月新增待辦','本月新配對家庭'];
Page({
 data:{house:'',lang:'zh',month:'',currentMonth:'',loading:true,busy:false,error:'',channel:'',contact:'',report:false,
  headline:'',caption:'',platformForm:{},pool:null},
 async refreshMembershipBilling(enabled){
  if(this.data.membershipBillingBusy)return;
  const previous=this.data.membershipBillingState;
  this.setData({membershipBillingBusy:true,membershipBillingError:'',membershipBillingState:typeof enabled==='boolean'?enabled:previous});
  try{
   const result=await call('membershipBillingConfig',typeof enabled==='boolean'?{enabled}:{});
   if(typeof result.billingEnabled!=='boolean')throw Error('無法讀取收費設定');
   this.setData({membershipBillingState:result.billingEnabled,paymentReady:result.paymentReady===true});
  }catch(error){this.setData({membershipBillingState:previous,membershipBillingError:error.message||'無法讀取收費設定'});}
  finally{this.setData({membershipBillingBusy:false});}
 },
 changeMembershipBilling(event){this.refreshMembershipBilling(event.detail.value===true);},
 onLoad(options={}){
  if(['approver','agency','influencer'].includes(options.managementInvite)&&/^[a-f0-9]{48}$/.test(options.token||'')){
   this._managementInviteToken=options.token;
   this.setData({managementInvite:options.managementInvite,loading:false});
   return;
  }
  const month=hkMonth();
  if(options.scope==='influencer'){
   this.setData({scope:'influencer',month,currentMonth:month,offline:!cloudConfig.env});
   return this.loadInfluencerOverview().then(()=>this.startPartnerGuide());
  }
  const sample=options.revenueSample==='1' && wx.getAccountInfoSync?.().miniProgram?.envVersion==='develop';
  this.setData({sample,sampleTransactions:sample?revenueSample.transactions:[],offline:sample||!cloudConfig.env, testRole:'platform', scope:options.scope||'', house:sample?'':options.house||'',lang:options.lang==='en'?'en':'zh',month,currentMonth:month});
  const section=options.sampleSection;
  const title={receipts:'訂閱收入',commission:'收入分成'}[section];
  if (title && Object.prototype.hasOwnProperty.call({receipts:1,commission:1},section)){
   this.setData({sample:true,platformSection:section,platformSectionTitle:title});
   this.setData({house:'',sampleTransactions:revenueSample.transactions});
  }
  return this.load().then(()=>{if(this.data.scope==='agency')return this.loadPermissions().then(()=>this.loadAgencyDashboard()).then(()=>this.startPartnerGuide());if(this.data.role==='platform'&&!this.data.sample&&!this.data.offline)return this.refreshMembershipBilling();});
 },
 onShareAppMessage(event){
  const share=event?.from==='button'&&event.target?.dataset?.share;
  const referral=this.data.influencerReferral;
  if(event?.from==='button'&&event.target?.dataset?.share==='referral'&&this.data.businessCode?.token)return {...TaskShare.appCard(),path:'/pages/entry/index?ref='+encodeURIComponent(this.data.businessCode.token)};
  if(event?.from==='button'&&event.target?.dataset?.share==='management'&&this._permissionCode){
   const invite=this._permissionCode;
   return {title:invite.title,path:'/pages/partner/index?managementInvite='+invite.kind+'&token='+invite.token};
  }
  const ref=event?.from==='button'&&event.target?.dataset?.ref;
  const allowed=ref&&this.data.links?.some(link=>link.token===ref&&link.active);
  return allowed?{...TaskShare.appCard(),path:'/pages/entry/index?ref='+encodeURIComponent(ref)}:TaskShare.appCard();
 },
 async load(){
  const {house,month}=this.data;
  const seq=this._loadSeq=(this._loadSeq||0)+1;
  this.setData({loading:true,error:''});
  try{
   const received=this.data.sample ? {...localConsole('platform',month,this.data.currentMonth),platformSummary:revenueSample.summary(month,this.data.currentMonth),priorRevenue:revenueSample.prior(month,this.data.currentMonth)} : this.data.offline && !house ? localConsole(this.data.testRole, month, this.data.currentMonth) : await (house?call('partnerHome',{householdId:house}):call('partnerConsole',{month,scope:this.data.scope}));
   if(seq!==this._loadSeq)return;
   if(!received.enabled)throw Error(this.data.lang==='en'?'Not available yet':'此功能尚未開通');
   if(house){this.setData({agency:received.agency,report:received.report,lead:received.lead,canManage:received.canManage});return;}
   const totals = new Map();
   const platformChannels = (received.platformSummary || []).map(row => {
    const total = totals.get(row.currency) || {currency:row.currency,gross:0,refunds:0,net:0,commission:0};
    if(!row.configurationOnly){
     for (const field of ['gross','refunds','net','commission']) total[field] += row[field];
     totals.set(row.currency,total);
    }
    if(this.data.sample&&row.commissionRule){
     row.commissionRule=this._sampleCommissionRules?.[month+'|'+row.agencyId]||row.commissionRule;
    }
    return {...row,grossLabel:(row.gross/100).toFixed(2),commissionLabel:(row.commission/100).toFixed(2)};
   });
   const platformTotals = [...totals.values()].map(row => ({
    currency:row.currency,commission:(row.commission/100).toFixed(2),gross:(row.gross/100).toFixed(2),refunds:(row.refunds/100).toFixed(2),net:(row.net/100).toFixed(2)
   }));
   const prior=received.priorRevenue||{};
   const receipts=[...totals.values()], isCommission=this.data.platformSection==='commission';
   const chart=receipts.length===1?revenueChart(receipts[0],prior,isCommission):null;
   this.setData({...received,month,platformChannels,platformTotals,revenueChart:chart,
    agencyRevenue:platformChannels.filter(row=>row.agencyId&&row.channelKind!=='influencer'),
    hasAgencyReceipts:platformChannels.some(row=>!row.configurationOnly&&row.agencyId&&row.channelKind!=='influencer'),
    hasInfluencerReceipts:platformChannels.some(row=>!row.configurationOnly&&row.channelKind==='influencer'),
    influencerRevenue:platformChannels.filter(row=>row.channelKind==='influencer'),directRevenue:platformChannels.filter(row=>!row.agencyId),
    revenueTotalsRaw:receipts,priorRevenue:prior,reports:received.reports.map(row=>({...row,
    answerLabel:this.data.lang==='en'?({satisfied:'Satisfied',neutral:'Neutral',dissatisfied:'Dissatisfied'}[row.answer]||'Unanswered'):answer[row.answer]||'未回答',
    levelLabel:this.data.lang==='en'?({high:'High',medium:'Medium',low:'Low'}[row.opportunity]||'Insufficient data'):opportunity[row.opportunity]||'資料不足',
    axisLabel:row.axes.map(axis=>axis.name+' '+(axis.value??'—')).join('，')
   })),invoice:formatInvoice(received.invoice,this.data.lang)});
  }catch(error){if(seq===this._loadSeq)this.setData({error:error.message});}
  finally{if(seq===this._loadSeq)this.setData({loading:false},()=>{this.drawCharts();if(!this.data.platformSection){this.refreshFamilyRemovalBadge();this.refreshPlatformPendingBadges();}});}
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
  catch(error){wx.showModal({title:this.data.lang==='en'?'Action failed':'操作未完成',content:error.message,showCancel:false});}
  finally{this.setData({busy:false});}
 },
 async submitManagementInvite(){
  const kind=this.data.managementInvite,name=(this.data.inviteName||'').trim();
  if((!name&&kind!=='influencer')||this.data.busy||!this._managementInviteToken)return;
  this.setData({busy:true,inviteError:''});
  try{
   const result=kind==='influencer'
    ?await call('partnerInfluencer',{step:'accept',token:this._managementInviteToken})
    :await call(kind==='agency'?'partnerAgencyAccept':'partnerApproverAccept',{token:this._managementInviteToken,name});
   if(result?.enabled===false)throw Error('此功能尚未開通');
   this._managementInviteToken=null;
   if(kind==='approver')wx.setStorageSync('helperhelp-approver-pending-until',Date.now()+120000);
   this.setData({inviteDone:true,invitePartnerName:result.name||'',partnerBindingSuccess:kind!=='approver'});
   if(kind!=='approver')this._bindingRedirect=setTimeout(()=>this.enterBoundPartner(kind),1400);
  }catch(error){this.setData({inviteError:error.message});}
  finally{this.setData({busy:false});}
 },
 enterBoundPartner(kind){
  clearTimeout(this._bindingRedirect);
  const scope=kind==='influencer'?'influencer':'agency';
  wx.redirectTo({url:'/pages/partner/index?scope='+scope,fail:()=>this.setData({partnerBindingSuccess:false})});
 },
 async startPartnerGuide(){
  const {scope,offline,error}=this.data;
  if(offline||error||!['agency','influencer'].includes(scope))return;
  try{
   const access=await call('partnerAccess');
   if(!access[scope]||!access.userId||this._partnerUnloaded)return;
   const version=scope==='influencer'?'v2':'v1';
   const key='helperhelp-partner-guide-'+version+'-'+scope+'-'+access.userId;
   if(wx.getStorageSync(key))return;
   this._partnerGuideKey=key;
   this.showPartnerGuideStep(1);
  }catch(error){console.warn('Partner onboarding access unavailable');}
 },
 showPartnerGuideStep(step){
  this.setData({partnerGuideStep:step},()=>{
   wx.pageScrollTo({selector:'#'+this.data.scope+'-guide-'+step,offsetTop:-220,duration:250});
  });
 },
 advancePartnerGuide(){
  const step=this.data.partnerGuideStep;
  if(!step)return;
  if(step<3){this.showPartnerGuideStep(step+1);return;}
  if(this._partnerGuideKey)wx.setStorageSync(this._partnerGuideKey,true);
  this.setData({partnerGuideStep:0,partnerFirstInviteOpen:true});
 },
 closePartnerFirstInvite(){
  this.setData({partnerFirstInviteOpen:false});
  if(this.data.scope==='influencer')return this.openInfluencerSection({currentTarget:{dataset:{mode:'referral'}}});
  return this.openPlatformSection({currentTarget:{dataset:{section:'referral'}}});
 },
 leaveInvite(event){
  if(event.currentTarget.dataset.influencer){wx.redirectTo({url:'/pages/partner/index?scope=influencer'});return;}
  if(event.currentTarget.dataset.agency){
   wx.redirectTo({url:'/pages/partner/index?scope=agency'});return;
  }
  if(getCurrentPages().length>1)wx.navigateBack();
  else wx.reLaunch({url:'/pages/entry/index'});
 },
 async openPermission(event){
  const page=typeof event==='string'?event:event.currentTarget.dataset.page;
  const titles={access:'權限管理',approvers:'審批人管理',approval:'審批確認',organizations:'機構權限管理',directory:'已有機構合作',organization:'機構資料',review:'機構權限審核',influencers:'大 V 權限管理',influencerDirectory:'已有大 V 合作'};
  if(!titles[page])return;
  this._permissionLoad=(this._permissionLoad||0)+1;
  if(page==='organization')this.setData({selectedOrganizationId:event.currentTarget.dataset.id});
  this.setData({permissionPage:page,permissionTitle:titles[page],permissionError:'',permissionLoading:false,permissionTab:'pending'});
  if(page==='influencerDirectory')return this.loadInfluencerDirectory();
  if(['approvers','approval','organizations','directory','organization','review'].includes(page))await this.loadPermissions();
 },
 backManagementHeader(event){
  if(this.data.scope==='influencer'&&this.data.influencerMode){this.setData({influencerMode:''});return;}
  if(this.data.familyReport)return this.closeFamilyReport();
  if(this.data.managementInvite)return this.leaveInvite(event);
  if(this.data.permissionPage)return this.backPermission();
  return this.backPlatformSection();
 },
 backPermission(){
  const {permissionPage}=this.data;
  const parent={approval:'approvers',directory:'organizations',organization:'directory',review:'organizations',influencerDirectory:'influencers'}[permissionPage];
  if(parent)return this.openPermission(parent);
  this._permissionLoad=(this._permissionLoad||0)+1;
  this.setData({permissionPage:'',permissionTitle:'',permissionLoading:false,permissionError:''});
  this.refreshPlatformPendingBadges();
 },
 async refreshPlatformPendingBadges(){
  if(this.data.role!=='platform'||this.data.scope==='agency'||this.data.offline||this.data.sample||this.data.permissionPage)return;
  const request=this._platformPendingRequest=(this._platformPendingRequest||0)+1;
  const [approvers,organizations]=await Promise.allSettled([call('partnerApproverList'),call('partnerAgencyDirectory')]);
  if(request!==this._platformPendingRequest)return;
  const counts={};
  if(approvers.status==='fulfilled')counts.platformApproverPending=approvers.value.pending?.length||0;
  if(organizations.status==='fulfilled')counts.platformOrganizationPending=organizations.value.pending?.length||0;
  this.setData(counts);
 },
 async loadPermissions(){
  const {permissionPage,scope}=this.data;
  const request=this._permissionLoad=(this._permissionLoad||0)+1;
  this.setData({permissionLoading:true,permissionError:''});
  try{
   if(['approvers','approval'].includes(permissionPage)){
    const roster=await call('partnerApproverList');
    const dateLabel=value=>value?new Date(value+8*3600000).toISOString().slice(0,16).replace('T',' '):'';
    roster.pending=roster.pending.map(row=>({...row,dateLabel:dateLabel(row.submittedAt)}));
    roster.members=roster.members.map(row=>({...row,dateLabel:dateLabel(row.updatedAt)}));
    if(request===this._permissionLoad)this.setData({approverRoster:roster});
   }else if(scope==='agency'||['organizations','directory','organization','review'].includes(permissionPage)){
    const directory=await call('partnerAgencyDirectory',{ownOnly:scope==='agency'});
    directory.agencies=directory.agencies.map(row=>({...row,memberLabel:row.members.length?row.members.map(member=>member.name).join('、'):'等待首位管理員綁定'}));
    const selected=directory.agencies.find(row=>row.id===this.data.selectedOrganizationId);
    if(request===this._permissionLoad)this.setData({permissionDirectory:directory,selectedOrganization:selected||null,ownOrganization:scope==='agency'?directory.agencies[0]:null});
   }
  }catch(error){if(request===this._permissionLoad)this.setData({permissionError:/Unsupported pairing action/i.test(error.message)?'目前雲端版本未提供機構權限接口，請更新 pairing 雲函數後重試。':error.message});}
  finally{if(request===this._permissionLoad)this.setData({permissionLoading:false});}
 },
 permissionTab(event){this.setData({permissionTab:event.currentTarget.dataset.tab});},
 openAgencyForm(){this.setData({permissionDialog:'agencyForm',agencyForm:{}});},
 updateAgencyForm(event){this.setData({['agencyForm.'+event.currentTarget.dataset.field]:event.detail.value});},
 async issuePermissionCode(event){
  const kind=event.currentTarget.dataset.kind;
  const action={approver:'partnerApproverInvite',agency:'partnerAgencyInvite',delegate:'partnerAgencyDelegate',reissue:'partnerAgencyReissue'}[kind];
  const input={...(this.data.agencyForm||{})};
  if(kind==='agency'&&!['name','contact','contactMethod'].every(key=>input[key]?.trim())){
   wx.showToast({title:'請填齊三項機構資料',icon:'none'});return;
  }
  const result=await this.perform(()=>call(action,{...input,agencyId:event.currentTarget.dataset.id}),false);
  if(!result?.qr)return;
  this.closePermissionDialog();
  const title=kind==='approver'?'審批人邀請碼':kind==='delegate'?'新增管理員邀請碼':'機構綁定碼';
  const file=wx.env.USER_DATA_PATH+'/management-invite-'+Date.now()+'.png';
  try{fsManager().writeFileSync(file,result.qr.split(',')[1],'base64');}
  catch(error){
   wx.showToast({title:'邀請碼已產生，但無法寫入圖片',icon:'none'});
  }
  this._permissionCode={kind:kind==='approver'?'approver':'agency',title,token:result.token,file};
  this.setData({permissionDialog:'code',permissionCodeTitle:title,permissionCodeImage:file,permissionCodeShareAsImage:this._permissionCode.kind!=='approver'});
 },
 sharePermissionCodeImage(){
  const file=this._permissionCode?.file;
  if(file)wx.showShareImageMenu({path:file});
 },
 savePermissionCode(){
  if(!this._permissionCode)return;
  wx.saveImageToPhotosAlbum({filePath:this._permissionCode.file,success:()=>wx.showToast({title:'已保存',icon:'success'}),
   fail:()=>wx.showToast({title:'無法保存，請確認相簿權限',icon:'none'})});
 },
 closePermissionDialog(){
  if(this._permissionCode){
   try{fsManager().unlinkSync(this._permissionCode.file);}catch(error){}
   this._permissionCode=null;
  }
  this.setData({permissionDialog:'',permissionCodeImage:''});
 },
 async updateApproverPermission(event){
  const {id,operation}=event.currentTarget.dataset;
  const title={grant:'確認授權？',reject:'拒絕申請？',revoke:'移除審批人？'}[operation];
  const answer=await wx.showModal({title});
  if(!answer.confirm)return;
  const result=await this.perform(()=>call('partnerSetApprover',{recordId:id,active:operation==='grant'}),false);
  if(result)await this.loadPermissions();
 },
 async updateAgencyRemoval(event){
  const {step,kind,id}=event.currentTarget.dataset;
  const title={request:kind==='agency'?'申請移除機構？':'申請移除管理員？',approve:'批准移除？',reject:'退回申請？'}[step];
  const answer=await wx.showModal({title,content:step==='request'?'由平台創建人確認後生效。':''});
  if(!answer.confirm)return;
  const result=await this.perform(()=>call('partnerAgencyRemoval',{step,kind,agencyId:this.data.selectedOrganizationId,memberId:id,recordId:id}),false);
  if(result){wx.showToast({title:step==='request'?'已提交審核':'已處理',icon:'success'});await this.loadPermissions();}
 },
 async loadFreeUseCodes(){
  const result=await this.perform(()=>call('partnerFreeUseCode',{step:'list'}),false);
  if(result?.codes)this.setData({freeUseCodes:result.codes});
 },
 async createFreeUseCode(){
  const result=await this.perform(()=>call('partnerFreeUseCode',{step:'create'}),false);
  if(!result?.code)return;
  if(this.data.platformSection==='freeUseCodes')this.setData({newFreeUseCode:result.code});
  await this.loadFreeUseCodes();
 },
 copyFreeUseCode(){if(this.data.newFreeUseCode)wx.setClipboardData({data:this.data.newFreeUseCode});},
 async revokeFreeUseCode(event){
  const codeId=event.currentTarget.dataset.id;
  const result=await wx.showModal({title:'撤銷免費使用碼？',content:'已兌換的家庭將失去此碼提供的免費權益。'});
  if(!result.confirm)return;
  if(await this.perform(()=>call('partnerFreeUseCode',{step:'revoke',codeId}),false)){
   this.setData({newFreeUseCode:''});
   await this.loadFreeUseCodes();
  }
 },
 async openInfluencerSection(event){
  const {mode,example}=event.currentTarget.dataset;
  if(!['referral','families','data'].includes(mode))return;
  const label={referral:'用戶推薦碼',families:'用戶管理',data:'用戶數據'}[mode];
  this.setData({influencerMode:mode,influencerModeTitle:label,platformSectionTitle:label,influencerExample:example===true,influencerError:'',influencerReferral:null,influencerReferralError:'',influencerReferralLoading:false});
  if(this.data.scope==='influencer')return;
  if(example===true){
   this.setData({influencerSelected:'',influencerOverview:{
    commissionChart:businessChart([{currency:'HKD',commission:3960}],{HKD:2970}),name:'家庭好物研究所',familyCount:18,monthlyCount:3,visitors:126,rate:10,
    totals:[{currency:'HKD',receiptsLabel:'HK$396.00',commissionLabel:'HK$39.60'}],
    families:[{id:'HH-DEMO-01',dateLabel:this.data.month+'-05'},{id:'HH-DEMO-02',dateLabel:this.data.month+'-08'},{id:'HH-DEMO-03',dateLabel:this.data.month+'-09'}]
   }});
   return;
  }
  const selection=this.data.influencerSelected;
  const result=await this.perform(()=>call('partnerInfluencer',{step:'directory',includeDeleted:mode!=='referral'}),false);
  if(!result?.partners)return;
  const partners=result.partners.filter(row=>mode==='referral'||row.bound||row.deleted);
  const selected=partners.find(row=>row.id===selection)||partners[0];
  this.setData({influencerPartners:partners,influencerSelected:selected?.id||'',influencerOverview:null});
  if(selected)await this.loadInfluencerChannel(selected);
 },
 toggleInfluencerExamples(){this.setData({influencerExamplesExpanded:!this.data.influencerExamplesExpanded});},
 changeInfluencerChannel(event){
  const selected=this.data.influencerPartners?.[Number(event.detail.value)];
  if(!selected)return;
  this.setData({influencerSelected:selected.id,influencerOverview:null});
  return this.loadInfluencerChannel(selected);
 },
 loadInfluencerChannel(selected){
  if(this.data.influencerMode==='referral'){
   this.setData({influencerOverview:{name:selected.name}});
   return;
  }
  return this.loadInfluencerOverview(selected.id);
 },
 async removeInfluencerFamily(event){
  const {id,record}=event.currentTarget.dataset,agencyId=this.data.influencerSelected;
  const answer=await wx.showModal({title:'移除推薦家庭？',content:'移除後會保留家庭帳號和歷史帳目。'});
  if(!answer.confirm)return;
  if(this.data.influencerExample){
   this.setData({'influencerOverview.families':this.data.influencerOverview.families.filter(row=>row.id!==id)});return;
  }
  const result=await this.perform(()=>call('partnerInfluencer',{step:'remove',recordId:record,agencyId}),false);
  if(result)await this.retryInfluencerOverview();
 },
 async loadInfluencerDirectory(){
  const result=await this.perform(()=>call('partnerInfluencer',{step:'directory'}),false);
  if(result?.partners)this.setData({influencerPartners:result.partners,influencerSelected:null,influencerOverview:null});
 },
 openInfluencerForm(){if(['platform','approver'].includes(this.data.role))this.setData({permissionDialog:'influencerForm',influencerForm:{}});},
 updateInfluencerForm(event){this.setData({['influencerForm.'+event.currentTarget.dataset.field]:event.detail.value});},
 async deleteInfluencerPartner(event){
  const {id,name}=event.currentTarget.dataset;
  if(!id||this.data.busy)return;
  const choice=await wx.showModal({title:'刪除大 V 合作',content:'確認刪除「'+name+'」？刪除後，對方將失去此合作的專區權限，推薦碼會停用。',confirmText:'確認刪除',confirmColor:'#a83f3f'});
  if(!choice.confirm||this.data.permissionPage!=='influencerDirectory'||this.data.busy)return;
  const result=await this.perform(()=>call('partnerInfluencer',{step:'deletePartner',agencyId:id,confirmed:true}),false);
  if(result?.ok)await this.loadInfluencerDirectory();
 },
 async issueInfluencerInvite(event){
  const agencyId=event.currentTarget.dataset.id,form=this.data.influencerForm||{};
  const name=(form.name||'').trim(),contactMethod=(form.contactMethod||'').trim();
  if(!agencyId&&(!name||!contactMethod)){wx.showToast({title:'請填寫名稱與聯絡方式',icon:'none'});return;}
  const result=await this.perform(()=>call('partnerInfluencer',{step:agencyId?'reissue':'create',agencyId,name,contactMethod}),false);
  if(!result?.token||!result?.qr)return;
  this.closePermissionDialog();
  const file=wx.env.USER_DATA_PATH+'/influencer-bind-'+Date.now()+'.png',title='大 V 合作綁定碼';
  try{fsManager().writeFileSync(file,result.qr.split(',')[1],'base64');}
  catch(error){wx.showToast({title:'無法開啟綁定碼圖片',icon:'none'});return;}
  this._permissionCode={kind:'influencer',title,token:result.token,file};
  this.setData({permissionDialog:'code',permissionCodeTitle:title,permissionCodeImage:file,permissionCodeShareAsImage:this._permissionCode.kind!=='approver'});
 },
 async selectInfluencerOverview(event){
  const agencyId=event.currentTarget.dataset.id;
  this.setData({influencerSelected:agencyId,influencerOverview:null});
  await this.loadInfluencerOverview(agencyId);
 },
 async loadInfluencerOverview(agencyId){
  const request=this._influencerLoad=(this._influencerLoad||0)+1,month=this.data.month;
  this.setData({influencerLoading:true,influencerError:'',loading:false});
  try{
   const result=await call('partnerInfluencer',{step:'overview',agencyId,month});
   if(request!==this._influencerLoad)return;
   if(result.enabled===false)throw Error('此功能尚未開通');
   this.setData({influencerOverview:{...result,commissionChart:businessChart(result.totals,result.priorCommission),rate:(result.rateBps||0)/100,totals:(result.totals||[]).map(row=>({...row,receiptsLabel:money(row.receipts,row.currency),commissionLabel:money(row.commission,row.currency)})),families:result.families.map(row=>({...row,dateLabel:new Date(row.joinedAt+8*3600000).toISOString().slice(0,10)}))}});
  }catch(error){if(request===this._influencerLoad)this.setData({influencerError:error.message});}
  finally{if(request===this._influencerLoad)this.setData({influencerLoading:false});}
 },
 retryInfluencerOverview(){return this.loadInfluencerOverview(this.data.influencerSelected);},
 openPlatformCategory(event){
  const section=event.currentTarget.dataset.section;
  const title={income:'收入管理',access:'權限管理',agencies:'機構合作'}[section];
  this.setData({platformCategory:section,platformCategoryTitle:title,platformSection:'',platformSectionTitle:''});
 },
 toggleCategoryExamples(event){
  const field=event.currentTarget.dataset.group==='operations'?'operationsExamplesExpanded':'businessExamplesExpanded';
  this.setData({[field]:!this.data[field]});
 },
 openPlatformSection(event){
  const section=event.currentTarget.dataset.section;
  const title={receipts:'訂閱收入',commission:'收入分成',payments:'收款與退款',approvers:'審批人管理',contracts:'機構與合同',traffic:'自然流量',reports:'推薦家庭與月報',referral:'用戶推薦碼',families:'用戶管理',data:'用戶數據',natural:'新增用戶數據',activity:'日活與月活',conversion:'試用付費轉化',removalNotices:'家庭移除通知',influencerOverview:'大 V 合作',freeUseCodes:'免費使用碼'}[section];
  this._revenueRequest=(this._revenueRequest||0)+1;
  const rows=this.data.revenueTotalsRaw||[];
  this.setData({categoryExample:event.currentTarget.dataset.example===true,platformSection:section,platformSectionTitle:title,selectedRevenueChannel:null,revenueFamilies:[],revenueError:'',
   revenueChart:rows.length===1?revenueChart(rows[0],this.data.priorRevenue,section==='commission'):null});
  if(section==='removalNotices')return this.loadFamilyRemovalNotices();
  if(section==='influencerOverview')return this.openInfluencerSection(event);
  if(section==='freeUseCodes')return this.loadFreeUseCodes();
  if(['referral','families','data','natural','activity','conversion'].includes(section))return this.loadCategoryData();
 },
 toggleRevenueSamples(){
  this.setData({revenueSamplesExpanded:!this.data.revenueSamplesExpanded});
 },
 openRevenueSampleSection(event){
  const section=event.currentTarget.dataset.section;
  const local=this.data.offline?'&revenueSample=1':'';
  wx.navigateTo({url:'/pages/partner/index?sampleSection='+encodeURIComponent(section)+local});
 },
 openCommissionRule(event){
  const channel=this.data.platformChannels.find(row=>row.key===event.currentTarget.dataset.key);
  if(!channel?.commissionRule||(!channel.canEditCommissionRule&&!this.data.sample))return;
  const history=this.data.sample?(this._samplePolicyHistory?.[channel.agencyId]||[]):(channel.commissionPolicyHistory||[]);
  const rule=history[history.length-1]||channel.commissionRule;
  const dateLabel=time=>new Date(time+8*3600000).toISOString().slice(0,16).replace('T',' ');
  this.setData({commissionDialog:{agencyId:channel.agencyId,name:channel.name,month:this.data.month,history:history.map(entry=>({...entry,savedLabel:dateLabel(entry.savedAt),effectiveLabel:dateLabel(entry.effectiveAt)})),
   introMonths:String(rule.introMonths),introPercent:String(rule.introBps/100),laterPercent:String(rule.laterBps/100)},commissionRuleError:''});
 },
 closeCommissionRule(){if(!this.data.busy)this.setData({commissionDialog:null,commissionRuleError:''});},
 inputCommissionRule(event){this.setData({['commissionDialog.'+event.currentTarget.dataset.field]:event.detail.value,commissionRuleError:''});},
 async saveCommissionRule(){
  const form=this.data.commissionDialog;
  if(!form||this.data.busy)return;
  const percent=value=>/^\d{1,3}(?:\.\d{1,2})?$/.test(value.trim())?Math.round(Number(value)*100):NaN;
  const introMonths=/^\d{1,3}$/.test(form.introMonths.trim())?Number(form.introMonths):NaN;
  const introBps=percent(form.introPercent),laterBps=percent(form.laterPercent);
  if(!Number.isInteger(introMonths)||introMonths>120||![introBps,laterBps].every(rate=>Number.isInteger(rate)&&rate<=10000)){
   this.setData({commissionRuleError:'請輸入 0 至 120 個月，比例為 0 至 100%，最多兩位小數。'});return;
  }
  const rule={month:form.month,introMonths,introBps,laterBps};
  if(this.data.sample){

   this._samplePolicyHistory||={};
   const history=this._samplePolicyHistory[form.agencyId]||=[];
   const savedAt=Date.now(),local=new Date(savedAt+8*3600000);
   local.setUTCHours(0,0,0,0);
   do{local.setUTCDate(local.getUTCDate()+1);}while([0,6].includes(local.getUTCDay()));
   history.push({...rule,savedAt,effectiveAt:local.getTime()-8*3600000,version:history.length+1});
  }else{
   const result=await this.perform(()=>call('partnerCommissionRule',{agencyId:form.agencyId,...rule}),false);
   if(!result?.rule)return;
  }
  this.setData({commissionDialog:null});
  await this.load();
  wx.showToast({title:this.data.sample?'示例設定已儲存':'分成規則已儲存',icon:'success'});
 },
 async toggleRevenueChannel(event){
  const channel=this.data.platformChannels.find(row=>row.key===event.currentTarget.dataset.key);
  if(!channel||channel.configurationOnly)return;
  const selected=this.data.selectedRevenueChannel===channel.key?null:channel.key;
  const request=this._revenueRequest=(this._revenueRequest||0)+1;
  this.setData({selectedRevenueChannel:selected,revenueFamilies:[],revenueLoading:!!selected,revenueSettlement:null,revenueError:''});
  if(!selected)return;
  try{
   const result=this.data.sample?{families:revenueSample.families(channel.agencyId,this.data.month,this.data.currentMonth),settlement:this._sampleSettlements?.[this.data.month+channel.key]}:await call('partnerRevenueFamilies',{month:this.data.month,agencyId:channel.agencyId,currency:channel.currency});
   if(this._revenueRequest!==request||this.data.selectedRevenueChannel!==selected)return;
   this.setData({revenueSettlement:result.settlement||null,revenueFamilies:result.families.map(row=>({...row,grossLabel:(row.gross/100).toFixed(2),commissionLabel:(row.commission/100).toFixed(2)}))});
  }catch(error){if(this._revenueRequest===request)this.setData({revenueError:error.message});}
  finally{if(this._revenueRequest===request)this.setData({revenueLoading:false});}
 },
 shareRevenue(event){
  const channel=this.data.platformChannels.find(row=>row.key===event.currentTarget.dataset.key);
  if(channel)wx.setClipboardData({data:channel.name+' · '+this.data.month+' · 分成 '+money(channel.commission,channel.currency)});
 },
 async openRevenueSettlement(event){
  const channel=this.data.platformChannels.find(row=>row.key===event.currentTarget.dataset.key);
  if(!channel?.agencyId||this.data.revenueLoading)return;
  const record=this.data.revenueSettlement;
  if(!this.data.sample&&record?.status!=='paid'&&(this.data.month>=this.data.currentMonth||channel.commission<=0)){
   wx.showToast({title:'只可結算已結束月份的正數分成',icon:'none'});return;
  }
  const context={channel,month:this.data.month};
  this._settlementContext=context;
  this.setData({settlementDialog:true,settlementSummary:channel.name+' · '+context.month+' · '+money(channel.commission,channel.currency),
   settlementViewing:record?.status==='paid',settlementPaid:record?.status==='paid',settlementImage:'',settlementSelected:'',settlementError:''});
  if(record?.status!=='paid')return;
  try{
   const result=this.data.sample?record:await call('partnerRevenueProof',{agencyId:channel.agencyId,currency:channel.currency,month:context.month});
   if(this._settlementContext!==context)return;
   const suffix={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[result.mime];
   if(result.proof&&suffix){
    const file=wx.env.USER_DATA_PATH+'/partner-settlement-'+Date.now()+'.'+suffix;
    fsManager().writeFileSync(file,result.proof,'base64');
    this._settlementTemp=file;
    this.setData({settlementImage:file});
   }else this.setData({settlementError:'這筆歷史結算尚未附有圖片憑證'});
  }catch(error){if(this._settlementContext===context)this.setData({settlementError:error.message});}
 },
 editRevenueProof(){this.setData({settlementViewing:false,settlementError:''});},
 closeRevenueSettlement(){
  if(this.data.busy)return;
  this._settlementContext=null;
  if(this._settlementTemp){
   try{fsManager().unlinkSync(this._settlementTemp);}catch(error){}
   this._settlementTemp=null;
  }
  this.setData({settlementDialog:false,settlementImage:'',settlementSelected:''});
 },
 toggleSettlementPaid(){this.setData({settlementPaid:!this.data.settlementPaid});},
 async selectRevenueProof(){
  try{
   const result=await wx.chooseImage({count:1,sizeType:['compressed'],sourceType:['album','camera']});
   if(this._settlementContext)this.setData({settlementSelected:result.tempFilePaths[0],settlementError:''});
  }catch(error){if(!/cancel/i.test(error.errMsg||''))this.setData({settlementError:'無法選取憑證圖片'});}
 },
 async saveRevenueProof(){
  const context=this._settlementContext;
  const {settlementSelected,settlementPaid,sample,busy,revenueSettlement}=this.data;
  if(!context||!settlementSelected||!settlementPaid||busy)return;
  this.setData({busy:true,settlementError:''});
  try{
   const proof=fsManager().readFileSync(settlementSelected,'base64');
   const mime=proof.startsWith('/9j/')?'image/jpeg':proof.startsWith('iVBORw0KGgo')?'image/png':proof.startsWith('UklGR')?'image/webp':'';
   if(!mime||proof.length>400000)throw Error('請選擇 300 KB 以內的 JPG、PNG 或 WebP 圖片');
   const channel=context.channel;
   let result={status:'paid',proof,mime,revision:1};
   if(sample){
    this._sampleSettlements=this._sampleSettlements||{};
    this._sampleSettlements[context.month+channel.key]=result;
   }else{
    result=await call('partnerSaveRevenueProof',{month:context.month,agencyId:channel.agencyId,currency:channel.currency,
     expectedCommission:channel.commission,expectedRevision:revenueSettlement?.revision||0,proof,mime});
   }
   this.setData({revenueSettlement:result,busy:false});
   this.closeRevenueSettlement();
   wx.showToast({title:'憑證已儲存',icon:'success'});
  }catch(error){this.setData({settlementError:error.message});}
  finally{this.setData({busy:false});}
 },
 onUnload(){this._partnerUnloaded=true;clearTimeout(this._bindingRedirect);this._influencerReferralRequest++;if(this._influencerCodeFile)fsManager().unlink({filePath:this._influencerCodeFile,fail:()=>{}});this.closeRevenueSettlement();this.closePermissionDialog();if(this._businessCodeFile)fsManager().unlink({filePath:this._businessCodeFile,fail:()=>{}});},
 backPlatformSection(){
  if(this.data.sample){wx.navigateBack();return;}
  this._revenueRequest=(this._revenueRequest||0)+1;
  this._categoryRequest=(this._categoryRequest||0)+1;
  this.setData({categoryExample:false,categoryError:'',businessCode:null,newFreeUseCode:''});
  this.setData(this.data.platformSection?{platformSection:'',platformSectionTitle:''}:{platformCategory:'',platformCategoryTitle:''});
 },
 async loadAgencyDashboard(){
  const month=this.data.month;
  try{
   const agency=this.data.ownOrganization;
   if(!agency||month!==this.data.month)return;
   const result=await call('partnerBusiness',{step:'overview',agencyId:agency.id,month});
   if(month!==this.data.month)return;
   const rows=result.totals||[],chart=rows.length===1?revenueChart(rows[0],Object.fromEntries(Object.entries(result.priorCommission||{}).map(([currency,commission])=>[currency,{commission}])),true):null;
   this.setData({agencyDashboard:{agency:agency.name,families:result.families.length,newFamilies:result.newFamilies,chart,
    totals:rows.map(row=>({currency:row.currency,label:money(row.commission,row.currency)}))}});
  }catch(error){if(month===this.data.month)this.setData({agencyDashboard:null});}
 },
 familyReportExample(){
  const values=[15,28,12,20,10];
  const scores=[33,29,31,25,21,17];
  const satisfaction=[0,1,1,2,1,2];
  let month=this.data.month;
  const trends=[];
  for(let index=scores.length-1;index>=0;index--){
   trends.unshift({month,satisfaction:satisfaction[index],averageScore:scores[index]});
   month=priorMonth(month);
  }
  const axes=['任務完成率','開支變化','活躍度','逾期任務佔比','清潔完成率'].map((name,index)=>({name,value:values[index]}));
  return {name:'陳氏家庭（示例）',report:{example:true,answer:'滿意',opportunity:'低',axes,trends}};
 },
 openFamilyReport(event){
  if(this.data.scope==='influencer'||this.data.platformSection==='influencerOverview')return;
  const {id,example,consoleReport}=event.currentTarget.dataset;
  const stored=consoleReport?this.data.reports?.find(item=>item.customerCode===id):null;
  const row=example?this.familyReportExample():stored?{name:stored.name,report:{...stored,answer:stored.answerLabel,opportunity:stored.levelLabel}}:this.data.businessOverview?.families.find(item=>item.id===id);
  if(!row?.report)return;
  const descriptions={
   任務執行:'分派事項的完成表現',時間管理:'按安排完成事項的表現',溝通回報:'回覆及進度回報表現',
   清潔表現:'清潔事項的完成表現',家庭適應:'日常配合與家庭適應',
   任務完成率:'到期任務的完成情況',開支變化:'家庭開支的變化情況',活躍度:'本月使用與互動的情況',
   逾期任務佔比:'到期任務中的逾期情況',清潔完成率:'清潔事項的完成情況'
  };
  const axes=(row.report.axes||[]).map(axis=>({...axis,description:axis.description||descriptions[axis.name]||''}));
  const month=this.data.month;
  const monthlyScore=report=>report?.trends?.find(point=>point.month===month)?.averageScore;
  const formatScore=score=>Number.isFinite(score)?score.toFixed(1)+' / 100':'資料不足';
  const performanceLabel=formatScore(monthlyScore(row.report));
  const averageLabel=formatScore(row.report.example?22.4:(stored?.platformHelperAverage??this.data.businessOverview?.platformHelperAverage));
  this.setData({familyReport:{...row.report,axes,name:row.name,month,performanceLabel,averageLabel,exportHeight:950+axes.length*73}},()=>{
   const ctx=wx.createCanvasContext('family-report-radar',this);
   this.drawLabeledFamilyRadar(ctx,axes,140,100,59);ctx.draw();
   const activeReport=this.data.familyReport;
   const charts=[['satisfaction','每月滿意度'],['averageScore','月度表現分走勢']];
   const query=this.createSelectorQuery();
   for(const [key] of charts)query.select('#family-trend-'+key).boundingClientRect();
   query.exec(rects=>{
    if(this.data.familyReport!==activeReport)return;
    charts.forEach(([key,title],index)=>{
     const width=rects?.[index]?.width;
     if(!width)return;
     const trend=wx.createCanvasContext('family-trend-'+key,this);
     this.drawFamilyTrend(trend,row.report.trends||[],key,title,0,0,width);
     trend.draw();
    });
   });
  });
 },
 drawFamilyRadar(ctx,axes,x,y,size){
  const point=(index,radius)=>[x+radius*Math.sin(index*2*Math.PI/5),y-radius*Math.cos(index*2*Math.PI/5)];
  for(const fraction of [1/3,2/3,1]){
   ctx.beginPath();for(let i=0;i<5;i++){const p=point(i,size*fraction);if(i)ctx.lineTo(...p);else ctx.moveTo(...p);}
   ctx.closePath();ctx.setStrokeStyle('#a8c2ab');ctx.stroke();
  }
  if(axes.length!==5||!axes.every(axis=>Number.isFinite(axis.value)))return;
  ctx.beginPath();axes.forEach((axis,index)=>{const p=point(index,Math.max(0,Math.min(100,axis.value))*size/100);if(index)ctx.lineTo(...p);else ctx.moveTo(...p);});
  ctx.closePath();ctx.setFillStyle('#6da682');ctx.fill();
 },
 drawLabeledFamilyRadar(ctx,axes,x,y,radius){
  this.drawFamilyRadar(ctx,axes,x,y,radius);
  const positions=[[0,-91],[radius+42,-33],[radius*.85,78],[-radius*.85,78],[-radius-42,-33]];
  ctx.setTextAlign('center');
  axes.slice(0,5).forEach((axis,index)=>{
   const [dx,dy]=positions[index];
   ctx.setFillStyle('#244f3b');ctx.setFontSize(11);ctx.fillText(axis.name,x+dx,y+dy);
   ctx.setFillStyle('#4f6c5e');ctx.setFontSize(10);ctx.fillText(axis.value==null?'—':axis.value+' / 100',x+dx,y+dy+14);
  });
  ctx.setTextAlign('left');
 },
 drawFamilyTrend(ctx,months,key,title,x,y,width){
  const categorical=key==='satisfaction',max=categorical?2:100,left=x+45,right=x+width-15;
  const top=y+46,bottom=y+115;
  ctx.setTextAlign('left');ctx.setFillStyle('#193c30');ctx.setFontSize(16);ctx.fillText(title,x+14,y+24);
  ctx.setFontSize(9);ctx.setFillStyle('#4f6c5e');
  for(let i=0;i<3;i++){
   const yy=top+(bottom-top)*i/2;
   ctx.fillText((categorical?['滿意','一般','不滿意']:['100','50','0'])[i],x+10,yy+3);
   ctx.setStrokeStyle('#e0eae1');ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();
  }
  let previous=null,hasData=false;
  months.forEach((month,i)=>{
   const xx=left+(right-left)*i/Math.max(1,months.length-1);
   ctx.setTextAlign('center');ctx.setFillStyle('#4f6c5e');ctx.fillText(month.month.slice(5)+'月',xx,bottom+17);
   const value=month[key];
   if(!Number.isFinite(value)||value<0){previous=null;return;}
   hasData=true;
   const yy=bottom-(bottom-top)*value/max;
   if(previous){ctx.setStrokeStyle('#328263');ctx.setLineWidth(2);ctx.beginPath();ctx.moveTo(...previous);ctx.lineTo(xx,yy);ctx.stroke();}
   ctx.beginPath();ctx.arc(xx,yy,3,0,Math.PI*2);ctx.setFillStyle('#328263');ctx.fill();previous=[xx,yy];
  });
  ctx.setTextAlign('left');
  if(!hasData){ctx.setFillStyle('#4f6c5e');ctx.setFontSize(12);ctx.fillText('資料不足',left+10,top+29);}
  ctx.setLineWidth(1);
 },
 closeFamilyReport(){this.setData({familyReport:null});},
 async exportFamilyReport(event){
  const report=this.data.familyReport;
  if(!report||report!==this.data.familyReport)return;
  const share=event.currentTarget.dataset.mode==='share';
  const ctx=wx.createCanvasContext('family-report-export',this);
  const axes=report.axes||[],height=report.exportHeight;
  const box=(y,h,color='#fff')=>{
   const x=14,w=332,r=12;
   ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
   ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.setFillStyle(color);ctx.fill();
  };
  const text=(value,x,y,size=14,color='#193c30',maxWidth)=>{ctx.setFillStyle(color);ctx.setFontSize(size);ctx.fillText(String(value),x,y,maxWidth);};
  ctx.setFillStyle('#f3f6ee');ctx.fillRect(0,0,360,height);
  box(14,104,'#194e3b');
  text(report.example?'HelperHelp · ◇ 示例':'HelperHelp',28,36,12,'#e0efdb');
  text('月度佣工滿意度報告',28,65,22,'#ffffff');
  text(report.name+' · '+report.month,28,89,14,'#e0efdb',300);
  if(report.helperName)text('佣工 '+report.helperName,28,108,12,'#e0efdb',300);
  box(130,94);text('本月概況',28,153,17);
  [['佣工滿意度',report.answer,'#dcecd9'],['換佣可能',report.opportunity,'#f3ebd4']].forEach(([label,value,color],index)=>{
   const x=28+156*index;
   ctx.setFillStyle(color);ctx.fillRect(x,166,148,43);
   text(label,x+8,193,12,'#4f6c5e');
   ctx.setTextAlign('right');text(value,x+140,193,15,'#193c30',68);ctx.setTextAlign('left');
  });
  ctx.setTextAlign('left');
  box(236,338);text('五維表現',28,261,17);
  if(axes.length===5)this.drawLabeledFamilyRadar(ctx,axes,180,380,50);
  else text('資料不足',28,286,14,'#4f6c5e');
  ctx.setStrokeStyle('#dcebdc');ctx.beginPath();ctx.moveTo(28,480);ctx.lineTo(332,480);ctx.stroke();
  box(484,38,'#eef5eb');
  text('月度表現分',28,500,14);
  text('佣工本月平均得分',28,515,10,'#4f6c5e');
  box(526,38,'#e2eee5');
  text('所有佣工平均得分',28,551,14);
  ctx.setTextAlign('right');
  text(report.performanceLabel,332,508,16);
  text(report.averageLabel,332,551,16,'#4f6c5e');
  ctx.setTextAlign('left');
  box(586,150);
  this.drawFamilyTrend(ctx,report.trends||[],'satisfaction','每月滿意度',14,586,332);
  box(748,150);
  this.drawFamilyTrend(ctx,report.trends||[],'averageScore','月度表現分走勢',14,748,332);
  box(910,axes.length*73+28);text('五維評分說明',28,931,17);
  function lines(value,max){
   const output=[];let line='';
   for(const character of value){if(line.length>=max){output.push(line);line='';}line+=character;}
   if(line)output.push(line);
   return output;
  }
  axes.forEach((axis,index)=>{
   const y=952+index*67;
   text(axis.name,28,y);
   lines(axis.description||'',25).forEach((line,i)=>text(line,28,y+16+i*13,11,'#4f6c5e'));
   ctx.setTextAlign('right');text(axis.value==null?'—':axis.value+' / 100',332,y);ctx.setTextAlign('left');
  });
  ctx.draw(false,()=>wx.canvasToTempFilePath({canvasId:'family-report-export',width:360,height,destWidth:720,destHeight:height*2,
   success:({tempFilePath})=>{
    if(share&&wx.showShareImageMenu)wx.showShareImageMenu({path:tempFilePath});
    else if(share)wx.previewImage({urls:[tempFilePath]});
    else wx.saveImageToPhotosAlbum({filePath:tempFilePath,success:()=>wx.showToast({title:'報告已保存',icon:'success'}),
     fail:()=>wx.showToast({title:'無法保存，請確認相簿權限',icon:'none'})});
   },fail:()=>wx.showToast({title:'無法產生報告圖片',icon:'none'})},this));
 },
 drawAcquisitionTrend(){
  const request=this._categoryRequest;
  const acquisition=this.data.acquisition;
  if(!acquisition?.days.length)return;
  this.createSelectorQuery().select('#acquisition-trend').boundingClientRect(rect=>{
   if(!rect?.width||this._categoryRequest!==request||this.data.platformSection!=='natural')return;
   const ctx=wx.createCanvasContext('acquisition-trend',this),{width,height}=rect;
   const left=27,right=12,top=12,bottom=29,plotWidth=width-left-right,plotHeight=height-top-bottom;
   const {days,channels}=acquisition;
   const largest=Math.max(0,...days.flatMap(row=>channels.map(({key})=>row[key])));
   const unit=Math.max(1,Math.ceil(largest/4)),max=unit*4;
   const x=index=>left+index*plotWidth/Math.max(1,days.length-1);
   const y=value=>top+plotHeight-plotHeight*(value/max);
   ctx.setFontSize(10);ctx.setLineWidth(1);ctx.setTextAlign('right');
   for(let tick=0;tick<=max;tick+=unit){
    ctx.beginPath();ctx.moveTo(left,y(tick));ctx.lineTo(width-right,y(tick));ctx.setStrokeStyle('#e0e9df');ctx.stroke();
    ctx.setFillStyle('#547061');ctx.fillText(String(tick),left-5,y(tick)+3);
   }
   ctx.setTextAlign('center');
   const labels=[...new Set([0,Math.round((days.length-1)/3),Math.round((days.length-1)*2/3),days.length-1])];
   labels.forEach(index=>ctx.fillText(days[index].day+'日',x(index),height-8));
   channels.forEach(({key,color})=>{
    ctx.setStrokeStyle(color);ctx.setFillStyle(color);ctx.setLineWidth(2);ctx.beginPath();
    days.forEach((row,index)=>{if(index)ctx.lineTo(x(index),y(row[key]));else ctx.moveTo(x(index),y(row[key]));});ctx.stroke();
    if(days.length===1){ctx.beginPath();ctx.arc(x(0),y(days[0][key]),3,0,2*Math.PI);ctx.fill();}
   });
   ctx.draw();
  }).exec();
 },
 async loadCategoryData(){
  const {platformSection:section,month}=this.data;
  const request=this._categoryRequest=(this._categoryRequest||0)+1;
  this.setData({categoryLoading:true,categoryError:'',businessCode:null,showBusinessExampleCode:false});
  try{
   if(this.data.categoryExample){
    if(['natural','activity','conversion'].includes(section)){
     const values=categoryExamples.operations(month,this.data.currentMonth);
     const lastDay=new Date(month+'-01T00:00:00Z');
     lastDay.setUTCMonth(lastDay.getUTCMonth()+1,0);
     const day=month===this.data.currentMonth?new Date(Date.now()-16*3600000).toISOString().slice(0,10):lastDay.toISOString().slice(0,10);
     this.setData({acquisition:acquisitionExample(month,this.data.currentMonth,values),influencerHouseholds:values?8:0,conversionChart:values?conversionChart(25,20):null,operationsChart:operationalChart(section,values,categoryExamples.operations(priorMonth(month),this.data.currentMonth)),trialConversion:values?{eligible:80,paid:20,rate:25}:null,operationsDay:day,dailyEmployer:null,dailyHelper:null,operations:(values||[]).map((value,index)=>({name:operationsLabels[index],value}))});
    }else{
     const businessAgencies=categoryExamples.agencies, agency=businessAgencies.find(row=>row.id===this.data.businessAgencyId)||businessAgencies[0];
     this.setData({businessAgencies,businessAgencyId:agency.id,businessAgencyName:agency.name,businessOverview:categoryExamples.overview(agency.id),businessCommissionChart:agency.id==='demo-sunny'?revenueChart({currency:'HKD',commission:7920},{HKD:{commission:5940}},true):revenueChart({currency:'HKD',commission:12000},{HKD:{commission:9600}},true)});
    }
    return;
   }
   if(['natural','activity','conversion'].includes(section)){
    const [result,previous]=await Promise.all([
     call('partnerOperations',{month}),
     section==='natural'?null:call('partnerOperations',{month:priorMonth(month)}).catch(()=>null)
    ]);
    if(request===this._categoryRequest)this.setData({acquisition:acquisitionView(result.newHouseholdTotals||{direct:result.values[0],institution:result.values[1],influencer:result.influencerHouseholds||0},result.newHouseholdDays||[]),conversionChart:conversionChart(result.conversion?.rate,previous?.conversion?.rate),operationsChart:operationalChart(section,result.values,previous?.values,!previous),trialConversion:result.conversion,influencerHouseholds:result.influencerHouseholds||0,operationsDay:result.day,dailyEmployer:result.dailyEmployer??null,dailyHelper:result.dailyHelper??null,operations:result.values.map((value,index)=>({name:operationsLabels[index],value}))});
   }else{
    const own=this.data.ownOrganization;
    const roster=this.data.scope==='agency'?{agencies:own?[own]:[]}:await call('partnerBusiness',{step:'agencies',includeDeleted:['families','data'].includes(section)});
    if(request!==this._categoryRequest)return;
    const agency=roster.agencies.find(row=>row.id===this.data.businessAgencyId)||roster.agencies[0];
    this.setData({businessAgencies:roster.agencies,businessAgencyId:agency?.id||'',businessAgencyName:agency?.name||'',businessOverview:null});
    if(!agency)return;
    const result=await call('partnerBusiness',{step:'overview',agencyId:agency.id,month});
    if(request===this._categoryRequest)this.setData({businessCommissionChart:businessChart(result.totals,result.priorCommission),businessOverview:{...result,rate:(result.rateBps||0)/100,
     families:result.families.map(row=>({...row,trial:row.trial?{...row.trial,endLabel:new Date(row.trial.endsAt+8*3600000).toISOString().slice(0,10)}:null})),
     totals:result.totals.map(row=>({...row,receiptsLabel:money(row.receipts,row.currency),commissionLabel:money(row.commission,row.currency)}))}});
   }
  }catch(error){
   if(request===this._categoryRequest)this.setData({categoryError:/Unsupported pairing action/i.test(error.message)?'目前雲端尚未更新此接口':error.message});
  }finally{if(request===this._categoryRequest)this.setData({categoryLoading:false},()=>{if(this.data.platformSection==='natural')this.drawAcquisitionTrend();});}
 },
 selectBusinessAgency(event){
  if(this.data.scope==='agency')return;
  const agency=this.data.businessAgencies[Number(event.detail.value)];
  if(agency){this.setData({businessAgencyId:agency.id});return this.loadCategoryData();}
 },
 setBusinessInput(event){this.setData({[event.currentTarget.dataset.field]:event.detail.value});},
 async openTrialSettings(){
  const result=await this.perform(()=>call('partnerBusiness',{step:'agencies'}),false);
  if(!result?.agencies)return;
  this.setData({trialSettings:true,trialAgencies:result.agencies,trialAgency:null,trialDays:''});
  if(result.agencies.length)await this.selectTrialAgency({detail:{value:0}});
 },
 async selectTrialAgency(event){
  const trialAgency=this.data.trialAgencies[Number(event.detail.value)];
  if(!trialAgency)return;
  this.setData({trialAgency,trialDays:''});
  const result=await this.perform(()=>call('partnerBusiness',{step:'trialSettings',agencyId:trialAgency.id}),false);
  if(result&&this.data.trialAgency?.id===trialAgency.id)this.setData({trialDays:String(result.days)});
 },
 closeTrialSettings(){this.setData({trialSettings:false});},
 setTrialPreset(event){this.setData({trialDays:String(event.currentTarget.dataset.days)});},
 async saveTrialSettings(){
  const {trialAgency,trialDays}=this.data;
  if(!trialAgency||!/^\d{1,3}$/.test(trialDays)||Number(trialDays)>365){wx.showToast({title:'請輸入 0 至 365 天',icon:'none'});return;}
  const result=await this.perform(()=>call('partnerBusiness',{step:'trialSettings',agencyId:trialAgency.id,days:Number(trialDays)}),false);
  if(result)wx.showToast({title:'已儲存',icon:'success'});
 },
 async createBusinessCode(){
  const influencer=this.data.influencerMode==='referral'&&(this.data.scope==='influencer'||this.data.platformSection==='influencerOverview');
  const agencyId=influencer?this.data.influencerSelected:this.data.businessAgencyId;
  if(this.data.categoryExample||this.data.influencerExample||(!influencer&&!agencyId)||this.data.categoryLoading||this.data.busy)return;
  const employerName=(this.data.businessEmployerName||'').trim(),helperName=(this.data.businessHelperName||'').trim();
  if(!employerName||!helperName){wx.showToast({title:'請填寫雇主和佣工姓名',icon:'none'});return;}
  const result=await this.perform(()=>call(influencer?'partnerInfluencer':'partnerBusiness',{step:influencer?'dedicatedReferral':'referral',agencyId,employerName,helperName}),false);
  if(influencer?(agencyId!==this.data.influencerSelected||this.data.influencerMode!=='referral'):(agencyId!==this.data.businessAgencyId||this.data.platformSection!=='referral'))return;
  if(!result?.qr)return;
  const file=wx.env.USER_DATA_PATH+'/helperhelp-referral-'+Date.now()+'.png';
  try{
   fsManager().writeFileSync(file,result.qr.split(',')[1],'base64');
   if(this._businessCodeFile)fsManager().unlink({filePath:this._businessCodeFile,fail:()=>{}});
   this._businessCodeFile=file;
   this.setData({businessCode:{token:result.token,file,employerName,helperName},...(influencer?{businessAgencyName:this.data.influencerOverview.name}:{})});
  }catch(error){wx.showToast({title:'無法開啟推薦碼圖片',icon:'none'});}
 },
 closeBusinessCode(){this.setData({businessCode:null,showBusinessExampleCode:false});},
 openBusinessExampleCode(){if(this.data.categoryExample||this.data.influencerExample)this.setData({showBusinessExampleCode:true,...(this.data.influencerExample?{businessAgencyName:this.data.influencerOverview.name}:{})});},
 saveBusinessCode(path){
  const file=typeof path==='string'?path:this.data.businessCode?.file;
  if(file)wx.saveImageToPhotosAlbum({filePath:file,success:()=>wx.showToast({title:'推薦碼已保存',icon:'success'}),
   fail:()=>wx.showToast({title:'無法保存，請確認相簿權限',icon:'none'})});
 },
 async refreshFamilyRemovalBadge(){
  if(this.data.role!=='platform'||this.data.sample||this.data.offline)return;
  try{
   const result=await call('partnerBusiness',{step:'removalNotices'});
   const seen=wx.getStorageSync('helperhelp-family-removal-seen')||0;
   this.setData({hasFamilyRemovalNotice:result.notices?.some(row=>row.removedAt>seen)||false});
  }catch(error){}
 },
 async loadFamilyRemovalNotices(){
  const result=await this.perform(()=>call('partnerBusiness',{step:'removalNotices'}),false);
  if(result?.notices){
   if(result.notices.length)wx.setStorageSync('helperhelp-family-removal-seen',result.notices[0].removedAt);
   this.setData({hasFamilyRemovalNotice:false,familyRemovalNotices:result.notices.map(row=>({...row,dateLabel:new Date(row.removedAt+8*3600000).toISOString().slice(0,16).replace('T',' ')}))});
  }
 },
 async removeBusinessFamily(event){
  const {id,name}=event.currentTarget.dataset,agencyId=this.data.businessAgencyId;
  const confirmation=await wx.showModal({title:'移除推薦家庭？',content:name+' 將從本機構推薦名單移除，家庭帳號及歷史帳目會保留。'});
  if(!confirmation.confirm)return;
  if(agencyId!==this.data.businessAgencyId)return;
  if(this.data.categoryExample){
   this.setData({'businessOverview.families':this.data.businessOverview.families.filter(row=>row.id!==id)});
   wx.showToast({title:'示例已移除',icon:'success'});return;
  }
  const result=await this.perform(()=>call('partnerBusiness',{step:'remove',agencyId,householdId:id}),false);
  if(result&&agencyId===this.data.businessAgencyId)await this.loadCategoryData();
 },
 changeMonth(event){
  if(this.data.scope==='influencer'||this.data.platformSection==='influencerOverview'){this.setData({month:event.detail.value});if(this.data.influencerExample)return this.openInfluencerSection({currentTarget:{dataset:{mode:this.data.influencerMode,example:true}}});if(this.data.scope==='influencer'||this.data.influencerSelected)return this.retryInfluencerOverview();return;}
 this._revenueRequest=(this._revenueRequest||0)+1;this.setData({month:event.detail.value,selectedRevenueChannel:null,revenueFamilies:[],revenueError:'',revenueLoading:false});if(['referral','families','data','natural','activity','conversion'].includes(this.data.platformSection))return this.loadCategoryData();return this.load().then(()=>{if(this.data.scope==='agency')return this.loadAgencyDashboard();});},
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
 async provision(){
  const {name,contact,contactMethod,rateBps}=this.data.platformForm;
  const percent=rateBps?.trim();
  const invite=await this.perform(()=>call('partnerAgencyInvite',{name,contact,contactMethod,rateBps:percent?Math.round(Number(percent)*100):null}),false);
  if(invite)this.setData({agencyInvite:invite});
 },
 async loadAgencyManagerRequests(){
  const result=await this.perform(()=>call('partnerAgencyRequests'),false);
  if(result)this.setData({agencyManagerRequests:result.pending});
 },
 approveAgencyManager(event){
  const recordId=event.currentTarget.dataset.id;
  wx.showModal({title:'確認機構管理員授權？',success:async ({confirm})=>{
   if(!confirm)return;
   const result=await this.perform(()=>call('partnerApproveAgencyManager',{recordId}),false);
   if(result)await this.loadAgencyManagerRequests();
  }});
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
 async loadApprovers(){
  const roster=await this.perform(()=>call('partnerApproverList'),false);
  if(roster)this.setData({approverRoster:roster});
 },
 async issueApproverInvite(){
  const invite=await this.perform(()=>call('partnerApproverInvite'),false);
  if(invite)this.setData({approverInvite:invite});
 },
 previewApproverInvite(event){
  const qr=(event.currentTarget.dataset.kind==='agency'?this.data.agencyInvite:this.data.approverInvite)?.qr;
  if(!qr)return;
  const path=wx.env.USER_DATA_PATH+'/approver-invite.png';
  wx.getFileSystemManager().writeFile({filePath:path,data:qr.split(',')[1],encoding:'base64',
   success:()=>wx.previewImage({current:path,urls:[path]}),
   fail:()=>wx.showToast({title:'無法開啟邀請碼',icon:'none'})
  });
 },
 setApprover(event){
  const {id,active}=event.currentTarget.dataset;
  wx.showModal({title:active==='grant'?'確認新增審批人？':'確認撤銷審批人？',success:async ({confirm})=>{
   if(!confirm)return;
   const result=await this.perform(()=>call('partnerSetApprover',{recordId:id,active:active==='grant'}),false);
   if(result)await this.loadApprovers();
  }});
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
