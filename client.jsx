import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {Brand,Empty,Modal,Loading} from './ui.jsx';
import {ArrowRight, Bell, ChartNoAxesCombined, Check, ChevronDown, ClipboardList, Compass, Eye, EyeOff, GraduationCap, HandHeart, Leaf, LockKeyhole, LogOut, Mail, MessageSquareWarning, PackageCheck, RefreshCw, ShieldCheck, ShoppingBag, Star, Store, UserRound, Menu, X} from 'lucide-react';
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

const icons={listings:Compass,history:ShoppingBag,alerts:Bell,reviews:Star,impact:ChartNoAxesCombined,
  verification:ShieldCheck,approvals:PackageCheck,moderation:ClipboardList,disputes:MessageSquareWarning};

function Header({me,links,tab,signOut,busy,refresh,revision}){
  const [menu,setMenu]=useState(''),[count,setCount]=useState(0);
  const name=me.organization?.displayName || me.user.name;
  const role=me.user.role;
  useEffect(()=>{
    const close=e=>{if(e.key==='Escape'||e.type==='pointerdown'&&!e.target.closest('.nav-actions,.links'))setMenu('');};
    document.addEventListener('keydown',close);
    document.addEventListener('pointerdown',close);
    return ()=>{document.removeEventListener('keydown',close);document.removeEventListener('pointerdown',close);};
  },[]);
  useEffect(()=>{
    let active=true;
    const update=()=>api('community/alerts').then(rows=>{if(active)setCount(rows.filter(r=>!r.readAt).length);}).catch(()=>{});
    update();
    const stream=new EventSource('/api/community/live');
    stream.onmessage=()=>{update();window.dispatchEvent(new Event('community-update'));};
    window.addEventListener('alerts-read',update);
    return ()=>{active=false;stream.close();window.removeEventListener('alerts-read',update);};
  },[revision]);
  const toggle=key=>setMenu(m=>m===key?'':key);
  return <header className="site-header"><div className="shell topbar">
    <Brand href={'#'+links[0][0]}/>
    <nav className={'links '+(menu==='links'?'open':'')} aria-label="Workspace">
      {links.filter(([id])=>id!=='alerts').map(([id,label])=>{
        const Icon=role==='business'&&id==='listings'?Store:icons[id];
        return <a key={id} href={'#'+id} aria-current={tab===id?'page':undefined} onClick={()=>setMenu('')}><Icon/>{label}</a>;
      })}
    </nav>
    <div className="nav-actions">
      <button className="icon" title="Refresh" aria-label="Refresh" onClick={refresh} disabled={busy}><RefreshCw className={busy?'spin':''}/></button>
      <a href="#alerts" className="icon bell" title="Alerts" aria-label={'Alerts, '+count+' unread'} aria-current={tab==='alerts'?'page':undefined} onClick={()=>setMenu('')}><Bell/>{!!count&&<i/>}</a>
      <button className="profile" aria-label="Account menu" aria-expanded={menu==='user'} onClick={()=>toggle('user')}>
        <span className="avatar">{name.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span><ChevronDown/></button>
      {menu==='user'&&<div className="account-popup"><strong>{name}</strong><small>{me.user.emailNormalized}</small>
        <button className="subtle" onClick={signOut} disabled={busy}><LogOut/> Sign out</button></div>}
      <button aria-label="Navigation" className="icon menu-toggle" aria-expanded={menu==='links'} onClick={()=>toggle('links')}>{menu==='links'?<X/>:<Menu/>}</button>
    </div>
  </div></header>;
}

function Poster(){
  return <section className="poster" aria-label="About RescueBite">
    <div className="stamp" aria-hidden="true">
      <svg viewBox="0 0 110 110">
        <defs><path id="ring" d="M55,55m-37,0a37,37 0 1,1 74,0a37,37 0 1,1 -74,0"/></defs>
        <text><textPath href="#ring" textLength="231">SAVE FOOD ✳ SHARE GOOD ✳ </textPath></text>
        <path d="M35 60Q55 89 75 60M46 40v9m18-9v9" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"/>
      </svg>
    </div>
    <div className="poster-copy">
      <h2>Good food.<br/><span>Second chances.</span></h2>
      <p>Save surplus food from local businesses and help feed your community.</p>
    </div>
  </section>;
}

function App(){
  const [me,setMe]=useState(null),[ready,setReady]=useState(false),[demo,setDemo]=useState(false);
  const [route,setRoute]=useState(location.hash.slice(1)),[role,setRole]=useState('consumer');
  const [email,setEmail]=useState(()=>{try{return localStorage.getItem('rb-email')||'';}catch{return '';}}),[visible,setVisible]=useState(false),[error,setError]=useState('');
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
  const [remember,setRemember]=useState(Boolean(email));
  const [help,setHelp]=useState(false);
  useEffect(()=>{
    document.title=(active?.[1] || (register?'Create account':'Sign in'))+' · RescueBite';
    window.scrollTo(0,0);
  },[tab,register,me?.user._id]);
  function authenticate(e){
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    act(async()=>{
      await api(register?'register':'login',fields);
      if(!register)try{
        if(remember)localStorage.setItem('rb-email',fields.email);
        else localStorage.removeItem('rb-email');
      }catch{}
      await refresh();location.hash='';setVisible(false);
    });
  }
  function signOut(){
    act(async()=>{await api('logout',{});setMe(null);try{setEmail(localStorage.getItem('rb-email')||'');}catch{setEmail('');}setQueue([]);setRole('consumer');setVisible(false);location.hash='login';});
  }

  const message=error && <p className="alert" role="alert">{error}</p>;
  if(!ready)return <Loading/>;
  if(connectionError)return <Empty title="Connection interrupted">{message}<button onClick={start}>Try again</button></Empty>;
  if(!me)return <main className="auth">
    <div className="login">
      <header className="spread"><Brand href="#login"/>
        {demo&&<button className="demo" onClick={()=>setHelp(true)}><GraduationCap/>Classroom demo<ChevronDown/></button>}
      </header>
      <section className={'credentials '+(register?'registration':'')}>
        <h1>{register?'Create your account':'Welcome back'}</h1>
        <p>{register?'Choose how you’d like to use RescueBite.':'Sign in to your RescueBite account.'}</p>
        {message}
        <form key={register?'register':'login'} onSubmit={authenticate}>
          {register && <>
            <div className="role-picker" role="group" aria-label="Account type">{[['consumer','Buyer',UserRound],['business','Business',Store],['ngo','NGO',HandHeart]].map(([key,label,Icon])=>
              <button key={key} title={roles[key]} type="button" aria-pressed={role===key} onClick={()=>setRole(key)}><Icon/>{label}</button>)}</div>
            <input type="hidden" name="role" value={role}/>
            <label>Your name<div className="input-wrap"><UserRound/><input name="name" autoComplete="name" placeholder="Full name" required maxLength="120"/></div></label>
            {role!=='consumer' && <label>Organization name<input name="organization" autoComplete="organization" required maxLength="160"/>
              <small>Approval is required before you can {role==='ngo'?'claim donations':'publish listings'}.</small></label>}
          </>}
          <label>Email address<div className="input-wrap"><Mail/><input type="email" name="email" placeholder="you@example.com" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></div></label>
          <div className="field"><label htmlFor="password">Password</label><div className="input-wrap"><LockKeyhole/>
            <input id="password" name="password" type={visible?'text':'password'} placeholder={register?'At least 12 characters':'Enter your password'}
              autoComplete={register?'new-password':'current-password'} minLength={register?12:1} maxLength="128" required/>
            <button type="button" className="icon" aria-label={visible?'Hide password':'Show password'} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff/>:<Eye/>}</button></div>
            {register&&<small>Use 12 to 128 characters.</small>}
          </div>
          {!register&&<label className="check"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>Remember my email</label>}
          <button className="primary-auth" disabled={busy}>{busy?'Please wait…':register?'Create account':'Sign in'}<ArrowRight/></button>
        </form>
        <div className="switch">{register?'Already have an account?':'Don’t have an account?'} <a href={register?'#login':'#register'}>{register?'Sign in':'Create an account'}</a></div>
      </section>
      <footer><Leaf/>Less waste, more good.</footer>
    </div>
    <Poster/>
    {help&&<Modal title="Classroom demo" close={()=>setHelp(false)}>
      <p>Choose a temporary account, then enter the password from the demo terminal. Data resets when the demo restarts.</p>
      {['buyer','bakery','ngo','admin'].map(alias=><button key={alias} className="soft full" onClick={()=>{setEmail(alias+'@demo.test');setRemember(false);setHelp(false);location.hash='login';}}>{alias}@demo.test <ArrowRight/></button>)}
    </Modal>}
  </main>;
  return <><Header {...{links,tab,me,busy,revision,signOut}} refresh={()=>act(refresh)}/>
    <main className="shell workspace" key={me.user._id}>
      {message}
      {!['listings','history'].includes(tab)&&<div className="page-title"><h1>{active[1]}</h1></div>}
      {tab==='verification'&&<Empty icon={ShieldCheck} title={me.organization.verificationStatus==='pending'?'Approval pending':'Verification declined'}>
        <p>{me.organization.verificationStatus==='pending'?'An administrator will review '+me.organization.displayName+'.':'Contact the administrator about your organization’s verification.'}</p>
        <button onClick={()=>act(refresh)} disabled={busy}><RefreshCw/>Check status</button></Empty>}
      {tab==='approvals'&&(queue.length?queue.map(org=><article className="spread" key={org._id}>
        <div><h2>{org.displayName}</h2><p>{org.role==='ngo'?'NGO':'Business'} · Awaiting verification</p></div>
        <div className="row">{['rejected','verified'].map(status=><button key={status} className={status==='rejected'?'danger':''} disabled={busy} onClick={()=>act(async()=>{
          await api('admin/organizations/'+org.role+'/'+org._id,{status});await refresh();
        })}>{status==='verified'?<><Check/>Approve</>:'Reject'}</button>)}</div></article>):
        <Empty icon={ShieldCheck} title="All caught up"><p>No organizations are waiting for approval.</p><a className="button soft" href="#moderation">Review content<ArrowRight/></a></Empty>)}
      {['listings','history'].includes(tab)&&<Stock key={tab} api={api} role={me.user.role} userId={me.user._id} revision={revision} tab={tab} title={active[1]}/>}
      {['alerts','impact','reviews','disputes','moderation'].includes(tab)&&<Community key={tab} {...{api,me,revision,tab}}/>}
    </main></>;
}
createRoot(document.getElementById('root')).render(<App/>);
