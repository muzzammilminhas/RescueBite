import React,{useState,useEffect,useRef} from 'react';
import Discovery from './discovery.jsx';
import {Feedback} from './community.jsx';

const fields=[
  ['title','Food name'],['description','Description'],['category','Category'],['unit','Unit (e.g. box)'],
  ['dietaryTags','Dietary tags (optional, comma-separated)'],['saleAvailable','Units for sale','number'],
  ['donationAvailable','Units for donation','number'],['price','Sale price per unit (PKR)','number'],
  ['pickupAddress','Pickup address'],['latitude','Pickup latitude','number'],['longitude','Pickup longitude','number'],
  ['convertAt','Convert unsold units at','datetime-local'],['pickupStart','Pickup starts','datetime-local'],
  ['pickupEnd','Pickup ends','datetime-local'],['expiresAt','Food expires','datetime-local']
];
const when = value => new Date(value).toLocaleString();
const price = minor => (minor/100).toFixed(2)+' PKR';
function Publish({submit,busy,api}) {
  const [categories,setCategories]=useState([]);
  useEffect(()=>{api('community/categories').then(setCategories).catch(()=>{});},[api]);
  return <details><summary>Publish a batch</summary><form onSubmit={e=>{
    e.preventDefault();
    const form=e.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    for(const [key,,type] of fields){
      if(type==='number') data[key]=Number(data[key]);
      if(type==='datetime-local') data[key]=new Date(data[key]).toISOString();
    }
    data.salePriceMinor=Math.round(data.price*100);
    for(const key of ['mealsPerUnit','co2KgPerUnit']) if(data[key]!=='') data[key]=Number(data[key]);
    data.safetyAccepted=true;
    submit('listings',data,()=>form.reset());
  }}>
    {fields.map(([key,title,type='text'])=><label key={key}>{title}
      <input name={key} type={type} required={key!=='dietaryTags'} list={key==='category'?'food-categories':undefined}
        min={['price','saleAvailable','donationAvailable'].includes(key)?0:undefined}
        step={key==='price'?'0.01':['latitude','longitude'].includes(key)?'any':undefined}/>
    </label>)}
    <datalist id="food-categories">{categories.map(c=><option key={c._id} value={c.name}/>)}</datalist>
    <details><summary>Optional impact estimates</summary>
      <label>Estimated meals per unit<input type="number" min="0" step="any" name="mealsPerUnit"/></label>
      <label>Estimated kg CO₂ avoided per unit<input type="number" min="0" step="any" name="co2KgPerUnit"/></label>
      <label>Source and calculation method<input name="estimateBasis" maxLength="500"/></label>
    </details>
    <label><span><input type="checkbox" required style={{width:'auto'}}/> I confirm this food is safe to collect within the stated pickup window.</span></label>
    <button disabled={busy}>Publish listing</button>
  </form></details>;
}
function ListingForm({item,role,submit,busy}){
  const business=role==='business', sale=role==='consumer';
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
  return <article id={'listing-'+item._id}><h3>{item.title}</h3><p>{item.description}</p>
    {item.business && <details><summary>{item.business.displayName} · Recent reviews</summary>
      {item.business.recentReviews?.length ? <ul>{item.business.recentReviews.map(review=>
        <li key={review._id}><strong>{review.rating}/5</strong> {review.comment}</li>)}</ul> : <p>No reviews yet.</p>}
    </details>}
    {item.distanceMeters!=null && <p>{(item.distanceMeters/1000).toFixed(2)} km away</p>}
    <p>{item.category} · {item.unit} · {price(item.salePriceMinor)} per unit for sale</p>
    <p>{item.saleAvailable} for sale · {item.donationAvailable} for donation</p>
    <p>{item.pickupAddress}<br/>Pickup {when(item.pickupStart)} – {when(item.pickupEnd)}<br/>
    Sale ends {when(item.convertAt)} · Expires {when(item.expiresAt)}</p>
    {(!business || Date.parse(item.convertAt)>Date.now()) && <form onChange={()=>setRequestId(crypto.randomUUID())} onSubmit={e=>{
      e.preventDefault();
      const data=Object.fromEntries(new FormData(e.currentTarget));
      data.quantity=Number(data.quantity);
      if(data.scheduledPickupAt) data.scheduledPickupAt=new Date(data.scheduledPickupAt).toISOString();
      if(!business) data.requestId=requestId;
      submit('listings/'+item._id+'/'+(business?'allocation':'reserve'),data,()=>setRequestId(crypto.randomUUID()));
    }}>
      {business && <label>Move available units to<select name="to"><option value="donation">Donation</option><option value="sale">Sale</option></select></label>}
      <label>Quantity<input name="quantity" type="number" min="1" defaultValue="1" required/></label>
      {sale && <label>Simulated payment<select name="paymentStatus"><option value="paid">Pay now (simulated)</option><option value="unpaid">Unpaid</option></select></label>}
      {role==='ngo' && <label>Scheduled pickup<input name="scheduledPickupAt" type="datetime-local" required/></label>}
      <button disabled={busy}>{business?'Move stock':sale?'Reserve boxes':'Claim donation'}</button>
    </form>}</article>;
}
export default function Stock({api,role,revision,tab}) {
  const [items,setItems]=useState([]), [records,setRecords]=useState([]), [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [query,setQuery]=useState(''),[codes,setCodes]=useState({});
  const generation=useRef(0);
  const [loading,setLoading]=useState(true);
  async function load(){
    const current=++generation.current;
    setLoading(true);
    try {
      const rows=await api(tab==='listings'?'stock/listings?'+query:role==='business'?'stock/pickups':'stock/reservations');
      if(current===generation.current) (tab==='listings'?setItems:setRecords)(rows);
    }finally{if(current===generation.current)setLoading(false);}
  }
  useEffect(()=>{setMessage('');load().catch(err=>setMessage(err.message));return ()=>{generation.current++;};},[revision,query,tab]);
  async function submit(path,body,done){
    setBusy(true);setMessage('');
    try {
      const result=await api('stock/'+path,body);
      done?.(result);
      setMessage(path.startsWith('pickups/')?'Pickup recorded.':path.endsWith('/code')?'Pickup code ready.':path.endsWith('/cancel')?'Reservation cancelled.':path.endsWith('/reserve')?'Reservation confirmed.':'Listing saved.');
      await load();
    } catch(err){setMessage(err.message);}
    finally{setBusy(false);}
  }
  return <div>{role==='business' && tab==='listings' && <Publish busy={busy} submit={submit} api={api}/>}
    {message && <p role="status">{message}</p>}
    {loading && <p role="status">Loading…</p>}
    {role==='business' && tab==='history' && !loading && <>{!records.length && <p>No pending pickups.</p>}
      {records.map(r=><article key={r.id}><strong>{r.name} · {r.listing.title}</strong>
        <p>{r.quantity} × {r.listing.unit} · {when(r.scheduled)}</p>
        <p>Pickup window {when(r.listing.pickupStart)} – {when(r.listing.pickupEnd)}</p>
        <form onSubmit={e=>{e.preventDefault();submit('pickups/'+r.kind+'/'+r.id,Object.fromEntries(new FormData(e.currentTarget)));}}>
          {r.kind==='order' && <label>Buyer pickup code<input name="code" minLength="12" maxLength="12" required/></label>}
          <button disabled={busy}>{r.kind==='claim'?'Confirm NGO collection':'Verify buyer pickup'}</button>
        </form></article>)}</>}
    {tab==='listings' && <>
    {role!=='business' && <Discovery {...{items,query,setQuery}}/>}
    {!loading && !items.length && <p>{role==='business'?'Publish a batch to create your first listing.':query?'No matching food. Try clearing the filters.':'No food is available right now. Check back or set up a nearby alert.'}</p>}
    <div className="listing-grid">{items.map(item=><ListingForm key={item._id} {...{item,role,busy,submit}}/>)}</div></>}
    {role!=='business' && tab==='history' && !loading && <>{!records.length && <p>{role==='ngo'?'Your donations will appear here after you claim food.':'Your pickups will appear here after you reserve food.'}</p>}
      {records.map(r=><article key={r._id}><strong>{r.listingId.title}</strong>
        <p>{r.quantity} × {r.listingId.unit} · {r.pickupStatus}</p>
        {r.paymentStatus && <p>{price(r.quantity*r.unitPriceMinor)} · {r.paymentStatus} (simulated)</p>}
        {role==='consumer' && r.pickupStatus==='reserved' && Date.parse(r.listingId.pickupEnd)>Date.now() && <>
          {codes[r._id] && <p>Show this pickup code to the business: <strong>{codes[r._id]}</strong></p>}
          <button disabled={busy} onClick={()=>submit('reservations/'+r._id+'/code',{},result=>setCodes(prev=>({...prev,[r._id]:result.code})))}>
            {codes[r._id]?'Replace pickup code':'Get pickup code'}</button></>}
        <p>{r.listingId.pickupAddress} · Pickup {when(r.scheduledPickupAt || r.listingId.pickupStart)}</p>
        {r.pickupStatus==='reserved' && Date.parse(r.listingId.pickupStart)>Date.now() &&
          <button disabled={busy} onClick={()=>submit('reservations/'+r._id+'/cancel',{})}>Cancel reservation</button>}
        <Feedback api={api} role={role} record={r}/>
      </article>)}</>}
  </div>;
}
