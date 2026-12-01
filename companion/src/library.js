'use strict';
// The library: stamps (saved drawings) and recipes (saved lists of operations), one small file each, in the "library" folder next to the program.
// Everything here is plain data. A file holds no code, is checked on every read, and the AI only ever sees names and short facts, never the shape data.
const fs = require('fs'), path = require('path');

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MAX_ENTRIES = 500, MAX_BYTES = 300 * 1024, MAX_PARTS = 40, MAX_RECIPE_OPS = 200;
const KINDS = ['stamp', 'recipe'];
const HEX = /^#[0-9a-f]{6}$/i;

const dirOf = (home) => path.join(home, 'library');
const fileOf = (home, name) => path.join(dirOf(home), ...String(name).split('/')) + '.json';
// A name is "name" or "folder/name" (one folder level). Each part: lowercase letters, digits, - and _.
function checkName(name) {
  const parts = String(name || '').trim().toLowerCase().replace(/\\/g, '/').split('/');
  if (parts.length > 2 || !parts.every(x => NAME_RE.test(x))) throw new Error('a library name is 1 to 40 lowercase letters, digits, - or _, with at most one folder in front (for example "arrows/curved")');
  return parts.join('/');
}
const folderOf = (name) => (String(name).includes('/') ? String(name).split('/')[0] : '');
function checkFolder(f) { const x = String(f == null ? '' : f).trim().toLowerCase(); if (!x) return ''; if (!NAME_RE.test(x)) throw new Error('a folder name is 1 to 40 lowercase letters, digits, - or _'); return x; }
const num = (v, lo, hi, what) => { const n = Number(v); if (!isFinite(n)) throw new Error(what + ' must be a number'); return Math.max(lo, Math.min(hi, n)); };
const short = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const tagsOf = (t) => (Array.isArray(t) ? t : String(t || '').split(',')).map(x => short(x, 24).toLowerCase()).filter(Boolean).slice(0, 8);

function readEntry(home, name) {
  let raw; try { raw = fs.readFileSync(fileOf(home, name), 'utf8'); } catch (e) { return null; }
  try { const e = JSON.parse(raw); return e && KINDS.includes(e.kind) ? e : null; } catch (e) { return null; }
}
function summary(e) {
  const out = { name: e.name, folder: folderOf(e.name), kind: e.kind, description: e.description || '', tags: e.tags || [] };
  if (e.kind === 'stamp') { out.size = { w: e.w, h: e.h }; out.colors = e.slots || []; }
  else { out.params = Object.keys(e.params || {}).map(k => k + (e.params[k] && e.params[k].default !== undefined ? '=' + JSON.stringify(e.params[k].default) : '')); out.steps = (e.ops || []).length; }
  return out;
}
function allNames(home) {
  const out = [], root = dirOf(home);
  let items = []; try { items = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return out; }
  for (const it of items) {
    if (it.isFile() && it.name.endsWith('.json')) out.push(it.name.slice(0, -5));
    else if (it.isDirectory() && NAME_RE.test(it.name)) { let sub = []; try { sub = fs.readdirSync(path.join(root, it.name)); } catch (e) {} for (const f of sub) if (f.endsWith('.json')) out.push(it.name + '/' + f.slice(0, -5)); }
  }
  return out.filter(n => { try { checkName(n); return true; } catch (e) { return false; } }).sort();
}
function list(home, o) {
  o = o || {};
  const q = String(o.query || '').toLowerCase(), kind = o.kind ? String(o.kind) : null, tag = o.tag ? String(o.tag).toLowerCase() : null;
  const folder = o.folder === undefined || o.folder === null || o.folder === '*' ? undefined : checkFolder(o.folder);
  const out = [];
  for (const n of allNames(home)) {
    if (folder !== undefined && folderOf(n) !== folder) continue;
    const e = readEntry(home, n); if (!e) continue;
    if (kind && e.kind !== kind) continue;
    if (tag && !(e.tags || []).includes(tag)) continue;
    if (q && !(n.includes(q) || String(e.description || '').toLowerCase().includes(q) || (e.tags || []).some(t => t.includes(q)))) continue;
    out.push(summary(e));
  }
  return out;
}
function names(home) { return allNames(home); }
function folders(home) { const m = {}; allNames(home).filter(n => readEntry(home, n)).forEach(n => { const f = folderOf(n); m[f] = (m[f] || 0) + 1; }); return Object.keys(m).sort().map(f => ({ folder: f, count: m[f] })); }
// ---- a short outline for the window to draw (no files, no images): each drawing as an SVG path in the stamp's own size ----
function svgPath(paths) {
  const r = (v) => Math.round(v * 10) / 10; let d = '';
  for (const p of paths) {
    const pts = p.points; if (!pts.length) continue; d += 'M' + r(pts[0].x) + ' ' + r(pts[0].y);
    const n = pts.length, last = p.closed ? n : n - 1;
    for (let i = 0; i < last; i++) { const a = pts[i], b = pts[(i + 1) % n]; if (a.out || b.in) { const h1 = a.out || a, h2 = b.in || b; d += 'C' + r(h1.x) + ' ' + r(h1.y) + ' ' + r(h2.x) + ' ' + r(h2.y) + ' ' + r(b.x) + ' ' + r(b.y); } else d += 'L' + r(b.x) + ' ' + r(b.y); }
    if (p.closed) d += 'Z';
  }
  return d;
}
function previewOf(e) {
  if (e.kind !== 'stamp') return null;
  const shapes = e.parts.slice(0, 12).map(p => ({ x: p.x, y: p.y, d: svgPath(p.paths).slice(0, 4000), stroke: p.color, width: p.width, fill: p.fillEnabled ? p.fillColor : null, dashed: p.style !== 'solid' }));
  return { w: e.w, h: e.h, shapes };
}
// One page for the window: summaries with previews, the folder list, the total.
function listPage(home, o) {
  o = o || {};
  const all = list(home, o), limit = Math.min(Math.max(Math.floor(Number(o.limit) || 40), 1), 100), offset = Math.max(Math.floor(Number(o.offset) || 0), 0);
  const page = all.slice(offset, offset + limit).map(sm => { const e = readEntry(home, sm.name); const out = Object.assign({ folder: folderOf(sm.name) }, sm); if (e && o.preview !== false) { const pv = previewOf(e); if (pv) out.preview = pv; } return out; });
  return { entries: page, total: all.length, offset, folders: folders(home) };
}
function moveTo(home, name, folder) {
  const from = checkName(name), f = checkFolder(folder), base = from.split('/').pop(), to = f ? f + '/' + base : base;
  const e = readEntry(home, from); if (!e) throw new Error('no library entry named "' + from + '"');
  if (to === from) return Object.assign(summary(e), { moved: false });
  if (readEntry(home, to)) throw new Error('"' + to + '" already exists');
  e.name = to; fs.mkdirSync(path.dirname(fileOf(home, to)), { recursive: true }); fs.writeFileSync(fileOf(home, to), JSON.stringify(e)); fs.unlinkSync(fileOf(home, from)); tidy(home, from);
  return Object.assign(summary(e), { moved: true, from });
}
function renameTo(home, name, newName) {
  const from = checkName(name), nn = String(newName || '').trim().toLowerCase();
  const base = checkName(nn.includes('/') ? nn : nn).split('/').pop(); const to = (nn.includes('/') ? checkName(nn) : (folderOf(from) ? folderOf(from) + '/' + base : base));
  const e = readEntry(home, from); if (!e) throw new Error('no library entry named "' + from + '"');
  if (to === from) return Object.assign(summary(e), { renamed: false });
  if (readEntry(home, to)) throw new Error('"' + to + '" already exists');
  e.name = to; fs.mkdirSync(path.dirname(fileOf(home, to)), { recursive: true }); fs.writeFileSync(fileOf(home, to), JSON.stringify(e)); fs.unlinkSync(fileOf(home, from)); tidy(home, from);
  return Object.assign(summary(e), { renamed: true, from });
}
function tidy(home, name) { const f = folderOf(name); if (f) { try { const d = path.join(dirOf(home), f); if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch (e) {} } }

// ---- saving ----
function cleanPaths(paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 20) throw new Error('a drawing has 1 to 20 paths');
  return paths.map((p, i) => {
    if (!p || !Array.isArray(p.points) || p.points.length < 2 || p.points.length > 500) throw new Error('path ' + i + ' needs 2 to 500 points');
    const pt = (q, what) => { if (!q || typeof q !== 'object') throw new Error(what + ' must be {x, y}'); return { x: num(q.x, -1e5, 1e5, what), y: num(q.y, -1e5, 1e5, what) }; };
    return { closed: !!p.closed, points: p.points.map((v, k) => { const q = pt(v, 'point'); if (v.in) q.in = pt(v.in, 'in'); if (v.out) q.out = pt(v.out, 'out'); if (v.radius !== undefined) q.radius = num(v.radius, 0, 1e4, 'radius'); return q; }) };
  });
}
// parts: [{ x, y, w, h, drawing: { paths, color, width, style, dash, gap, fillEnabled, fillColor, fillOpacity, strokeOpacity }, rich }] as read from the board; x and y are board positions.
function buildStamp(name, parts, meta) {
  if (!Array.isArray(parts) || !parts.length) throw new Error('nothing to save: select drawings made with AI Canvas (vectors)');
  if (parts.length > MAX_PARTS) throw new Error('a stamp holds at most ' + MAX_PARTS + ' drawings');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const clean = parts.map((p, i) => {
    const d = p && p.drawing; if (!d) throw new Error('item ' + (i + 1) + ' is not a drawing AI Canvas can save (use vectors)');
    minX = Math.min(minX, Number(p.x) || 0); minY = Math.min(minY, Number(p.y) || 0); maxX = Math.max(maxX, (Number(p.x) || 0) + (Number(p.w) || 0)); maxY = Math.max(maxY, (Number(p.y) || 0) + (Number(p.h) || 0));
    const part = { x: Number(p.x) || 0, y: Number(p.y) || 0, paths: cleanPaths(d.paths), color: HEX.test(d.color) ? d.color.toLowerCase() : '#356ee6', width: num(d.width === undefined ? 4 : d.width, 1, 100, 'width'), style: ['solid', 'dashed', 'dotted'].includes(d.style) ? d.style : 'solid', dash: num(d.dash === undefined ? 12 : d.dash, 1, 200, 'dash'), gap: num(d.gap === undefined ? 10 : d.gap, 1, 200, 'gap'), fillEnabled: !!d.fillEnabled, fillColor: HEX.test(d.fillColor) ? d.fillColor.toLowerCase() : '#87b7ff', fillOpacity: num(d.fillOpacity === undefined ? 100 : d.fillOpacity, 0, 100, 'fillOpacity'), strokeOpacity: num(d.strokeOpacity === undefined ? 100 : d.strokeOpacity, 0, 100, 'strokeOpacity') };
    if (p.rich && typeof p.rich === 'object') part.rich = p.rich;
    return part;
  });
  clean.forEach(p => { p.x = Math.round((p.x - minX) * 100) / 100; p.y = Math.round((p.y - minY) * 100) / 100; });
  const slots = []; clean.forEach(p => { [p.color, p.fillEnabled ? p.fillColor : null].forEach(c => { if (c && !slots.includes(c)) slots.push(c); }); });
  return { kind: 'stamp', name, description: short(meta.description, 140), tags: tagsOf(meta.tags), w: Math.max(1, Math.round(maxX - minX)), h: Math.max(1, Math.round(maxY - minY)), slots: slots.slice(0, 12), parts: clean, createdAt: new Date().toISOString() };
}
function buildRecipe(name, o) {
  if (!Array.isArray(o.ops) || !o.ops.length) throw new Error('a recipe needs ops (a list of operations)');
  if (o.ops.length > MAX_RECIPE_OPS) throw new Error('a recipe holds at most ' + MAX_RECIPE_OPS + ' operations');
  o.ops.forEach((s, i) => { if (!s || typeof s.op !== 'string') throw new Error('recipe step ' + (i + 1) + ' needs an "op"'); if (['group', 'atomic', 'dryrun', 'library', 'stamp', 'recipe'].includes(s.op)) throw new Error('recipe step ' + (i + 1) + ': "' + s.op + '" cannot be a step of a recipe'); });
  const params = {};
  if (o.params && typeof o.params === 'object') for (const k of Object.keys(o.params)) { if (!/^[A-Za-z][A-Za-z0-9_]{0,24}$/.test(k)) throw new Error('a parameter name is letters, digits and _'); const p = o.params[k]; params[k] = p && typeof p === 'object' && !Array.isArray(p) ? { default: p.default, description: short(p.description, 80) } : { default: p }; if (params[k].default === undefined) delete params[k].default; }
  // every {{name}} used in the steps must be declared
  const used = new Set(); JSON.stringify(o.ops).replace(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g, (m, k) => { used.add(k); return m; });
  for (const k of used) if (!(k in params)) throw new Error('the steps use {{' + k + '}} but it is not listed in params');
  return { kind: 'recipe', name, description: short(o.description, 140), tags: tagsOf(o.tags), params, ops: o.ops, createdAt: new Date().toISOString() };
}
function save(home, entry, o) {
  o = o || {};
  const name = entry.name;
  const text = JSON.stringify(entry);
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('too large to keep (limit ' + Math.round(MAX_BYTES / 1024) + ' KB)');
  const exists = !!readEntry(home, name);
  if (exists && !o.replace) throw new Error('"' + name + '" already exists. Send replace: true to overwrite it, or choose another name.');
  if (!exists && names(home).length >= MAX_ENTRIES) throw new Error('the library holds at most ' + MAX_ENTRIES + ' entries');
  fs.mkdirSync(path.dirname(fileOf(home, name)), { recursive: true });
  fs.writeFileSync(fileOf(home, name), text);
  return Object.assign(summary(entry), { saved: true, replaced: exists, libraryFolder: dirOf(home) });
}
function remove(home, name) {
  const n = checkName(name);
  if (!readEntry(home, n)) throw new Error('no library entry named "' + n + '" (have: ' + (names(home).join(', ') || 'none') + ')');
  fs.unlinkSync(fileOf(home, n)); tidy(home, n); return { removed: n };
}

// ---- using ----
function need(home, name, kind) {
  const n = checkName(name); const e = readEntry(home, n);
  if (!e || (kind && e.kind !== kind)) { const have = list(home, { kind }).map(x => x.name); throw new Error('no ' + kind + ' named "' + n + '" (have: ' + (have.join(', ') || 'none') + ')'); }
  return e;
}
function mapColors(entry, spec) {
  const map = {};
  if (Array.isArray(spec)) spec.forEach((c, i) => { if (c && entry.slots[i]) map[entry.slots[i]] = c; });
  else if (spec && typeof spec === 'object') for (const k of Object.keys(spec)) { const m = /^c(\d+)$/.exec(k); const from = m ? entry.slots[Number(m[1]) - 1] : String(k).toLowerCase(); if (from) map[from] = spec[k]; }
  for (const k of Object.keys(map)) if (!HEX.test(map[k])) throw new Error('colours must look like #356EE6 (got ' + map[k] + ')');
  return map;
}
// A stamp becomes one "group" step: pp.path ops with the points scaled, turned and shifted. x and y of the group (and parent, below, rightOf) come from the AI's own op.
function expandStamp(home, o) {
  const e = need(home, o.name, 'stamp');
  let s = 1;
  if (o.scale !== undefined) s = num(o.scale, 0.05, 50, 'scale'); else if (o.w !== undefined) s = num(o.w, 1, 1e5, 'w') / e.w; else if (o.h !== undefined) s = num(o.h, 1, 1e5, 'h') / e.h;
  const rot = num(o.rotate || 0, -360, 360, 'rotate') * Math.PI / 180, cos = Math.cos(rot), sin = Math.sin(rot), cx = e.w * s / 2, cy = e.h * s / 2;
  const colors = mapColors(e, o.colors);
  const col = (c) => colors[c] || c;
  const tf = (x, y) => { const px = x * s - cx, py = y * s - cy; return { x: cx + px * cos - py * sin, y: cy + px * sin + py * cos }; };
  const ops = e.parts.map((p, i) => {
    let mx = Infinity, my = Infinity;
    const paths = p.paths.map(pa => ({ closed: pa.closed, points: pa.points.map(v => {
      const q = tf(p.x + v.x, p.y + v.y); const out = { x: q.x, y: q.y };
      if (v.in) { const a = tf(p.x + v.in.x, p.y + v.in.y); out.in = { x: a.x, y: a.y }; }
      if (v.out) { const a = tf(p.x + v.out.x, p.y + v.out.y); out.out = { x: a.x, y: a.y }; }
      if (v.radius) out.radius = v.radius * s;
      [out, out.in, out.out].forEach(t => { if (t) { mx = Math.min(mx, t.x); my = Math.min(my, t.y); } });
      return out; }) }));
    const step = { op: 'pp.path', paths, x: Math.round(mx * 100) / 100, y: Math.round(my * 100) / 100, name: e.name, color: col(p.color), width: Math.max(1, Math.min(100, Math.round(p.width * (o.scaleStroke === false ? 1 : s) * 10) / 10)), style: p.style, dash: p.dash, gap: p.gap, strokeOpacity: p.strokeOpacity, fillOpacity: p.fillOpacity, fill: p.fillEnabled ? col(p.fillColor) : 'none' };
    if (p.rich) step.rich = p.rich;
    return step;
  });
  const g = { op: 'group', ops, label: 'stamp ' + e.name };
  ['x', 'y', 'parent', 'below', 'rightOf', 'gap', 'verbose'].forEach(k => { if (o[k] !== undefined) g[k] = o[k]; });
  return g;
}
function fillParams(v, vals) {
  if (typeof v === 'string') {
    const m = /^\{\{([A-Za-z][A-Za-z0-9_]*)\}\}$/.exec(v); if (m) return vals[m[1]];
    return v.replace(/\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g, (x, k) => (vals[k] === undefined ? x : String(vals[k])));
  }
  if (Array.isArray(v)) return v.map(x => fillParams(x, vals));
  if (v && typeof v === 'object') { const out = {}; for (const k of Object.keys(v)) out[k] = fillParams(v[k], vals); return out; }
  return v;
}
function expandRecipe(home, o) {
  const e = need(home, o.name, 'recipe');
  const given = (o.params && typeof o.params === 'object') ? o.params : {};
  const unknown = Object.keys(given).filter(k => !(k in e.params)); if (unknown.length) throw new Error('recipe "' + e.name + '" has no parameter ' + unknown.join(', ') + ' (it has: ' + (Object.keys(e.params).join(', ') || 'none') + ')');
  const vals = {}; const missing = [];
  for (const k of Object.keys(e.params)) { if (given[k] !== undefined) vals[k] = given[k]; else if (e.params[k].default !== undefined) vals[k] = e.params[k].default; else missing.push(k); }
  if (missing.length) throw new Error('recipe "' + e.name + '" needs ' + missing.join(', '));
  const g = { op: 'group', ops: fillParams(e.ops, vals), label: 'recipe ' + e.name };
  ['x', 'y', 'parent', 'below', 'rightOf', 'gap', 'verbose'].forEach(k => { if (o[k] !== undefined) g[k] = o[k]; });
  return g;
}
function expand(home, o) { return o.op === 'stamp' ? expandStamp(home, o) : expandRecipe(home, o); }

module.exports = { list, listPage, folders, moveTo, renameTo, previewOf, checkFolder, folderOf, names, readEntry, summary, buildStamp, buildRecipe, save, remove, checkName, expand, tagsOf, short, dirOf, MAX_ENTRIES };
