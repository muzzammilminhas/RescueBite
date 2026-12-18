import React,{useState,useEffect} from 'react';
import Discovery from './discovery.jsx';
import {Feedback} from './community.jsx';

import {ArrowLeft,ArrowRight,ArrowRightLeft,Check,Clock3,HandHeart,Package,Plus,Minus,Star,ShoppingBag,Store,CalendarDays} from 'lucide-react';
import {Empty,FoodPhoto,Modal,money,when,localInput,Place,Coordinates,Toast,Loading} from './ui.jsx';

const fields=[
  ['title','Food name'],['description','Description'],['category','Category'],['unit','Unit (e.g. box)'],
  ['dietaryTags','Dietary tags (optional, comma-separated)'],['saleAvailable','Units for sale','number'],
  ['donationAvailable','Units for donation','number'],['price','Sale price per unit (PKR)','number'],
  ['pickupAddress','Pickup address'],['latitude','Pickup latitude','number'],['longitude','Pickup longitude','number'],
  ['convertAt','Convert unsold units at','datetime-local'],['pickupStart','Pickup starts','datetime-local'],
  ['pickupEnd','Pickup ends','datetime-local'],['expiresAt','Food expires','datetime-local']
];
function Publish({submit,busy,api,close,error}) {
  const [step,setStep]=useState(0);
  const steps=['Food & stock','Pickup details','Safety & impact'];
  const [categories,setCategories]=useState([]);
  useEffect(()=>{api('community/categories').then(setCategories).catch(()=>{});},[api]);
  return <Modal wide title="Publish a batch" close={close} busy={busy}>
    <ol className="steps">{steps.map((label,i)=><li key={label} aria-current={i===step?'step':undefined}>{i+1}. {label}</li>)}</ol>
    <form noValidate onSubmit={e=>{
    e.preventDefault();
    const form=e.currentTarget;
    for(const input of form.querySelectorAll('fieldset:not([hidden]) input')){
      if(!input.reportValidity())return;
    }
    if(step<2){setStep(step+1);return;}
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
    {[fields.slice(0,8),fields.slice(8)].map((group,index)=><fieldset hidden={step!==index} key={index}>
    <div className="columns">{group.map(([key,title,type='text'])=>key==='longitude'?null:key==='latitude'?
      <div key={key} className="span stack"><Coordinates lat="latitude" lon="longitude"/></div>:
      <label key={key} className={['title','description','pickupAddress','dietaryTags'].includes(key)?'span':''}>{title}
      <input name={key} type={type} required={key!=='dietaryTags'} list={key==='category'?'food-categories':undefined}
        min={['price','saleAvailable','donationAvailable'].includes(key)?0:undefined}
        step={key==='price'?'0.01':undefined}/>
    </label>)}</div></fieldset>)}
    <fieldset hidden={step!==2}>
    <datalist id="food-categories">{categories.map(c=><option key={c._id} value={c.name}/>)}</datalist>
    <details><summary>Optional impact estimates</summary>
      <label>Estimated meals per unit<input type="number" min="0" step="any" name="mealsPerUnit"/></label>
      <label>Estimated kg CO₂ avoided per unit<input type="number" min="0" step="any" name="co2KgPerUnit"/></label>
      <label>Source and calculation method<input name="estimateBasis" maxLength="500"/></label>
    </details>
    <label><span><input type="checkbox" required style={{width:'auto'}}/> I confirm this food is safe to collect within the stated pickup window.</span></label>
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <div className="spread">
      <button type="button" className="subtle" disabled={busy} onClick={()=>step?setStep(step-1):close()}><ArrowLeft/>{step?'Back':'Cancel'}</button>
      <button disabled={busy}>{step===2?'Publish listing':'Continue'}<ArrowRight/></button>
    </div>
  </form></Modal>;
}
function Reservation({item,sale,submit,busy,error,close}){
  const [quantity,setQuantity]=useState(1);
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
  const max=sale?item.saleAvailable:item.donationAvailable;
  const start=Math.ceil(Math.max(Date.now(),Date.parse(item.pickupStart))/60000)*60000;
  const end=Date.parse(item.pickupEnd)-1;
  function change(n){setQuantity(n);setRequestId(crypto.randomUUID());}
  return <Modal title={sale?'Reserve food':'Claim donation'} close={close} busy={busy}>
    <div className="row"><div className="thumb"><FoodPhoto item={item}/></div><div>
      <strong>{item.title}</strong><span className="meta"><Store/>{item.business?.displayName}</span></div></div>
    <p>{item.description}</p>
    {!!item.dietaryTags.length&&<div className="row">{item.dietaryTags.map((t,i)=><span className="badge" key={i}>{t}</span>)}</div>}
    <div className="pickup-info"><Place item={item}/><span className="meta"><Clock3/>{when(item.pickupStart,item.pickupEnd)}</span>
      <small>{sale&&<>Reserve by {when(item.convertAt)}<br/></>}Expires {when(item.expiresAt)}</small></div>
    <details><summary>Recent reviews</summary>{item.business?.recentReviews?.length?item.business.recentReviews.map(r=>
      <p key={r._id}><Star size={14}/> {r.rating}/5 · {r.comment}</p>):<p>No reviews yet.</p>}</details>
    <form onChange={()=>setRequestId(crypto.randomUUID())} onSubmit={e=>{
      e.preventDefault();
      const data=Object.fromEntries(new FormData(e.currentTarget));
      if(!sale)data.scheduledPickupAt=new Date(data.scheduledPickupAt).toISOString();
      submit('listings/'+item._id+'/reserve',{...data,quantity:Number(quantity),requestId});
    }}>
      <div className="spread"><label htmlFor="qty">Quantity <small>{max} left · {sale?money(item.salePriceMinor):'Free'} / {item.unit}</small></label>
        <div className="stepper"><button className="icon" aria-label="Decrease" type="button" disabled={quantity<=1} onClick={()=>change(+quantity-1)}><Minus/></button>
          <input id="qty" type="number" value={quantity} onChange={e=>change(e.target.value)} min="1" max={max} required/>
          <button className="icon" aria-label="Increase" type="button" disabled={quantity>=max} onClick={()=>change(+quantity+1)}><Plus/></button>
        </div>
      </div>
      {sale?<label>Simulated payment<select name="paymentStatus"><option value="paid">Pay now (simulated)</option><option value="unpaid">Unpaid</option></select></label>:
        <label>Scheduled pickup<input name="scheduledPickupAt" type="datetime-local" min={localInput(start)} max={localInput(end)} defaultValue={localInput(Math.min(start+300000,end))} required/></label>}
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy}>{sale?'Confirm reservation · '+money(item.salePriceMinor*Number(quantity)):'Claim donation'}<Check/></button>
      <small className="center">Photos are illustrative. Check the description for contents.</small>
    </form>
  </Modal>;
}
function Inventory({items,select}){
  const open=item=>item.publicationStatus==='published'&&!item.hidden&&Date.parse(item.pickupEnd)>Date.now();
  const active=items.filter(open);
  const metrics=[[Package,'Active batches',active.length],[ShoppingBag,'Units for sale',active.reduce((n,i)=>n+i.saleAvailable,0)],[HandHeart,'Units for donation',active.reduce((n,i)=>n+i.donationAvailable,0)]];
  return <>
    <div className="metrics">{metrics.map(([Icon,label,n])=><article key={label}><span className="symbol"><Icon/></span><div><small>{label}</small><h2>{n}</h2></div></article>)}</div>
    {!items.length?<Empty icon={Package} title="No listings yet"><p>Publish a batch to offer surplus food.</p></Empty>:
    <section className="inventory">
      <div className="stock-row table-label"><span>Food</span><span>For sale</span><span>Donations</span><span>Pickup window</span><span>Manage</span></div>
      {items.map(i=><div key={i._id} className="stock-row">
        <div className="row"><div className="thumb"><FoodPhoto item={i}/></div><div><strong>{i.title}</strong><small>{money(i.salePriceMinor)} / {i.unit}</small></div></div>
        <span><small>For sale</small>{i.saleAvailable}</span><span><small>Donations</small>{i.donationAvailable}</span>
        <div>{when(i.pickupStart,i.pickupEnd)}<small>{i.pickupAddress}</small></div>
        <button className="soft" onClick={()=>select(i)}>{i.hidden?'Hidden':!open(i)?'Closed':'Details'}<ArrowRight/></button>
      </div>)}
    </section>}
  </>;
}
function Allocation({item,close,error,busy,submit}){
  const sale=!!item.saleAvailable, donate=!!(item.donationAvailable&&item.salePriceMinor);
  const [to,setTo]=useState(sale?'donation':'sale');
  return <Modal title={item.title} close={close} busy={busy}>
    <p>{item.description} · {item.category}</p>
    <Place item={item}/><span className="meta"><Clock3/>{when(item.pickupStart,item.pickupEnd)}</span>
    <p>{item.saleAvailable} for sale · {item.donationAvailable} for donation</p>
    <small>Sale cutoff {when(item.convertAt)}<br/>Expires {when(item.expiresAt)}</small>
    {(sale||donate)&&Date.parse(item.convertAt)>Date.now()&&<form onSubmit={e=>{
      e.preventDefault();
      submit('listings/'+item._id+'/allocation',{to,quantity:Number(e.target.elements.quantity.value)});
    }}>
      <label>Move available units to<select value={to} onChange={e=>setTo(e.target.value)}>
        {sale&&<option value="donation">Donation</option>}{donate&&<option value="sale">Sale</option>}
      </select></label>
      <label>Quantity<input type="number" name="quantity" min="1" max={to==='donation'?item.saleAvailable:item.donationAvailable} defaultValue="1" required/></label>
      {error&&<p role="alert">{error}</p>}<button disabled={busy}><ArrowRightLeft/>Move stock</button>
    </form>}
  </Modal>;
}

function History({records,business,sale,submit,busy,api,role,select}){
  const [codes,setCodes]=useState({});
  if(!records.length)return <Empty icon={CalendarDays} title={business?'No pending pickups':'No pickups yet'}>
    <a className="button soft" href="#listings">{business?'My listings':sale?'Find food':'Available donations'}<ArrowRight/></a></Empty>;
  return <div className="history">{records.map(r=>{
    const item=business?r.listing:r.listingId;
    const active=r.pickupStatus==='reserved';
    return <article key={r._id||r.id}>
      <div className="spread">
        <div className="row"><div className="thumb"><FoodPhoto item={item}/></div><div>
          <h2>{item.title}</h2><p>{business&&r.name+' · '}{r.quantity} × {item.unit}{r.paymentStatus&&' · '+money(r.quantity*r.unitPriceMinor)+' · '+r.paymentStatus+' (simulated)'}</p>
        </div></div>
        <span className="badge">{business?(r.kind==='order'?'Buyer':'NGO'):r.pickupStatus==='noShow'?'Missed':r.pickupStatus}</span>
      </div>
      <div className="pickup-info">
        {item.pickupAddress&&<Place item={item}/>}
        <span className="meta"><Clock3/>{when(item.pickupStart,item.pickupEnd)}</span>
        {(r.scheduledPickupAt||r.kind==='claim')&&<span className="meta"><CalendarDays/>Scheduled for {when(r.scheduledPickupAt||r.scheduled)}</span>}
      </div>
      {business?<form className="inline-form" onSubmit={e=>{e.preventDefault();submit('pickups/'+r.kind+'/'+r.id,Object.fromEntries(new FormData(e.currentTarget)));}}>
        {r.kind==='order'&&<label>Buyer pickup code<input name="code" minLength="12" maxLength="12" required/></label>}
        <button disabled={busy}>{r.kind==='claim'?'Confirm NGO collection':'Verify buyer pickup'}</button></form>:<>
        {active&&Date.parse(item.pickupEnd)>Date.now()&&<>
          {codes[r._id]&&<div className="pickup-code"><small>Show this code at pickup</small><strong>{codes[r._id]}</strong></div>}
          <div className="row">{sale&&<button disabled={busy} onClick={()=>submit('reservations/'+r._id+'/code',{},result=>setCodes(prev=>({...prev,[r._id]:result.code})))}>
            {codes[r._id]?'Replace pickup code':'Get pickup code'}</button>}
          {Date.parse(item.pickupStart)>Date.now()&&<button className="danger" disabled={busy} onClick={()=>select(r)}>Cancel reservation</button>}</div>
        </>}
        <Feedback api={api} role={role} record={r}/>
      </>}
    </article>;
  })}</div>;
}
export default function Stock({api,role,revision,tab,title,userId}){
  const business=role==='business',sale=role==='consumer',list=tab==='listings';
  const [items,setItems]=useState([]),[selected,select]=useState(null),[query,setQuery]=useState('');
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[loadError,setLoadError]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[version,setVersion]=useState(0);
  const reload=()=>setVersion(v=>v+1);
  const close=()=>{select(null);setError('');};
  useEffect(()=>{
    let active=true;
    setLoading(true);setLoadError('');
    api(list?'stock/listings?'+query:business?'stock/pickups':'stock/reservations')
      .then(rows=>{if(active)setItems(rows);})
      .catch(e=>{if(active)setLoadError(e.message);})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[query,revision,version,list,business,api]);
  useEffect(()=>{
    const interval=setInterval(()=>{if(!document.hidden&&!selected)reload();},60000);
    return ()=>clearInterval(interval);
  },[selected]);
  async function submit(path,body,done){
    setBusy(true);setMessage('');setError('');
    try{
      const result=await api('stock/'+path,body);
      done?.(result);close();
      setMessage(path.startsWith('pickups/')?'Pickup recorded.':path.endsWith('/code')?'Pickup code ready.':path.endsWith('/cancel')?'Reservation cancelled.':path.endsWith('/reserve')?(sale?'Reservation confirmed.':'Donation claimed.'):'Listing saved.');
      reload();
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const props={busy,error,close,submit,item:selected};
  return <>
    <div className="page-title spread"><div><h1>{title}</h1>
      {list&&!business&&<p>{sale?'Discover surplus food from local businesses.':'Find surplus food to collect for your community.'}</p>}</div>
      {business&&list&&<button onClick={()=>select('new')}><Plus/>Publish a batch</button>}
    </div>
    {message&&<Toast message={message} clear={()=>setMessage('')}/>}
    {loadError&&<p role="alert">{loadError} <button className="subtle" onClick={reload}>Retry</button></p>}
    {error&&!selected&&<p role="alert">{error}</p>}
    {list&&!business?<Discovery {...{items,query,setQuery,sale,select,userId,loading}}/>:
      loading&&!items.length?<Loading/>:list?<Inventory {...{items,select}}/>:
        <History {...{business,sale,role,api,submit,busy,select}} records={items}/>}
    {selected&&(!list?<Modal title="Cancel reservation?" close={close} busy={busy}><p>This releases your reserved food for someone else to collect.</p>
        {error&&<p role="alert">{error}</p>}<div className="spread"><button className="soft" onClick={close}>Keep reservation</button>
        <button className="danger" disabled={busy} onClick={()=>submit('reservations/'+selected._id+'/cancel',{})}>Cancel reservation</button></div></Modal>:
      selected==='new'?<Publish {...props} api={api}/>:business?<Allocation {...props}/>:<Reservation {...props} sale={sale}/>)}
  </>;
}
