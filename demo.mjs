import {randomBytes} from 'node:crypto';
import {app,createAccount} from './app.mjs';

// Only the temporary course launcher and isolated integration test call this fixture.
export async function seedDemo(){
  const password=randomBytes(12).toString('base64url');
  await createAccount({name:'Course administrator',email:'admin@demo.test',password},true);
  const server=await new Promise(resolve=>{
    const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));
  });
  const base='http://127.0.0.1:'+server.address().port+'/api/';
  async function post(path,body,cookie=''){
    const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)});
    if(!response.ok) throw new Error(path+' failed: '+await response.text());
    return response;
  }
  const cookie=response=>response.headers.get('set-cookie').split(';')[0];
  const ids={};
  try{
    const admin=cookie(await post('login',{email:'admin@demo.test',password}));
    for(const [role,name,alias] of [['business','Campus Bakery','bakery'],['consumer','Campus Buyer','buyer'],['ngo','Community Kitchen','ngo']]){
      ids[role]=cookie(await post('register',{name,organization:name,role,email:alias+'@demo.test',password}));
      if(role!=='consumer'){
        const profile=await (await fetch(base+'me',{headers:{cookie:ids[role]}})).json();
        await post('admin/organizations/'+role+'/'+profile.organization._id,{status:'verified'},admin);
      }
    }
    const at=minutes=>new Date(Date.now()+minutes*60000).toISOString();
    const batch={title:'Lunch boxes',description:'Vegetarian campus lunches',category:'Meals',unit:'box',
      dietaryTags:'Vegetarian',saleAvailable:4,donationAvailable:4,salePriceMinor:15000,
      pickupAddress:'Campus collection desk',longitude:72.69,latitude:33.77,
      pickupStart:at(-1),convertAt:at(50),pickupEnd:at(60),expiresAt:at(65),safetyAccepted:true,
      mealsPerUnit:1,co2KgPerUnit:0.5,estimateBasis:'Fictional classroom factors: one meal and 0.5 kg CO2 per box.'};
    await post('community/area',{lat:33.77,lon:72.69,radiusKm:5},ids.ngo);
    const publish=async data=>(await post('stock/listings',data,ids.business)).json();
    const lunch=await publish(batch);
    const reserve='stock/listings/'+lunch._id+'/reserve';
    const order=await (await post(reserve,{quantity:1,requestId:'demo-order',paymentStatus:'paid'},ids.consumer)).json();
    const claim=await (await post(reserve,{quantity:2,requestId:'demo-claim',scheduledPickupAt:at(1)},ids.ngo)).json();
    await publish({...batch,title:'Off-campus lunch boxes',longitude:74,pickupAddress:'Regional pickup desk'});
    const bread=await publish({...batch,title:'Closing-time bread',description:'Unsold bread converts to donation',category:'Bakery',
      saleAvailable:3,donationAvailable:1,convertAt:at(3),pickupStart:at(10)});
    return {password,lunch,order,claim,bread};
  }finally{await new Promise(resolve=>server.close(resolve));}
}
