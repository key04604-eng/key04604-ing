import {assets,articleHTML,homeHTML,validate} from './model.js?v=3';
const api='https://api.github.com/repos/key04604-eng/key04604-ing/';
const conflict='網站上的文章已變更。已保留本機草稿，請先備份並重新載入最新版本。';
const errors={
  401:'授權碼無效或已過期，請重新建立 GitHub 授權碼。',
  403:'沒有寫入權限或暫時超過 GitHub 限額。請檢查儲存庫和 Contents 權限。',
  404:'找不到指定內容，請確認授權碼可存取 key04604-ing。',
  409:conflict,422:'GitHub 拒絕這次更新，可能有新的提交。請重新整理後再試。'
};
export function client(token) {
  if(!/^github_pat_[a-zA-Z0-9_]+$/.test(token)) throw Error('請使用開頭為 github_pat_ 的 Fine-grained token。');
  return async (path,body,method=body?'POST':'GET')=>{
    const response=await fetch(api+path,{
      method,redirect:'error',referrerPolicy:'no-referrer',credentials:'omit',cache:'no-store',
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',...(body?{'Content-Type':'application/json'}:{})},
      body:body?JSON.stringify(body):undefined, signal:AbortSignal.timeout(60000)
    });
    if(!response.ok) throw Error(errors[response.status]||'GitHub 暫時無法完成操作（'+response.status+'）。請稍後再試。');
    return response.json();
  };
}
async function read(api,sha) {
  const blob=await api('git/blobs/'+sha);
  if(blob.encoding!=='base64'||blob.truncated) throw Error('讀取網站資料失敗。');
  return new TextDecoder().decode(Uint8Array.from(atob(blob.content),v=>v.charCodeAt(0)));
}
export async function publish(api,post,media,status) {
  validate(post);
  status('正在核對 GitHub 上的版本…');
  const head=(await api('git/ref/heads/main')).object.sha;
  const base=(await api('git/commits/'+head)).tree.sha;
  const tree=await api('git/trees/'+base+'?recursive=1');
  if(tree.truncated) throw Error('無法確認全部檔案，未發布。');
  const files=new Map(tree.tree.map(e=>[e.path,e.sha]));
  const json='column/posts.json',page='column/'+post.slug+'.html';
  if(!files.has(json)||!files.has('index.html')) throw Error('找不到網站專欄資料。');
  const [catalog,home]=await Promise.all([read(api,files.get(json)).then(JSON.parse),read(api,files.get('index.html'))]);
  const old=catalog.posts.find(p=>p.slug===post.slug);
  if(catalog.version!==1||old?.sha!==post.sha||files.get(page)!==post.sha) throw Error(conflict);
  const p=structuredClone(post);
  delete p.layoutBase;
  const posts=[p,...catalog.posts.filter(q=>q.slug!==p.slug)].sort((a,b)=>b.date.localeCompare(a.date));
  const homepage=homeHTML(home,posts);
  const changes=[];
  const put=async(path,content,encoding='utf-8')=>{
    const blob=await api('git/blobs',{content,encoding});
    changes.push({path,type:'blob',mode:'100644',sha:blob.sha});
    return blob.sha;
  };
  const images=[...assets(p)];
  for(const name of images) {
    const path='column/'+name;
    if(!media[name] && !files.has(path)) throw Error('圖片遺失，請重新上傳。');
    if(media[name] && (files.has(path)||!/^images\/photo-[a-f0-9-]{36}\.(jpg|png|webp)$/.test(name))) throw Error('圖片檔名衝突，請重新上傳。');
  }
  const upload=images.filter(name=>media[name]);
  for(const [i,name] of upload.entries()) {
    status('上傳圖片 '+(i+1)+' / '+upload.length);
    await put('column/'+name,media[name].split(',')[1],'base64');
  }
  status('寫入文章和首頁…');
  p.sha=await put(page,articleHTML(p,posts));
  const result={version:1,revision:catalog.revision+1,posts};
  await put(json,JSON.stringify(result,null,2)+'\n');
  await put('index.html',homepage);
  const next=await api('git/trees',{base_tree:base,tree:changes});
  const commit=await api('git/commits',{message:'專欄｜'+p.title,parents:[head],tree:next.sha});
  status('確認發布版本…');
  await api('git/refs/heads/main',{sha:commit.sha,force:false},'PATCH');
  return result;
}
