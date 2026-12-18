import React,{useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {Search,SlidersHorizontal,Map as MapIcon,LayoutGrid,Heart,Clock3,MapPin,Store,ArrowRight,X,Leaf,Utensils,Croissant,Apple,Salad} from 'lucide-react';
import {Coordinates,Modal,Empty,FoodPhoto,money,when,Place} from './ui.jsx';

function PickupMap({items,query,select}){
  const container=useRef(null);
  useEffect(()=>{
    const map=L.map(container.current,{scrollWheelZoom:false});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    const positions=[], groups=new Map();
    const params=new URLSearchParams(query);
    if(params.has('lat')){
      const center=[Number(params.get('lat')),Number(params.get('lon'))];
      positions.push(center);
      L.circleMarker(center,{radius:6,color:'#245795'}).bindTooltip('Search location').addTo(map);
    }
    for(const item of items){
      const [lon,lat]=item.pickupLocation.coordinates;
      const key=lat+','+lon;
      if(!groups.has(key)){
        const popup=document.createElement('div');
        groups.set(key,popup);
        positions.push([lat,lon]);
        L.circleMarker([lat,lon],{radius:10,color:'#08784e',fillOpacity:.85}).bindPopup(popup).addTo(map);
      }
      const link=document.createElement('button');
      link.className='subtle';
      link.textContent=item.title+' · '+item.pickupAddress;
      link.onclick=()=>select(item);
      groups.get(key).appendChild(link);
    }
    if(positions.length) map.fitBounds(positions,{maxZoom:15,padding:[24,24]});
    else map.setView([0,0],2);
    return ()=>map.remove();
  },[items,query,select]);
  return <div ref={container} aria-label="Map of matching pickup locations" className="map"/>;
}

function Filters({query,apply,close,items}){
  const params=new URLSearchParams(query);
  const [near,setNear]=useState(params.has('lat'));
  return <Modal title="Filter listings" close={close}><form onSubmit={e=>{
    e.preventDefault();
    const next=new URLSearchParams();
    for(const [key,value] of new FormData(e.currentTarget))if(value.trim())next.set(key,value.trim());
    apply(next.toString());
  }}>
    <label>Category<input name="category" placeholder="Bakery" defaultValue={params.get('category')||''} list="categories"/></label>
    <datalist id="categories">{[...new Set(items.map(i=>i.category))].map(c=><option key={c}>{c}</option>)}</datalist>
    <label>Dietary tag<input name="dietary" placeholder="Vegetarian" defaultValue={params.get('dietary')||''} list="diets"/></label>
    <datalist id="diets">{[...new Set(items.flatMap(i=>i.dietaryTags))].map(c=><option key={c}>{c}</option>)}</datalist>
    <label className="check"><input type="checkbox" checked={near} onChange={e=>setNear(e.target.checked)}/>Search around a location</label>
    {near&&<><Coordinates initial={[params.get('lat')||'',params.get('lon')||'']}/><label>Radius (km)<input name="km" type="number" min=".1" max="500" step=".1" defaultValue={params.get('km')||10} required/></label></>}
    <div className="spread"><button type="button" className="subtle" onClick={()=>apply('')}>Clear filters</button><button>Find listings<ArrowRight/></button></div>
  </form></Modal>;
}
function FoodCard({item,sale,select,saved,toggle}){
  const count=sale?item.saleAvailable:item.donationAvailable;
  return <article className="food-card">
    <div className="photo-wrap"><FoodPhoto item={item}/>
      <span className="stock-label"><i className={count<=3?'low':''}/>{count} left</span>
      <button className="favorite icon" aria-pressed={saved} aria-label={(saved?'Unsave ':'Save ')+item.title} onClick={toggle}><Heart fill={saved?'currentColor':'none'}/></button>
    </div>
    <div className="card-copy">
      <span className="meta merchant"><Store/>{item.business?.displayName}</span>
      <h2>{item.title}</h2>
      <Place item={item}/><span className="meta"><Clock3/>{when(item.pickupStart,item.pickupEnd)}</span>
      <div className="card-bottom spread"><div><strong>{sale?money(item.salePriceMinor):'Free'}</strong> <small>/ {item.unit}</small></div>
        <button onClick={()=>select(item)}>{sale?'Reserve':'Claim'}<ArrowRight/></button></div>
    </div>
  </article>;
}
export default function Discovery({items,query,setQuery,sale,select,userId,loading}){
  const [search,setSearch]=useState(''), [category,setCategory]=useState(''), [map,setMap]=useState(false);
  const [filters,setFilters]=useState(false),[onlySaved,setOnlySaved]=useState(false);
  const key='rb-saved-'+userId;
  const [saved,setSaved]=useState(()=>{try{return JSON.parse(localStorage.getItem(key))||[];}catch{return [];}});
  const toggle=id=>{
    const next=saved.includes(id)?saved.filter(s=>s!==id):[...saved,id];
    setSaved(next);try{localStorage.setItem(key,JSON.stringify(next));}catch{}
  };
  const categories=[...new Set(items.map(i=>i.category))];
  const matches=React.useMemo(()=>items.filter(i=>(!onlySaved||saved.includes(i._id))&&(!category||i.category===category)&&
    [i.title,i.description,i.category,i.pickupAddress,i.business?.displayName,...i.dietaryTags].join(' ').toLowerCase().includes(search.trim().toLowerCase())),[items,onlySaved,saved,category,search]);
  const clear=()=>{setCategory('');setQuery('');setSearch('');setOnlySaved(false);};
  const filtered=!!(search||query||category||onlySaved);
  return <>
    <div className="toolbar">
      <div className="input-wrap"><Search/><input type="search" aria-label="Search listings" placeholder="Search food, shops or pickup spots" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      <button className="outline" aria-pressed={!!query} onClick={()=>setFilters(true)}><SlidersHorizontal/>Filters</button>
      <button className="outline" aria-pressed={map} onClick={()=>setMap(!map)}>{map?<><LayoutGrid/>Grid</>:<><MapIcon/>Map</>}</button>
    </div>
    <div className="chips">
      <button aria-pressed={!category&&!onlySaved} onClick={()=>{setCategory('');setOnlySaved(false);}}><LayoutGrid/>All food</button>
      {categories.map(c=>{
        const Icon=/bake/i.test(c)?Croissant:/fruit/i.test(c)?Apple:/veg/i.test(c)?Salad:Utensils;
        return <button key={c} aria-pressed={category===c} onClick={()=>setCategory(category===c?'':c)}><Icon/>{c}</button>;
      })}
      <button aria-pressed={onlySaved} onClick={()=>setOnlySaved(!onlySaved)}><Heart/>Saved</button>
      {filtered&&<button className="subtle" onClick={clear}><X/>Clear all</button>}
    </div>
    {filters&&<Filters {...{query,items}} close={()=>setFilters(false)} apply={next=>{setCategory('');setQuery(next);setFilters(false);}}/>}
    {loading&&!items.length?<div className="cards" role="status" aria-label="Loading listings"><div className="skeleton"/><div className="skeleton"/><div className="skeleton"/></div>:
      !matches.length?<Empty icon={filtered?Search:Leaf} title={filtered?'No matches found':'No food available right now'}>
        {filtered?<button className="soft" onClick={clear}>Clear all filters</button>:<a className="button soft" href="#alerts"><MapPin/>Set up nearby alerts</a>}</Empty>:
      <div className={map?'with-map':''}>
        {map&&<PickupMap items={matches} query={query} select={select}/>}
        <div className="cards">{matches.map(item=><FoodCard key={item._id} {...{item,sale,select}} saved={saved.includes(item._id)} toggle={()=>toggle(item._id)}/>)}</div>
      </div>}
  </>;
}
