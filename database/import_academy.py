"""Build a new portable file from the four supplied exports. Never overwrite a live database."""
from sheets import read,names,Path,sys
import hashlib,json,sqlite3,datetime as dt,os
from collections import Counter
root=Path(__file__).resolve().parent
source=Path(sys.argv[1] if len(sys.argv)>1 else '..')
target=Path(sys.argv[2]) if len(sys.argv)>2 else root/'academy.sqlite3'
tmp=target.with_suffix('.building.sqlite3')
if target.exists() or tmp.exists(): raise SystemExit('Choose a new destination.')
db=sqlite3.connect(tmp)
db.executescript((root/'schema.sql').read_text())
def dump(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def add(table,**row):
    db.execute(f'INSERT INTO {table}(payload) VALUES(?)',(dump(row),))
def day(s):return str(dt.date(1899,12,30)+dt.timedelta(days=int(s)))
def clock(s):return str(dt.timedelta(seconds=round(float(s)*86400))).zfill(8) if s else None
def phone(s):
    if s=='0':return None
    if len(s)!=10 or not s.isdigit():raise ValueError('Check contact format')
    return '+91'+s
def extract(n):
    rows=read(n)
    file=n+'.xlsx'
    db.execute('INSERT INTO sources VALUES(?,?,?,?)',(file,hashlib.sha256((source/file).read_bytes()).hexdigest(),dump(rows[0][1]),len(rows)-1))
    for i,r in rows[1:]:
        db.execute('INSERT INTO source_rows VALUES(?,?,?)',(file,i,dump(r)))
        yield i,{k:v.strip() for k,v in r.items()}
en,profiles,balances,visits=[list(extract(n)) for n in names]
if list(map(len,[en,profiles,balances,visits]))!=[2,179,7,18169]:raise ValueError('Review changed source coverage before importing')
members={}
teachers={}
for i,r in sorted(visits,key=lambda x:x[1]['E']):
    members[r['C']]=dict(id=r['C'],name=r['D'],sms='No')
    teachers[r['A']]=r['B']
for i,r in balances:
    members[r['B']]=dict(id=r['B'],name=r['C'],phone=phone(r['D']),sms='No')
for i,r in en:
    members[r['A']]=dict(id=r['A'],name=r['B'],phone=phone(r['D']),sms='No')
for i,r in profiles:
    members[r['A']]=dict(id=r['A'],name=r['B'],gender=r['C'],phone=phone(r['D']),sms='No',
        snapshotEnd=day(r['E']),snapshotBalance=int(r['F']),snapshotStatus=r['G'])
for m in members.values():add('Members',**m)
for k,v in teachers.items():add('Staff',id=k,name=v,role='Instructor')
for i,r in balances:
    add('BalanceHistory',id=str(i),mid=r['B'],sourceReceipt=r['A'],date=day(r['G']),paid=int(r['F']),executive=r['E'])
add('Company',id='1',name='Vardhana Swimming Academy',gst=0)
for t,values in [('Days',['Tuesday – Sunday','Saturday & Sunday','All Days']),('Ratings',['Cold','Warm','Hot','Expected']),
                 ('Timings',[f'{h%12 or 12}:00 {"AM" if h<12 else "PM"} – {(h+1)%12 or 12}:00 {"AM" if h<11 else "PM"}' for h in range(6,20)])]:
    for j,v in enumerate(values,1):add(t,id=str(j),name=v)
slot='5:00 PM – 6:00 PM'
enrolled={}
for i,r in en:
    assert r['AF'].lower()=='5:00 pm to 6:00 pm' and r['AG']=='All Days' and r['F']=='30 Days'
    assert teachers[r['AH']]==r['S'] and int(r['N'])==int(r['Y'])+int(r['Z'])
    if not enrolled:add('Courses',id='1',name=r['E'],days=30,sessions=int(r['AD']),fees=int(r['U']),discount=0,status='Active')
    enrolled[r['C'],r['A']]=r
    members[r['A']]['date']=day(r['J'])
    db.execute('UPDATE Members SET payload=? WHERE id=?',(dump(members[r['A']]),r['A']))
    add('Receipts',id=r['C'],mid=r['A'],member=members[r['A']],name=r['E'],course='1',fees=int(r['U']),
        discount=int(r['V']),tax=int(r['W']),rate=0,total=int(r['N']),sessions=int(r['AD']),start=day(r['K']),end=day(r['L']),
        days=r['AG'],slot=slot,teacher=r['AH'],instructor=r['S'],payments=[dict(paid=int(r['Y']),date=day(r['M']),mode=r['G'],executive=r['R'])])
counts=Counter()
for i,r in visits:
    e=enrolled.get((r['L'],r['C']))
    if e:
        assert e['K']<=r['E']<=e['L'] and e['AH']==r['A'] and e['AD']==r['M']
        counts[e['C']]+=1
    add('Attendance',id='history-'+str(i),mid=r['C'],teacher=r['A'],instructor=r['B'],name=r['D'],date=day(r['E']),
        inTime=clock(r['G']),outTime=clock(r.get('H')),status=r['F'],sourceCourse=r['L'],sessions=int(r['M']),
        remaining=int(r['K']),receipt=e['C'] if e else None,slot=slot if e else None)
for _,r in en:assert counts[r['C']]==int(r['AD'])-int(r['AE'])
meta=dict(version=1,next=100,mid=max(map(int,members))+1,receipt=max(int(r['C']) for _,r in en)+1)
db.execute('INSERT INTO workspace VALUES(1,?)',(dump(meta),))
assert not db.execute('PRAGMA foreign_key_check').fetchall()
assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
assert db.execute('SELECT sum(paise) FROM payments').fetchone()[0]==2450000
for query in ['SELECT count(*),count(phone),sum(snapshotBalance) FROM Members','SELECT count(*),count(receipt),min(date),max(date) FROM Attendance','SELECT origin,count(*),sum(paise) FROM payments GROUP BY origin','SELECT count(*) FROM source_rows']:
    print(query,db.execute(query).fetchall())
db.commit()
db.close()
os.rename(tmp,target)
print(target,meta)
