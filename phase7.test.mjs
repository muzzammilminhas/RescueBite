import test from 'node:test';
import assert from 'node:assert/strict';
import {app} from './app.mjs';
import mongoose from 'mongoose';
import {connect,disconnect,Business,User,backfillRecentReviews} from './db.mjs';
import {Review,Notice} from './community-models.mjs';
import {Listing,Order,Impact} from './stock-models.mjs';
import {nearbyListings,convertDue,closeMissedPickups} from './stock.mjs';
import {seedDemo,seedFoodCatalog} from './demo.mjs';

test('course rehearsal on a fresh replica set',async t=>{
  await connect({temporary:true,monitorCommands:true});
  let server;
  t.after(async()=>{
    if(server) await new Promise(resolve=>server.close(resolve));
    await disconnect();
  });
  const {password,lunch,order,claim,bread,foods}=await seedDemo();
  await assert.rejects(seedDemo(),/Course demo accounts already exist in this database/);
  assert.equal(foods.length,20);
  assert.equal((await seedFoodCatalog()).length,0);
  const visibleFoods=await nearbyListings({publicationStatus:'published',hidden:{$ne:true},expiresAt:{$gt:new Date()},
    pickupEnd:{$gt:new Date()},convertAt:{$gt:new Date()},saleAvailable:{$gt:0}},33.7737646,72.7261016,10);
  assert.ok(foods.every(food=>visibleFoods.some(row=>String(row._id)===String(food._id))));
  server=await new Promise(resolve=>{
    const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));
  });
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  function request(path,cookie,body){
    return fetch(base+path,{method:body?'POST':'GET',headers:{cookie,'Content-Type':'application/json'},body:body && JSON.stringify(body)});
  }
  async function login(alias){
    const res=await request('login','',{email:alias+'@demo.test',password});
    assert.equal(res.status,204);
    return res.headers.get('set-cookie').split(';')[0];
  }
  const [buyer,bakery]=await Promise.all([login('buyer'),login('bakery')]);
  await t.test('measure common queries from a buyer walkthrough',async t=>{
    const samples=new Map();
    function observe({command:c}) {
      let name;
      if(c.find===User.collection.name && c.filter.emailNormalized) name='Sign in';
      if(c.aggregate===Listing.collection.name && c.pipeline[0].$geoNear) name='Nearby listings';
      if(c.find===Order.collection.name && c.filter.consumerUserId && c.sort) name='Buyer history';
      if(c.find===Notice.collection.name && c.filter.recipient && c.sort) name='Inbox';
      if(!name) return;
      const command=Object.fromEntries(Object.entries(c).filter(([key])=>
        ['find','aggregate','pipeline','cursor','filter','limit','singleBatch','sort','collation','projection'].includes(key)));
      samples.set(name,{command,count:(samples.get(name)?.count || 0)+1});
    }
    const client=mongoose.connection.getClient();
    client.on('commandStarted',observe);
    try {
      const cookie=await login('buyer');
      for(const path of ['stock/listings?lat=33.77&lon=72.69&km=5','stock/reservations','community/alerts',
        'stock/listings?lat=33.77&lon=72.69&km=2','community/alerts']) {
        assert.equal((await request(path,cookie)).status,200);
      }
    } finally {client.off('commandStarted',observe);}
    assert.deepEqual(Object.fromEntries([...samples].map(([key,s])=>[key,s.count])),
      {'Sign in':1,'Nearby listings':2,'Buyer history':1,'Inbox':2});
    for(const [name,{count,command}] of samples) {
      const plan=await mongoose.connection.db.command({explain:command,verbosity:'executionStats'});
      const cursor=plan.stages?.find(s=>s.$geoNearCursor)?.$geoNearCursor || plan;
      const winning=JSON.stringify(cursor.queryPlanner.winningPlan);
      const index=JSON.parse(winning.match(/"indexName":("[^"]+")/)?.[1] || 'null');
      const stats=cursor.executionStats;
      t.diagnostic(name+' | executions '+count+' | '+(index || 'collection scan')+' | blocking sort '+winning.includes('"stage":"SORT"')+
        ' | returned '+stats.nReturned+' | keys '+stats.totalKeysExamined+' | documents '+stats.totalDocsExamined);
      if(name==='Inbox') assert.equal(index,'recipient_1_createdAt_-1');
      if(name==='Buyer history'){
        assert.equal(index,'consumerUserId_1_createdAt_-1');
        assert.equal(winning.includes('"stage":"SORT"'),false);
      }
    }
  });
  await t.test('nearby map query uses the geospatial index',async()=>{
    const now=new Date();
    const filter={publicationStatus:'published',hidden:{$ne:true},expiresAt:{$gt:now},pickupEnd:{$gt:now},convertAt:{$gt:now},saleAvailable:{$gt:0}};
    const query=()=>nearbyListings(filter,33.77,72.69,5);
    const result=await query();
    assert.deepEqual(result.map(x=>String(x._id)).sort(),[lunch._id,bread._id].sort());
    const explanation=await query().explain('executionStats');
    const cursor=explanation.stages?.find(s=>s.$geoNearCursor)?.$geoNearCursor || explanation;
    const plan=JSON.stringify(cursor.queryPlanner.winningPlan);
    assert.match(plan,/pickupLocation_2dsphere/);
    assert.match(plan,/GEO_NEAR_2DSPHERE/);
    const stats=cursor.executionStats;
    t.diagnostic('5 km search: GEO_NEAR_2DSPHERE / pickupLocation_2dsphere; returned '+stats.nReturned+', keys examined '+stats.totalKeysExamined+', documents examined '+stats.totalDocsExamined+'.');
  });
  await t.test('two pickups reconcile to the dashboard and ledger',async()=>{
    const code=await (await request('stock/reservations/'+order._id+'/code',buyer,{})).json();
    assert.equal((await request('stock/pickups/order/'+order._id,bakery,{code:code.code})).status,204);
    assert.equal((await request('stock/pickups/claim/'+claim._id,bakery,{})).status,204);
    const report=await (await request('community/impact',bakery)).json();
    assert.equal(report.reduce((n,r)=>n+r.quantity,0),3);
    assert.equal(report.reduce((n,r)=>n+r.revenueMinor,0),15000);
    assert.equal(report.reduce((n,r)=>n+r.meals,0),3);
    assert.equal(report.reduce((n,r)=>n+r.co2Kg,0),1.5);
    assert.equal((await (await request('community/impact.csv',bakery)).text()).trim().split('\r\n').length,3);
  });
  await t.test('twelve concurrent requests for three boxes and deadline equality',async()=>{
    const path='stock/listings/'+bread._id+'/reserve';
    const attempts=await Promise.all(Array.from({length:12},(_,i)=>request(path,buyer,{quantity:1,requestId:'demo-burst-'+i,paymentStatus:'unpaid'})));
    assert.equal(attempts.filter(r=>r.status===201).length,3);
    assert.equal(attempts.filter(r=>r.status===409).length,9);
    const [reserved]=await Order.find({listingId:bread._id});
    assert.equal((await request('stock/reservations/'+reserved.id+'/cancel',buyer,{})).status,204);
    const cutoff=new Date(bread.convertAt);
    await convertDue(new Date(+cutoff-1));
    assert.equal((await Listing.findById(bread._id)).saleAvailable,1);
    await convertDue(cutoff);
    await convertDue(cutoff);
    const converted=await Listing.findById(bread._id);
    assert.deepEqual([converted.saleAvailable,converted.donationAvailable],[0,2]);
    const end=new Date(bread.pickupEnd);
    await closeMissedPickups(new Date(+end-1));
    assert.equal(await Order.countDocuments({listingId:bread._id,pickupStatus:'reserved'}),2);
    await closeMissedPickups(end);
    assert.equal(await Order.countDocuments({listingId:bread._id,pickupStatus:'noShow'}),2);
    assert.equal(await Impact.countDocuments({listingId:bread._id}),0);
  });
  await t.test('four reviews, a three-review preview, moderation and legacy backfill',async t=>{
    const admin=await login('admin');
    const buyerId=order.consumerUserId, businessId=lunch.businessId;
    const orders=await Order.insertMany(Array.from({length:4},(_,i)=>({consumerUserId:buyerId,
      listingId:lunch._id,quantity:1,requestId:'historical-pickup-'+i,pickupStatus:'collected'})));
    await Promise.all(orders.map(async(row,i)=>{
      assert.equal((await request('community/reviews/order/'+row.id,buyer,{rating:5,comment:'Pickup '+i})).status,201);
    }));
    const all=await Review.find({businessId}).sort({createdAt:-1,_id:-1}).lean();
    assert.equal(all.length,4);
    async function verify(expected){
      const listings=await (await request('stock/listings',bakery)).json();
      const preview=listings.find(row=>row._id===lunch._id).business.recentReviews;
      assert.deepEqual(preview.map(r=>r._id),expected.map(r=>String(r._id)));
    }
    await verify(all.slice(0,3));
    for(const hidden of [true,false]){
      const response=await request('community/manage/content/review/'+all[0]._id,admin,{hidden,reason:'Classroom moderation'});
      assert.equal(response.status,204);
      await verify(hidden?all.slice(1):all.slice(0,3));
    }
    await Business.collection.updateOne({_id:all[0].businessId},{$unset:{recentReviews:1}});
    await backfillRecentReviews();
    await verify(all.slice(0,3));
    assert.equal(await Review.countDocuments({businessId}),4);
    t.diagnostic('Four source reviews; newest three on listing. Hiding the newest promoted the fourth; restore and legacy backfill reproduced the original preview.');
  });
});
