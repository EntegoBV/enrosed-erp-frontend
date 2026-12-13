import test from 'node:test';
import assert from 'node:assert/strict';
import { navRailFor } from '../src/app/core/platform/rail-position.ts';

const none = { top:0, right:0, bottom:0, left:0 };
const trailing = { side:'right', strip:null };

test('unfolded Duo keeps right-hand navigation with and without the landscape media match', () => {
  for (const landscape of [false, true]) {
    assert.deepEqual(navRailFor(true, landscape, none, true), trailing);
    assert.deepEqual(navRailFor(true, landscape, {...none,bottom:34}, true), trailing);
  }
});

test('the real system strip is used exactly once, including a mirrored device', () => {
  for (const side of ['left','right']) {
    assert.deepEqual(navRailFor(true,true,{...none,[side]:84},true), {side,strip:side});
  }
  assert.deepEqual(navRailFor(true,true,{...none,left:59,right:59},false),trailing);
});

test('ordinary portrait phones and desktops retain their own navigation', () => {
  assert.deepEqual(navRailFor(false,true,none,true), {side:null,strip:null});
  assert.deepEqual(navRailFor(true,false,none), {side:null,strip:null});
  assert.deepEqual(navRailFor(true,true,none),trailing);
});
