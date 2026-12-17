const fs = require('node:fs')
const path = require('node:path')
const sha = require('node:crypto').createHash
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8').replaceAll('\r\n','\n')
const vendor = read('vendor/papaparse.min.js')
const license = read('vendor/LICENSE')
if (sha('sha256').update(vendor).digest('hex') !== '3553fb8bdf5b8004ce5531e6827e81c8b34e7b3992677967754544064e97b016' ||
    sha('sha256').update(license).digest('hex') !== '99aa68e4b42758b09828a46515f70369e5463458ab7a990189f641af2b8d9b4e') throw Error('Check vendor files')
const inline = ['/*\n'+license+'*/\n'+vendor,read('engine.js'),'const EXAMPLE = '+JSON.stringify(read('sample.csv')).replaceAll('<','\\u003c')+';',read('app.js')]
if(inline.some(js=>/<\/script/i.test(js))) throw Error('Invalid inline source')
const output = read('template.html').replace('<!--BUNDLE-->',()=>inline.map(js=>'<script>\n'+js+'\n</script>').join('\n'))
fs.writeFileSync(path.join(__dirname,'cash-week.html'),output)
