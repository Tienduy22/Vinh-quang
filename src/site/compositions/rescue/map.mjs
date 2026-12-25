import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { el, p, rescueIcon } from './ui.mjs';
import { accuracyRing } from './map-geometry.mjs';
const defaultCenter = [105.8542, 21.0285];
const valid = point => Number.isFinite(point.latitude) && Number.isFinite(point.longitude) && Math.abs(point.latitude)<=90 && Math.abs(point.longitude)<=180;
export function buildMap(container, { center = defaultCenter, select, onError, zoom = 12 } = {}) {
    let map;
    try {
        map = new maplibregl.Map({ container, style: 'https://tiles.openfreemap.org/styles/liberty', center, zoom, attributionControl: { compact: true } });
    } catch {
        container.replaceChildren(p('Không thể hiển thị bản đồ. Vui lòng dùng địa chỉ hoặc tọa độ thủ công.', 'rq-notice'));
        onError?.(); return null;
    }
    const markers = new Map(); let removed=false;
    const sourceId='vq-rescue-accuracy';
    let accuracyData={type:'FeatureCollection',features:[]};
    function syncAccuracy(){
        if(removed)return;
        const source=map.getSource(sourceId);
        if(source){source.setData(accuracyData);return;}
        if(!map.isStyleLoaded())return;
        map.addSource(sourceId,{type:'geojson',data:accuracyData});
        map.addLayer({id:sourceId+'-fill',type:'fill',source:sourceId,paint:{'fill-color':'#2563eb','fill-opacity':0.15}});
        map.addLayer({id:sourceId+'-line',type:'line',source:sourceId,paint:{'line-color':'#2563eb','line-opacity':0.65,'line-width':1.5}});
    }
    map.on('load',syncAccuracy);
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    let errorShown = false;
    map.on('error', () => { if (!errorShown) { errorShown = true; onError?.(); } });
    if (select) map.on('click', e => select(e.lngLat.lat, e.lngLat.lng));
    const instance = {
        setMarkers(points, fit = false) {
            if(removed)return;
            const keys = new Set();
            accuracyData={type:'FeatureCollection',features:points.filter(valid).flatMap(point=>{
                const ring=point.kind==='gps'?accuracyRing(point.latitude,point.longitude,point.accuracy):[];
                return ring.length?[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring]}}]:[];
            })};
            syncAccuracy();
            for (const point of points) {
                if (!valid(point)) continue;
                keys.add(point.id);
                const kind=point.kind==='gps'?'gps':point.vehicle?'vehicle':'pin';
                let entry=markers.get(point.id);
                if(entry && entry.kind!==kind){entry.marker.remove();markers.delete(point.id);entry=null;}
                if(!entry){
                    const node=el('button',{type:'button',class:'rq-marker','data-kind':kind,tabindex:kind==='gps'?-1:0});
                    const symbol=el('span',{class:'rq-marker-symbol','aria-hidden':'true'});
                    if(kind!=='gps')symbol.append(rescueIcon(kind==='vehicle'?'car':'pin'));
                    node.append(symbol);
                    entry={kind,point,marker:new maplibregl.Marker({element:node,anchor:kind==='pin'?'bottom':'center',draggable:!!(select&&point.draggable)}).setLngLat([point.longitude,point.latitude]).addTo(map)};
                    node.addEventListener('click',e=>{e.stopPropagation();entry.point.click?.();});
                    entry.marker.on('dragend',()=>{const pos=entry.marker.getLngLat();select?.(pos.lat,pos.lng);});
                    markers.set(point.id,entry);
                }else{entry.point=point;entry.marker.setLngLat([point.longitude,point.latitude]);entry.marker.setDraggable(!!(select&&point.draggable));}
                const node=entry.marker.getElement();
                node.setAttribute('aria-label',point.label);node.title=point.label;
                node.dataset.stale=String(!!point.stale);
                node.style.setProperty('--rq-marker-color',point.stale?'#64748b':point.color||(kind==='gps'?'#2563eb':kind==='vehicle'?'#1d4ed8':'#ad1731'));
            }
            for(const [key,entry] of markers)if(!keys.has(key)){entry.marker.remove();markers.delete(key);}
            if(fit&&points.some(valid)){
                const bounds=new maplibregl.LngLatBounds();
                for(const point of points.filter(valid))bounds.extend([point.longitude,point.latitude]);
                if(!bounds.isEmpty())map.fitBounds(bounds,{padding:50,maxZoom:15,duration:0});
            }
        },
        center(lat,lon,accuracy){
            if(removed)return;
            const ring=accuracyRing(lat,lon,accuracy);
            if(ring.length){const bounds=new maplibregl.LngLatBounds();for(const pos of ring)bounds.extend(pos);map.fitBounds(bounds,{padding:32,maxZoom:17,duration:0});}
            else map.jumpTo({center:[lon,lat],zoom:15});
        },
        resize(){if(!removed)map.resize();},
        remove(){if(!removed){removed=true;window.removeEventListener('pagehide',instance.remove);map.remove();}}
    };
    window.addEventListener('pagehide',instance.remove,{once:true});return instance;
}
