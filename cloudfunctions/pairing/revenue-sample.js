const channels=[
 {agencyId:'example-agency',name:'晴天僱傭',families:[
  {id:'chan',name:'陳氏家庭',gross:19800,refunds:0,commission:3960},
  {id:'lee',name:'李氏家庭',gross:19800,refunds:19800,commission:0}
 ]},
 {agencyId:'example-onka',name:'安家僱傭',families:[
  {id:'lam',name:'林氏家庭',gross:30000,refunds:0,commission:6000},
  {id:'ho',name:'何氏家庭',gross:30000,refunds:0,commission:6000}
 ]},
 {agencyId:'example-woshun',name:'和信僱傭',families:[
  {id:'cheung',name:'張氏家庭',gross:19800,refunds:0,commission:3960},
  {id:'lau',name:'劉氏家庭',gross:19800,refunds:0,commission:3960}
 ]},
 {agencyId:'',name:'C 端自然用戶',families:[
  {id:'wong',name:'黃氏家庭',gross:2800,refunds:0,commission:0}
 ]}
];
const platformSummary=channels.map(({families,...channel})=>{
 const totals={gross:0,refunds:0,commission:0};
 for(const row of families)for(const field of Object.keys(totals))totals[field]+=row[field];
 return {...channel,...totals,net:totals.gross-totals.refunds,key:channel.agencyId||'direct',currency:'HKD'};
});
const transactions=channels.flatMap(channel=>channel.families.flatMap(family=>{
 const payment={id:family.id+'-payment',name:family.name,channel:channel.name,kind:'收款',amount:(family.gross/100).toFixed(2)};
 return family.refunds?[payment,{...payment,id:family.id+'-refund',kind:'退款',amount:'−'+(family.refunds/100).toFixed(2)}]:[payment];
}));
module.exports={platformSummary,transactions,families:agencyId=>channels.find(row=>row.agencyId===agencyId)?.families||[]};
