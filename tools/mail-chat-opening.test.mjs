import test from 'node:test';
import assert from 'node:assert/strict';
import { openingPage, FIRST_READ_MS } from '../src/app/features/inbox/data/chat-opening.ts';

const row = {chat:{key:'supplier-8'},messages:[{id:25}]};
const active = ()=>true;
const open = (read,options={limit:12},prefetch=null,current=active) => openingPage(row.chat.key,options,prefetch,read,current);

test('A successful prefetch opens immediately with no extra request',async()=>{
  assert.equal(await open(assert.fail,{},Promise.resolve(row)),row);
  const calls=[];
  assert.equal(await open(opt=>{calls.push(opt);return row;}),row);
  assert.deepEqual(calls,[{limit:12,stamp:'',timeoutMs:FIRST_READ_MS}]);
});
test('An empty cold response or a dropped connection gets one bounded unconditional read',async()=>{
  for(const status of [204,0,502,503,504]) {
    const calls=[];
    assert.equal(await open(async opt=>{
      calls.push(opt);
      if (calls.length===1) {
        if(status===204) return null;
        throw {status};
      }
      return row;
    }),row);
    assert.deepEqual(calls,[{limit:12,stamp:'',timeoutMs:3400},{limit:12,stamp:null,timeoutMs:5000}]);
  }
});
test('A failed prefetch uses only the remaining attempt and never accepts a different chat',async()=>{
  const calls=[];
  await assert.rejects(open(opt=>{calls.push(opt);return {chat:{key:'supplier-3'}};},{bodies:12},Promise.resolve(null)));
  assert.deepEqual(calls,[{bodies:12,stamp:null,timeoutMs:5000}]);
  let count=0;
  await assert.rejects(open(()=>{count++;return null;}));
  assert.equal(count,2);
});
test('A missing search hit can fall back to the conversation. Access and rate errors do not retry',async()=>{
  const calls=[];
  assert.equal(await open(opt=>{calls.push(opt);if(opt.through)throw {status:404};return row;},{through:34}),row);
  assert.equal(calls[1].through,null);
  for(const status of [401,403,429]){
    let count=0;
    await assert.rejects(open(()=>{count++;throw {status};},{through:34}),e=>e.status===status);
    assert.equal(count,1);
  }
});
test('Leaving before a response prevents a retry and discards late results',async()=>{
  let count=0;
  for(const result of [row,null]){
    assert.equal(await open(()=>{count++;return result;},{},null,()=>false),null);
  }
  assert.equal(count,2);
  assert.equal(await open(assert.fail,{},Promise.resolve(null),()=>false),null);
});
