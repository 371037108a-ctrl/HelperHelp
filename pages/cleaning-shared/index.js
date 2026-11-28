const {call}=require('../../services/pairing-cloud');
const {openHome}=require('../../services/session-route');
const periods={daily:['每日','Daily'],weekly:['每週','Weekly'],monthly:['每月','Monthly'],yearly:['每年','Yearly']};
Page({
 onShareAppMessage(){return require('../../services/task-share').appCard();},
 data:{loading:true,zh:true,report:null},
 async onLoad(options){
  const zh=(wx.getStorageSync('home-work-unified-v1')?.lang||'zh')==='zh';
  this.setData({zh});
  try{
   const result=await call('getCleaningShare',{householdId:options.house,token:options.token});
   const r=result.share;
   this.setData({report:{...r,periodLabel:periods[r.period][zh?0:1],pending:r.pending}});
  }catch(error){
   this.setData({report:null});
  }finally{
   this.setData({loading:false});
  }
 },
 async goHome(){
  try{await openHome();}
  catch(error){wx.showToast({title:this.data.zh?'暫時無法返回':'Unable to return',icon:'none'});}
 }
});
