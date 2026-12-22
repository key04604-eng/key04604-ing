"""Public pages only. No credentials, checkout, purchases or production data."""
import json, os, re, time
from urllib.parse import quote, urljoin, urlsplit
from playwright.sync_api import sync_playwright, TimeoutError

origin = 'https://www.accupass.com'
words = ['金工', '插畫', '設計講座', '沉浸式']
import subprocess, sys
if len(sys.argv)==1:
    results=[]
    for word in words:
        try:
            result=subprocess.run([sys.executable, __file__, word],timeout=95)
            results.append(result.returncode)
        except subprocess.TimeoutExpired:
            print('TIMEOUT',word,flush=True)
            results.append(124)
    print("RESULTS",results,flush=True)
    sys.exit(int(any(results)))
words=[sys.argv[1]]
previous = {}
report = []

def visit(page, url):
    time.sleep(1)
    response = page.goto(url, wait_until='domcontentloaded', timeout=12000)
    if response and response.status in (403,429):
        raise SystemExit(f'Stopped: HTTP {response.status}')
    if not response or response.status >= 400:
        raise ValueError('HTTP error')

def probe(page, word, row):
    visit(page, origin+'/search?q='+quote(word))
    links = page.locator('a[href*="/event/"]')
    links.first.wait_for(state='attached', timeout=10000)
    ids = list(dict.fromkeys(m[1] for href in links.evaluate_all('els=>els.map(a=>a.href)')
                             if (m:=re.match(r'https://www\.accupass\.com/event/(\d+)(?:[?#/]|$)',href))))
    row['count'] = len(ids)
    if not ids:
        return
    first = previous.setdefault(word, ids)
    row['common'] = len(set(ids)&set(first))
    key = first[0]
    row['found_again'] = key in ids
    url = origin+'/event/'+key
    row['url'] = url
    visit(page,url)
    title = page.locator('h1').first.inner_text(timeout=15000)
    page.get_by_text(re.compile(r'GMT\s*\+?0?8')).first.wait_for(timeout=10000)
    body = page.locator('body').inner_text()
    row['title'] = title[:75]
    row['date'] = next((s[:75] for s in body.splitlines() if 'GMT' in s and re.search(r'20\d\d',s)), '')
    row['place'] = next((s[:70] for s in body.splitlines() if re.search(r'[縣市].{1,5}[區鄉鎮市]|Online Event|線上活動',s)), '')
    row['detail'] = bool(title and row['date'] and row['place'] and urlsplit(page.url).path.rstrip('/')=='/event/'+key)
    ticket = page.locator('a[href*="/eflow/ticket/"]').first
    try:
        ticket.wait_for(state='attached',timeout=7500)
    except TimeoutError:
        pass
    img = page.locator('img[alt="event-banner"],img[src*="/eventbanner/"]').first
    if img.count():
        try:
            page.wait_for_function("""() => Array.from(document.images).some(i => i.src.includes('/eventbanner/') && i.naturalWidth > 0)""",timeout=4000)
        except Exception:
            pass
        row['width'],row['cover'] = page.evaluate("""() => {
          let pics = Array.from(document.images).filter(i=>i.src.includes('/eventbanner/'))
          let best = pics.sort((a,b)=>b.naturalWidth-a.naturalWidth)[0]
          return best ? [best.naturalWidth,best.src.split('?')[0]] : [0,'']
        }""")
    # Price mentions are evidence only, not verified ticket prices.
    row['price_hints'] = [s.strip()[:90] for s in body.splitlines()
        if re.search(r'NT\$|TWD\s*\d|\d[\d,]*\s*元|免費入場|免費參加|免費報名|免票',s,re.I)][:3]
    ticket = page.locator('a[href*="/eflow/ticket/"]').first
    row['registration'] = 'no_link'
    row['actions'] = page.locator('button,a').evaluate_all("""els=>els.map(e=>e.innerText.trim()).filter(t=>t.length<25 && /報名|售完|售票|購票|Register|Sold out|截止|結束/i.test(t)).slice(0,3)""")
    if not ticket.count():
        return
    target = urljoin(page.url,ticket.get_attribute('href'))
    if urlsplit(target).path.rstrip('/')!='/eflow/ticket/'+key or not target.startswith(origin+'/'):
        return
    row['ticket'] = target.split('?')[0]
    visit(page,target)
    page.wait_for_timeout(4000)
    path = urlsplit(page.url).path
    text = page.locator('body').inner_text()
    row['registration'] = ('back_to_event' if path.rstrip('/')=='/event/'+key else
        'login' if re.search('login|signin',path,re.I) else
        'ticket_visible' if path.rstrip('/')=='/eflow/ticket/'+key and title in text and
        re.search(r'NT\$|TWD\s*\d|免費票|Free Ticket',text,re.I) else 'unconfirmed')

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome',headless=True)
    for n in (1,2):
        context = browser.new_context(locale='zh-TW',timezone_id='Asia/Taipei')
        for word in words:
            page = context.new_page()
            page.set_default_timeout(7000)
            page.on('dialog',lambda d:d.dismiss())
            print('START',word,n,flush=True)
            row = {'round':n,'word':word}
            try:
                probe(page,word,row)
            except Exception as e:
                row['error'] = type(e).__name__+' '+str(e).splitlines()[0][:100]
            finally:
                report.append(row)
                print('SAMPLE',json.dumps(row,ensure_ascii=False),flush=True)
                page.close()
        context.close()
        if n == 1:
            time.sleep(3)
    browser.close()

with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as f:
    print('## ACCUPASS 公開頁測試\n每輪每個關鍵字抽查一場。金額文字可能含材料費。',file=f)
    print('|輪次|關鍵字|搜尋筆數|同場活動可讀|封面寬度|有金額或免費線索|選票連結落點|\n|---|---|---|---|---|---|---|',file=f)
    for r in report:
        print('|',r['round'],'|',r['word'],'|',r.get('count',0),'|',bool(r.get('detail')),'|',r.get('width',0),'|',bool(r.get('price_hints')),'|',r.get('registration','error'),'|',file=f)
if not all(r.get("detail") and not r.get("error") for r in report):
    raise SystemExit('Incomplete sample')
