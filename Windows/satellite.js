'use strict';

const earth = new Image();
earth.src = earthSource;
const earthReady = earth.decode();
earthReady.catch(() => {}); // Report a broken asset when the user starts rendering.

const earthCredit = 'NASA Earth Observatory / Blue Marble';
const gsiCredit = '地理院タイルを加工して作成';
const gsiLandsatCredit = 'Landsat8画像（GSI,TSIC,GEO Grid/AIST）, Landsat8画像（courtesy of the U.S. Geological Survey）, 海底地形（GEBCO）';
const gsiCreditUrl = 'https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto';
const eoxCredits = [
  'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH',
  '(Contains modified Copernicus Sentinel data 2016)'
];
const radians = Math.PI/180;
const tilePixels = 256;
const detailLevels = [4,6,8,10,12,13,14];
const maxTileRequests = 8;
// Each tier covers 6×6 tiles around the destination so it can fill the whole
// frame before it appears (a smaller patch showed up as a visible square).
const patchTiles = 6;
const patchFade = .35; // tiles of soft edge around each tier
const imagery = {
  japan: {
    url:(z,x,y) => 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/'+z+'/'+x+'/'+y+'.jpg',
    sources:zoom => zoom<14 ? [gsiCredit,gsiCreditUrl,gsiLandsatCredit] : [gsiCredit,gsiCreditUrl],
    blankSea:true // the aerial photos return black tiles over parts of the sea
  },
  world: {
    url:(z,x,y) => 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/GoogleMapsCompatible/'+z+'/'+y+'/'+x+'.jpg',
    sources:() => [...eoxCredits,'Cropped and blended · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/']
  }
};

function tilePosition(lat,lon,zoom) {
  const count = 2**zoom;
  return {
    x:(lon+180)/360*count,
    y:(1-Math.asinh(Math.tan(lat*radians))/Math.PI)*count/2
  };
}

function isJapanDestination(place) {
  if (place.countryCode) return place.countryCode === 'JP';
  const {lat,lon} = place;
  return (lat>=24 && lat<31 && lon>=123 && lon<=132)
    || (lat>=31 && lat<36 && lon>=129 && lon<=142)
    || (lat>=36 && lat<=46 && lon>=135 && lon<=146);
}

function aerialTile(provider,z,x,y,signal) {
  const count = 2**z;
  if (y < 0 || y >= count) return Promise.resolve(null);
  const wrapped = (x+count)%count;
  return fetch(provider.url(z,wrapped,y),{signal})
    .then(response => response.ok ? response.blob() : null)
    .then(async blob => {
      if (!blob) return null;
      const image = new Image();
      const url = URL.createObjectURL(blob);
      try {
        image.src = url;
        await image.decode();
        return provider.blankSea && blankTile(image) ? null : {image,x,y};
      } finally {
        URL.revokeObjectURL(url);
      }
    }).catch(() => null);
}

// Tiles without imagery (filled with black, e.g. open sea in the aerial
// photos) are treated as missing and filled from the coarser tier instead.
let tileProbe;
function blankTile(image) {
  tileProbe ??= document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  tileProbe.canvas.width = tileProbe.canvas.height = 16;
  tileProbe.drawImage(image,0,0,16,16);
  const data = tileProbe.getImageData(0,0,16,16).data;
  let dark = 0;
  for (let i=0;i<data.length;i+=4) if (data[i]+data[i+1]+data[i+2]<14) dark++;
  return dark/(data.length/4)>.2;
}

function aerialLayer(place,zoom) {
  const center = tilePosition(place.lat,place.lon,zoom);
  const half = patchTiles/2;
  const originX = Math.round(center.x)-half, originY = Math.round(center.y)-half;
  return {zoom,center,centerX:Math.floor(center.x),centerY:Math.floor(center.y),originX,originY,tiles:[]};
}

async function loadAerialTiles(place,inJapan,signal) {
  // Use a continuous global mosaic for the wide shots and local aerial photos
  // for the Japanese close-up, where the national imagery is more detailed.
  const levels = inJapan ? [...detailLevels,15] : detailLevels;
  const layers = levels.map(zoom => ({
    ...aerialLayer(place,zoom),
    provider:inJapan && zoom>=12 ? imagery.japan : imagery.world
  }));
  // Nearest tiles first, for every tier, so a slow connection still yields
  // complete centers and the outer ring fills in when time allows.
  const tasks = layers.flatMap(layer => {
    const list = [];
    for (let dy=0;dy<patchTiles;dy++) for (let dx=0;dx<patchTiles;dx++) {
      const x = layer.originX+dx, y = layer.originY+dy;
      list.push({layer,x,y,distance:Math.hypot(x+.5-layer.center.x,y+.5-layer.center.y)});
    }
    return list;
  }).sort((a,b) => a.distance-b.distance || a.layer.zoom-b.layer.zoom);
  let next = 0, tried = 0, loaded = 0;
  async function worker() {
    while (next < tasks.length && !signal.aborted) {
      const {layer,x,y} = tasks[next++];
      const tile = await aerialTile(layer.provider,layer.zoom,x,y,signal);
      tried++;
      if (tile) { layer.tiles.push(tile); loaded++; }
      // Offline or blocked: give up instead of waiting on every request.
      else if (tried >= 2*maxTileRequests && !loaded) next = tasks.length;
    }
  }
  await Promise.all(Array.from({length:maxTileRequests},worker));

  const usable = [];
  let coarser, colorGain;
  for (const layer of layers) {
    const hasCenter = layer.tiles.some(tile => tile.x === layer.centerX && tile.y === layer.centerY);
    // A missing tier should not cause a jump straight to an isolated close-up.
    if (!hasCenter || layer.tiles.length < 9) break;
    const patch = composeAerialPatch(layer,coarser,colorGain);
    if (coarser && coarser.provider !== layer.provider) colorGain = patch.gain;
    if (coarser) coarser.canvas.width = coarser.canvas.height = 0;
    coarser = {...layer,canvas:patch.canvas};
    layer.tiles.length = 0;
    usable.push(projectAerialLayer(place,layer,patch.canvas,layer.provider.sources(layer.zoom)));
  }
  if (coarser) coarser.canvas.width = coarser.canvas.height = 0;
  return usable;
}

// Lay the tiles of one tier on top of the previous (coarser) tier, so a
// missing tile shows the same place at lower detail instead of a hole.
// When the imagery provider changes, match the overall color of the new
// photos to the previous tier so the hand-over does not change the tone.
function composeAerialPatch(layer,coarser,inheritedGain) {
  const size = patchTiles*tilePixels;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d',{willReadFrequently:true});
  let base;
  if (coarser) {
    const scale = 2**(layer.zoom-coarser.zoom);
    context.imageSmoothingQuality = 'high';
    context.drawImage(coarser.canvas,(coarser.originX*scale-layer.originX)*tilePixels,
      (coarser.originY*scale-layer.originY)*tilePixels,size*scale,size*scale);
    base = context.getImageData(0,0,size,size);
  }
  for (const tile of layer.tiles) {
    context.drawImage(tile.image,(tile.x-layer.originX)*tilePixels,(tile.y-layer.originY)*tilePixels,tilePixels,tilePixels);
  }
  let gain = inheritedGain;
  if (base && coarser.provider !== layer.provider) {
    // Compare only where this tier has its own photos.
    const own = context.getImageData(0,0,size,size).data, old = base.data;
    const totals = [0,0,0,0,0,0];
    for (const tile of layer.tiles) {
      const left = (tile.x-layer.originX)*tilePixels, top = (tile.y-layer.originY)*tilePixels;
      for (let y=top;y<top+tilePixels;y+=4) for (let x=left;x<left+tilePixels;x+=4) {
        const i = (y*size+x)*4;
        for (let k=0;k<3;k++) { totals[k] += own[i+k]; totals[k+3] += old[i+k]; }
      }
    }
    gain = [0,1,2].map(k => Math.min(1.35,Math.max(.75,(totals[k+3]+1)/(totals[k]+1))));
  }
  if (gain) {
    const image = context.getImageData(0,0,size,size), data = image.data;
    // Pixels filled from the coarser tier already have the matched color.
    const mask = new Uint8Array(patchTiles*patchTiles);
    for (const tile of layer.tiles) mask[(tile.y-layer.originY)*patchTiles+tile.x-layer.originX] = 1;
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      if (!mask[(y/tilePixels|0)*patchTiles+(x/tilePixels|0)]) continue;
      const i = (y*size+x)*4;
      data[i] *= gain[0]; data[i+1] *= gain[1]; data[i+2] *= gain[2];
    }
    context.putImageData(image,0,0);
  }
  return {canvas,gain};
}

let lastAerial;
async function prepareSatellite(place) {
  await earthReady;
  if (Math.abs(place.lat) > 84) return [];
  const inJapan = isJapanDestination(place);
  const key = place.lat+','+place.lon+','+inJapan;
  if (lastAerial?.key === key) return lastAerial.promise;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  const promise = loadAerialTiles(place,inJapan,controller.signal)
    .finally(() => clearTimeout(timer));
  lastAerial = {key,promise};
  try {
    const layers = await promise;
    if (lastAerial?.promise === promise && !layers.length) lastAerial = undefined;
    return layers;
  } catch (error) {
    if (lastAerial?.promise === promise) lastAerial = undefined;
    throw error;
  }
}

function earthProjection(place,globe = false) {
  const centerLat = place.lat*radians;
  const sinLat = Math.sin(centerLat), cosLat = Math.cos(centerLat);
  return (source,size,range,sampleCoordinates) => {
    const {data:pixels,width,height} = source;
    const view = document.createElement('canvas');
    view.width = view.height = size;
    const context = view.getContext('2d');
    const buffer = context.createImageData(size,size);
    const result = buffer.data;
    const step = 2*range/size;
    const location = [0,0];
    for (let y=0; y<size; y++) {
      const north = range-(y+.5)*step;
      for (let x=0; x<size; x++) {
        const east = (x+.5)*step-range;
        const z2 = 1-east*east-north*north;
        if (z2 <= 0) continue;
        const z = Math.sqrt(z2);
        const lat = Math.asin(Math.max(-1,Math.min(1,north*cosLat+z*sinLat)));
        const deltaLon = Math.atan2(east,z*cosLat-north*sinLat);
        sampleCoordinates(lat,deltaLon,location);
        const [sx,sy] = location;
        if (sx<0 || sx>=width || sy<0 || sy>=height) continue;
        const sourceX = Math.floor(sx), sourceY = Math.floor(sy);
        const index = (sourceY*width+sourceX)*4;
        const nextX = sourceX+1 < width ? index+4 : index;
        const nextRow = sourceY+1 < height ? width*4 : 0;
        const dx = sx-sourceX, dy = sy-sourceY;
        const offset = (y*size+x)*4;
        const light = .40+.60*Math.max(0,.94*z-.36*east+.24*north);
        const haze = (1-z)**2;
        for (let k=0;k<4;k++) {
          const top = pixels[index+k]*(1-dx)+pixels[nextX+k]*dx;
          const bottom = pixels[index+nextRow+k]*(1-dx)+pixels[nextX+nextRow+k]*dx;
          const value = top*(1-dy)+bottom*dy;
          const atmosphere = k===0 ? 3 : k===1 ? 12 : 28;
          result[offset+k] = k===3 ? value : globe ? value*light+atmosphere*(.4+haze) : value*.98+3;
        }
      }
    }
    context.putImageData(buffer,0,0);
    return view;
  };
}

function projectAerialLayer(place,layer,patch,credits) {
  const size = patch.width;
  const source = document.createElement('canvas');
  source.width = source.height = size;
  const context = source.getContext('2d',{willReadFrequently:true});
  context.drawImage(patch,0,0);
  // Fade only the perimeter of the patch so overlapping levels meet without a hard edge.
  context.globalCompositeOperation = 'destination-in';
  const edge = patchFade/patchTiles;
  for (const [x,y] of [[size,0],[0,size]]) {
    const mask = context.createLinearGradient(0,0,x,y);
    mask.addColorStop(0,'transparent');
    mask.addColorStop(edge,'black');
    mask.addColorStop(1-edge,'black');
    mask.addColorStop(1,'transparent');
    context.fillStyle = mask;
    context.fillRect(0,0,size,size);
  }
  const count = 2**layer.zoom;
  const tileScale = 2*Math.PI*Math.cos(place.lat*radians)/count;
  // Distance (in tiles) from the destination to the nearest solid edge of the patch.
  const reach = Math.min(layer.center.x-layer.originX,layer.originX+patchTiles-layer.center.x,
    layer.center.y-layer.originY,layer.originY+patchTiles-layer.center.y)-patchFade;
  const extent = Math.max(layer.center.x-layer.originX,layer.originX+patchTiles-layer.center.x,
    layer.center.y-layer.originY,layer.originY+patchTiles-layer.center.y);
  const range = extent*tileScale*1.02;
  const resolution = Math.min(2048,Math.ceil(2*extent*tilePixels*.9));
  const image = earthProjection(place)(context.getImageData(0,0,size,size),resolution,range,(lat,deltaLon,out) => {
    const x = layer.center.x+deltaLon/(2*Math.PI)*count;
    const y = (1-Math.asinh(Math.tan(lat))/Math.PI)*count/2;
    out[0] = (x-layer.originX)*tilePixels;
    out[1] = (y-layer.originY)*tilePixels;
  });
  source.width = source.height = 0;
  return {image,range,tileScale,reach,zoom:layer.zoom,credits};
}

let lastGlobe;
function projectedGlobe(place,range) {
  const key = place.lat+','+place.lon+','+range;
  if (lastGlobe?.key === key) return lastGlobe.image;
  const map = document.createElement('canvas');
  map.width = earth.naturalWidth;
  map.height = earth.naturalHeight;
  const context = map.getContext('2d',{willReadFrequently:true});
  context.drawImage(earth,0,0);
  const source = context.getImageData(0,0,map.width,map.height);
  const image = earthProjection(place,true)(source,1920,range,(lat,deltaLon,out) => {
    out[0] = ((place.lon/360+deltaLon/(2*Math.PI)+1.5)%1)*source.width;
    out[1] = Math.min(source.height-1,(.5-lat/Math.PI)*source.height);
  });
  map.width = map.height = 1;
  lastGlobe = {key,image};
  return image;
}

function drawProjectedImage(ctx,image,w,h,diameter) {
  // Crop to the visible extent before scaling rather than drawing an enormous
  // off-screen rectangle at the end of a long zoom.
  const visibleWidth = Math.min(w,diameter);
  const visibleHeight = Math.min(h,diameter);
  const sourceScale = image.width/diameter;
  const sourceWidth = visibleWidth*sourceScale;
  const sourceHeight = visibleHeight*sourceScale;
  ctx.drawImage(image,(image.width-sourceWidth)/2,(image.height-sourceHeight)/2,
    sourceWidth,sourceHeight,(w-visibleWidth)/2,(h-visibleHeight)/2,visibleWidth,visibleHeight);
}

function createSpaceBackdrop(w,h) {
  const sky = document.createElement('canvas');
  sky.width = w;
  sky.height = h;
  const ctx = sky.getContext('2d');
  const shade = ctx.createLinearGradient(0,0,w,h);
  shade.addColorStop(0,'#020308');
  shade.addColorStop(.48,'#070d1b');
  shade.addColorStop(1,'#14233e');
  ctx.fillStyle = shade;
  ctx.fillRect(0,0,w,h);
  let seed = 27;
  const next = () => {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
  const unit = Math.min(w,h);
  const bandY = x => .055+.21*x+.025*Math.sin(x*7);
  for (let i=0;i<58;i++) {
    const x = next();
    const y = bandY(x)+(next()+next()-1)*.095;
    const radius = unit*(.028+.075*next());
    const dust = ctx.createRadialGradient(x*w,y*h,0,x*w,y*h,radius);
    dust.addColorStop(0,i%3 ? 'rgba(118,145,194,.052)' : 'rgba(177,147,132,.05)');
    dust.addColorStop(1,'rgba(84,108,151,0)');
    ctx.fillStyle = dust;
    ctx.fillRect(x*w-radius,y*h-radius,2*radius,2*radius);
  }
  for (let i=0;i<2600;i++) {
    const x = next();
    const y = i<1750 ? bandY(x)+(next()+next()+next()-1.5)*.10 : next();
    const bright = next();
    const radius = unit*(.00017+bright**7*.0014);
    ctx.fillStyle = 'rgba(206,223,250,'+(.12+bright**3*.65)+')';
    ctx.beginPath();
    ctx.arc(x*w,y*h,radius,0,2*Math.PI);
    ctx.fill();
    if (bright>.993) {
      const halo = ctx.createRadialGradient(x*w,y*h,0,x*w,y*h,radius*5);
      halo.addColorStop(0,'rgba(159,207,255,.42)');
      halo.addColorStop(1,'rgba(108,170,235,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(x*w-5*radius,y*h-5*radius,10*radius,10*radius);
    }
  }
  return sky;
}

function satelliteRenderer(place,layers,showCredits = true) {
  const domestic = isJapanDestination(place);
  const globeRange = domestic ? .74 : 1;
  const globe = projectedGlobe(place,globeRange);
  const finest = layers.at(-1);
  const cosLat = Math.cos(place.lat*radians);
  // Preserve the previous close-up when the extra detail is available.
  const intendedZoom = finest ? Math.min(finest.zoom,14)-1+Math.log2(.81/cosLat) : 2.3;
  // Cap magnification when the finest loaded tiles would be stretched too far.
  const detailZoom = finest ? Math.log2(2*.64/(.81*finest.tileScale)) : intendedZoom;
  const endZoom = Math.min(intendedZoom,detailZoom);
  const clamp01 = n => Math.max(0,Math.min(1,n));

  // Express the initial frame center in the same projection as the pin and tiles.
  const latitude = place.lat*radians;
  const center = 36.3*radians;
  const longitudeDelta = (137.7-place.lon)*radians;
  const centerEast = Math.cos(center)*Math.sin(longitudeDelta);
  const centerNorth = Math.cos(latitude)*Math.sin(center)-Math.sin(latitude)*Math.cos(center)*Math.cos(longitudeDelta);
  let sky;
  return (ctx,w,h,f) => {
    const unit = Math.min(w,h);
    // The imagery layers share the destination as their origin, so the
    // camera can bank and settle without sliding the pin over the ground.
    const approach = f*f*(3-2*f);
    const openingScale = h>w ? 1.25 : .96;
    const openingZoom = domestic ? Math.log2((h>w ? 4.8 : 5.2)/.81) : 0;
    const targetZoom = Math.max(openingZoom+(finest ? .85 : .55),endZoom);
    const diameter = unit*(domestic ? .81 : .81+(openingScale-.81)*(1-approach))
      *2**(openingZoom+(targetZoom-openingZoom)*approach);
    const bank = domestic ? .045+.075*approach : -.09+.21*approach;
    const tilt = 1-.17*approach;
    const openingDiameter = unit*.81*2**openingZoom;
    const offsetX = (centerEast*Math.cos(.045)+centerNorth*Math.sin(.045))*openingDiameter/2;
    const offsetY = (centerEast*Math.sin(.045)-centerNorth*Math.cos(.045))*openingDiameter/2;
    const x = domestic ? w/2-offsetX*(1-approach) : w*(.52-.02*approach);
    const y = domestic ? h/2-offsetY*(1-approach) : h*(.60-.10*approach);
    if (!sky || sky.width!==w || sky.height!==h) sky = createSpaceBackdrop(w,h);
    ctx.drawImage(sky,0,0);

    const credits = [earthCredit];
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(x,y);
    ctx.rotate(bank);
    ctx.scale(1,tilt);
    const radius = diameter/2;
    if (diameter < Math.max(w,h)*2) {
      const halo = ctx.createRadialGradient(0,0,radius*.995,0,0,radius*1.032);
      halo.addColorStop(0,'rgba(140,190,240,0)');
      halo.addColorStop(.29,'rgba(179,216,249,.64)');
      halo.addColorStop(1,'rgba(140,190,240,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0,0,radius*1.032,0,2*Math.PI);
      ctx.fill();
    }

    // The enlarged crop leaves room for the rotated edges in both formats.
    const viewWidth = w*1.9, viewHeight = h*1.9;
    ctx.translate(-viewWidth/2,-viewHeight/2);
    // How far the frame reaches from the pin, measured on the (banked, tilted) map.
    let frameReach = 0;
    for (const [cx,cy] of [[0,0],[w,0],[0,h],[w,h]]) {
      const dx = cx-x, dy = cy-y;
      const along = dx*Math.cos(bank)+dy*Math.sin(bank);
      const across = (-dx*Math.sin(bank)+dy*Math.cos(bank))/tilt;
      frameReach = Math.max(frameReach,Math.hypot(along,across));
    }
    // Bring a finer tier in only once it fills the whole frame, then fade it
    // in over the zoom, so its outline never shows.
    const blends = layers.map(layer => clamp01((diameter*layer.tileScale/2*layer.reach/frameReach-1.02)/.45));
    // Tiers (and the globe) under a fully opaque tier are hidden; skip drawing them.
    const opaque = blends.findLastIndex(blend => blend>=1);
    if (opaque<0) drawProjectedImage(ctx,globe,viewWidth,viewHeight,diameter*globeRange);
    for (const [index,layer] of layers.entries()) {
      const blend = blends[index];
      if (!blend || index<opaque) continue;
      const fade = blend*blend*(3-2*blend);
      ctx.save();
      ctx.globalAlpha = fade;
      drawProjectedImage(ctx,layer.image,viewWidth,viewHeight,layer.range*diameter);
      ctx.restore();
      if (showCredits) for (const credit of layer.credits) if (!credits.includes(credit)) credits.push(credit);
    }
    ctx.restore();

    const pinOpacity = .88+.12*clamp01(f/.16);
    if (pinOpacity) {
      ctx.save();
      ctx.globalAlpha = pinOpacity;
      drawDestinationPin(ctx,x,y,unit*(.018 + .007*f));
      ctx.restore();
    }
    if (!showCredits) return;
    drawImageryCredits(ctx,w,h,credits);
  };
}

function drawImageryCredits(ctx,w,h,credits) {
  const unit = Math.min(w,h);
  const size = Math.round(unit*.013);
  const inset = unit*.027;
  const width = w-inset*2;
  ctx.save();
  ctx.font = size+'px system-ui,sans-serif';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(255,255,255,.94)';
  ctx.shadowColor = '#000';
  ctx.shadowBlur = 4;
  const lines = credits.flatMap(credit => {
    const rows = [];
    let line = '';
    for (const word of credit.split(' ')) {
      const candidate = line ? line+' '+word : word;
      if (line && ctx.measureText(candidate).width>width) {
        rows.push(line);
        line = word;
      } else line = candidate;
    }
    if (line) rows.push(line);
    return rows;
  });
  lines.forEach((line,index) => ctx.fillText(line,inset,
    h-inset-(lines.length-1-index)*size*1.25));
  ctx.restore();
}

function drawDestinationPin(ctx,x,y,r) {
  ctx.save();
  ctx.translate(x,y);
  ctx.fillStyle = '#ef4136';
  ctx.strokeStyle = '#9c211d';
  ctx.lineWidth = r*.085;
  ctx.shadowColor = 'rgba(13,6,12,.38)';
  ctx.shadowBlur = r*.19;
  ctx.beginPath();
  ctx.moveTo(0,0);
  ctx.bezierCurveTo(-r*.25,-r*.43,-r,-r*1.04,-r,-r*1.62);
  ctx.bezierCurveTo(-r,-r*2.94,r,-r*2.94,r,-r*1.62);
  ctx.bezierCurveTo(r,-r*1.04,r*.25,-r*.43,0,0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#a81916';
  ctx.beginPath();
  ctx.arc(0,-r*1.82,r*.36,0,2*Math.PI);
  ctx.fill();
  ctx.restore();
}
