import test from 'node:test';
import assert from 'node:assert/strict';
import { handledMark, matchesChatStatus, chatSwipe } from '../src/app/features/inbox/list/handled.ts';
import { swipeGeometry, swipeRelease, clampSwipeOffset } from '../src/app/shared/row-actions.ts';

const waiting = { archived:false, toAnswer:true, starred:true, unread:1, assigneeName:'Een collega' };
const handled = { ...waiting, archived:true, toAnswer:false, handledByName:'Emre' };

test('A check leaves the conversation in All and in its other applicable views', () => {
  for (const filter of ['ALL', 'UNREAD', 'STARRED']) assert.equal(matchesChatStatus(handled, filter), true);
  assert.equal(matchesChatStatus({...handled,unread:0}, 'UNREAD'),false);
  assert.equal(matchesChatStatus(handled,'TO_ANSWER'),false);
  assert.equal(matchesChatStatus(handled,'ARCHIVED'),true);
  assert.equal(matchesChatStatus(waiting,'ALL'),true);
  assert.equal(matchesChatStatus(waiting,'TO_ANSWER'),true);
});

test('The colleague is the person who handled the message, regardless of who is assigned', () => {
  assert.deepEqual(handledMark(handled), { word:'Emre', description:'Afgehandeld door Emre' });
  assert.equal(handledMark({...handled,handledByName:'  Berat  '}).word,'Berat');
  assert.equal(handledMark({...handled,handledByName:null}).word,'Afgehandeld');
  assert.equal(handledMark({archived:true}).word,'Afgehandeld');
  assert.equal(handledMark({...waiting,handledByName:'Emre'}),null);
  assert.equal(handledMark(waiting),null);
});

test('Left reveals the check, then commits. Right exposes the two other choices only.', () => {
  const {start,end,full}=chatSwipe;
  const release=x=>swipeRelease(clampSwipeOffset(x,start,end),start,end,full);
  assert.deepEqual(release(-10),{side:null,action:'close'});
  assert.deepEqual(release(-76),{side:'end',action:'reveal'});
  assert.equal(swipeGeometry(end).rest,76);
  assert.equal(swipeGeometry(start).rest,152);
  assert.equal(release(1-swipeGeometry(end).commit).action,'reveal');
  assert.deepEqual(release(-swipeGeometry(end).commit),{side:'end',action:'commit'});
  assert.deepEqual(release(-380),{side:'end',action:'commit'});
  assert.deepEqual(release(380),{side:'start',action:'reveal'});
});
