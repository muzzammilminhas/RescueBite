import express from 'express';
import { stock } from './stock.mjs';
import { community } from './community.mjs';
import mongoose from 'mongoose';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { User, Business, Charity, Session } from './db.mjs';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const models = new Map([['business',Business], ['ngo',Charity]]);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const clean = value => typeof value === 'string' ? value.trim() : '';
const cookieName = app => app.locals.demo ? 'rb_demo_session' : 'rb_session';
const token = req => (req.headers.cookie || '').split(';').map(part=>part.trim())
  .find(part=>part.startsWith(cookieName(req.app)+'='))?.split('=')[1];
const cookie = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };

export async function createAccount(input, admin = false) {
  const name = clean(input.name);
  const emailNormalized = clean(input.email).toLowerCase();
  const role = admin ? 'admin' : input.role;
  const displayName = clean(input.organization);
  if (!admin && !['business','ngo','consumer'].includes(role)) fail(400,'Choose a valid account type.');
  if (!name || name.length > 120 || emailNormalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) fail(400,'Enter a name and valid email.');
  if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) fail(400,'Use a password between 12 and 128 characters.');
  if (models.has(role) && (!displayName || displayName.length > 160)) fail(400,'Enter the organization name (up to 160 characters).');
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(input.password, salt, 64);
  return mongoose.connection.transaction(async session => {
    const [user] = await User.create([{name,emailNormalized,role,passwordHash:salt+'.'+hash.toString('hex')}],{session});
    if (models.has(role)) await models.get(role).create([{ownerUserId:user.id,displayName}],{session});
    return user;
  });
}

async function issueSession(res,user) {
  const secret = randomBytes(32).toString('hex');
  const maxAge = 8 * 60 * 60 * 1000;
  await Session.create({tokenHash:digest(secret),userId:user.id,expiresAt:new Date(Date.now()+maxAge)});
  res.cookie(cookieName(res.app),secret,{...cookie,maxAge});
}
export const app = express();
app.use('/api',express.json({limit:'12kb'}), (req,res,next) => {
  res.set('Cache-Control','no-store');
  if (req.method === 'POST' && !req.is('application/json')) return res.status(415).json({error:'JSON required.'});
  next();
});
app.post('/api/register',async (req,res) => {
  const user = await createAccount(req.body || {});
  await issueSession(res,user);
  res.sendStatus(201);
});
app.get('/api/mode',(req,res)=>res.json({demo:app.locals.demo===true}));
app.post('/api/login',async (req,res) => {
  const {email,password} = req.body || {};
  if (typeof password !== 'string' || password.length > 128) fail(401,'Invalid email or password.');
  const user = await User.findOne({emailNormalized:clean(email).toLowerCase(),accountStatus:'active'});
  const [salt,hash] = user?.passwordHash.split('.') || ['unused','00'.repeat(64)];
  const candidate = await derive(password,salt,64);
  if (!timingSafeEqual(candidate,Buffer.from(hash,'hex')) || !user) fail(401,'Invalid email or password.');
  await issueSession(res,user);
  res.sendStatus(204);
});
app.use('/api',async (req,res,next) => {
  const secret = token(req);
  const session = secret && await Session.findOne({tokenHash:digest(secret),expiresAt:{$gt:new Date()}});
  req.user = session && await User.findOne({_id:session.userId,accountStatus:'active'}).select('name role emailNormalized');
  if (!req.user) fail(401,'Please sign in.');
  next();
});
app.post('/api/logout',async (req,res) => {
  await Session.deleteOne({tokenHash:digest(token(req))});
  res.clearCookie(cookieName(req.app),cookie).sendStatus(204);
});
app.get('/api/me',async (req,res) => {
  const model = models.get(req.user.role);
  res.json({user:req.user,organization:model ? await model.findOne({ownerUserId:req.user.id}) : null});
});
function workspace(role,path,title) {
  app.get(path,async (req,res) => {
    if (req.user.role !== role || !await models.get(role).exists({ownerUserId:req.user.id,verificationStatus:'verified'}))
      fail(403,'A verified '+role+' account is required.');
    res.json({title});
  });
}
workspace('business','/api/business/listings','Listing management');
workspace('ngo','/api/ngo/claims','Donation claims');
app.use('/api/admin',(req,res,next) => {
  if (req.user.role !== 'admin') fail(403,'Administrator access required.');
  next();
});
app.get('/api/admin/organizations',async (req,res) => {
  const groups = await Promise.all([...models].map(async ([role,model]) =>
    (await model.find({verificationStatus:'pending'}).lean()).map(org => ({...org,role}))));
  res.json(groups.flat());
});
app.post('/api/admin/organizations/:role/:id',async (req,res) => {
  const model = models.get(req.params.role);
  const status = req.body?.status;
  if (!model || !mongoose.isObjectIdOrHexString(req.params.id) || !['verified','rejected'].includes(status)) fail(400,'Invalid review.');
  const review = {verificationStatus:status,reviewedBy:req.user.id,reviewedAt:new Date()};
  if (status === 'verified') Object.assign(review,{verifiedBy:req.user.id,verifiedAt:review.reviewedAt});
  const result = await model.updateOne({_id:req.params.id,verificationStatus:'pending'},{$set:review});
  if (!result.modifiedCount) fail(409,'Organization already reviewed or missing.');
  res.sendStatus(204);
});
app.use('/api/stock',stock);
app.use('/api/community',community);
app.use('/api',(req,res) => res.sendStatus(404));
app.use((err,req,res,next) => {
  if (err.code === 11000) return res.status(409).json({error:'Account already exists.'});
  if (!err.status) console.error(err.message);
  res.status(err.status || 500).json({error:err.status ? err.message : 'Request failed.'});
});
