import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {filterPaletteCommands, openCommandPalette} from '../extension/command-palette.js';

const {window, document} = parseHTML('<html><body><button id="opener" type="button">Open</button></body></html>');
Object.assign(globalThis, {window, document});
window.HTMLElement.prototype.showModal = function () { this.open = true; };
window.HTMLElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new window.Event('close'));
};

test('rejected commands surface the original error once',async()=>{
  const errors=[];
  const dialog=openCommandPalette({commands:[{title:'Test',run:async()=>{throw Error('Disconnected');}}],onError:e=>errors.push(e.message)});
  dialog.querySelector('.cmd-item').click();
  await Promise.resolve();
  assert.deepEqual(errors,['Disconnected']);
});

test('filterPaletteCommands matches multi-word queries across title, group, subtitle and keywords', () => {
  const cmds = [
    { id: '1', group: 'Навигация', title: 'Отчёт по расходам', shortcut: '1', keywords: 'report' },
    { id: '2', group: 'Пресеты дока', title: 'Пресет дока: Glass', subtitle: 'Прозрачный фон', keywords: 'preset' },
    { id: '3', group: 'Действия', title: 'Копировать сводку', keywords: 'copy summary' }
  ];
  assert.equal(filterPaletteCommands(cmds, '').length, 3);
  assert.deepEqual(filterPaletteCommands(cmds, 'пресет glass').map(c => c.id), ['2']);
  assert.deepEqual(filterPaletteCommands(cmds, 'summary').map(c => c.id), ['3']);
  assert.equal(filterPaletteCommands(cmds, 'несуществующее').length, 0);
});

test('openCommandPalette supports Arrow/Home/End navigation, Enter execution, and Escape focus return', async () => {
  const opener = document.getElementById('opener');
  let focusRestored = false;
  opener.focus = () => { focusRestored = true; };

  const ran = [];
  const commands = [
    { id: 'a', group: 'G1', title: 'Первая команда', run: () => ran.push('a') },
    { id: 'b', group: 'G1', title: 'Вторая команда', shortcut: '2', run: () => ran.push('b') },
    { id: 'c', group: 'G2', title: 'Третья команда', run: () => ran.push('c') }
  ];

  const dialog = openCommandPalette({ commands, triggerEl: opener });
  assert.ok(dialog && dialog.open);
  const input = dialog.querySelector('.cmd-input');
  assert.equal(input.getAttribute('role'), 'combobox');
  assert.equal(dialog.querySelectorAll('.cmd-item').length, 3);
  assert.equal(dialog.querySelectorAll('.cmd-item')[0].classList.contains('is-active'), true);

  // ArrowDown -> selects second item; End -> selects third; Home -> back to first; ArrowUp wraps to third
  const press = key => {
    const ev = new window.Event('keydown', { bubbles: true });
    ev.key = ev.code = key;
    ev.preventDefault = () => {};
    ev.stopPropagation = () => {};
    input.dispatchEvent(ev);
  };
  press('ArrowDown');
  assert.equal(dialog.querySelectorAll('.cmd-item')[1].classList.contains('is-active'), true);
  press('End');
  assert.equal(dialog.querySelectorAll('.cmd-item')[2].classList.contains('is-active'), true);
  press('Home');
  assert.equal(dialog.querySelectorAll('.cmd-item')[0].classList.contains('is-active'), true);
  press('ArrowUp');
  assert.equal(dialog.querySelectorAll('.cmd-item')[2].classList.contains('is-active'), true);

  // Escape closes and returns focus to opener
  press('Escape');
  assert.equal(dialog.open, false);
  assert.equal(focusRestored, true);

  // Reopen, filter, and execute on Enter
  const d2 = openCommandPalette({ commands, triggerEl: opener });
  const i2 = d2.querySelector('.cmd-input');
  i2.value = 'Вторая';
  i2.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(d2.querySelectorAll('.cmd-item').length, 1);
  const enterEv = new window.Event('keydown', { bubbles: true });
  enterEv.key = enterEv.code = 'Enter';
  enterEv.preventDefault = () => {};
  i2.dispatchEvent(enterEv);
  assert.deepEqual(ran, ['b']);
  assert.equal(d2.open, false);
});

test('openCommandPalette restores focus cleanly if trigger element detaches during execution', async () => {
  const host = document.createElement('div');
  const tempOpener = document.createElement('button');
  tempOpener.id = 'temp-opener';
  host.append(tempOpener);
  const fallbackBtn = document.createElement('button');
  fallbackBtn.id = 'commandPaletteBtn';
  let fallbackFocused = false;
  fallbackBtn.focus = () => { fallbackFocused = true; };
  document.body.append(fallbackBtn, host);

  const d = openCommandPalette({
    commands: [{
      id: 'rerender',
      group: 'G',
      title: 'Обновить',
      run: () => { host.remove(); }
    }],
    triggerEl: tempOpener
  });
  const inp = d.querySelector('.cmd-input');
  const enterEv = new window.Event('keydown', { bubbles: true });
  enterEv.key = enterEv.code = 'Enter';
  enterEv.preventDefault = () => {};
  inp.dispatchEvent(enterEv);
  await Promise.resolve();
  assert.equal(fallbackFocused, true);
});

test('openCommandPalette still restores focus when a command rejects asynchronously', async () => {
  const opener = document.getElementById('opener');
  let restored = false;
  opener.focus = () => { restored = true; };

  const d = openCommandPalette({
    commands: [{
      id: 'fail-fx',
      group: 'Действия',
      title: 'Обновить курс',
      run: async () => { throw new Error('ЦБ недоступен'); }
    }],
    triggerEl: opener
  });
  const inp = d.querySelector('.cmd-input');
  const enterEv = new window.Event('keydown', { bubbles: true });
  enterEv.key = enterEv.code = 'Enter';
  enterEv.preventDefault = () => {};
  inp.dispatchEvent(enterEv);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(d.open, false);
  assert.equal(restored, true);
});

test('palette ignores IME/repeats and only executes a chosen command once',async()=>{
 let calls=0;
 const dlg=openCommandPalette({commands:[{title:'Run',run:()=>calls++}]});
 const input=dlg.querySelector('input');
 const enter=props=>input.dispatchEvent(Object.assign(new window.Event('keydown',{cancelable:true}),{code:'Enter',key:'Enter'},props));
 enter({keyCode:229});enter({repeat:true});enter({isComposing:true});
 assert.equal(calls,0);
 enter({key:'Unidentified'});enter({});
 assert.equal(calls,1);
});
