// Nikolaus mode: a separate little game for learning a poem by heart,
// reached via the 🎅 hiding on the math menu. Each stanza is learned in
// steps that move from recognition to free recall, taking away one cue
// after the other: listen & repeat → pick the rhyme words → put the
// lines in order → fill in many gaps → recite from the pictures alone.
// "Das ganze Gedicht" then chains the stanzas together.

// One entry per line: a picture cue and the text. Words in [brackets]
// are key words that can be blanked out; the last one of a line is its
// rhyme word.
const POEM = [
  [
    ['🎅', 'Mein [lieber] [guter] [Nikolaus],'],
    ['🗣️', 'ich [möchte] dir was [sagen],'],
    ['🏠', 'wenn du [heut] kommst in unser [Haus],'],
    ['💪', 'dann helf’ ich dir beim [Tragen].'],
  ],
  [
    ['📦', 'Wir [bringen] alles rein ins [Haus],'],
    ['🪑', 'du [setzt] dich in die [Ecke]'],
    ['👢', 'und ziehst die [schweren] [Stiefel] [aus],'],
    ['🛌', 'ich hol dir noch ’ne [Decke].'],
  ],
  [
    ['🥱', 'Du musst doch [wirklich] [müde] [sein].'],
    ['🧒', 'Drum mach ich jetzt auch ganz [allein]'],
    ['🎁', 'den [großen] [Sack] zur [Hälfte] [leer],'],
    ['🪶', 'dann hast du’s nachher nicht so [schwer].'],
  ],
  [
    ['⏰', 'Wenn du [aufwachst], bring ich [dir]'],
    ['🥛', 'noch [schnell] etwas zu [trinken].'],
    ['🚶', 'Du [ziehst] [weiter], ich bleib [hier]'],
    ['👋', 'und werd’ am [Fenster] [winken].'],
  ],
  [
    ['👀', 'Ich seh’, du [trägst] den [großen] [Sack]'],
    ['🎒', 'nun ohne [Mühe] [huckepack].'],
    ['😊', 'Ach [Nikolaus], wie bin ich [froh]!'],
    ['🔁', 'Das machen wir jetzt [immer] [so]!'],
  ],
];

const $ = id => document.getElementById(id);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function parseLine(raw) {
  return raw.split(/(\[[^\]]+\])/).filter(Boolean).map(s =>
    s[0] === '[' ? { text: s.slice(1, -1), key: true } : { text: s, key: false });
}

// A line is { pic, stanza, idx, parts }, parts being the text split into
// key words and the static text between them.
const STANZAS = POEM.map((stanza, s) =>
  stanza.map(([pic, raw]) => ({ pic, stanza: s, parts: parseLine(raw) })));
const ALL_LINES = STANZAS.flat();
ALL_LINES.forEach((line, i) => line.idx = i);

const lineText = line => line.parts.map(p => p.text).join('');
const rhymePart = line => line.parts.map(p => p.key).lastIndexOf(true);
const KEY_WORDS = [...new Set(
  ALL_LINES.flatMap(line => line.parts.filter(p => p.key).map(p => p.text)))];

const ACTIVITIES = {
  listen: { icon: '👂', name: 'Anhören',     hint: 'Hör zu und sprich nach' },
  rhyme:  { icon: '🔔', name: 'Reimwörter',  hint: 'Welches Wort reimt sich?' },
  order:  { icon: '🔀', name: 'Reihenfolge', hint: 'Was kommt zuerst?' },
  gaps:   { icon: '🧩', name: 'Lückentext',  hint: 'Viele Wörter fehlen' },
  recite: { icon: '🎤', name: 'Aufsagen',    hint: 'Nur noch die Bilder' },
};
const PATHS = {
  stanza: ['listen', 'rhyme', 'order', 'gaps', 'recite'],
  all:    ['listen', 'rhyme', 'order', 'recite'],
};

// --- Speech: the browser reads lines aloud, if it can. ---

const canSpeak = 'speechSynthesis' in window;
let voice = null;
let speechId = 0;  // bumped per utterance so stale onEnd callbacks are ignored

function pickVoice() {
  const german = speechSynthesis.getVoices().filter(v => /^de([-_]|$)/i.test(v.lang));
  voice = german.find(v => !/espeak/i.test(v.name)) || german[0] || null;
}
if (canSpeak) {
  pickVoice();
  speechSynthesis.addEventListener('voiceschanged', pickVoice);
}

function speak(text, onEnd) {
  const id = ++speechId;
  if (!canSpeak) {
    if (onEnd) onEnd();
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  if (voice) u.voice = voice;
  u.rate = 0.85;
  u.onend = () => { if (id === speechId && onEnd) onEnd(); };
  speechSynthesis.speak(u);
}

// --- Saved progress: best result per stanza and activity. ---

const STORAGE_KEY = 'nikolaus-progress';
let progress = {};
try {
  progress = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
} catch (e) { /* no storage: progress just isn't remembered */ }

function saveResult(key, act, stars, total) {
  const prev = progress[key] && progress[key][act];
  progress[key] = { ...progress[key],
    [act]: { best: Math.max(stars, prev ? prev.best : 0), total } };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch (e) { /* see above */ }
}

function badgeFor(key, act) {
  const r = progress[key] && progress[key][act];
  if (!r) return '';
  if (act === 'listen' || r.best === r.total) return '🌟';
  return `⭐ ${r.best}/${r.total}`;
}

// --- State of the current activity ---

let target = 0;          // stanza index, or 'all'
let activity = null;     // key of ACTIVITIES
let steps = [];          // what to do, one entry per progress dot
let stepIndex = 0;
let results = [];        // per step: 'correct' | 'wrong' | 'helped' | null
let stars = 0;           // steps done right on the first try
let firstTry = true;
let hintLevel = 0;       // recite: 0 = picture only, 1 = first letters, 2 = full line
let orderPool = [];      // order: indices of the not yet placed items, as shown
let locked = false;
let pendingTimeout = null;

const targetKey = () => (target === 'all' ? 'all' : 's' + target);
const targetLines = () => (target === 'all' ? ALL_LINES : STANZAS[target]);
const targetPath = () => PATHS[target === 'all' ? 'all' : 'stanza'];
const activityName = act =>
  act === 'order' && target === 'all' ? 'Strophen ordnen' : ACTIVITIES[act].name;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function showScreen(name) {
  for (const s of ['map', 'path', 'play', 'done']) {
    $('screen-' + s).classList.toggle('hidden', s !== name);
  }
}

// Cancels whatever the current activity has scheduled or is saying.
function stop() {
  clearTimeout(pendingTimeout);
  locked = false;
  speechId++;
  if (canSpeak) speechSynthesis.cancel();
}

function showMap() {
  stop();
  const list = $('stanza-list');
  list.innerHTML = '';
  const add = (t, pics, label) => {
    const key = t === 'all' ? 'all' : 's' + t;
    const path = PATHS[t === 'all' ? 'all' : 'stanza'];
    const done = path.filter(a => progress[key] && progress[key][a]).length;
    const btn = el('button', 'stanza-btn' + (t === 'all' ? ' whole' : ''));
    const text = el('span', 'stanza-text');
    text.append(el('span', 'pics', pics), el('span', 'label', label));
    btn.append(text, el('span', 'badge',
      done === path.length ? '🌟' : done ? `${done}/${path.length}` : ''));
    btn.onclick = () => { target = t; showPath(); };
    list.appendChild(btn);
  };
  STANZAS.forEach((st, s) => add(s, st.map(l => l.pic).join(' '),
    `${s + 1}. ${lineText(st[0]).replace(/[,.!]$/, '')} …`));
  add('all', '📜', 'Das ganze Gedicht');
  showScreen('map');
}

function showPath() {
  stop();
  $('path-title').textContent =
    target === 'all' ? 'Das ganze Gedicht' : `Strophe ${target + 1}`;
  $('path-pics').textContent = target === 'all'
    ? STANZAS.map(st => st[0].pic).join(' ')
    : STANZAS[target].map(l => l.pic).join(' ');
  const list = $('activity-list');
  list.innerHTML = '';
  targetPath().forEach((act, i) => {
    const a = ACTIVITIES[act];
    const btn = el('button', 'menu-btn activity ' + act);
    const text = el('span', 'activity-text');
    text.append(el('span', '', `${i + 1}. ${a.icon} ${activityName(act)}`),
                el('small', '', a.hint));
    btn.append(text, el('span', 'badge', badgeFor(targetKey(), act)));
    btn.onclick = () => startActivity(act);
    list.appendChild(btn);
  });
  showScreen('path');
}

function startActivity(act) {
  stop();
  activity = act;
  const lines = targetLines();
  if (act === 'rhyme') {
    steps = lines.map(line => ({ line, part: rhymePart(line) }));
  } else if (act === 'gaps') {
    steps = lines.flatMap(line =>
      line.parts.flatMap((p, part) => (p.key ? [{ line, part }] : [])));
  } else if (act === 'order') {
    // A stanza orders its lines; the whole poem orders its stanzas.
    steps = target === 'all'
      ? STANZAS.map(st => ({ pic: st.map(l => l.pic).join(''),
          text: lineText(st[0]).replace(/[,.!]$/, '') + ' …', say: lineText(st[0]) }))
      : lines.map(line => ({ pic: line.pic, text: lineText(line), say: lineText(line) }));
    const inOrder = steps.map((s, i) => i);
    do orderPool = shuffle(inOrder);
    while (orderPool.every((k, i) => k === i));
  } else {
    steps = lines.map(line => ({ line }));
  }
  stepIndex = 0;
  stars = 0;
  firstTry = true;
  hintLevel = 0;
  results = new Array(steps.length).fill(null);
  showScreen('play');
  renderStep();
}

function renderProgress() {
  const bar = $('progress');
  bar.innerHTML = '';
  bar.classList.toggle('many', steps.length > 12);
  const marks = { correct: '✓', wrong: '✗', helped: '💡' };
  results.forEach((r, i) => {
    const dot = el('div', 'dot', marks[r] || '');
    if (r) dot.classList.add(r === 'correct' ? 'correct' : 'wrong');
    else if (i === stepIndex) dot.classList.add('current');
    bar.appendChild(dot);
  });
}

// A poem line with its picture; `content` is a string or a node.
function poemLine(line, content, current) {
  const div = el('div', 'poem-line' + (current ? ' current' : ''));
  const text = el('span', 'text');
  text.append(content);
  div.append(el('span', 'pic', line.pic), text);
  return div;
}

function controlRow(...buttons) {
  const row = el('div', 'row');
  row.append(...buttons);
  $('controls').appendChild(row);
}

function speakButton(getText) {
  const btn = el('button', 'speak-btn', '🔊');
  btn.title = 'Vorlesen';
  btn.onclick = () => speak(getText());
  return btn;
}

function renderStep() {
  renderProgress();
  $('feedback').textContent = '';
  $('play-area').innerHTML = '';
  $('controls').innerHTML = '';
  ({ listen: renderListen, rhyme: renderGapStep, gaps: renderGapStep,
     order: renderOrder, recite: renderRecite })[activity]();
}

function advance() {
  locked = false;
  stepIndex++;
  firstTry = true;
  hintLevel = 0;
  if (stepIndex >= steps.length) finishActivity();
  else renderStep();
}

// Lines of the current step's stanza, up to and including its line.
function stanzaSoFar(cur) {
  return STANZAS[cur.stanza].filter(line => line.idx <= cur.idx);
}

// --- 👂 Listen: each line is read aloud, the child repeats it. ---

function renderListen() {
  const cur = steps[stepIndex].line;
  for (const line of stanzaSoFar(cur)) {
    const div = poemLine(line, lineText(line), line === cur);
    div.onclick = () => speak(lineText(line));
    $('play-area').appendChild(div);
  }
  const prompt = () => { $('feedback').textContent = '🗣️ Jetzt du! Sag es nach.'; };
  speak(lineText(cur), prompt);
  const next = el('button', 'next-btn', '➡️ Weiter');
  next.onclick = () => {
    results[stepIndex] = 'correct';
    stars++;
    advance();
  };
  if (canSpeak) controlRow(speakButton(() => lineText(cur)), next);
  else controlRow(next);
}

// --- 🔔 Rhyme words / 🧩 gaps: pick the missing word out of three. ---

function distractors(answer, n) {
  const isCap = w => w[0] !== w[0].toLowerCase();
  const others = KEY_WORDS.filter(w => w.toLowerCase() !== answer.toLowerCase());
  // Nouns against nouns, so the capital letter doesn't give it away.
  return [...shuffle(others.filter(w => isCap(w) === isCap(answer))),
          ...shuffle(others.filter(w => isCap(w) !== isCap(answer)))].slice(0, n);
}

function renderGapStep() {
  const step = steps[stepIndex];
  const gapAt = new Map(steps.map((s, k) => [s.line.idx + ':' + s.part, k]));
  for (const line of STANZAS[step.line.stanza]) {
    const text = el('span');
    line.parts.forEach((p, i) => {
      const k = gapAt.get(line.idx + ':' + i);
      if (k === undefined) text.append(p.text);
      else if (k < stepIndex) text.append(el('span', 'gap done', p.text));
      else text.append(el('span', 'gap' + (k === stepIndex ? ' active' : '')));
    });
    $('play-area').appendChild(poemLine(line, text, line === step.line));
  }

  const answer = step.line.parts[step.part].text;
  const choices = el('div', 'choices');
  for (const word of shuffle([answer, ...distractors(answer, 2)])) {
    const btn = el('button', 'choice', word);
    btn.onclick = () => choose(btn, word === answer);
    choices.appendChild(btn);
  }
  $('controls').appendChild(choices);
  // Reading the line up to the gap prompts the child to say the rest.
  if (canSpeak) {
    controlRow(speakButton(() => {
      const before = step.line.parts.slice(0, step.part).map(p => p.text).join('');
      return before.trim() ? before + ' …'
        : lineText(ALL_LINES[step.line.idx - 1] || step.line);
    }));
  }
}

function choose(btn, ok) {
  if (locked) return;
  if (ok) {
    if (firstTry) stars++;
    results[stepIndex] = firstTry ? 'correct' : 'wrong';
    renderProgress();
    btn.classList.add('right');
    const gap = document.querySelector('.gap.active');
    gap.textContent = btn.textContent;
    gap.className = 'gap done';
    $('feedback').textContent = '🎉 Richtig!';
    locked = true;
    pendingTimeout = setTimeout(advance, 700);
  } else {
    firstTry = false;
    results[stepIndex] = 'wrong';
    renderProgress();
    btn.classList.add('error');
    btn.disabled = true;
    $('feedback').textContent = '🤔 Versuch es nochmal!';
  }
}

// --- 🔀 Order: tap the lines (or stanzas) in the right order. ---

function renderOrder() {
  const area = $('play-area');
  for (let k = 0; k < stepIndex; k++) {
    area.appendChild(poemLine({ pic: steps[k].pic }, steps[k].text));
  }
  if (stepIndex === 0) $('feedback').textContent = 'Was kommt zuerst?';
  const pool = el('div', 'order-pool');
  for (const k of orderPool) {
    const card = el('button', 'order-card');
    card.append(el('span', 'pic', steps[k].pic), el('span', 'text', steps[k].text));
    card.onclick = () => pickOrder(card, k);
    pool.appendChild(card);
  }
  $('controls').appendChild(pool);
}

function pickOrder(card, k) {
  if (locked) return;
  if (k === stepIndex) {
    if (firstTry) stars++;
    results[stepIndex] = firstTry ? 'correct' : 'wrong';
    orderPool = orderPool.filter(i => i !== k);
    speak(steps[k].say);
    advance();
  } else {
    firstTry = false;
    results[stepIndex] = 'wrong';
    renderProgress();
    card.classList.remove('error');
    void card.offsetWidth;  // restart the shake animation
    card.classList.add('error');
    $('feedback').textContent = '🤔 Das kommt noch nicht.';
  }
}

// --- 🎤 Recite: only the picture is shown; hints reveal more. ---

const firstLetters = text =>
  text.replace(/\p{L}+/gu, w => w[0] + '_'.repeat(w.length - 1));

function renderRecite() {
  const cur = steps[stepIndex].line;
  for (const line of stanzaSoFar(cur)) {
    const shown = line !== cur ? lineText(line)
      : [' … ', el('span', 'first-letters', firstLetters(lineText(line))), lineText(line)][hintLevel];
    $('play-area').appendChild(poemLine(line, shown, line === cur));
  }
  $('feedback').textContent = hintLevel ? '' : '🎤 Sag die Zeile auf!';

  const help = el('button', 'help-btn', '💡 Hilfe');
  help.disabled = hintLevel >= 2;
  help.onclick = () => {
    if (locked) return;
    hintLevel++;
    results[stepIndex] = 'helped';
    renderStep();
    if (hintLevel === 2) speak(lineText(cur));
  };
  const ok = el('button', 'next-btn', '✅ Kann ich!');
  ok.onclick = () => {
    if (locked) return;
    if (hintLevel === 0) {
      stars++;
      results[stepIndex] = 'correct';
    }
    renderProgress();
    // Show and read the line so the child can check what they said.
    document.querySelector('.poem-line.current .text').textContent = lineText(cur);
    speak(lineText(cur));
    locked = true;
    pendingTimeout = setTimeout(advance, 1800);
  };
  controlRow(help, ok);
}

// --- Done ---

function finishActivity() {
  clearTimeout(pendingTimeout);
  const total = steps.length;
  saveResult(targetKey(), activity, stars, total);
  showScreen('done');
  const ratio = stars / total;
  $('done-emoji').textContent = activity === 'listen' ? '👂'
    : ratio >= 0.9 ? '🏆' : ratio >= 0.6 ? '🌟' : '💪';
  $('done-text').textContent =
    activity === 'listen' ? 'Gut zugehört!'
    : activity === 'recite' ? `${stars} von ${total} Zeilen ohne Hilfe!`
    : `Du hast ${stars} von ${total} Sternen gesammelt!`;

  const buttons = $('done-buttons');
  buttons.innerHTML = '';
  const add = (cls, label, onclick) => {
    const btn = el('button', 'menu-btn ' + cls, label);
    btn.onclick = onclick;
    buttons.appendChild(btn);
  };
  const path = targetPath();
  const nextAct = path[path.indexOf(activity) + 1];
  if (nextAct) {
    add('activity ' + nextAct, `➡️ ${ACTIVITIES[nextAct].icon} ${activityName(nextAct)}`,
        () => startActivity(nextAct));
  } else if (target !== 'all') {
    const next = target + 1 < STANZAS.length ? target + 1 : 'all';
    add('whole', next === 'all' ? '➡️ 📜 Das ganze Gedicht' : `➡️ Strophe ${next + 1}`,
        () => { target = next; showPath(); });
  }
  add('replay', '🔁 Nochmal', () => startActivity(activity));
  add('back', '⬅️ Übersicht', showPath);
}

function letItSnow() {
  for (let i = 0; i < 16; i++) {
    const f = el('div', 'flake', '❄');
    f.style.left = Math.random() * 100 + 'vw';
    f.style.fontSize = 0.6 + Math.random() * 0.9 + 'rem';
    f.style.animationDuration = 8 + Math.random() * 8 + 's';
    f.style.animationDelay = -Math.random() * 16 + 's';
    document.body.appendChild(f);
  }
}

letItSnow();
showMap();
