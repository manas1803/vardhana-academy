"""Install the prepared data only into an empty Windows workspace. Retain local accounts."""
import os,sqlite3,json,datetime,sys
from pathlib import Path
folder=Path(os.environ['LOCALAPPDATA'])/'com.vardhana.academy'
folder.mkdir(exist_ok=True)
target=folder/'academy.sqlite3'
source=Path(__file__).with_name('Vardhana.sqlite3')
if not source.is_file():raise SystemExit('Vardhana.sqlite3 must be beside install.py')
if not target.exists():
    import shutil
    with source.open('rb') as inp,target.open('xb') as out: shutil.copyfileobj(inp,out)
    print('Installed. Open Vardhana and register the administrator.')
    sys.exit()
db=sqlite3.connect(target.as_uri()+'?mode=rw',uri=True)
if db.execute('pragma user_version').fetchone() not in ((1,), (2,)):raise SystemExit('Unsupported schema')
backup=folder/('before-import-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')+'.sqlite3')
with sqlite3.connect(backup) as copy:db.backup(copy)
db.execute('pragma foreign_keys=on')
db.execute('attach database ? as incoming',(source.as_uri()+'?mode=ro',))
db.execute('begin immediate')
tables=['Members','Staff','Courses','Enquiries','Receipts','Attendance','Sales','BalanceHistory','sources','source_rows']
for table in tables:
    if db.execute('SELECT 1 FROM main.'+table+' LIMIT 1').fetchone():
        raise SystemExit('Existing records in '+table+'. No changes made.')
meta=json.loads(db.execute('SELECT meta FROM main.workspace').fetchone()[0])
new=json.loads(db.execute('SELECT meta FROM incoming.workspace').fetchone()[0])
if meta['mid']>new['mid'] or meta['receipt']>new['receipt']:raise SystemExit('Check counters')
for t in tables:
    db.execute(f'INSERT INTO main.{t} SELECT * FROM incoming.{t}' if t in ('sources','source_rows') else f'INSERT INTO main.{t}(payload) SELECT payload FROM incoming.{t}')
for t in ('Days','Timings'):
    for (name,) in db.execute(f'SELECT name FROM incoming.{t}'):
        if not db.execute(f'SELECT 1 FROM main.{t} WHERE lower(name)=lower(?)',(name,)).fetchone():
            db.execute(f'INSERT INTO main.{t}(payload) VALUES(?)',(json.dumps(dict(id=str(meta['next']),name=name)),))
            meta['next']+=1
    db.execute(f"UPDATE main.{t} SET payload=json_set(payload,'$.name','All Days') WHERE name='All days'")
meta.update(mid=new['mid'],receipt=new['receipt'],version=meta['version']+1)
db.execute('UPDATE main.workspace SET meta=?',(json.dumps(meta),))
assert not db.execute('PRAGMA main.foreign_key_check').fetchall()
assert db.execute('PRAGMA main.integrity_check').fetchone()==('ok',)
assert db.execute('SELECT count(*) FROM main.Attendance').fetchone()==(18169,)
db.commit()
db.close()
print('Installed. Previous database backed up at',backup)
