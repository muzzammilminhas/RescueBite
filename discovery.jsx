import React,{useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function PickupMap({items,query}) {
  const container=useRef(null);
  useEffect(()=>{
    const map=L.map(container.current,{scrollWheelZoom:false});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    const positions=[];
    const params=new URLSearchParams(query);
    if(params.has('lat')){
      const center=[Number(params.get('lat')),Number(params.get('lon'))];
      positions.push(center);
      L.circleMarker(center,{radius:6,color:'#245795'}).bindTooltip('Search location').addTo(map);
    }
    for(const item of items){
      const [lon,lat]=item.pickupLocation.coordinates;
      positions.push([lat,lon]);
      const link=document.createElement('a');
      link.href='#listing-'+item._id;
      link.textContent=item.title+' · '+item.pickupAddress;
      L.circleMarker([lat,lon],{radius:9,color:'#185d3d',fillOpacity:.8}).bindPopup(link).addTo(map);
    }
    if(positions.length) map.fitBounds(positions,{maxZoom:15,padding:[24,24]});
    else map.setView([0,0],2);
    return ()=>map.remove();
  },[items,query]);
  return <div ref={container} aria-label="Map of matching pickup locations" style={{height:280,marginBlock:'1rem'}}/>;
}

export default function Discovery({items,query,setQuery}){
  const [lat,setLat]=useState(''),[lon,setLon]=useState(''),[notice,setNotice]=useState('');
  const [expanded,setExpanded]=useState(false);
  return <><details className="discovery" onToggle={e=>setExpanded(e.currentTarget.open)}><summary>Search filters and pickup map</summary><form onSubmit={e=>{
    e.preventDefault();
    const data=new FormData(e.currentTarget),params=new URLSearchParams();
    for(const key of ['category','dietary']) if(data.get(key).trim()) params.set(key,data.get(key).trim());
    if(lat || lon){
      if(!lat || !lon){setNotice('Enter both coordinates or use your location.');return;}
      params.set('lat',lat);params.set('lon',lon);params.set('km',data.get('km'));
    }
    setNotice('');setQuery(params.toString());
  }}>
    <label>Category<input name="category" placeholder="Bakery"/></label>
    <label>Dietary tag<input name="dietary" placeholder="Vegetarian"/></label>
    <details><summary>Search around a location</summary>
      <button type="button" onClick={()=>{
        if(!navigator.geolocation){setNotice('Enter coordinates to search nearby.');return;}
        navigator.geolocation.getCurrentPosition(p=>{setLat(String(p.coords.latitude));setLon(String(p.coords.longitude));setNotice('Location ready. Select Find listings.');},
          ()=>setNotice('Location unavailable. Enter coordinates to search nearby.'));
      }}>Use my location</button>
      <label>Latitude<input type="number" min="-90" max="90" step="any" value={lat} onChange={e=>setLat(e.target.value)}/></label>
      <label>Longitude<input type="number" min="-180" max="180" step="any" value={lon} onChange={e=>setLon(e.target.value)}/></label>
      <label>Radius (km)<input name="km" type="number" min=".1" max="500" step=".1" defaultValue="10" required/></label>
    </details>
    <button>Find listings</button>
    <button type="reset" onClick={()=>{setLat('');setLon('');setQuery('');setNotice('');}}>Clear filters</button>
    {notice && <p role="status">{notice}</p>}
  </form>{expanded && <PickupMap items={items} query={query}/>}</details></>;
}
