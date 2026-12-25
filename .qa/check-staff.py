import sqlite3, pathlib, os, datetime, sys
sql=pathlib.Path('database/staff_ids.sql').read_text()
paths=[pathlib.Path('database/Vardhana.sqlite3').resolve(), pathlib.Path(os.environ['LOCALAPPDATA'])/'com.vardhana.academy/academy.sqlite3']
for p in paths:
    apply='--apply' in sys.argv
    db=sqlite3.connect(p.as_uri()+('?mode=rw' if apply else '?mode=ro'),uri=True)
    if apply:
        backup=p.with_name('before-staff-ids-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')+'.sqlite3')
        assert not backup.exists()
        with sqlite3.connect(backup) as copy: db.backup(copy)
        copy.close()
        print(backup)
    else:
        copy=sqlite3.connect(':memory:')
        db.backup(copy)
        db.close()
        db=copy
    db.execute('pragma foreign_keys=on')
    def links():
        return [db.execute(f"select t.id,s.name,s.phone from {t} t left join Staff s on s.id=t.teacher order by t.id").fetchall() for t in ('Receipts','Attendance')]
    before=links()
    db.executescript('BEGIN IMMEDIATE;\n'+sql)
    assert links()==before
    assert not db.execute('pragma foreign_key_check').fetchall()
    print(db.execute('select id from Staff order by id').fetchall(),[len(a) for a in before])
    assert db.execute('pragma integrity_check').fetchone()==('ok',)
    db.commit()
    db.close()
