'use strict';
// 旅シネマ Plus のテンプレート(試作)。日本国内の旅を対象にする。
// ・ルート地図: 出発地から旅先まで、航空写真の地図の上に線が伸び、飛行機が進んでいく。最後に旅先へ寄る。
// ・トラベルリキャップ: タイトルの画のあと、素材を速いテンポでつなぎ、「DAY 1」と日付を重ねる。最後に地名。
// 地図は地球儀と同じ国土地理院の写真タイル(satellite.js の imagery.japan / aerialTile)を使い、出典を画面に出す。
const tabiTemplates = (() => {
  const ROUTE_SECONDS = 5;
  const RECAP_INTRO = 1.4;
  const RECAP_SECONDS = 0.4;
  const ease = t => t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
  const clamp01 = t => Math.max(0,Math.min(1,t));
  const phase = (p,a,b) => clamp01((p-a)/(b-a));

  // ---------- ルート地図 ----------
  // 2点が画面の中ほどに収まる縮尺を選び、その範囲の写真タイルを1枚の画像にまとめる
  async function prepareRoute(origin,dest,w,h) {
    const unit = Math.min(w,h);
    let zoom = 12;
    for (; zoom>5; zoom--) {
      const a = tilePosition(origin.lat,origin.lon,zoom), b = tilePosition(dest.lat,dest.lon,zoom);
      const dx = Math.abs(a.x-b.x)*tilePixels, dy = Math.abs(a.y-b.y)*tilePixels;
      if (dx<=w*.78 && dy<=h*.55 && Math.hypot(dx,dy)<=unit*1.15) break;
    }
    const a = tilePosition(origin.lat,origin.lon,zoom), b = tilePosition(dest.lat,dest.lon,zoom);
    const center = {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    // 最後に旅先へ約2.4倍寄るので、その分も含めて画面より広めに読み込む
    const halfX = w/2/tilePixels+1, halfY = h/2/tilePixels+1;
    const x0 = Math.floor(center.x-halfX), x1 = Math.ceil(center.x+halfX);
    const y0 = Math.floor(center.y-halfY), y1 = Math.ceil(center.y+halfY);
    const map = document.createElement('canvas');
    map.width = (x1-x0)*tilePixels;
    map.height = (y1-y0)*tilePixels;
    const ctx = map.getContext('2d');
    ctx.fillStyle = '#0d2a45'; // 海の色(タイルが届かない場所)
    ctx.fillRect(0,0,map.width,map.height);
    // 下地: 同梱の地球画像(正距円筒)を、地図と同じメルカトル図法に直して敷く。写真タイルのない海などはこれが見える
    try {
      await earthReady;
      const n = 2**zoom, ew = earth.naturalWidth, eh = earth.naturalHeight;
      const lonW = x0/n*360-180, lonE = x1/n*360-180;
      const sx = (lonW+180)/360*ew, sw = (lonE-lonW)/360*ew;
      for (let row=0; row<map.height; row+=4) {
        const lat = Math.atan(Math.sinh(Math.PI*(1-2*(y0+row/tilePixels)/n)))/radians;
        const lat2 = Math.atan(Math.sinh(Math.PI*(1-2*(y0+(row+4)/tilePixels)/n)))/radians;
        const sy = (90-lat)/180*eh, sh = Math.max(.5,(lat-lat2)/180*eh);
        ctx.drawImage(earth,sx,sy,sw,sh,0,row,map.width,4);
      }
    } catch {}
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),15000);
    const jobs = [];
    for (let y=y0;y<y1;y++) for (let x=x0;x<x1;x++) jobs.push([x,y]);
    let loaded = 0;
    try {
      for (let i=0;i<jobs.length;i+=8) {
        const tiles = await Promise.all(jobs.slice(i,i+8).map(([x,y]) => aerialTile(imagery.japan,zoom,x,y,controller.signal)));
        for (const tile of tiles) {
          if (!tile) continue;
          ctx.drawImage(tile.image,(tile.x-x0)*tilePixels,(tile.y-y0)*tilePixels,tilePixels,tilePixels);
          loaded++;
        }
      }
    } finally { clearTimeout(timer); }
    // 寄ったときに粗くならないよう、旅先のまわりだけ2段細かい写真を重ねる
    const fine = zoom+2, fc = tilePosition(dest.lat,dest.lon,fine);
    const fineJobs = [];
    for (let y=Math.floor(fc.y)-3;y<=Math.floor(fc.y)+3;y++) for (let x=Math.floor(fc.x)-2;x<=Math.floor(fc.x)+2;x++) fineJobs.push([x,y]);
    const fineTiles = (await Promise.all(fineJobs.map(([x,y]) => aerialTile(imagery.japan,fine,x,y)))).filter(Boolean);
    for (const tile of fineTiles) {
      const s = tilePixels/4;
      ctx.drawImage(tile.image,(tile.x/4-x0)*tilePixels,(tile.y/4-y0)*tilePixels,s,s);
    }
    const toMap = p => ({x:(p.x-x0)*tilePixels,y:(p.y-y0)*tilePixels});
    const credits = [gsiCredit].concat(zoom<14 ? ['Landsat8画像（GSI,TSIC,GEO Grid/AIST）'] : []);
    return {map,zoom,from:toMap(a),to:toMap(b),center:toMap(center),origin,dest,loaded,total:jobs.length,credits};
  }

  function plane(ctx,x,y,angle,size) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = size*.3;
    ctx.beginPath(); // 機首が右を向いた飛行機のシルエット
    ctx.moveTo(size*.62,0);
    ctx.quadraticCurveTo(size*.5,-size*.08,size*.2,-size*.08);
    ctx.lineTo(-size*.1,-size*.55); ctx.lineTo(-size*.24,-size*.55); ctx.lineTo(-size*.08,-size*.08);
    ctx.lineTo(-size*.42,-size*.08); ctx.lineTo(-size*.54,-size*.28); ctx.lineTo(-size*.62,-size*.28); ctx.lineTo(-size*.54,0);
    ctx.lineTo(-size*.62,size*.28); ctx.lineTo(-size*.54,size*.28); ctx.lineTo(-size*.42,size*.08);
    ctx.lineTo(-size*.08,size*.08); ctx.lineTo(-size*.24,size*.55); ctx.lineTo(-size*.1,size*.55); ctx.lineTo(size*.2,size*.08);
    ctx.quadraticCurveTo(size*.5,size*.08,size*.62,0);
    ctx.fill();
    ctx.restore();
  }
  function label(ctx,text,x,y,unit,align) {
    if (!text) return;
    ctx.save();
    ctx.font = '600 '+unit*.034+'px "Hiragino Sans","Yu Gothic",sans-serif';
    const pad = unit*.016, tw = ctx.measureText(text).width;
    const bw = tw+pad*2, bh = unit*.056;
    let bx = align==='left' ? x+unit*.02 : x-bw/2;
    bx = Math.max(unit*.02,Math.min(bx,ctx.canvas.width-bw-unit*.02));
    const by = y-bh-unit*.03;
    ctx.fillStyle = 'rgba(18,13,34,.78)';
    ctx.beginPath(); ctx.roundRect(bx,by,bw,bh,bh/2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
    ctx.fillText(text,bx+pad,by+bh/2);
    ctx.restore();
  }
  function routePainter(route) {
    const {map,from,to} = route;
    // 2点の間を、少しふくらんだ弧で結ぶ
    const mid = {x:(from.x+to.x)/2,y:(from.y+to.y)/2};
    const len = Math.hypot(to.x-from.x,to.y-from.y);
    const ctrl = {x:mid.x-(to.y-from.y)*.22,y:mid.y+(to.x-from.x)*.22-len*.08};
    const at = t => ({x:(1-t)*(1-t)*from.x+2*(1-t)*t*ctrl.x+t*t*to.x,y:(1-t)*(1-t)*from.y+2*(1-t)*t*ctrl.y+t*t*to.y});
    return (ctx,w,h,p) => {
      const unit = Math.min(w,h);
      const fly = ease(phase(p,.14,.74));
      const zoomIn = ease(phase(p,.72,1));
      const scale = 1+1.4*zoomIn;
      const cx = route.center.x+(to.x-route.center.x)*zoomIn, cy = route.center.y+(to.y-route.center.y)*zoomIn;
      const toScreen = q => ({x:(q.x-cx)*scale+w/2,y:(q.y-cy)*scale+h/2});
      ctx.save();
      ctx.fillStyle = '#0d2a45';
      ctx.fillRect(0,0,w,h);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(map,w/2-cx*scale,h/2-cy*scale,map.width*scale,map.height*scale);
      // 少し暗くして線と文字を見やすくする
      ctx.fillStyle = 'rgba(10,8,30,.22)';
      ctx.fillRect(0,0,w,h);
      // 経路(破線の下地と、伸びていく実線)
      const steps = 80;
      const path = (t1) => {
        ctx.beginPath();
        for (let i=0;i<=steps;i++) {
          const q = toScreen(at(t1*i/steps));
          i ? ctx.lineTo(q.x,q.y) : ctx.moveTo(q.x,q.y);
        }
      };
      ctx.lineCap = 'round';
      ctx.setLineDash([unit*.012,unit*.012]);
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.lineWidth = unit*.004;
      path(1); ctx.stroke();
      ctx.setLineDash([]);
      if (fly>0) {
        ctx.shadowColor = 'rgba(255,90,168,.9)';
        ctx.shadowBlur = unit*.02;
        ctx.strokeStyle = '#ff7ab8';
        ctx.lineWidth = unit*.008;
        path(fly); ctx.stroke();
        ctx.shadowBlur = 0;
      }
      const a = toScreen(from), b = toScreen(to);
      // 出発地の点
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(a.x,a.y,unit*.011,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#8a4bff';
      ctx.beginPath(); ctx.arc(a.x,a.y,unit*.006,0,Math.PI*2); ctx.fill();
      ctx.globalAlpha = clamp01(p/.08)*(1-zoomIn);
      label(ctx,'出発　'+route.origin.name,a.x,a.y,unit,'center');
      ctx.globalAlpha = 1;
      // 飛行機
      if (fly>0 && fly<1) {
        const t = fly, q = toScreen(at(t)), q2 = toScreen(at(Math.min(1,t+.01)));
        plane(ctx,q.x,q.y,Math.atan2(q2.y-q.y,q2.x-q.x),unit*.07);
      }
      // 到着: ピンと地名
      if (fly>=1) {
        const drop = ease(phase(p,.74,.82));
        drawDestinationPin(ctx,b.x,b.y-(1-drop)*unit*.05,unit*.03);
        ctx.globalAlpha = phase(p,.78,.86);
        label(ctx,route.dest.name,b.x,b.y-unit*.09,unit,'center');
        ctx.globalAlpha = 1;
      }
      // 出典
      ctx.font = unit*.018+'px sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = unit*.004;
      ctx.textBaseline = 'bottom';
      route.credits.forEach((c,i) => ctx.fillText(c,unit*.03,h-unit*.025-(route.credits.length-1-i)*unit*.026,w-unit*.06));
      ctx.restore();
    };
  }

  // ---------- トラベルリキャップ ----------
  const dayLabel = (date,first) => {
    if (!date) return '';
    const day = Math.floor((date-first)/864e5)+1;
    const d = new Date(date);
    return 'DAY '+day+'　'+d.getFullYear()+'.'+String(d.getMonth()+1).padStart(2,'0')+'.'+String(d.getDate()).padStart(2,'0');
  };
  async function prepareRecap(assetsList,dest) {
    const dates = assetsList.map(asset => asset.date).filter(Boolean);
    const first = dates.length ? (() => { const d = new Date(Math.min(...dates)); d.setHours(0,0,0,0); return +d; })() : 0;
    const images = (await Promise.all(assetsList.slice(0,4).map(async asset => {
      if (!asset.thumbnail) return null;
      const image = new Image(); image.src = asset.thumbnail;
      try { await image.decode(); return image; } catch { return null; }
    }))).filter(Boolean);
    const fmt = d => { const x = new Date(d); return x.getFullYear()+'.'+String(x.getMonth()+1).padStart(2,'0')+'.'+String(x.getDate()).padStart(2,'0'); };
    const range = dates.length ? (Math.min(...dates)===Math.max(...dates) || fmt(Math.min(...dates))===fmt(Math.max(...dates)) ? fmt(Math.min(...dates)) : fmt(Math.min(...dates))+' – '+fmt(Math.max(...dates))) : '';
    return {first,images,range,name:dest.name,labels:assetsList.map(asset => dayLabel(asset.date,first))};
  }
  function recapIntro(recap) {
    return (ctx,w,h,p) => {
      const unit = Math.min(w,h);
      ctx.save();
      ctx.fillStyle = '#120d22'; ctx.fillRect(0,0,w,h);
      // 最初の数枚を、少しずつずらして重ねたコラージュ
      recap.images.forEach((image,i) => {
        const t = ease(phase(p,i*.08,.35+i*.08));
        const n = recap.images.length;
        const cw = Math.min(w*.52,h*.36*image.width/image.height), ch = cw*image.height/image.width;
        ctx.save();
        ctx.globalAlpha = t;
        ctx.translate(w/2+(i-(n-1)/2)*w*.07,h*.38+(i-(n-1)/2)*h*.025);
        ctx.rotate((i-(n-1)/2)*.07);
        ctx.fillStyle = '#fff';
        ctx.fillRect(-cw/2-unit*.012,-ch/2-unit*.012,cw+unit*.024,ch+unit*.06);
        ctx.drawImage(image,-cw/2,-ch/2,cw,ch);
        ctx.restore();
      });
      ctx.fillStyle = 'rgba(18,13,34,.35)'; ctx.fillRect(0,0,w,h);
      const t = ease(phase(p,.25,.7));
      ctx.globalAlpha = t;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = unit*.02;
      ctx.fillStyle = '#fff';
      ctx.font = '700 '+unit*.03+'px Georgia,"Times New Roman",serif';
      ctx.letterSpacing = unit*.012+'px';
      ctx.fillText('TRAVEL RECAP',w/2,h*.74);
      ctx.letterSpacing = '0px';
      ctx.font = '600 '+unit*.085+'px '+serif;
      ctx.fillText(recap.name,w/2,h*.81,w*.9);
      if (recap.range) {
        ctx.font = unit*.03+'px Georgia,serif';
        ctx.fillText(recap.range,w/2,h*.87);
      }
      ctx.restore();
    };
  }
  function recapOverlay(ctx,w,h,recap,index,isLast,lastProgress) {
    const unit = Math.min(w,h);
    const text = recap.labels[index];
    ctx.save();
    if (text) {
      ctx.font = '700 '+unit*.036+'px "Hiragino Sans","Yu Gothic",sans-serif';
      const pad = unit*.018, tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(18,13,34,.62)';
      ctx.beginPath(); ctx.roundRect(unit*.045,unit*.06,tw+pad*2,unit*.064,unit*.032); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
      ctx.fillText(text,unit*.045+pad,unit*.06+unit*.032);
    }
    // 1枚ごとに進む細いバー(テンポ感を出す)
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(0,h-unit*.008,w*(index+1)/recap.labels.length,unit*.008);
    ctx.restore();
  }
  return {ROUTE_SECONDS,RECAP_INTRO,RECAP_SECONDS,prepareRoute,routePainter,prepareRecap,recapIntro,recapOverlay};
})();
