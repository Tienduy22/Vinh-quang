// Geodesic accuracy polygon: radius in metres, coordinates in GeoJSON order.
export function accuracyRing(lat, lon, radius) {
    if (![lat, lon, radius].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lon)>180 || radius<=0) return [];
    const rad=Math.PI/180, phi=lat*rad, lambda=lon*rad, d=Math.min(radius, Math.PI*6371008.8)/6371008.8;
    const ring=Array.from({length:64},(_,i)=>{
        const bearing=i*2*Math.PI/64;
        const p=Math.asin(Math.max(-1,Math.min(1,Math.sin(phi)*Math.cos(d)+Math.cos(phi)*Math.sin(d)*Math.cos(bearing))));
        const l=lambda+Math.atan2(Math.sin(bearing)*Math.sin(d)*Math.cos(phi),Math.cos(d)-Math.sin(phi)*Math.sin(p));
        return [l/rad,p/rad];
    });
    ring.push([...ring[0]]);return ring;
}
