import zipfile,xml.etree.ElementTree as ET,re,sys
from pathlib import Path
def read(n):
 with zipfile.ZipFile(Path(sys.argv[1] if len(sys.argv)>1 else '..')/(n+'.xlsx')) as z:
  ss=[''.join(x.itertext()) for x in ET.fromstring(z.read('xl/sharedStrings.xml'))] if 'xl/sharedStrings.xml' in z.namelist() else []
  rows=[]
  for _,row in ET.iterparse(z.open('xl/worksheets/sheet1.xml')):
   if not row.tag.endswith('}row'):continue
   out={}
   for c in row.findall('{*}c'):
    v=c.findtext('{*}v') or ''.join(t.text or '' for t in c.iter('{*}t'))
    if c.get('t')=='s':v=ss[int(v)]
    if v:out[re.sub('[0-9]','',c.get('r'))]=v
   if out:rows.append((int(row.get('r')),out))
   row.clear()
  return rows
names=['EnrollmentDetails','ActiveDeactiveMember','BalancePayment','AttendenceDetails']
if __name__=='__main__':
 for n in names:
  a=read(n);print(n,len(a)-1,a[0],a[1])
  print([(k,len(v:=[r[k] for _,r in a[1:] if k in r]),len(set(v))) for k in a[0][1]])
