// Tests Round 19, companion side: the library on disk (stamps, recipes), expansion into group ops, rules for library ops, topics for bridge_instructions.
// Part 1 tests library.js directly. Part 2 runs the real exe in its own folder and ports with fake plugins. Run: node tests/library.test.js (needs the built exe)
const cp = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), assert = require('assert');
const WebSocket = require(path.join(__dirname, '..', 'companion', 'node_modules', 'ws'));
const lib = require(path.join(__dirname, '..', 'companion', 'src', 'library.js'));
let n = 0; const step = (s) => { n++; console.log('  ok  ' + s); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const throwsRe = (fn, re, l) => { let m = null; try { fn(); } catch (e) { m = String(e.message); } assert(m && re.test(m), l + ': ' + m); };
setTimeout(() => { console.error('FAIL: global timeout'); process.exit(1); }, 150000).unref();

// ---------- part 1: library.js ----------
const T = path.join(os.tmpdir(), 'aib-lib-unit'); fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(T, { recursive: true });
const sq = (x, y) => ({ x, y }); const part = (x, y, color, fill) => ({ x, y, w: 100, h: 100, drawing: { color, width: 4, style: 'solid', dash: 12, gap: 10, fillEnabled: !!fill, fillColor: fill || '#87b7ff', fillOpacity: 100, strokeOpacity: 100, paths: [{ closed: true, points: [sq(0, 0), sq(100, 0), sq(100, 100), sq(0, 100)] }] } });
throwsRe(() => lib.checkName('Bad Name!'), /1 to 40 lowercase/, 'name'); step('a library name must be plain (lowercase letters, digits, - and _)');
const stamp = lib.buildStamp('box-pair', [part(500, 300, '#ff0000', '#00ff00'), part(700, 300, '#0000ff')], { description: 'two boxes', tags: 'Shapes, test' });
assert(stamp.w === 300 && stamp.h === 100 && stamp.parts[0].x === 0 && stamp.parts[1].x === 200 && stamp.slots.join() === '#ff0000,#00ff00,#0000ff' && stamp.tags.join() === 'shapes,test'); step('a stamp keeps the drawings relative to each other, its size, and a list of its colours');
let r = lib.save(T, stamp); assert(r.saved && !r.replaced && fs.existsSync(path.join(T, 'library', 'box-pair.json'))); step('saving writes one small file in the library folder');
throwsRe(() => lib.save(T, stamp), /already exists/, 'dup'); r = lib.save(T, stamp, { replace: true }); assert(r.replaced); step('saving under an existing name needs replace: true');
throwsRe(() => lib.buildStamp('x', [], {}), /nothing to save/, 'empty'); throwsRe(() => lib.buildStamp('x', [{ x: 0, y: 0, w: 1, h: 1 }], {}), /not a drawing/, 'no drawing'); step('only drawings can become stamps');
const big = lib.buildStamp('big', [part(0, 0, '#111111')], {}); big.parts[0].paths = [{ closed: false, points: new Array(500).fill(0).map((_, i) => ({ x: i, y: i })) }]; big.pad = 'x'.repeat(320 * 1024); throwsRe(() => lib.save(T, big), /too large/, 'size'); step('an entry over 300 KB is refused');
const rec = lib.buildRecipe('card-row', { description: 'cards in a row', params: { title: { default: 'Title' }, n: 3, tint: '#ffcc00' }, ops: [{ op: 'sticky', text: '{{title}}', color: '{{tint}}', x: 0, y: 0 }, { op: 'sticky', text: 'Step {{n}} of {{n}}', x: 260, y: 0 }] });
assert(rec.params.n.default === 3 && rec.params.title.default === 'Title'); lib.save(T, rec); step('a recipe lists its parameters and their defaults');
throwsRe(() => lib.buildRecipe('r', { ops: [{ op: 'sticky', text: '{{missing}}' }] }), /not listed in params/, 'undeclared'); throwsRe(() => lib.buildRecipe('r', { ops: [{ op: 'recipe', name: 'x' }] }), /cannot be a step/, 'nested'); step('a recipe cannot use an undeclared parameter, and cannot hold stamps, recipes or groups');
let g = lib.expand(T, { op: 'recipe', name: 'card-row', params: { title: 'Hello', n: 7 }, x: 100, y: 50, parent: '1:2' });
assert(g.op === 'group' && g.x === 100 && g.y === 50 && g.parent === '1:2' && g.ops[0].text === 'Hello' && g.ops[0].color === '#ffcc00' && g.ops[1].text === 'Step 7 of 7' && lib.readEntry(T, 'card-row').ops[0].text === '{{title}}'); step('a recipe becomes one group; {{name}} is replaced (whole values keep their type) and the saved file is untouched');
throwsRe(() => lib.expand(T, { op: 'recipe', name: 'card-row', params: { colour: 'x' } }), /no parameter colour \(it has: title, n, tint\)/, 'unknown param'); step('a misspelt parameter is named with the ones that exist');
const rec2 = lib.buildRecipe('needs-one', { params: { who: {} }, ops: [{ op: 'sticky', text: '{{who}}' }] }); lib.save(T, rec2); throwsRe(() => lib.expand(T, { op: 'recipe', name: 'needs-one' }), /needs who/, 'missing'); step('a parameter without a default must be given');
g = lib.expand(T, { op: 'stamp', name: 'box-pair', x: 10, y: 20, w: 600, colors: ['#111111', '#222222', '#333333'], parent: '1:2' });
assert(g.op === 'group' && g.x === 10 && g.parent === '1:2' && g.ops.length === 2 && g.ops[0].color === '#111111' && g.ops[0].fill === '#222222' && g.ops[1].color === '#333333' && g.ops[1].fill === 'none'); step('a stamp becomes a group of pp.path steps with the colours replaced (list order)');
assert(g.ops[0].paths[0].points[1].x === 200 && g.ops[1].x === 400 && g.ops[0].width === 8); step('w: 600 on a 300 wide stamp doubles every coordinate, the gap between parts and the line width');
g = lib.expand(T, { op: 'stamp', name: 'box-pair', colors: { c3: '#abcdef', '#ff0000': '#010101' }, scale: 1, rotate: 90 });
assert(g.ops[0].color === '#010101' && g.ops[1].color === '#abcdef'); step('colours can also be given as {c1: ...} or {old colour: new colour}');
const pt0 = g.ops[0].paths[0].points; assert(Math.abs(pt0[1].x - pt0[0].x) < 1e-6 && Math.abs(Math.abs(pt0[1].y - pt0[0].y) - 100) < 1e-6); step('rotate turns the points around the middle of the stamp');
throwsRe(() => lib.expand(T, { op: 'stamp', name: 'box-pair', colors: ['red'] }), /colours must look like/, 'bad colour'); throwsRe(() => lib.expand(T, { op: 'stamp', name: 'nope' }), /no stamp named "nope" \(have: box-pair\)/, 'unknown'); throwsRe(() => lib.expand(T, { op: 'stamp', name: 'card-row' }), /no stamp named/, 'wrong kind'); step('bad colours, unknown names and the wrong kind are plain errors that list what exists');
let l = lib.list(T); assert(l.length === 3 && l.find(x => x.name === 'box-pair').colors.length === 3 && !JSON.stringify(l).includes('paths')); step('the list shows names, kind, size and colours only, never the shape data');
assert(lib.list(T, { kind: 'recipe' }).length === 2 && lib.list(T, { query: 'boxes' }).length === 1 && lib.list(T, { tag: 'shapes' }).length === 1); step('the list can be filtered by kind, text and tag');
fs.writeFileSync(path.join(T, 'library', 'broken.json'), '{not json'); fs.writeFileSync(path.join(T, 'library', 'evil.json'), JSON.stringify({ kind: 'script', name: 'evil' })); assert(lib.list(T).length === 3); step('files that are not valid entries are ignored');
assert(lib.remove(T, 'needs-one').removed === 'needs-one' && lib.list(T).length === 2); throwsRe(() => lib.remove(T, 'needs-one'), /no library entry/, 'remove again'); step('an entry can be removed');

// folders, paging, previews, move and rename
const curve = (x, y) => ({ x, y, in: { x: x - 10, y }, out: { x: x + 10, y } });
const cstamp = lib.buildStamp('arrows/curved', [{ x: 0, y: 0, w: 100, h: 100, drawing: { color: '#123456', width: 3, style: 'solid', paths: [{ closed: false, points: [curve(0, 0), curve(100, 100)] }] } }], { description: 'a curved arrow', tags: 'arrow' });
lib.save(T, cstamp); assert(fs.existsSync(path.join(T, 'library', 'arrows', 'curved.json'))); step('a name with a folder is saved in a real subfolder');
throwsRe(() => lib.checkName('a/b/c'), /at most one folder/, 'two levels'); throwsRe(() => lib.checkName('../x'), /1 to 40 lowercase/, 'dots'); throwsRe(() => lib.checkName('a//b'), /1 to 40 lowercase/, 'empty part'); step('only one folder level, and no way out of the library folder');
assert(lib.list(T).length === 3 && lib.list(T, { folder: 'arrows' }).length === 1 && lib.list(T, { folder: '' }).length === 2 && lib.list(T, { folder: 'arrows' })[0].folder === 'arrows'); step('list can show everything, one folder, or the loose items (folder: "")');
assert(JSON.stringify(lib.folders(T)) === JSON.stringify([{ folder: '', count: 2 }, { folder: 'arrows', count: 1 }])); step('the folders and how many entries each holds');
let pg = lib.listPage(T, { limit: 2 }); assert(pg.entries.length === 2 && pg.total === 3 && pg.offset === 0 && pg.folders.length === 2); let pg2 = lib.listPage(T, { limit: 2, offset: 2 }); assert(pg2.entries.length === 1 && pg2.entries[0].name !== pg.entries[0].name); step('pages: a page of entries, the total and the folder list');
const withPrev = lib.listPage(T, {}).entries; const cprev = withPrev.find(x => x.name === 'arrows/curved').preview, rp = withPrev.find(x => x.name === 'card-row');
assert(cprev.w === 100 && cprev.shapes.length === 1 && /^M0 0C/.test(cprev.shapes[0].d) && cprev.shapes[0].stroke === '#123456' && rp.preview === undefined); step('a stamp comes with a short outline to draw (curves kept, colours); a recipe has none');
assert(JSON.stringify(withPrev).length < 6000 && lib.listPage(T, { preview: false }).entries.every(x => x.preview === undefined)); step('the previews are small, and can be left out');
assert(lib.listPage(T, { query: 'curved' }).total === 1 && lib.listPage(T, { kind: 'recipe' }).total === 1); step('search and the Stamps / Recipes filter work on pages');
let mv = lib.moveTo(T, 'box-pair', 'arrows'); assert(mv.moved && mv.name === 'arrows/box-pair' && lib.readEntry(T, 'arrows/box-pair').name === 'arrows/box-pair' && !lib.readEntry(T, 'box-pair')); step('move puts an entry in a folder');
throwsRe(() => lib.moveTo(T, 'card-row', 'arrows!'), /folder name/, 'bad folder'); lib.save(T, lib.buildRecipe('box-pair', { ops: [{ op: 'sticky', text: 'x' }] })); throwsRe(() => lib.moveTo(T, 'box-pair', 'arrows'), /already exists/, 'clash'); step('a bad folder name or a name clash is refused');
let rn = lib.renameTo(T, 'arrows/box-pair', 'twin'); assert(rn.renamed && rn.name === 'arrows/twin'); throwsRe(() => lib.renameTo(T, 'arrows/twin', 'curved'), /already exists/, 'rename clash'); rn = lib.renameTo(T, 'arrows/twin', 'icons/twin'); assert(rn.name === 'icons/twin'); step('rename keeps the folder unless a new folder/name is given, and never overwrites');
lib.moveTo(T, 'icons/twin', ''); assert(!fs.existsSync(path.join(T, 'library', 'icons')) && lib.readEntry(T, 'twin')); step('an empty folder disappears when its last entry leaves');
lib.remove(T, 'twin'); lib.remove(T, 'box-pair'); lib.remove(T, 'arrows/curved'); assert(!fs.existsSync(path.join(T, 'library', 'arrows')) && lib.list(T).length === 1); lib.remove(T, 'card-row'); assert(lib.list(T).length === 0); step('deleting the last entry of a folder removes the folder');

// ---------- part 2: the real exe ----------
const EXE = path.join(__dirname, '..', 'companion', 'dist', 'ai-bridge.exe');
const ROOT = path.join(os.tmpdir(), 'aib-e2e-lib'); const HOME = path.join(ROOT, 'home');
try { cp.execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', "Get-Process ai-bridge -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '" + ROOT.replace(/'/g, "''") + "\*' } | Stop-Process -Force"], { stdio: 'ignore' }); cp.execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},700)']); } catch (e) {}
fs.rmSync(ROOT, { recursive: true, force: true });
const env = Object.assign({}, process.env, { AIBRIDGE_HOME: HOME, AIBRIDGE_NO_SYSTEM: '1', AIBRIDGE_PORTS: '3600,3601,3602,3603' });
const INST = path.join(HOME, 'ai-bridge.exe');
const sh = (exe, args) => new Promise((resolve) => cp.execFile(exe, args, { env, encoding: 'utf8', timeout: 90000 }, (err, so, se) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, out: (so || '') + (se || '') })));
const reg = () => JSON.parse(fs.readFileSync(path.join(HOME, 'bridge.json'), 'utf8'));
const cmd = (port, token, body) => new Promise(res => { const data = JSON.stringify(body); const q = http.request({ host: '127.0.0.1', port, path: '/cmd', method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, r => { let s = ''; r.on('data', c => s += c); r.on('end', () => { let j = null; try { j = JSON.parse(s); } catch (e) {} res({ status: r.statusCode, json: j, text: s }); }); }); q.end(data); });
const DRAWING = { color: '#356ee6', width: 4, style: 'solid', dash: 12, gap: 10, fillEnabled: true, fillColor: '#87b7ff', fillOpacity: 100, strokeOpacity: 100, paths: [{ closed: true, points: [sq(0, 0), sq(80, 0), sq(80, 40), sq(0, 40)] }] };
function plugin(port, name, caps) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://localhost:' + port, { origin: 'null' }); const st = { ws, seen: [], replies: [] };
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', protocol: 2, name, page: 'Page 1', caps, scope: { id: '9:1', name: 'ws' } })));
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); st.replies.push(m); if (m.type === 'welcome') { st.welcome = m; resolve(st); } if (m.type === 'cmd') { st.seen.push(m.ops); ws.send(JSON.stringify({ type: 'result', id: m.id, result: m.ops.map((o, i) => o.op === 'pp.read' ? { ok: true, op: 'pp.read', data: { id: o.id, x: 1000 + i * 100, y: 500, w: 80, h: 40, drawing: DRAWING, rich: null } } : o.op === 'group' ? { ok: true, op: 'group', data: { count: (o.ops || []).length, ids: ['5:1'] } } : { ok: true, op: o.op, data: {} }) })); } });
  });
}
let ex; const plain = [];
(async () => {
  let r = await sh(EXE, []); assert(r.code === 0, 'install: ' + r.out);
  const R = reg(), port = R.port, token = R.token;
  let res = await cmd(port, token, { ops: [{ op: 'library', action: 'list' }] }); assert(res.status === 200 && res.json.result[0].ok && res.json.result[0].data.count === 0); step('exe: library list works with no board connected, and starts empty');
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'save', kind: 'recipe', name: 'pair', description: 'two stickies', params: { a: 'one', b: { default: 'two' } }, ops: [{ op: 'sticky', text: '{{a}}', x: 0, y: 0 }, { op: 'sticky', text: '{{b}}', x: 260, y: 0 }] }] });
  assert(res.json.result[0].ok && res.json.result[0].data.saved && fs.existsSync(path.join(HOME, 'library', 'pair.json'))); step('exe: a recipe is saved in the library folder next to the program');
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'list' }, { op: 'ping' }] }); assert(res.status === 400 && /only op in its call/.test(res.json.error)); step('exe: a library op mixed with other ops is refused with the reason');
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'delete', name: 'nothing-here' }] }); assert(!res.json.result[0].ok && /no library entry named "nothing-here" \(have: pair\)/.test(res.json.result[0].error)); step('exe: errors are plain and list what exists');

  const p1 = await plugin(port, 'Plain', ['base']);
  res = await cmd(port, token, { ops: [{ op: 'sticky', text: 'before' }, { op: 'recipe', name: 'pair', params: { a: 'Hello' }, x: 40, y: 60, parent: '1:1' }, { op: 'sticky', text: 'after', below: '$2' }] });
  assert(res.status === 200 && res.json.result.length === 3 && res.json.result[1].op === 'group' && res.json.result[1].ok); const sent = p1.seen[0];
  assert(sent.length === 3 && sent[1].op === 'group' && sent[1].ops[0].text === 'Hello' && sent[1].ops[1].text === 'two' && sent[1].x === 40 && sent[1].parent === '1:1' && sent[2].below === '$2'); step('exe: a recipe op reaches the plugin as one group in the same position, so $N numbering and results stay lined up');
  res = await cmd(port, token, { ops: [{ op: 'recipe', name: 'nope' }] }); assert(res.status === 400 && /op 1 \(recipe\).*no recipe named "nope" \(have: pair\)/.test(res.json.error)); step('exe: an unknown recipe is refused before anything reaches the board');
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'save', name: 'oval', ids: ['2:1', '2:2'], description: 'blue box', tags: 'test' }] });
  assert(res.status === 200 && res.json.result[0].ok && res.json.result[0].data.colors.join() === '#356ee6,#87b7ff' && res.json.result[0].data.size.w === 180); step('exe: saving a stamp reads the drawings from the board (pp.read) and keeps them on disk');
  assert(JSON.parse(fs.readFileSync(path.join(HOME, 'library', 'oval.json'), 'utf8')).parts.length === 2); step('exe: the file holds both drawings');
  res = await cmd(port, token, { ops: [{ op: 'stamp', name: 'oval', x: 0, y: 0 }] }); assert(res.status === 422 && /cannot do "pp" operations/.test(res.json.error)); step('exe: a stamp on a board whose plugin cannot draw vectors is refused with the reason (no pp)');
  p1.ws.close(); await sleep(400);
  const p2 = await plugin(port, 'Canvas', ['base', 'pp']);
  res = await cmd(port, token, { ops: [{ op: 'stamp', name: 'oval', x: 300, y: 200, w: 360, colors: ['#ff0000'] }] });
  assert(res.status === 200 && res.json.result[0].ok); const g2 = p2.seen[p2.seen.length - 1][0];
  assert(g2.op === 'group' && g2.x === 300 && g2.ops.length === 2 && g2.ops[0].op === 'pp.path' && g2.ops[0].color === '#ff0000' && g2.ops[0].paths[0].points[1].x === 160 && g2.ops[1].x === 200); step('exe: a stamp reaches a plugin with pp as one group of scaled, recoloured pp.path steps');
  p2.ws.send(JSON.stringify({ type: 'library-save', name: 'Hand-Made', description: 'saved from the window', parts: [{ x: 10, y: 10, w: 80, h: 40, drawing: DRAWING }] }));
  for (let i = 0; i < 30 && !p2.replies.some(m => m.type === 'library-saved'); i++) await sleep(100);
  let lr = p2.replies.find(m => m.type === 'library-saved'); assert(lr && lr.ok && lr.name === 'hand-made' && lr.size.w === 80 && fs.existsSync(path.join(HOME, 'library', 'hand-made.json'))); step('exe: "Save selection as stamp" from the plugin window saves a stamp and answers with its name and size');
  p2.replies.length = 0; p2.ws.send(JSON.stringify({ type: 'library-save', name: 'hand-made', parts: [{ x: 0, y: 0, w: 1, h: 1, drawing: DRAWING }] }));
  for (let i = 0; i < 30 && !p2.replies.some(m => m.type === 'library-saved'); i++) await sleep(100);
  lr = p2.replies.find(m => m.type === 'library-saved'); assert(lr && !lr.ok && /already exists/.test(lr.error)); step('exe: saving over an existing name from the window says so');
  p2.replies.length = 0; p2.ws.send(JSON.stringify({ type: 'library-save', name: '../escape', parts: [{ x: 0, y: 0, w: 1, h: 1, drawing: DRAWING }] }));
  for (let i = 0; i < 30 && !p2.replies.some(m => m.type === 'library-saved'); i++) await sleep(100);
  lr = p2.replies.find(m => m.type === 'library-saved'); assert(lr && !lr.ok && /lowercase/.test(lr.error) && !fs.existsSync(path.join(HOME, 'escape.json'))); step('exe: a name that tries to leave the library folder is refused');
  const ask = async (m) => { p2.replies.length = 0; p2.ws.send(JSON.stringify(Object.assign({ rid: 7 }, m))); for (let i = 0; i < 30 && !p2.replies.some(x => x.type === m.type && x.rid === 7); i++) await sleep(100); return p2.replies.find(x => x.type === m.type && x.rid === 7); };
  let wl = await ask({ type: 'library-list', limit: 2 }); assert(wl && wl.ok && wl.entries.length === 2 && wl.total === 3 && wl.folders.length === 1 && wl.entries.some(e => e.name === 'oval' && e.preview && e.preview.shapes.length === 2), JSON.stringify(wl).slice(0, 300)); step('exe: the window can ask for a page of the library with previews and folders');
  wl = await ask({ type: 'library-list', q: 'pair' }); assert(wl.total === 1 && wl.entries[0].kind === 'recipe' && wl.entries[0].preview === undefined); step('exe: the window can search');
  let wm = await ask({ type: 'library-move', name: 'oval', folder: 'shapes' }); assert(wm.ok && wm.name === 'shapes/oval' && fs.existsSync(path.join(HOME, 'library', 'shapes', 'oval.json'))); step('exe: the window can move an entry into a folder');
  wm = await ask({ type: 'library-rename', name: 'shapes/oval', to: 'ring' }); assert(wm.ok && wm.name === 'shapes/ring'); step('exe: the window can rename it');
  wl = await ask({ type: 'library-list', folder: 'shapes' }); assert(wl.total === 1 && wl.entries[0].name === 'shapes/ring'); step('exe: the window can list one folder');
  let we = await ask({ type: 'library-expand', name: 'shapes/ring', opts: { w: 400, rotate: 0 } }); assert(we.ok && we.kind === 'stamp' && we.group.op === 'group' && we.group.ops.length === 2 && Math.abs(we.group.ops[0].paths[0].points[1].x - 80 * 400 / 180) < 0.5); step('exe: the window can ask for a stamp ready to place (a group op, at the size it asked for)');
  we = await ask({ type: 'library-expand', name: 'pair', opts: { params: { a: 'Hi' } } }); assert(we.ok && we.group.ops[0].text === 'Hi'); step('exe: and a recipe with parameters');
  we = await ask({ type: 'library-expand', name: 'missing' }); assert(!we.ok && /no library entry/.test(we.error)); step('exe: an unknown entry is a plain error');
  wm = await ask({ type: 'library-delete', name: 'shapes/ring' }); assert(wm.ok && !fs.existsSync(path.join(HOME, 'library', 'shapes'))); step('exe: delete from the window removes the entry and its empty folder');
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'save', name: 'oval', ids: ['2:1', '2:2'], description: 'blue box' }] }); assert(res.json.result[0].ok);
  res = await cmd(port, token, { ops: [{ op: 'library', action: 'move', name: 'oval', folder: 'icons' }] }); assert(res.json.result[0].ok && res.json.result[0].data.name === 'icons/oval'); res = await cmd(port, token, { ops: [{ op: 'library', action: 'list', folder: 'icons' }] }); assert(res.json.result[0].data.count === 1); res = await cmd(port, token, { ops: [{ op: 'library', action: 'folders' }] }); assert(res.json.result[0].data.folders.some(f => f.folder === 'icons')); step('exe: the AI can save, move, list a folder and list folders');
  res = await cmd(port, token, { ops: [{ op: 'stamp', name: 'icons/oval', x: 0, y: 0 }] }); assert(res.status === 200 && res.json.result[0].ok); step('exe: a stamp in a folder is placed by its folder/name');
  res = await cmd(port, token, { ops: [{ op: 'recipe', name: 'pair', params: { c: 1 } }] }); assert(res.status === 400 && /no parameter c/.test(res.json.error)); step('exe: a misspelt recipe parameter is refused');

  // topics through the MCP tool
  const mcp = cp.spawn(INST, ['mcp'], { env, stdio: ['pipe', 'pipe', 'pipe'] }); let out = ''; mcp.stdout.on('data', d => out += d);
  const call = async (id, name, args) => { mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args || {} } }) + '\n'); for (let i = 0; i < 60; i++) { await sleep(200); const line = out.split('\n').find(x => x && JSON.parse(x).id === id); if (line) return JSON.parse(line).result.content[0].text; } throw new Error('no answer'); };
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test' } } }) + '\n'); await sleep(500);
  const core = await call(2, 'bridge_instructions'), all = await call(3, 'bridge_instructions', { topic: 'all' }), tab = await call(4, 'bridge_instructions', { topic: 'tables' }), vec = await call(5, 'bridge_instructions', { topic: 'vector' }), adv = await call(6, 'bridge_instructions', { topic: 'advanced' }), none = await call(7, 'bridge_instructions', { topic: 'zzz' }), one = await call(8, 'bridge_instructions', { topic: 'duplicate' }), ppp = await call(9, 'bridge_instructions', { topic: 'pp.path' });
  assert(core.length < 4200 && core.length < all.length * 0.3, 'core ' + core.length + ' vs ' + all.length); step('mcp: bridge_instructions with no topic is the short core (' + core.length + ' characters, about ' + Math.round(core.length / 4) + ' tokens, ' + Math.round(core.length / all.length * 100) + '% of the full text)');
  assert(!/tablecell/.test(core) && !/pp\.path/.test(core) && /sticky\(text, color\)/.test(core) && /context\(id, summary/.test(core) && /dryrun/.test(core) && /Rules/.test(core) && /Topics:/.test(core)); step('mcp: the core has the rules and every everyday operation as a short signature, and says how to ask for more');
  assert(/\| `tablecell`/.test(tab) && /\| `pp.path`/.test(vec) && /\| `stamp`/.test(adv) && /\| `watch`/.test(adv)); step('mcp: topic tables, vector and advanced each give their part');
  assert(/\| `duplicate`/.test(one) && /with/.test(one) && one.length < 1500 && !/\| `move`/.test(one)); assert(/\| `pp.path`/.test(ppp) && ppp.length < 1500); step('mcp: topic <operation> gives just that operation (a few hundred characters)');
  assert(/\| `tablecell`/.test(all) && /\| `pp.path`/.test(all) && /\| `stamp`/.test(all)); step('mcp: topic all gives everything');
  const md = fs.readFileSync(path.join(HOME, 'instructions.md'), 'utf8'); assert(md.length < 5200 && md.length < all.length * 0.3 && /help <op>/.test(md) && /Commands: status/.test(md) && /sticky\(text, color\)/.test(md) && !/tablecell/.test(md)); step('instructions.md on disk is the same short core plus a few command-line lines (' + md.length + ' characters)');
  r = await sh(INST, ['help', 'sticky']); assert(r.code === 0 && /\| `sticky`/.test(r.out) && r.out.length < 1200); r = await sh(INST, ['help']); assert(/Rules/.test(r.out) && r.out.length < 4200); r = await sh(INST, ['help', 'nonsense']); assert(/No topic/.test(r.out)); step('command line: ai-bridge help [topic] prints the same text');
  assert(/No topic "zzz"\./.test(none) && /tables, vector, advanced/.test(none)); step('mcp: an unknown topic lists what to ask for');
  mcp.kill(); p2.ws.close(); await sh(INST, ['stop']);
  console.log('library tests: ' + n + ' steps, all passed'); process.exit(0);
})().catch(async e => { console.error('FAIL', e.stack || e.message); try { await sh(INST, ['stop']); } catch (x) {} process.exit(1); });
