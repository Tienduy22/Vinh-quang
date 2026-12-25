import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accuracyRing} from '../../src/site/compositions/rescue/map-geometry.mjs';
test('GPS accuracy ring is closed and radius is in metres at Hanoi',()=>{
 const lat=21.0285,lon=105.8542,r=323,ring=accuracyRing(lat,lon,r);
 assert.equal(ring.length,65);assert.deepEqual(ring[0],ring.at(-1));
 const rad=Math.PI/180;
 for(const [x,y] of ring){const a=Math.sin((y-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(y*rad)*Math.sin((x-lon)*rad/2)**2;assert.ok(Math.abs(2*6371008.8*Math.asin(Math.sqrt(a))-r)<0.01);}
});
test('invalid GPS accuracy and coordinates do not create a polygon',()=>{for(const args of [[21,105,0],[21,105,-1],[21,105,NaN],[91,105,100],[21,181,100],[21,105,undefined]])assert.deepEqual(accuracyRing(...args),[]);});
