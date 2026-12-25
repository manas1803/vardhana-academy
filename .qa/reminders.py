"""Exercise the deployed SQL on a simulated India clock in an isolated database."""
import datetime as dt
import json
from pathlib import Path
import sqlite3

db = sqlite3.connect(":memory:")
db.executescript(Path("database/schema.sql").read_text())
base = Path("src-tauri/src")
schema = (base/"messaging.sql").read_text()
reminders = (base/"reminders.sql").read_text()
db.executescript(schema)
# Simulate the old trigger, then apply the migration used by desktop startup.
import re
db.executescript("DROP TRIGGER welcome_message; CREATE TRIGGER welcome_message AFTER INSERT ON Receipts BEGIN SELECT 'waConsent'; END;")
code=(base/"storage.rs").read_text()
legacy=re.search('"([^"]*SELECT EXISTS[^"]*waConsent[^"]*)"',code)[1]
assert db.execute(legacy).fetchone()==(1,)
drops=re.search('"(DROP TRIGGER[^"]*)"',code)[1]
db.executescript('BEGIN;'+drops+schema+'COMMIT;')
assert db.execute(legacy).fetchone()==(0,)
db.executescript(schema)
def insert(table, **data):
    db.execute(f"INSERT INTO {table}(payload) VALUES(?)", (json.dumps(data),))
phone = "+919876543210"
insert("Members", id="1", name="Synthetic", phone=phone, smsConsent=phone)
insert("Members", id="2", name="No consent", phone=phone, sms="Yes")
insert("Courses", id="1", name="Swimming")
db.execute("SAVEPOINT manual")
today = db.execute("SELECT date('now','+330 minutes')").fetchone()[0]
end = db.execute("SELECT date('now','+330 minutes','+7 days')").fetchone()[0]
insert("Receipts", id="90", mid="1", course="1", start=today,end=end,sessions=10)
insert("Attendance", id="100", mid="1", receipt="90", date=today)
db.execute(reminders, ("00",))
assert db.execute("SELECT count(*) FROM outbox").fetchone()==(0,)
assert db.execute("SELECT count(*) FROM Attendance").fetchone()==(1,)
db.execute("INSERT INTO automatic_channels VALUES('WhatsApp'),('SMS')")
assert db.execute("SELECT count(*) FROM outbox").fetchone()==(0,)
print("Manual enrollments, reminders and attendance produced no paid jobs")
db.execute("ROLLBACK TO manual")
db.execute("RELEASE manual")
db.execute("INSERT INTO automatic_channels VALUES('WhatsApp'),('SMS')")
for n in ("1","2"):
    insert("Receipts", id=n, mid=n, course="1", start="2030-04-01",end="2030-04-30",sessions=10)
assert db.execute("SELECT kind,receipt FROM outbox ORDER BY receipt").fetchall()==[("welcome","1"),("welcome","2")]
for offset in range(30,-4,-1):
    day = dt.date(2030,4,30)-dt.timedelta(days=offset)
    for hour in ["08:59","09:00","12:00","22:00"]:
        query=reminders.replace("'now','+330 minutes'",f"'{day} {hour}'")
        db.execute(query,("09",))
        db.execute(query,("09",))
        events=db.execute("SELECT kind,channel,receipt FROM outbox WHERE event LIKE ?",("%:"+str(day),)).fetchall()
        expect=[]
        if hour!="08:59":
            if 0<=offset<=29:
                expect=[("reminder","SMS","1")]
        assert events==expect, (offset,hour,events)
assert db.execute("SELECT count(*) FROM outbox").fetchone()==(32,)
db.execute("UPDATE Receipts SET payload=json_set(payload,'$.cancel',1)")
assert db.execute("SELECT count(*) FROM message_context WHERE skip IS NULL").fetchone()==(0,)
assert not db.execute("pragma foreign_key_check").fetchall()
print("Reminder dates, 09:00 IST, idempotency, shared phone opt-out and cancellation passed.")

db.execute("INSERT INTO outbox(kind,channel,receipt,phone,event) values('expired','WhatsApp','1',?,'old')",(phone,))
assert db.execute("select skip from message_context where kind='expired'").fetchone()==('WhatsApp reminders disabled',)
print('Legacy upgrade and WhatsApp expiry suppression passed')

# Each new visit has its own SMS and session count, independent of reminder enrollment.
db.execute("UPDATE Receipts SET payload=json_set(payload,'$.cancel',0)")
for event,remaining in [('a',9),('b',8)]:
    insert("Attendance",id=event,mid="2",receipt="2",date=today,smsRemaining=remaining)
insert("Attendance",id="old",mid="2",receipt="2",date=today,sourceCourse="History")
db.execute("UPDATE Attendance SET payload=payload")
assert db.execute("SELECT event,channel,remaining,skip FROM message_context WHERE kind='attendance' ORDER BY event").fetchall()==[('a','SMS',9,None),('b','SMS',8,None)]
db.execute("DELETE FROM Attendance WHERE id='b'")
assert db.execute("SELECT skip FROM message_context WHERE event='b'").fetchone()==('Removed attendance',)
db.execute("UPDATE Members SET payload=json_set(payload,'$.phone','+919876543211') WHERE id='2'")
assert db.execute("SELECT state FROM outbox WHERE event='a'").fetchone()==('skipped',)
print("Repeat attendance, SMS-only routing, import exclusion, deletion and contact changes passed")
