import express from 'express';
import { notify, notifyNearby } from './community-models.mjs';
import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { Business, Charity } from './db.mjs';
import { Listing, Order, Claim, PickupCode, Impact } from './stock-models.mjs';

export const stock = express.Router();
function requireValue(ok,message,status=400) {
  if (!ok) throw Object.assign(new Error(message),{status});
}
function count(n,min=0) {
  requireValue(Number.isSafeInteger(n) && n>=min && n<=1000000000,'Enter a valid whole quantity or price.');
  return n;
}
function label(value,max=200) {
  requireValue(typeof value==='string' && value.trim() && value.length<=max,'Check the listing details.');
  return value.trim();
}
function date(value) {
  const d = new Date(value);
  requireValue(typeof value==='string' && Number.isFinite(d.getTime()),'Enter a valid date and time.');
  return d;
}
async function organization(user,role) {
  requireValue(user.role===role,'Incorrect account type.',403);
  const model = role==='ngo' ? Charity : Business;
  const org = await model.findOne({ownerUserId:user._id,verificationStatus:'verified'});
  requireValue(org,'Organization approval required.',403);
  return org;
}
async function participant(user) {
  if (user.role==='consumer') return {model:Order,owner:{consumerUserId:user._id},sale:true};
  const org = await organization(user,'ngo');
  return {model:Claim,owner:{charityId:org._id},sale:false};
}
const open = now => ({publicationStatus:'published',pickupEnd:{$gt:now},expiresAt:{$gt:now}});
export function nearbyListings(filter,lat,lon,km){
  return Listing.aggregate([{$geoNear:{key:'pickupLocation',near:{type:'Point',coordinates:[lon,lat]},
    distanceField:'distanceMeters',maxDistance:km*1000,spherical:true,query:filter}}]).collation({locale:'en',strength:2});
}
async function reservationNotice(record,listing,status,session){
  const business=await Business.findById(listing.businessId).session(session);
  const recipient=record.consumerUserId || (await Charity.findById(record.charityId).session(session)).ownerUserId;
  await notify([business.ownerUserId,recipient],record.id+'-'+status,
    listing.title+' · '+record.quantity+' '+listing.unit+' · '+status,session);
}
export async function closeMissedPickups(now=new Date()){
  const due={publicationStatus:'published',$or:[{pickupEnd:{$lte:now}},{expiresAt:{$lte:now}}]};
  for await(const listing of Listing.find(due).select('_id').lean().cursor()){
    await mongoose.connection.transaction(async session=>{
      const closed=await Listing.updateOne({_id:listing._id,...due},{$set:{publicationStatus:'closed'}},{session});
      if(!closed.modifiedCount) return;
      for(const model of [Order,Claim]){
        await model.updateMany({listingId:listing._id,pickupStatus:'reserved'},{$set:{pickupStatus:'noShow'}},{session});
      }
    });
  }
}
const hashCode = value => createHash('sha256').update(value).digest('hex');
stock.post('/reservations/:id/code',async(req,res)=>{
  requireValue(req.user.role==='consumer','Consumer account required.',403);
  const order=await Order.findOne({_id:req.params.id,consumerUserId:req.user._id,pickupStatus:'reserved'}).populate('listingId');
  requireValue(order,'Active reservation not found.',404);
  const expiresAt=new Date(Math.min(order.listingId.pickupEnd,order.listingId.expiresAt));
  requireValue(expiresAt>Date.now(),'Pickup has closed.',409);
  const code=randomBytes(6).toString('hex').toUpperCase();
  await PickupCode.updateOne({orderId:order._id},{$set:{digest:hashCode(code),expiresAt}},{upsert:true});
  res.json({code,expiresAt});
});
stock.get('/pickups',async(req,res)=>{
  const business=await organization(req.user,'business');
  const ids=await Listing.distinct('_id',{businessId:business._id,...open(new Date())});
  const filter={listingId:{$in:ids},pickupStatus:'reserved'};
  const rows=await Promise.all([[Order,'order','consumerUserId','name'],[Claim,'claim','charityId','displayName']].map(
    async ([model,kind,owner,field])=>{
      const records=await model.find(filter).populate(owner,field).populate('listingId','title unit pickupStart pickupEnd').lean();
      return records.map(r=>({id:r._id,kind,listing:r.listingId,name:r[owner][field],quantity:r.quantity,scheduled:r.scheduledPickupAt || r.listingId.pickupStart}));
    }));
  res.json(rows.flat().sort((a,b)=>a.scheduled-b.scheduled));
});
stock.post('/pickups/:kind/:id',async(req,res)=>{
  const business=await organization(req.user,'business');
  const sale=req.params.kind==='order';
  requireValue(sale || req.params.kind==='claim','Unknown pickup type.');
  const model=sale?Order:Claim;
  await mongoose.connection.transaction(async session=>{
    const now=new Date();
    const record=await model.findById(req.params.id).session(session);
    const listing=record && await Listing.findOne({_id:record.listingId,businessId:business._id}).session(session);
    requireValue(listing,'Pickup not found.',404);
    requireValue(record.pickupStatus==='reserved' && listing.publicationStatus==='published' &&
      listing.pickupStart<=now && now<listing.pickupEnd && now<listing.expiresAt,'Pickup is unavailable or already completed.',409);
    if(sale){
      const code=req.body?.code;
      requireValue(typeof code==='string' && /^[a-f0-9]{12}$/i.test(code.trim()),'Enter the buyer’s 12-character pickup code.');
      const used=await PickupCode.deleteOne({orderId:record._id,digest:hashCode(code.trim().toUpperCase()),expiresAt:{$gt:now}},{session});
      requireValue(used.deletedCount,'Incorrect or expired pickup code.',400);
    }
    record.pickupStatus='collected';
    record.collectedAt=now;
    record.collectedBy=req.user._id;
    await record.save({session});
    await reservationNotice(record,listing,'collected',session);
    await Impact.create([{sourceType:req.params.kind,sourceId:record._id,listingId:listing._id,businessId:business._id,
      charityId:record.charityId,quantity:record.quantity,unit:listing.unit,currency:listing.currency,
      estimatedMeals:listing.mealsPerUnit==null?null:record.quantity*listing.mealsPerUnit,
      estimatedCo2Kg:listing.co2KgPerUnit==null?null:record.quantity*listing.co2KgPerUnit,estimateBasis:listing.estimateBasis,
      revenueMinor:sale && record.paymentStatus==='paid'?record.unitPriceMinor*record.quantity:0,collectedAt:now}],{session});
  });
  res.sendStatus(204);
});
export async function convertDue(now=new Date()) {
  const due={...open(now),convertedAt:null,convertAt:{$lte:now}};
  for await(const row of Listing.find(due).select('_id').lean().cursor()){
    await mongoose.connection.transaction(async session=>{
      const previous=await Listing.findOneAndUpdate({_id:row._id,...due},[
    {$set:{donationAvailable:{$add:['$saleAvailable','$donationAvailable']},saleAvailable:0,convertedAt:now}}
      ],{updatePipeline:true,session,returnDocument:'before'});
      if(previous?.saleAvailable>0){
        previous.donationAvailable+=previous.saleAvailable;
        await notifyNearby(previous,session,true);
      }
    });
  }
}
stock.param('id',(req,res,next,id) => {
  requireValue(mongoose.isObjectIdOrHexString(id),'Invalid record ID.');
  next();
});
stock.post('/listings',async (req,res)=>{
  const org = await organization(req.user,'business');
  const b = req.body || {};
  const saleAvailable=count(b.saleAvailable), donationAvailable=count(b.donationAvailable);
  const totalQuantity=count(saleAvailable+donationAvailable,1);
  const salePriceMinor=count(b.salePriceMinor,saleAvailable ? 1 : 0);
  const convertAt=date(b.convertAt), pickupStart=date(b.pickupStart), pickupEnd=date(b.pickupEnd), expiresAt=date(b.expiresAt);
  requireValue(convertAt>Date.now() && convertAt<pickupEnd && pickupStart<pickupEnd && pickupEnd<=expiresAt,'Check conversion, pickup and expiry times.');
  requireValue(b.safetyAccepted===true,'Accept the food-safety terms.');
  requireValue(Number.isFinite(b.longitude) && Math.abs(b.longitude)<=180 && Number.isFinite(b.latitude) && Math.abs(b.latitude)<=90,'Enter valid pickup coordinates.');
  requireValue(b.dietaryTags == null || typeof b.dietaryTags==='string','Enter dietary tags as text.');
  const estimates={};
  for(const key of ['mealsPerUnit','co2KgPerUnit']){
    if(b[key]==null || b[key]==='') continue;
    requireValue(Number.isFinite(b[key]) && b[key]>=0 && b[key]<=100000,'Invalid estimate factor.');
    estimates[key]=b[key];
  }
  if(Object.keys(estimates).length) estimates.estimateBasis=label(b.estimateBasis,500);
  const listing=await mongoose.connection.transaction(async session=>{
    const [entry]=await Listing.create([{...estimates,businessId:org._id,title:label(b.title),category:label(b.category),
    unit:label(b.unit,50),description:label(b.description,2000),dietaryTags:(b.dietaryTags || '').split(',').map(s=>s.trim()).filter(Boolean),
    saleAvailable,donationAvailable,totalQuantity,salePriceMinor,convertAt,pickupStart,pickupEnd,expiresAt,
    pickupAddress:label(b.pickupAddress),pickupLocation:{type:'Point',coordinates:[b.longitude,b.latitude]},safetyAcceptedAt:new Date()}],{session});
    await notifyNearby(entry,session);
    return entry;
  });
  res.status(201).json(listing);
});
stock.post('/listings/:id/allocation',async (req,res)=>{
  const org=await organization(req.user,'business');
  const {to,quantity}=req.body;
  requireValue(['sale','donation'].includes(to),'Choose a stock portion.');
  count(quantity,1);
  const from=to==='sale'?'donationAvailable':'saleAvailable', dest=to+'Available';
  const now=new Date();
  const updated=await Listing.findOneAndUpdate({_id:req.params.id,businessId:org._id,...open(now),convertAt:{$gt:now},
    ...(to==='sale'?{salePriceMinor:{$gt:0}}:{}),[from]:{$gte:quantity}},{$inc:{[from]:-quantity,[dest]:quantity}},{returnDocument:'after'});
  requireValue(updated,'Cannot move this quantity. Check remaining stock, price and cutoff.',409);
  res.json(updated);
});
stock.get('/listings',async(req,res)=>{
  let filter;
  let nearby;
  if(req.user.role==='business') filter={businessId:(await organization(req.user,'business'))._id};
  else {
    const {sale}=await participant(req.user);
    await convertDue();
    const now=new Date();
    filter={...open(now),hidden:{$ne:true},...(sale?{convertAt:{$gt:now},saleAvailable:{$gt:0}}:{donationAvailable:{$gt:0}})};
    for(const [param,field] of [['category','category'],['dietary','dietaryTags']]){
      if(req.query[param]) filter[field]=label(req.query[param]);
    }
    const {lat,lon,km}=req.query;
    if([lat,lon,km].some(v=>v!==undefined)){
      requireValue([lat,lon,km].every(v=>typeof v==='string' && v.trim() && Number.isFinite(Number(v))) &&
        Math.abs(+lat)<=90 && Math.abs(+lon)<=180 && +km>0 && +km<=500,'Enter coordinates and a radius from 0 to 500 km.');
      nearby=nearbyListings(filter,+lat,+lon,+km);
    }
  }
  const rows=await (nearby || Listing.find(filter).collation({locale:'en',strength:2}).sort({pickupEnd:1}).lean());
  const ids=[...new Set(rows.map(row=>String(row.businessId)))];
  const businesses=await Business.find({_id:{$in:ids}}).select('displayName recentReviews').lean();
  const byId=new Map(businesses.map(org=>[String(org._id),org]));
  res.json(rows.map(row=>({...row,business:byId.get(String(row.businessId))})));
});
stock.post('/listings/:id/reserve',async(req,res)=>{
  const {model,owner,sale}=await participant(req.user);
  const {quantity,requestId,paymentStatus}=req.body;
  count(quantity,1);
  requireValue(typeof requestId==='string' && /^[\w-]{8,80}$/.test(requestId),'A reservation request ID is required.');
  if(sale) requireValue(['paid','unpaid'].includes(paymentStatus),'Choose a simulated payment status.');
  const scheduled=sale?null:date(req.body.scheduledPickupAt);
  const key={...owner,requestId};
  function replay(record){
    requireValue(String(record.listingId)===req.params.id && record.quantity===quantity &&
      (sale?record.paymentStatus===paymentStatus:+record.scheduledPickupAt===+scheduled),'Request ID already used for another reservation.',409);
    return record;
  }
  if(!sale) await convertDue();
  let record;
  try {
    record=await mongoose.connection.transaction(async session=>{
      const existing=await model.findOne(key).session(session);
      if(existing) return replay(existing);
      const now=new Date(), field=sale?'saleAvailable':'donationAvailable';
      if(!sale) requireValue(scheduled>=now,'Choose a future pickup time.');
      const listing=await Listing.findOneAndUpdate({_id:req.params.id,...open(now),hidden:{$ne:true},[field]:{$gte:quantity},
        ...(sale?{convertAt:{$gt:now}}:{pickupStart:{$lte:scheduled},pickupEnd:{$gt:scheduled}})},
        {$inc:{[field]:-quantity}},{session,returnDocument:'after'});
      requireValue(listing,'Stock or pickup time is no longer available.',409);
      const details=sale?{unitPriceMinor:listing.salePriceMinor,currency:listing.currency,paymentStatus}:{scheduledPickupAt:scheduled};
      const [entry]=await model.create([{...key,...details,listingId:listing._id,quantity}],{session});
      await reservationNotice(entry,listing,'reserved',session);
      return entry;
    });
  } catch(err) {
    if(err.code!==11000) throw err;
    record=replay(await model.findOne(key));
  }
  res.status(201).json(record);
});
stock.get('/reservations',async(req,res)=>{
  const {model,owner}=await participant(req.user);
  res.json(await model.find(owner).sort({createdAt:-1}).populate('listingId','title unit pickupAddress pickupStart pickupEnd'));
});
stock.post('/reservations/:id/cancel',async(req,res)=>{
  const {model,owner,sale}=await participant(req.user);
  await mongoose.connection.transaction(async session=>{
    const record=await model.findOne({_id:req.params.id,...owner}).session(session);
    requireValue(record,'Reservation not found.',404);
    if(record.pickupStatus==='cancelled') return;
    requireValue(record.pickupStatus==='reserved','Reservation is closed.',409);
    const now=new Date();
    const listing=await Listing.findOne({_id:record.listingId,...open(now),pickupStart:{$gt:now}}).session(session);
    requireValue(listing,'Cancellation closes when pickup starts.',409);
    const field=sale && listing.convertAt>now?'saleAvailable':'donationAvailable';
    await Listing.updateOne({_id:listing._id},{$inc:{[field]:record.quantity}},{session});
    record.pickupStatus='cancelled';
    record.cancelledAt=now;
    await record.save({session});
    await reservationNotice(record,listing,'cancelled',session);
  });
  res.sendStatus(204);
});
