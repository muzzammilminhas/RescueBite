import React, {useEffect, useId, useRef, useState} from 'react';
import {X, Leaf, CircleCheck, MapPin, LocateFixed, LoaderCircle} from 'lucide-react';

export const money = (minor,currency='PKR') => currency+' '+(minor/100).toLocaleString('en-US',{maximumFractionDigits:2});
export function when(value,end){
  const date=new Date(value), today=new Date(), tomorrow=new Date();
  tomorrow.setDate(today.getDate()+1);
  const same=d=>date.toDateString()===d.toDateString();
  const day=same(today)?'Today':same(tomorrow)?'Tomorrow':date.toLocaleDateString('en-US',{month:'short',day:'numeric',...(today.getFullYear()===date.getFullYear()?{}:{year:'numeric'})});
  const time=d=>d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
  return day+', '+time(date)+(end?' – '+(same(new Date(end))?time(new Date(end)):when(end)):'');
}
export function localInput(ms){
  const d=new Date(ms);
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
export function Brand({href}){
  return <a className="brand" href={href}><img width="40" height="40" src="/mark.svg" alt=""/>Rescue<span>Bite</span></a>;
}

export function FoodPhoto({item}){
  const name=(item.title+' '+(item.category||'')).toLowerCase();
  const kind=/bread|bakery|cake|croissant|pastry|buns/.test(name)?'bread':
    /fruit|berry|berries|orange|apple/.test(name)?'fruit':
    /sandwich|wrap|off-campus|panini|focaccia/.test(name)?'sandwich':
    /lunch|meal|bowl|salad|dinner/.test(name)?'meal':'market';
  return <span className={'food-photo '+kind} role="img" aria-label="Illustrative food photo"/>;
}
export function Modal({title,close,children,wide=false,busy=false}){
  const ref=useRef(null),id=useId();
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} aria-labelledby={id} className={wide?'wide':''}
    onCancel={e=>{e.preventDefault();if(!busy)close();}}
    onClick={e=>{if(e.target===ref.current && !busy)close();}}>
    <div className="dialog-body"><div className="spread dialog-head"><h2 id={id}>{title}</h2>
      <button className="icon" type="button" aria-label="Close" disabled={busy} onClick={close}><X/></button></div>
      {children}</div>
  </dialog>;
}
export function Empty({icon:Icon=Leaf,title,children}){
  return <section className="empty"><span className="symbol"><Icon/></span><h2>{title}</h2>{children}</section>;
}
export function Loading(){
  return <div className="loading" role="status"><LoaderCircle className="spin"/> Loading…</div>;
}
export function Toast({message,clear}){
  useEffect(()=>{const t=setTimeout(clear,4500);return ()=>clearTimeout(t);},[message]);
  return <div role="status" className="toast"><CircleCheck/>{message}<button className="icon" onClick={clear} aria-label="Dismiss"><X/></button></div>;
}
export function Coordinates({lat='lat',lon='lon',initial}){
  const [values,setValues]=useState(initial||['','']),[notice,setNotice]=useState('');
  function locate(){
    const fail=()=>setNotice('Location unavailable. Enter the coordinates below.');
    if(!navigator.geolocation)return fail();
    setNotice('Finding your location…');
    navigator.geolocation.getCurrentPosition(({coords})=>{
      setValues([coords.latitude.toFixed(6),coords.longitude.toFixed(6)]);setNotice('');
    },fail,{timeout:12000});
  }
  return <>
    <button type="button" className="soft" onClick={locate}><LocateFixed/>Use my location</button>
    {notice && <small role="status">{notice}</small>}
    <div className="columns">{[lat,lon].map((name,i)=><label key={name}>{i?'Longitude':'Latitude'}
      <input type="number" required name={name} step="any" min={i?-180:-90} max={i?180:90}
        value={values[i]} onChange={e=>setValues(values.map((v,j)=>i===j?e.target.value:v))}/>
    </label>)}</div></>;
}
export function Place({item}){
  return <span className="meta"><MapPin/>{item.pickupAddress}{item.distanceMeters!=null?' · '+(item.distanceMeters/1000).toFixed(1)+' km':''}</span>;
}
