import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {decode,analyze,sample,covered,budgets} from './engine.mjs'

function fixture(change) {
  const doc = sample()
  change(doc.resourceSpans[0].scopeSpans[0].spans)
  return doc
}
const first = doc=>analyze(decode(doc)[0])

test('reused span IDs are independent across traces',()=>{
  assert.deepEqual(decode(sample()).map(t=>t.rows.length),[9,8,9,8,8])
})
test('subtracts overlaps once and clips both boundaries',()=>{
  assert.equal(covered({start:5,end:25},[
    {start:21,end:35},{start:0,end:12},{start:10,end:16},{start:6,end:7}
  ]),15)
})
test('finds the slowest exclusive span across parallel branches',()=>{
  const r=first(sample())
  assert.equal(r.duration,2840)
  assert.equal(r.spans[2].self,30)
  assert.equal(r.spans.find(s=>s.id===r.hotspot).name,'Draft response')
  assert.equal(r.errors,2)
  assert.deepEqual(budgets(r),['latency','errors'])
})
test('prices input and output separately, accepts equality at limits',()=>{
  const r=analyze(decode(sample())[0],{input:1,output:2})
  assert.ok(Math.abs(r.cost-(2500+2*488)/1e6)<1e-12)
  assert.deepEqual(budgets(r,{ms:r.duration,usd:r.cost,errors:2}),[])
  assert.deepEqual(budgets(r,{usd:0}),['latency','spend','errors'])
  assert.throws(()=>budgets(r,{ms:NaN}))
})
test('preserves a 1 ns duration at a large Unix timestamp',()=>{
  const r=first(fixture(rows=>{
    rows.length=1
    rows[0].endTimeUnixNano=String(BigInt(rows[0].startTimeUnixNano)+1n)
  }))
  assert.equal(r.duration,.000001)
})
test('input order does not determine the parent relationship',()=>{
  const d=fixture(rows=>rows.reverse())
  const traces=decode(d)
  assert.deepEqual(analyze(traces.at(-1)),first(sample()))
})
test('records orphans and child overflow as warnings',()=>{
  const r=first(fixture(rows=>{
    rows[1].parentSpanId='f'.repeat(16)
    rows[4].endTimeUnixNano=rows[0].endTimeUnixNano
  }))
  assert.equal(r.warnings.length,2)
  assert.ok(r.spans.every(s=>s.self>=0&&s.self<=s.duration))
})
test('rejects duplicate IDs and cyclic ancestry',()=>{
  assert.throws(()=>first(fixture(a=>a.push(a[0]))),/Duplicate/)
  assert.throws(()=>first(fixture(a=>a[0].parentSpanId=a[2].spanId)),/Cyclic/)
})
test('rejects corrupt input before arithmetic',()=>{
  assert.throws(()=>decode({resourceSpans:[]}),/No spans/)
  assert.throws(()=>decode(fixture(a=>a[0].endTimeUnixNano='0')),/Negative/)
  assert.throws(()=>decode(fixture(a=>a[0].startTimeUnixNano=1.72e18)),/strings/)
  assert.throws(()=>decode(fixture(a=>a[0].spanId='0'.repeat(16))),/hexadecimal/)
  assert.throws(()=>decode(fixture(a=>a[1].attributes[2].value.intValue='-2')),/token count/)
})
test('excludes raw prompt content, events and status messages from output',()=>{
  const r=first(fixture(a=>{
    a[0].attributes.push({key:'gen_ai.prompt',value:{stringValue:'sensitive example'}})
    a[0].events=[{name:'sensitive example'}]
    a[0].status={code:'STATUS_CODE_ERROR',message:'sensitive example'}
  }))
  assert.equal(r.spans[0].error,true)
  assert.doesNotMatch(JSON.stringify(r),/sensitive example/)
})
test('imports a Python asyncio recording and restores context after fork/join',()=>{
  const doc=JSON.parse(execFileSync('python3',['recorder.py'],{encoding:'utf8'}))
  const r=first(doc)
  assert.deepEqual(r.spans.map(s=>s.depth),[0,1,1,1])
  assert.equal(r.input,780)
  assert.equal(r.output,70)
  assert.equal(r.errors,0)
  assert.equal(r.spans.at(-1).name,'Compose')
})

// Command-line checks use an isolated input directory for each test.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('CLI prints a report even when the configured gate fails',t=>{
  const dir=mkdtempSync(join(tmpdir(),'benchmark-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const input=join(dir,'input.json'), settings=join(dir,'config.json')
  writeFileSync(input,JSON.stringify(sample()))
  writeFileSync(settings,JSON.stringify({"limits": {"ms": 0}}))
  const run=(...args)=>spawnSync(process.execPath,['cli.mjs',input,...args],{encoding:'utf8'})
  assert.equal(run().status,0)
  const fail=run(settings)
  assert.equal(fail.status,1)
  assert.ok(JSON.parse(fail.stdout))
  writeFileSync(input,'{invalid')
  assert.equal(run().status,2)
})
