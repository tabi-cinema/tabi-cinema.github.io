'use strict';
const $ = id => document.getElementById(id);
const native = window.webkit?.messageHandlers?.tabi;
const stages = ['home', 'history', 'historyDetail', 'guide', 'plus', 'destination', 'files', 'order', 'settings', 'preview'];
const serif = '"Yu Mincho","Hiragino Mincho ProN","Noto Serif CJK JP",serif';
const titleNames = {
  '天橋立': ['amanohashidate','京都','Kyoto, Japan'],
  '地球岬': ['Cape Chikyu','北海道','Hokkaido, Japan'],
  '平野の浜': ['Hirano Beach','山梨','Yamanashi, Japan'],
  '黒川温泉': ['Kurokawa Onsen','熊本','Kumamoto, Japan'],
  '清水寺': ['Kiyomizu-dera','京都','Kyoto, Japan'],
  '父母ヶ浜': ['Chichibugahama','香川','Kagawa, Japan'],
  '高屋神社': ['Takaya Shrine','香川','Kagawa, Japan'],
  '天空の鳥居': ['Torii in the Sky','香川','Kagawa, Japan']
};
const samples = [
  ['地球岬','北海道 室蘭市',42.303,140.997,'室蘭'],
  ['天橋立','京都府 宮津市',35.568,135.191,'宮津'],
  ['平野の浜','山梨県 山中湖村',35.425,138.902,'山梨'],
  ['黒川温泉','熊本県 南小国町',33.077,131.140,'熊本'],
  ['清水寺','京都府 京都市',34.995,135.785,'京都'],
  ['父母ヶ浜','香川県 三豊市',34.196,133.672,'香川'],
  ['高屋神社','香川県 観音寺市',34.16038,133.65486,'香川'],
  ['天空の鳥居','香川県 観音寺市',34.16038,133.65486,'香川']
].map(([name,region,lat,lon,area]) => ({name,region,lat,lon,area,countryCode:'JP'}));
let destination, assets = [], previewURL, movie, shareFile, rendering = false, selecting = false;
let requestNumber = 0, placeRequest, drag, historyRequest = 0;
let historyMovie, historyURL, nativeSave, opening;
// 素材の画面で最後に外した素材。「元に戻す」で戻せるよう、次の操作までファイルを手放さない
let removed;
// 冒頭の場面(地球儀・ルート地図・リキャップのタイトル)の長さ。テンプレートごとに record() で決める
let introSeconds = 4;
let routeOrigin;
const world = new Image();
world.src = worldSource;
const loadedWorld = world.decode();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function notice(message = '') { $('notice').textContent = message; }
// 端末の「戻る」(Androidの戻るボタン・ブラウザの戻る・スワイプ)でアプリを閉じず、画面内の「戻る」と同じ動きにする。
// 履歴には見張り用の項目を1つだけ積む。ホームでは積まないので、ホームで戻るとそのままアプリを離れられる。
let backGuard = false;
function armBackGuard() {
  if (backGuard) return;
  try { history.pushState({tabiBackGuard:true},''); backGuard = true; } catch {}
}
function show(stage) {
  if (stage !== 'home') armBackGuard();
  if (stage !== 'files') commitRemoval();
  if (stage !== 'historyDetail' && historyURL) {
    const player = $('historyPlayer');
    player.pause();
    player.removeAttribute('src');
    player.removeAttribute('poster');
    player.load();
    URL.revokeObjectURL(historyURL);
    historyMovie = historyURL = undefined;
  }
  for (const id of stages) $(id).hidden = id !== stage;
  $('flowHeader').hidden = ['home','history','historyDetail','guide','plus'].includes(stage);
  $(stage).classList.remove('appear');
  void $(stage).offsetWidth;
  $(stage).classList.add('appear');
  window.scrollTo(0,0);
  notice();
}
const openingKey = 'tabi-opening';
const isOpeningImage = source => typeof source === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(source);
async function openingImages() {
  try {
    const cached = JSON.parse(localStorage.getItem(openingKey) || 'null');
    if (!cached) return [];
    if (typeof cached.id !== 'string' || !Array.isArray(cached.frames) || !await videoHistory.has(cached.id)) {
      localStorage.removeItem(openingKey);
      return [];
    }
    const sources = cached.frames.slice(0,10).filter(isOpeningImage);
    const images = await Promise.all(sources.map(async source => {
      const image = new Image();
      image.src = source;
      try {
        await image.decode();
        return image.naturalWidth ? image : null;
      } catch { return null; }
    }));
    return images.filter(Boolean);
  } catch { return []; }
}
async function launch() {
  const intro = $('intro'), scene = $('introScene'), text = $('introText');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fade = reduceMotion ? 0 : 500;
  intro.hidden = false;
  const opening = openingImages();
  const frames = reduceMotion ? [] : await Promise.race([opening,sleep(600).then(() => [])]);

  async function playScene(content,hold) {
    scene.classList.remove('visible');
    content();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    scene.classList.add('visible');
    await sleep(fade+hold);
    scene.classList.remove('visible');
    await sleep(fade);
    scene.querySelectorAll('.fly').forEach(img => img.remove());
  }
  await playScene(() => {
    // 読点で折り返す(狭い画面で「に。」だけが次の行に残らないように)
    text.replaceChildren(...['旅の景色を、','色褪せないシネマに。'].map(phrase => {
      const span = document.createElement('span');
      span.className = 'phrase';
      span.textContent = phrase;
      return span;
    }));
    frames.forEach((img,index) => {
      img.alt = '';
      img.className = 'fly';
      const angle = index * 2.399;
      img.style.setProperty('--x', Math.cos(angle)*55+'vw');
      img.style.setProperty('--y', Math.sin(angle)*55+'vh');
      img.style.setProperty('--r', (index%2 ? 13 : -13)+'deg');
      img.style.setProperty('--delay', index*160+'ms');
      scene.append(img);
    });
  },frames.length && !reduceMotion ? 2300 + (frames.length-1)*160 : reduceMotion ? 450 : 1250);
  await playScene(() => {
    const mark = new Image(84,84);
    mark.src = 'mark.svg';
    mark.alt = '';
    const name = document.createElement('h1');
    name.textContent = '旅シネマ';
    text.replaceChildren(mark,name);
  },reduceMotion ? 650 : 1700);
  intro.classList.add('dismissed');
  await sleep(fade);
  intro.hidden = true;
}
launch();
videoHistory.prune().catch(() => {});
$('createMovie').onclick = () => show('destination');
$('openGuide').onclick = () => show('guide');
$('openHistory').onclick = () => openHistory();
$('historyBack').onclick = () => show('home');
$('historyDetailBack').onclick = () => openHistory();
const historyDate = new Intl.DateTimeFormat('ja-JP',{dateStyle:'long'});
async function openHistory(message) {
  const request = ++historyRequest;
  show('history');
  const list = $('historyList'), status = $('historyStatus');
  list.replaceChildren();
  status.textContent = '読み込み中…';
  try {
    const entries = await videoHistory.list();
    if (request !== historyRequest || $('history').hidden) return;
    status.textContent = [message,entries.length ? '' : '作った動画はまだありません。'].filter(Boolean).join(' ');
    for (const entry of entries) {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'history-item';
      const image = new Image();
      image.alt = '';
      image.src = entry.thumbnail;
      const label = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = entry.name;
      const date = document.createElement('small');
      date.textContent = historyDate.format(entry.createdAt);
      label.append(name,date);
      const chevron = document.createElement('span');
      chevron.className = 'chevron';
      chevron.setAttribute('aria-hidden','true');
      chevron.textContent = '›';
      button.append(image,label,chevron);
      button.onclick = () => openHistoryMovie(entry.id);
      row.append(button);
      list.append(row);
    }
  } catch {
    if (request === historyRequest && !$('history').hidden) status.textContent = '履歴を読み込めませんでした。';
  }
}

async function openHistoryMovie(id) {
  const request = ++historyRequest;
  $('historyStatus').textContent = '読み込み中…';
  try {
    const entry = await videoHistory.get(id);
    if (request !== historyRequest || $('history').hidden) return;
    if (!entry) { await openHistory(); return; }
    historyMovie = entry;
    historyURL = URL.createObjectURL(entry.blob);
    $('historyName').textContent = entry.name;
    $('historyDate').textContent = historyDate.format(entry.createdAt);
    $('historyPlayer').poster = entry.thumbnail;
    $('historyPlayer').src = historyURL;
    $('historyShare').hidden = !shareableFile(entry.blob);
    $('historyCredit').hidden = !entry.caption;
    $('historyCredit').open = false;
    $('historyCaption').value = entry.caption;
    $('historyDetailStatus').textContent = '';
    show('historyDetail');
  } catch {
    if (request === historyRequest && !$('history').hidden) {
      $('historyStatus').textContent = '動画を読み込めませんでした。';
    }
  }
}

function shareableFile(blob) {
  if (native || !blob.type.includes('mp4') || !navigator.share || !navigator.canShare) return;
  const file = new File([blob],'TabiCinema.mp4',{type:'video/mp4'});
  if (navigator.canShare({files:[file]})) return file;
}

function downloadMovie(blob,url) {
  const link = document.createElement('a');
  link.href = url;
  link.download = 'TabiCinema.'+(blob.type.includes('mp4')?'mp4':'webm');
  link.click();
}

$('historySave').onclick = () => {
  if (!historyMovie) return;
  if (native) {
    startNativeSave(historyMovie.blob,true);
  } else {
    downloadMovie(historyMovie.blob,historyURL);
    $('historyDetailStatus').textContent = 'ダウンロードを開始しました。';
  }
};
$('historyShare').onclick = async () => {
  const entry = historyMovie;
  const file = entry && shareableFile(entry.blob);
  if (!file) return;
  try {
    await navigator.share({files:[file]});
    if (entry === historyMovie) $('historyDetailStatus').textContent = '動画を共有メニューに渡しました。';
  } catch (error) {
    if (entry === historyMovie && error.name !== 'AbortError') {
      $('historyDetailStatus').textContent = '共有できませんでした。動画の保存をお試しください。';
    }
  }
};
const deleteDialog = $('historyDeleteDialog');
const deleteConfirm = $('historyDeleteConfirm');
const deleteCancel = $('historyDeleteCancel');
deleteCancel.onclick = () => deleteDialog.close();
$('historyDelete').onclick = () => {
  if (!historyMovie || nativeSave) return;
  $('historyPlayer').pause();
  deleteDialog.showModal();
};
deleteDialog.oncancel = event => { if (deleteConfirm.disabled) event.preventDefault(); };
deleteConfirm.onclick = async () => {
  const entry = historyMovie;
  if (!entry || deleteConfirm.disabled) return;
  deleteConfirm.disabled = deleteCancel.disabled = true;
  try {
    await videoHistory.remove(entry.id);
    try {
      const cached = JSON.parse(localStorage.getItem(openingKey) || 'null');
      if (cached?.id === entry.id) localStorage.removeItem(openingKey);
    } catch {}
    deleteDialog.close();
    await openHistory('動画を履歴から削除しました。');
  } catch {
    deleteDialog.close();
    $('historyDetailStatus').textContent = '履歴から削除できませんでした。';
  } finally {
    deleteConfirm.disabled = deleteCancel.disabled = false;
  }
};
$('historyCopyCredit').onclick = () => copyCredit('historyCaption','historyDetailStatus');

function selectPlace(item) {
  destination = item;
  const sample = samples.find(entry => entry.name === item.name && Math.hypot(entry.lat-item.lat,entry.lon-item.lon)<.035);
  const name = (sample && titleNames[sample.name]?.[0]) ?? (item.english || (latinName(item.name) ? item.name : ''));
  $('englishPlace').value = name;
  $('placeName').textContent = [item.name,item.region].filter(Boolean).join('　');
  $('lat').value = item.manual ? '' : item.lat;
  $('lon').value = item.manual ? '' : item.lon;
  $('mapScale').value = item.manual ? '360' : '2';
  $('titleLeft').value = (item.area || item.name).slice(0,22)+'の絶景';
  $('place').hidden = false;
  drawPin();
}
function mapBox() {
  const canvas = $('pin'), span = +$('mapScale').value;
  const height = span === 360 ? 180 : span * canvas.height / canvas.width;
  const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
  return {
    span, height,
    west: clamp(destination.lon-span/2,-180,180-span),
    north: clamp(destination.lat+height/2,-90+height,90)
  };
}
async function drawPin() {
  await loadedWorld;
  if (!destination) return;
  const c = $('pin'), ctx = c.getContext('2d');
  const {west,north,span,height} = mapBox();
  const sx = world.naturalWidth/360, sy = world.naturalHeight/180;
  ctx.drawImage(world,(west+180)*sx,(90-north)*sy,span*sx,height*sy,0,0,c.width,c.height);
  if (!['lat','lon'].every(id => $(id).value !== '' && $(id).checkValidity())) return;
  const x = (+$('lon').value-west)*c.width/span;
  const y = (north-+$('lat').value)*c.height/height;
  drawDestinationPin(ctx,x,y,6);
}
for (const id of ['lat','lon']) $(id).oninput = drawPin;
$('mapScale').onchange = () => {
  if ($('lon').value && $('lat').value) {
    destination = {...destination,lat:+$('lat').value,lon:+$('lon').value};
  }
  drawPin();
};
// 地図をタップした位置にピンを置く。押したままなぞると、指(マウス)の位置にピンがついてくる
let pinPointer;
function placePin(event) {
  const r = $('pin').getBoundingClientRect();
  if (!destination || !r.width || !r.height) return;
  const {west,north,span,height} = mapBox();
  const x = clamp((event.clientX-r.left)/r.width,0,1), y = clamp((event.clientY-r.top)/r.height,0,1);
  $('lon').value = (west+x*span).toFixed(5);
  $('lat').value = (north-y*height).toFixed(5);
  drawPin();
}
$('pin').onpointerdown = event => {
  if (event.button !== 0 || !event.isPrimary) return;
  pinPointer = event.pointerId;
  try { $('pin').setPointerCapture(event.pointerId); } catch {}
  placePin(event);
};
$('pin').onpointermove = event => { if (event.pointerId === pinPointer) placePin(event); };
$('pin').onpointerup = $('pin').onpointercancel = $('pin').onlostpointercapture = event => {
  if (event.pointerId === pinPointer) pinPointer = undefined;
};
function showPlaces(number,query,items,offline = false) {
  if (number !== requestNumber || query !== $('query').value.trim()) return;
  const offlineMatches = samples.filter(item => {
    const [english,area,englishArea] = titleNames[item.name];
    return [item.name,item.region,english,area,englishArea].some(value =>
      value.toLowerCase().includes(query.toLowerCase()));
  });
  const matches = mergePlaces([...offlineMatches,...items]);
  const results = $('results');
  results.replaceChildren();
  for (const item of matches) {
    const button = document.createElement('button');
    button.className = 'result';
    button.textContent = [item.name,item.region].filter(Boolean).join('　');
    button.onclick = () => {
      results.querySelectorAll('.result').forEach(el => el.classList.toggle('chosen',el === button));
      selectPlace(item);
    };
    results.append(button);
  }
  if (offline || !matches.length) {
    const status = document.createElement('p');
    status.className = 'muted';
    // 通信できないときも、候補がないときも、次にできることを添える(出発地の検索と同じ考え方)
    status.textContent = offline
      ? 'オンライン検索を利用できません。'+(matches.length ? '同梱の地名から選べます。' : '通信できる場所でもう一度お試しいただくか、下の「地図で指定」から位置を決めてください。')
      : '日本語表記の候補が見つかりませんでした。別の言い方で検索するか、下の「地図で指定」から位置を決めてください。';
    results.append(status);
  }
  const manual = document.createElement('button');
  manual.className = 'result result-manual';
  manual.textContent = '「'+query+'」の位置を地図で指定';
  manual.onclick = () => {
    results.querySelectorAll('.result').forEach(el => el.classList.toggle('chosen',el === manual));
    selectPlace({name:query,region:'',lat:0,lon:0,manual:true});
    $('place').querySelector('details').open = true;
  };
  results.append(manual);
  const sources = new Set(matches.flatMap(item => [item.source,item.englishSource]).filter(Boolean));
  if (sources.size) {
    const credits = document.createElement('small');
    for (const source of sources) {
      const [label,href] = placeAttribution[source];
      if (credits.childNodes.length) credits.append(' / ');
      if (native) credits.append(label);
      else {
        const link = document.createElement('a');
        link.textContent = label;
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        credits.append(link);
      }
    }
    results.append(credits);
  }
}
$('query').addEventListener('input', () => {
  if (!placeRequest) return;
  placeRequest.abort();
  placeRequest = undefined;
  ++requestNumber;
  $('results').replaceChildren();
  if (destination) {
    destination = undefined;
    $('place').hidden = true;
  }
});
$('search').onsubmit = async event => {
  event.preventDefault();
  const query = $('query').value.trim();
  if (!query) return;
  placeRequest?.abort();
  const controller = new AbortController();
  placeRequest = controller;
  destination = undefined;
  $('place').hidden = true;
  notice();
  const number = ++requestNumber;
  $('results').textContent = '検索中…';
  const timer = setTimeout(() => controller.abort(),7000);
  try {
    showPlaces(number,query,await findPlaces(query,controller.signal));
  } catch {
    showPlaces(number,query,[],true);
  } finally {
    clearTimeout(timer);
  }
};
$('toMedia').onclick = () => {
  if (!destination || !['lat','lon'].every(id => $(id).value !== '' && $(id).checkValidity())) return notice('有効な緯度・経度を入力してください。');
  destination = {...destination,lat:+$('lat').value,lon:+$('lon').value};
  prepareSatellite(destination).catch(() => {});
  show('files');
};
const defaultCrop = {zoom:1,x:0,y:0};
const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
function crop(ctx, source, w, h, framing=defaultCrop) {
  const sw = source.videoWidth || source.naturalWidth || source.width, sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh || (source.tagName==='VIDEO' && source.readyState<2)) return;
  const scale = Math.max(w/sw,h/sh)*framing.zoom;
  const width = w/scale, height = h/scale;
  const left = Math.max(0,sw-width)*(1+framing.x)/2;
  const top = Math.max(0,sh-height)*(1+framing.y)/2;
  // 縮小・拡大で輪郭がギザギザにならないよう、高品質の補間で描く
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source,left,top,width,height,0,0,w,h);
}
function attachVideo(url,preload) {
  const video = document.createElement('video');
  video.muted = video.playsInline = true;
  video.preload = preload;
  $('exportDecoder').append(video);
  video.src = url;
  return video;
}
function releaseSource(source) {
  if (source instanceof HTMLVideoElement) {
    source.pause();
    source.removeAttribute('src');
    source.load();
    source.remove();
  } else if (source instanceof HTMLCanvasElement) {
    source.width = source.height = 0;
  } else {
    source.removeAttribute('src');
  }
}
async function preparePhoto(image) {
  const scale = Math.min(1,2160/Math.max(image.naturalWidth,image.naturalHeight));
  if (scale===1) return;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
  const context = canvas.getContext('2d',{alpha:false});
  context.imageSmoothingQuality = 'high'; // 大きな写真を縮小するときのギザギザ・モアレを抑える
  context.drawImage(image,0,0,canvas.width,canvas.height);
  try {
    return await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.93));
  } finally {
    canvas.width = canvas.height = 0;
  }
}
function releaseAsset(asset) {
  URL.revokeObjectURL(asset.url);
  if (asset.photoURL) URL.revokeObjectURL(asset.photoURL);
}
async function readAsset(asset) {
  const source = asset.isVideo ? attachVideo(asset.url,'auto') : new Image();
  try {
    if (asset.isVideo) {
      await waitForDecodedVideo(source,() => source.readyState>=1,12000);
      if (!Number.isFinite(source.duration) || source.duration<=0) throw new Error('動画の長さを取得できませんでした');
      asset.duration = source.duration;
      asset.width = source.videoWidth; asset.height = source.videoHeight;
      try {
        await seekToFrame(source,Math.min(.2,source.duration*.25),1500);
        asset.thumbnail = mediaThumbnail(source);
      } catch {}
    } else {
      source.src = asset.url;
      await source.decode();
      asset.width = source.naturalWidth; asset.height = source.naturalHeight;
      asset.thumbnail = mediaThumbnail(source);
      const photo = await preparePhoto(source);
      if (photo) asset.photoURL = URL.createObjectURL(photo);
    }
    asset.ready = true;
  } catch (error) {
    releaseAsset(asset);
    throw error;
  } finally {
    releaseSource(source);
  }
}
function mediaThumbnail(source) {
  const thumbnail = document.createElement('canvas');
  const width = source.videoWidth || source.naturalWidth;
  const height = source.videoHeight || source.naturalHeight;
  const scale = Math.min(1,320/Math.max(width,height));
  thumbnail.width = Math.max(1,Math.round(width*scale));
  thumbnail.height = Math.max(1,Math.round(height*scale));
  thumbnail.getContext('2d').drawImage(source,0,0,thumbnail.width,thumbnail.height);
  return thumbnail.toDataURL('image/jpeg',.78);
}
function lastClipStart(asset,seconds) {
  return Math.max(0,asset.duration-seconds);
}
async function waitForDecodedVideo(video,ready,timeout,interval=35) {
  const deadline = performance.now()+timeout;
  while (!ready()) {
    if (video.error) throw new Error('動画をデコードできませんでした');
    if (performance.now()>=deadline) throw new Error('動画フレームの取得に時間がかかっています');
    await sleep(interval);
  }
}
async function seekToFrame(video,time,timeout=6000,interval=35) {
  await waitForDecodedVideo(video,() => video.readyState>=1,timeout);
  if (Math.abs(video.currentTime-time)>.015) video.currentTime = time;
  // A seek can complete without a new loadeddata event, especially on Safari.
  await waitForDecodedVideo(video,() => video.readyState>=2 && !video.seeking &&
    Math.abs(video.currentTime-time)<.07,timeout,interval);
}
async function primeVideo(video,time) {
  video.pause();
  video.preload = 'auto';
  video.load();
  await seekToFrame(video,time,14000);
}
async function chooseClip(asset,video,seconds) {
  const limit = lastClipStart(asset,seconds);
  const manual = asset.clipStart;
  let start = Math.min(manual ?? 0,limit);
  await waitForDecodedVideo(video,() => video.readyState>=1,8000);
  if (manual == null && limit>.18) {
    const cached = asset.autoClip;
    if (cached?.seconds === seconds) start = cached.start;
    else {
      const probe = document.createElement('canvas');
      probe.width = 64;
      probe.height = 36;
      const ctx = probe.getContext('2d',{willReadFrequently:true});
      let best = -Infinity;
      for (const ratio of [.5,.18,.82]) {
        const candidate = limit*ratio;
        try {
          await seekToFrame(video,candidate+seconds*.5,2000);
        } catch {
          break;
        }
        crop(ctx,video,64,36);
        const pixels = ctx.getImageData(0,0,64,36).data;
        let sum = 0, detail = 0;
        for (let i=4;i<pixels.length;i+=4) {
          sum += .2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2];
          if (i%256) detail += Math.abs(pixels[i+1]-pixels[i-3]);
        }
        const score = detail/(64*36)-Math.abs(sum/(64*36)-125)*.10;
        if (score>best) { best=score; start=candidate; }
      }
      if (best> -Infinity) asset.autoClip = {seconds,start};
    }
  }
  try {
    await seekToFrame(video,start);
  } catch {
    await primeVideo(video,start);
  }
  return start;
}
// 書き出し用の縮小コピー(長辺2160px)では画面を覆うのに足りないとき(2K・4K、横長の写真を縦動画にするときなど)、
// 元の写真から必要な大きさだけ縮小し直す。iPhoneのキャンバスの上限に収まるよう画素数を抑える。
const photoPixelLimit = 16000000;
async function sharperPhoto(asset,prepared,frame) {
  const needed = Math.min(1,Math.max(frame.width/asset.width,frame.height/asset.height)*currentFraming(asset).zoom);
  const target = Math.min(needed,Math.sqrt(photoPixelLimit/(asset.width*asset.height)));
  if (target <= prepared.naturalWidth/asset.width*1.05) return;
  const original = new Image();
  try {
    original.src = asset.url;
    await original.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1,Math.round(original.naturalWidth*target));
    canvas.height = Math.max(1,Math.round(original.naturalHeight*target));
    const context = canvas.getContext('2d',{alpha:false});
    context.imageSmoothingQuality = 'high';
    context.drawImage(original,0,0,canvas.width,canvas.height);
    return canvas;
  } catch {
    return; // 元の写真を読めないときは縮小コピーのまま作る
  } finally {
    releaseSource(original);
  }
}
async function openScene(asset,seconds,frame) {
  const source = asset.isVideo ? attachVideo(asset.url,'auto') : new Image();
  try {
    if (asset.isVideo) {
      return {source,start:await chooseClip(asset,source,seconds)};
    }
    source.src = asset.photoURL || asset.url;
    await source.decode();
    const sharper = frame && asset.photoURL && await sharperPhoto(asset,source,frame);
    if (sharper) {
      releaseSource(source);
      return {source:sharper,start:0};
    }
    return {source,start:0};
  } catch (error) {
    releaseSource(source);
    throw new Error('素材 '+(assets.indexOf(asset)+1)+'を読み込めませんでした。'+(error.message || ''));
  }
}

let edit, filmProbe;
const clipDialog = $('clipDialog');
const clipVideo = $('clipVideo');
const clipStart = $('clipStart');
const clipTimeline = $('clipTimeline');
function currentFraming(asset) {
  return asset.framing?.[$('aspect').value] ?? defaultCrop;
}
function aspectLabel(width,height) {
  const ratio = width/height;
  const match = [[1,'正方形 1:1'],[4/3,'横 4:3'],[3/4,'縦 3:4'],[16/9,'横 16:9'],[9/16,'縦 9:16']]
    .find(([value]) => Math.abs(ratio/value-1)<.035);
  return match?.[1] ?? (width>=height ? '横長' : '縦長');
}
function previewSize(canvas) {
  [canvas.width,canvas.height] = $('aspect').value === 'v' ? [216,384] : [384,216];
}
function drawCropPreview() {
  if (!edit) return;
  const canvas = $('cropPreview');
  const ctx = canvas.getContext('2d');
  const source = edit.asset.isVideo && clipVideo.readyState>=2 ? clipVideo : edit.still;
  if (!source?.complete && source !== clipVideo) return;
  ctx.fillStyle = '#161322';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  crop(ctx,source,canvas.width,canvas.height,edit.framing);
}
function openClip(asset) {
  const framing = {...currentFraming(asset)};
  const still = new Image();
  const state = edit = {asset,framing,still,manual:asset.clipStart};
  const seconds = +$('seconds').value;
  const limit = asset.isVideo ? lastClipStart(asset,seconds) : 0;
  $('clipName').textContent = '素材 '+(assets.indexOf(asset)+1)+'のトリミング';
  $('cropDimensions').textContent = aspectLabel(asset.width,asset.height)+' ・ '+asset.width+' × '+asset.height
    +' px → '+($('aspect').value==='v' ? '縦 9:16' : '横 16:9');
  $('cropStatus').textContent = '';
  $('cropZoom').value = framing.zoom*100;
  $('clipTime').hidden = !asset.isVideo;
  previewSize($('cropPreview'));
  still.onload = () => { if (edit === state) drawCropPreview(); };
  still.src = asset.isVideo ? asset.thumbnail || '' : asset.photoURL || asset.url;
  clipDialog.showModal();
  if (asset.isVideo) {
    clipStart.max = limit;
    clipStart.step = '.01';
    clipStart.value = clamp(state.manual ?? (asset.autoClip?.seconds===seconds ? asset.autoClip.start : limit/2),0,limit);
    clipStart.disabled = limit===0;
    clipVideo.src = asset.url;
    updateClipLabel();
    showFilmstrip(state);
  }
}
function updateClipLabel(seek = true) {
  if (!edit?.asset.isVideo) return;
  const {asset,manual} = edit;
  const start = Number(clipStart.value);
  const end = Math.min(asset.duration,start + +$('seconds').value);
  const frame = $('clipWindow');
  frame.style.left = (start/asset.duration*100)+'%';
  frame.style.width = ((end-start)/asset.duration*100)+'%';
  $('clipRange').textContent = (manual == null ? '自動 ・ プレビュー ' : '')+start.toFixed(2)+'秒 〜 '+end.toFixed(2)+'秒';
  if (seek) {
    clipVideo.pause();
    if (clipVideo.readyState>0 && Math.abs(clipVideo.currentTime-start)>.01) clipVideo.currentTime = start;
    drawCropPreview();
  }
}
async function showFilmstrip(state) {
  const film = $('clipFilm');
  const cells = Array.from({length:6},() => {
    const image = new Image();
    image.alt = '';
    if (state.asset.thumbnail) image.src = state.asset.thumbnail;
    return image;
  });
  film.replaceChildren(...cells);
  const probe = filmProbe = attachVideo(state.asset.url,'auto');
  try {
    for (const [index,cell] of cells.entries()) {
      if (edit !== state) return;
      await seekToFrame(probe,state.asset.duration*(index+.45)/cells.length,1800);
      if (edit !== state) return;
      cell.src = mediaThumbnail(probe);
    }
  } catch {
    // Any unavailable frame retains the original thumbnail.
  } finally {
    if (filmProbe === probe) { filmProbe = undefined; releaseSource(probe); }
  }
}
clipStart.oninput = () => { edit.manual = Number(clipStart.value); updateClipLabel(); };
let timelineDrag;
clipStart.onpointerdown = event => {
  if (!edit || clipStart.disabled || event.button!==0) return;
  event.preventDefault();
  clipStart.focus({preventScroll:true});
  clipStart.setPointerCapture(event.pointerId);
  const bounds = clipTimeline.getBoundingClientRect();
  const time = clamp((event.clientX-bounds.left)/bounds.width,0,1)*edit.asset.duration;
  const start = Number(clipStart.value);
  const length = Math.min(edit.asset.duration,+$('seconds').value);
  timelineDrag = {id:event.pointerId,bounds,offset:time>=start && time<=start+length ? time-start : length/2};
  clipStart.onpointermove(event);
};
clipStart.onpointermove = event => {
  if (!edit || timelineDrag?.id!==event.pointerId) return;
  const {bounds,offset} = timelineDrag;
  clipStart.value = clamp((event.clientX-bounds.left)/bounds.width*edit.asset.duration-offset,0,Number(clipStart.max));
  clipStart.oninput();
};
clipStart.onlostpointercapture = () => { timelineDrag = undefined; };
// プレビューを指でなぞって、映す位置を動かす(矢印より細かく、見ながら合わせられる)。画像は指と同じ向きに動く
let cropDrag;
const cropPreview = $('cropPreview');
cropPreview.onpointerdown = event => {
  if (!edit || cropDrag || !event.isPrimary || event.button!==0) return;
  event.preventDefault();
  cropPreview.setPointerCapture(event.pointerId);
  cropDrag = {id:event.pointerId,x:event.clientX,y:event.clientY,framing:{...edit.framing},state:edit};
};
cropPreview.onpointermove = event => {
  if (!edit || cropDrag?.id!==event.pointerId || cropDrag.state!==edit) return;
  const {asset} = edit;
  const rect = cropPreview.getBoundingClientRect();
  if (!rect.width || !rect.height || !asset.width || !asset.height) return;
  const w = cropPreview.width, h = cropPreview.height;
  const scale = Math.max(w/asset.width,h/asset.height)*edit.framing.zoom;
  const rangeX = asset.width-w/scale, rangeY = asset.height-h/scale;
  const dx = (event.clientX-cropDrag.x)*w/rect.width/scale;
  const dy = (event.clientY-cropDrag.y)*h/rect.height/scale;
  if (rangeX>0) edit.framing.x = clamp(cropDrag.framing.x-2*dx/rangeX,-1,1);
  if (rangeY>0) edit.framing.y = clamp(cropDrag.framing.y-2*dy/rangeY,-1,1);
  drawCropPreview();
};
cropPreview.onpointerup = cropPreview.onpointercancel = cropPreview.onlostpointercapture = event => {
  if (cropDrag?.id!==event.pointerId) return;
  cropDrag = undefined;
  if (cropPreview.hasPointerCapture(event.pointerId)) cropPreview.releasePointerCapture(event.pointerId);
};
$('cropZoom').oninput = () => { if (edit) { edit.framing.zoom = +$('cropZoom').value/100; drawCropPreview(); } };
$('cropArrows').onclick = event => {
  if (!edit) return;
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id==='cropReset') {
    edit.framing = {...defaultCrop};
    $('cropZoom').value = 100;
  } else {
    edit.framing.x = clamp(edit.framing.x+(+button.dataset.dx || 0)*.1,-1,1);
    edit.framing.y = clamp(edit.framing.y+(+button.dataset.dy || 0)*.1,-1,1);
  }
  drawCropPreview();
};
$('playClip').onclick = async () => {
  const state = edit;
  if (!state?.asset.isVideo || clipVideo.readyState<1) return;
  updateClipLabel();
  try {
    await seekToFrame(clipVideo,Number(clipStart.value),2500);
    if (edit !== state) return;
    await clipVideo.play();
    function tick() {
      if (edit !== state || clipVideo.paused) return;
      const end = Math.min(state.asset.duration,Number(clipStart.value)+ +$('seconds').value);
      if (clipVideo.currentTime>=end) { clipVideo.pause(); return; }
      drawCropPreview();
      requestAnimationFrame(tick);
    }
    tick();
  } catch {
    if (edit === state) $('cropStatus').textContent = '場面を再生できませんでした。';
  }
};
clipVideo.onloadedmetadata = () => updateClipLabel();
clipVideo.onloadeddata = clipVideo.onseeked = drawCropPreview;
$('applyClip').onclick = () => {
  if (!edit) return;
  const {asset,framing,manual} = edit;
  (asset.framing ??= {})[$('aspect').value] = framing;
  if (asset.isVideo) asset.clipStart = manual;
  clipDialog.close();
  showVideoCuts();
  refreshArrival();
};
$('autoClip').onclick = () => {
  if (!edit?.asset.isVideo) return;
  edit.manual = undefined;
  clipStart.value = edit.asset.autoClip?.seconds === +$('seconds').value
    ? Math.min(edit.asset.autoClip.start,Number(clipStart.max)) : Number(clipStart.max)/2;
  updateClipLabel();
};
$('closeClip').onclick = () => clipDialog.close();
clipDialog.onclose = () => {
  edit = timelineDrag = cropDrag = undefined;
  if (filmProbe) { releaseSource(filmProbe); filmProbe = undefined; }
  clipVideo.pause();
  clipVideo.removeAttribute('src');
  clipVideo.load();
};
function showVideoCuts() {
  const list = $('videoCuts');
  list.replaceChildren();
  $('videoCutsSection').hidden = !assets.length;
  assets.filter(asset => asset.ready).forEach((asset) => {
    const button = document.createElement('button');
    button.type = 'button';
    const label = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = '素材 '+(assets.indexOf(asset)+1)+' ・ '+(asset.isVideo ? '動画' : '写真');
    const detail = document.createElement('small');
    const start = asset.isVideo ? Math.min(asset.clipStart ?? 0,lastClipStart(asset,+$('seconds').value)) : 0;
    detail.textContent = aspectLabel(asset.width,asset.height)+(asset.isVideo ? ' ／ '+(asset.clipStart == null ? '区間は自動' : start.toFixed(2)+'秒から') : '');
    label.append(title,detail);
    button.append(assetThumbnail(asset),label);
    button.onclick = () => openClip(asset);
    list.append(button);
  });
}

function updateMediaCounts() {
  const pending = assets.filter(asset => !asset.ready).length;
  // 「次へ」が押せない理由と、上限に達したことを件数の横に出す
  // 読み込み中は残りの件数を出す(動画は1件ずつ時間がかかるため、止まって見えないように)
  $('count').textContent = assets.length+' / 20 選択中'+(
    pending ? '・読み込み中(残り'+pending+'件)' :
    assets.length && assets.length<5 ? '・あと'+(5-assets.length)+'件で次へ進めます' :
    assets.length>=20 ? '・上限に達しました' : '');
  $('toSettings').disabled = assets.length < 5;
  // 20件になったら「写真・動画を追加」を押せないようにする(選んでも追加されないため)
  $('pick').disabled = selecting || assets.length >= 20;
  $('orderNext').disabled = pending > 0 || assets.length < 5;
  $('orderProgress').hidden = !pending;
  $('orderProgress').value = assets.length-pending;
  $('orderProgress').max = Math.max(assets.length,1);
  $('orderStatus').textContent = pending ? '素材を準備中（残り'+pending+'件）' : '';
  const template = plusTemplate();
  const intro = template==='recap' ? tabiTemplates.RECAP_INTRO : template==='route' ? tabiTemplates.ROUTE_SECONDS : 4;
  const per = template==='recap' ? tabiTemplates.RECAP_SECONDS : +$('seconds').value;
  $('duration').textContent = '完成動画　'+Math.round((intro + assets.length*per)*10)/10+'秒';
  updateQualityNote();
}
function media() {
  $('media').replaceChildren();
  assets.forEach((asset,index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label',asset.name+'を選択から外す');
    // 読み込みが終わっていない素材は、サムネイルの上に回る印を出す(読み込み中は外せない)
    if (!asset.ready) {
      button.classList.add('loading');
      button.setAttribute('aria-label',asset.name+'を読み込み中');
      button.setAttribute('aria-disabled','true');
    }
    if (asset.thumbnail) {
      const image = new Image();
      image.src = asset.thumbnail;
      image.alt = '';
      button.append(image);
    }
    const badge = document.createElement('b');
    badge.textContent = (index+1)+(asset.isVideo?' ▶':'');
    button.title = asset.ready ? asset.name+'を選択から外す' : asset.name+'を読み込み中';
    button.append(badge);
    button.onclick = () => {
      // 読み込みが終わった素材は、ほかの素材を読み込み中でも外せる(読み込み中の素材だけは外せない)
      if (!asset.ready) return;
      commitRemoval();
      assets.splice(index,1);
      removed = {asset,index};
      $('undoText').textContent = '素材 '+(index+1)+'を外しました';
      $('undoRemove').hidden = false;
      media();
      $('undoButton').focus({preventScroll:true});
    };
    $('media').append(button);
  });
  updateMediaCounts();
  if (!$('order').hidden && !drag) showOrder();
}
// 外した素材を確定する(ファイルを手放し、「元に戻す」を消す)
function commitRemoval() {
  if (removed) releaseAsset(removed.asset);
  removed = undefined;
  $('undoRemove').hidden = true;
}
$('undoButton').onclick = () => {
  if (!removed) return;
  if (assets.length >= 20) { commitRemoval(); return; }
  const {asset,index} = removed;
  removed = undefined;
  $('undoRemove').hidden = true;
  assets.splice(Math.min(index,assets.length),0,asset);
  media();
  $('media').children[assets.indexOf(asset)]?.focus({preventScroll:true});
};
function moveAsset(asset,index) {
  const from = assets.indexOf(asset);
  if (from < 0 || index < 0 || index >= assets.length || from === index) return;
  assets.splice(from,1);
  assets.splice(index,0,asset);
  media();
}
function assetThumbnail(asset) {
  const thumbnail = document.createElement('div');
  thumbnail.className = 'order-thumb';
  thumbnail.setAttribute('aria-hidden','true');
  if (asset.thumbnail) {
    const image = new Image();
    image.src = asset.thumbnail;
    image.alt = '';
    image.draggable = false;
    thumbnail.append(image);
  }
  if (asset.isVideo) {
    const play = document.createElement('span');
    if (asset.thumbnail) play.className = 'thumb-play';
    play.textContent = '▶';
    thumbnail.append(play);
  }
  return thumbnail;
}
function orderTarget(list,y) {
  const items = [...list.children];
  return items.find(item => y<=item.getBoundingClientRect().bottom) ?? items.at(-1);
}
function attachOrderDrag(handle,row,list,asset) {
  handle.oncontextmenu = event => event.preventDefault();
  handle.onpointerdown = event => {
    if (drag || event.button !== 0 || !event.isPrimary) return;
    const state = {pointer:event.pointerId,y:event.clientY,startY:event.clientY,target:row};
    const bounds = row.getBoundingClientRect();
    drag = state;
    handle.setPointerCapture(event.pointerId);
    function track() {
      if (drag !== state) return;
      const edge = 72;
      if (state.y < edge) window.scrollBy(0,-9);
      else if (state.y > window.innerHeight-edge) window.scrollBy(0,9);
      const items = [...list.children];
      state.target.classList.remove('drop-before','drop-after');
      state.target = orderTarget(list,state.y);
      const targetIndex = items.indexOf(state.target);
      const originalIndex = items.indexOf(row);
      if (state.target !== row) state.target.classList.add(targetIndex<originalIndex?'drop-before':'drop-after');
      state.ghost.style.transform = 'translateY('+(state.y-state.startY)+'px)';
      requestAnimationFrame(track);
    }
    function activate() {
      if (drag !== state) return;
      state.ghost = row.cloneNode(true);
      state.ghost.className = 'order-ghost';
      state.ghost.setAttribute('aria-hidden','true');
      state.ghost.inert = true;
      Object.assign(state.ghost.style,{left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px'});
      document.body.append(state.ghost);
      row.classList.add('dragging');
      track();
    }
    if (event.pointerType === 'touch') state.timer = setTimeout(activate,220);
    else activate();
  };
  function finish(event,commit) {
    if (drag?.pointer !== event.pointerId) return;
    const state = drag;
    clearTimeout(state.timer);
    drag = undefined;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    state.ghost?.remove();
    state.target?.classList.remove('drop-before','drop-after');
    row.classList.remove('dragging');
    const target = state.ghost && orderTarget(list,event.clientY);
    const index = target ? assets.findIndex(item => item.url === target.dataset.assetUrl) : -1;
    if (commit && index >= 0 && index !== assets.indexOf(asset)) moveAsset(asset,index);
    else showOrder();
  }
  handle.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return;
    if (!drag.ghost && Math.abs(event.clientY-drag.startY)>12) { finish(event,false); return; }
    drag.y = event.clientY;
  };
  handle.onpointerup = event => finish(event,true);
  handle.onpointercancel = event => finish(event,false);
  handle.onlostpointercapture = event => finish(event,false);
}
function showOrder() {
  const list = $('orderList');
  list.replaceChildren();
  assets.forEach((asset,index) => {
    const row = document.createElement('li');
    row.dataset.assetUrl = asset.url;
    const buttons = document.createElement('div');
    buttons.className = 'order-buttons';
    const number = document.createElement('span');
    number.textContent = index+1;
    for (const [offset,symbol,label] of [[-1,'↑','上へ'],[1,'↓','下へ']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = symbol;
      button.setAttribute('aria-label','素材 '+(index+1)+'を'+label);
      button.disabled = !assets[index+offset];
      button.onclick = () => {
        moveAsset(asset,index+offset);
        // 同じ向きの矢印に焦点を残す(続けて押すと同じ向きに動く)。端に着いたら反対の矢印へ
        const moved = list.children[index+offset]?.querySelectorAll('.order-buttons button');
        if (moved) (moved[offset<0?0:1].disabled ? moved[offset<0?1:0] : moved[offset<0?0:1]).focus();
      };
      buttons.append(button);
    }
    const handle = document.createElement('span');
    handle.className = 'order-handle';
    handle.setAttribute('aria-hidden','true');
    handle.textContent = '⠿';
    attachOrderDrag(handle,row,list,asset);
    row.append(number,assetThumbnail(asset),buttons,handle);
    list.append(row);
  });
}
// 撮影日時を読む(トラベルリキャップの「DAY n 日付」に使う)。スマホで選んだ素材はファイルの更新日時が
// 「選んだ時刻」になることがあるため、写真は Exif の撮影日時、動画は mvhd の作成日時を優先する。読めなければ 0。
async function shotDate(file) {
  try {
    const bytes = async (start,length) => new DataView(await file.slice(start,start+length).arrayBuffer());
    const head = await bytes(0,12);
    if (head.byteLength>=4 && head.getUint16(0)===0xFFD8) return await jpegShotDate(await bytes(0,256*1024));
    if (head.byteLength>=8 && String.fromCharCode(head.getUint8(4),head.getUint8(5),head.getUint8(6),head.getUint8(7))==='ftyp') return await movieShotDate(file,bytes);
  } catch {}
  return 0;
}
function jpegShotDate(view) {
  let offset = 2;
  while (offset+4<=view.byteLength && view.getUint8(offset)===0xFF) {
    const marker = view.getUint8(offset+1), size = view.getUint16(offset+2);
    if (marker===0xE1 && view.getUint32(offset+4)===0x45786966) return exifShotDate(new DataView(view.buffer,view.byteOffset+offset+10,Math.min(size-8,view.byteLength-offset-10)));
    if (marker===0xDA) break;
    offset += 2+size;
  }
  return 0;
}
function exifShotDate(tiff) {
  const little = tiff.getUint16(0)===0x4949;
  const u16 = o => tiff.getUint16(o,little), u32 = o => tiff.getUint32(o,little);
  const entries = ifd => {
    const list = new Map(), count = u16(ifd);
    for (let i=0;i<count;i++) { const e = ifd+2+i*12; list.set(u16(e),e); }
    return list;
  };
  const text = e => { let s=''; const o=u32(e+8); for (let i=0;i<19;i++) s+=String.fromCharCode(tiff.getUint8(o+i)); return s; };
  const ifd0 = entries(u32(4));
  let found = '';
  if (ifd0.has(0x8769)) {
    const exif = entries(u32(ifd0.get(0x8769)+8));
    for (const tag of [0x9003,0x9004]) if (!found && exif.has(tag)) found = text(exif.get(tag));
  }
  if (!found && ifd0.has(0x0132)) found = text(ifd0.get(0x0132));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(found);
  if (!m || m[1]==='0000') return 0;
  return +new Date(+m[1],m[2]-1,+m[3],+m[4],+m[5],+m[6]); // Exif の日時は撮影地の時刻(時差の情報なし)
}
async function movieShotDate(file,bytes) {
  // 最上位の箱をたどって moov を探し、その中の mvhd の作成日時(1904年からの秒、UTC)を読む
  let offset = 0;
  while (offset+8<=file.size) {
    const box = await bytes(offset,16);
    let size = box.getUint32(0);
    const type = String.fromCharCode(box.getUint8(4),box.getUint8(5),box.getUint8(6),box.getUint8(7));
    if (size===1) size = Number(box.getBigUint64(8)); else if (size===0) size = file.size-offset;
    if (size<8) break;
    if (type==='moov') {
      const moov = await bytes(offset,Math.min(size,8*1024*1024));
      for (let i=8;i+20<=moov.byteLength;i++) {
        if (moov.getUint32(i)!==0x6D766864) continue; // 'mvhd'
        const version = moov.getUint8(i+4);
        const seconds = version===1 ? Number(moov.getBigUint64(i+8)) : moov.getUint32(i+8);
        const time = (seconds-2082844800)*1000;
        return seconds>2082844800 && time<Date.now()+864e5 ? time : 0;
      }
      break;
    }
    offset += size;
  }
  return 0;
}
$('pick').onchange = async () => {
  const files = [...$('pick').files];
  const available = 20-assets.length;
  const batch = files.slice(0,available).map(file => ({
    name:file.name,url:URL.createObjectURL(file),date:file.lastModified||0,
    isVideo:file.type.startsWith('video/') || /\.(mov|mp4|webm|m4v)$/i.test(file.name)
  }));
  if (!files.length) return;
  commitRemoval();
  selecting = true;
  $('importNotice').textContent = $('orderNotice').textContent = '';
  $('pick').disabled = true;
  assets.push(...batch);
  media();
  const failed = [];
  for (const [i,asset] of batch.entries()) {
    try {
      asset.date = await shotDate(files[i]) || asset.date;
      await readAsset(asset);
    } catch {
      failed.push(asset.name);
      const at = assets.indexOf(asset);
      if (at >= 0) assets.splice(at,1);
    }
    media();
  }
  $('pick').value = '';
  $('pick').disabled = false;
  selecting = false;
  media();
  const message = [files.length>available?'素材は最大20件です。':'',failed.length?'読み込めなかった素材: '+failed.join('、'):''].filter(Boolean).join('\n');
  $('importNotice').textContent = $('orderNotice').textContent = message;
};
$('seconds').onchange = () => { updateMediaCounts(); showVideoCuts(); };
$('headings').onchange = () => {
  $('headingFields').hidden = !$('headings').checked;
  refreshHeadings();
};
$('toSettings').onclick = () => {
  if (assets.length < 5) return;
  show('order');
  showOrder();
};
$('orderNext').onclick = () => {
  if (assets.length < 5 || assets.some(asset => !asset.ready)) return;
  show('settings');
  refreshTemplate();
  refreshArrival();
  refreshHeadings();
  showVideoCuts();
};
document.querySelectorAll('[data-back]').forEach(button => button.onclick = () => {
  if (rendering) return;
  show(button.dataset.back);
  if (button.dataset.back === 'order') showOrder();
});
function verticalText(ctx, text, x, y, size) {
  const chars = Array.from(text).slice(0,30);
  ctx.font = size+'px '+serif;
  chars.forEach((char,i) => ctx.fillText(char,x,y+i*size*1.12));
}
let arrivalY = .5, selectedColumn = 'right';
const defaultHeadings = () => ({right:{x:.56,y:.12,size:100},left:{x:.45,y:.12,size:100}});
let headingLayout = defaultHeadings(), headingGlobe, headingPlace, headingRevision = 0;
function arrivalSettings() {
  return {
    style: document.querySelector('input[name=arrivalStyle]:checked').value,
    y: arrivalY,
    name: destination.name,
    english: $('englishPlace').value.trim()
  };
}
function arrivalTitle(ctx,w,h,{style,name,english,y}) {
  const unit = Math.min(w,h);
  const x = w/2;
  const subFont = unit*.036;
  const gap = unit*.019;
  const main = name;
  const subtitle = english;
  const vertical = japaneseScript.test(main);
  const chars = Array.from(main).slice(0,30);
  const size = Math.min(unit*(vertical ? .042 : .069),h*.32/Math.max(1,vertical ? chars.length : 1));
  const mainHeight = vertical ? size+(chars.length-1)*size*1.12 : size;
  const divider = style === 'line';
  const extra = (subtitle ? gap+subFont : 0)+(divider ? gap : 0);
  const top = clamp(h*y-(mainHeight+extra)/2,h*.02,h*.98-mainHeight-extra);
  ctx.save();
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000b';
  ctx.shadowBlur = unit*.007;
  if (vertical) verticalText(ctx,main,x,top+size/2,size);
  else {
    ctx.font = size+'px '+serif;
    ctx.fillText(main,x,top+size/2,w*.83);
  }
  const bottom = top+mainHeight;
  if (divider) ctx.fillRect(x-unit*.034,bottom+gap*.6,unit*.068,Math.max(1,unit*.0013));
  if (subtitle) {
    ctx.font = subFont+'px Georgia, "Times New Roman", serif';
    ctx.letterSpacing = unit*.004+'px';
    ctx.fillText(subtitle,x,bottom+gap+subFont/2+(divider ? gap : 0),w*.86);
  }
  ctx.restore();
}
let arrivalRevision = 0;
function refreshArrival() {
  if (!destination || !assets.length) return;
  const revision = ++arrivalRevision;
  const settings = arrivalSettings();
  const asset = assets[0];
  const image = new Image();
  function draw() {
    if (revision !== arrivalRevision) return;
    for (const label of document.querySelectorAll('.title-option')) {
      const style = label.querySelector('input').value;
      const canvas = label.querySelector('canvas');
      previewSize(canvas);
      const {width,height} = canvas;
      const ctx = canvas.getContext('2d');
      if (image.naturalWidth) crop(ctx,image,width,height,currentFraming(asset));
      arrivalTitle(ctx,width,height,{...settings,style});
    }
  }
  draw();
  if (asset.thumbnail) {
    image.onload = draw;
    image.src = asset.thumbnail;
  }
}
function headingSettings() {
  const text = {right:$('titleRight').value,left:$('titleLeft').value};
  const sharedLength = Math.max(1,...Object.values(text).map(value => Array.from(value).length));
  return Object.fromEntries(Object.entries(text).map(([column,value]) =>
    [column,{...headingLayout[column],text:value,sharedLength}]));
}
function headingMetrics(w,h,{text,sharedLength,x,y,size}) {
  const count = Math.max(1,Array.from(text).length);
  const font = Math.min(Math.min(w,h)*.05,h*.25/sharedLength/1.12)*size/100;
  const height = font*(1+(count-1)*1.12);
  return {font,height,x:x*w,y:clamp(y*h,font/2,h-height+font/2)};
}
function globeHeadings(ctx,w,h,columns) {
  ctx.save();
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = '#000b';
  ctx.shadowBlur = 7;
  for (const column of Object.values(columns)) {
    const {x,y,font} = headingMetrics(w,h,column);
    verticalText(ctx,column.text,x,y,font);
  }
  ctx.restore();
}
function refreshHeadings() {
  if (!destination || !$('headings').checked) return;
  const revision = ++headingRevision;
  const canvas = $('globeTitlePreview');
  previewSize(canvas);
  const {width,height} = canvas;
  const columns = headingSettings();
  const ctx = canvas.getContext('2d');
  function draw(globe) {
    if (revision !== headingRevision) return;
    ctx.fillStyle = '#121221';
    ctx.fillRect(0,0,width,height);
    globe?.(ctx,width,height,.45);
    globeHeadings(ctx,width,height,columns);
  }
  draw(headingPlace === destination ? headingGlobe : undefined);
  const place = destination;
  if (headingPlace!==place) {
    earthReady.then(() => {
      if (revision !== headingRevision) return;
      headingGlobe = satelliteRenderer(place,[],false);
      headingPlace = place;
      draw(headingGlobe);
    }).catch(() => {});
  }
  for (const target of document.querySelectorAll('.heading-target')) {
    const col = target.dataset.column;
    const {x,y,font,height:columnHeight} = headingMetrics(width,height,columns[col]);
    target.style.left = (x/width*100)+'%';
    target.style.top = ((y+(columnHeight-font)/2)/height*100)+'%';
    target.style.height = Math.max(7,columnHeight/height*100+2)+'%';
    target.setAttribute('aria-pressed',String(col===selectedColumn));
  }
  $('headingSelection').textContent = (selectedColumn==='right'?'右列':'左列')+'を調整中';
  $('headingSize').value = headingLayout[selectedColumn].size;
}
function selectHeading(column) {
  selectedColumn = column;
  refreshHeadings();
}
for (const [column,id] of [['right','titleRight'],['left','titleLeft']]) {
  $(id).onfocus = () => selectHeading(column);
  $(id).oninput = refreshHeadings;
}
for (const button of document.querySelectorAll('.heading-target')) {
  button.onclick = () => selectHeading(button.dataset.column);
}
// 見出しのプレビューを指(マウス)でなぞると、列が指と同じ向きに動く。
// 列の枠から始めればその列を、枠の外から始めれば左右で近いほうの列を動かす。
let headingDrag;
const headingPreview = $('headingPreview');
headingPreview.onpointerdown = event => {
  if (headingDrag || !event.isPrimary || event.button!==0) return;
  const rect = $('globeTitlePreview').getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  event.preventDefault();
  const target = event.target.closest('.heading-target');
  const column = target ? target.dataset.column :
    Math.abs(event.clientX-rect.left-headingLayout.right.x*rect.width) <= Math.abs(event.clientX-rect.left-headingLayout.left.x*rect.width) ? 'right' : 'left';
  headingPreview.setPointerCapture(event.pointerId);
  headingDrag = {id:event.pointerId,x:event.clientX,y:event.clientY,rect,column,start:{...headingLayout[column]}};
  if (column!==selectedColumn) selectHeading(column);
};
headingPreview.onpointermove = event => {
  if (headingDrag?.id!==event.pointerId) return;
  const {rect,column,start} = headingDrag;
  const layout = headingLayout[column];
  layout.x = clamp(start.x+(event.clientX-headingDrag.x)/rect.width,.05,.95);
  layout.y = clamp(start.y+(event.clientY-headingDrag.y)/rect.height,.05,.85);
  refreshHeadings();
};
headingPreview.onpointerup = headingPreview.onpointercancel = headingPreview.onlostpointercapture = event => {
  if (headingDrag?.id!==event.pointerId) return;
  headingDrag = undefined;
  if (headingPreview.hasPointerCapture(event.pointerId)) headingPreview.releasePointerCapture(event.pointerId);
};
$('headingArrows').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  const column = headingLayout[selectedColumn];
  column.x = clamp(column.x+(+button.dataset.dx || 0)*.025,.05,.95);
  column.y = clamp(column.y+(+button.dataset.dy || 0)*.025,.05,.85);
  refreshHeadings();
};
$('headingSize').oninput = () => {
  headingLayout[selectedColumn].size = +$('headingSize').value;
  refreshHeadings();
};
$('arrivalArrows').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  arrivalY = clamp(arrivalY+Number(button.dataset.dy)*.025,.15,.85);
  refreshArrival();
};
$('aspect').onchange = () => { refreshArrival(); refreshHeadings(); updateQualityNote(); };
$('titleOptions').onchange = refreshArrival;
$('englishPlace').oninput = refreshArrival;
function titles(ctx,w,h,time,settings) {
  if (settings.template==='recap') {
    if (time<introSeconds) return;
    const index = Math.min(assets.length-1,Math.floor((time-introSeconds)/settings.seconds));
    tabiTemplates.recapOverlay(ctx,w,h,settings.recap,index);
    if (time>=settings.total-1.2) arrivalTitle(ctx,w,h,settings.arrival);
    return;
  }
  if (time>=introSeconds) arrivalTitle(ctx,w,h,settings.arrival);
  else if (settings.template==='standard' && settings.headings) globeHeadings(ctx,w,h,settings.headings);
}
const exportFPS = 30;
// 書き出しの画質(標準1080p/高画質2K/4K)。1080pを超える画質は、その画素数に合うH.264の規格レベル(5.0/5.1)を指定する。
const qualities = {
  1080:{size:[1080,1920],codec:'avc1.420028',bitrate:11000000,cost:1},
  1440:{size:[1440,2560],codec:'avc1.420032',bitrate:20000000,cost:1.8},
  2160:{size:[2160,3840],codec:'avc1.420033',bitrate:36000000,cost:4}
};
function exportQuality() { return qualities[$('quality').value] || qualities[1080]; }
function encoderConfig(quality,width,height) {
  return {codec:quality.codec,width,height,bitrate:quality.bitrate,framerate:exportFPS,
    latencyMode:'quality',avc:{format:'avc'}};
}
// 端末が縦・横とも書き出せない画質は選べないようにする
async function checkQualities() {
  for (const [key,quality] of Object.entries(qualities)) {
    if (key==='1080') continue;
    const [short,long] = quality.size;
    let supported = false;
    try {
      supported = !!window.VideoEncoder && typeof Mp4Muxer !== 'undefined'
        && (await VideoEncoder.isConfigSupported(encoderConfig(quality,short,long))).supported
        && (await VideoEncoder.isConfigSupported(encoderConfig(quality,long,short))).supported;
    } catch {}
    const option = $('quality').querySelector('option[value="'+key+'"]');
    option.disabled = !supported;
    if (!supported) option.textContent += '(非対応)';
  }
  if ($('quality').selectedOptions[0]?.disabled) $('quality').value = '1080';
  updateQualityNote();
}
function updateQualityNote() {
  const quality = exportQuality();
  const recap = $('template')?.value==='recap';
  const seconds = (recap ? tabiTemplates.RECAP_INTRO : $('template')?.value==='route' ? tabiTemplates.ROUTE_SECONDS : 4) + assets.length*(recap ? tabiTemplates.RECAP_SECONDS : +$('seconds').value);
  const megabytes = Math.max(1,Math.round(quality.bitrate*seconds/8/1e6));
  const [short,long] = quality.size;
  const size = $('aspect').value==='v' ? short+'×'+long : long+'×'+short;
  $('qualityNote').textContent = size+'・容量は最大約'+megabytes+'MB'
    + (quality.cost>1 ? '・作成時間は標準の約'+quality.cost+'倍' : '')
    + (quality.size[0]===2160 ? '。端末への負担が大きく、古い端末では作成できないことがあります。' : '');
}
$('quality').onchange = updateQualityNote;
function framePainter(canvas,globe,settings) {
  const {width,height} = canvas;
  const ctx = canvas.getContext('2d',{alpha:false});
  // 地球から旅先に降り立った画から、最初の素材へはっきり切り替える(社長の指示で溶け込みはやめた)
  const draw = (time,source,framing) => {
    if (time<introSeconds) globe(ctx,width,height,time/introSeconds);
    else {
      ctx.fillStyle = '#121221';
      ctx.fillRect(0,0,width,height);
      crop(ctx,source,width,height,framing);
    }
    titles(ctx,width,height,time,settings);
  };
  return draw;
}
function requireForeground() {
  if (document.hidden) throw new Error('画面を開いたまま、もう一度作成してください。');
}
async function encodeMP4(canvas,draw,seconds,total) {
  if (!window.VideoEncoder || !window.VideoFrame || typeof Mp4Muxer === 'undefined') return;
  const {width,height} = canvas;
  const config = encoderConfig(exportQuality(),width,height);
  if (!(await VideoEncoder.isConfigSupported(config)).supported) return;
  const muxer = new Mp4Muxer.Muxer({target:new Mp4Muxer.ArrayBufferTarget(),
    video:{codec:'avc',width,height,frameRate:exportFPS},fastStart:'in-memory'});
  let failure;
  const encoder = new VideoEncoder({
    output(chunk,metadata) {
      try { muxer.addVideoChunk(chunk,metadata); }
      catch (error) { failure ??= error; }
    },
    error(error) { failure ??= error; }
  });
  const count = Math.round(total*exportFPS);
  let lastYield = performance.now();
  let current, sceneStarted = 0, currentIndex = -1, queueStarted;
  try {
    encoder.configure(config);
    for (let index=0;index<count;index++) {
      requireForeground();
      if (failure) throw failure;
      const time = index/exportFPS;
      if (time<introSeconds) draw(time);
      else {
        const assetIndex = Math.min(assets.length-1,Math.floor((time-introSeconds)/seconds));
        const asset = assets[assetIndex];
        const stepping = currentIndex !== assetIndex;
        if (stepping) {
          if (current) releaseSource(current.source);
          current = undefined;
          current = await openScene(asset,seconds,canvas);
          currentIndex = assetIndex;
          sceneStarted = performance.now();
        }
        const {source,start} = current;
        if (asset.isVideo) {
          const offset = time-introSeconds-assetIndex*seconds;
          const lastFrame = Math.max(start,source.duration-1/exportFPS);
          await seekToFrame(source,Math.min(lastFrame,start+offset),1800,8);
          if (performance.now()-sceneStarted > 3500+seconds*1500) {
            throw new Error('動画フレームの取得が遅いため、互換モードに切り替えます。');
          }
        }
        if (stepping || asset.isVideo) draw(time,source,currentFraming(asset));
      }
      const timestamp = Math.round(index*1000000/exportFPS);
      const next = Math.round((index+1)*1000000/exportFPS);
      const frame = new VideoFrame(canvas,{timestamp,duration:next-timestamp});
      try { encoder.encode(frame,{keyFrame:index%(exportFPS*2)===0}); }
      finally { frame.close(); }
      queueStarted = performance.now();
      while (encoder.encodeQueueSize>6 && !failure) {
        requireForeground();
        if (performance.now()-queueStarted>6000) throw new Error('動画のエンコードに時間がかかっています。');
        await sleep(8);
      }
      if (performance.now()-lastYield>=100) {
        $('progress').value = (index+1)/count;
        await sleep(0);
        lastYield = performance.now();
      }
    }
    await waitForExport(encoder.flush(),10000);
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([muxer.target.buffer],{type:'video/mp4'});
  } finally {
    if (current) releaseSource(current.source);
    if (encoder.state !== 'closed') encoder.close();
  }
}
async function waitForExport(result,timeout) {
  let timer;
  try {
    return await Promise.race([result,new Promise((resolve,reject) => {
      timer = setTimeout(() => reject(new Error('動画処理に時間がかかっています。')),timeout);
    })]);
  } finally { clearTimeout(timer); }
}
async function record() {
  const template = plusTemplate();
  const settings = {template,seconds:template==='recap' ? tabiTemplates.RECAP_SECONDS : +$('seconds').value,
    headings:$('headings').checked ? headingSettings() : null,arrival:arrivalSettings()};
  const c = document.createElement('canvas');
  const quality = exportQuality();
  const [short,long] = quality.size;
  [c.width,c.height] = $('aspect').value==='v' ? [short,long] : [long,short];
  let globe;
  if (template==='route') {
    $('status').textContent = '地図を読み込んでいます…';
    introSeconds = tabiTemplates.ROUTE_SECONDS;
    globe = tabiTemplates.routePainter(await tabiTemplates.prepareRoute(routeOrigin,destination,c.width,c.height));
  } else if (template==='recap') {
    introSeconds = tabiTemplates.RECAP_INTRO;
    settings.recap = await tabiTemplates.prepareRecap(assets,destination);
    globe = tabiTemplates.recapIntro(settings.recap);
  } else {
    introSeconds = 4;
    const aerial = await prepareSatellite(destination);
    globe = satelliteRenderer(destination,aerial);
  }
  const total = introSeconds + assets.length*settings.seconds;
  settings.total = total;
  let draw = framePainter(c,globe,settings);
  const caption = '';
  $('status').textContent = '動画を合成しています… この画面を開いたままお待ちください。';
  const thumbnail = assets[0].thumbnail || (() => {
    const poster = document.createElement('canvas');
    poster.width = 240;
    poster.height = 180;
    globe(poster.getContext('2d'),poster.width,poster.height,0);
    return poster.toDataURL('image/jpeg',.82);
  })();
  try {
    const blob = await encodeMP4(c,draw,settings.seconds,total);
    if (blob?.size) return {blob,caption,thumbnail};
  } catch {
    requireForeground();
    $('progress').value = 0;
  }
  $('status').textContent = '互換モードで動画を合成しています…';
  const downgraded = quality !== qualities[1080];
  if (downgraded) {
    // 互換モード(録画方式)は高い画質に追いつかないため、標準の大きさで作る
    [c.width,c.height] = $('aspect').value==='v' ? [1080,1920] : [1920,1080];
    draw = framePainter(c,globe,settings);
    $('status').textContent = '互換モード(標準画質)で動画を合成しています…';
  }
  const blob = await recordCompatible(c,draw,settings.seconds,total);
  return {blob,caption,thumbnail,downgraded};
}
async function recordCompatible(canvas,draw,seconds,total) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error('この環境は動画生成に対応していません。');
  const mp4 = ['video/mp4;codecs=avc1.420028','video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  const webm = ['video/webm;codecs=vp9','video/webm'].find(type => MediaRecorder.isTypeSupported(type));
  const mimeType = mp4 || (!native && webm);
  if (!mimeType) throw new Error('この環境では対応する動画形式を書き出せません。');
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  const canRequestFrame = typeof track.requestFrame === 'function';
  const recordingStream = canRequestFrame ? stream : canvas.captureStream(exportFPS);
  try {
    const recorder = new MediaRecorder(recordingStream,{mimeType,videoBitsPerSecond:11000000});
    const parts = [];
    const output = new Promise((resolve,reject) => {
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onerror = event => reject(event.error || new Error('動画の作成に失敗しました'));
      recorder.onstop = () => resolve(new Blob(parts,{type:recorder.mimeType}));
    });
    output.catch(() => {});
    function capture(time,source,framing) {
      draw(time,source,framing);
      if (canRequestFrame) track.requestFrame();
    }
    async function section(offset,duration,source,framing) {
      const start = performance.now();
      let lastFrame = 0;
      while (true) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        requireForeground();
        const elapsed = (performance.now()-start)/1000;
        if (elapsed>=duration) return;
        const frame = Math.floor(elapsed*exportFPS);
        if (lastFrame===frame) continue;
        lastFrame = frame;
        const time = offset+frame/exportFPS;
        capture(time,source,framing);
        $('progress').value = time/total;
      }
    }
    capture(0);
    recorder.start();
    try {
      await section(0,introSeconds);
      for (const [index,asset] of assets.entries()) {
        requireForeground();
        recorder.pause();
        const {source} = await openScene(asset,seconds,canvas);
        try {
          const offset = introSeconds+index*seconds;
          requireForeground();
          if (asset.isVideo) await waitForExport(source.play(),4000);
          recorder.resume();
          const framing = currentFraming(asset);
          capture(offset,source,framing);
          await section(offset,seconds,source,framing);
        } finally {
          releaseSource(source);
        }
      }
    } finally {
      if (recorder.state !== 'inactive') recorder.stop();
    }
    const blob = await waitForExport(output,12000);
    if (!blob.size) throw new Error('動画データが空です。');
    return blob;
  } finally {
    for (const capture of new Set([stream,recordingStream])) capture.getTracks().forEach(track => track.stop());
  }
}

function clearPreview() {
  $('player').pause();
  $('player').removeAttribute('src');
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = undefined;
  movie = undefined;
  shareFile = opening = undefined;
  for (const id of ['player','save','saved','captionPanel','shareVideo']) $(id).hidden = true;
  $('imageryCaption').value = '';
  $('captionNotice').textContent = '';
}
async function render() {
  if (rendering || assets.length<5 || assets.some(asset => !asset.ready)) return;
  if (plusTemplate()==='route' && !routeOrigin) { notice('ルート地図の出発地を選んでください。'); $('routeFields').scrollIntoView({block:'center'}); return; }
  rendering = true;
  clearPreview();
  show('preview');
  $('backSettings').disabled = true;
  $('status').textContent = '動画を作成中… この画面を開いたままお待ちください。';
  $('progress').value = 0;
  $('progress').hidden = false;
  try {
    const {blob,caption,thumbnail,downgraded} = await record();
    movie = blob;
    $('imageryCaption').value = caption;
    $('captionPanel').hidden = !caption;
    previewURL = URL.createObjectURL(movie);
    $('player').src = previewURL;
    $('player').hidden = false;
    $('save').textContent = native ? 'アルバムに保存' : (movie.type.includes('mp4') ? 'MP4をダウンロード':'WebMをダウンロード');
    $('status').textContent = downgraded ? 'この素材では選んだ画質で作れなかったため、標準画質(互換モード)で作りました。' : '';
    const createdAt = Date.now();
    const id = crypto.randomUUID?.() ?? createdAt+'-'+Math.random();
    try {
      await videoHistory.add({id,name:destination.name,createdAt,caption,thumbnail},blob);
      const photos = assets.map(asset => asset.thumbnail).filter(isOpeningImage).slice(0,10);
      opening = {id,frames:photos.length ? photos : [thumbnail]};
    } catch {
      $('status').textContent = 'この動画を履歴に追加できませんでした。端末への保存はできます。';
    }
    $('save').hidden = false;
    shareFile = shareableFile(movie);
    $('shareVideo').hidden = !shareFile;
  } catch (error) {
    $('status').textContent = error.message || '動画を作成できませんでした。';
  } finally {
    $('exportDecoder').replaceChildren();
    rendering = false;
    $('progress').hidden = true;
    $('backSettings').disabled = false;
  }
}
$('render').onclick = render;
// ---- テンプレート(旅シネマ Plus。試作・日本国内向け) ----
// Plus のテンプレートは購入コードが有効なときだけ選べる。それ以外は標準として作る。
function plusTemplate() {
  const value = $('template').value;
  return value!=='standard' && window.tabiPlus?.active() ? value : 'standard';
}
function refreshTemplate() {
  const plus = !!window.tabiPlus?.active();
  for (const option of $('template').options) if (option.value!=='standard') option.disabled = !plus;
  if (!plus) $('template').value = 'standard';
  // 販売開始(PLUS_CONFIG.enabled)までは、Plus が有効な人(テスト用の購入コードを含む)にだけテンプレートの選択を出す
  $('templateCard').hidden = !(plus || window.tabiPlus?.salesOpen?.());
  const template = plusTemplate();
  $('routeFields').hidden = template!=='route';
  $('secondsField').hidden = template==='recap';
  $('headingsCard').hidden = template!=='standard';
  $('templateNote').textContent = {
    standard:'宇宙から地球が旅先へ近づいていきます。'+(plus ? '' : 'ルート地図・リキャップは旅シネマ Plus で使えます。'),
    route:'旅シネマ Plus・出発地から旅先まで、地図の上を飛行機が進みます(日本国内)。',
    recap:'旅シネマ Plus・写真・動画を0.4秒ずつテンポよくつなぎ、日付を重ねます。'
  }[template];
  if (template==='route') $('originName').textContent = routeOrigin ? '出発地: '+[routeOrigin.name,routeOrigin.region].filter(Boolean).join('　') : '出発地を検索して選んでください。';
  updateQualityNote();
  updateMediaCounts();
  showVideoCuts();
}
$('template').addEventListener('change',refreshTemplate);
// 出発地の検索。続けて検索したときは前の検索を止め、古い結果で上書きしない
let originRequest, originNumber = 0;
$('originSearch').onsubmit = async event => {
  event.preventDefault();
  const query = $('originQuery').value.trim();
  if (!query) return;
  const box = $('originResults');
  originRequest?.abort();
  const controller = new AbortController();
  originRequest = controller;
  const number = ++originNumber;
  box.textContent = '検索中…';
  const timer = setTimeout(() => controller.abort(),7000);
  let items = [], failed = false;
  try { items = await findPlaces(query,controller.signal); } catch { failed = true; }
  finally { clearTimeout(timer); }
  if (number !== originNumber) return;
  originRequest = undefined;
  const lower = query.toLowerCase();
  const offline = samples.filter(item => [item.name,item.region,...(titleNames[item.name] || [])]
    .some(value => value && value.toLowerCase().includes(lower)));
  const matches = mergePlaces([...offline,...items]).filter(item => isJapanDestination(item));
  box.replaceChildren();
  for (const item of matches.slice(0,8)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'result';
    button.textContent = [item.name,item.region].filter(Boolean).join('　');
    button.onclick = () => {
      routeOrigin = item;
      box.replaceChildren();
      refreshTemplate();
    };
    box.append(button);
  }
  if (failed || !matches.length) {
    const status = document.createElement('p');
    status.className = 'muted';
    status.textContent = failed
      ? 'オンライン検索を利用できません。'+(matches.length ? '同梱の地名から選べます。' : '通信できる場所でもう一度お試しください。')
      : '国内の候補が見つかりませんでした。別の言い方で検索してください。';
    box.append(status);
  }
};
$('copyCaption').onclick = () => copyCredit('imageryCaption','captionNotice');
async function copyCredit(fieldId,statusId) {
  const field = $(fieldId);
  const value = field.value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    if (field.value === value) $(statusId).textContent = '出典をコピーしました。';
  } catch {
    if (field.value !== value) return;
    field.focus();
    field.select();
    $(statusId).textContent = '選択した出典をコピーしてください。';
  }
}
$('rotate').onclick = () => { $('aspect').value = $('aspect').value==='v'?'h':'v'; render(); };
function saveOpening() {
  if (!opening) return true;
  try { localStorage.setItem(openingKey,JSON.stringify(opening)); }
  catch { return false; }
  return true;
}
function startNativeSave(blob,fromHistory) {
  if (nativeSave) return;
  const status = $(fromHistory?'historyDetailStatus':'status');
  if (blob.size > 160000000) {
    status.textContent = 'この動画はアルバムへ保存できる容量を超えています。';
    return;
  }
  nativeSave = {blob,fromHistory};
  for (const id of fromHistory ? ['historySave','historyDetailBack','historyDelete'] : ['save','backSettings','rotate','done']) {
    $(id).disabled = true;
  }
  status.textContent = 'アルバムに保存中…';
  native.postMessage({type:'save',size:blob.size});
}
window.tabiSaved = (ok, message) => {
  const fromHistory = nativeSave?.fromHistory;
  nativeSave = undefined;
  if (fromHistory) {
    $('historySave').disabled = $('historyDetailBack').disabled = $('historyDelete').disabled = false;
    $('historyDetailStatus').textContent = ok ? 'アルバムに保存しました。' : message || '保存できませんでした。';
    return;
  }
  $('save').disabled = false;
  $('backSettings').disabled = false;
  $('rotate').disabled = $('done').disabled = false;
  if (!ok) {
    $('status').textContent = message || '保存できませんでした。';
    return;
  }
  finishExport(native ? 'アルバムに保存しました。' : 'ダウンロードを開始しました。');
};
function finishExport(message) {
  const retained = saveOpening();
  $('status').textContent = message + (retained ? '' : ' 起動用写真を保持できませんでした。');
  $('rotate').textContent = $('aspect').value==='v'?'横版も作る':'縦版も作る';
  $('saved').hidden = false;
}
$('shareVideo').onclick = async () => {
  if (!shareFile) return;
  const file = shareFile;
  const button = $('shareVideo');
  button.disabled = true;
  try {
    await navigator.share({files:[file]});
    if (shareFile === file) finishExport('動画を共有メニューに渡しました。');
  } catch (error) {
    if (shareFile === file && error.name !== 'AbortError') {
      $('status').textContent = '共有できませんでした。ダウンロードをお試しください。';
    }
  } finally {
    button.disabled = false;
  }
};
window.tabiMovieChunk = async (offset,length) => {
  const slice = nativeSave?.blob.slice(offset,offset+length);
  if (!slice) throw new Error('保存する動画がありません。');
  const bytes = new Uint8Array(await slice.arrayBuffer());
  let raw = '';
  for (let i=0;i<bytes.length;i+=8192) raw += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
};
$('save').onclick = () => {
  if (!movie) return;
  if (native) {
    startNativeSave(movie,false);
  } else {
    downloadMovie(movie,previewURL);
    window.tabiSaved(true);
  }
};
$('done').onclick = () => {
  clearPreview();
  for (const asset of assets) releaseAsset(asset);
  assets = [];
  $('importNotice').textContent = $('orderNotice').textContent = '';
  destination = undefined;
  placeRequest?.abort();
  placeRequest = undefined;
  ++requestNumber;
  $('search').reset();
  $('results').replaceChildren();
  $('place').hidden = true;
  $('aspect').value = 'v';
  arrivalY = .5;
  selectedColumn = 'right';
  headingLayout = defaultHeadings();
  headingGlobe = headingPlace = undefined;
  document.querySelector('input[name=arrivalStyle][value=center]').checked = true;
  $('seconds').value = '1';
  $('quality').value = '1080';
  $('headings').checked = false;
  $('headingFields').hidden = true;
  $('titleRight').value = '一度は訪れたい';
  $('titleLeft').value = '';
  // テンプレートも標準に戻す(前回のルート地図・リキャップのまま次の動画が始まらないように)。
  // 選んだ出発地は残す(同じ場所から出かけることが多いため)。検索欄と候補は消す
  $('template').value = 'standard';
  originRequest?.abort();
  originRequest = undefined;
  ++originNumber;
  $('originQuery').value = '';
  $('originResults').replaceChildren();
  media();
  show('home');
};
// 素材を選んだあと、保存する前に再読み込みやタブを閉じる操作をしたら確認を出す(選んだ素材は端末内にしか無いため)。
window.addEventListener('beforeunload',event => {
  if (!rendering && !(assets.length && $('saved').hidden)) return;
  event.preventDefault();
  event.returnValue = '';
});
window.addEventListener('popstate',() => {
  backGuard = false;
  if (deleteDialog.open) {
    if (!deleteConfirm.disabled) deleteDialog.close();
    armBackGuard();
    return;
  }
  if (clipDialog.open) {
    clipDialog.close();
    armBackGuard();
    return;
  }
  const current = stages.find(id => !$(id).hidden);
  if (!current || current === 'home') return;
  const back = $(current).querySelector('.back');
  if (rendering || nativeSave || !back || back.disabled) {
    armBackGuard();
    notice(rendering ? '動画の作成中です。完成までこの画面でお待ちください。' : '');
    return;
  }
  back.click();
});
media();
checkQualities();
