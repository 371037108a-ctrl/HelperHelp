const crypto=require('crypto');
const COLLECTION='privateContractPhotos';
async function handle({event,id,db,mine,optional}){
 if(!id||typeof event.householdId!=='string'||!event.householdId)throw Error('請先選擇家庭');
 const access=await mine(id);
 if(!access||access.role!=='owner')throw Error('只有家庭雇主可存取合約相片');
 const house=access.household._id,photos=db.collection(COLLECTION);
 if(event.action==='contractPhotoList'){
  try{
   const result=await photos.where({house}).field({_id:true}).limit(100).get();
   return {ok:true,ids:result.data.map(row=>row._id)};
  }catch(error){
   if(/COLLECTION_NOT_EXIST|collection.*not exist|集合不存在/i.test(error.code+' '+error.message))return {ok:true,ids:[]};
   throw error;
  }
 }
 if(event.action==='contractPhotoSave'){
  const data=event.data;
  if(typeof data!=='string'||data.length>640000||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))throw Error('相片過大或格式不支援');
  const bytes=Buffer.from(data,'base64');
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const png=bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  if(!jpeg&&!png)throw Error('請上傳 JPG 或 PNG 相片');
  const photoId=crypto.createHash('sha256').update(house).update(bytes).digest('hex');
  await photos.doc(photoId).set({data:{house,data,ext:jpeg?'jpg':'png',updatedAt:Date.now()}});
  return {ok:true,photoId};
 }
 if(typeof event.photoId!=='string'||!/^[a-f0-9]{64}$/.test(event.photoId))throw Error('無效的相片');
 const ref=photos.doc(event.photoId),photo=await optional(ref);
 if(!photo||photo.house!==house)throw Error('找不到此家庭的合約相片');
 if(event.action==='contractPhotoDelete'){await ref.remove();return {ok:true};}
 return {ok:true,data:photo.data,ext:photo.ext};
}
module.exports={handle};