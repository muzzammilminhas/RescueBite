import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {app} from './app.mjs';
import {connect,disconnect,Business,Charity} from './db.mjs';
import {Listing,Order,Claim} from './stock-models.mjs';
import {convertDue} from './stock.mjs';

test('split stock stays consistent through sales, NGO claims, cancellations and conversion',async t=>{
  delete process.env.MONGODB_URI;
  process.env.DATA_DIR=await mkdtemp(join(tmpdir(),'rescuebite-stock-'));
  process.env.MONGODB_LOCAL_PORT='0';
  let server;
  t.after(async()=>{
    if(server) await new Promise(resolve=>server.close(resolve));
    await disconnect();
    await rm(process.env.DATA_DIR,{recursive:true,force:true});
  });
  await connect();
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  async function call(path,cookie,body){
    return fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
      method:body?'POST':'GET',headers:{cookie:cookie || '','Content-Type':'application/json'},
      body:body && JSON.stringify(body)
    });
  }
  async function register(role,name){
    const response=await call('register',null,{role,name,email:name+'@example.test',organization:name,password:'test-phase-four'});
    assert.equal(response.status,201);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const business=await register('business','Bakery'),ngo=await register('ngo','FoodBank');
  const alice=await register('consumer','Alice'),bob=await register('consumer','Bob');
  const time=minutes=>new Date(Date.now()+minutes*60000).toISOString();
  const batch={title:'Bread',description:'Whole wheat',unit:'box',category:'Bakery',saleAvailable:1,donationAvailable:4,
    salePriceMinor:15000,pickupAddress:'Test bakery',latitude:33,longitude:72,
    convertAt:time(5),pickupStart:time(10),pickupEnd:time(30),expiresAt:time(45),safetyAccepted:true};
  const listings='stock/listings';
  assert.equal((await call(listings,business,batch)).status,403);
  await Business.updateMany({},{$set:{verificationStatus:'verified'}});
  assert.equal((await call(listings,business,{...batch,safetyAccepted:false})).status,400);
  const published=await call(listings,business,batch);
  assert.equal(published.status,201);
  const {_id}=await published.json();
  const path=listings+'/'+_id+'/reserve';
  const sale={quantity:1,paymentStatus:'paid',requestId:'purchase-alice'};
  const other={...sale,requestId:'purchase-bob'};
  const results=await Promise.all([call(path,alice,sale),call(path,bob,other)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const first=results[0].status===201;
  const buyer=first?alice:bob,order=await results[first?0:1].json();
  assert.equal((await call(path,buyer,first?sale:other)).status,201);
  assert.equal(await Order.countDocuments(),1);
  const claim={quantity:3,scheduledPickupAt:time(15),requestId:'claim-ngo'};
  assert.equal((await call(path,ngo,claim)).status,403);
  await Charity.updateMany({},{$set:{verificationStatus:'verified'}});
  const claimed=await call(path,ngo,claim);
  assert.equal(claimed.status,201);
  const reservation=await claimed.json();
  const cancel=id=>'stock/reservations/'+id+'/cancel';
  assert.equal((await call(cancel(order._id),first?bob:alice,{})).status,404);
  assert.equal((await call(cancel(reservation._id),ngo,{})).status,204);
  assert.equal((await call(cancel(reservation._id),ngo,{})).status,204);
  assert.equal(await Claim.countDocuments({pickupStatus:'cancelled'}),1);
  const move=await call(listings+'/'+_id+'/allocation',business,{to:'sale',quantity:2});
  assert.equal(move.status,200);
  await Listing.updateOne({_id},{$set:{convertAt:time(-1)}});
  assert.equal((await call(path,buyer,{...sale,requestId:'another-sale'})).status,409);
  await Promise.all([convertDue(),convertDue(),call(cancel(order._id),buyer,{}).then(r=>assert.equal(r.status,204))]);
  const listing=await Listing.findById(_id);
  assert.deepEqual([listing.saleAvailable,listing.donationAvailable],[0,5]);
  const last=await (await call(path,ngo,{...claim,requestId:'another-claim'})).json();
  await Listing.updateOne({_id},{$set:{pickupStart:time(-1)}});
  assert.equal((await call(cancel(last._id),ngo,{})).status,409);
  assert.equal((await Listing.findById(_id)).donationAvailable,2);
});
