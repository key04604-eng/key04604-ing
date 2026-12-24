// Only known faces and formatting tokens can become CSS. No pasted HTML is stored.
export const faces = {
  sans:['思源黑體','Noto Sans TC'], serif:['思源宋體','Noto Serif TC'], round:['粉圓體','Huninn'],
  kai:['霞鶩文楷','LXGW WenKai TC'], pen:['芫荽','Iansui']
};
export const colors = {olive:'綠',blue:'藍',violet:'紫',rose:'紅',ochre:'黃',gray:'灰'};
export const face = f => typeof f==='string' && Object.hasOwn(faces,f) ? f : '';
const choices = [
  'bold','italic','underline','strike',
  ...Object.keys(faces).map(k=>'face-'+k),
  ...Object.keys(colors).flatMap(k=>['ink-'+k,'mark-'+k])
];
export const escapeText = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const clean = value => {
  const tokens=typeof value==='string'?value.split(' '):[];
  return choices.filter(v=>tokens.includes(v)).join(' ');
};
export function normalize(b) {
  if(!['p','heading','quote','link'].includes(b.type))return;
  b.text=String(b.text??'');
  if(!Array.isArray(b.styles)){
    b.styles=[];
    let removed=0;
    b.text=b.text.replace(/\*\*([^*\n]+)\*\*/g,(whole,t,offset)=>{
      const start=offset-removed;removed+=4;
      b.styles.push([start,start+t.length,'bold']);return t;
    });
  }else{
    let end=0;
    b.styles=b.styles.flatMap(v=>{
      if(!Array.isArray(v))return [];
      const [a,z,t]=v;
      if(!Number.isInteger(a)||!Number.isInteger(z)||a<end||a>=z||z>b.text.length||!clean(t))return [];
      end=z;return [[a,z,clean(t)]];
    });
  }
}
// Formatting ranges use the same UTF-16 offsets as DOM selections.
export function parts(b,start=0,end=b.text.length) {
  const runs=[];let i=0;
  const add=(a,z,t)=>{
    const x=Math.max(a,start),y=Math.min(z,end);
    if(y>x)runs.push([b.text.slice(x,y),t]);
  };
  for(const [a,z,t] of b.styles||[]){add(i,a,'');add(a,z,t);i=z}
  add(i,b.text.length,'');return runs;
}
export function write(b,runs) {
  b.text='';b.styles=[];
  for(const [s,t] of runs){
    const a=b.text.length;b.text+=s;
    const style=clean(t);if(!s||!style)continue;
    const last=b.styles.at(-1);
    if(last&&last[1]===a&&last[2]===style)last[1]=b.text.length;
    else b.styles.push([a,b.text.length,style]);
  }
}
export function common(b,a,z){
  const list=parts(b,a,z).map(([,t])=>t.split(' '));
  return list.length?list[0].filter(t=>t && list.every(arr=>arr.includes(t))):[];
}
export function format(b,a,z,value){
  if(z<=a)return;
  const remove=common(b,a,z).includes(value);
  const group=value.split('-')[0];
  const middle=parts(b,a,z).map(([s,t])=>{
    if(value==='clear')return [s,''];
    const keep=t.split(' ').filter(v=>v.split('-')[0]!==group);
    if(!remove)keep.push(value);
    return [s,keep.join(' ')];
  });
  write(b,[...parts(b,0,a),...middle,...parts(b,z)]);
}
export function richText(block,editing=false){
  const b={...block};normalize(b);
  if(!Array.isArray(b.styles))return '';
  return parts(b).map(([s,t])=>{
    let txt=escapeText(s);
    if(!editing) txt=txt.replace(/\n/g,'<br>');
    if(!t)return txt;
    if(!editing&&t==='bold')return '<strong>'+txt+'</strong>';
    return '<span class="styled '+t+'">'+txt+'</span>';
  }).join('');
}
export function faceClass(f) {return face(f)?'face-'+f:''}
export function fontURLs(p) {
  const used=new Set([face(p.titleFace),face(p.bodyFace)]);
  const collect=b=>{
    if(b.type==='columns'){b.cells.flat().forEach(collect);return}
    if(Array.isArray(b.styles)) for(const v of b.styles){
      if(Array.isArray(v))for(const token of clean(v[2]).split(' '))if(token.startsWith('face-'))used.add(token.slice(5));
    }
  };
  p.blocks.forEach(collect);
  return [...used].filter(f=>face(f)&&faces[f][1]).map(f=>'https://fonts.googleapis.com/css2?family='+faces[f][1].replaceAll(' ','+')+(['sans','serif'].includes(f)?':wght@400;700':'')+'&display=swap');
}
export function fontLinks(p){
  return fontURLs(p).map(url=>'<link rel="stylesheet" referrerpolicy="no-referrer" href="'+escapeText(url)+'">').join('\n');
}
