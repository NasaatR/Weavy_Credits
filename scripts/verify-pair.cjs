/**
 * Pair acceptance check. Run from either checkout with WeavyClips beside
 * Weavy_Credits. Requires Playwright (test tool only) and full Chromium with
 * Russian locales. Set CHROME_PATH as needed. No web server or real data.
 *
 * node scripts/verify-pair.cjs                  # native unpacked MV3
 * node scripts/verify-pair.cjs --fixture        # for headless shell only
 *
 * Fixture mode runs the exact popup pages and background entry points on
 * two isolated test origins. Dedicated workers stand in for MV3 lifecycles.
 * It cannot prove Chrome installation, permission grants or host integration.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const fixture = process.argv.includes('--fixture');
const roots = {
  clips: process.env.CLIPS_ROOT || path.resolve(__dirname, '../../WeavyClips'),
  credits: process.env.CREDITS_ROOT || path.resolve(__dirname, '../extension')
};
const apps = Object.entries(roots).map(([name, root]) => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const { action, background, side_panel, options_page, content_scripts } = manifest;
  assert.equal(manifest.manifest_version, 3);
  assert(!background.scripts && !background.persistent);
  const files = [action.default_popup, background.service_worker, side_panel.default_path, options_page,
    ...content_scripts.flatMap(s => [...s.js, ...(s.css || [])])];
  for (const file of files) {
    assert(!file.includes('..') && !file.includes(':') && !path.isAbsolute(file));
    assert(fs.statSync(path.join(root, file.split('?')[0])).isFile(), file);
  }
  assert.deepEqual(manifest.host_permissions, name === 'clips'
    ? ['*://app.weavy.ai/*'] : ['https://app.weavy.ai/*', 'https://www.cbr.ru/*']);
  assert.deepEqual([...manifest.permissions].sort(), name === 'clips'
    ? ['clipboardRead', 'clipboardWrite', 'debugger', 'sidePanel', 'storage', 'tabs', 'unlimitedStorage']
    : ['sidePanel', 'storage']);
  for (const s of content_scripts) assert.deepEqual(s.matches, [manifest.host_permissions[0]]);
  return { name, root, manifest, origin: 'https://' + name + '.test' };
});

// Browser-only bridge. Keep application storage and message validation in
// the worker. Requests from test pages cross an actual MessageChannel.
function workerBridge(manifest) {
  const id = 'fixture';
  const base = 'chrome-extension://' + id + '/';
  const event = { addListener() {} };
  const emit = data => self.postMessage(data);
  const area = (label, values) => ({
    getKeys: async () => Object.keys(values),
    get: async keys => structuredClone(Object.fromEntries(
      (keys == null ? Object.keys(values) : [].concat(keys))
        .filter(k => Object.hasOwn(values, k)).map(k => [k, values[k]]))),
    set: async patch => {
      const changes = {};
      for (const [k,v] of Object.entries(patch)) {
        changes[k] = { oldValue: values[k], newValue: v };
        values[k] = structuredClone(v);
      }
      emit({ changes, area: label });
    },
    remove: async keys => { for (const key of [].concat(keys)) delete values[key]; }
  });
  let handle;
  const storage = { local: area('local', {}), session: area('session', {fxLastAttempt: Date.now()}) };
  self.chrome = {
    storage, tabs: {onRemoved: event, query: async () => []},
    runtime: {
      id, getManifest: () => manifest,
      getURL: p => p === 'default-backup.json' ? self.location.origin + '/' + p : base + p,
      onInstalled: event, onStartup: event, onMessage: {addListener: fn => { handle = fn; }},
      sendMessage: async message => emit({ message })
    }
  };
  self.addEventListener('unhandledrejection', e => console.error('worker rejection', e.reason));
  self.onmessage = async ({ data, ports: [port] }) => {
    await self.entryReady;
    const reply = v => port.postMessage(v);
    if (data.area) return reply(await storage[data.area][data.op](data.value));
    const sender = {id, frameId:0, url:base + data.page};
    if (!handle(data.message, sender, reply)) reply(undefined);
  };
}
function pageBridge(manifest) {
  const worker = new Worker('/bridge.js', {type:manifest.background.type || 'classic'});
  const event = () => {
    const handlers = new Set();
    return {addListener: fn => handlers.add(fn), removeListener: fn => handlers.delete(fn),
      emit: (...args) => handlers.forEach(fn => fn(...args))};
  };
  const onMessage = event(), onChanged = event();
  worker.onmessage = ({ data }) => data.changes
    ? onChanged.emit(data.changes, data.area) : onMessage.emit(data.message);
  const ask = data => new Promise((resolve,reject) => {
    const { port1, port2 } = new MessageChannel();
    const timeout = setTimeout(() => {port1.close(); reject(Error('Worker timeout'));}, 45000);
    port1.onmessage = e => { clearTimeout(timeout); port1.close(); resolve(e.data); };
    worker.postMessage(data, [port2]);
  });
  const area = name => Object.fromEntries(['get','set','remove'].map(op =>
    [op, value => ask({area:name,op,value})]));
  Object.assign(window.chrome ||= {}, {
    tabs:{query: async () => [{id:12}]},
    i18n:{getUILanguage: () => navigator.language},
    storage:{local:area('local'),session:area('session'),onChanged},
    runtime:{id:'fixture', getManifest:()=>manifest, onMessage, getURL:p=>location.origin+'/'+p,
      sendMessage:message=>ask({page:location.pathname.slice(1),message})}
  });
}
async function configure(context) {
  if (fixture) {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      const app = apps.find(a => a.origin === url.origin);
      if (!app || !/^\/[\w.-]+(?:\/[\w.-]+)*$/.test(url.pathname)) return route.abort();
      const { manifest, root } = app;
      if (url.pathname === '/bridge.js') {
        const { type, service_worker: file } = manifest.background;
        const load = type === 'module' ? 'self.entryReady=import("./' + file + '")' : 'importScripts("' + file + '")';
        return route.fulfill({ contentType:'text/javascript',
          body:'(' + workerBridge + ')(' + JSON.stringify(manifest) + ');\n' + load });
      }
      const file = path.join(root, url.pathname);
      if (!fs.existsSync(file)) return route.abort();
      return route.fulfill({ path:file, headers: {
        'Content-Security-Policy':manifest.content_security_policy?.extension_pages || "script-src 'self'; object-src 'self'"
      }});
    });
  } else {
    await context.route(/^https?:/, route => route.abort());
    for (let i=0; i<100 && context.serviceWorkers().length<2; i++) {
      await new Promise(resolve => setTimeout(resolve,100));
    }
    for (const app of apps) {
      const worker = context.serviceWorkers().find(w=>w.url().endsWith('/'+app.manifest.background.service_worker));
      assert(worker, app.name + ' MV3 worker did not load. Use full Chromium, not headless shell.');
      app.origin = worker.url().slice(0, worker.url().lastIndexOf('/'));
      const actual = await worker.evaluate(async () => {
        self.addEventListener('unhandledrejection', e => console.error('worker rejection', e.reason));
        await chrome.storage.session.set({fxLastAttempt:Date.now()});
        return chrome.runtime.getManifest();
      });
      assert.equal(actual.version, app.manifest.version);
      assert.equal(actual.manifest_version,3);
    }
  }
}

async function seedClips() {
  const c=document.createElement('canvas');
  c.width=48; c.height=28;
  const g=c.getContext('2d');
  g.fillStyle='#ff6600';g.fillRect(0,0,c.width,c.height);
  const items=Array.from({length:34},(_,i)=>({
    id:'sample-'+i, name:i?'Зимняя серия №'+i:'#лето Длинное название для проверки узкого окна.png',
    group:i?'Команда':'Проект летней рекламной кампании',
    type:i?'text':'image',content:i?'Текст №'+i:c.toDataURL()
  }));
  const send=items=>chrome.runtime.sendMessage({action:'captureClips',items});
  const first=await send(items);
  if(first?.saved?.length!==items.length) throw Error(first?.error || 'Capture failed');
  const second=await send(items);
  if(second.skipped.length!==items.length || second.saved.length || first.revision!==second.revision)
    throw Error('Repeated capture changed the library');
}
async function seedCredits() {
  const send=async message=>{
    const reply=await chrome.runtime.sendMessage(message);
    if(!reply || reply.error)throw Error(reply?.error || 'No worker response');
    return reply;
  };
  const runs=Array.from({length:60},(_,i)=>({
    workspaceId:'qa-workspace', fileId:'qa-project', fileName:'Проект летней рекламной кампании',
    runId:'run-'+i,nodeId:'qa-node',model:'Recraft V3',status:'completed',
    createdAt:new Date(Date.now()-86400000*i).toISOString(),
    events:[{id:'qadebit-'+i,kind:'debit',credits:i%3+1}]
  }));
  await send({type:'settings',settings:{fxMode:'manual',rubPerUsd:82}});
  await send({type:'importRuns',runs});
  const {files}=await send({type:'quick'});
  await send({type:'budget',files:[files[0].id],amount:140});
  return files[0].id;
}

const problems=[];
let checks=0;
async function fit(page, state) {
  const box=await page.evaluate(async () => {
    await document.fonts.ready;
    const rect=document.body.getBoundingClientRect();
    const root=document.documentElement;
    const errors=[];
    if(root.scrollWidth>innerWidth || root.scrollHeight>innerHeight ||
       rect.width>innerWidth+0.5 || rect.height>innerHeight+0.5) errors.push('outer overflow');
    for(const node of document.querySelectorAll('header,main,footer,#list,.filters,.row,.pitch-bar,dialog[open]')) {
      if(node.clientWidth && node.scrollWidth>node.clientWidth+1) errors.push((node.id||node.className||node.tagName)+' horizontal overflow');
    }
    for(const el of document.querySelectorAll('dialog[open]')) {
      const r=el.getBoundingClientRect();
      if(r.left<0 || r.right>innerWidth || r.top<0 || r.bottom>innerHeight)errors.push('dialog outside popup');
    }
    return {width:innerWidth, height:innerHeight, body:[rect.width,rect.height],errors:[...new Set(errors)]};
  });
  const label=state+'-'+box.width;
  if(process.env.PAIR_SCREENSHOTS)await page.screenshot({path:path.join(process.env.PAIR_SCREENSHOTS,label+'.png')});
  if(box.errors.length)problems.push(label+' '+JSON.stringify(box));
  checks++;
}
async function preview(page, selector) {
  const node=page.locator(selector).first();
  await node.waitFor();
  assert(await node.evaluate(canvas=>{
    for(let n=canvas;n;n=n.parentElement)if(getComputedStyle(n).filter!=='none')return false;
    const [r,g,b]=canvas.getContext('2d').getImageData(1,1,1,1).data;
    return r===255 && g===102 && b===0;
  }), 'Preview color changed at '+selector);
}
async function key(page, code, key, altKey=false) {
  await page.evaluate(init=>document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown',{...init,bubbles:true,cancelable:true})),{code,key,altKey});
}
async function clips(page) {
  await page.locator('#save:enabled').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),'ru');
  await page.evaluate(seedClips);
  await key(page,'KeyH','р',true);
  await page.locator('#history-project option[value="t:#лето"]').waitFor({state:'attached'});
  for(const width of [320,360,400]) {
    await page.setViewportSize({width,height:600});
    await fit(page,'history');
    await page.selectOption('#history-project','t:#лето');
    assert.equal(await page.locator('#list .row').count(),1);
    await preview(page,'#list canvas');
    await preview(page,'#peek-media canvas');
    await fit(page,'filtered');
    await key(page,'KeyI','ш',true);
    await preview(page,'#light-media canvas');
    await fit(page,'lightbox');
    await page.keyboard.press('Escape');
    await page.locator('#lightbox').waitFor({state:'hidden'});
    await page.click('#reset-history');
    await page.keyboard.press('Alt+1');
    await fit(page,'all');
    await page.keyboard.press('Alt+h');
  }
}
async function credits(page) {
  await page.locator('#quick-settings:enabled').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),'ru');
  await fit(page,'empty');
  const id=await page.evaluate(seedCredits);
  await page.selectOption('#files',id);
  await page.locator('#budget:visible').waitFor();
  await page.waitForFunction(()=>document.querySelector('#amount').textContent.includes('120'));
  assert.equal(await page.locator('#budget').getAttribute('data-level'),'warn');
  assert.equal(await page.locator('#pitch [data-report-action]').count(),3);
  for(const width of [320,360,400]) {
    await page.setViewportSize({width,height:600});
    await fit(page,'week');
    const visible=await page.evaluate(()=>{
      const footer=document.querySelector('footer').getBoundingClientRect().top;
      return [...document.querySelectorAll('#pitch button')].every(b=>b.getBoundingClientRect().bottom<=footer+0.5);
    });
    assert.ok(visible,'Export actions below footer at '+width);
    await page.click('[data-report-action=trend30]');
    assert.equal(await page.locator('[data-report-action=trend30]').getAttribute('aria-pressed'),'true');
    await fit(page,'month');
    await page.click('#pace summary');
    await fit(page,'details');
    await page.click('#pace summary');
    await page.click('[data-report-action=trend7]');
    await page.click('#quick-settings');
    await page.locator('.quick-dialog[open]').waitFor();
    await fit(page,'settings');
    await page.click('.quick-dialog button[aria-haspopup=dialog]');
    await page.locator('.snapshot-dialog[open]').waitFor();
    await fit(page,'snapshot');
    await page.keyboard.press('Escape');
    await page.locator('.snapshot-dialog').waitFor({state:'hidden'});
    await page.selectOption('.quick-dialog .settings-language','en');
    assert.equal(await page.locator('.quick-dialog').getAttribute('lang'),'en');
    await fit(page,'settings-en');
    await page.selectOption('.quick-dialog .settings-language','ru');
    await page.keyboard.press('Escape');
    await page.locator('.quick-dialog').waitFor({state:'hidden'});
  }
}

async function main() {
  const paths=Object.values(roots).map(s=>path.resolve(s)).join(',');
  const opts={
    executablePath:process.env.CHROME_PATH || chromium.executablePath(),
    headless:true,locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:320,height:600},
    reducedMotion:'reduce',acceptDownloads:true,
    env:{...process.env,LANG:'ru_RU.UTF-8',LANGUAGE:'ru'},
    args:['--lang=ru','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
  };
  if(!fixture){
    opts.ignoreDefaultArgs=['--disable-extensions'];
    opts.args.push('--disable-extensions-except='+paths,'--load-extension='+paths);
  }
  const context=await chromium.launchPersistentContext('',opts);
  console.log(fixture?'Fixture workers + mock chrome APIs':'Unpacked MV3',context.browser()?.version());
  context.setDefaultTimeout(60000);
  context.on('weberror',e=>problems.push(String(e.error())));
  context.on('console',m=>{ if(m.type()==='error'){problems.push(m.text());console.error(m.text());} });
  try {
    await configure(context);
    for(const app of apps){
      const page=await context.newPage();
      page.on('crash',()=>problems.push(app.name+' crashed'));
      if(fixture)await page.addInitScript(pageBridge,app.manifest);
      await page.goto(app.origin+'/'+app.manifest.action.default_popup);
      console.log(app.name,app.manifest.version,await page.evaluate(()=>navigator.language));
      try {
        await (app.name==='clips'?clips:credits)(page);
      } catch(error) {
        problems.push(app.name+' '+error.stack);
        console.error(error.message);
      }
      await page.close();
    }
  } finally { await context.close(); }
  if(problems.length)throw Error(problems.join('\n'));
  console.log(checks+' popup states passed, no uncaught errors or console errors');
}
main().catch(e=>{ console.error(e);process.exitCode=1; });
