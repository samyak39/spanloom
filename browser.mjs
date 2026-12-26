// Chrome integration tests for the same single-file artifact linked in the portfolio.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

function exercise() {
  const id=name=>document.getElementById(name)
  const all=selector=>document.querySelectorAll(selector)
  const check=(condition,label)=>{if(!condition)throw Error(label)}
  try {
    id('guide').click()
    check(id('help').open,'guide')
    id('dismiss').click()
    check(all('#water button').length===9,'default spans')
    id('errors').click()
    check(all('#water button').length===2,'error filter')
    id('traces').value='1'
    id('traces').dispatchEvent(new Event('change'))
    check(all('#water button').length===8,'trace switch')
    id('ms').value=0
    id('ms').dispatchEvent(new Event('input'))
    id('failed').click()
    check(all('#grid tbody tr').length===5,'budget check')
    id('reset').click()
    check(!id('notice').textContent,'reset')
    check(document.documentElement.scrollWidth<=innerWidth+1,'page overflows at '+innerWidth)
    document.body.textContent='All controls passed at '+innerWidth
  } catch(error) { document.body.textContent='Failed check '+error.message }
}

const {name}=JSON.parse(readFileSync('package.json','utf8'))
const artifact=readFileSync(name+'.html','utf8')
const fixture=artifact.replace('</body>',()=>'<script>window.addEventListener("load",'+exercise.toString()+')</script></body>')
const directory=mkdtempSync(join(tmpdir(),name+'-'))
try {
  const file=join(directory,'scenario.html')
  writeFileSync(file,fixture)
  for (const width of [390,1440]) {
    const result=execFileSync(process.env.CHROME_BIN||'google-chrome',[
      '--headless','--disable-gpu','--disable-background-networking','--no-first-run',
      '--user-data-dir='+join(directory,String(width)),'--window-size='+width+',960',
      '--dump-dom',pathToFileURL(file).href
    ],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']})
    const report=result.match(/<body>([^<]*)<\/body>/)?.[1]
    assert.match(report||'Browser did not finish the test',/^All controls passed/)
    console.log(report)
  }
} finally { rmSync(directory,{recursive:true,force:true}) }
