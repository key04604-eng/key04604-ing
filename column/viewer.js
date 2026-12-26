// Keep the anchor as a fallback for browsers without dialogs and modified clicks.
(() => {
  const links = [...document.querySelectorAll('.essay-body a.photo')];
  if (!links.length || !window.HTMLDialogElement?.prototype.showModal) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'viewer';
  dialog.setAttribute('aria-label', '圖片檢視');
  dialog.innerHTML = `<div class="viewer-bar">
    <button type="button" aria-label="上一張">←</button>
    <span aria-live="polite"></span>
    <button type="button" aria-label="下一張">→</button>
    <a target="_blank" rel="noopener noreferrer">開啟原圖 ↗</a>
    <button type="button" autofocus>關閉</button>
  </div><div class="viewer-content"><img alt=""></div>`;
  const [prev,next,close] = dialog.querySelectorAll('button');
  const image = dialog.querySelector('img');
  const area = image.parentElement;
  const original = dialog.querySelector('a');
  const counter = dialog.querySelector('span');
  let idx = 0, origin;
  function show(index) {
    idx=(index+links.length)%links.length;
    const a=links[idx];
    image.alt=a.querySelector('img').alt;
    image.src=original.href=a.href;
    counter.textContent=(idx+1)+' / '+links.length;
    area.classList.remove('zoomed');
    area.scrollTop=area.scrollLeft=0;
  }
  prev.hidden=next.hidden=links.length<2;
  prev.onclick=()=>show(idx-1);
  next.onclick=()=>show(idx+1);
  close.onclick=()=>dialog.close();
  dialog.onkeydown=e=>{
    if(e.key==='ArrowLeft')show(idx-1);
    if(e.key==='ArrowRight')show(idx+1);
  };
  dialog.onclick=e=>{if(e.target===dialog||e.target===area)dialog.close()};
  dialog.onclose=()=>{
    document.documentElement.classList.remove('viewing');
    origin?.focus({preventScroll:true});
    image.removeAttribute('src');
  };
  image.onclick=e=>{
    const rect=image.getBoundingClientRect();
    const x=(e.clientX-rect.x)/rect.width,y=(e.clientY-rect.y)/rect.height;
    if(area.classList.toggle('zoomed')){
      area.scrollLeft=x*image.clientWidth-area.clientWidth/2;
      area.scrollTop=y*image.clientHeight-area.clientHeight/2;
    }
  };
  document.body.append(dialog);
  for (const [index,link] of links.entries()){
    link.setAttribute('aria-haspopup','dialog');
    link.setAttribute('aria-label','放大圖片 · '+(link.querySelector('img').alt||'第 '+(index+1)+' 張'));
    link.addEventListener('click',e=>{
      if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
      e.preventDefault();
      origin=link;
      show(index);
      document.documentElement.classList.add('viewing');
      dialog.showModal();
    });
  }
})();
