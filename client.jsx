import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import Stock from './stock.jsx';
import Community from './community.jsx';

async function api(path, body) {
  const options = body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {};
  const res = await fetch('/api/'+path,options);
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if(res.status===401 && !['login','register','me'].includes(path)) window.dispatchEvent(new Event('session-expired'));
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Request failed. Please try again.'),{status:res.status});
  return data;
}
const roles={consumer:'Find food',business:'List surplus food',ngo:'Claim donations for an NGO'};
function destinations({user,organization}){
  const role=user.role;
  const common=[['alerts','Alerts'],['reviews','Reviews']];
  if(role==='admin') return [['approvals','Organization reviews'],['moderation','Moderation'],['disputes','Pickup disputes'],['impact','Pickup impact'],...common];
  if(organization && organization.verificationStatus!=='verified') return [['verification','Verification'],...common];
  if(role==='business') return [['listings','My listings'],['history','Pickup queue'],['impact','Pickup impact'],...common];
  return [['listings',role==='ngo'?'Available donations':'Find food'],['history',role==='ngo'?'My claims':'My reservations'],
    ...(role==='ngo'?[['impact','Pickup impact']]:[]),...common,['disputes','My disputes']];
}
function App(){
  const [me,setMe]=useState(null),[ready,setReady]=useState(false),[demo,setDemo]=useState(false);
  const [route,setRoute]=useState(location.hash.slice(1)),[role,setRole]=useState('consumer');
  const [email,setEmail]=useState(''),[visible,setVisible]=useState(false),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),[queue,setQueue]=useState([]),[revision,setRevision]=useState(0);
  const [connectionError,setConnectionError]=useState(false);
  async function refresh(){
    const profile=await api('me');
    const pending=profile.user.role==='admin'?await api('admin/organizations'):[];
    setQueue(pending);setMe(profile);setRevision(v=>v+1);
  }
  async function start(){
    setConnectionError(false);setReady(false);setError('');
    try{await refresh();}catch(e){if(e.status!==401){setError('Could not load your account. Check the connection and try again.');setConnectionError(true);}}
    finally{setReady(true);}
  }
  useEffect(()=>{
    const change=()=>{setRoute(location.hash.slice(1));setError('');setVisible(false);};
    const expired=()=>{setMe(null);setQueue([]);setVisible(false);location.hash='login';};
    window.addEventListener('hashchange',change);
    window.addEventListener('session-expired',expired);
    start();api('mode').then(data=>setDemo(data.demo)).catch(()=>{});
    return ()=>{window.removeEventListener('hashchange',change);window.removeEventListener('session-expired',expired);};
  },[]);
  async function act(fn){
    setBusy(true);setError('');
    try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}
  }
  const register=route==='register';
  const links=me?destinations(me):[];
  const active=links.find(([id])=>id===route) || links[0];
  const tab=active?.[0];
  function authenticate(e){
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    act(async()=>{
      await api(register?'register':'login',fields);
      await refresh();location.hash='';setVisible(false);
    });
  }
  function signOut(){
    act(async()=>{await api('logout',{});setMe(null);setEmail('');setQueue([]);setRole('consumer');setVisible(false);location.hash='login';});
  }
  const message=error && <p className="alert" role="alert">{error}</p>;
  return <main><header className="topbar"><a className="brand" href={me?'#'+links[0][0]:'#login'}>Rescue<span>Bite</span></a>
    {me && <div className="account"><span>{me.organization?.displayName || me.user.name}</span><button className="secondary" onClick={signOut} disabled={busy}>Sign out</button></div>}
  </header>
  {!ready ? <p role="status">Loading your account…</p> : connectionError ? <section>{message}<button onClick={start}>Try again</button></section> :
    !me ? <div className="auth-layout"><div className="intro"><h1>Good food for your neighborhood.</h1>
      <p>Reserve surplus food from local businesses or collect donations for your NGO.</p>
      <div className="food-art" aria-hidden="true"><i/><i/><i/></div></div>
      <section className="auth-panel"><h2>{register?'Create an account':'Sign in'}</h2>
      {demo && <p className="mode-note">Classroom demo · Use the accounts and password from this run’s terminal, or create an account for this session.</p>}
      {message}<form key={register?'register':'login'} onSubmit={authenticate}>
        {register && <><label>Your name<input name="name" autoComplete="name" required maxLength="120"/></label>
        <label>What would you like to do?<select name="role" value={role} onChange={e=>setRole(e.target.value)}>
          {Object.entries(roles).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        {role!=='consumer' && <><label>Organization name<input name="organization" autoComplete="organization" required maxLength="160"/></label>
          <small>An administrator reviews your organization before you can {role==='ngo'?'claim donations':'publish listings'}.</small></>}</>}
        <label>Email<input type="email" name="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
        <label htmlFor="password">Password</label><div className="password"><input id="password" name="password" type={visible?'text':'password'}
          autoComplete={register?'new-password':'current-password'} minLength={register?12:1} maxLength="128" required/>
          <button type="button" className="secondary" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(v=>!v)}>{visible?'Hide':'Show'}</button></div>
        {register && <small>Use 12 to 128 characters.</small>}
        <button disabled={busy}>{busy?'Please wait…':register?'Create account':'Sign in'}</button>
      </form><p className="switch">{register?'Already have an account?':'New to RescueBite?'} <a href={register?'#login':'#register'}>{register?'Sign in':'Create an account'}</a></p>
      </section></div> :
    <div className="dashboard"><nav aria-label="Workspace">{links.map(([id,name])=><a key={id} href={'#'+id} aria-current={id===tab?'page':undefined}>{name}</a>)}</nav>
      <section className="workspace"><div className="page-title"><h1>{active[1]}</h1><button className="secondary" disabled={busy} onClick={()=>act(refresh)}>Refresh</button></div>
      {message}
      {tab==='verification' && <article><h2>{me.organization.verificationStatus==='pending'?'Your account is ready. Approval is pending.':'Organization verification declined'}</h2>
        <p>{me.organization.verificationStatus==='pending'?'An administrator will review '+me.organization.displayName+'. Choose Refresh to check for approval.':'Contact the administrator about your organization’s verification.'}</p></article>}
      {tab==='approvals' && (queue.length?queue.map(org=><article key={org._id}><h2>{org.displayName}</h2><p>{org.role==='ngo'?'NGO':'Business'} · Awaiting verification</p>
        {['verified','rejected'].map(status=><button key={status} disabled={busy} onClick={()=>act(async()=>{await api('admin/organizations/'+org.role+'/'+org._id,{status});await refresh();})}>{status==='verified'?'Approve':'Reject'}</button>)}</article>):<p>No organizations awaiting review.</p>)}
      {['listings','history'].includes(tab) && <Stock key={me.user._id} api={api} role={me.user.role} revision={revision} tab={tab}/>}
      {['alerts','impact','reviews','disputes','moderation'].includes(tab) && <Community key={me.user._id+tab} {...{api,me,revision,tab}}/>}
      </section></div>}
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
