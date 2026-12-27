const $ = id => document.getElementById(id);
let db, note, recorder;

// 1. Storage: IndexedDB keeps notes on this device
const open = indexedDB.open('mydigit', 1);
open.onupgradeneeded = () => open.result.createObjectStore('notes', { keyPath: 'id' });
open.onsuccess = () => { db = open.result; showList(); };
const run = (mode, fn) => new Promise((ok, fail) => {
  const tx = db.transaction('notes', mode), req = fn(tx.objectStore('notes'));
  tx.oncomplete = () => ok(req.result);
  tx.onerror = tx.onabort = () => fail(tx.error);
});
const all = () => run('readonly', s => s.getAll());
const save = n => run('readwrite', s => s.put(n));

// Remove unsafe code from pasted or restored content
function clean(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form').forEach(e => e.remove());
  doc.body.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => {
    const okSrc = a.name === 'src' && a.value.startsWith('data:image/');
    if (a.name !== 'class' && !okSrc) e.removeAttribute(a.name);
  }));
  return doc.body.innerHTML;
}

// 2. Home screen: list, search, folders
async function showList() {
  const notes = (await all()).sort((a, b) => b.updated - a.updated);
  const chosen = $('filter').value;
  const folders = [...new Set(notes.map(n => n.folder).filter(Boolean))];
  $('filter').replaceChildren(new Option('All folders', ''), ...folders.map(f => new Option(f, f)));
  $('filter').value = folders.includes(chosen) ? chosen : '';
  const q = $('search').value.toLowerCase();
  $('list').replaceChildren(...notes.filter(n => {
    const text = new DOMParser().parseFromString(n.body, 'text/html').body.textContent;
    return (!$('filter').value || n.folder === $('filter').value) &&
      (n.title + ' ' + text).toLowerCase().includes(q);
  }).map(n => {
    const li = document.createElement('li'), small = document.createElement('small');
    li.textContent = n.title || 'Untitled';
    small.textContent = `${n.folder || 'No folder'} · ${new Date(n.updated).toLocaleDateString()}`;
    li.append(small);
    li.onclick = () => openNote(n);
    return li;
  }));
}
$('search').oninput = $('filter').onchange = showList;

// 3. Editor
function openNote(n) {
  note = n;
  $('title').value = n.title; $('folder').value = n.folder;
  $('body').innerHTML = clean(n.body);
  showMedia();
  $('home').hidden = true; $('editor').hidden = false;
}
$('new').onclick = () => openNote({ id: Date.now(), title: '', folder: '', body: '', media: [], updated: Date.now() });

let timer;
async function persist() {
  clearTimeout(timer);
  if (!note) return;
  Object.assign(note, { title: $('title').value, folder: $('folder').value.trim(), body: $('body').innerHTML, updated: Date.now() });
  try { await save(note); } catch { alert('Could not save. Your phone storage may be full.'); }
}
const autosave = () => { clearTimeout(timer); timer = setTimeout(persist, 600); };
$('title').oninput = $('folder').oninput = $('body').oninput = autosave;
document.addEventListener('visibilitychange', () => { if (document.hidden && !$('editor').hidden) persist(); });
const close = () => { note = null; $('editor').hidden = true; $('home').hidden = false; showList(); };
const stopRec = () => { if (recorder?.state === 'recording') recorder.stop(); };
$('back').onclick = async () => {
  if (recorder?.state === 'recording') return alert('Stop the recording first.');
  await persist(); close();
};
$('del').onclick = async () => {
  if (!confirm('Delete this note?')) return;
  clearTimeout(timer);
  const id = note.id; note = null; stopRec();
  await run('readwrite', s => s.delete(id)); close();
};
$('body').onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };

// 4. Formatting and outlines (select words, then tap)
$('tools').onpointerdown = e => { if (e.target.closest('button')) e.preventDefault(); };
document.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => { document.execCommand(b.dataset.cmd); autosave(); });
const selection = () => {
  const s = getSelection();
  return s.rangeCount && $('body').contains(s.getRangeAt(0).commonAncestorContainer) ? s.getRangeAt(0) : null;
};
document.querySelectorAll('[data-mark]').forEach(b => b.onclick = () => {
  const r = selection();
  if (!r || r.collapsed) return alert('Select some words first.');
  const m = document.createElement('mark');
  m.className = b.dataset.mark;
  m.append(r.extractContents());
  m.querySelectorAll('mark').forEach(x => x.replaceWith(...x.childNodes));
  r.insertNode(m); getSelection().removeAllRanges(); autosave();
});
$('unmark').onclick = () => {
  const r = selection();
  if (!r) return;
  $('body').querySelectorAll('mark').forEach(m => { if (r.intersectsNode(m)) m.replaceWith(...m.childNodes); });
  autosave();
};

// 5. Images, drawings and voice notes
function showMedia() {
  $('media').replaceChildren(...note.media.map((m, i) => {
    const box = document.createElement('div'), el = document.createElement(m.type === 'audio' ? 'audio' : 'img');
    box.className = 'item';
    if (m.data.startsWith(m.type === 'audio' ? 'data:audio/' : 'data:image/')) el.src = m.data;
    el.controls = true;
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.onclick = () => { if (confirm('Remove this item?')) { note.media.splice(i, 1); showMedia(); persist(); } };
    box.append(el);
    if (m.type !== 'audio') {
      const edit = document.createElement('button');
      edit.textContent = 'Draw on it';
      edit.onclick = () => openPad(i);
      box.append(edit, ' ');
    }
    box.append(remove);
    return box;
  }));
}
const readFile = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
const loadImage = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

$('image').onchange = async e => {
  const file = e.target.files[0], target = note;
  e.target.value = '';
  if (!file) return;
  const img = await loadImage(await readFile(file));
  const k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = img.width * k; c.height = img.height * k;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0, c.width, c.height);
  target.media.push({ type: 'image', data: c.toDataURL('image/jpeg', 0.85) });
  if (note === target) { showMedia(); persist(); }
};

$('voice').onclick = async () => {
  if (recorder?.state === 'recording') return recorder.stop();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [], target = note;
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      $('voice').textContent = 'Record';
      const data = await readFile(new Blob(chunks, { type: recorder.mimeType }));
      if (note === target) { target.media.push({ type: 'audio', data }); showMedia(); persist(); }
    };
    recorder.start();
    $('voice').textContent = 'Stop recording';
  } catch { alert('Allow microphone access to record.'); }
};

// 6. Drawing pad
const canvas = $('canvas'), ctx = canvas.getContext('2d');
let drawing = false, erasing = false, history = [], editing = null;
async function openPad(i = null) {
  editing = i; history = []; erasing = false; $('eraser').textContent = 'Eraser';
  const img = i === null ? null : await loadImage(note.media[i].data);
  canvas.width = img ? img.width : 900; canvas.height = img ? img.height : 1200;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (img) ctx.drawImage(img, 0, 0);
  $('pad').hidden = false;
}
const point = e => {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height];
};
canvas.onpointerdown = e => {
  history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (history.length > 10) history.shift();
  drawing = true; canvas.setPointerCapture(e.pointerId);
  ctx.strokeStyle = erasing ? '#fff' : $('color').value;
  ctx.lineWidth = erasing ? 30 : +$('size').value;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(...point(e)); ctx.lineTo(...point(e)); ctx.stroke();
};
canvas.onpointermove = e => { if (drawing) { ctx.lineTo(...point(e)); ctx.stroke(); } };
canvas.onpointerup = canvas.onpointercancel = () => drawing = false;
$('draw').onclick = () => openPad();
$('eraser').onclick = () => { erasing = !erasing; $('eraser').textContent = erasing ? 'Pen' : 'Eraser'; };
$('undo').onclick = () => { const last = history.pop(); if (last) ctx.putImageData(last, 0, 0); };
$('cancel').onclick = () => $('pad').hidden = true;
$('keep').onclick = () => {
  const item = { type: 'image', data: canvas.toDataURL('image/png') };
  if (editing === null) note.media.push(item); else note.media[editing] = item;
  $('pad').hidden = true; showMedia(); persist();
};

// 7. Backup and restore
$('export').onclick = async () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(await all())], { type: 'application/json' }));
  a.download = `MyDigit-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$('import').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !confirm('Restore this backup? Notes with the same ID will be replaced.')) return;
  try {
    for (const n of JSON.parse(await file.text())) {
      await save({ id: n.id, title: String(n.title), folder: String(n.folder), body: clean(n.body), media: n.media, updated: n.updated });
    }
    showList(); alert('Restored.');
  } catch { alert('That file is not a MyDigit backup.'); }
};

// 8. Offline support
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.();
