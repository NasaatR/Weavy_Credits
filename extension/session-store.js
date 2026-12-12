import {SESSION_KEY, newSession, observeTab, attributeCapture, sessionView, sourceProject} from './session.js';

// Called only from the worker's existing serial queue. Keep session failures
// isolated from durable IndexedDB commits, including a full session quota.
const WARNING = SESSION_KEY + '.partial';
let missed = false;
async function readIndex() {
  const store = chrome.storage.session;
  const result = await store.get(SESSION_KEY);
  return result[SESSION_KEY] || null;
}
async function recordGap() {
  missed = true;
  try { await chrome.storage.session.set({[WARNING]:true}); } catch { /* quota */ }
}
async function save(index) {
  try {
    await chrome.storage.session.set({[SESSION_KEY]:index});
  } catch { await recordGap(); }
}
export async function beginTab(tabId, now) {
  try {
    const index = await readIndex() || newSession(now);
    if (observeTab(index,tabId,now)) await save(index);
  } catch { await recordGap(); }
}
export async function releaseTab(tabId) {
  try {
    const index = await readIndex();
    if (!index?.tabs[tabId]) return false;
    delete index.tabs[tabId];
    await save(index);
    return true;
  } catch { await recordGap(); }
}
export async function recordCapture(s, sender, before, moves, now) {
  try {
    const tabId = sender.tab.id;
    const index = await readIndex() || newSession(now);
    const opened = observeTab(index,tabId,now);
    const key = 'tab:'+tabId;
    const route = (await chrome.storage.session.get(key))[key];
    // SPA navigation can win the race with the route message. Prefer the
    // browser's current tab URL, retaining the binding only if it still fits.
    const current = sender.tab.url ? {...route,url:sender.tab.url} : route;
    const fk = sourceProject(s.files,current,sender.url);
    const dirty = attributeCapture(index,{tabId,fk,before,moves,runs:s.runs,now});
    if (opened || dirty) await save(index);
  } catch { await recordGap(); }
}
export async function readSession(tabId) {
  try {
    const index = await readIndex();
    const view = sessionView(index,tabId);
    view.partial ||= missed || !!(await chrome.storage.session.get(WARNING))[WARNING];
    return view;
  } catch { return {...sessionView(null),partial:true}; }
}
