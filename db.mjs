import mongoose from 'mongoose';
import { Notice, Follow, Review, Dispute, Category, Audit } from './community-models.mjs';
import { Listing, Order, Claim, PickupCode, Impact } from './stock-models.mjs';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replica;
let temporaryReplica=false;
export async function connect({temporary=false,monitorCommands=false}={}) {
  temporaryReplica=temporary;
  let uri = temporary ? null : process.env.MONGODB_URI;
  if (!uri) {
    const dbPath = resolve(process.env.DATA_DIR || '.data');
    if(!temporary) await mkdir(dbPath, { recursive: true });
    replica = await MongoMemoryReplSet.create({
      instanceOpts: temporary ? [{}] : [{ dbPath, port: Number(process.env.MONGODB_LOCAL_PORT || 27171) }],
      replSet: { count: 1, storageEngine: 'wiredTiger' }
    });
    uri = replica.getUri('rescuebite');
  }
  await mongoose.connect(uri,{monitorCommands});
  await mongoose.connect(uri,{monitorCommands});
  console.log("MongoDB URI:", uri);
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) throw new Error('MongoDB must be a replica set.');
  await Promise.all([User, Business, Charity, Session, Listing, Order, Claim, PickupCode, Impact,
    Notice, Follow, Review, Dispute, Category, Audit].map(model => model.init()));
  await backfillRecentReviews();
}

export async function backfillRecentReviews() {
  for await (const business of Business.find({recentReviews:{$exists:false}}).select('_id').lean().cursor()) {
    await mongoose.connection.transaction(session=>refreshRecentReviews(business._id,session));
  }
}

export async function disconnect() {
  await mongoose.disconnect();
  if (replica) await replica.stop({ doCleanup: temporaryReplica });
  replica=undefined;
}
const id = mongoose.Schema.Types.ObjectId;
export const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true }, emailNormalized: { type: String, unique: true, required: true },
  passwordHash: { type: String, required: true }, role: { type: String, enum: ['business','consumer','ngo','admin'], required: true },
  accountStatus: { type: String, default: 'active' }
}, { timestamps: true }));

function organization(name, collection) {
  return mongoose.model(name, new mongoose.Schema({
    ownerUserId: { type: id, required: true, unique: true }, displayName: { type: String, required: true },
    verificationStatus: { type: String, enum: ['pending','verified','rejected'], default: 'pending', index: true },
    verifiedBy: id, verifiedAt: Date, reviewedBy: id, reviewedAt: Date,
    ...(name==='Business' ? {recentReviews:[{_id:id,rating:Number,comment:String,createdAt:Date}],
      reviewRevision:{type:Number,default:0,select:false}} : {})
  }, { collection, timestamps: true }));
}
export const Business = organization('Business','businesses');
export async function refreshRecentReviews(businessId,session) {
  // Serialize competing changes to the same business, even if its preview stays identical.
  await Business.updateOne({_id:businessId},{$inc:{reviewRevision:1}},{session});
  const recentReviews=await Review.find({businessId,hidden:{$ne:true}})
    .sort({createdAt:-1,_id:-1}).limit(3).select('rating comment createdAt').session(session).lean();
  await Business.updateOne({_id:businessId},{$set:{recentReviews}},{session});
}
export const Charity = organization('Charity','charities');
export const Session = mongoose.model('Session', new mongoose.Schema({
  tokenHash: { type: String, unique: true }, userId: { type: id, required: true },
  expiresAt: { type: Date, expires: 0 }
}));
