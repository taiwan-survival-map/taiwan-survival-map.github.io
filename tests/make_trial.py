import re,shutil,sys
from pathlib import Path
src,out=Path(sys.argv[1]),Path(sys.argv[2])
if out.exists(): shutil.rmtree(out)
shutil.copytree(src,out,ignore=shutil.ignore_patterns('sw.js','.nojekyll'))
shutil.copy('tests/trial.js',out/'trial.js')
p=out/'index.html'; s=p.read_text(encoding='utf-8')
s,n=re.subn(r'<meta http-equiv="Content-Security-Policy"[^>]*>\n','',s); assert n==1
s=s.replace('<title>台灣求生地圖</title>','<title>台灣求生地圖：演練試用</title>')
s,n=re.subn(r'(<meta name="claude:search" content=")[^"]*','\\1台灣求生地圖的演練試用頁。下方第五個分頁「演練」，一打開看到烽火台和今天該複習的題目，也有地震題。其餘和台灣求生地圖相同，定位是假的，不會撥出電話。',s); assert n==1
s=s.replace('<script src="vendor/leaflet.js">','<script src="trial.js"></script>\n<script src="vendor/leaflet.js">'); p.write_text(s,encoding='utf-8')
print(len([f for f in out.rglob('*') if f.is_file()]))
