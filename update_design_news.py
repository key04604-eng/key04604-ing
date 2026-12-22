#!/usr/bin/env python3
"""Build design-news.json from public design RSS/Atom feeds and a Google Alert.

No external Python packages are needed. The Google Alert URL is read only from
the GOOGLE_ALERT_ILLUSTRATION environment variable (GitHub Actions Secret).
"""
import json
import os
import re
import sys
import html
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse, urlunparse, parse_qsl, urlencode
from urllib.request import Request, urlopen

OUTPUT = Path("design-news.json")
MAX_ARTICLES = 80
KEEP_DAYS = 90
FEEDS = [
    ("It's Nice That", "https://feeds2.feedburner.com/itsnicethat/SlXC", "rss"),
    ("Creative Boom", "https://www.creativeboom.com/feed/", "rss"),
    ("Colossal", "https://www.thisiscolossal.com/feed/", "rss"),
    ("Abduzeedo", "https://abduzeedo.com/rss.xml", "rss"),
]
alert_url = os.environ.get("GOOGLE_ALERT_ILLUSTRATION", "").strip()
if alert_url:
    if urlparse(alert_url).scheme == "https" and urlparse(alert_url).hostname in ("www.google.com", "google.com"):
        FEEDS.append(("Google 快訊・插畫", alert_url, "google_alert"))
    else:
        print("Warning: Google Alert URL rejected; expected an HTTPS google.com address.", file=sys.stderr)

# Seven intentionally overlapping themes: one article may have several tags.
STYLES = {
    "瑞士／字體排版": ("typograph", "typeface", "font", "lettering", "swiss design", "grid design", "排版", "字體", "字型"),
    "幾何／極簡": ("minimal", "geometric", "geometry", "abstract", "bauhaus", "極簡", "幾何"),
    "復古／海報": ("vintage", "retro", "poster", "risograph", "nostalgia", "復古", "海報"),
    "插畫設計": ("illustrat", "illustrator", "drawing", "sketch", "character design", "comic", "插畫", "繪本", "手繪", "角色設計"),
    "3D／立體": ("3d", "three-dimensional", "sculpture", "ceramic", "render", "立體", "雕塑", "陶藝"),
    "資訊圖解": ("infographic", "information design", "data visualization", "data visualisation", "map design", "圖解", "資訊設計", "視覺化"),
    "動態／品牌": ("motion", "animation", "branding", "brand identity", "visual identity", "logo", "品牌", "動態", "識別"),
}


class PlainText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def clean_text(value, limit=280):
    parser = PlainText()
    parser.feed(value or "")
    return re.sub(r"\s+", " ", html.unescape(" ".join(parser.parts))).strip()[:limit]


def child_text(element, name):
    return (element.findtext(name) or "").strip()


def find_local_text(element, local_name):
    for child in element:
        if child.tag.rsplit("}", 1)[-1] == local_name:
            return (child.text or "").strip()
    return ""


def date_iso(value):
    if not value:
        return ""
    try:
        dt = parsedate_to_datetime(value)
    except (TypeError, ValueError, IndexError):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def safe_link(link):
    try:
        url = urlparse(html.unescape(link).strip())
        if url.scheme not in ("https", "http") or not url.netloc:
            return ""
        return urlunparse((url.scheme, url.netloc, url.path, url.params, url.query, ""))
    except ValueError:
        return ""


def canonical_key(link):
    parsed = urlparse(link)
    query = urlencode([(k, v) for k, v in parse_qsl(parsed.query) if not k.lower().startswith("utm_")])
    return (parsed.netloc.lower(), parsed.path.rstrip("/"), query)


def get_tags(title, excerpt):
    text = (title + " " + excerpt).lower()
    return [style for style, keywords in STYLES.items() if any(k in text for k in keywords)]


def make_article(title, url, excerpt, date, source, source_type):
    title = clean_text(title, 210)
    url = safe_link(url)
    if not title or not url:
        return None
    excerpt = clean_text(excerpt, 320)
    return {
        "title": title,
        "link": url,
        "source": source,
        "source_type": source_type,
        "published_at": date_iso(date),
        "excerpt": excerpt,
        "styles": get_tags(title, excerpt),
    }


def parse_feed(xml_bytes, source, source_type):
    root = ET.fromstring(xml_bytes)
    articles = []
    if root.tag.rsplit("}", 1)[-1] == "feed":  # Atom
        for entry in root.findall("{*}entry"):
            link = ""
            for node in entry.findall("{*}link"):
                if node.attrib.get("rel", "alternate") == "alternate":
                    link = node.attrib.get("href", "")
                    if link:
                        break
            item = make_article(
                find_local_text(entry, "title"), link,
                find_local_text(entry, "summary") or find_local_text(entry, "content"),
                find_local_text(entry, "published") or find_local_text(entry, "updated"),
                source, source_type,
            )
            if item:
                articles.append(item)
    else:  # RSS 2.0
        channel = root.find("channel")
        if channel is None:
            raise ValueError("RSS channel not found")
        for entry in channel.findall("item"):
            item = make_article(
                child_text(entry, "title"), child_text(entry, "link"),
                child_text(entry, "description") or find_local_text(entry, "encoded"),
                child_text(entry, "pubDate") or find_local_text(entry, "date"),
                source, source_type,
            )
            if item:
                articles.append(item)
    return articles


def fetch_source(source, url, source_type):
    request = Request(url, headers={
        "User-Agent": "DesignFinderRSS/1.0 (+https://github.com/key04604-eng/key04604-ing)",
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
    })
    with urlopen(request, timeout=25) as response:
        data = response.read(4_000_001)
    if len(data) > 4_000_000:
        raise ValueError("Feed exceeds 4 MB limit")
    return parse_feed(data, source, source_type)


def main():
    old = []
    if OUTPUT.exists():
        try:
            payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
            old = payload.get("articles", [])
        except (OSError, ValueError, AttributeError):
            print("Warning: existing JSON could not be read.", file=sys.stderr)

    incoming = []
    ok_sources = []
    failed_sources = []
    for name, url, kind in FEEDS:
        try:
            fetched = fetch_source(name, url, kind)
            incoming.extend(fetched)
            ok_sources.append(name)
            print(f"{name}: fetched {len(fetched)} entries")
        except Exception as exc:
            failed_sources.append(name)
            # Never print request URL: Google Alert URL may identify the account.
            print(f"Warning: {name}: {type(exc).__name__}", file=sys.stderr)

    if not ok_sources:
        raise RuntimeError("All feeds failed; previous JSON preserved.")

    cutoff = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
    records = {}
    for article in incoming + old:
        if not isinstance(article, dict):
            continue
        link = safe_link(article.get("link", ""))
        if not link or not article.get("title"):
            continue
        date_str = date_iso(article.get("published_at", ""))
        if date_str:
            try:
                date_obj = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
                if date_obj < cutoff:
                    continue
            except ValueError:
                pass
        article["published_at"] = date_str
        article["link"] = link
        article["styles"] = get_tags(str(article["title"]), str(article.get("excerpt", "")))
        records.setdefault(canonical_key(link), article)

    sorted_articles = sorted(
        records.values(), key=lambda a: a.get("published_at", ""), reverse=True
    )[:MAX_ARTICLES]
    result = {
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "total": len(sorted_articles),
        "articles": sorted_articles,
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(sorted_articles)} articles from {len(ok_sources)} sources; {len(failed_sources)} sources failed.")


if __name__ == "__main__":
    main()
