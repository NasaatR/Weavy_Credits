import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../extension/',import.meta.url),manifest=JSON.parse(fs.readFileSync(new URL('manifest.json',root)));
assert.equal(manifest.manifest_version,3);
assert.deepEqual(manifest.background,{service_worker:'worker.js',type:'module'});
for (const entry of manifest.content_scripts) {
  assert.deepEqual(entry.matches,['https://app.weavy.ai/*']);
  for(const file of entry.js)assert.ok(fs.existsSync(new URL(file,root)),file);
}
assert.deepEqual(manifest.permissions,['sidePanel','storage'],'Unexpected permission expansion');
assert.deepEqual(manifest.host_permissions,['https://app.weavy.ai/*','https://www.cbr.ru/*']);
assert.equal(manifest.content_security_policy.extension_pages,"script-src 'self'; object-src 'none'");
const pkg=JSON.parse(fs.readFileSync(new URL('../package.json',root)));
const lock=JSON.parse(fs.readFileSync(new URL('../package-lock.json',root)));
const version=pkg.version;
assert.equal(lock.version,version);
assert.equal(lock.packages[''].version,version);
assert.deepEqual(Object.keys(pkg.dependencies||{}),[], 'Runtime dependencies require review');
assert.deepEqual(Object.keys(pkg.optionalDependencies||{}),[]);
assert.deepEqual(manifest.optional_permissions||[],[]);
assert.deepEqual(manifest.optional_host_permissions||[],[]);
assert.equal(manifest.minimum_chrome_version,'116');
assert.equal(manifest.version,version);
assert.equal(manifest.version_name,version);
assert.equal(manifest.action.default_popup,'popup.html');
assert.equal(manifest.side_panel.default_path,'panel.html');
for(const page of [manifest.action.default_popup,manifest.side_panel.default_path]){
 const html=fs.readFileSync(new URL(page,root),'utf8');
 assert.ok(!/\son\w+\s*=|javascript:|<iframe\b/i.test(html),page+' unexpected active HTML');
 const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
 assert.ok(scripts.length>0,page+' missing entry point');
 for(const tag of scripts){
  const src=tag[1].match(/src="([^"]+)"/)?.[1];
  assert.ok(src&&/^[\w.-]+\.js$/.test(src)&&fs.existsSync(new URL(src,root)),page+' invalid script');
  assert.equal(tag[2].trim(),'');
 }
}
// Guard literal colors across all states, including rules inactive in browser QA.
const styles=fs.readdirSync(root).filter(n=>n.endsWith('.css'));
for(const name of styles){
 let css=fs.readFileSync(new URL(name,root),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
 assert.ok(!/\bborder-(?:left|inline-start)(?:-[a-z]+)?\s*:/i.test(css),name+' unilateral border');
 // Only named budget colors on theme roots may be chromatic. Check all
 // other literals, including extra declarations on the same selectors.
 if(['pace.css','dock.css'].includes(name)){
  css=css.replace(/([^{}]+)\{([^{}]*)\}/g,(rule,selector,body)=>{
   if(!/^(:root(\.light)?|:host)$/.test(selector.trim()))return rule;
   const palette=selector.includes('.light')?{ok:'006c43',warn:'885000',over:'b51a36'}:{ok:'50dc9a',warn:'ffc257',over:'ff8088'};
   return selector+'{'+body.replace(/--cap-(ok|warn|over)\s*:\s*#([\da-f]{6})\b/gi,(declaration,key,hex)=>{
    assert.equal(hex.toLowerCase(),palette[key],name+' budget color');
    return '--cap-'+key+':currentColor';
   })+'}';
  });
 }
 for(const [,hex]of css.matchAll(/#([a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})\b/gi)){
  const [r,g,b]=hex.toLowerCase().match(hex.length>4?/../g:/./g);
  assert.ok(r===g&&g===b,name+' non-neutral #'+hex);
 }
 for(const [literal,r,g,b]of css.matchAll(/\brgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)/gi)){
  assert.ok(r===g&&g===b,name+' non-neutral '+literal);
 }
}
let count=0;
for(const name of fs.readdirSync(root,{recursive:true}).filter(n=>n.endsWith('.js'))){
 const code=fs.readFileSync(new URL(name,root),'utf8');
 assert.ok(!/\b(?:eval|Function)\s*\(/.test(code),name+': dynamic code execution');
 assert.ok(!/\b(?:child_process|execFile|spawnSync|chrome\.debugger)\b/.test(code),name+': unexpected native execution');
 for(const [,ref]of code.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g))assert.ok(fs.existsSync(new URL(ref,new URL(name,root))),name+' → '+ref);
 count++;
}
console.log(`Runtime audit: ${count} JS files, ${styles.length} stylesheets; neutral chrome and scoped budget palette, local imports, CSP, permissions and executable-code checks passed. This is not an antivirus verdict.`);
