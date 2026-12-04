const options=['Just today','Weekdays','Saturday','Sunday'];
const labels={'Just today':'僅今日',Weekdays:'每個工作日',Saturday:'每週六',Sunday:'每週日',Daily:'每天',Weekly:'每週',Weekends:'每個休息日',Monday:'每週一',Tuesday:'每週二',Wednesday:'每週三',Thursday:'每週四',Friday:'每週五'};
const english={Weekdays:'Every weekday',Saturday:'Every Saturday',Sunday:'Every Sunday'};
const recurring=Object.keys(labels).filter(value=>value!=='Just today');
const dayMs=86400000;
const names=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function matches(repeat,day){
 if(repeat==='Weekdays')return day>=1&&day<=5;
 if(repeat==='Weekends')return day===0||day===6;
 if(names.includes(repeat))return names[day]===repeat;
 return true;
}
function start(repeat,date){
 if(repeat==='Weekly'||repeat==='Daily'||!recurring.includes(repeat))return date;
 let day=Date.parse(date+'T00:00:00Z');
 for(let i=0;i<7&&Number.isFinite(day);i++,day+=dayMs){
  const candidate=new Date(day).toISOString().slice(0,10);
  if(matches(repeat,new Date(day).getUTCDay()))return candidate;
 }
 return date;
}
function occurs(root,date){
 if(root.deletedAt||root.recurrenceCancelled||root.weekdayExceptions?.[new Date(date+'T00:00:00Z').getUTCDay()]?.skip||date<=root.date||!recurring.includes(root.repeat))return false;
 return root.repeat==='Weekly'?(Date.parse(date)-Date.parse(root.date))%(7*dayMs)===0:matches(root.repeat,new Date(date+'T00:00:00Z').getUTCDay());
}
const indonesian={'Just today':'Hari ini saja',Daily:'Setiap hari',Weekly:'Setiap minggu',Weekdays:'Setiap hari kerja',Weekends:'Setiap akhir pekan',Monday:'Setiap Senin',Tuesday:'Setiap Selasa',Wednesday:'Setiap Rabu',Thursday:'Setiap Kamis',Friday:'Setiap Jumat',Saturday:'Setiap Sabtu',Sunday:'Setiap Minggu'};
function label(repeat,lang){return (lang==='zh'?labels[repeat]:lang==='id'?indonesian[repeat]:english[repeat])||repeat;}
function choices(repeat){return recurring.includes(repeat)&&!options.includes(repeat)?[...options,repeat]:options;}
function applies(root,day){if(root.recurrenceCancelled||root.weekdayExceptions?.[day]?.skip)return false;return root.repeat==='Weekly'?new Date(root.date+'T00:00:00Z').getUTCDay()===day:matches(root.repeat,day);}
module.exports={options,recurring,occurs,start,label,choices,applies,names};
