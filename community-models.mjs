import mongoose from 'mongoose';
const {Schema}=mongoose, id=Schema.Types.ObjectId;
const notice=new Schema({recipient:id,eventKey:String,message:String,readAt:Date,
  deleteAfter:{type:Date,expires:0,default:()=>new Date(Date.now()+30*86400000)}},{timestamps:true});
notice.index({recipient:1,eventKey:1},{unique:true});
notice.index({recipient:1,createdAt:-1});
export const Notice=mongoose.model('Notification',notice);
const follow=new Schema({userId:{type:id,unique:true},role:String,location:{type:{type:String},coordinates:[Number]},radiusKm:Number});
follow.index({location:'2dsphere'});
export const Follow=mongoose.model('AlertArea',follow);
const feedback=new Schema({sourceId:id,sourceType:String,businessId:id,author:id,rating:Number,comment:String,hidden:Boolean},{timestamps:true});
feedback.index({sourceId:1,sourceType:1},{unique:true});
feedback.index({businessId:1,createdAt:-1,_id:-1});
export const Review=mongoose.model('Review',feedback);
export const Dispute=mongoose.model('Dispute',new Schema({sourceId:id,sourceType:String,author:id,businessId:id,title:String,
  reason:String,status:{type:String,default:'open'},resolution:String,resolvedBy:id,resolvedAt:Date},{timestamps:true}));
export const Category=mongoose.model('Category',new Schema({name:{type:String,unique:true}}));
export const Audit=mongoose.model('AdminAction',new Schema({actor:id,kind:String,target:id,reason:String},{timestamps:true}));

export async function notify(recipients,eventKey,message,session){
  for(const recipient of new Set(recipients.filter(Boolean).map(String))){
    await Notice.updateOne({recipient,eventKey},{$setOnInsert:{message}},{upsert:true,session});
  }
}
export async function notifyNearby(listing,session,converted=false){
  const roles=[];
  if(listing.saleAvailable>0 && !converted) roles.push('consumer');
  if(listing.donationAvailable>0) roles.push('ngo');
  if(!roles.length || listing.hidden) return;
  const nearby=await Follow.aggregate([
    {$geoNear:{near:listing.pickupLocation.toObject(),key:'location',distanceField:'meters',maxDistance:500000,spherical:true,query:{role:{$in:roles}}}},
    {$match:{$expr:{$lte:['$meters',{$multiply:['$radiusKm',1000]}]}}}
  ]).session(session);
  await notify(nearby.map(f=>f.userId),listing.id+(converted?'-conversion':'-published'),
    listing.title+' is available near your saved location.',session);
}
