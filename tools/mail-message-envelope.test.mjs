import test from 'node:test';
import assert from 'node:assert/strict';
import { addressRows, copyContent, sameCopy } from '../src/app/features/inbox/chat/message-envelope.ts';

const link = {sourceKey:'customer-21',messageId:17,threadId:3,email:'planning@example.test',subject:'Levering',sentAt:'2026-12-12T12:00:00Z'};
const sender = {email:'studio@example.test',name:'Studio'};
const receiver = {email:'atelier@example.test',name:'Atelier'};
const cc = {email:'planning@example.test',name:'Planning'};
const file = {id:21,fileName:'Levering.pdf',inline:false};
const sent = {
  id:17,threadId:3,direction:'OUT',from:sender,to:[receiver],cc:[cc],
  bcc:[{name:'Niet tonen',email:'privé@example.test'}],bodyLoaded:true,bodyReady:true,
  ownText:'Donderdag past.',bodyText:'Donderdag past.\nOude mail',bodyHtml:'<div>HTML</div>',
  attachments:[file,{id:22,fileName:'logo.jpg',inline:true}],
};

test('The visible envelope uses the actual message and never a blind recipient',()=>{
  assert.deepEqual(addressRows(sent),[
    {label:'Van',addresses:[sender]},{label:'Aan',addresses:[receiver]},{label:'Cc',addresses:[cc]},
  ]);
  assert.deepEqual(addressRows({from:sender,to:[],cc:[]}),[{label:'Van',addresses:[sender]}]);
  assert.deepEqual(addressRows({from:sender,to:[],cc:[cc]}).map(row=>row.label),['Van','Cc']);
});

test('A copy only exposes its own text, visible envelope and non-inline files',()=>{
  const shown=copyContent(link,[{...sent,id:18,ownText:'Andere klant'},sent]);
  assert.deepEqual(shown,{addresses:addressRows(sent),text:'Donderdag past.',files:[file]});
  assert.doesNotMatch(JSON.stringify(shown),/privé|bcc|logo.jpg|HTML|Andere klant|Oude mail/);
  const filesOnly=copyContent(link,[{...sent,ownText:null,bodyText:null}]);
  assert.deepEqual(filesOnly.files,[file]);
  assert.equal(filesOnly.text,'');
});

test('A different message, thread, direction, explicit Cc or unavailable body never appears',()=>{
  assert.equal(copyContent(link,[]),null);
  for(const delta of [
    {id:16},{threadId:2},{direction:'IN'},{cc:[receiver]},{bodyReady:false},{bodyLoaded:false},
    {attachments:[],ownText:' ',bodyText:null,snippet:'Een voorvertoning'},
  ]) assert.equal(copyContent(link,[{...sent,...delta}]),null);
});

test('When the provider left Cc out, only the server-confirmed recipient is used',()=>{
  assert.equal(copyContent(link,[{...sent,cc:[]}]).addresses.at(-1).addresses[0].email,link.email);
  assert.ok(copyContent({...link,email:'PLANNING@example.test'},[sent]));
  assert.equal(copyContent({...link,email:''},[sent]),null);
});

test('Copy expansion cannot be reused after a chat, source or recipient change',()=>{
  assert.ok(sameCopy(link,{...link}));
  assert.equal(sameCopy(link,null),false);
  for(const delta of [{messageId:18},{threadId:9},{sourceKey:'supplier-8'},{email:'someone@example.test'}]) {
    assert.equal(sameCopy(link,{...link,...delta}),false);
  }
});
