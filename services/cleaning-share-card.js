const width=1000,height=800,maxItems=5;

function content(report){
 const pending=report.pending;
 const titleZh=pending.length?'今日清潔 · 未完成':'今日清潔 · 已全部完成';
 const titleEn=pending.length?'Today’s cleaning · To do':'Today’s cleaning · All done';
 const remaining=Math.max(0,pending.length-maxItems);
 return {titleZh,titleEn,pending,summary:report.completed+'/'+report.total+' 已完成 · Done',remaining};
}

function previewTitle(card){
 return card.pending.length?'今日清潔 '+card.pending.length+' 項未完成 · '+card.pending.length+' cleaning tasks to do':card.titleZh+' · All done';
}

function fit(ctx,text,maxWidth){
 if(ctx.measureText(text).width<=maxWidth)return text;
 const chars=Array.from(text);
 while(chars.length&&ctx.measureText(chars.join('')+'…').width>maxWidth)chars.pop();
 return chars.join('')+'…';
}

function cover(card,date){
 const rightColumn=510;
 const canvas=wx.createOffscreenCanvas({type:'2d',width,height}),ctx=canvas.getContext('2d');
 ctx.fillStyle='#f6f9f1';
 ctx.fillRect(0,0,width,height);
 ctx.fillStyle='#214a37';
 ctx.fillRect(0,0,width,219);
 ctx.textBaseline='middle';
 ctx.font='500 34px sans-serif';
 ctx.fillStyle='#cae7d2';
 ctx.fillText(date,64,44);
 ctx.font='700 42px sans-serif';
 ctx.fillStyle='#ffffff';
 ctx.fillText(fit(ctx,card.titleZh,rightColumn-94),64,107);
 ctx.font='500 32px sans-serif';
 ctx.fillStyle='#e3f2e8';
 ctx.fillText(fit(ctx,card.titleEn,width-rightColumn-64),rightColumn,107);
 ctx.font='700 34px sans-serif';
 ctx.fillStyle='#c3f166';
 ctx.fillText(card.summary,64,167);
 card.pending.slice(0,maxItems).forEach((item,index)=>{
  const y=280+index*91;
  ctx.fillStyle='#e1eed9';
  ctx.beginPath();
  ctx.arc(82,y,16,0,2*Math.PI);
  ctx.fill();
  ctx.strokeStyle='#527e55';
  ctx.lineWidth=3;
  ctx.stroke();
  ctx.font='600 38px sans-serif';
  ctx.fillStyle='#173f30';
  ctx.fillText(fit(ctx,item.zh,item.en?rightColumn-148:810),118,y);
  if(item.en){
   ctx.font='500 30px sans-serif';
   ctx.fillStyle='#486854';
   ctx.fillText(fit(ctx,item.en,width-rightColumn-64),rightColumn,y);
  }
 });
 if(card.remaining){
  ctx.fillStyle='#486854';
  ctx.font='500 31px sans-serif';
  ctx.fillText('另有 '+card.remaining+' 項 · '+card.remaining+' more',64,751);
 }
 return new Promise((resolve,reject)=>wx.canvasToTempFilePath({canvas,x:0,y:0,width,height,destWidth:width,destHeight:height,fileType:'png',success:r=>resolve(r.tempFilePath),fail:reject}));
}

module.exports={content,previewTitle,cover};