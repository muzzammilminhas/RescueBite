import mongoose from 'mongoose';
const {Schema} = mongoose;
const ref = model => ({type:Schema.Types.ObjectId,ref:model,required:true});
const listing = new Schema({
  businessId:ref('Business'), title:String, description:String, category:String, dietaryTags:[String],
  unit:String, totalQuantity:Number, saleAvailable:Number, donationAvailable:Number,
  salePriceMinor:Number, currency:{type:String,default:'PKR'}, pickupAddress:String,
  pickupLocation:{type:{type:String,enum:['Point']},coordinates:[Number]},
  convertAt:Date, pickupStart:Date, pickupEnd:Date, expiresAt:Date,
  convertedAt:{type:Date,default:null}, safetyAcceptedAt:Date,
  publicationStatus:{type:String,default:'published'},hidden:Boolean,
  mealsPerUnit:Number,co2KgPerUnit:Number,estimateBasis:String
},{timestamps:true});
listing.index({pickupLocation:'2dsphere'});
listing.index({convertedAt:1,convertAt:1});
listing.index({businessId:1,createdAt:-1});
export const Listing = mongoose.model('Listing',listing);

function reservation(name,owner,fields,collection) {
  const schema = new Schema({
    ...fields, listingId:ref('Listing'),quantity:Number, requestId:String,
    pickupStatus:{type:String,enum:['reserved','cancelled','collected','noShow'],default:'reserved'},
    cancelledAt:Date,collectedAt:Date,collectedBy:{type:Schema.Types.ObjectId,ref:'User'}
  },{timestamps:true,collection});
  schema.index({[owner]:1,requestId:1},{unique:true});
  schema.index({[owner]:1,createdAt:-1});
  schema.index({listingId:1,pickupStatus:1});
  return mongoose.model(name,schema);
}
export const Order = reservation('Order','consumerUserId',{
  consumerUserId:ref('User'),unitPriceMinor:Number,currency:String,paymentStatus:String
},'orders');
export const Claim = reservation('DonationClaim','charityId',{
  charityId:ref('Charity'),scheduledPickupAt:Date
},'donationClaims');

export const PickupCode = mongoose.model('PickupCode',new Schema({
  orderId:{...ref('Order'),unique:true}, digest:{type:String,required:true},
  expiresAt:{type:Date,required:true,expires:0}
},{collection:'pickupCodes'}));
const impact = new Schema({
  sourceType:{type:String,enum:['order','claim'],required:true},sourceId:{type:Schema.Types.ObjectId,required:true},
  listingId:ref('Listing'),businessId:ref('Business'),charityId:Schema.Types.ObjectId,
  quantity:Number,unit:String,revenueMinor:Number,currency:String,collectedAt:Date,
  estimatedMeals:Number,estimatedCo2Kg:Number,estimateBasis:String
},{collection:'impactLogs'});
impact.index({sourceType:1,sourceId:1},{unique:true});
export const Impact = mongoose.model('Impact',impact);
