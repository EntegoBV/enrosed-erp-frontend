import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeUnit, canAddUnit, cartonSight, checklist, countedPieces, gtin, matchCarton, nextPieces, pickedArticles, totals, undoPieces } from '../src/app/features/sales/scan/pallet-scan-model.ts';
import { createCartonReader } from '../src/app/features/sales/scan/carton-reader.ts';

const rose = { productId:1, outer:'2000000000015', inner:'2000000000053', article:'2000000000060',
  perCarton:12, expected:2, scanned:0, partials:[] };
const white = { ...rose, productId:2, outer:'2000000000022', expected:2, scanned:1, partials:[3] };
const a = { position:1, label:'Pallet 1', lines:[rose] };
const b = { position:2, label:'Raamkant', lines:[white, { ...rose, expected:1 }] };
const state = { units:[a,b] };

test('A carton code has a real check digit. GTIN-14 padding preserves the underlying EAN.', () => {
  assert.equal(gtin(' 02000000000015\r'), rose.outer);
  assert.equal(gtin('10012345678902'), '10012345678902');
  for (const corrupt of ['2000000000016','', 'ENR-P01', '20000000', '2 000000 000015', '0'.repeat(30)]) {
    assert.equal(gtin(corrupt),null);
  }
});

test('Repeated frames are one carton. The same product is eligible after a clear gap.', () => {
  const see = cartonSight();
  assert.equal(see(rose.outer, 100), rose.outer);
  for (let i=2;i<24;i++) assert.equal(see(rose.outer, i*100),null);
  assert.equal(see(null,2400),null);
  assert.equal(see('0'+rose.outer,2500),null);
  for (let i=26;i<=32;i++) see(null,i*100);
  assert.equal(see(rose.outer,3300),rose.outer);
  assert.equal(see(white.outer,3450),white.outer);
});

test('A carton stays latched across a multiple-label warning or an inner code', () => {
  const see = cartonSight(code => 'line' in matchCarton(state,a,code));
  assert.equal(see(rose.outer, 100), rose.outer);
  assert.equal(see('', 200), '');
  assert.equal(see(rose.outer, 300), null);
  assert.equal(see(rose.inner, 400), rose.inner);
  assert.equal(see(rose.outer, 1200), null);
  for (const t of [1300,1550,1810]) see(null,t);
  assert.equal(see(rose.outer, 2000), rose.outer);
});

test('Only an outer label for this order counts. Never treat an inner code or an ambiguous label as a scan.', () => {
  assert.equal(matchCarton(state,a,rose.outer).line.productId,1);
  assert.match(matchCarton(state,a,rose.inner).issue,/Artikelcode/);
  assert.match(matchCarton(state,a,rose.article).issue,/Artikelcode/);
  assert.match(matchCarton(state,a,'2000000000039').issue,/niet bij/);
  assert.match(matchCarton({units:[a,{...b,lines:[{...white,outer:rose.outer}]}]},a,rose.outer).issue,/Dubbele/);
});

test('Wrong pallet and filled product direct the picker to the right unit, without counting there', () => {
  assert.equal(matchCarton(state,a,white.outer).target,2);
  const full = { ...a, lines:[{ ...rose, scanned:2 }] };
  assert.equal(matchCarton({units:[full,b]},full,rose.outer).target,2);
  assert.equal(totals(b).scanned,1);
  assert.equal(matchCarton({units:[full]},full,rose.outer).issue, 'Alle dozen van dit artikel zijn geteld.');
  assert.equal(totals(full).ready,true);
});

test('A part-filled outer carton is one carton with the exact remaining contents', () => {
  assert.equal(nextPieces(white),3);
  assert.equal(nextPieces({...white,scanned:0}),12);
  assert.deepEqual(totals(b),{scanned:1,expected:3,ready:false});
});

test('Self-loading keeps a local count, the remaining order, and the same revision across pallets', () => {
  const first = { ...a, lines: [{ ...rose, expected:1, scanned:1 }, { ...white, expected:1, partials:[] }] };
  const second = { ...b, lines:[] };
  const two = { free:true, total:5, scanned:2, units:[first,second],
    orderLines:[{ ...rose, expected:3, scanned:1, lastId:22 },{ ...white, lastId:29 }] };
  const p1 = activeUnit(two,1), p2 = activeUnit(two,2);
  assert.equal(p1.lines[0].scanned,1);
  assert.equal(p2.lines[0].scanned,0);
  assert.equal(p2.lines[0].expected,2);
  for (const pallet of [p1,p2]) {
    const match = matchCarton(two,pallet,white.outer);
    assert.equal(match.line.lastId,29);
    assert.equal(nextPieces(match.line),3);
    assert.equal(match.line.expected - match.line.scanned,1);
    assert.equal(matchCarton(two,pallet,rose.outer).line.lastId,22);
  }
  assert.equal(canAddUnit(two),false);
  assert.equal(canAddUnit({...two, units:[first]}),true);
  assert.equal(canAddUnit({...two, units:[first],scanned:5}),false);
  assert.equal(canAddUnit({...two, units:[first],changed:true}),false);
  assert.equal(activeUnit(two,3),undefined);
  assert.equal(activeUnit(state,1),a);
});

test('An exhausted SKU on another pallet cannot slip through when self-loading', () => {
  const finished = { ...rose, scanned:2 };
  const s = { free:true, orderLines:[finished,white], units:[{...a,lines:[finished]},{...b,lines:[]}] };
  const selected = activeUnit(s,2);
  assert.equal(selected.lines.length,1);
  assert.equal(matchCarton(s,selected,rose.outer).issue,'Alle dozen van dit artikel zijn geteld.');
  assert.match(matchCarton(s,selected,rose.inner).issue,/Artikelcode/);
  assert.ok(matchCarton(s,selected,white.outer).line);
  assert.deepEqual(checklist(activeUnit(s,1),true,false).map(l=>l.productId),[2,1]);
  assert.deepEqual(checklist(activeUnit(s,1),true,true).map(l=>l.productId),[1]);
});

test('A correction shows the contents of the actual carton being taken back', () => {
  const load={free:true,units:[{...a,lines:[{...white,expected:1,scanned:1}]},{...b,lines:[{...white,expected:1,scanned:1,partials:[]}]}]};
  assert.equal(undoPieces(load,1,2),3);
  assert.equal(undoPieces(load,2,2),12);
  assert.equal(undoPieces(load,2,1),undefined);
});

test('A standalone session has no target and preserves its actual contents and piece count', () => {
  const first = { ...a, lines:[{ ...rose, scanned:2, expected:2 }] };
  const empty = { ...b, lines:[] };
  const loose = { free:true, session:{id:'session'}, total:0, scanned:2, orderLines:[], units:[first] };
  assert.equal(activeUnit(loose,1),first);
  assert.equal(countedPieces(first),24);
  assert.equal(canAddUnit(loose),true);
  assert.equal(canAddUnit({...loose,units:[first,empty]}),false);
  assert.equal(canAddUnit({...loose,blocked:'Gekoppeld'}),false);
  assert.equal(countedPieces(empty),0);
  assert.equal(pickedArticles([first,empty,first])[0].scanned,4);
  assert.equal(first.lines[0].scanned,2);
});

test('An unknown but valid second code cannot re-arm a visible carton before the next presentation', () => {
  const see=cartonSight();
  assert.equal(see(rose.outer,20),rose.outer);
  assert.equal(see(rose.inner,250),rose.inner);
  assert.equal(see(rose.outer,1200),null);
  for(const time of [1300,1500,1800])see(null,time);
  assert.equal(see(rose.outer,1900),rose.outer);
});

function frame(bits) {
  const width = (bits.length+28)*4, height = 180, data = new Uint8ClampedArray(width*height*4).fill(255);
  for (let i=0;i<bits.length;i++) if (bits[i]==='1') {
    for (let y=5;y<height-5;y++) for(let j=0;j<4;j++) {
      const offset=4*(width*y+56+i*4+j);
      data.fill(0,offset,offset+3);
    }
  }
  return { width, height, data };
}

test('The local camera fallback recognises actual EAN-13 and ITF-14 stripes in either direction', () => {
  const read=createCartonReader();
  const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const flip=word=>[...word].map(c=>c==='0'?'1':'0').join('');
  const ean='101'+[...'LLGGLG'].map(mode=>mode==='L'?left[0]:[...flip(left[0])].reverse().join('')).join('')+
    '01010'+[...'000015'].map(n=>flip(left[n])).join('')+'101';
  const patterns=['nnwwn','wnnnw','nwnnw','wwnnn','nnwnw','wnwnn','nwwnn','nnnww','wnnwn','nwnwn'];
  const code='10012345678902';
  let itf='1010';
  for(let i=0;i<code.length;i+=2) for(let j=0;j<5;j++) {
    itf+='1'.repeat(patterns[code[i]][j]==='n'?1:3)+'0'.repeat(patterns[code[i+1]][j]==='n'?1:3);
  }
  itf+='11101';
  for(const [bits,expected] of [[ean,rose.outer],[itf,code]]) {
    assert.equal(read(frame(bits)), expected);
    assert.equal(read(frame([...bits].reverse().join(''))),expected);
  }
  assert.equal(read(frame('0'.repeat(100))),null);
});
