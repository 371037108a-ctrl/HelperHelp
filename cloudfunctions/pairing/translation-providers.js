const https=require('https'),crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const hmac=(key,text,encoding)=>crypto.createHmac('sha256',key).update(text).digest(encoding);
const encode=s=>encodeURIComponent(String(s)).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const query=p=>Object.keys(p).sort().map(k=>encode(k)+'='+encode(p[k])).join('&');
const iso=now=>new Date(now).toISOString().replace(/\.\d{3}Z$/,'Z');

// Standard character-metered APIs only. No SDK retries or paid-model fallback.
function build(provider,text,target,now=Date.now()){
 if(provider.id==='volc'){
  const host='translate.volcengineapi.com',qs='Action=TranslateText&Version=2020-06-01',body=JSON.stringify({TargetLanguage:target==='zh'?'zh-Hant':target,TextList:[text]}),date=iso(now).replace(/[:-]/g,''),short=date.slice(0,8),scope=short+'/cn-north-1/translate/request';
  const headers={'content-type':'application/json','host':host,'x-content-sha256':hash(body),'x-date':date};if(provider.token)headers['x-security-token']=provider.token;
  const keys=Object.keys(headers).filter(k=>k!=='content-type').sort(),signed=keys.join(';'),canonical=['POST','/',qs,keys.map(k=>k+':'+headers[k]+'\n').join(''),signed,hash(body)].join('\n');
  const signing=['cn-north-1','translate','request'].reduce((key,s)=>hmac(key,s),hmac(provider.secret,short));
  headers.Authorization='HMAC-SHA256 Credential='+provider.key+'/'+scope+', SignedHeaders='+signed+', Signature='+hmac(signing,'HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(canonical),'hex');
  return {url:'https://'+host+'/?'+qs,method:'POST',headers,body};
 }
 if(provider.id==='ali'){
  const params={AccessKeyId:provider.key,Action:'TranslateGeneral',Version:'2018-10-12',Format:'JSON',SignatureMethod:'HMAC-SHA1',SignatureVersion:'1.0',SignatureNonce:crypto.randomUUID(),Timestamp:iso(now),FormatType:'text',SourceLanguage:'auto',TargetLanguage:target==='zh'?'zh-tw':target,SourceText:text,Scene:'general'};if(provider.token)params.SecurityToken=provider.token;
  params.Signature=rpcSignature(params,provider.secret,'POST');
  return {url:'https://mt.cn-hangzhou.aliyuncs.com/',method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:query(params)};
 }
 if(provider.id==='microsoft'){
  if(provider.tier!=='F0')throw Error('TRANSLATION_FREE_TIER_REQUIRED');
  const headers={'Ocp-Apim-Subscription-Key':provider.key,'Content-Type':'application/json'};if(provider.region)headers['Ocp-Apim-Subscription-Region']=provider.region;
  return {url:'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to='+(target==='zh'?'zh-Hant':target),method:'POST',headers,body:JSON.stringify([{Text:text}])};
 }
 throw Error('TRANSLATION_PROVIDER_NOT_ALLOWED');
}
function rpcSignature(params,secret,method){return crypto.createHmac('sha1',secret+'&').update(method+'&%2F&'+encode(query(params))).digest('base64');}
function parse(id,result){
 if(id==='volc'){if(result.ResponseMetadata?.Error){const detail=result.ResponseMetadata.Error;throw Object.assign(Error('TRANSLATION_VOLC_'+safe(detail.Code)),{providerDetail:{code:safe(detail.Code),message:String(detail.Message||'').slice(0,300)}});}return result.TranslationList?.[0]?.Translation;}
 if(id==='ali'){if(String(result.Code)!=='200')throw Error('TRANSLATION_ALI_'+safe(result.Code));return result.Data?.Translated;}
 if(id==='microsoft'){if(result.error)throw Error('TRANSLATION_MICROSOFT_'+safe(result.error.code));return result[0]?.translations?.[0]?.text;}
 throw Error('TRANSLATION_PROVIDER_NOT_ALLOWED');
}
function safe(code){return String(code||'UNAVAILABLE').replace(/[^A-Za-z0-9_.-]/g,'').slice(0,70);}
function send(provider,text,target,{deadline=Date.now()+8000}={}){
 const remaining=Math.min(2500,deadline-Date.now());if(remaining<100)throw Error('TRANSLATION_DEADLINE');const request=build(provider,text,target);
 return new Promise((resolve,reject)=>{let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const req=https.request(request.url,{method:request.method,headers:{...request.headers,'Content-Length':Buffer.byteLength(request.body)}},res=>{let body='';res.on('data',part=>{body+=part;if(body.length>65536){res.destroy();finish(Error('TRANSLATION_RESPONSE_TOO_LARGE'));}});res.on('error',e=>finish(e));res.on('end',()=>{try{if(res.statusCode!==200)throw Error('TRANSLATION_HTTP_'+res.statusCode);finish(null,parse(provider.id,JSON.parse(body)));}catch(e){finish(e);}});});
  const timer=setTimeout(()=>{req.destroy();finish(Error('TRANSLATION_TIMEOUT'));},remaining);req.on('error',e=>finish(e));req.end(request.body);
 });
}
module.exports={build,send,parse,rpcSignature};
