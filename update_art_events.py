import json,re,urllib.request,datetime,html,hashlib
from urllib.parse import urlsplit, urljoin
from pathlib import Path
today=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).date().isoformat()
p=Path('art-events.json')
old=json.loads(p.read_text()) if p.exists() else {'items':[]}
cities='臺北市 新北市 基隆市 桃園市 新竹市 新竹縣 苗栗縣 臺中市 彰化縣 南投縣 雲林縣 嘉義市 嘉義縣 臺南市 高雄市 屏東縣 宜蘭縣 花蓮縣 臺東縣 澎湖縣 金門縣 連江縣'.split()
def clean(s): return html.unescape(re.sub('<[^>]*>',' ',str(s or ''))).strip()
def dates(s):
 out=[]
 for y,m,d in re.findall(r'(?<!\d)(\d{3,4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)',str(s)):
  try: out.append(datetime.date(int(y)+(1911 if len(y)==3 else 0),int(m),int(d)).isoformat())
  except ValueError: pass
 return out
def url(s): return s if isinstance(s,str) and s.startswith(('https://','http://')) else ''
topics={'藝術與設計':'藝術|設計|插畫|繪畫|美術|策展|版畫|雕塑|展覽','工藝與手作':'金工|珠寶|飾品|陶藝|陶瓷|木工|皮革|手作|工藝|編織|花藝|琺瑯|蠟雕','數位媒體與科技':'動畫|3D|建模|數位媒體|互動設計|虛擬實境|生成式|多媒體|網頁設計','攝影與影音':'攝影|影音|剪輯|影像|影片製作','人文與文化':'文化|文學|歷史|走讀|閱讀|講座','音樂與表演':'音樂|戲劇|舞蹈|表演|演唱','市集與生活風格':'市集|文創市集','戶外與地方探索':'地景|踏青|戶外|走讀','設計與專業發展':'服務設計|使用者研究|設計思考|品牌|策展|創意企劃'}
tags={'互動體驗':'互動|體感|感應裝置','沉浸式體驗':r'沉浸|虛擬實境|擴增實境|\bVR\b|\bAR\b|\bXR\b|環景','動手創作':'手作|實作|工作坊|DIY','散步探索':'走讀|地景|戶外','親子同遊':'親子|兒童','雨天備案':'室內','晴日出遊':'戶外|露天','戶外踏青':'戶外|地景|步道','約會提案':'雙人|情侶','尋找創作靈感':'藝術|設計|創作','夜間出遊':'夜間|夜遊','城市漫遊':'走讀|城市探索'}
def detail(link):
 link=clean(link)
 try:
  u=urlsplit(link)
  if u.scheme not in ('https','http') or not u.hostname or u.username or re.search(r'\s',u.netloc): return ''
  path=u.path.strip('/').lower()
  if re.search(r'(^|\.)kktix\.(com|cc)$',u.hostname):
   return link if re.match(r'^events/[^/]+',path) else ''
  if not path and not re.search(r'(?:^|&)(?:id|eventid|uid|p)=.+|^,\d+',u.query,re.I): return ''
  if re.fullmatch(r'(?:(?:zh-tw|tw|en|zh|ch)/?)?(?:home|index(?:\.\w+)?)?',path) and not u.query: return ''
  if path.endswith('index.init.ctr') or path in ('portfolio','events','program','activity','news'): return ''
  return link
 except ValueError: return ''

def normalize(a):
 a['url']=detail(a['url'])
 info=re.sub(r'\s+|https?://\S+','',a['description'])
 if not a['url'] and (len(info)<40 or not (a['venue'] or a['location'] or '線上' in a['title'])): return False
 if a['city']=='未辨識' and re.search('線上活動|線上課程|線上 online',a['venue']+a['title'],re.I): a['city']='線上'
 if re.search(r'線上\s*online|線上課程|線上活動|網路課程',a['title']+' '+a['venue'],re.I) and '課程' in a['title']:
  if len(info)<40 or not any(re.search(pattern,a['title']+' '+info,re.I) for pattern in topics.values()): return False
  a['kind']='學習與創作'; a['form']='課程'
 img=re.sub(r'^(?:https?://cloud\.culture\.tw)+(?=https?://)','',a.get('image') or '')
 a['image']=img if img.startswith('https://') else ''
 cost=re.search(r'學員負擔[：:]\s*([\d,.]+)',a['fee'])
 if cost and re.fullmatch(r'0+(?:\.0+)?',cost[1]):
  a['fee_status']='政府補助' if '政府負擔' in a['fee'] else '免費'
 if '付費課程' in a['title'] and a['fee_status']=='免費':
  a['fee_status']='付費'; a['fee']='付費，金額請洽主辦方'
 return True

def make(source,title,desc,loc,venue,start,end,fee,link,kind,form,reg='',image='',district='',category='',hours='',organizer=''):
 title=clean(title); desc=clean(desc); loc=clean(loc).replace('台','臺'); ds=dates(start); de=dates(end)
 if not title or not ds or not de or de[-1]<today: return
 city=next((c for c in cities if c in loc),'線上' if '線上' in loc else '未辨識')
 district=clean(district) or (re.search(r'([^市縣]{1,4}[區鄉鎮市])',loc.split(city,1)[-1]) or [None,''])[1] if city in cities else ''
 # District must follow city; reject street fragments.
 if district and len(district)>5: district=''
 t=title+' '+desc[:2000]
 labels=[k for k,v in topics.items() if re.search(v,t,re.I)]
 if kind=='學習與創作' and not labels: return
 if not labels: labels=[{'1':'音樂與表演','2':'音樂與表演','3':'音樂與表演','6':'藝術與設計','7':'人文與文化','200':'人文與文化'}.get(str(category),'其他藝文')]
 fee=clean(fee)
 status='免費' if re.search('免費|免票|免收費|^0(?:元)?$',fee) and not re.search('另計|部分|材料費|付費',fee) else '付費' if re.search(r'[1-9]\d*|付費|售票|收費',fee) else '費用未提供'
 if re.search('補助',fee): status='政府補助'
 rd=dates(reg)
 return dict(id=hashlib.sha1((title+city+ds[0]+venue).encode()).hexdigest()[:16],source=source,title=title,description=desc[:1200],city=city,district=district,location=loc,venue=clean(venue),start=ds[0],end=de[-1],fee=fee,fee_status=status,url=url(link),kind=kind,form=form,topics=labels,tags=[k for k,v in tags.items() if re.search(v,t,re.I)],registration=clean(reg),reg_start=rd[0] if rd else '',reg_end=rd[-1] if len(rd)>1 else '',image=url(image),hours=clean(hours),organizer=clean(organizer))
def fetch(u):
 req=urllib.request.Request(u,headers={'User-Agent':'ArtRadar/1.0','Accept':'application/json'})
 with urllib.request.urlopen(req,timeout=60) as f: return json.load(f)
sources={'文化部':'https://cloud.culture.tw/frontsite/trans/SearchShowAction.do?method=doFindTypeJ&category=all','勞動部職前訓練':'https://apiservice.mol.gov.tw/OdService/download/A17000000J-000007-eqj','臺北旅遊網':'https://travel.taipei/open-api/zh-tw/Events/Activity?page=1'}
items=[]; report={}
for source,u in sources.items():
 try:
  raw=fetch(u); raw=raw['data'] if isinstance(raw,dict) else raw
  if not isinstance(raw,list) or not raw: raise ValueError('empty feed')
  batch=[]
  for x in raw:
   if source=='文化部':
    cat=str(x.get('category','')); kind='學習與創作' if cat in ('7','19') else '藝文探索'
    form={'7':'講座','19':'課程','6':'展覽','1':'表演','2':'表演','3':'表演'}.get(cat,'活動')
    for s in x.get('showInfo') or [{}]:
     fee=s.get('price') or ('付費，金額未提供' if s.get('onSales')=='Y' else '')
     a=make(source,x.get('title'),x.get('descriptionFilterHtml'),s.get('location'),s.get('locationName') or '',x.get('startDate'),x.get('endDate'),fee,detail(x.get('webSales')) or detail(x.get('sourceWebPromote')),kind,form,image=urljoin('https://cloud.culture.tw/',x['imageUrl']) if x.get('imageUrl') else '',category=cat)
     if a:
      a['_links']=[x.get('sourceWebPromote'),x.get('webSales')]
      batch.append(a)
   elif source=='勞動部職前訓練':
    a=make(source,x.get('課程名稱'),x.get('課程內容'),' '.join(str(x.get(k) or '') for k in ['訓練縣市','訓練區域','訓練地址']),x.get('訓練單位名稱') or '',x.get('訓練期間'),x.get('訓練期間'),x.get('經費'),x.get('網址'),'學習與創作','職業訓練',x.get('報名期間'),district=x.get('訓練區域'),hours=x.get('訓練時數'))
    if a: batch.append(a)
   else:
    a=make(source,x.get('title'),x.get('description'),'臺北市'+str(x.get('address') or ''),'',x.get('begin'),x.get('end'),x.get('ticket'),x.get('url'),'藝文探索','活動',district=x.get('distric'),image=next((i.get('src') for i in x.get('images') or [] if isinstance(i,dict) and i.get('src')),''))
    if a: batch.append(a)
  if not batch: raise ValueError('no usable records')
  items+=batch; report[source]={'raw':len(raw),'usable':len(batch),'status':'ok'}
 except Exception as e:
  fallback=[x for x in old.get('items',[]) if x['source']==source and x['end']>=today]
  items+=fallback; report[source]={'status':'stale','error':str(e),'usable':len(fallback)}
import unicodedata, socket, ipaddress, threading, time
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict

def canonical(s):
 return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',s).lower().replace('台','臺'))

def group_events(records):
 groups=defaultdict(list)
 for a in sorted(records,key=lambda a:(a['start'],a['source']!='臺北旅遊網')):
  if not normalize(a): continue
  title=canonical(a['title'])
  urls=[detail(u) for u in [a['url'],a.get('alternate',''),*a.pop('_links',[])]]
  if title=='坂本龍一觀音聽時' and a['city']=='臺北市' and '2026-10-31'<=a['end'] and a['start']<='2027-03-14':
   a.update(start='2026-10-31',end='2027-03-14',form='展覽',venue='臺北市立美術館')
   urls.insert(0,'https://www.tfam.museum/Exhibition/Exhibition_Special.aspx?ddlLang=zh-tw&id=817')
  a.pop('alternate',None)
  urls=list(dict.fromkeys(filter(None,urls)))
  bucket=groups[title or a['id'],a['city'],a['kind']]
  for b in bucket:
   if b['end']<a['start']: continue
   if a['venue'] and b['venue'] and canonical(a['venue'])!=canonical(b['venue']): continue
   if a['district'] and b['district'] and a['district']!=b['district']: continue
   if a['start']!=b['start'] and (a['source']==b['source'] or a['kind']=='學習與創作'): continue
   if a['city'] in ('未辨識','線上') and a['id']!=b['id']: continue
   b['end']=max(b['end'],a['end'])
   for k in ['venue','district','image','registration','reg_start','reg_end','hours']:
    b[k]=b[k] or a[k]
   for k in ['location','description']:
    b[k]=max([b[k],a[k]],key=len)
   if not b['fee']: b['fee'],b['fee_status']=a['fee'],a['fee_status']
   for k in ['topics','tags','aliases','providers','_links']:
    vals={'aliases':[a['id'],*a.get('aliases',[])],'providers':a.get('providers',[a['source']]),'_links':urls}.get(k,a.get(k,[]))
    b[k]=list(dict.fromkeys(b[k]+vals))
   break
  else:
   a.update(_links=urls,aliases=a.get('aliases',[]),providers=a.get('providers',[a['source']]))
   bucket.append(a)
 return [a for bucket in groups.values() for a in bucket]

def safe(u):
 if not detail(u): raise ValueError('not a detail page')
 parsed=urlsplit(u)
 if parsed.port not in (None,80,443) or any(not ipaddress.ip_address(r[4][0]).is_global for r in socket.getaddrinfo(parsed.hostname,443)):
  raise ValueError('invalid host')
class Redirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):
  safe(newurl)
  return super().redirect_request(req,fp,code,msg,headers,newurl)

limits=defaultdict(lambda:threading.Semaphore(3))
def inspect_link(u):
 try:
  with limits[urlsplit(u).hostname]:
   safe(u)
   req=urllib.request.Request(u,headers={'User-Agent':'ArtRadar/1.1 (+https://key04604-eng.github.io/key04604-ing/art-radar.html)'})
   time.sleep(.25)
   with urllib.request.build_opener(Redirect).open(req,timeout=10) as res:
    if not detail(res.url) or res.status!=200 or 'html' not in res.headers.get_content_type(): return ''
    raw=res.read(1800000)
    body=raw.decode(res.headers.get_content_charset() or ('big5' if b'big5' in raw[:3000].lower() else 'utf8'),'ignore')
   body=re.sub(r'(?is)<(script|style|head|noscript|nav|footer)\b[^>]*>.*?</\1\s*>|<!--.*?-->',' ',body)
   visible=canonical(clean(body))
   if len(visible)<65 or re.search('查無此活動|活動不存在|找不到您所|您瀏覽的頁面不存在|找不到網頁|404notfound|pagenotfound|accessdenied',visible): return ''
   return visible
 except Exception: return ''

def relevant(title,body):
 t=canonical(title)
 if not t or not body: return False
 if t in body:return True
 grams={t[i:i+4] for i in range(len(t)-3) if not t[i:i+4].isdigit()}
 return len(grams)>=3 and sum(g in body for g in grams)>=len(grams)*.45

def verified(records):
 urls=list(dict.fromkeys(u for a in records for u in a['_links']))
 print('Checking',len(urls),'unique pages',flush=True)
 with ThreadPoolExecutor(max_workers=12) as pool:
  pages=dict(zip(urls,pool.map(inspect_link,urls)))
 for a in records:
  good=[u for u in a.pop('_links') if relevant(a['title'],pages[u])]
  if not good: continue
  a['url']=good[0]
  if len(good)>1:
   a['alternate']=next((u for u in good[1:] if urlsplit(u).hostname in ('www.opentix.life','ticket.com.tw','kktix.com')),good[1])
  a['aliases']=[i for i in a['aliases'] if i!=a['id']]
  yield a

items=sorted(verified(group_events(items)),key=lambda x:(x['start'],x['title']))
for source in report: report[source]['usable']=sum(a['source']==source for a in items)
print(json.dumps(report,ensure_ascii=False), 'total',len(items))
if not items: raise SystemExit('No usable data; previous file preserved')
p.write_text(json.dumps({'updated_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sources':report,'items':items},ensure_ascii=False),encoding='utf-8')
