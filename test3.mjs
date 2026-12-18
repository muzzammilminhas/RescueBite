import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect,disconnect,Business,Charity} from './db.mjs';
import {app,createAccount} from './app.mjs';
import {Listing,Order,Claim,Impact,PickupCode} from './stock-models.mjs';
import {closeMissedPickups} from './stock.mjs';

test('nearby discovery, proof of pickup, NGO collection and no-shows',async t=>{
  delete process.env.MONGODB_URI;
  process.env.DATA_DIR=await mkdtemp(join(tmpdir(),'rescuebite-pickup-'));
  process.env.MONGODB_LOCAL_PORT='0';
  let server;
  t.after(async()=>{
    if(server) await new Promise(resolve=>server.close(resolve));
    await disconnect();await rm(process.env.DATA_DIR,{recursive:true,force:true});
  });
  await connect();
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  async function call(path,cookie,body,expected=200){
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:body?'POST':'GET',headers:{cookie:cookie || '','Content-Type':'application/json'},body:body && JSON.stringify(body)
    });
    assert.equal(r.status,expected,path);
    return r;
  }
  async function register(role,name){
    const r=await call('register',null,{name,role,email:name+'@example.test',organization:name,password:'phase-five-test'},201);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const bakery=await register('business','Bakery'),other=await register('business','Other'),buyer=await register('consumer','Buyer'),ngo=await register('ngo','NGO');
  await Business.updateMany({},{$set:{verificationStatus:'verified'}});
  await Charity.updateMany({},{$set:{verificationStatus:'verified'}});
  const time=minutes=>new Date(Date.now()+minutes*60000).toISOString();
  const batch={title:'Bread',category:'Bakery',description:'Loaves',unit:'box',saleAvailable:4,donationAvailable:4,
    salePriceMinor:500,latitude:33,longitude:72,dietaryTags:'Vegan',pickupAddress:'Market',convertAt:time(10),
    pickupStart:time(5),pickupEnd:time(30),expiresAt:time(40),safetyAccepted:true};
  const listings='stock/listings';
  await call('community/area',ngo,{lat:33,lon:72,radiusKm:5},204);
  const live=await call('community/live',ngo);
  const reader=live.body.getReader();
  await reader.read();
  const event=reader.read();
  Object.assign(batch,{mealsPerUnit:2,co2KgPerUnit:0.4,estimateBasis:'Synthetic test assumptions'});
  const {_id}=await (await call(listings,bakery,batch,201)).json();
  try{
    const next=await Promise.race([event,new Promise((_,reject)=>{const timeout=setTimeout(()=>reject(new Error('No change-stream alert')),8000);timeout.unref();})]);
    assert.match(new TextDecoder().decode(next.value),/refresh/);
  }finally{await reader.cancel();}
  await call(listings,other,{...batch,longitude:74},201);
  const alerts=await (await call('community/alerts',ngo)).json();
  assert.equal(alerts.length,1);
  await call('community/alerts/'+alerts[0]._id+'/read',ngo,{},204);
  const search=listings+'?lat=33&lon=72&km=5&category=bakery&dietary=vegan';
  const nearby=await (await call(search,buyer)).json();
  assert.equal(nearby.length,1);assert.equal(nearby[0]._id,_id);assert.equal(nearby[0].distanceMeters,0);
  assert.deepEqual(await (await call(search.replace('vegan','halal'),ngo)).json(),[]);
  await call(listings+'?lat=200&lon=0&km=2',buyer,null,400);
  async function reserve(owner,data){
    return (await call(listings+'/'+_id+'/reserve',owner,{quantity:1,...data},201)).json();
  }
  const order=await reserve(buyer,{requestId:'first-purchase',paymentStatus:'paid'});
  const missed=await reserve(buyer,{requestId:'second-purchase',paymentStatus:'unpaid'});
  const claim=await reserve(ngo,{requestId:'ngo-first',scheduledPickupAt:time(7)});
  const missedClaim=await reserve(ngo,{requestId:'ngo-other',scheduledPickupAt:time(8)});
  assert.equal((await (await call('stock/pickups',bakery)).json()).length,4);
  assert.deepEqual(await (await call('stock/pickups',other)).json(),[]);
  const codePath='stock/reservations/'+order._id+'/code';
  const old=await (await call(codePath,buyer,{})).json();
  const {code}=await (await call(codePath,buyer,{})).json();
  const verify='stock/pickups/order/'+order._id;
  await call(verify,bakery,{code},409);
  await Listing.updateOne({_id},{$set:{pickupStart:time(-1)}});
  await call(verify,other,{code},404);
  await call(verify,bakery,{code:old.code},400);
  await call(verify,bakery,{code},204);
  await call(verify,bakery,{code},409);
  assert.equal(await PickupCode.countDocuments({orderId:order._id}),0);
  await call('stock/pickups/claim/'+claim._id,bakery,{},204);
  assert.equal(await Impact.countDocuments(),2);
  assert.equal((await Impact.findOne({sourceId:order._id})).revenueMinor,500);
  assert.equal((await Impact.findOne({sourceId:claim._id})).revenueMinor,0);
  await Listing.updateOne({_id},{$set:{pickupEnd:time(-1),expiresAt:time(-1)}});
  assert.deepEqual(await (await call(search,buyer)).json(),[]);
  await call('stock/pickups/claim/'+missedClaim._id,bakery,{},409);
  await closeMissedPickups();await closeMissedPickups();
  assert.equal((await Order.findById(missed._id)).pickupStatus,'noShow');
  assert.equal((await Claim.findById(missedClaim._id)).pickupStatus,'noShow');
  assert.equal((await Claim.findById(claim._id)).pickupStatus,'collected');
  assert.equal(await Impact.countDocuments(),2);
  await t.test('scoped dashboard and export, verified reviews, disputes and moderation',async()=>{
    const json=async(path,cookie)=>(await call('community/'+path,cookie)).json();
    const summary=await json('impact',bakery);
    assert.equal(summary.length,2);
    assert.equal(summary.reduce((n,r)=>n+r.quantity,0),2);
    assert.equal(summary.reduce((n,r)=>n+r.meals,0),4);
    assert.equal(summary.reduce((n,r)=>n+r.co2Kg,0),0.8);
    assert.equal(summary.reduce((n,r)=>n+r.revenueMinor,0),500);
    assert.deepEqual(await json('impact',other),[]);
    assert.equal((await json('impact',ngo)).length,1);
    const ledger=await (await call('community/impact.csv',bakery)).text();
    assert.equal(ledger.split('\r\n').length,3);
    assert.match(ledger,/Synthetic test assumptions/);
    const quantities=ledger.split('\r\n').slice(1).map(line=>Number(line.split('","')[6]));
    assert.equal(quantities.reduce((a,b)=>a+b,0),summary.reduce((n,r)=>n+r.quantity,0));
    await Impact.updateOne({sourceId:claim._id},{$unset:{estimatedMeals:1,estimatedCo2Kg:1,estimateBasis:1}});
    const [legacy]=await json('impact',ngo);
    assert.equal(legacy.pickups,1);
    assert.equal(legacy.mealCoverage,0);
    assert.equal(legacy.co2Coverage,0);
    await call('community/impact.csv',buyer,null,403);
    const review='community/reviews/order/'+order._id,feedback={rating:5,comment:'Easy pickup'};
    await call('community/reviews/order/'+missed._id,buyer,feedback,409);
    await call(review,buyer,feedback,201);await call(review,buyer,feedback,409);
    const [posted]=await json('reviews',buyer);
    await call('community/disputes/order/'+order._id,buyer,{reason:'Check the pickup time'},201);
    const [dispute]=await json('disputes',buyer);
    await createAccount({name:'Admin',email:'admin@example.test',password:'test-admin-secret'},true);
    const login=await call('login',null,{email:'admin@example.test',password:'test-admin-secret'},204);
    const admin=login.headers.get('set-cookie').split(';')[0];
    const active=await (await call(listings,buyer)).json();
    assert.equal(active.length,1);
    const listingPath='community/manage/content/listing/'+active[0]._id;
    await call(listingPath,admin,{hidden:true,reason:'Check description'},204);
    assert.deepEqual(await (await call(listings,buyer)).json(),[]);
    await call(listings+'/'+active[0]._id+'/reserve',buyer,{quantity:1,requestId:'hidden-listing',paymentStatus:'paid'},409);
    await call(listingPath,admin,{hidden:false,reason:'Description confirmed'},204);
    assert.equal((await (await call(listings,buyer)).json()).length,1);
    const mod='community/manage/content/review/'+posted._id;
    await call(mod,buyer,{hidden:true,reason:'Moderation test'},403);
    await call(mod,admin,{hidden:true,reason:'Moderation test'},204);
    assert.deepEqual(await json('reviews',buyer),[]);
    await call('community/manage/disputes/'+dispute._id,admin,{resolution:'Confirmed with bakery'},204);
    assert.equal((await json('disputes',buyer))[0].status,'resolved');
    assert.match(await (await call('community/manage/audit.csv',admin)).text(),/Resolve dispute/);
    await call('community/manage/categories',admin,{name:'Bakery'},201);
    assert.equal((await json('categories',buyer))[0].name,'Bakery');
  });
});
