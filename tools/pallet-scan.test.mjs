import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cartonSight, gtin, matchCarton, nextPieces, totals } from '../src/app/features/sales/scan/pallet-scan-model.ts';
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
