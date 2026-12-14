import express from 'express';
import mongoose from 'mongoose';
import {Business,Charity,refreshRecentReviews} from './db.mjs';
import {Listing,Order,Claim,Impact} from './stock-models.mjs';
import {Notice,Follow,Review,Dispute,Category,Audit,notify} from './community-models.mjs';

export const community=express.Router();
function check(ok,message,status=400){
  if(!ok) throw Object.assign(new Error(message),{status});
}
function words(value,max=500){
  check(typeof value==='string' && value.trim() && value.length<=max,'Enter a valid description.');
  return value.trim();
}
community.param('id',(req,res,next,id)=>{check(mongoose.isObjectIdOrHexString(id),'Invalid ID.');next();});
community.get('/alerts',async(req,res)=>{
  res.json(await Notice.find({recipient:req.user._id}).sort({createdAt:-1}).limit(100));
});
community.post('/alerts/:id/read',async(req,res)=>{
  await Notice.updateOne({_id:req.params.id,recipient:req.user._id},{$set:{readAt:new Date()}});
  res.sendStatus(204);
});
community.get('/live',async(req,res)=>{
  const events=[{'ns.coll':Notice.collection.name,'fullDocument.recipient':req.user._id}];
  if(req.user.role==='admin') events.push({'ns.coll':Impact.collection.name});
  const stream=mongoose.connection.db.watch([{$match:{operationType:'insert', $or:events}}],{maxAwaitTimeMS:300});
  await stream.tryNext();
  res.set({'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
  res.flushHeaders();
  res.write('data: refresh\n\n');
  const lifetime=setTimeout(()=>res.end(),60000);
  res.on('close',()=>{clearTimeout(lifetime);stream.close().catch(()=>{});});
  try{
    for await(const change of stream){
      if(res.destroyed || res.writableEnded) break;
      res.write('data: refresh\n\n');
    }
  }catch(err){
    if(!res.destroyed && !res.writableEnded) console.error('Live alert stream closed:',err.message);
  }finally{await stream.close();res.end();}
});
community.get('/area',async(req,res)=>res.json(await Follow.findOne({userId:req.user._id})));
community.post('/area',async(req,res)=>{
  check(['consumer','ngo'].includes(req.user.role),'Buyer or NGO account required.',403);
  if(req.body.clear){await Follow.deleteOne({userId:req.user._id});return res.sendStatus(204);}
  if(req.user.role==='ngo') check(await Charity.exists({ownerUserId:req.user._id,verificationStatus:'verified'}),'NGO approval required.',403);
  const {lat,lon,radiusKm}=req.body;
  check([lat,lon,radiusKm].every(Number.isFinite) && Math.abs(lat)<=90 && Math.abs(lon)<=180 && radiusKm>0 && radiusKm<=500,'Invalid alert area.');
  await Follow.updateOne({userId:req.user._id},{$set:{role:req.user.role,radiusKm,location:{type:'Point',coordinates:[lon,lat]}}},{upsert:true});
  res.sendStatus(204);
});

async function scope(user){
  if(user.role==='admin') return {};
  const ngo=user.role==='ngo';
  check(ngo || user.role==='business','Organization report access required.',403);
  const org=await (ngo?Charity:Business).findOne({ownerUserId:user._id,verificationStatus:'verified'});
  check(org,'Organization approval required.',403);
  return ngo?{charityId:org._id}:{businessId:org._id};
}
function csv(res,name,columns,rows){
  function cell(value){
    let s=value==null?'':value instanceof Date?value.toISOString():String(value);
    if(/^[\s]*[=+@-]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  res.attachment(name).type('text/csv').send([columns,...rows].map(row=>row.map(cell).join(',')).join('\r\n'));
}
community.get(['/impact','/impact.csv'],async(req,res)=>{
  const filter=await scope(req.user);
  for(const [key,operator] of [['from','$gte'],['until','$lt']]){
    if(!req.query[key]) continue;
    const d=new Date(req.query[key]); check(Number.isFinite(+d),'Invalid date filter.');
    (filter.collectedAt??={})[operator]=d;
  }
  if(req.path.endsWith('.csv')){
    const fields=['collectedAt','sourceType','sourceId','listingId','businessId','charityId','quantity','unit','revenueMinor','currency','estimatedMeals','estimatedCo2Kg','estimateBasis'];
    const records=await Impact.find(filter).sort({collectedAt:1}).lean();
    return csv(res,'rescuebite-pickups.csv',fields,records.map(row=>fields.map(key=>row[key])));
  }
  res.json(await Impact.aggregate([{$match:filter},{$group:{_id:{kind:'$sourceType',unit:'$unit',currency:'$currency'},
    pickups:{$sum:1},quantity:{$sum:'$quantity'},revenueMinor:{$sum:'$revenueMinor'},
    meals:{$sum:'$estimatedMeals'},co2Kg:{$sum:'$estimatedCo2Kg'},
    mealCoverage:{$sum:{$cond:[{$isNumber:'$estimatedMeals'},1,0]}},co2Coverage:{$sum:{$cond:[{$isNumber:'$estimatedCo2Kg'},1,0]}}
  }},{$sort:{'_id.kind':1,'_id.unit':1,'_id.currency':1}}]));
});
async function owned(req){
  const sale=req.params.kind==='order';
  check(sale || req.params.kind==='claim','Invalid pickup type.');
  const filter=sale?{consumerUserId:req.user._id}:await scope(req.user);
  check(sale?req.user.role==='consumer':req.user.role==='ngo','Participant account required.',403);
  const record=await (sale?Order:Claim).findOne({_id:req.params.id,...filter}).populate('listingId');
  check(record,'Reservation not found.',404);
  return record;
}
community.post('/reviews/:kind/:id',async(req,res)=>{
  const record=await owned(req);
  check(record.pickupStatus==='collected','Complete this pickup before reviewing.',409);
  const {rating,comment}=req.body;
  check(Number.isInteger(rating) && rating>=1 && rating<=5,'Choose a rating from 1 to 5.');
  try {
    const businessId=record.listingId.businessId;
    await mongoose.connection.transaction(async session=>{
      await Review.create([{sourceId:record._id,sourceType:req.params.kind,businessId,author:req.user._id,rating,comment:words(comment)}],{session});
      await refreshRecentReviews(businessId,session);
    });
  } catch(e){if(e.code===11000) check(false,'This pickup already has a review.',409);throw e;}
  res.sendStatus(201);
});
community.get('/reviews',async(req,res)=>res.json(await Review.find({hidden:{$ne:true}}).populate('businessId','displayName').select('businessId rating comment createdAt').sort({createdAt:-1})));
community.post('/disputes/:kind/:id',async(req,res)=>{
  const record=await owned(req);
  await Dispute.create({sourceId:record._id,sourceType:req.params.kind,author:req.user._id,businessId:record.listingId.businessId,title:record.listingId.title,reason:words(req.body.reason)});
  res.sendStatus(201);
});
community.get('/disputes',async(req,res)=>{
  const filter=req.user.role==='admin'?{}:{author:req.user._id};
  res.json(await Dispute.find(filter).sort({createdAt:-1}));
});
community.get('/categories',async(req,res)=>res.json(await Category.find().sort({name:1})));
community.use('/manage',(req,res,next)=>{check(req.user.role==='admin','Administrator required.',403);next();});
community.get('/manage/content',async(req,res)=>{
  const [listings,reviews]=await Promise.all([Listing.find().select('title hidden').sort({createdAt:-1}),Review.find().select('comment hidden rating').sort({createdAt:-1})]);
  res.json({listings,reviews});
});
community.post('/manage/content/:kind/:id',async(req,res)=>{
  const model={listing:Listing,review:Review}[req.params.kind];
  check([Listing,Review].includes(model) && typeof req.body.hidden==='boolean','Invalid moderation request.');
  const reason=words(req.body.reason);
  await mongoose.connection.transaction(async session=>{
    const content=await model.findByIdAndUpdate(req.params.id,{$set:{hidden:req.body.hidden}},{session}).select('_id businessId');
    check(content,'Content not found.',404);
    if(model===Review) await refreshRecentReviews(content.businessId,session);
    await Audit.create([{actor:req.user._id,target:req.params.id,kind:(req.body.hidden?'Hide ':'Restore ')+req.params.kind,reason}],{session});
  });
  res.sendStatus(204);
});
community.post('/manage/disputes/:id',async(req,res)=>{
  const resolution=words(req.body.resolution);
  await mongoose.connection.transaction(async session=>{
    const dispute=await Dispute.findOneAndUpdate({_id:req.params.id,status:'open'},{$set:{status:'resolved',resolution,resolvedBy:req.user._id,resolvedAt:new Date()}},{session});
    check(dispute,'Dispute is missing or already resolved.',409);
    await Audit.create([{actor:req.user._id,target:dispute._id,kind:'Resolve dispute',reason:resolution}],{session});
    await notify([dispute.author],dispute.id+'-resolved',dispute.title+' dispute resolved: '+resolution,session);
  });
  res.sendStatus(204);
});
community.post('/manage/categories',async(req,res)=>{
  try{await Category.create({name:words(req.body.name,100)});}
  catch(e){if(e.code===11000) check(false,'Category already exists.',409);throw e;}
  res.sendStatus(201);
});
community.post('/manage/categories/:id/remove',async(req,res)=>{await Category.deleteOne({_id:req.params.id});res.sendStatus(204);});
community.get('/manage/audit.csv',async(req,res)=>{
  const fields=['createdAt','actor','kind','target','reason'];
  csv(res,'rescuebite-admin-audit.csv',fields,(await Audit.find().sort({createdAt:1}).lean()).map(row=>fields.map(k=>row[k])));
});
