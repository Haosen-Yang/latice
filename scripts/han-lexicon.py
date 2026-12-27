"""Build the offline reading dictionary from versioned, pinned open data.
Run with python scripts/han-lexicon.py. Generated shards are shipped with
the app so an ordinary build never needs to contact a dictionary server.
"""
from collections import defaultdict
from pathlib import Path
import hashlib
import json
import re
import urllib.request
import zipfile

ROOT=Path(__file__).resolve().parents[1]
CACHE=ROOT / ".verify" / "lex60"
OUT=ROOT / "public" / "hanzi"
CACHE.mkdir(parents=True,exist_ok=True)
OUT.mkdir(parents=True,exist_ok=True)

def source(filename, url, checksum):
    file=CACHE/filename
    if not file.exists():
        urllib.request.urlretrieve(url,file)
    if hashlib.sha256(file.read_bytes()).hexdigest()!=checksum.lower():
        raise ValueError("Unrecognised source file "+filename)
    return file

unihan=source("Unihan.zip","https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip",
              "F7A48B2B545ACFAA77B2D607AE28747404CE02BAEFEE16396C5D2D7A8EF34B5E")
release="6553a350763ce4feca2c5d1cc2cad7e594dc2975"
swfile=CACHE/"shuowen.zip"
if not swfile.exists():
    urllib.request.urlretrieve("https://codeload.github.com/shuowenjiezi/shuowen/zip/"+release,swfile)
lic=CACHE/"license.txt"
if not lic.exists():
    urllib.request.urlretrieve("https://www.unicode.org/license.txt",lic)
pys=source("py.txt","https://raw.githubusercontent.com/mozillazg/pinyin-data/v0.16.2/pinyin.txt",
           "5242BB4FB1EFE352A9EEDA8276C00CB6A503560F2C4A579382E9E2691E9846DC")
pl=CACHE/"pylicense"
if not pl.exists():
    urllib.request.urlretrieve("https://raw.githubusercontent.com/mozillazg/pinyin-data/v0.16.2/LICENSE",pl)
words=defaultdict(dict)
for line in pys.read_text(encoding="utf-8").splitlines():
    if not line.startswith("U+"): continue
    code,pinyins=line.split("#",1)[0].strip().split(": ")
    words[chr(int(code[2:],16))]["py"]=pinyins.replace(","," ")
fields={"kMandarin","kTotalStrokes","kDefinition","kRSUnicode","kHanyuPinyin","kXHC1983","kSimplifiedVariant","kTraditionalVariant","kZVariant","kSemanticVariant","kFanqie"}
with zipfile.ZipFile(unihan) as archive:
    for path in ["Unihan_Readings.txt","Unihan_IRGSources.txt","Unihan_Variants.txt"]:
        for raw in archive.open(path):
            if not raw.startswith(b"U+"): continue
            key,field,value=raw.decode("utf-8").strip().split("\t")
            if field in fields:
                words[chr(int(key[2:],16))][field]=value
ancient={}
with zipfile.ZipFile(swfile) as archive:
    if archive.comment.decode()!=release: raise ValueError("Wrong Shuowen edition")
    prefix=archive.namelist()[0]
    notice="Offline dictionary. Extracted and indexed for latice.\nUnihan 17.0.0, Unicode, Inc.\nhttps://www.unicode.org/Public/17.0.0/ucd/Unihan.zip\n\n"+lic.read_text(encoding="utf-8")
    notice+="\n說文解字 · shuowenjiezi/shuowen\nhttps://github.com/shuowenjiezi/shuowen/tree/"+release+"\nAttribution to the project contributors. Changes: selected headwords and explanations, removed metadata and linked variants.\n"
    notice+=archive.read(prefix+"LICENSE").decode()
    if prefix+"NOTICE" in archive.namelist():
        notice+=archive.read(prefix+"NOTICE").decode()
    notice+="\npinyin-data v0.16.2 · https://github.com/mozillazg/pinyin-data\n"+pl.read_text(encoding="utf-8")
    (OUT/"NOTICE.txt").write_text(notice,encoding="utf-8")
    for p in archive.namelist():
        if not re.search(r'/data/\d+\.json$',p): continue
        record=json.loads(archive.read(p))
        head=record['wordhead'].strip()
        if len(head)==1 and record.get('explanation'):
            ancient[head]=record['explanation'].strip()
            for variant in record.get('variants') or []:
                word=variant.get('wordhead','')
                if len(word)==1 and word!=head and word in words:
                    words[word].setdefault("related",head)
def variants(raw,char):
    return ''.join(dict.fromkeys(chr(int(t,16)) for t in re.findall(r'U\+(\w+)',raw) if chr(int(t,16))!=char))

pages=defaultdict(dict)
frequency=defaultdict(int)
for char,data in words.items():
    rs=data.get("kRSUnicode","0").split()[0].split('.')[0].rstrip("'")
    rad=chr(0x2F00+int(rs)-1) if rs.isnumeric() and 0<int(rs)<=214 else ""
    count=data.get("kTotalStrokes","").split(" ")[0]
    simple=variants(data.get("kSimplifiedVariant",""),char)
    trad=variants(data.get("kTraditionalVariant",""),char)
    related=variants(data.get("kZVariant","")+" "+data.get("kSemanticVariant",""),char)
    if data.get("related") and data["related"] not in related: related+=data["related"]
    pron=(data.get("kMandarin","")+" "+data.get("py","")).split()
    for name in ["kXHC1983","kHanyuPinyin"]:
        for reading in re.findall(r':([^ ]+)',data.get(name,"")):
            pron.extend(reading.split(","))
    old=ancient.get(char,"")
    key=""
    if not old:
        for variant in trad+data.get("related",""):
            if variant in ancient:
                key=variant
                old=ancient[variant]
                break
    row=[' '.join(dict.fromkeys(pron)),rad+count,simple,trad,related[:12],data.get("kDefinition",""),old,key,data.get('kFanqie','')]
    while row and not row[-1]: row.pop()
    if not row: continue
    for i,v in enumerate(row):
        if v: frequency[i]+=1
    pages[ord(char)//1024][char]=row
for page,entries in pages.items():
    (OUT/(str(page)+'.json')).write_text(json.dumps(entries,ensure_ascii=False,separators=(',',':')),encoding="utf-8")
print("Pages",len(pages),"entries",sum(map(len,pages.values())),"fields",dict(frequency))
print("Probes",[(c,pages[ord(c)//1024].get(c)) for c in '淼鱬狌𪊨𠮷'])
