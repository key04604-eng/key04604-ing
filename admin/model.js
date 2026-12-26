import {escapeText,richText,faceClass,fontLinks} from './typography.js';
export const site = 'https://key04604-eng.github.io/key04604-ing/';
export const esc=escapeText;
export const flat = blocks => blocks.flatMap(b => b.type === 'columns' ? b.cells.flat() : b);
export const displayTitle = p => p.short.trim() || p.title.trim() || '未命名文章';
export const summary = p => p.summary.trim() || (flat(p.blocks).find(b=>b.type==='p' && b.text.trim())?.text || '').replaceAll('**','').slice(0,90);
export const cover = p => p.cover || flat(p.blocks).find(b=>b.type==='image' && b.src)?.src || '';
export const photoPath = s => /^images\/[a-z\d_-]+\.(jpg|png|webp)$/.test(s);
export const dateText = s => s.replaceAll('-','.');
export const assets = p => new Set([p.cover,...flat(p.blocks).filter(b=>b.type==='image').map(b=>b.src)].filter(Boolean));
export const validSlug = s => /^[a-z0-9][a-z0-9-]{0,75}$/.test(s);
export function link(s) {
  try { const u=new URL(s); if(['https:','http:'].includes(u.protocol) && !u.username && !u.password) return u.href; } catch {}
  return '';
}
export function src(s,media={}) {
  if(!photoPath(s)) return '';
  const local=media[s];
  return local && /^data:image\/(jpeg|png|webp);base64,/.test(local) ? local : '../column/'+s;
}
export function move(from, index, to, pos) {
  if (from===to && index<pos) pos--;
  const [item]=from.splice(index,1);
  to.splice(pos,0,item);
}
export function validate(p) {
  if (!p.title.trim()) throw Error('請填寫文章標題。');
  if (!validSlug(p.slug) || !/^\d{4}-\d\d-\d\d$/.test(p.date)) throw Error('請確認文章日期及網址。');
  const parts=flat(p.blocks);
  if(!parts.some(b=>b.text?.trim() || b.src)) throw Error('文章內還沒有文字或圖片。');
  if(parts.some(b=>b.type==='link' && !link(b.url))) throw Error('連結請填寫完整的 https:// 或 http:// 網址。');
  if(parts.some(b=>b.type==='image' && !b.src)) throw Error('還有空白圖片區塊，請選圖或移除。');
  if([...assets(p)].some(s=>!photoPath(s))) throw Error('圖片位置不正確。');
}
function blockHTML(b,p,media) {
  const txt=richText(b);
  switch(b.type) {
    case 'p': return txt?'<p'+(b.indent?' class="indent"':'')+'>'+txt+'</p>':'';
    case 'heading': return txt?'<h2 class="'+faceClass(p.titleFace||p.bodyFace)+'">'+txt+'</h2>':'';
    case 'quote': return txt?'<blockquote>'+txt+'</blockquote>':'';
    case 'space': return '<div class="break" aria-hidden="true"></div>';
    case 'rule': return '<hr>';
    case 'date': return '<time datetime="'+esc(p.date)+'">'+esc(dateText(p.date))+'</time>';
    case 'link': return link(b.url)?'<a class="external" href="'+esc(link(b.url))+'" target="_blank" rel="noopener noreferrer">'+(txt||esc(b.url))+'<span aria-hidden="true">↗</span></a>':'';
    case 'image': {
      if(!photoPath(b.src)) return '';
      const url=esc(media?src(b.src,media):b.src);
      const img='<img src="'+url+'" alt="'+esc(b.alt||b.caption||'')+'" width="'+Number(b.width)+'" height="'+Number(b.height)+'"'+(media?'':' loading="lazy"')+'>';
      const photo=media?'<span class="photo">'+img+'</span>':'<a class="photo" href="'+url+'" target="_blank" rel="noopener">'+img+'</a>';
      return b.caption?'<figure>'+photo+'<figcaption>'+esc(b.caption)+'</figcaption></figure>':photo;
    }
    case 'columns': {
      const pair=b.cells.every(c=>c.length===1 && c[0].type==='image');
      return '<div class="columns'+(pair?' pair':'')+'">'+b.cells.map(cell=>'<div>'+cell.map(t=>blockHTML(t,p,media)).join('\n')+'</div>').join('\n')+'</div>';
    }
    default: throw Error('文章含有無法辨識的區塊。');
  }
}
// Only allow known numeric choices in the editor and in published HTML.
export const readingOptions={
  bodySize:{values:[14,15,16,17,18,20],initial:16,property:'--reading-size',unit:'px'},
  lineHeight:{values:[1.5,1.6,1.7,1.8,1.95,2],initial:1.6,property:'--reading-height',unit:''},
  tracking:{values:[0,.01,.025,.05,.08],initial:0,property:'--reading-tracking',unit:'em'}
};
export function readingValue(post,key){
  const {values,initial}=readingOptions[key];
  return values.includes(post[key])?post[key]:initial;
}
function readingStyle(p){
  const css=[];
  for(const [key,{initial,property,unit}] of Object.entries(readingOptions)){
    const value=readingValue(p,key);
    if(value!==initial)css.push(property+':'+value+unit);
  }
  return css.length?' style="'+css.join(';')+'"':'';
}
export function essay(p,media) {
  const date=p.blocks.some(b=>b.type==='date')?'':blockHTML({type:'date'},p,media);
  return '<article'+readingStyle(p)+'><header><div class="category">專欄　／　'+esc(p.category||'隨筆')+'</div><h1 class="'+faceClass(p.titleFace)+'">'+esc(p.title||'未命名文章')+'</h1></header>\n<div class="essay-body'+(faceClass(p.bodyFace)?' '+faceClass(p.bodyFace):'')+'">'+date+'\n'+p.blocks.map(b=>blockHTML(b,p,media)).join('\n')+'\n</div></article>';
}
export function articleHTML(p,posts) {
  const next=posts[(posts.indexOf(p)+1)%posts.length];
  const desc=esc(summary(p)),title=esc(p.title),url=site+'column/'+p.slug+'.html';
  const image=cover(p);
  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}｜林鈺晴・專欄</title>
  <meta name="author" content="林鈺晴">
  <meta name="description" content="${desc}">
  <link rel="canonical" href="${url}">
  <link rel="icon" href="../favicon.png">
  <link rel="stylesheet" href="column.css?v=3">
  <link rel="stylesheet" href="typography.css">
  <script defer src="viewer.js"></script>
  ${fontLinks(p)}
  <meta property="og:locale" content="zh_TW">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="林鈺晴｜專欄">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${desc}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${site}${image?'column/'+esc(image):'og.jpg'}">
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-DRJ8DV18BV"></script>
  <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','G-DRJ8DV18BV');</script>
</head>
<body class="essay">
  <nav class="essay-nav" aria-label="主要導覽">
    <a class="author" href="../"><img src="../favicon.png" width="34" height="34" alt="">林鈺晴</a>
    <a href="../#column">← 回到專欄</a>
  </nav>
  <main>
    ${essay(p)}
    <nav class="essay-end" aria-label="延伸閱讀">
      <a href="../#column">← 回到專欄</a>
      ${next!==p?'<a href="'+esc(next.slug)+'.html">'+esc(displayTitle(next))+' →</a>':''}
    </nav>
  </main>
</body>
</html>
`;
}
export function homeHTML(home,posts) {
  const start='<!-- column:start -->',end='<!-- column:end -->';
  const i=home.indexOf(start), j=home.indexOf(end);
  if(i<0 || j<i || i!==home.lastIndexOf(start) || j!==home.lastIndexOf(end)) throw Error('找不到唯一的首頁專欄區段，已停止發布。');
  const cards=posts.map(p=>`    <a class="column-card" href="column/${esc(p.slug)}.html">
      ${cover(p)?'<img src="column/'+esc(cover(p))+'" alt="" loading="lazy">':''}
      <div class="column-meta"><time datetime="${esc(p.date)}">${esc(dateText(p.date))}</time>${esc(p.category||'隨筆')}</div>
      <h3>${esc(displayTitle(p))}<span aria-hidden="true">→</span></h3>
      <p>${esc(summary(p))}</p>
    </a>`).join('\n');
  return home.slice(0,i+start.length)+'\n<section class="wrap" id="column" aria-labelledby="column-heading">\n  <h2 class="section-title" id="column-heading">專欄</h2>\n  <div class="column-grid">\n'+cards+'\n  </div>\n</section>\n'+home.slice(j);
}
