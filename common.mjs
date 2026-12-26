export const $ = id => document.getElementById(id)
export const escape = v=>String(v).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
export const numberText = x=>Math.round(x).toLocaleString('en-US')
export const percent = x=>(100*x).toFixed(1)+'%'
export function stat(label,value,detail,cls='') {
  return `<div class="stat"><span class="eyebrow">${label}</span><strong class="${cls}">${value}</strong><small>${detail}</small></div>`
}
export function saveJSON(data,filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),2500)
}
export function bind(slug, sample, apply, reset, report) {
  $('guide').onclick=()=>$('help').showModal()
  $('dismiss').onclick=()=>$('help').close()
  $('example').onclick=()=>saveJSON(sample(),slug+'-sample.json')
  $('reset').onclick=()=>{ $('notice').textContent=''; reset() }
  $('upload').onclick=()=>$('inputFile').click()
  $('inputFile').onchange=async event=>{
    const file=event.target.files[0]
    if(!file) return
    event.target.value=''
    try {
      if(file.size>5*1024*1024) throw Error('File too large. Limit is 5 MiB.')
      apply(JSON.parse(await file.text()),file.name)
      $('notice').textContent=''
    } catch(err) { $('notice').textContent='Import failed. '+err.message }
  }
  $('save').onclick=()=>saveJSON(report(),slug+'-report.json')
}
