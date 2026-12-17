import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { plan } from '../cli.mjs';

const env = {FB_PAGE_ID:'17', FB_PAGE_TOKEN:'MOCK', BUFFER_X_ID:'channel_02', BUFFER_TOKEN:'MOCK'};
const handlers = {meta:{},buffer:{}};
const item = (fields={}) => ({
  group:randomUUID(), id:randomUUID(), channel:'facebook', state:'ready',
  text:'動作確認', imageUrl:null, alt:'', dueAt:'', ...fields
});
const queue = (...posts) => ({format:'workposts-1', posts});
const wrongAccount = /アカウントIDと現在の設定が一致しません/;

test('複数の予約はそれぞれの照合済みIDで送信先を決める',()=>{
  const facebook = item({expectedAccountId:'17'});
  const other = item({channel:'x',expectedAccountId:'channel_02'});
  const batch = plan(queue(facebook,other),env,handlers);
  assert.deepEqual(batch.items.map(i=>i.account),['17','channel_02']);
  assert.throws(()=>plan(queue(facebook,other),{...env,BUFFER_X_ID:'channel_01'},handlers),wrongAccount);
});

test('送信先の変更、環境設定の欠落、IDの欠落や型違いは予約全体を停止',()=>{
  const bound = item({expectedAccountId:'17'});
  for(const settings of [{...env,FB_PAGE_ID:'18'},{}]) {
    assert.throws(()=>plan(queue(bound),settings,handlers),wrongAccount);
  }
  for(const invalid of [item(),...['',null,17,' 17','017'].map(expectedAccountId=>item({expectedAccountId}))]) {
    assert.throws(()=>plan(queue(bound,invalid),env,handlers),wrongAccount);
  }
});

test('全件に照合IDがない従来の予約は同じ宛先なら承認コードと履歴を引き継ぐ',()=>{
  const legacy = item();
  const before = plan(queue(legacy),env,handlers);
  const bound = plan(queue({...legacy,expectedAccountId:'17'}),env,handlers);
  assert.equal(before.code,bound.code);
  assert.equal(before.items[0].digest,bound.items[0].digest);
  assert.equal(plan(queue(legacy),{},handlers).items[0].account,null);
});
