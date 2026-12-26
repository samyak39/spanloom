// Embed this app's flat module graph so a build can be opened from file://.
import {readFileSync,writeFileSync} from 'node:fs'
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
const {name}=JSON.parse(read('package.json'))
const html=read('index.html')
const marker='<script type="module" src="app.mjs"></script>'
if(!html.includes(marker)) throw Error('Missing entry point')
const source=read('app.mjs').replace(/from '(\.\/\w+\.mjs)'/g,(_,path)=>{
  const code=read(path)
  if(/^import /m.test(code)) throw Error('Expected standalone module '+path)
  return "from 'data:text/javascript;base64,"+Buffer.from(code).toString('base64')+"'"
})
const output=html.replace(marker,()=>'<script type="module">\n'+source.replace(/<\/script/gi,'<\\/script')+'\n</script>')
writeFileSync(name+'.html',output)
console.log('Built '+name+'.html ('+Buffer.byteLength(output)+' bytes)')
