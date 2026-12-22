"""Standalone public page sampling. Never authenticate, order, or update site files."""
import asyncio, datetime, html, json, os, re, urllib.request
from collections import Counter, defaultdict
from urllib.parse import quote, urlsplit
from playwright.async_api import async_playwright
from zoneinfo import ZoneInfo
origin='https://www.accupass.com'
words='金工 插畫 設計講座 沉浸式 陶藝 攝影 皮革 木工 藝術展覽 版畫 走讀 珠寶設計 雕塑 手作工作坊 互動裝置'.split()
today=datetime.datetime.now(ZoneInfo('Asia/Taipei')).date()
def log(k,x):
    print(k,json.dumps(x,ensure_ascii=False,separators=(',',':')),flush=True)
async def visit(p,u):
    r=await p.goto(u,wait_until='domcontentloaded',timeout=16000)
    if r and r.status in (403,429): raise SystemExit('HTTP '+str(r.status)+' stop')
    if not r or r.status>=400: raise ValueError('http')
async def labor(ctx):
    src='https://apiservice.mol.gov.tw/OdService/download/A17000000J-000007-eqj'
    try:
        with urllib.request.urlopen(src,timeout=20) as f: raw=json.load(f)
        if isinstance(raw,dict): raw=raw['data']
        courses=[x for x in raw if re.search('設計|珠寶|金工|影音|繪圖|陶藝|多媒體|工藝',x.get('課程名稱',''))]
        log('LABOR_FEED',[len(raw),len(courses)])
        for x in sorted(courses,key=lambda x:str(x.get('報名期間')),reverse=True)[:4]:
            name=x['課程名稱']; u=x.get('網址') or ''
            result=dict(name=name,period=x.get('報名期間'),url=u,ok=False)
            p=await ctx.new_page()
            try:
                if not re.match(r'^https://[\w.-]+\.taiwanjobs\.gov\.tw/',u): continue
                resp=await p.goto(u,timeout=18000,wait_until='domcontentloaded')
                result['status']=resp.status
                if resp.status in (403,429): break
                await asyncio.sleep(3)
                body=await p.locator('body').inner_text()
                result.update(page=await p.title(),path=urlsplit(p.url).path,
                    ok=name in body and len(body)>150 and bool(re.search('課程內容|訓練期間|訓練單位|報名期間',body)))
            except Exception as e: result['error']=type(e).__name__+str(e)[:90]
            finally:
                log('LABOR',result)
                await p.close()
    except Exception as e: log('LABOR_ERROR',str(e)[:140])
async def extract(p,i,r):
    await visit(p,origin+'/event/'+i)
    await p.locator('h1').first.wait_for(timeout=11000)
    await p.get_by_text(re.compile('GMT')).first.wait_for(timeout=8000)
    try: await p.locator('a[href*="/eflow/ticket/"]').first.wait_for(state='attached',timeout=3500)
    except Exception: pass
    title=(await p.locator('h1').first.inner_text()).strip()
    body=await p.locator('body').inner_text()
    when=next((l for l in body.splitlines() if 'GMT' in l and re.search('20[0-9]{2}',l)),'')
    dates=re.findall(r'(?:(20\d\d)[./-])?(\d{2})[./-](\d{2})',when)
    if not dates or not dates[0][0]: raise ValueError('date')
    y,m,d=dates[-1]
    end=datetime.date(int(y or dates[0][0]),int(m),int(d))
    place=next((s.strip()[:65] for s in body.splitlines() if len(s)<100 and re.search(r'^[台臺灣 ]{0,4}.{1,4}[縣市].{1,5}[區鄉鎮市]|^Online Event$|^線上活動$',s.strip())), '')
    if not title or urlsplit(p.url).path.rstrip('/')!='/event/'+i: raise ValueError('not detail')
    r.update(title=title[:110],end=str(end),place=place,expired=end<today)
    try:
        await p.wait_for_function("""()=>Array.from(document.images).some(a=>a.src.includes('/eventbanner/') && a.naturalWidth>=500)""",timeout=5500)
    except Exception: pass
    pic=await p.evaluate("""()=>Array.from(document.images).filter(a=>a.src.includes('/eventbanner/')).map(a=>[a.naturalWidth,a.src.split('?')[0]]).sort((a,b)=>b[0]-a[0])[0]""")
    r['image']=pic or [0,'']
    prices=[s.strip()[:90] for s in body.splitlines() if re.search(r'(?:NT\$|TWD|新台幣)\s*[\d,]+|\d[\d,]*\s*元|免費入場|免費參加|免費報名|免票',s,re.I)]
    free=any(re.search('免費|免票',s) for s in prices)
    money=any(re.search(r'[1-9][\d,]*\s*元|(?:NT\$|TWD|新台幣)\s*[1-9]',s,re.I) for s in prices)
    r['price']='mixed' if free and money else 'amount' if money else 'free' if free else 'unknown'
    r['hints']=prices[:2]
    hrefs=await p.locator('a[href*="/eflow/ticket/"]').evaluate_all('els=>els.map(a=>a.href.split("?")[0])')
    ticket=origin+'/eflow/ticket/'+i
    r['ticket']=ticket in hrefs
    r['landing']='not_tested'
    if r['ticket'] and r['sample']:
        try:
            await visit(p,ticket)
            await asyncio.sleep(4)
            path=urlsplit(p.url).path.rstrip('/')
            txt=await p.locator('body').inner_text()
            r['landing']='event' if path=='/event/'+i else 'login' if re.search('login|signin',path,re.I) else 'ticket' if path=='/eflow/ticket/'+i and title in txt and re.search(r'TWD|NT\$|免費票|Free Ticket',txt) else 'unknown'
        except Exception: r['landing']='failed'
async def run():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(channel='chrome')
        ctx=await browser.new_context(locale='zh-TW',timezone_id='Asia/Taipei')
        ctx.set_default_timeout(7000)
        # The separate labor sample has already run.
        byword={}; tags=defaultdict(list)
        for w in words:
            p=await ctx.new_page()
            try:
                await visit(p,origin+'/search?q='+quote(w))
                links=p.locator('a[href*="/event/"]')
                await p.wait_for_function("""()=>Array.from(document.links).some(a=>a.hostname==='www.accupass.com' && /^[/]event[/][0-9]{10,}/.test(a.pathname))""",timeout=18000)
                await asyncio.sleep(2)
                keys=list(dict.fromkeys(m[1] for h in await links.evaluate_all('els=>els.map(a=>a.href)') if (m:=re.match(r'https://www\.accupass\.com/event/(\d+)(?:[/?#]|$)',h))))[:25]
                byword[w]=keys
                for k in keys: tags[k].append(w)
                log('SEARCH',[w,keys])
            except Exception as e: log('SEARCH_FAIL',[w,type(e).__name__])
            finally: await p.close()
        order=list(dict.fromkeys(ids[j] for j in range(25) for ids in byword.values() if len(ids)>j))
        records=[]
        async def fetch(i,sample):
            p=await ctx.new_page()
            r=dict(id=i,words=tags[i],sample=sample)
            try: await asyncio.wait_for(extract(p,i,r),45)
            except Exception as e: r['error']=type(e).__name__+' '+str(e)[:70]
            finally:
                log('ROW',r)
                records.append(r)
                await p.close()
        def valid():
            return [r for r in records if 'price' in r and not r['expired']]
        for n in range(0,len(order),3):
            await asyncio.gather(*(fetch(i,n+j<15) for j,i in enumerate(order[n:n+3])))
            if len(valid())>=120: break
            await asyncio.sleep(1)
        await browser.close()
    rows=valid()
    norm=lambda x:re.sub(r'[\W_]+','',x.lower().replace('台','臺'))
    grouped=defaultdict(list)
    for r in rows: grouped[norm(r['title']),norm(r['place']),r['end']].append(r['id'])
    duplicates=[v for v in grouped.values() if len(v)>1]
    log('SAME_TITLE_PLACE_END',duplicates)
    stats=dict(date=str(today),counts={w:len(v) for w,v in byword.items()},hits=sum(map(len,byword.values())),unique=len(order),attempts=len(records),active=len(rows),groups=len(grouped),expired=sum(bool(r.get('expired')) for r in records),places=sum(bool(r['place']) for r in rows),images=sum(r['image'][0]>0 for r in rows),prices=Counter(r['price'] for r in rows),links=sum(r['ticket'] for r in rows),landings=Counter(r['landing'] for r in rows if r['sample']))
    log('TOTAL',stats)
    with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
        print('## Public event sample\n```json\n'+json.dumps(stats,ensure_ascii=False,indent=2)+'\n```',file=f)
    if len(grouped)<100 or len([v for v in byword.values() if v])<12: raise SystemExit('Insufficient coverage')
asyncio.run(run())
