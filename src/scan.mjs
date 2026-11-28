import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';

const ignored = new Set(['.git', '.codemapa', 'node_modules', 'vendor', 'dist', 'build', 'coverage', '.venv', '__pycache__', '.next', 'target', 'bin', 'obj']);
const extensions = new Set('js jsx mjs cjs ts tsx mts cts py java cs go rs php rb kt kts swift cpp cc cxx c h hpp vue svelte dart scala'.split(' '));
const sourceLimit = 1024 * 1024;
const cacheVersion = 1;

function walk(root, dir = '') {
  const files = [];
  for (const item of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (ignored.has(item.name)) continue;
    const relative = path.posix.join(dir, item.name);
    if (item.isFile()) files.push(relative);
    if (item.isDirectory()) files.push(...walk(root, relative));
  }
  return files;
}

function listFiles(root) {
  const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (git.status === 0) return { files: [...new Set(git.stdout.split('\0').filter(Boolean))], mode: 'git' };
  if (git.error && git.error.code !== 'ENOENT') throw git.error;
  return { files: walk(root), mode: 'diretórios' };
}

export function readJSON(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function parse(source) {
  const symbols = [];
  const refs = new Map();
  const addRef = (spec, type) => refs.set(type + ':' + spec, { spec, type });
  const declaration = /(?:^|[;{}])\s*(?:(?:export|default|abstract|public|internal|private|protected|final|sealed|open|static|partial|readonly|data|pub|case|enum)\s+)*(?:(class|interface|struct|record|trait|enum|protocol|module|function|def|func|fn)\s+([A-Za-z_$][\w$]*)|type\s+([A-Za-z_$][\w$]*)\s+(struct|interface)\b)([^{};]*)/;
  let block = false;
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    let line = raw;
    if (block) {
      const end = line.indexOf('*/');
      if (end < 0) continue;
      line = line.slice(end + 2);
      block = false;
    }
    if (/^\s*\/\*/.test(line)) {
      const end = line.indexOf('*/');
      if (end < 0) {
        block = true;
        continue;
      }
      line = line.slice(end + 2);
    }
    if (/^\s*(?:\/\/|#(?!\s*include\b)|\*)/.test(line)) continue;
    const match = declaration.exec(line);
    if (match) {
      const [, kind, name, goName, goKind, tail] = match;
      const parents = [];
      if (!['function', 'def', 'func', 'fn'].includes(kind)) {
        const heritage = /\b(?:extends|implements)\s+([\w$.,\s<>]+?)(?=\bimplements\b|$)/g;
        for (const clause of tail.matchAll(heritage)) {
          for (const base of clause[1].split(',')) {
            const parent = /^[\w$.]+/.exec(base.trim());
            if (parent) parents.push(parent[0].split('.').at(-1));
          }
        }
        const pythonOrRuby = kind === 'class' && /^\s*(?:\(([^)]*)\)|<\s*([\w$]+))/.exec(tail);
        if (pythonOrRuby) {
          for (const base of (pythonOrRuby[1] ?? pythonOrRuby[2]).split(',')) {
            if (/^[\w.]+$/.test(base.trim())) parents.push(base.trim().split('.').at(-1));
          }
        }
        const colon = /^\s*:\s*(?:public\s+|private\s+|protected\s+)?([A-Za-z_$][\w$]*)/.exec(tail);
        if (colon) parents.push(colon[1]);
      }
      symbols.push({ name: name ?? goName, kind: kind ?? goKind, line: index + 1, parents: [...new Set(parents)] });
    }
    for (const match of line.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*|#\s*include\s*)['"]([^'"]+)['"]/g)) {
      const spec = match[1];
      if (spec.startsWith('.') || /^\s*#\s*include/.test(line)) addRef(spec, 'relative');
    }
    const py = /^\s*from\s+(\.*[\w.]+|\.+)\s+import\s+([\w,\s]+)/.exec(line);
    if (py) {
      addRef(py[1], 'python');
      if (py[1].endsWith('.')) {
        for (const name of py[2].split(',')) {
          const imported = /^\w+/.exec(name.trim());
          if (imported) addRef(py[1] + imported[0], 'python');
        }
      }
    }
    if (/^\s*import\s+[\w.]+/.test(line)) {
      const module = /^\s*import\s+([\w.]+)/.exec(line)[1];
      addRef(module, 'python');
    }
  }
  return { symbols, refs: [...refs.values()] };
}

function resolveImports(file, paths) {
  const targets = new Set();
  for (const { spec, type } of file.refs) {
    const dir = path.posix.dirname(file.path);
    if (type === 'python' && file.ext !== 'py') continue;
    let bases;
    if (type === 'python') {
      const dots = /^\.+/.exec(spec)?.[0].length ?? 0;
      const name = spec.slice(dots).replaceAll('.', '/');
      bases = dots
        ? [path.posix.join(dir, '../'.repeat(dots - 1), name)]
        : [name, path.posix.join('src', name)];
    } else {
      bases = [path.posix.join(dir, spec)];
    }
    for (const base of bases) {
      const options = type === 'python'
        ? [base + '.py', path.posix.join(base, '__init__.py')]
        : [base, ...['ts', 'tsx', 'js', 'jsx', 'mjs', 'mts', 'cjs', 'cts', 'json', 'vue', 'svelte'].flatMap(ext => [
          base + '.' + ext, path.posix.join(base, 'index.' + ext),
        ]), ...(/\.[cm]?js$/.test(base) ? [base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base.replace(/\.mjs$/, '.mts'), base.replace(/\.cjs$/, '.cts')] : [])];
      const target = options.find(candidate => paths.has(candidate));
      if (target && target !== file.path) {
        targets.add(target);
        break;
      }
    }
  }
  return [...targets].sort();
}

export function scan(root, previous) {
  const old = new Map((previous?.cacheVersion === cacheVersion ? previous.files : []).map(file => [file.path, file]));
  const stats = { inventoried: 0, analyzed: 0, reused: 0, oversized: 0, unreadable: 0 };
  const listing = listFiles(root);
  const files = [];
  for (const relative of listing.files.sort()) {
    if (relative.split('/').some(part => ignored.has(part))) continue;
    const absolute = path.resolve(root, relative);
    try {
      const stat = lstatSync(absolute);
      if (!stat.isFile()) continue;
      const actual = path.relative(root, realpathSync(absolute));
      if (actual === '..' || actual.startsWith('..' + path.sep) || path.isAbsolute(actual)) continue;
      stats.inventoried++;
      const ext = path.extname(relative).toLowerCase().slice(1);
      const stamp = [stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
      let result = { symbols: [], refs: [] };
      if (extensions.has(ext) && stat.size > sourceLimit) stats.oversized++;
      if (extensions.has(ext) && stat.size <= sourceLimit) {
        stats.analyzed++;
        const cached = old.get(relative);
        if (cached?.stamp === stamp && cached.parsed) {
          result = { symbols: cached.symbols, refs: cached.refs };
          stats.reused++;
        } else {
          result = parse(readFileSync(absolute, 'utf8'));
        }
      }
      files.push({ path: relative, ext, stamp, parsed: extensions.has(ext) && stat.size <= sourceLimit, ...result });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
      stats.unreadable++;
    }
  }

  const paths = new Map(files.map(file => [file.path, file]));
  const symbolsByName = new Map();
  for (const file of files) {
    file.imports = resolveImports(file, paths);
    for (const symbol of file.symbols) {
      const matches = symbolsByName.get(symbol.name) ?? [];
      matches.push({ path: file.path, name: symbol.name, line: symbol.line });
      symbolsByName.set(symbol.name, matches);
    }
  }
  for (const file of files) {
    file.inheritance = [];
    const local = new Set([file.path, ...file.imports]);
    for (const symbol of file.symbols) {
      for (const parent of symbol.parents) {
        const matches = symbolsByName.get(parent) ?? [];
        const nearby = matches.filter(match => local.has(match.path));
        const target = nearby.length === 1 ? nearby[0] : nearby.length === 0 && matches.length === 1 ? matches[0] : null;
        if (target && (target.path !== file.path || target.line !== symbol.line)) {
          file.inheritance.push({ from: { name: symbol.name, line: symbol.line }, to: target });
        }
      }
    }
  }
  return { cacheVersion, project: path.basename(root), mode: listing.mode, stats, files };
}
