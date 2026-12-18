import React,{useEffect,useState} from 'react';

import {Bell,Check,Download,Eye,EyeOff,Leaf,MapPin,MessageSquare,Star,Trash2} from 'lucide-react';
import {Coordinates,Empty,Loading,Modal,money,when} from './ui.jsx';

function Form({onSave,button,children}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  return <form className="action-form" onSubmit={async e=>{
    e.preventDefault();const form=e.currentTarget;
    setBusy(true);setMessage('');
    try{await onSave(Object.fromEntries(new FormData(form)));form.reset();setMessage('Saved.');}
    catch(err){setMessage(err.message);}
    finally{setBusy(false);}
  }}>{children}<button disabled={busy}>{button}</button>{message && <small role="status">{message}</small>}</form>;
}
export function Feedback({api,role,record}){
  const source=(role==='ngo'?'claim':'order')+'/'+record._id;
  return <>{record.pickupStatus==='collected' && <details><summary>Review this business</summary>
    <Form button="Submit review" onSave={data=>api('community/reviews/'+source,{...data,rating:Number(data.rating)})}>
      <label>Rating<select name="rating">{[5,4,3,2,1].map(n=><option key={n}>{n}</option>)}</select></label>
      <label>Comment<input name="comment" required maxLength="500"/></label>
    </Form></details>}
    <details><summary>Report a pickup issue</summary><Form button="Open dispute" onSave={data=>api('community/disputes/'+source,data)}>
      <label>What happened?<input name="reason" required maxLength="500"/></label></Form></details></>;
}
export default function Community({api,me,revision,tab}){
  const [modal,setModal]=useState(null);
  const role=me.user.role, admin=role==='admin', verified=me.organization?.verificationStatus==='verified';
  const report=admin || verified,participant=role==='consumer' || (role==='ngo' && verified);
  const [state,setState]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0),[range,setRange]=useState('');
  const reload=()=>setVersion(v=>v+1);
  useEffect(()=>{
    window.addEventListener('community-update',reload);
    return ()=>window.removeEventListener('community-update',reload);
  },[]);
  useEffect(()=>{
    let active=true;
    async function load(){
      const get=path=>api('community/'+path);
      const [alerts,impact,reviews,disputes,categories,content,area]=await Promise.all([
        tab==='alerts'?get('alerts'):[],tab==='impact'?get('impact'+range):[],tab==='reviews'?get('reviews'):[],
        tab==='disputes'?get('disputes'):[],tab==='moderation'?get('categories'):[],
        tab==='moderation'?get('manage/content'):null,tab==='alerts' && participant?get('area'):null]);
      if(active){setState({alerts,impact,reviews,disputes,categories,content,area});setError('');}
    }
    load().catch(e=>{if(active)setError(e.message);});
    return ()=>{active=false;};
  },[version,revision,range,report,participant,admin,tab]);
  async function save(path,data){await api('community/'+path,data);if(path.startsWith('alerts/'))window.dispatchEvent(new Event('alerts-read'));setModal(null);reload();}
  if(!state)return error?<p role="alert">{error}</p>:<Loading/>;

  const close=()=>setModal(null);
  return <div className="community">
    {error&&<p role="alert">{error}</p>}
    {tab==='alerts'&&<>
      <article className="spread"><div><h2>{state.alerts.filter(a=>!a.readAt).length} unread</h2>
        {participant&&<p>{state.area?'Nearby listing alerts within '+state.area.radiusKm+' km':'Get notified when food becomes available nearby.'}</p>}</div>
        {participant&&<button className="soft" onClick={()=>setModal('area')}><MapPin/>{state.area?'Manage area':'Set alert area'}</button>}</article>
      {modal==='area'&&<Modal title="Nearby alerts" close={close}>
        <Form button="Save alert area" onSave={d=>save('area',{lat:+d.lat,lon:+d.lon,radiusKm:+d.radiusKm})}>
          <Coordinates initial={state.area?.location.coordinates.slice().reverse()}/>
          <label>Radius (km)<input name="radiusKm" type="number" step="any" min=".1" max="500" defaultValue={state.area?.radiusKm||5} required/></label>
        </Form>{state.area&&<Form button="Stop nearby alerts" onSave={()=>save('area',{clear:true})}/>}
      </Modal>}
      {!state.alerts.length&&<Empty icon={Bell} title="No alerts yet"/>}
      {state.alerts.map(a=><article className="spread" key={a._id}><div><strong>{a.message}</strong>{a.createdAt&&<small>{when(a.createdAt)}</small>}</div>
        {!a.readAt&&<Form button={<><Check/>Mark read</>} onSave={()=>save('alerts/'+a._id+'/read',{})}/>}</article>)}
    </>}
    {tab==='impact'&&report&&<>
      <article><form className="inline-form" onSubmit={e=>{
        e.preventDefault();const params=new URLSearchParams();
        for(const [k,v] of new FormData(e.currentTarget))if(v)params.set(k,new Date(v).toISOString());
        setRange('?'+params.toString());
      }}><label>From<input type="datetime-local" name="from"/></label><label>Before<input type="datetime-local" name="until"/></label>
        <button>Apply dates</button><a className="button soft" href={'/api/community/impact.csv'+range}><Download/>Pickup ledger</a></form></article>
      {!state.impact.length&&<Empty icon={Leaf} title="No verified pickups"><p>Completed pickups in this period will appear here.</p></Empty>}
      {state.impact.map(row=><article key={JSON.stringify(row._id)}>
        <div className="spread"><h2>{row._id.kind==='claim'?'Donations':'Sales'} · {row.quantity} × {row._id.unit}</h2><span className="badge">{row.pickups} verified pickups</span></div>
        <div className="metrics">
          <div><small>Recovered revenue</small><h2>{money(row.revenueMinor,row._id.currency)}</h2></div>
          {[[row.mealCoverage,row.meals,'Estimated meals',''],[row.co2Coverage,row.co2Kg,'Estimated CO₂ avoided',' kg']].map(([coverage,value,label,unit])=>
            <div key={label}><small>{label}</small><h2>{coverage?value.toLocaleString()+unit:'Unavailable'}</h2>
            <progress aria-label={label+' coverage'} value={coverage} max={row.pickups}/><small>{coverage} of {row.pickups} pickups with estimates</small></div>)}
        </div></article>)}
    </>}
    {tab==='reviews'&&(!state.reviews.length?<Empty icon={Star} title="No published reviews"/>:
      <div className="cards">{state.reviews.map(r=><article key={r._id}><div className="spread">
        <strong>{r.businessId?.displayName}</strong><span className="badge"><Star/>{r.rating}/5</span></div>
        <p>{r.comment}</p><small>{when(r.createdAt)}</small></article>)}</div>)}
    {tab==='disputes'&&(participant||admin)&&<>
      {!state.disputes.length&&<Empty icon={MessageSquare} title="No disputes filed"/>}
      {state.disputes.map(d=><article key={d._id}><div className="spread"><h2>{d.title}</h2><span className="badge">{d.status}</span></div>
        <p>{d.reason}</p>{d.resolution&&<p>Resolution · {d.resolution}</p>}
        {admin&&d.status==='open'&&<Form button="Resolve dispute" onSave={v=>save('manage/disputes/'+d._id,v)}>
          <label>Resolution<input name="resolution" required/></label></Form>}</article>)}
    </>}
    {tab==='moderation'&&admin&&<>
      {['listings','reviews'].map(group=><article key={group}>
        <h2>{group==='listings'?'Food listings':'Reviews'} ({state.content[group].length})</h2>
        {state.content[group].map(item=><div className="spread moderation-row" key={item._id}>
          <div><strong>{item.title||item.comment}</strong><small>{item.hidden?'Hidden':'Visible'}</small></div>
          <button className={item.hidden?'soft':'danger'} onClick={()=>setModal({item,kind:group==='listings'?'listing':'review'})}>
            {item.hidden?<><Eye/>Restore</>:<><EyeOff/>Hide</>}</button></div>)}</article>)}
      {modal?.item&&<Modal title={(modal.item.hidden?'Restore ':'Hide ')+modal.kind} close={close}>
        <p>{modal.item.title||modal.item.comment}</p><Form button={modal.item.hidden?'Confirm restore':'Confirm hide'} onSave={d=>save('manage/content/'+modal.kind+'/'+modal.item._id,{...d,hidden:!modal.item.hidden})}>
          <label>Moderation reason<input name="reason" maxLength="500" required/></label></Form></Modal>}
      <article><h2>Suggested food categories</h2>
        <Form button="Add category" onSave={d=>save('manage/categories',d)}><label>Name<input name="name" required/></label></Form>
        {state.categories.map(c=><Form key={c._id} button={<><Trash2/>Remove {c.name}</>} onSave={()=>save('manage/categories/'+c._id+'/remove',{})}/>)}
      </article><a className="button soft" href="/api/community/manage/audit.csv"><Download/>Download moderation and dispute audit</a>
    </>}
  </div>;
}
