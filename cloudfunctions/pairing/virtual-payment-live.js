const crypto=require('crypto');
const https=require('https');
const {PLANS,PLAN_DAYS}=require('./membership-rules');

function sign(key,message){
 return crypto.createHmac('sha256',key).update(message).digest('hex');
}
function sessionForCode(appId,secret,code){
 const url=new URL('https://api.weixin.qq.com/sns/jscode2session');
 url.search=new URLSearchParams({appid:appId,secret,js_code:code,grant_type:'authorization_code'});
 return new Promise((resolve,reject)=>{
  const failure=()=>reject(Error('微信登入驗證失敗，請重試'));
  const req=https.get(url,response=>{
   let body='';
   response.setEncoding('utf8');
   response.on('data',chunk=>{body+=chunk;});
   response.on('error',failure);
   response.on('end',()=>{
    try{if(response.statusCode!==200)return failure();resolve(JSON.parse(body));}
    catch{failure();}
   });
  });
  req.on('error',failure);
  req.setTimeout(8000,()=>req.destroy());
 });
}
function paymentData({plan,appKey,sessionKey,outTradeNo}){
 if(!Object.prototype.hasOwnProperty.call(PLANS,plan))throw Error('無效的會員方案');
 const signData=JSON.stringify({offerId:'1450735390',buyQuantity:1,env:0,currencyType:'CNY',
  productId:'membership_'+plan,goodsPrice:PLANS[plan],outTradeNo});
 return {signData,mode:'short_series_goods',paySig:sign(appKey,'requestVirtualPayment&'+signData),
  signature:sign(sessionKey,signData)};
}
function requestJson(url,body){
 return new Promise((resolve,reject)=>{
  const fail=()=>reject(Error('微信支付服務暫時無法連線'));
  const req=https.request(url,{method:'POST',headers:{'content-type':'application/json'}},res=>{
   let text='';
   res.setEncoding('utf8');
   res.on('data',chunk=>{text+=chunk;});
   res.on('error',fail);
   res.on('end',()=>{
    try{if(res.statusCode!==200)return fail();resolve(JSON.parse(text));}catch{fail();}
   });
  });
  req.on('error',fail);
  req.setTimeout(8000,()=>req.destroy());
  req.end(body);
 });
}
function ready(){
 return process.env.MEMBERSHIP_PAYMENT_READY==='1'&&Boolean(process.env.WECHAT_VIRTUAL_PAY_APP_KEY&&
  process.env.WECHAT_VIRTUAL_PAY_APP_ID&&process.env.WECHAT_VIRTUAL_PAY_APP_SECRET);
}
async function create({event,id,houseId,db,C}){
 if(!ready())throw Error('微信支付雲端配置未就緒，請聯絡管理員');
 if(typeof event.loginCode!=='string'||!event.loginCode||event.loginCode.length>256)throw Error('缺少微信登入憑證');
 const session=await sessionForCode(process.env.WECHAT_VIRTUAL_PAY_APP_ID,process.env.WECHAT_VIRTUAL_PAY_APP_SECRET,event.loginCode);
 if(session.openid!==id||!session.session_key)throw Error('微信登入驗證失敗');
 const outTradeNo='HHP'+crypto.randomBytes(12).toString('hex');
 const payment=paymentData({plan:event.plan,appKey:process.env.WECHAT_VIRTUAL_PAY_APP_KEY,sessionKey:session.session_key,outTradeNo});
 await C.doc(db,'virtualLiveOrder',outTradeNo).set({data:{type:'virtualLiveOrder',houseId,id,plan:event.plan,amount:PLANS[event.plan],createdAt:Date.now()}});
 return {ok:true,payment,outTradeNo};
}
async function confirm({event,id,houseId,db,C,optional,now,recordPayment}){
 const orderId=event.outTradeNo;
 if(typeof orderId!=='string'||!/^HHP[a-f0-9]{24}$/.test(orderId))throw Error('無效的支付訂單');
 const ref=C.doc(db,'virtualLiveOrder',orderId);
 const saved=await optional(ref);
 if(!saved||saved.id!==id||saved.houseId!==houseId)throw Error('找不到此家庭的訂單');
 if(saved.fulfilledAt)return {ok:true,status:'paid',endsAt:saved.endsAt};
 if(!ready())throw Error('微信查單配置尚未完成');
 const token=await requestJson('https://api.weixin.qq.com/cgi-bin/stable_token',JSON.stringify({
  grant_type:'client_credential',appid:process.env.WECHAT_VIRTUAL_PAY_APP_ID,secret:process.env.WECHAT_VIRTUAL_PAY_APP_SECRET
 }));
 if(!token.access_token)throw Error('無法驗證微信支付訂單');
 const body=JSON.stringify({openid:id,env:0,order_id:orderId});
 const uri='/xpay/query_order',url=new URL('https://api.weixin.qq.com'+uri);
 url.search=new URLSearchParams({access_token:token.access_token,pay_sig:sign(process.env.WECHAT_VIRTUAL_PAY_APP_KEY,uri+'&'+body)});
 const result=await requestJson(url,body);
 if(Number(result.errcode)===268490002&&/(?:數據|数据)不存在/.test(result.errmsg||''))return {ok:true,status:'not_found',orderSuffix:orderId.slice(-8)};
 if(result.errcode!==0){
  const code=Number.isInteger(result.errcode)?String(result.errcode):'unknown';
  const fields=String(result.errmsg||'').match(/\b(?:openid|env|order_id|wx_order_id|offer_id|pay_sig|access_token)\b/gi)||[];
  const reason=String(result.errmsg||'').split(/\s+(?:rid|request_id)\s*:/i)[0]
   .replace(/https?:\/\/\S+|[A-Za-z0-9_-]{16,}/g,'[已隱藏]').slice(0,130);
  const detail=reason?'，微信回覆：'+reason:'';
  console.warn('Virtual payment query failed',{code,orderId,fields});
  throw Error('微信訂單暫時無法查詢（錯誤碼 '+code+'，訂單尾號 '+orderId.slice(-8)+detail+'）。如已扣款，請勿重複付款。');
 }
 const order=result.order;
 if(![2,4].includes(order?.status))return {ok:true,status:'pending'};
 if(order.paid_fee!==saved.amount||![0,7].includes(order.order_type))throw Error('微信訂單金額或類型不符');
 await recordPayment({event:{eventId:orderId,order:orderId,householdId:houseId,kind:'payment',
  currency:'CNY',amount:saved.amount,billingCycle:saved.plan,occurredAt:Math.min(now,Number(order.paid_time)*1000||now)},db,optional,now,id});
 return db.runTransaction(async tx=>{
  const orderRef=C.doc(tx,'virtualLiveOrder',orderId),entitlement=C.doc(tx,'membershipEntitlement',houseId);
  const [fresh,prior]=await Promise.all([optional(orderRef),optional(entitlement)]);
  if(fresh.fulfilledAt)return {ok:true,status:'paid',endsAt:fresh.endsAt};
  const days=PLAN_DAYS[saved.plan];
  const endsAt=Math.max(now,prior?.endsAt||0)+days*86400000;
  await entitlement.set({data:{type:'membershipEntitlement',endsAt,plan:saved.plan,updatedAt:now}});
  await orderRef.update({data:{fulfilledAt:now,paidAt:Math.min(now,Number(order.paid_time)*1000||now),days,endsAt}});
  return {ok:true,status:'paid',endsAt};
 });
}
module.exports={create,confirm,ready,paymentData};