import {decode,analyze,sample,budgets} from './engine.mjs'
import {$,escape as esc,stat,numberText as fmt,percent as pct,bind} from './common.mjs'

let raw, runs, selected, active, rates, limits
const money=x=>'$'+x.toFixed(5)
const ms=x=>x<1&&x>0 ? (x*1000).toFixed(1)+' μs' : (x<100?x.toFixed(1):fmt(x))+' ms'
const color=r=>r.error?'var(--bad)':({__proto__:null,llm:'var(--accent)',chat:'var(--accent)',tool:'#289587',retriever:'#cf8325'})[r.kind]??'#8192b7'
function inspect(r) {
  const pairs=[['Service',r.service],['Model',r.model||'—'],['Start',ms(r.start)],['Duration',ms(r.duration)],
    ['Input / output',fmt(r.input)+' / '+fmt(r.output)],['Est. spend',money(r.cost)],['Span ID',r.id]]
  $('inspect').innerHTML=`<div class="spread panelHead"><span class="eyebrow">Span details</span>
    <b class="chip ${r.error?'bad':'good'}">${r.error?'Error':'No error'}</b></div>
    <div class="stack padded"><h2>${esc(r.name)}</h2>
    <div><div class="spread"><small>Own time</small><b class="mono">${ms(r.self)}</b></div>
    <div id="share"><i style="width:${pct(r.duration?r.self/r.duration:0)}"></i></div></div>
    <dl>${pairs.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>`
}
function show() {
  const run=runs[selected]
  const flags=budgets(run,limits)
  $('stats').innerHTML=stat('Wall time',ms(run.duration),fmt(run.spans.length)+' spans',flags.includes('latency')?'bad':'')+
    stat('Total tokens',fmt(run.input+run.output),fmt(run.input)+' in · '+fmt(run.output)+' out')+
    stat('Est. spend',money(run.cost),'Per trace',flags.includes('spend')?'bad':'')+
    stat('Span errors',run.errors,flags.length?'Check '+flags.join(', '):'Within budget',run.errors?'bad':'good')
  const visible=run.spans.filter(r=>!$('errors').checked||r.error)
  if(!visible.some(r=>r.id===active)) active=visible[0]?.id
  const unit=100/Math.max(run.duration,.000001)
  $('water').innerHTML=`<div class="span"><span>Span name</span><span class="spread">${[0,1,2,3,4].map(i=>'<span>'+ms(run.duration*i/4)+'</span>').join('')}</span><span>Duration</span></div>`+
    visible.map(r=>`<button data-id="${r.id}" class="span ${active===r.id?'sel':''}" aria-pressed="${r.id===active}">
      <span style="padding-left:${Math.min(r.depth,5)*13}px" title="${esc(r.name)}">${r.depth?'└  ':''}<i class="dot" style="color:${color(r)}"></i>${esc(r.name)}</span>
      <span class="rail"><i style="left:${unit*r.start}%;width:${unit*r.duration}%;background:${color(r)}"></i></span>
      <span class="mono">${ms(r.duration)}</span></button>`).join('')
  const hot=run.spans.find(r=>r.id===run.hotspot)
  $('foot').textContent=`Largest own time · ${hot.name} took ${ms(hot.self)} excluding child intervals. ${run.warnings.slice(0,3).join(' · ')}`
  if(visible.length) inspect(visible.find(r=>r.id===active))
  else $('inspect').innerHTML='<p class="padded">No errors in this trace. Clear the filter to inspect all spans.</p>'
}
function grid() {
  const search=$('find').value.trim().toLowerCase()
  const rows=runs.map((r,i)=>{
    const flags=budgets(r,limits)
    if(($('failed').checked&&!flags.length)||!(r.name+' '+r.id).toLowerCase().includes(search)) return ''
    return `<tr class="${i===selected?'sel':''}"><td><button data-open="${i}">${esc(r.name)} · ${r.id.slice(-5)}</button></td>
      <td>${ms(r.duration)}</td><td>${fmt(r.input+r.output)}</td><td>${money(r.cost)}</td>
      <td class="${flags.length?'bad':'good'}">${flags.join(' · ')||'Within budget'}</td></tr>`
  }).join('')
  $('grid').innerHTML=rows?`<table><thead><tr><th>Trace</th><th>Duration</th><th>Tokens</th><th>Spend</th><th>Budget check</th></tr></thead><tbody>${rows}</tbody></table>`:'<p class="padded">No traces match these filters.</p>'
}
function choose(index) {
  selected=index
  $('traces').value=index
  $('errors').checked=false
  active=runs[index].hotspot
  show()
  grid()
}
function calculate(data) {
  const read=id=>{
    const n=$(id).valueAsNumber
    if(!Number.isFinite(n)||n<0||n>1e6) throw Error('Use a number between 0 and 1,000,000.')
    return n
  }
  const nextRates={input:read('inrate'),output:read('outrate')}
  const nextLimits={ms:read('ms'),usd:read('usd')}
  const next=data.map(t=>analyze(t,nextRates))
  raw=data
  runs=next
  rates=nextRates
  limits=nextLimits
}
function load(doc,name) {
  calculate(decode(doc))
  $('source').textContent=name.slice(0,24)
  $('traces').replaceChildren(...runs.map((r,i)=>new Option(r.name+' · '+r.id.slice(-5),i)))
  $('find').value=''
  $('failed').checked=false
  choose(0)
}
function reset() {
  $('inrate').value=3
  $('outrate').value=12
  $('ms').value=2500
  $('usd').value=.025
  load(sample(),'Sample data')
}
for(const id of ['inrate','outrate','ms','usd']) $(id).oninput=()=>{
  try { calculate(raw);show();grid();$('notice').textContent='';$('save').disabled=false }
  catch(e){$('notice').textContent=e.message;$('save').disabled=true}
}
$('water').onclick=e=>{
  const btn=e.target.closest('[data-id]')
  if (!btn) return
  active=btn.dataset.id
  show()
  $('water').querySelector('.sel').focus({preventScroll:true})
}
$('grid').onclick=e=>{
  if(e.target.dataset.open!==undefined){choose(+e.target.dataset.open);$('traces').scrollIntoView({block:'center'})}
}
$('traces').onchange=()=>choose(+$('traces').value)
$('errors').onchange=show
$('find').oninput=grid
$('failed').onchange=grid
bind('spanloom',sample,load,()=>{reset();$('save').disabled=false},()=>({rates,limits,traces:runs.map(r=>({...r,breaches:budgets(r,limits)}))}))
reset()
