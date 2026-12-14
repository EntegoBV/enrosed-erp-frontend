import test from 'node:test';
import assert from 'node:assert/strict';
import { briefText, calendarLines, collisions, samePoint } from '../src/app/features/inbox/agenda/agenda-model.ts';
import { addDaysIso, monthCells } from '../src/app/features/dashboard/agenda-days.ts';

const today = '2026-10-25';
const event = {id:7, title:'Bezoek', kind:'EVENT', onDate:today, atTime:'09:15', done:false,
  pinned:true, note:'Persoonlijke notitie', parentId:null, attachments:[{id:2,filename:'offerte.pdf'}]};
const child = {...event,id:8,kind:'TASK',title:'Stalen',parentId:7,pinned:false,atTime:'08:15:00'};
const follow = {id:7,title:'Voorstel opvolgen',dueOn:today,dueTime:'09:15:00',doneAt:null,detail:'Privé'};
const unscheduled = {...child,id:9,title:'Navragen',onDate:null,atTime:null};
const done = {...child,id:10,done:true,title:'Verstuurd',atTime:null};

test('Agenda keeps ERP and mail IDs independent, orders by minute and drops finished mail tasks',()=>{
  const rows=calendarLines([unscheduled,event,child,done],[follow,{...follow,id:2,doneAt:'2026-10-23T12:23Z'}]);
  assert.deepEqual(rows.map(row=>row.key),['erp-8','erp-7','mail-7','erp-10','erp-9']);
  assert.equal(rows[0].point.parentId,7);
  assert.equal(rows[1].pinned,true);
  assert.equal(rows[2].task,follow);
  assert.equal(rows[3].done,true);
  assert.equal(child.atTime,'08:15:00');
});

test('AI brief includes only the selected day’s open titles and public times',()=>{
  const rows=calendarLines([event,child,done,unscheduled,{...event,id:11,onDate:'2026-10-26',title:'Morgen'}],[follow]);
  assert.equal(briefText(rows,today),'08:15 · Taak · Stalen\n09:15 · Afspraak · Bezoek\n09:15 · Taak · Voorstel opvolgen');
  assert.equal(briefText(rows,'2026-10-24'),'');
});

test('Conflicts skip the edited ERP item, include the same mail ID and ignore closed or undated entries',()=>{
  const rows=calendarLines([event,child,{...done,atTime:'09:15'},unscheduled],[follow]);
  assert.deepEqual(collisions(event,rows).map(row=>row.key),['mail-7']);
  assert.equal(collisions({...event,id:null},rows).length,2);
  assert.deepEqual(collisions(child,rows),[]);
  assert.deepEqual(collisions({...event,done:true},rows),[]);
  assert.deepEqual(collisions(unscheduled,rows),[]);
});

test('A concurrent edit or removal blocks overwriting the planner item',()=>{
  assert.equal(samePoint(child,{...child}),true);
  assert.equal(samePoint(child,undefined),false);
  for(const [key,value] of Object.entries({id:9,title:'Wijziging',kind:'EVENT',done:true,pinned:true,onDate:null,
    atTime:null,note:'Gewijzigd',parentId:null}))assert.equal(samePoint(child,{...child,[key]:value}),false,key);
});

test('One complete week includes the change to winter time without a skipped or repeated day',()=>{
  const dates=monthCells(2026,10,'fit').map(cell=>cell.date);
  assert.equal(dates.length%7,0);
  assert.equal(new Set(dates).size,dates.length);
  assert.deepEqual(dates.slice(dates.indexOf(today)-1,dates.indexOf(today)+2),['2026-10-24',today,'2026-10-26']);
  assert.equal(addDaysIso(today,6),'2026-10-31');
});
