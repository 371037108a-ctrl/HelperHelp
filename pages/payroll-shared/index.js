const {call}=require('../../services/pairing-cloud');
const {openHome}=require('../../services/session-route');
const money=cents=>(cents/100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');
Page({
 data:{bill:null,loading:true,retry:false,error:''},
 onLoad(options){
  this.shareQuery={householdId:options.house||'',token:options.token||''};
  return this.loadPayroll();
 },
 onUnload(){this._request=(this._request||0)+1;},
 async loadPayroll(){
  const request=this._request=(this._request||0)+1;
  if(!/^[a-f0-9]{36}$/.test(this.shareQuery.token)){
   this.setData({bill:null,loading:false,retry:false,error:'工資單連結無效。'});
   return;
  }
  this.setData({loading:true,bill:null,retry:false,error:''});
  try{
   const {bill}=await call('getPayrollShare',this.shareQuery);
   if(request!==this._request)return;
   const lines=[...bill.rows,...bill.extras].map((row,index)=>({...row,key:index,amount:money(row.cents)}));
   this.setData({bill:{...bill,amount:money(bill.total),lines}});
  }catch(error){
   if(request!==this._request)return;
   const denied=error.code==='PAYROLL_SHARE_UNAVAILABLE'||error.code==='AUTH_REQUIRED';
   const setup=error.code==='PAYROLL_SHARE_SETUP_REQUIRED';
   this.setData({retry:!denied&&!setup,error:denied?'工資單已過期，或你沒有查看權限。':setup?'工資單轉發尚未啟用，請聯絡管理員。':'暫時無法載入工資單，請重試。'});
  }finally{if(request===this._request)this.setData({loading:false});}
 },
 async goHome(){try{await openHome();}catch(_){wx.showToast({title:'暫時無法返回',icon:'none'});}}
});
