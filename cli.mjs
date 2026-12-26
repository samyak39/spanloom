import {readFileSync} from 'node:fs'
import {sample,decode,analyze,budgets} from './engine.mjs'

try {
  const [path, config] = process.argv.slice(2)
  const doc = path ? JSON.parse(readFileSync(path,'utf8')) : sample()
  const {rates,limits} = config ? JSON.parse(readFileSync(config,'utf8')) : {}
  const traces=decode(doc).map(t=>analyze(t,rates)).map(r=>({...r,breaches:budgets(r,limits)}))
  console.log(JSON.stringify({traces},null,2))
  if (config && traces.some(t=>t.breaches.length)) process.exitCode=1
} catch(e) {
  console.error(e.message)
  process.exitCode=2
}
