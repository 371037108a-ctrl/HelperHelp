const {money}=require('./model');
const WIDTH=760;
const ROW_HEIGHT=64;
const EXTRA_HEIGHT=86;
const DETAILS_Y=344;
function dimensions(bill,cover=false){
 return cover?{width:500,height:400}:{width:WIDTH,height:DETAILS_Y+bill.rows.length*ROW_HEIGHT+bill.extras.length*EXTRA_HEIGHT+85};
}
function paint(canvas,bill,cover,width,height){
 canvas.width=width;canvas.height=height;
 const ctx=canvas.getContext('2d');
 function box(x,y,w,h,r,color){
  ctx.fillStyle=color;ctx.beginPath();
  if(!r){ctx.fillRect(x,y,w,h);return;}
  ctx.moveTo(x+r,y);
  ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
  ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);
  ctx.fill();
 }
 function text(value,x,y,size,{bold=false,right=false,color='#173f30',room=width-50}={}){
  const label=String(value);
  // Some mobile canvas runtimes reset unsupported numeric font weights to 10px.
  const font=()=> (bold?'bold ':'')+size+'px sans-serif';
  ctx.font=font();
  while(size>22&&ctx.measureText(label).width>room){size--;ctx.font=font();}
  ctx.fillStyle=color;ctx.textAlign=right?'right':'left';
  ctx.fillText(label,x,y);
 }
 function dot(color,y){
  ctx.fillStyle=color;ctx.beginPath();ctx.arc(44,y-9,5,0,2*Math.PI);ctx.fill();
 }
 function tag(label,x,y,{size=26,fill='#e8f0e4',ink='#42634a',right=false}={}){
  ctx.font='bold '+size+'px sans-serif';
  const w=Math.ceil(ctx.measureText(label).width)+30;
  const h=size+16, left=right?x-w:x;
  box(left,y-h,w,h,h/2,fill);
  text(label,left+15,y-11,size,{bold:true,color:ink});
 }
 function totalAt(x,y,numberSize,room){
  const amount=money(bill.total),currency='HK$';
  const unitSize=Math.round(numberSize*.59),gap=9;
  ctx.font='bold '+unitSize+'px sans-serif';
  const unitWidth=ctx.measureText(currency).width;
  ctx.font='bold '+numberSize+'px sans-serif';
  while(numberSize>22&&ctx.measureText(amount).width>room-unitWidth-gap){
   numberSize--;
   ctx.font='bold '+numberSize+'px sans-serif';
  }
  const amountWidth=ctx.measureText(amount).width;
  text(currency,x-amountWidth-gap,y,unitSize,{bold:true,right:true});
  text(amount,x,y,numberSize,{bold:true,right:true});
 }
 box(0,0,width,height,0,'#f4f7f2');
 box(12,12,width-24,height-24,20,'#fff');
 box(24,24,width-48,cover?108:132,16,'#edf5e6');
 text('HelperHelp · '+bill.period,44,63,26,{bold:true,color:'#506c4a'});
 text('工資單',44,cover?112:129,cover?39:55,{bold:true});
 if(!cover)tag(bill.paid?'已發薪':'未發薪',width-44,135,{
  fill:bill.paid?'#e3f2df':'#f8ead0',ink:bill.paid?'#23633d':'#775220',right:true
 });
 box(24,174,width-48,cover?122:98,16,'#bffa3c');
 if(cover){
  text('薪酬合計',45,212,24,{bold:true});
  totalAt(width-45,274,52,width-90);
  text('點擊查看工資單詳情  ›',44,349,25,{bold:true,color:'#506c4a'});
  return;
 }
 text('薪酬合計',47,235,31,{bold:true});
 totalAt(width-47,238,55,width-244);
 tag('計薪週期',44,328);
 text(bill.start+' – '+bill.end,width-44,316,25,{right:true,room:width-204});
 bill.rows.forEach((row,i)=>{
  const y=DETAILS_Y+i*ROW_HEIGHT;
  if(i%2===0)box(24,y,width-48,ROW_HEIGHT-5,8,'#f4f7f2');
  dot(row.color||'#648659',y+40);
  text(row.label,62,y+41,29,{bold:true,room:174});
  if(row.note)text(row.note,530,y+41,27,{color:'#506c4a',right:true,room:285});
  text(money(row.cents),width-43,y+41,30,{bold:true,right:true,room:171});
 });
 const extraStart=DETAILS_Y+bill.rows.length*ROW_HEIGHT;
 bill.extras.forEach((row,i)=>{
  const y=extraStart+i*EXTRA_HEIGHT, chars=Array.from(row.label);
  if((i+bill.rows.length)%2===0)box(24,y,width-48,EXTRA_HEIGHT-5,8,'#f4f7f2');
  dot('#648659',y+37);
  text(chars.slice(0,16).join(''),62,y+36,29,{bold:true,room:470});
  if(chars.length>16)text(chars.slice(16).join(''),62,y+70,29,{bold:true,room:470});
  text(money(row.cents),width-43,y+48,30,{bold:true,right:true,room:171});
 });
 text(bill.pending?'含待確認項目':'金額以港元列示',44,height-40,25,{color:'#506c4a'});
}
function exportFile(canvas,cover,width,height,component){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Canvas export timed out')),5000);
  const options={
   canvas,x:0,y:0,width,height,destWidth:width,destHeight:height,fileType:cover?'jpg':'png',quality:.8,
   success:result=>{clearTimeout(timer);if(result.tempFilePath)resolve(result.tempFilePath);else reject(Error('No image file'));},
   fail:error=>{clearTimeout(timer);reject(error);}
  };
  try{if(component)wx.canvasToTempFilePath(options,component);else wx.canvasToTempFilePath(options);}
  catch(error){clearTimeout(timer);reject(error);}
 });
}
function mountedCanvas(component){
 return new Promise((resolve,reject)=>{
  if(!component?.createSelectorQuery){reject(Error('Canvas unavailable'));return;}
  const timer=setTimeout(()=>reject(Error('Canvas node timed out')),2500);
  component.createSelectorQuery().select('#payroll-export-canvas').fields({node:true,size:true}).exec(result=>{
   clearTimeout(timer);
   const node=result?.[0]?.node;
   if(node)resolve(node);else reject(Error('Canvas unavailable'));
  });
 });
}
async function draw(bill,cover,component){
 const {width,height}=dimensions(bill,cover);
 try{
  const canvas=wx.createOffscreenCanvas({type:'2d',width,height});
  paint(canvas,bill,cover,width,height);
  return await exportFile(canvas,cover,width,height);
 }catch(error){
  if(!component)throw error;
  const canvas=await mountedCanvas(component);
  paint(canvas,bill,cover,width,height);
  await new Promise(resolve=>setTimeout(resolve,30));
  return exportFile(canvas,cover,width,height,component);
 }
}
module.exports={draw,dimensions,paint};
