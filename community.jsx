import React,{useEffect,useState} from 'react';

function Form({onSave,button,children}){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  return <form onSubmit={async e=>{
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
  const role=me.user.role, admin=role==='admin', verified=me.organization?.verificationStatus==='verified';
  const report=admin || verified,participant=role==='consumer' || (role==='ngo' && verified);
  const [state,setState]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0),[range,setRange]=useState('');
  const reload=()=>setVersion(v=>v+1);
  useEffect(()=>{
    const stream=new EventSource('/api/community/live');
    stream.onmessage=reload;
    return ()=>stream.close();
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
  async function save(path,data){await api('community/'+path,data);reload();}
  if(!state)return <p role="status">{error || 'Loading activity…'}</p>;
  return <aside>{error && <p role="alert">{error}</p>}
    {tab==='alerts' && <div><p>{state.alerts.filter(a=>!a.readAt).length} unread</p>
      {participant && <><p>{state.area?'Nearby alerts enabled within '+state.area.radiusKm+' km of '+state.area.location.coordinates.slice().reverse().join(', '):'Choose an area to receive nearby listing alerts.'}</p>
        <Form button="Save alert area" onSave={d=>save('area',{lat:+d.lat,lon:+d.lon,radiusKm:+d.radiusKm})}>
          {[['lat','Latitude',-90,90],['lon','Longitude',-180,180],['radiusKm','Radius (km)',0.1,500]].map(([key,title,min,max])=><label key={key}>{title}<input name={key} type="number" step="any" min={min} max={max} required/></label>)}
        </Form>{state.area && <Form button="Stop nearby alerts" onSave={()=>save('area',{clear:true})}/>}</>}
      {state.alerts.map(a=><article key={a._id}>{a.message}{!a.readAt && <Form button="Mark read" onSave={()=>save('alerts/'+a._id+'/read',{})}/>}</article>)}
    </div>}
    {tab==='impact' && report && <div>
      <form onSubmit={e=>{e.preventDefault();const params=new URLSearchParams();
        for(const [k,v] of new FormData(e.currentTarget))if(v)params.set(k,new Date(v).toISOString());
        setRange('?'+params.toString());}}>
        <label>From<input type="datetime-local" name="from"/></label><label>Before<input type="datetime-local" name="until"/></label><button>Apply dates</button>
      </form>
      {!state.impact.length && <p>No verified pickups in this period.</p>}
      {state.impact.map(row=><article key={JSON.stringify(row._id)}><strong>{row._id.kind==='claim'?'Donations':'Sales'} · {row.quantity} {row._id.unit}</strong>
        <p>{row.pickups} verified pickups · {(row.revenueMinor/100).toFixed(2)} {row._id.currency} recovered</p>
        <p>Estimated meals: {row.mealCoverage?row.meals.toLocaleString():'Unavailable'} ({row.mealCoverage}/{row.pickups} pickups with factors)</p>
        <p>Estimated CO₂ avoided: {row.co2Coverage?row.co2Kg.toLocaleString()+' kg':'Unavailable'} ({row.co2Coverage}/{row.pickups} pickups with factors)</p>
      </article>)}
      <a href={'/api/community/impact.csv'+range}>Download pickup ledger (CSV)</a></div>}
    {tab==='reviews' && <div>{!state.reviews.length && <p>No published reviews.</p>}
      {state.reviews.map(r=><article key={r._id}><strong>{r.businessId?.displayName} · {r.rating}/5</strong><p>{r.comment}</p></article>)}</div>}
    {tab==='disputes' && (participant || admin) && <div>
      {!state.disputes.length && <p>No disputes filed.</p>}{state.disputes.map(d=><article key={d._id}><strong>{d.title} · {d.status}</strong><p>{d.reason}</p>
        {d.resolution && <p>Resolution: {d.resolution}</p>}
        {admin && d.status==='open' && <Form button="Resolve dispute" onSave={v=>save('manage/disputes/'+d._id,v)}><label>Resolution<input name="resolution" required/></label></Form>}
      </article>)}</div>}
    {tab==='moderation' && admin && <div>
      {['listings','reviews'].map(group=>state.content[group].map(item=><article key={item._id}><p>{item.title || item.comment} · {item.hidden?'hidden':'visible'}</p>
        <Form button={item.hidden?'Restore':'Hide'} onSave={d=>save('manage/content/'+(group==='listings'?'listing':'review')+'/'+item._id,{...d,hidden:!item.hidden})}>
          <label>Moderation reason<input name="reason" required/></label></Form></article>))}
      <h3>Suggested food categories</h3><Form button="Add category" onSave={d=>save('manage/categories',d)}><label>Name<input name="name" required/></label></Form>
      {state.categories.map(c=><Form key={c._id} button={'Remove '+c.name} onSave={()=>save('manage/categories/'+c._id+'/remove',{})}/>)}
      <a href="/api/community/manage/audit.csv">Download moderation and dispute audit (CSV)</a></div>}
  </aside>;
}
