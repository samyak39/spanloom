/** Read a restricted OTLP/JSON projection. Unknown attributes and prompt text are never exported. */
function nanos(n) {
  if (typeof n !== "string" && !Number.isSafeInteger(n)) throw Error("Use strings for nanosecond timestamps")
  if (!/^\d{1,20}$/.test(String(n))) throw Error('Invalid nanosecond timestamp')
  return BigInt(n)
}
function number(v) {
  const n = Number(v ?? 0)
  if (!Number.isSafeInteger(n) || n < 0 || n > 1e10) throw Error('Invalid token count')
  return n
}
function label(s, fallback='') {
  return String(s ?? fallback).slice(0,160)
}
function attribute(list = [], ...names) {
  for (const key of names) {
    const v = list.find(item=>item.key===key)?.value
    if (v) return v.stringValue ?? v.intValue ?? v.doubleValue
  }
}
export function decode(doc) {
  if (!Array.isArray(doc?.resourceSpans)) throw Error('Expected OTLP JSON with resourceSpans.')
  const groups = new Map()
  let count = 0
  for (const resource of doc.resourceSpans) {
    const service = label(attribute(resource.resource?.attributes,'service.name'),'unknown')
    for (const scope of resource.scopeSpans ?? []) {
      for (const span of scope.spans ?? []) {
        if (++count > 5000) throw Error('Limit of 5,000 spans per file.')
        const id = label(span.spanId).toLowerCase()
        const trace = label(span.traceId).toLowerCase()
        const parent = label(span.parentSpanId).toLowerCase()
        if (/^0+$/.test(id) || /^0+$/.test(trace) || !/^[a-f0-9]{16}$/.test(id) || !/^[a-f0-9]{32}$/.test(trace) ||
            (parent && !/^[a-f0-9]{16}$/.test(parent))) throw Error('Expected hexadecimal trace and span IDs.')
        const start = nanos(span.startTimeUnixNano), end = nanos(span.endTimeUnixNano)
        if (end < start) throw Error('Negative duration for ' + id)
        const get = (...keys)=>attribute(span.attributes,...keys)
        const kind = label(get('openinference.span.kind','gen_ai.operation.name'),'operation').toLowerCase()
        const row = {id, trace, service, parent, name:label(span.name,'unnamed'), kind,
          model:label(get('gen_ai.response.model','gen_ai.request.model','llm.model_name')),
          error:[2,'STATUS_CODE_ERROR'].includes(span.status?.code), start, end,
          input:number(get('gen_ai.usage.input_tokens','llm.token_count.prompt','gen_ai.usage.prompt_tokens')),
          output:number(get('gen_ai.usage.output_tokens','llm.token_count.completion','gen_ai.usage.completion_tokens'))}
        if (!groups.has(trace)) groups.set(trace, [])
        groups.get(trace).push(row)
      }
    }
  }
  if (!count) throw Error('No spans in this export.')
  return [...groups].map(([id,rows])=> {
    const t0 = rows.reduce((t,r)=>r.start<t?r.start:t,rows[0].start)
    return {id, rows:rows.map(r=>({...r,start:Number(r.start-t0)/1e6,end:Number(r.end-t0)/1e6}))}
  })
}

// Length of the union of direct children, clipped to the parent interval.
export function covered(parent, children) {
  let cursor = parent.start, total = 0
  for (const child of [...children].sort((a,b)=>a.start-b.start)) {
    const left = Math.max(cursor,child.start)
    const right = Math.min(parent.end,child.end)
    total += Math.max(0,right-left)
    cursor = Math.max(cursor,right)
  }
  return total
}
export function analyze(trace, rates={input:3,output:12}) {
  if (![rates.input,rates.output].every(n=>Number.isFinite(n)&&n>=0&&n<=1e6)) throw Error('Check token prices.')
  const nodes = new Map(), warnings = [], roots = []
  for (const row of trace.rows) {
    if (nodes.has(row.id)) throw Error('Duplicate span ID ' + row.id)
    nodes.set(row.id,{...row, children:[]})
  }
  for (const row of nodes.values()) {
    const parent = nodes.get(row.parent)
    if (!parent) {
      roots.push(row)
      if (row.parent) warnings.push('Missing parent for '+row.name)
    } else {
      if (parent.start>row.start || parent.end<row.end) warnings.push('Outside parent interval: '+row.name)
      parent.children.push(row)
    }
  }
  const flat = []
  const stack = roots.sort((a,b)=>b.start-a.start).map(row=>[row,0])
  while (stack.length) {
    const [node,depth] = stack.pop()
    const {children,...row} = node
    const duration = row.end-row.start
    const self = Math.max(0,duration-covered(row,children))
    const cost = (row.input*rates.input+row.output*rates.output)/1e6
    flat.push({...row,depth,duration,self,cost})
    for (const child of children.sort((a,b)=>b.start-a.start)) stack.push([child,depth+1])
  }
  if (flat.length !== nodes.size) throw Error('Cyclic span parent references')
  const sum = k=>flat.reduce((s,r)=>s+r[k],0)
  return {id:trace.id, name:flat[0].name, spans:flat, duration:Math.max(...flat.map(r=>r.end)),
    errors:flat.filter(r=>r.error).length,input:sum('input'),output:sum('output'),cost:sum('cost'),
    hotspot:flat.reduce((a,b)=>b.self>a.self?b:a).id,warnings}
}
export function budgets(report, {ms=2500,usd=.025,errors=0}={}) {
  if (![ms,usd,errors].every(x=>Number.isFinite(x)&&x>=0)) throw Error('Invalid budgets')
  return [report.duration>ms && 'latency',report.cost>usd && 'spend',report.errors>errors && 'errors'].filter(Boolean)
}

export function sample() {
  const hex = n=>n.toString(16).padStart(16,'0')
  const runs = [['Support · refund',1,2],['Docs · search',.62,0],['Triage · escalation',1.43,1],
                ['Orders · tracking',.79,0],['Support · policy',.89,0]]
  const spans = []
  runs.forEach(([title,scale,fail],index)=>{
    const attr = (key,v)=>({key,value:typeof v==='string'?{stringValue:v}:{intValue:String(v)}})
    const time = ms=>String(1720000000000000000n + BigInt(index)*6000000000n + BigInt(Math.round(ms*scale*1e6)))
    function add(n,p,name,kind,start,end,tokens,failed=false) {
      const attrs = [attr('openinference.span.kind',kind)]
      if (tokens) attrs.push(attr('gen_ai.request.model',n===2?'router-small':'writer-large'),
        attr('gen_ai.usage.input_tokens',tokens[0]),attr('gen_ai.usage.output_tokens',tokens[1]))
      spans.push({traceId:hex(3301)+hex(843+index),spanId:hex(n),parentSpanId:p?hex(p):'',
        startTimeUnixNano:time(start),endTimeUnixNano:time(end),name,status:{code:failed?2:1},attributes:attrs})
    }
    add(1,0,title,'agent',0,2840)
    add(2,1,'Classify intent','llm',30,360,[350,24])
    add(3,1,'Gather context','chain',370,1320)
    add(4,3,'Search policy','retriever',380,1090)
    add(5,3,'Account lookup','tool',400,fail?785:1210,null,!!fail)
    if (fail) add(6,3,'Retry lookup','tool',826,1220)
    add(7,3,'Rerank passages','tool',1100,1300)
    add(8,1,'Draft response','llm',1350,2590,[2150+index*310,464+index*30])
    add(9,1,'Check citations','tool',2610,2790,null,fail===2)
  })
  return {resourceSpans:[{resource:{attributes:[{key:'service.name',value:{stringValue:'support-demo'}}]},
    scopeSpans:[{scope:{name:'example'},spans}]}]}
}
