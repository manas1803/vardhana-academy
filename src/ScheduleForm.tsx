import { useState } from "react";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const separator = /\s*(?:[-–—]|\bto\b)\s*/i;

export function readDays(name: string) {
  if (/^all days$/i.test(name.trim())) return weekdays;
  const range = name.split(separator);
  const index = (day: string) => weekdays.findIndex(w => w.toLowerCase() === day.trim().toLowerCase());
  if (range.length === 2) {
    const [first,last] = range.map(index);
    if (first < 0 || last < 0) return [];
    return weekdays.filter((_,i) => first <= last ? i >= first && i <= last : i >= first || i <= last);
  }
  const days = name.split(/,|&|\band\b/i).map(index);
  return days.includes(-1) ? [] : weekdays.filter((_,i) => days.includes(i));
}

function dayLabel(selected: string[]) {
  const days = weekdays.filter(day => selected.includes(day));
  if (days.length === 7) return "All days";
  if (days.length <= 2) return days.join(" & ");
  const last = days[days.length-1];
  return weekdays.indexOf(last) - weekdays.indexOf(days[0]) === days.length-1
    ? days[0] + " – " + last : days.join(", ");
}

function readTime(value: string) {
  const match = /^(\d{1,2}):([0-5]\d)\s*(am|pm)?$/i.exec(value.trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const suffix = match[3]?.toUpperCase();
  if (suffix ? hour < 1 || hour > 12 : hour > 23) return "";
  const h = suffix ? hour % 12 + (suffix === "PM" ? 12 : 0) : hour;
  return String(h).padStart(2,"0") + ":" + match[2];
}

function timeLabel(time: string) {
  const [hour,minute] = time.split(":");
  return (+hour % 12 || 12) + ":" + minute + (+hour < 12 ? " AM" : " PM");
}

function readSlot(name: string) {
  const parts = name.split(separator);
  return parts.length === 2 ? parts.map(readTime) : ["",""];
}

type Option = {id: string; name: string};
type Props = {
  kind: "Days" | "Timings";
  current?: Option;
  options: Option[];
  busy: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
};

export default function ScheduleForm({kind,current,options,busy,onSave,onCancel}: Props) {
  const original = current?.name ?? "";
  const isDays = kind === "Days";
  const [selected,setSelected] = useState(()=>readDays(original));
  const [[start,end],setSlot] = useState(()=>readSlot(original));
  const [attempted,setAttempted] = useState(false);
  const name = isDays ? dayLabel(selected) : start && end ? timeLabel(start)+" – "+timeLabel(end) : "";
  const matches = (label: string) => isDays ? dayLabel(readDays(label)) === name
    : readSlot(label).join("/") === start + "/" + end;
  const error = !name ? (isDays ? "Select at least one weekday." : "Choose both a start and an end time.")
    : !isDays && end <= start ? "End time must be later than start time on the same day."
    : options.some(o=>o.id !== current?.id && matches(o.name)) ? "This schedule already exists." : "";
  return <form className="schedule" onSubmit={e=>{
    e.preventDefault();
    setAttempted(true);
    if (!busy && !error) onSave(matches(original) ? original : name);
  }}>
    {isDays ? <fieldset>
      <legend>Teaching days</legend>
      <div className="weekday-options">
        {weekdays.map(day=><label key={day}>
          <input type="checkbox" checked={selected.includes(day)}
            onChange={e=>setSelected(e.target.checked ? [...selected,day] : selected.filter(d=>d!==day))}/>
          {day}
        </label>)}
      </div>
      <button type="button" onClick={()=>setSelected(selected.length===7 ? [] : weekdays)}>
        {selected.length===7 ? "Clear days" : "Select all days"}
      </button>
    </fieldset> : <div className="fields">
      <label>Start time<input type="time" required value={start} onChange={e=>setSlot([e.target.value,end])}/></label>
      <label>End time<input type="time" required value={end} onChange={e=>setSlot([start,e.target.value])}/></label>
    </div>}
    {error && (attempted || name) ? <p role="alert">{error}</p>
      : <p>{name || (isDays ? "Select the days for this schedule." : "Choose a time range within one day.")}</p>}
    <button className="main" disabled={busy}>Save</button>
    <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
  </form>;
}
