(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TaskLanguage=api;})(typeof window!=='undefined'?window:this,function(){
const names=[["Dining","餐飲"],["Groceries","買菜"],["Transport","交通"],["Shopping","購物"],["Daily needs","日常"],["Course fees","課程費用"],["Medical","醫療"],["Other","其他"],["Taxi fare","的士車費"],["Taxi","的士"],["Bus fare","巴士車費"],["Concert tickets","演唱會門票"],["Tidy up","整理"],["Do the laundry","洗衣"],["School run","接送孩子"],["Tidy the living room","整理客廳"],["Prepare food","準備餐點"],["Fold the laundry","摺疊衣物"],["School drop-off / pick-up","接送孩子"],["Clean bathroom","清潔浴室"],["Mop floors","拖地"],["Wash dishes","洗碗"],["Iron clothes","熨衣"],["Change bedsheets","更換床單"],["Buy groceries","採購食材"],["Take out rubbish","倒垃圾"],["Water plants","澆花"],["Organise wardrobe","整理衣櫃"],["Clean kitchen","清潔廚房"],["Clean kitchen","清洁厨房"],["Tidy the living room","整理客厅"],["Prepare food","准备餐点"],["Fold the laundry","折叠衣物"],["Change bedsheets","更换床单"],["Buy groceries","采购食材"],["Water plants","浇花"],["Organise wardrobe","整理衣柜"],["Clean bathroom","清洁浴室"]];
names.push(["Groceries","买菜"],["Dining","餐饮"],["Transport","交通費"],["Shopping","购物"],["Daily needs","日常開支"],["Course fees","课程费用"],["Medical","医疗"],["Other","其它"],["Daily","每天"],["Weekly","每週"],["Just today","僅今日"],["Daily review","每日核對"],["Quiet time","休息時間"]);
function cleanTranslation(value){return String(value||'').trim().replace(/^\x60\x60\x60(?:xml|html|text|plaintext)?\s*\n?([\s\S]*?)\n?\x60\x60\x60$/i,'$1').replace(/(?:<|&lt;)\s*\/?\s*(?:task|translation|translated_text|output|result)\b[^<>]*?(?:>|&gt;)/gi,'').trim();}
function fields(p){const title=cleanTranslation(p.title),pair=names.find(x=>x.some(v=>v.toLowerCase()===title.toLowerCase())),chinese=/[\u3400-\u9fff]/.test(title),neutral=!/[A-Za-z\u3400-\u9fff]/.test(title);return {titleEn:cleanTranslation(p.titleEn)||pair?.[0]||(!chinese||neutral?title:''),titleZh:cleanTranslation(p.titleZh||p.zh)||pair?.[1]||(chinese||neutral?title:'')};}
function textFields(p,key){if(!String(p[key]||'').trim())return {[key+'En']:'',[key+'Zh']:''};const f=fields({title:p[key],titleEn:p[key+'En'],titleZh:p[key+'Zh']});return {[key+'En']:f.titleEn,[key+'Zh']:f.titleZh};}
function content(p,key,lang){if(lang==='id')return p[key+'Id']||cleanTranslation(p[key]);const f=textFields(p,key);return f[key+(lang==='zh'?'Zh':'En')]||cleanTranslation(p[key]);}
function reset(p,key,value){return {...textFields({[key]:value},key),[key==='title'?'translationStatus':key+'TranslationStatus']:'',[key==='title'?'translationRetryAt':key+'TranslationRetryAt']:0};}
function both(p,key){return [...new Set(['en','zh'].map(lang=>content(p,key,lang)).filter(Boolean))].join(' / ');}
const routineId = new Map([
 ...['準備早餐','准备早餐','prepare breakfast'].map(title=>[title,'Siapkan sarapan']),
 ...['打掃衛生','打扫卫生','clean the house','house cleaning'].map(title=>[title,'Bersihkan rumah']),
 ...['準備午餐','准备午餐','prepare lunch'].map(title=>[title,'Siapkan makan siang']),
 ...['洗衣及晾衫','洗衣及晾衣','洗衣和晾衣','wash and hang laundry'].map(title=>[title,'Cuci dan jemur pakaian']),
 ...['準備晚餐','准备晚餐','prepare dinner'].map(title=>[title,'Siapkan makan malam']),
 ...['整理廚房','整理厨房','tidy the kitchen','clean kitchen','清潔廚房','清洁厨房'].map(title=>[title,'Bereskan dapur'])
]);
function display(p,lang){if(lang==='id'){
 const title=cleanTranslation(p.title);
 return routineId.get(title.toLowerCase())||cleanTranslation(p.titleId)||title;
}const f=fields(p);return (lang==='zh'?f.titleZh:f.titleEn)||p.title||'';}
function missing(p,lang){if(lang==='id')return false;const f=fields(p);return !!p.title&&!(lang==='zh'?f.titleZh:f.titleEn);}
return {fields,textFields,content,reset,both,display,missing,cleanTranslation};
});
