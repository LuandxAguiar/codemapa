'use strict';
const data = JSON.parse(document.getElementById('map-data').textContent);
const get = id => document.getElementById(id);
const fmt = new Intl.NumberFormat('pt-BR');
const normalize = value => value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const terms = value => normalize(value.trim()).split(/\s+/).filter(Boolean);
const includes = (value, words) => words.every(word => value.includes(word));
const empty = (element, value) => { element.textContent = value; element.hidden = !value; };
const byID = new Map(data.topics.map(topic => [topic.id, topic]));
const filesByPath = new Map();
for (const topic of data.topics) {
  topic.search = normalize([topic.title, topic.description, ...topic.paths, ...topic.keywords].join(' '));
  for (const file of topic.files) {
    file.search = normalize([file.path, ...file.symbols.map(symbol => symbol.name)].join(' '));
    filesByPath.set(file.path, topic);
  }
}

get('project').textContent = data.project;
document.title = data.project + ' · CodeMapa';
for (const [value, label] of [[data.stats.inventoried, 'arquivos'], [data.topics.length, 'tópicos'],
  [data.topics.reduce((sum, topic) => sum + topic.symbols, 0), 'símbolos']]) {
  const metric = document.createElement('span');
  const number = document.createElement('strong');
  number.textContent = fmt.format(value);
  metric.append(number, ' ' + label);
  get('metrics').append(metric);
}
let current = data.topics[0];
let visibleFiles = 30;
let visibleTopics = 60;
let focusFile = '';
let filteredTopics = data.topics;
let relationPage = 0;

function button(text, className, action) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = text;
  node.addEventListener('click', action);
  return node;
}

function renderTopics() {
  const nav = get('topics');
  nav.replaceChildren();
  for (const topic of filteredTopics.slice(0, visibleTopics)) {
    const node = button(topic.title, 'topic', () => select(topic));
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = fmt.format(topic.files.length);
    node.setAttribute('aria-current', String(topic === current));
    node.append(count);
    nav.append(node);
  }
  if (!filteredTopics.length) nav.textContent = 'Nenhum tópico encontrado.';
  get('moreTopics').hidden = filteredTopics.length <= visibleTopics;
}

function select(topic, file = '') {
  current = topic;
  visibleFiles = 30;
  relationPage = 0;
  focusFile = file;
  get('fileSearch').value = file || get('topicSearch').value;
  renderTopics();
  renderTopic();
  if (file) get('files').querySelector('.focus')?.focus();
}

function openFile(path) {
  const topic = filesByPath.get(path);
  if (!topic) return;
  get('topicSearch').value = '';
  filteredTopics = data.topics;
  select(topic, path);
}

function renderRelations(edges) {
  const box = get('relations');
  box.replaceChildren();
  if (!edges.length) return;
  const pageSize = 12;
  const first = relationPage * pageSize;
  const shown = edges.slice(first, first + pageSize);
  const key = (path, line) => path + ':' + line;
  const children = new Map(shown.map(edge => [key(edge.path, edge.from.line), edge.from.name]));
  const parents = new Map(shown.map(edge => [key(edge.to.path, edge.to.line), edge.to.name]));
  const canvas = document.createElement('canvas');
  const width = 720;
  const height = Math.max(children.size, parents.size) * 60 + 10;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(scale, scale);
    ctx.font = '14px ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    function card(name, x, y) {
      ctx.fillStyle = '#101e31';
      ctx.strokeStyle = '#395570';
      ctx.fillRect(x, y, 252, 38);
      ctx.strokeRect(x, y, 252, 38);
      let label = name;
      while (label.length > 1 && ctx.measureText(label).width > 225) label = label.slice(0, -2) + '…';
      ctx.fillStyle = '#e7f1ff';
      ctx.fillText(label, x + 12, y + 19);
    }
    function layout(nodes, x) {
      const positions = new Map();
      const offset = (height - nodes.size * 60) / 2;
      for (const [id, name] of nodes) {
        const y = offset + positions.size * 60 + 11;
        card(name, x, y);
        positions.set(id, y + 19);
      }
      return positions;
    }
    const from = layout(children, 8);
    const to = layout(parents, 456);
    shown.forEach((edge, index) => {
      const start = from.get(key(edge.path, edge.from.line));
      const end = to.get(key(edge.to.path, edge.to.line));
      const bend = 310 + index * 8;
      ctx.strokeStyle = '#79e6be';
      ctx.beginPath();
      ctx.moveTo(260, start);
      ctx.lineTo(bend, start);
      ctx.lineTo(bend, end);
      ctx.lineTo(454, end);
      ctx.lineTo(444, end - 6);
      ctx.moveTo(454, end);
      ctx.lineTo(444, end + 6);
      ctx.stroke();
    });
    box.append(canvas);
  }
  const list = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Ver arquivos das relações exibidas';
  list.append(summary);
  for (const edge of shown) {
    list.append(button(edge.from.name + ' · ' + edge.path + ':' + edge.from.line, 'symbol-link', () => openFile(edge.path)));
    list.append(button('↳ ' + edge.to.name + ' · ' + edge.to.path + ':' + edge.to.line, 'symbol-link', () => openFile(edge.to.path)));
  }
  box.append(list);
  if (edges.length > pageSize) {
    const controls = document.createElement('div');
    controls.className = 'links';
    const prev = button('Anterior', 'small', () => { relationPage--; renderRelations(edges); });
    const next = button('Próxima', 'small', () => { relationPage++; renderRelations(edges); });
    prev.disabled = first === 0;
    next.disabled = first + pageSize >= edges.length;
    const status = document.createElement('span');
    status.className = 'muted';
    status.setAttribute('role', 'status');
    status.textContent = (first + 1) + '–' + Math.min(first + pageSize, edges.length) + ' de ' + fmt.format(edges.length);
    controls.append(prev, next, status);
    box.append(controls);
  }
}

function renderTopic() {
  if (!current) {
    get('title').textContent = 'Nenhum arquivo indexado';
    get('sections').hidden = true;
    return;
  }
  get('sections').hidden = false;
  get('title').textContent = current.title;
  empty(get('paths'), current.paths.join(' · '));
  empty(get('description'), current.description);
  const edges = current.files.flatMap(file => file.inheritance.map(edge => ({ path: file.path, ...edge })));
  get('relationStatus').textContent = edges.length
    ? fmt.format(edges.length) + ' relações de herança ou implementação inferidas · derivada → base'
    : 'Nenhuma relação de herança resolvida neste tópico.';
  renderRelations(edges);
  const links = get('dependencies');
  links.replaceChildren();
  for (const [id, count] of current.links.slice(0, 30)) {
    const target = byID.get(id);
    links.append(button(target.title + ' · ' + fmt.format(count), 'small', () => {
      get('topicSearch').value = '';
      filteredTopics = data.topics;
      select(target);
    }));
  }
  get('dependencyStatus').textContent = current.links.length
    ? fmt.format(current.links.length) + ' tópicos de destino' + (current.links.length > 30 ? ' · primeiros 30 exibidos' : '')
    : 'Nenhuma dependência local resolvida com outros tópicos.';
  renderFiles();
}

function renderFiles() {
  const words = terms(get('fileSearch').value);
  const fromGlobal = get('fileSearch').value && get('fileSearch').value === get('topicSearch').value;
  const matches = current.files.filter(file => includes(file.search + (fromGlobal ? ' ' + current.search : ''), words));
  if (focusFile) matches.sort((a, b) => Number(b.path === focusFile) - Number(a.path === focusFile));
  const list = get('files');
  list.replaceChildren();
  for (const file of matches.slice(0, visibleFiles)) {
    const row = document.createElement('details');
    const summary = document.createElement('summary');
    const name = document.createElement('code');
    name.textContent = file.path;
    summary.append(name, ' · ' + fmt.format(file.symbols.length) + ' símbolos');
    row.append(summary);
    row.addEventListener('toggle', () => {
      if (!row.open || row.children.length > 1) return;
      const body = document.createElement('div');
      body.className = 'file-body';
      for (const [title, values, isImport] of [
        ['Símbolos', file.symbols.map(symbol => symbol.kind + ' ' + symbol.name + ' · linha ' + symbol.line), false],
        ['Imports locais', file.imports, true],
      ]) {
        if (!values.length) continue;
        const heading = document.createElement('strong');
        heading.textContent = title;
        const ul = document.createElement('ul');
        for (const value of values) {
          const li = document.createElement('li');
          if (isImport) li.append(button(value, 'small', () => openFile(value)));
          else li.textContent = value;
          ul.append(li);
        }
        body.append(heading, ul);
      }
      if (!body.children.length) body.textContent = 'Nenhum símbolo ou import local encontrado.';
      row.append(body);
    });
    if (file.path === focusFile) {
      row.className = 'focus';
      row.tabIndex = -1;
      row.open = true;
    }
    list.append(row);
  }
  get('fileStatus').textContent = fmt.format(Math.min(visibleFiles, matches.length)) + ' de ' + fmt.format(matches.length) + ' arquivos';
  get('more').hidden = matches.length <= visibleFiles;
}

let timer;
get('topicSearch').addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const words = terms(get('topicSearch').value);
    visibleTopics = 60;
    filteredTopics = data.topics.filter(topic => includes(topic.search, words)
      || topic.files.some(file => includes(topic.search + ' ' + file.search, words)));
    if (filteredTopics.length) select(filteredTopics.includes(current) ? current : filteredTopics[0]);
    else {
      renderTopics();
      get('title').textContent = 'Nenhum tópico encontrado';
      get('paths').hidden = true;
      get('description').hidden = true;
      get('sections').hidden = true;
      return;
    }
    get('sections').hidden = false;
  }, 140);
});
get('fileSearch').addEventListener('input', () => { visibleFiles = 30; focusFile = ''; if (current) renderFiles(); });
get('more').addEventListener('click', () => { visibleFiles += 30; renderFiles(); });
get('moreTopics').addEventListener('click', () => { visibleTopics += 60; renderTopics(); });
renderTopics();
renderTopic();
