const cloud=require('wx-server-sdk');
const checklist=require('./cleaning-checklist');
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV});
const db=cloud.database();
const admin=(h,id)=>!h.deletedAt&&(h.ownerOpenId===id||(h.ownerOpenIds||[]).includes(id));
async function optional(ref){
 try{return (await ref.get()).data||null;}
 catch(error){
  if(Number(error.errCode||error.code)===-502005)throw error;
  if(/not.exist|not found|不存在|DOCUMENT_NOT_EXIST/i.test(error.message||error.errMsg||''))return null;
  throw error;
 }
}
exports.main=async (event={})=>{
 const id=cloud.getWXContext()?.OPENID,house=String(event.householdId||'');
 try{
  if(!id)throw Error('請先登入');
  if(!checklist.actions.includes(event.action))throw Error('操作無效');
  async function mine(){
   if(!house)return null;
   const household=await optional(db.collection('households').doc(house));
   if(!household||household.deletedAt)return null;
   if(admin(household,id))return {role:'owner',household:{...household,_id:house}};
   if((household.helperOpenIds||[]).includes(id))return {role:'helper',household:{...household,_id:house}};
   return null;
  }
  const {activity,...result}=await checklist.handle({event,id,db,mine,admin,optional});
  if(result.ok&&activity){
   const {kind,householdId,at,...details}=activity;
   const day=new Date(at+8*3600000).toISOString().slice(0,10);
   const actor=require('crypto').createHash('sha256').update(JSON.stringify([id])).digest('hex');
   try{
    await db.collection('householdActivityEvents').add({data:{kind,householdId,at,day,actor,role:kind==='cleaningCompletionChanged'?'helper':'employer',details}});
   }catch(error){console.warn('cleaning activity write failed',error.code||error.errCode||'unknown');}
  }
  return result;
 }catch(error){
  if(Number(error.errCode||error.code)===-502005)return {ok:false,code:'CLEANING_SETUP_REQUIRED',message:'清潔清單尚未完成設定。'};
  return {ok:false,message:error.message||'清潔清單暫時無法使用。'};
 }
};
