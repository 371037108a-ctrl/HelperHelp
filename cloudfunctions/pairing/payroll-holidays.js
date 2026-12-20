const https=require('https');
const URL='https://www.1823.gov.hk/common/ical/en.json';
let cached,requested;
function load(){
 if(cached&&Date.now()-cached.at<6*3600000)return Promise.resolve(cached.days);
 if(requested)return requested;
 requested=new Promise((resolve,reject)=>{
  const req=https.get(URL,res=>{
   if(res.statusCode!==200){res.resume();reject(Error('假期資料暫時無法更新'));return;}
   let body='';
   res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>500000)req.destroy(Error('假期資料過大'));});
   res.on('error',reject);
   res.on('end',()=>{
    try{
     const days=JSON.parse(body.replace(/^\uFEFF/,'')).vcalendar.flatMap(cal=>cal.vevent)
      .map(event=>event.dtstart[0]).filter(day=>/^\d{8}$/.test(day))
      .map(day=>day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6));
     if(!days.length)throw Error('假期資料暫時無法更新');
     cached={at:Date.now(),days};resolve(days);
    }catch(e){reject(e);}
   });
  });
  req.on('error',reject);req.setTimeout(6000,()=>req.destroy(Error('假期資料暫時無法更新')));
 }).finally(()=>{requested=null;});
 return requested;
}
module.exports={load};
