(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.MemberReview=factory();})(typeof window!=='undefined'?window:this,function(){
function wrap(p){if(p._memberReviewInstalled)return p;p._memberReviewInstalled=true;

 p.checkNewMembers=function(){const h=this.db.households?.find(h=>h.id===this.db.householdId);const isCreator=h?.creatorId===this.db.employerId;if(!h||!this.db.employerId||!(isCreator||(h.employers||[]).some(x=>x.id===this.db.employerId))||this.data.inviteEntryOpen||this.data.joinUseGuideOpen||this.data.memberArrivalOpen||this.data.memberReviewOpen||this.data.creatorProfileOpen||this._viewVisible===false)return;const leftKey='member-departure-v1-'+h.id+'-'+this.db.employerId;
 const seenDepartures=wx.getStorageSync(leftKey)||[];
 const departure=(h.pairingHistory||[]).filter(e=>(!e.householdId||e.householdId===h.id)&&e.type==='helper_left'&&(e.helperId||e.applicantId))
  .map(e=>({...e,noticeId:(e.helperId||e.applicantId)+':'+(e.createdAt||e.at)}))
  .sort((a,b)=>(a.createdAt||a.at)-(b.createdAt||b.at))
  .find(e=>!seenDepartures.includes(e.noticeId));
 if(departure){
  this._memberArrival={key:leftKey,event:departure,house:h.id,departure:true};
  this.setData({memberArrivalOpen:true,memberDeparture:true,memberDepartureTitle:this.db.lang==='zh'?(departure.name?'佣工 '+departure.name+' 已退出家庭':'有佣工已退出家庭'):(departure.name?departure.name+' has left the household':'A helper has left the household'),connectionPromptOpen:false,journeyOpen:false,tourOpen:false,firstTaskGuideOpen:false,sheet:''});
  return;
 }
 const key='member-arrival-v1-'+h.id+'-'+this.db.employerId,seen=wx.getStorageSync(key)||[],events=(h.pairingHistory||[]).filter(e=>{
  if((e.householdId&&e.householdId!==h.id)||e.type!=='join_approved'||e.applicantId===this.db.employerId)return false;
  if(e.role==='helper')return (h.helpers||[]).some(m=>m.id===e.applicantId&&(!m.joinedAt||e.createdAt===m.joinedAt));
  return isCreator&&['owner','employer'].includes(e.role)&&(h.employers||[]).some(m=>m.id===e.applicantId);
 }).sort((a,b)=>a.createdAt-b.createdAt);const e=events.find(e=>!seen.includes(e.applicantId+':'+e.createdAt));if(!e)return;this._memberArrival={key,event:e,house:h.id};this.setData({memberArrivalOpen:true,memberDeparture:false,memberArrivalName:e.name,memberArrivalRole:e.role==='helper'?'helper':'employer',connectionPromptOpen:false,journeyOpen:false,tourOpen:false,firstTaskGuideOpen:false,sheet:''});};
 p.dismissMemberArrival=function(destination){const s=this._memberArrival;if(s){const seen=wx.getStorageSync(s.key)||[];wx.setStorageSync(s.key,[...seen,(s.departure?s.event.noticeId:s.event.applicantId+':'+s.event.createdAt)].slice(-300));}this._memberArrival=null;this.setData({memberArrivalOpen:false,memberDeparture:false});if(!s?.departure)this.navigate(typeof destination==='string'?destination:'me');this.checkNewMembers();};
 p.manageMemberArrival=function(){this.dismissMemberArrival('connections');};
 p.openMemberReview=function(e){const id=e.currentTarget.dataset.id,request=(this.db.joinRequests||[]).find(x=>(x.id||x._id)===id&&x.householdId===this.db.householdId&&x.status==='pending'),house=this.db.households.find(x=>x.id===this.db.householdId);if(!request||!house||!this.canReviewJoinRequest(request))return;this._memberReviewScope={id,house:house.id};this.setData({memberReviewOpen:true,memberReviewBusy:false,memberReviewResult:'',memberReviewError:'',memberReviewName:request.name,memberReviewInitial:Array.from(request.name||'?')[0].toUpperCase(),memberReviewRole:request.role==='owner'||request.role==='employer'?'employer':'helper',memberReviewFamily:house.name});};
 p.closeMemberReview=function(){if(this._memberReviewBusy)return;this._memberReviewScope=null;this.setData({memberReviewOpen:false});};
 p.memberReviewToday=function(){this.closeMemberReview();this.navigate('today');};
 p.confirmMemberReview=async function(e){if(this._memberReviewBusy)return;const scope=this._memberReviewScope,decision=e.currentTarget.dataset.decision;if(!scope||scope.house!==this.db.householdId||!['approve','reject'].includes(decision))return;const pending=(this.db.joinRequests||[]).find(x=>(x.id||x._id)===scope.id&&x.householdId===scope.house&&x.status==='pending');if(!pending||!this.canReviewJoinRequest(pending)){this.setData({memberReviewResult:'unavailable'});return;}this._memberReviewBusy=true;this.setData({memberReviewBusy:true,memberReviewError:''});try{const result=await this.decideJoinRequest({currentTarget:{dataset:{id:scope.id,decision}}});if(scope.house!==this.db.householdId)return;const saved=(this.db.joinRequests||[]).find(x=>(x.id||x._id)===scope.id&&x.householdId===scope.house),status=result?.status||saved?.status;if(['approved','rejected'].includes(status))this.setData({memberReviewResult:status});else if(status&&status!=='pending')this.setData({memberReviewResult:'unavailable'});else this.setData({memberReviewError:this.db.lang==='zh'?'未能完成確認，請重試。':'Could not complete the review. Please retry.'});}catch(e){if(scope.house===this.db.householdId)this.setData({memberReviewError:e.message||'Please retry.'});}finally{this._memberReviewBusy=false;this.setData({memberReviewBusy:false});}};
 const refresh=p.refresh;p.refresh=function(){if(this._memberArrival&&this._memberArrival.house!==this.db.householdId){
  this._memberArrival=null;
  this.setData({memberArrivalOpen:false,memberDeparture:false});
 }
 const scope=this._memberReviewScope;if(scope&&scope.house!==this.db.householdId){this._memberReviewScope=null;this.setData({memberReviewOpen:false});}else if(scope&&!this._memberReviewBusy&&!this.data.memberReviewResult){const current=(this.db.joinRequests||[]).find(x=>(x.id||x._id)===scope.id&&x.householdId===scope.house&&x.status==='pending');if(!current)this.setData({memberReviewResult:'unavailable'});}const inv=this.data.currentInvite;
 if(inv&&inv.householdId!==this.db.householdId){
  this.sharingInvitation=false;
  this.setData({currentInvite:null,inviteFallbackCode:false,inviteShareOpen:false});
 }
 const result=refresh.apply(this,arguments);this.checkNewMembers();return result;};
 return p;
}return {wrap};
});
