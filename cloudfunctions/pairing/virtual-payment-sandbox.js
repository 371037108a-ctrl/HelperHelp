const crypto=require('crypto');
const https=require('https');
const {PLANS}=require('./membership-rules');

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
 const signData=JSON.stringify({offerId:'1450735390',buyQuantity:1,env:1,currencyType:'CNY',
  productId:'membership_'+plan,goodsPrice:PLANS[plan],outTradeNo});
 return {signData,mode:'short_series_goods',paySig:sign(appKey,'requestVirtualPayment&'+signData),
  signature:sign(sessionKey,signData)};
}
async function createSandboxOrder(){throw Error('測試模式不建立微信支付訂單');}
module.exports={createSandboxOrder,paymentData};