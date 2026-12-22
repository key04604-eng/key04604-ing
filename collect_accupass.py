"""Collect public ACCUPASS events for Art Radar."""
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
    r['start']=datetime.date(*map(int,dates[0])).isoformat()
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
async def run():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(channel='chrome')
        ctx=await browser.new_context(locale='zh-TW',timezone_id='Asia/Taipei')
        ctx.set_default_timeout(7000)

        byword={}; tags=defaultdict(list)
        for w in words:
            p=await ctx.new_page()
            try:
                await visit(p,origin+'/search?q='+quote(w))
                links=p.locator('a[href*="/event/"]')
                await p.wait_for_function("""()=>Array.from(document.links).some(a=>a.hostname==='www.accupass.com' && /^[/]event[/][0-9]{10,}/.test(a.pathname))""",timeout=18000)
                await asyncio.sleep(2)
                keys=list(dict.fromkeys(m[1] for h in await links.evaluate_all('els=>els.map(a=>a.href)') if (m:=re.match(r'https://www\.accupass\.com/event/(\d+)(?:[/?#]|$)',h))))[:25]
                # Some pages replace their initial DOM during hydration.
                for delay in (3,6):
                    if keys: break
                    await asyncio.sleep(delay)
                    paths=await p.evaluate("Array.from(document.links).filter(a=>a.hostname==='www.accupass.com').map(a=>a.pathname)")
                    keys=list(dict.fromkeys(m[1] for h in paths if (m:=re.fullmatch(r'/event/(\d+)/?',h))))[:25]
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
                records.append(r)
                await p.close()
        def valid():
            return [r for r in records if 'price' in r and not r['expired']]
        for n in range(0,len(order),3):
            await asyncio.gather(*(fetch(i,n+j<15) for j,i in enumerate(order[n:n+3])))
            if len(valid())>=150: break
            await asyncio.sleep(1)
        await browser.close()
    print("Valid events",len(valid()),"queries",sum(bool(x) for x in byword.values()))
    if sum(bool(x) for x in byword.values())<12 or len(valid())<100:
        raise SystemExit('Incomplete scrape; leave published feed intact')
    rows=[]
    for r in valid():
        t=r['title']
        if re.search('聯誼|速配|交友|戀愛遊戲|脫單|單身派對|投資理財|招商說明|房地產',t): continue
        citylist='臺北市 新北市 基隆市 桃園市 新竹市 新竹縣 苗栗縣 臺中市 彰化縣 南投縣 雲林縣 嘉義市 嘉義縣 臺南市 高雄市 屏東縣 宜蘭縣 花蓮縣 臺東縣 澎湖縣 金門縣 連江縣'.split()
        loc=r['place'].replace('台','臺')
        city=next((c for c in citylist if c in loc),'線上' if loc in ['Online Event','線上活動'] else '未辨識')
        label=t+' '+' '.join(r['words'])
        form='講座' if re.search('講座|講堂|講演',t) else '課程' if re.search('教學|課程|工作坊|實作|體驗課|研習|金工體驗|手作課',t) else '展覽' if re.search('展覽|特展|個展|聯展|攝影展|博覽會',t) else '活動'
        rules={'工藝與手作':'手作|金工|皮革|陶藝|木工|珠寶|編織','藝術與設計':'設計|藝術|插畫|版畫|雕塑|紙雕','攝影與影音':'攝影|影音|影像','數位媒體與科技':'VR|AR裝置|沉浸|互動裝置','人文與文化':'走讀|文學|人文','戶外與地方探索':'走讀|踏青'}
        topics=[k for k,v in rules.items() if re.search(v,label)] or ['其他藝文']
        tags=[k for k,v in {'動手創作':'手作|工作坊|金工|實作','沉浸式體驗':'VR|沉浸','互動體驗':'互動|VR','親子同遊':'親子|兒童','戶外踏青':'戶外|踏青','散步探索':'走讀','晴日出遊':'戶外','雨天備案':'室內','約會提案':'情侶|雙人','尋找創作靈感':'藝術|創作|設計'}.items() if re.search(v,label)]
        amounts=set(re.findall(r'(?:報名費|學費|課程費用|票價|活動費用|費用)\s*[：:]\s*(?:NT\$|\$|TWD)?\s*([1-9][\d,]*)\s*元',' '.join(r['hints'])))
        fee='費用未提供'
        text='費用請見活動頁'
        if r['price']=='amount' and len(amounts)==1:
            fee='付費'; text='NT$ '+next(iter(amounts))+'（詳見活動頁）'
        elif r['price']=='free' and any(re.fullmatch(r'\s*(?:免費入場|免費參加|免費報名|免票)[。！]?\s*',l) for l in r['hints']):
            fee=text='免費'
        img=r['image'][1]
        rows.append(dict(id='acc-'+r['id'],source='ACCUPASS',title=t,city=city,location=loc,venue='',district='',start=r['start'],end=r['end'],description='',form=form,kind='學習與創作' if form in ('課程','講座') else '藝文探索',topics=topics,tags=tags,fee=text,fee_status=fee,registration='',reg_start='',reg_end='',hours='',url=origin+'/event/'+r['id'],image=img if r['image'][0] and img.startswith('https://static.accupass.com/eventbanner/') else ''))
    if len(rows)<80: raise SystemExit('Insufficient events')
    print('Published candidates',len(rows),'images',sum(bool(x['image']) for x in rows))
    with open('accupass.json','w') as f:
        json.dump(dict(updated_at=datetime.datetime.now(datetime.timezone.utc).isoformat(),items=rows),f,ensure_ascii=False)
asyncio.run(run())
