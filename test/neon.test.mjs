import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {review,makeRequest,checked} from '../neon.mjs';

const post={id:'private-id-01',channel:'x',text:'作ろうか。'};
const source={format:'workposts-review-1',xPlan:'premium',notePlan:'standard',posts:[post]};
const entry={index:1,channel:'x',text:'作ろうか',comment:'文末を調整'};
const event=(posts=[entry],extra={})=>JSON.stringify({event:'result',result:{status:'SUCCESS',response:JSON.stringify({posts}),...extra}});
test('checks input whitelist, number of drafts, plans, duplicate IDs and private data before starting agy',()=>{
  for(const patch of [{xPlan:'pro'},{notePlan:'free'},{accounts:{}},{posts:[]},{posts:Array.from({length:31},(_,i)=>({...post,id:'a'+i}))},{posts:[post,post]},
    ...[{id:' '},{text:'token=z'},{text:'名前 test@example.com'},{channel:'substack'},{imageUrl:'https://example.com/file'}].map(p=>({posts:[{...post,...p}]}))]){
    assert.throws(()=>makeRequest({...source,...patch}));
  }
  const s=makeRequest(source);assert.match(s,/Premium/);assert.ok(!s.includes(post.id));
  assert.match(makeRequest({...source,xPlan:'free'}),/通常枠/);
});
test('rejects incomplete, non-Neon or unsupported output and unexpected tool calls',()=>{
  for(const s of ['oops',event([]),event([entry,entry]),event(undefined,{status:'ERROR'}),event(undefined,{model:'other'}),
    event()+'\n'+event(),'{"event":"step_update","step_update":{"step_type":"run_command"}}\n'+event(),
    ...[{index:2},{channel:'note'},{comment:''},{text:'token=test'},{publish:true}].map(p=>event([{...entry,...p}]))])assert.throws(()=>checked(source,s));
});
test('isolated CLI receives one prompt on stdin, refuses overwrites, outputs indexed local IDs and original text',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wp-review-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const argv=[join(dir,'private-source.json'),'--out',join(dir,'checked.json')];
  await writeFile(argv[0],JSON.stringify(source));
  let cwd,prompt='',count=0;
  const launch=(exe,args,options)=>{
    count++;cwd=options.cwd;
    assert.notEqual(cwd,dir);assert.equal(options.shell,false);
    assert.ok(args.includes('--sandbox')&&args.includes('--disable-slash-commands')&&args.includes('gemini-4-neon-xhigh'));
    assert.ok(args.includes('stream-json'));assert.match(args.join(' '),/command\(\*\)/);
    assert.ok(!args.join(' ').includes(post.text));
    const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}});
    proc.stdin.on('data',s=>prompt+=s);
    proc.stdin.on('end',()=>{proc.stdout.end('{"event":"init"}\n'+event()+'\n');setImmediate(()=>proc.emit('close',0))});
    return proc;
  };
  assert.equal(await review(argv,launch),1);
  assert.ok(!existsSync(cwd));
  assert.equal(JSON.parse(prompt).message.content,makeRequest(source));
  assert.deepEqual(JSON.parse(await readFile(argv[2],'utf8')),{format:'workposts-reviewed-1',model:'gemini-4-neon-xhigh',posts:[{...post,original:post.text,text:entry.text,comment:entry.comment}]});
  await assert.rejects(review(argv,launch),/出力先/);assert.equal(count,1);
});
test('no result appears after CLI failure',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wp-review-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const argv=[join(dir,'input.json'),'--out',join(dir,'out.json')];
  await writeFile(argv[0],JSON.stringify(source));
  await assert.rejects(review(argv,()=>{
    const proc=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),kill(){}});
    setImmediate(()=>proc.emit('close',1));return proc;
  }),/正常終了/);
  assert.equal(existsSync(argv[2]),false);
});
