import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseSuggestions } from '../src/ai.mjs';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));

test('gera índice, relações, busca por funcionalidade e instruções idempotentes', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'codemapa-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(file, content) {
    const absolute = path.join(root, file);
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, content);
  }
  const run = (...args) => execFileSync(process.execPath, [cli, ...args, '--root', root], { encoding: 'utf8' });
  write('src/shared/Base.ts', 'export class Base {}');
  write('src/users/UserService.ts', "import {Base} from '../shared/Base.js';\nexport class UserService extends Base {}");
  write('src/web/Form.ts', 'export function Form() {}');
  write('node_modules/example/index.ts', 'export class Excluded {}');
  write('AGENTS.md', '# Equipe\r\n');
  write('codemapa.config.json', JSON.stringify({
    topics: [{ title: 'Cadastro de usuários </script>', paths: ['src/users', 'src/web'], keywords: ['cadastro', 'usuários'] }],
  }));

  assert.match(run('scan'), /5 arquivos inventariados · 3 analisados · 0 do cache/);
  assert.match(run('scan'), /3 do cache/);
  const index = JSON.parse(readFileSync(path.join(root, '.codemapa/index.json')));
  const file = index.files.find(file => file.path.endsWith('UserService.ts'));
  assert.deepEqual(file.imports, ['src/shared/Base.ts']);
  assert.equal(file.inheritance[0].to.name, 'Base');
  assert.equal(file.inheritance[0].from.line, 2);

  const match = JSON.parse(run('find', 'UserService', '--limit', '1'))[0];
  assert.equal(match.files[0].path, 'src/users/UserService.ts');
  assert.equal(JSON.parse(run('find', 'cadastro de usuários'))[0].paths.length, 2);
  assert.match(run('brief', 'UserService'), /Cadastro de usuários/);

  const html = readFileSync(path.join(root, '.codemapa/index.html'), 'utf8');
  assert.match(html, /Cadastro de usuários \\u003c\/script>/);
  assert.doesNotMatch(html, /Cadastro de usuários <\/script>/);
  run('init');
  run('init');
  const agents = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /^# Equipe\r\n/);
  assert.equal(agents.match(/codemapa:start/g).length, 1);
  assert.match(readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /codemapa find/);

  write('src/users/UserService.ts', 'export class ChangedName {}');
  assert.match(run('scan'), /2 do cache/);
  assert.deepEqual(JSON.parse(run('find', 'UserService'))[0].files[0].symbols, []);
  assert.equal(JSON.parse(run('find', 'ChangedName'))[0].files[0].symbols[0].name, 'ChangedName');
});

test('extrai JSON dos dois agentes e descarta prefixos fora da amostra', () => {
  const result = JSON.stringify({ topics: [{ title: 'Cadastro', paths: ['src/users', '../outside'] }] });
  const paths = new Set(['src/users']);
  const claude = parseSuggestions('claude', JSON.stringify({ result }), paths);
  const codex = parseSuggestions('codex', JSON.stringify({
    type: 'item.completed', item: { type: 'agent_message', text: result },
  }), paths);
  assert.deepEqual(codex, claude);
  assert.deepEqual(claude.topics[0].paths, ['src/users']);
});
