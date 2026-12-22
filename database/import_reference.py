"""Apply the reviewed FewTablesForDbDesign transcription once per workspace."""
import datetime
import json
import sqlite3
import sys
from pathlib import Path

def apply(db, data):
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("BEGIN IMMEDIATE")
    if db.execute("SELECT 1 FROM sqlite_master WHERE name='LegacyPackages'").fetchone():
        db.rollback()
        return False
    db.execute("CREATE TABLE LegacyProfiles(name TEXT,username TEXT PRIMARY KEY,authority TEXT,phone TEXT)")
    db.execute("CREATE TABLE LegacyPackages(sourceRow INTEGER PRIMARY KEY,name TEXT,duration TEXT,fees INTEGER,discount INTEGER,status TEXT)")
    db.execute("CREATE TABLE PendingServices(partialName TEXT PRIMARY KEY,price INTEGER)")
    def phone(number):
        if len(number)!=10 or not number.isdigit():
            raise ValueError("Invalid number")
        return "+91"+number
    for key,name,role,number,salary,*address in data['staff']:
        record=dict(id=str(key),name=name,role=role,phone=phone(number),salary=salary)
        if address:
            record['address']=address[0]
        old=db.execute("SELECT payload FROM Staff WHERE id=?",(str(key),)).fetchone()
        if old:
            original=json.loads(old[0])
            if any(original.get(k) not in (None,"",v) for k,v in record.items()):
                raise ValueError(f"Conflicting staff ID {key}")
            db.execute("UPDATE Staff SET payload=? WHERE id=?",(json.dumps({**original,**record}),str(key)))
        else:
            db.execute("INSERT INTO Staff(payload) VALUES(?)",(json.dumps(record),))
    for name,login,role,number in data['profiles']:
        db.execute("INSERT INTO LegacyProfiles VALUES(?,?,?,?)",(name,login,role,phone(number)))
    for i,row in enumerate(data['packages'],1):
        db.execute("INSERT INTO LegacyPackages VALUES(?,?,?,?,?,'Active')",(i,*row))
    for i,(name,price) in enumerate(data['services'][:-1],1):
        old=db.execute("SELECT name,price FROM Services WHERE id=? OR name=?",(str(i),name)).fetchall()
        if old and old!=[(name,price)]:
            raise ValueError(f"Service conflict at row {i}")
        if not old:
            db.execute("INSERT INTO Services(payload) VALUES(?)",(json.dumps(dict(id=str(i),name=name,price=price)),))
    db.execute("INSERT INTO PendingServices VALUES(?,?)",data['services'][-1])
    db.execute("UPDATE workspace SET meta=json_set(meta,'$.version',json_extract(meta,'$.version')+1) WHERE id=1")
    if db.execute("PRAGMA foreign_key_check").fetchall() or db.execute("PRAGMA integrity_check").fetchone()!=('ok',):
        raise ValueError("Database validation failed")
    db.commit()
    return True

if __name__=='__main__':
    data=json.loads(Path(__file__).with_name('fewtables.private.json').read_text())
    path=Path(sys.argv[1]).resolve(strict=True)
    backup=path.with_name('before-fewtables-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S%f')+'.sqlite3')
    with sqlite3.connect(path.as_uri()+'?mode=rw',uri=True) as db:
        with sqlite3.connect(backup) as copy:
            db.backup(copy)
        print('Backup',backup)
        print('Applied',apply(db,data))
        for t in ('Staff','Services','Users','LegacyProfiles','LegacyPackages','PendingServices','Members','Receipts','Attendance'):
            print(t,db.execute('SELECT count(*) FROM '+t).fetchone()[0])
