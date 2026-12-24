import {esc,flat,src,assets,displayTitle,cover,dateText,essay,move,validate,validSlug,photoPath,site} from './model.js';
import {client,publish} from './publish.js';

const $=id=>document.getElementById(id);
const html=(id,s)=>$(id).innerHTML=s;
const text=(id,s)=>$(id).textContent=s;
const on=(id,fn)=>$(id).onclick=fn;
const types={p:'文字',heading:'標題',image:'圖片',quote:'引言',link:'連結',columns:'雙欄',rule:'分隔線',space:'空白行'};
const fields=['title','short','category','date','summary'];
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
const uid=()=>crypto.randomUUID();
const block=type=>type==='columns'?{type,cells:[[],[]]}:type==='image'?{type,src:''}:type==='link'?{type,text:'',url:''}:{type,text:''};
let catalog={version:1,revision:0,posts:[]},post,media={},drafts=new Map(),db,active,dirty=false,saving,serial=0,saveTimer,toastTimer,undo,filesBusy=false;
function toast(s) {
  clearTimeout(toastTimer); text('notice',s); $('notice').hidden=false;
  toastTimer=setTimeout(()=>$('notice').hidden=true,4200);
}
function message(subject,body,callback,url) {
  text('subject',subject);text('explain',body);text('ok',callback?'確定捨棄':'確定');
  $('visit').hidden=!url;
  if(url){$('visit').href=url;text('visit','開啟文章 ↗')}
  on('ok',()=>{$('message').close();callback?.()});
  $('message').showModal();
}
document.querySelectorAll('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close());
function storage() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('ching-column-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('work');
    req.onsuccess=()=>{db=req.result;resolve()};
    req.onerror=reject;
    req.onblocked=reject;
  });
}
function store(action) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('work','readwrite'),req=action(tx.objectStore('work'));
    tx.oncomplete=()=>resolve(req?.result);tx.onabort=tx.onerror=reject;
  });
}
function changed() {
  dirty=true;serial++;text('state','編輯中…');
  clearTimeout(saveTimer);saveTimer=setTimeout(()=>save(),500);
}
function record(){
  const used={};
  for(const s of assets(post)) if(media[s]) used[s]=media[s];
  return {format:1,post:structuredClone(post),media:used,time:Date.now()};
}
async function save(force=false) {
  if(!post || (!dirty&&!force)) return true;
  clearTimeout(saveTimer);
  if(saving){await saving;if(!dirty&&!force)return true}
  const v=serial,d=record();
  drafts.set(post.slug,d);lists();
  saving=store(s=>s.put(d,d.post.slug)).then(()=>{
    if(v===serial){dirty=false;text('state','已存於本機')}
    return true;
  }).catch(()=>{
    text('state','未能儲存');toast('瀏覽器無法儲存，請用「•••」匯出草稿備份。');return false;
  });
  const done=await saving;saving=null;return done;
}
window.addEventListener('beforeunload',e=>{if(dirty||filesBusy){e.preventDefault();e.returnValue=''}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)save()});
function lists(){
  function item(p,local){
    const pic=cover(p),file=src(pic,local?.media),chosen=p.slug===post?.slug && Boolean(local)===drafts.has(p.slug);
    const date=local?new Date(local.time).toLocaleDateString('zh-TW'):dateText(p.date);
    return '<button class="item'+(chosen?' selected':'')+'" data-slug="'+esc(p.slug)+'" title="'+esc(p.title)+'">'+
      (file?'<img src="'+esc(file)+'" alt="">':'<i>¶</i>')+'<span>'+esc(displayTitle(p))+'<small>'+esc(date)+' · '+esc(p.category||'隨筆')+'</small></span></button>';
  }
  const local=[...drafts.values()].sort((a,b)=>b.time-a.time);
  text('count',local.length);text('total',catalog.posts.length);
  html('drafts',local.map(d=>item(d.post,d)).join('')||'<div class="empty">開始編輯後，草稿會自動儲存在這個瀏覽器。</div>');
  html('posts',catalog.posts.map(p=>item(p)).join('')||'<div class="empty">尚未取得已發布文章。</div>');
}
function showSide(open){document.body.classList.toggle('showSide',open);$('shade').hidden=!open}
on('openSide',()=>showSide(true));on('closeSide',()=>showSide(false));on('shade',()=>showSide(false));
function resize(t) {t.style.height='auto';t.style.height=t.scrollHeight+'px'}
function sizes(){document.querySelectorAll('textarea').forEach(resize)}
window.addEventListener('resize',sizes);
function settings(open) {
  $('settings').hidden=!open;$('options').setAttribute('aria-expanded',String(open));if(open){showCover();sizes()}
}
function showCover(){
  const url=src(cover(post),media);
  html('cover',(url?'<img alt="" src="'+esc(url)+'">':'')+'<span>'+(url?'更換封面':'＋ 選取封面')+'</span>');
  $('resetCover').hidden=!post.cover;
}
function load(p,images={}) {
  clearTimeout(saveTimer);
  post=structuredClone(p);media={...images};active=null;undo=null;dirty=false;serial++;
  $('paper').hidden=false;showSide(false);settings(false);
  for(const f of fields) $(f).value=post[f];
  text('state',drafts.has(post.slug)?'本機草稿':post.sha?'已發布':'新文章');
  text('publish',post.sha?'更新 ↗':'發布 ↗');
  lists();render();window.scrollTo(0,0);
}
async function ready(){if(filesBusy){toast('圖片處理中，請稍候。');return false}return save()}
async function openPost(slug) {
  if(!await ready())return;
  const d=drafts.get(slug),p=d?.post||catalog.posts.find(q=>q.slug===slug);
  load(p,d?.media);
}
for(const key of ['drafts','posts']) $(key).onclick=e=>{
  const node=e.target.closest('[data-slug]');if(node)openPost(node.dataset.slug);
};
function create(){
  load({title:'',category:'隨筆',short:'',date:dateNow(),summary:'',cover:'',slug:'post-'+uid().slice(0,12),blocks:[block('p')]});
  $('title').focus();
}
on('create',async()=>{if(await ready())create()});
on('save',async()=>{if(await save(true))toast('草稿已存到這個瀏覽器。')});
for(const f of fields) $(f).oninput=e=>{
  post[f]=e.target.value;changed();
  if(e.target.tagName==='TEXTAREA')resize(e.target);
  if(f==='date') document.querySelectorAll('.dateValue').forEach(t=>t.textContent=dateText(post.date));
};
$('title').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();const t=$('blocks').querySelector('textarea');if(t)t.focus();else insert('p',post.blocks,0)}};
on('options',()=>settings($('settings').hidden));
on('resetCover',()=>{post.cover='';showCover();changed()});

let refs=[],zones=[];
const handle='<svg viewBox="0 0 16 24" aria-hidden="true">'+[5,12,19].map(y=>[4,12].map(x=>'<circle cx="'+x+'" cy="'+y+'" r="1.9"/>').join('')).join('')+'</svg>';
function draw(list,root=false){
  const zone=zones.push(list)-1;
  const rows=list.map((b,i)=>{
    const id=refs.push({list,i,b})-1;
    let body='';
    if(b.type==='columns')body='<div class="cells">'+b.cells.map(c=>draw(c)).join('')+'</div>';
    else if(b.type==='image'){
      const img=src(b.src,media);
      body='<button class="picture" data-do="image">'+(img?'<img alt="'+esc(b.alt)+'" src="'+esc(img)+'"><span>更換圖片</span>':'＋ 選擇圖片')+'</button>'+
        '<input data-key="caption" aria-label="圖片說明" placeholder="加入圖片說明…" value="'+esc(b.caption)+'">';
    } else if(b.type==='rule')body='<hr>';
    else if(b.type==='date')body='<div class="dateValue">'+esc(dateText(post.date))+'</div>';
    else if(b.type!=='space'){
      const placeholder={p:'開始寫作，或輸入 / 選擇區塊…',quote:'在這裡輸入引言',heading:'段落標題',link:'連結文字'}[b.type];
      body='<textarea class="bodytext" data-key="text" rows="1" aria-label="'+types[b.type]+'" placeholder="'+placeholder+'">'+esc(b.text)+'</textarea>';
      if(b.type==='link')body+='<input class="url" data-key="url" aria-label="連結網址" type="url" placeholder="https://…" value="'+esc(b.url)+'">';
    }
    return '<div class="row '+b.type+'" data-id="'+id+'"><div class="handles"><button class="plus" data-do="plus" title="在下方新增">＋</button><button class="grip" data-do="grip" title="拖曳排序，點按開啟選單" aria-label="調整'+(types[b.type]||'日期')+'區塊">'+handle+'</button></div>'+body+'</div>';
  }).join('');
  return '<div data-zone="'+zone+'" class="'+(root?'root':'cell')+'">'+rows+(root?'':'<button class="cellAdd" data-do="cell">＋ 加入區塊</button>')+'</div>';
}
function render(focus,caret){
  refs=[];zones=[];html('blocks',draw(post.blocks,true));sizes();
  if(!$('settings').hidden)showCover();
  const id=refs.findIndex(r=>r.b===focus);
  if(id<0){active=null;return}
  active=focus;
  const row=$('blocks').querySelector('[data-id="'+id+'"]');
  const el=row.querySelector('textarea, input:not([type=file])');
  if(el){el.focus({preventScroll:true});if(caret!=null)el.setSelectionRange(caret,caret)}
  row.scrollIntoView({block:'nearest'});
}
const ref=node=>refs[node.closest('[data-id]')?.dataset.id];
const zone=node=>zones[node.closest('[data-zone]')?.dataset.zone];
$('blocks').onfocusin=e=>{if(ref(e.target))active=ref(e.target).b};
$('blocks').oninput=e=>{
  const t=e.target,b=ref(t)?.b;if(!b||!t.dataset.key)return;
  b[t.dataset.key]=t.value;if(t.tagName==='TEXTAREA')resize(t);changed();
};
function history(){undo=structuredClone(post.blocks)}
function restore(){if(undo){const prev=undo;history();post.blocks=prev;changed();render();toast('已還原上一次區塊操作。')}}
function act(f,focus,caret){history();f();changed();render(focus,caret)}
function menu(anchor,options) {
  const el=$('menu'),box=anchor.getBoundingClientRect();
  el.replaceChildren();
  for(const [label,fn] of options.filter(Boolean)){
    const btn=document.createElement('button');btn.textContent=label;
    if(label.startsWith('刪除')||label.startsWith('捨棄'))btn.className='danger';
    btn.onclick=()=>{el.hidden=true;fn()};el.append(btn);
  }
  el.hidden=false;
  el.style.left=Math.max(6,Math.min(innerWidth-el.offsetWidth-8,box.left))+'px';
  el.style.top=Math.max(6,Math.min(innerHeight-el.offsetHeight-8,box.bottom+3))+'px';
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menu'))$('menu').hidden=true});
window.addEventListener('scroll',()=>$('menu').hidden=true);
function insert(type,list,i,replace=false){
  if(type==='image')return pick(list,i,replace);
  const b=block(type);act(()=>list.splice(i,replace?1:0,b),b,0);
}
function addMenu(btn,list,i,replace=false) {
  menu(btn,Object.entries(types).filter(([type])=>list===post.blocks||type!=='columns').map(([type,name])=>[name,()=>insert(type,list,i,replace)]));
}
function blockMenu(btn,{list,i,b}){
  const normal=['p','heading','quote'].includes(b.type);
  menu(btn,[
    ['＋ 在下方新增',()=>addMenu(btn,list,i+1)],
    i>0 && ['↑ 上移',()=>act(()=>move(list,i,list,i-1),b)],
    i<list.length-1 && ['↓ 下移',()=>act(()=>move(list,i,list,i+2),b)],
    b.type==='columns'&&['交換左右欄',()=>act(()=>b.cells.reverse(),b)],
    b.type==='columns'&&['轉成單欄',()=>act(()=>list.splice(i,1,...b.cells.flat()))],
    normal && ['轉換文字樣式',()=>menu(btn,['p','heading','quote'].map(t=>[types[t],()=>act(()=>b.type=t,b)]))],
    b.type==='p' && [b.indent?'取消首行縮排':'首行縮排',()=>act(()=>b.indent=!b.indent,b)],
    b.type==='image' && b.src && ['設為文章封面',()=>{post.cover=b.src;settings(true);changed();toast('已設定封面')}],
    b.type==='image' && b.src && ['編輯替代文字',()=>{const alt=prompt('替代文字，供螢幕閱讀器使用',b.alt||'');if(alt!==null)act(()=>b.alt=alt)}],
    b.type!=='date' && ['複製區塊',()=>act(()=>list.splice(i+1,0,structuredClone(b)))],
    ['刪除區塊',()=>{act(()=>list.splice(i,1));toast('已刪除，可在「•••」還原。')}]
  ]);
}
$('blocks').onclick=e=>{
  const btn=e.target.closest('button');if(!btn)return;
  const r=ref(btn),list=zone(btn);
  switch(btn.dataset.do){
    case 'cell':return addMenu(btn,list,list.length);
    case 'plus':return addMenu(btn,list,r.i+1);
    case 'image':return pick(list,r.i,true);
    case 'grip':if(!suppress)blockMenu(btn,r);break;
  }
};
on('append',()=>addMenu($('append'),post.blocks,post.blocks.length));
$('tools').onclick=e=>{
  const type=e.target.closest('button')?.dataset.add;if(!type)return;
  const r=refs.find(r=>r.b===active && (type!=='columns'||r.list===post.blocks)) || (post.blocks.length===1 && post.blocks[0].type==='p'&&!post.blocks[0].text ? refs[0]:null);
  const replace=r?.b.type==='p'&&!r.b.text;
  insert(type,r?.list||post.blocks,r?r.i+(replace?0:1):post.blocks.length,replace);
};
$('blocks').onkeydown=e=>{
  const t=e.target;if(t.tagName!=='TEXTAREA'||e.isComposing)return;
  const {list,i,b}=ref(t),a=t.selectionStart,z=t.selectionEnd;
  if(e.key==='/'&&!b.text){e.preventDefault();addMenu(t,list,i,true)}
  if(e.key==='Enter'&&!e.shiftKey && b.type!=='link'){
    e.preventDefault();const n=block('p');n.text=b.text.slice(z);
    act(()=>{b.text=b.text.slice(0,a);list.splice(i+1,0,n)},n,0);
  }
  if(e.key==='Backspace'&&!a&&!z&&i>0&&b.type==='p' && list[i-1].type==='p'){
    e.preventDefault();const prev=list[i-1],at=prev.text.length;
    act(()=>{prev.text+=b.text;list.splice(i,1)},prev,at);
  }
};
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){$('menu').hidden=true;showSide(false);stopDrag()}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save(true)}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='b'&&e.target.classList.contains('bodytext')){
    e.preventDefault();const t=e.target,a=t.selectionStart,z=t.selectionEnd;
    t.setRangeText('**'+t.value.slice(a,z)+'**',a,z);t.setSelectionRange(a+2,z+2);t.dispatchEvent(new Event('input',{bubbles:true}));
  }
});

// A drag always moves a single block. Columns may contain any non-column block.
let drag=null,suppress=false;
const marker=document.createElement('div');marker.id='marker';marker.hidden=true;document.body.append(marker);
function dropAt(x,y,rootOnly=false) {
  const hit=document.elementFromPoint(x,y),root=$('blocks').firstElementChild;
  const target=(!rootOnly&&hit?.closest('.cell'))||root;
  const rows=[...target.children].filter(c=>c.hasAttribute('data-id'));
  let pos=rows.findIndex(r=>{const box=r.getBoundingClientRect();return y<box.top+box.height/2});
  if(pos===-1)pos=rows.length;
  const box=(rows[pos]||rows.at(-1)||target).getBoundingClientRect();
  const top=rows[pos]||!rows.length?box.top:box.bottom;
  Object.assign(marker.style,{left:box.left+'px',width:box.width+'px',top:top+'px'});
  marker.hidden=false;
  return {list:zone(target),pos};
}
function follow(){
  if(!drag?.moving)return;
  const {x,y,r}=drag;
  if(y<150||y>innerHeight-65)window.scrollBy(0,y<150?-12:12);
  drag.to=dropAt(x,y,r.b.type==='columns'||r.b.type==='date');
  drag.frame=requestAnimationFrame(follow);
}
function stopDrag(){
  if(drag){cancelAnimationFrame(drag.frame);drag.row.classList.remove('dragging')}
  marker.hidden=true;document.body.classList.remove('drag');drag=null;
}
$('blocks').onpointerdown=e=>{
  const grip=e.target.closest('.grip');if(!grip||e.button!==0)return;
  suppress=false;
  drag={r:ref(grip),row:grip.closest('.row'),x:e.clientX,y:e.clientY,id:e.pointerId};
  grip.setPointerCapture(e.pointerId);
};
window.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!drag.moving&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return;
  drag.x=e.clientX;drag.y=e.clientY;
  if(!drag.moving){drag.moving=true;document.body.classList.add('drag');drag.row.classList.add('dragging');follow()}
});
window.addEventListener('pointerup',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const {r,moving}=drag;
  if(moving){
    suppress=true;setTimeout(()=>suppress=false,250);
    const dest=dropAt(e.clientX,e.clientY,r.b.type==='columns'||r.b.type==='date');
    stopDrag();
    if(e.clientX<$('blocks').getBoundingClientRect().left-75||e.clientY<60)return;
    act(()=>move(r.list,r.i,dest.list,dest.pos));
  } else stopDrag();
});
window.addEventListener('pointercancel',stopDrag);
window.addEventListener('blur',stopDrag);

let pending;
function pick(list,i,replace=false,asCover=false){
  pending={list,i,replace,asCover,doc:post};
  $('picker').multiple=!asCover;$('picker').value='';$('picker').click();
}
on('cover',()=>pick(null,0,false,true));
async function photo(file) {
  if(!/^(image\/(jpeg|png|webp|heic|heif))$/i.test(file.type) || file.size>30*1024*1024)throw Error('請選擇 30 MB 以內的 JPG、PNG、WebP 或裝置可讀取的 HEIC。');
  const img=new Image();img.src=URL.createObjectURL(file);
  try{
    await img.decode();
    const scale=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL(['image/png','image/webp'].includes(file.type)?'image/webp':'image/jpeg',.9);
    const ext=/^data:image\/(jpeg|png|webp);base64,/.exec(data)?.[1];
    if(!ext)throw Error();
    const path='images/photo-'+uid()+'.'+(ext==='jpeg'?'jpg':ext);
    media[path]=data;
    return {type:'image',src:path,width:canvas.width,height:canvas.height,alt:'',caption:''};
  } catch {throw Error('瀏覽器無法讀取這張圖片，請轉成 JPG 或 PNG 後再試。')}
  finally{URL.revokeObjectURL(img.src)}
}
async function addPhotos(files,where){
  if(!files.length||filesBusy||where.doc!==post)return;
  const {list,i,replace,asCover}=where;
  filesBusy=true;$('paper').inert=true;$('publish').disabled=true;
  try{
    const photos=[];
    for(const f of files){text('state','處理圖片中…');photos.push(await photo(f))}
    if(asCover){post.cover=photos[0].src;showCover();changed()}
    else {
      if(replace && list[i]?.type==='image')photos[0].caption=list[i].caption||'';
      act(()=>list.splice(i,replace?1:0,...photos));
      active=photos.at(-1);
    }
    toast(asCover?'封面已加入草稿':'已加入 '+photos.length+' 張圖片');
  }catch(err){toast(err.message);text('state','未加入圖片')}
  finally{filesBusy=false;$('paper').inert=false;$('publish').disabled=false}
}
$('picker').onchange=e=>addPhotos([...e.target.files],pending);
document.addEventListener('paste',e=>{
  if(document.querySelector('dialog[open]')||!post||!e.clipboardData.files.length)return;
  e.preventDefault();
  const r=ref(e.target),replace=r?.b.type==='p'&&!r.b.text;
  addPhotos([...e.clipboardData.files],{doc:post,list:r?.list||post.blocks,i:r?r.i+(replace?0:1):post.blocks.length,replace});
});
window.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();if(!post||document.querySelector('dialog[open]'))return;
  if(e.target.closest('#paper'))dropAt(e.clientX,e.clientY);
  else marker.hidden=true;
});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)marker.hidden=true});
window.addEventListener('drop',e=>{
  e.preventDefault();marker.hidden=true;
  if(!post||!e.target.closest('#paper')||document.querySelector('dialog[open]'))return;
  const {list,pos}=dropAt(e.clientX,e.clientY);marker.hidden=true;
  addPhotos([...e.dataTransfer.files],{doc:post,list,i:pos,asCover:!!e.target.closest('#cover')});
});

function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(record())],{type:'application/json'}));
  const a=document.createElement('a');a.download=post.slug+'-draft.json';a.href=url;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function checkBackup(d){
  const fail=()=>{throw Error('草稿內容不完整或格式不相容。')};
  const p=d.post;
  if(d.format!==1||!validSlug(p.slug)||!Array.isArray(p.blocks)||!fields.every(f=>typeof p[f]==='string'))fail();
  if(p.sha!==undefined&&!/^[0-9a-f]{40}$/.test(p.sha))fail();
  if(p.cover&&!photoPath(p.cover))fail();
  for(const b of p.blocks)if(b.type==='columns'&&(!Array.isArray(b.cells)||b.cells.length!==2||!b.cells.every(Array.isArray)))fail();
  for(const b of flat(p.blocks)){
    if(!['date','p','heading','quote','image','link','rule','space'].includes(b.type))fail();
    if(b.src&&!photoPath(b.src))fail();
    for(const key of ['text','url','src','caption','alt'])if(key in b&&typeof b[key]!=='string')fail();
  }
  for(const [name,data] of Object.entries(d.media)){
    if(!photoPath(name)||!/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(data))fail();
  }
}
on('importBtn',()=>{$('backup').value='';$('backup').click()});
$('backup').onchange=async e=>{
  const file=e.target.files[0];if(!file||!await ready())return;
  try{
    const d=JSON.parse(await file.text());checkBackup(d);
    if(drafts.has(d.post.slug)){
      if(!confirm('已有同名草稿。要把匯入的內容另存為一篇新文章嗎？'))return;
      d.post.slug='post-'+uid().slice(0,12);delete d.post.sha;
    }
    load(d.post,d.media);changed();await save();
  }catch{toast('無法讀取，請選擇由此後台匯出的草稿 JSON。')}
};
async function discard(){
  clearTimeout(saveTimer);if(saving)await saving;
  try{await store(s=>s.delete(post.slug))}catch{toast('本機草稿清除失敗。');return}
  drafts.delete(post.slug);
  const p=catalog.posts.find(p=>p.slug===post.slug)||catalog.posts[0];
  if(p)load(p);else create();
}
on('more',()=>menu($('more'),[
  undo&&['還原區塊操作',restore],
  ['匯出草稿（含新圖）',download],
  ['匯入草稿',()=>$('importBtn').click()],
  ['編輯說明',()=>message('編輯說明','按 Enter 新增段落，Shift + Enter 換行。選取文字按 ⌘/Ctrl + B 加上 **粗體**。拖曳 ⠿ 排序或移進雙欄，點 ⠿ 可轉換樣式或設為封面。草稿只存在這台裝置的瀏覽器，清除網站資料前請先匯出。')],
  drafts.has(post.slug)&&['捨棄本機草稿',()=>message('捨棄本機草稿？','此操作會刪除這份草稿及未發布的圖片，已發布的文章會保留。',discard)]
]));

function previewSize(mobile){
  $('review').querySelector('iframe').classList.toggle('phone',mobile);
  $('wide').classList.toggle('active',!mobile);$('narrow').classList.toggle('active',mobile);
}
on('wide',()=>previewSize(false));on('narrow',()=>previewSize(true));
on('preview',()=>{
  const frame=$('review').querySelector('iframe');
  frame.srcdoc='<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><link rel="stylesheet" href="../column/column.css"><body class="essay"><main>'+essay(post,media)+'</main></body></html>';
  $('review').showModal();
});
$('review').onclose=()=>$('review').querySelector('iframe').removeAttribute('srcdoc');
on('publish',async()=>{
  try{validate(post)}catch(err){toast(err.message);return}
  if(!await save(true))return;
  text('confirmTitle',post.title);
  text('address',site+'column/'+post.slug+'.html');
  text('feedback','');$('token').value='';$('auth').showModal();
});
$('auth').onclose=()=>$('token').value='';
$('auth').oncancel=e=>{if($('send').disabled)e.preventDefault()};
on('send',async()=>{
  const token=$('token').value.trim();$('token').value='';
  const lock=val=>{$('send').disabled=val;$('token').disabled=val;$('auth').querySelector('[data-close]').disabled=val};
  lock(true);
  try{
    const slug=post.slug;
    const next=await publish(client(token),post,media,s=>text('feedback',s));
    catalog=next;
    let cached=true;
    try{await store(s=>{s.put({catalog:next},'@published');s.delete(slug)})}catch{cached=false}
    drafts.delete(slug);
    $('auth').close();
    load(next.posts.find(p=>p.slug===slug));
    message('已送出發布','GitHub 已收到文章與首頁更新。網站部署完成後即可看到新版。'+(cached?'':'本機快取未更新，請留意先前的草稿。'),null,site+'column/'+slug+'.html');
  }catch(err){
    text('feedback',err instanceof TypeError||err.name==='TimeoutError'?'連線未完成，請先確認 GitHub 是否已收到更新。草稿仍保留。':err.message);
  }finally{lock(false)}
});
async function start(){
  if(self!==top){document.body.replaceChildren();return}
  let cached;
  try{
    await storage();
    for(const item of await store(s=>s.getAll())){
      if(item.catalog)cached=item.catalog;
      else drafts.set(item.post.slug,item);
    }
  }catch{toast('無法開啟草稿儲存空間，請確認瀏覽器設定。')}
  try{
    const res=await fetch('../column/posts.json',{cache:'no-store'});
    if(!res.ok)throw Error();
    const data=await res.json();if(data.version!==1)throw Error();
    catalog=data;
  }catch{toast('載入文章失敗，仍可編寫本機草稿。')}
  if(cached?.revision>catalog.revision)catalog=cached;
  const last=[...drafts.values()].sort((a,b)=>b.time-a.time)[0];
  if(last)load(last.post,last.media);
  else if(catalog.posts.length)load(catalog.posts[0]);
  else create();
  $('create').disabled=false;
}
start();
