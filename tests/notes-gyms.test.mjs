// Overall session notes, the Notes screen, and per-gym / equipment notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, stateWith, session, row } from './helpers/load-app.mjs';

function appWith(opts, loadOpts) {
  const app = loadApp(loadOpts);
  app.set('state', stateWith(app, opts));
  app.run('render()');
  return app;
}

test('overall session note on Today saves into history on finish and clears for next session', () => {
  const app = appWith({
    category: 'Chest & Abs',
    sessionSets: { e6: [row(90, 8)] },
  });
  assert.match(app.el('view').innerHTML, /id="sessionNote"/);
  app.run(`setSessionNote('  Felt strong after 8h sleep  ')`);
  assert.equal(app.json('state.session.sessionNote'), '  Felt strong after 8h sleep  ');

  app.run('finish()');
  const saved = app.json('state.history')[0];
  assert.equal(saved.sessionNote, 'Felt strong after 8h sleep');
  assert.equal(app.json('state.session').sessionNote, undefined);
  assert.match(app.el('view').innerHTML, /Felt strong after 8h sleep/);
});

test('Notes screen surfaces in-progress and saved session notes with category filter', () => {
  const app = appWith({
    category: 'Back',
    history: [
      {
        ...session({
          id: 'h1',
          date: '2026-12-19T12:00:00Z',
          category: 'Chest & Abs',
          sets: { e6: [row(90, 8)] },
        }),
        sessionNote: 'Great chest pump',
      },
      session({
        id: 'h2',
        date: '2026-12-18T12:00:00Z',
        category: 'Back',
        sets: { e12: [row(80, 8)] },
      }),
      {
        ...session({
          id: 'h3',
          date: '2026-12-17T12:00:00Z',
          category: 'Back',
          sets: { e12: [row(80, 8)] },
        }),
        sessionNote: 'Lower back tight',
      },
    ],
  });
  app.run(`setSessionNote('Testing new straps today')`);
  app.run(`go('notes')`);
  assert.equal(app.el('title').textContent, 'Notes');
  const allView = app.el('view').innerHTML;
  assert.match(allView, /Today · In progress/);
  assert.match(allView, /Testing new straps today/);
  assert.match(allView, /Great chest pump/);
  assert.match(allView, /Lower back tight/);
  assert.match(allView, /3 notes/);

  app.run(`setNotesCatFilter('Chest & Abs')`);
  const chestView = app.el('view').innerHTML;
  assert.match(chestView, /Great chest pump/);
  assert.doesNotMatch(chestView, /Lower back tight/);
  assert.doesNotMatch(chestView, /Testing new straps today/);
});

test('Edit saved session loads, updates, and clears overall session notes', () => {
  const app = appWith({
    history: [
      {
        ...session({
          id: 'h1',
          date: '2026-12-19T12:00:00Z',
          category: 'Chest & Abs',
          sets: { e6: [row(90, 8)] },
        }),
        sessionNote: 'Initial note',
      },
    ],
  });
  app.run(`openEditSession('h1')`);
  assert.match(app.el('view').innerHTML, /Initial note/);

  app.el('editSessionDate').value = '2026-12-19';
  app.el('editSessionCategory').value = 'Chest & Abs';
  app.el('editSessionNote').value = 'Updated overall note';
  app.run('saveSessionEdit()');
  assert.equal(app.json('state.history')[0].sessionNote, 'Updated overall note');

  app.run(`openEditSession('h1')`);
  app.el('editSessionDate').value = '2026-12-19';
  app.el('editSessionCategory').value = 'Chest & Abs';
  app.el('editSessionNote').value = '   ';
  app.run('saveSessionEdit()');
  assert.equal(app.json('state.history')[0].sessionNote, undefined);
});

test('Gyms: add, edit, general note update, and delete', () => {
  const app = appWith();
  app.run(`go('notes'); setNotesTab('gyms'); openAddGym()`);
  assert.equal(app.el('title').textContent, 'New gym');

  app.el('gymName').value = 'Durham / Scott';
  app.el('gymNotes').value = 'Busy after 5pm';
  app.run(`saveGym({ preventDefault() {} })`);

  const gyms = app.json('state.gyms');
  assert.equal(gyms.length, 1);
  assert.equal(gyms[0].name, 'Durham / Scott');
  assert.equal(gyms[0].notes, 'Busy after 5pm');
  assert.equal(app.el('title').textContent, 'Gym notes');

  app.run(`updateGymNote('${gyms[0].id}', 'Quiet at 6am')`);
  assert.equal(app.json('state.gyms')[0].notes, 'Quiet at 6am');

  app.run(`openEditGym('${gyms[0].id}')`);
  assert.equal(app.el('title').textContent, 'Edit gym');
  app.el('gymName').value = 'Durham PF';
  app.el('gymNotes').value = 'Updated note';
  app.run(`saveGym({ preventDefault() {} })`);
  assert.equal(app.json('state.gyms')[0].name, 'Durham PF');

  app.run(`deleteGym('${gyms[0].id}')`);
  assert.deepEqual(app.json('state.gyms'), []);
});

test('Equipment dropdown has full exercise + machine list, supports custom text add, and remembers custom items', () => {
  const app = appWith();
  app.run(`ex('e14').archived = true`);
  app.run(`go('notes'); setNotesTab('gyms'); openAddGym()`);
  app.el('gymName').value = 'Home PF';
  app.el('gymNotes').value = '';
  app.run(`saveGym({ preventDefault() {} })`);

  app.run('openAddEquip()');
  const formHtml = app.el('view').innerHTML;
  // Exercises from catalog are in dropdown
  assert.match(formHtml, /Chest press · Hammer Strength/);
  assert.match(formHtml, /Hack squat/);
  // Archived exercises are omitted
  assert.doesNotMatch(formHtml, /Assisted pull-up · Rest days/);
  // Known machine lines are in dropdown
  assert.match(formHtml, /optgroup label="Machine lines"/);
  assert.match(formHtml, /Matrix Ultra/);
  // Custom option exists
  assert.match(formHtml, /value="__other__"/);

  // Add from dropdown
  app.el('equipSelect').value = 'Chest press · Hammer Strength';
  app.el('equipNoteText').value = 'Seat at notch 4';
  app.run(`saveEquipNote({ preventDefault() {} })`);

  // Add custom equipment via __other__ + text box
  app.run('openAddEquip()');
  app.run(`onEquipSelectChange('__other__')`);
  assert.equal(app.el('customEquipWrap').className, '');
  app.el('equipSelect').value = '__other__';
  app.el('customEquipName').value = 'Smith machine #2';
  app.el('equipNoteText').value = 'Bar glides smoother than #1';
  app.run(`saveEquipNote({ preventDefault() {} })`);

  const eq = app.json('state.gyms')[0].equipment;
  assert.equal(eq.length, 2);
  assert.equal(eq[0].name, 'Chest press · Hammer Strength');
  assert.equal(eq[0].notes, 'Seat at notch 4');
  assert.equal(eq[1].name, 'Smith machine #2');
  assert.equal(eq[1].notes, 'Bar glides smoother than #1');

  // Custom equipment now appears in dropdown for future notes
  app.run('openAddEquip()');
  assert.match(app.el('view').innerHTML, /optgroup label="Custom equipment"/);
  assert.match(app.el('view').innerHTML, /Smith machine #2/);

  // Edit and delete equipment note
  app.run(`openEditEquip('${eq[0].id}')`);
  app.el('equipSelect').value = 'Chest press · Hammer Strength';
  app.el('equipNoteText').value = 'Seat at notch 5';
  app.run(`saveEquipNote({ preventDefault() {} })`);
  assert.equal(app.json('state.gyms')[0].equipment[0].notes, 'Seat at notch 5');

  app.run(`deleteEquipNote('${eq[0].id}')`);
  assert.equal(app.json('state.gyms')[0].equipment.length, 1);
});

test('Equipment notes are optional when adding or editing equipment', () => {
  const app = appWith();
  app.run(`go('notes'); setNotesTab('gyms'); openAddGym()`);
  app.el('gymName').value = 'Travel PF';
  app.el('gymNotes').value = '';
  app.run(`saveGym({ preventDefault() {} })`);

  app.run('openAddEquip()');
  assert.doesNotMatch(app.el('view').innerHTML, /id="equipNoteText"[^>]*required/);

  app.el('equipSelect').value = 'Hack squat';
  app.el('equipNoteText').value = '';
  app.run(`saveEquipNote({ preventDefault() {} })`);

  const eq = app.json('state.gyms')[0].equipment;
  assert.equal(eq.length, 1);
  assert.equal(eq[0].name, 'Hack squat');
  assert.equal(eq[0].notes, '');
  assert.match(app.el('view').innerHTML, /Hack squat/);
  assert.doesNotMatch(app.el('view').innerHTML, /class="note-body"/);

  // Add a note, then clear it back to empty
  app.run(`openEditEquip('${eq[0].id}')`);
  app.el('equipSelect').value = 'Hack squat';
  app.el('equipNoteText').value = 'Sled feels heavy';
  app.run(`saveEquipNote({ preventDefault() {} })`);
  assert.match(app.el('view').innerHTML, /class="note-body">Sled feels heavy/);

  app.run(`openEditEquip('${eq[0].id}')`);
  app.el('equipSelect').value = 'Hack squat';
  app.el('equipNoteText').value = '   ';
  app.run(`saveEquipNote({ preventDefault() {} })`);
  assert.equal(app.json('state.gyms')[0].equipment[0].notes, '');
  assert.doesNotMatch(app.el('view').innerHTML, /class="note-body"/);
});

test('autoGrow expands textarea.field to fit content plus border without scrolling', () => {
  const app = appWith();
  const fakeTa = {
    tagName: 'TEXTAREA',
    classList: { contains: (c) => c === 'field' },
    style: { height: '' },
    offsetHeight: 74,
    clientHeight: 72,
    scrollHeight: 110,
  };
  app.queries.set('textarea.field', [fakeTa]);
  app.run('render()');
  assert.equal(fakeTa.style.height, '112px');

  // Typing more lines triggers the delegated input listener
  fakeTa.scrollHeight = 148;
  for (const fn of app.listeners['document:input'] || []) fn({ target: fakeTa });
  assert.equal(fakeTa.style.height, '150px');
});

test('Notes and gym text are HTML-escaped, and cleanState rejects unsafe gym/equipment ids', () => {
  const app = appWith({
    history: [
      {
        ...session({
          id: 'h1',
          date: '2026-12-19T12:00:00Z',
          category: 'Chest & Abs',
          sets: { e6: [row(90, 8)] },
        }),
        sessionNote: '<img src=x onerror=alert(1)>',
      },
    ],
  });
  app.run(`go('notes')`);
  assert.match(app.el('view').innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(app.el('view').innerHTML, /<img src=x/);

  const badGym = app.json('fresh()');
  badGym.gyms = [{ id: "bad'id", name: 'X', notes: '', equipment: [] }];
  assert.equal(app.run(`cleanState(${JSON.stringify(badGym)})`), null);

  const badEquip = app.json('fresh()');
  badEquip.gyms = [
    { id: 'gym-1', name: 'X', notes: '', equipment: [{ id: 'bad"id', name: 'Y', notes: 'Z' }] },
  ];
  assert.equal(app.run(`cleanState(${JSON.stringify(badEquip)})`), null);
});

test('adoptLocal preserves local gyms when a blank device syncs with the cloud', () => {
  const app = appWith();
  const cloud = app.json('fresh()');
  const local = app.json('fresh()');
  local.gyms = [{ id: 'gym-local', name: 'Travel PF', notes: '', equipment: [] }];
  app.context.__cloud = cloud;
  app.context.__local = local;
  const added = app.run('adoptLocal(__cloud, __local)');
  assert.equal(added, true);
  assert.equal(cloud.gyms.length, 1);
  assert.equal(cloud.gyms[0].id, 'gym-local');
});
