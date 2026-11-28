#!/usr/bin/env node
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { scan, readJSON } from './src/scan.mjs';
import { brief, find, group } from './src/topics.mjs';
import { report } from './src/report.mjs';
import { annotate } from './src/ai.mjs';

const help = [
  'CodeMapa · mapa local para seu repositório',
  '',
  'codemapa scan [--ai codex|claude]   Gera .codemapa/index.html e atualiza o índice',
  'codemapa find "termos" [--limit 6]   Retorna caminhos e símbolos em JSON',
  'codemapa brief ["tópico"]           Imprime um prompt curto para o agente nomear tópicos',
  'codemapa init                      Adiciona instruções para Codex e Claude Code',
  '',
  'Todos os comandos aceitam --root. Sem a opção, use a raiz do projeto como diretório atual.',
].join('\n');

function atomic(file, content) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, content, { flag: 'wx' });
    renameSync(temporary, file);
  } finally {
    try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

function safeDirectory(dir, create = false) {
  if (create) mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir).isDirectory()) throw new Error('Esperava um diretório real em ' + dir);
}

function previousIndex(file) {
  try { return readJSON(file, null); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return null;
  }
}

function install(root) {
  const key = '<!-- codemapa:start -->';
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const file = path.join(root, name);
    let content = '';
    try {
      if (!lstatSync(file).isFile()) throw new Error('Esperava um arquivo normal em ' + file);
      content = readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (content.includes(key)) continue;
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    const guidance = [
      key, '## CodeMapa',
      'Para perguntas sobre o código ou a arquitetura, comece com "codemapa find <termos>" na raiz do projeto, se o comando estiver disponível.',
      'Use os resultados para localizar arquivos e verifique o código relevante. Se o índice estiver ausente, desatualizado ou não encontrar o assunto, use a busca normal no repositório.',
      'Para nomear áreas por funcionalidade, use "codemapa brief <tópico>" como ponto de partida.',
      '<!-- codemapa:end -->', '',
    ].join(eol);
    atomic(file, content + (content ? (content.endsWith(eol) ? eol : eol + eol) : '') + guidance);
  }
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { root: { type: 'string' }, limit: { type: 'string' }, ai: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  const [command, ...words] = positionals;
  if (!command || values.help) return console.log(help);
  if (!['scan', 'find', 'brief', 'init'].includes(command)) throw new Error('Comando desconhecido. Use --help.');
  const query = words.join(' ').trim();
  if (command === 'find' && !query) throw new Error('Informe o que deseja localizar. Ex.: codemapa find "UserService".');
  if (words.length && ['scan', 'init'].includes(command)) throw new Error('Argumentos inesperados. Use --help.');
  if (values.limit !== undefined && command !== 'find') throw new Error('--limit é uma opção do comando find.');
  if (values.ai !== undefined && (command !== 'scan' || !['codex', 'claude'].includes(values.ai))) {
    throw new Error('Use --ai codex ou --ai claude no comando scan.');
  }
  const limit = Number(values.limit ?? 6);
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('--limit deve ser um inteiro de 1 a 20.');
  const root = realpathSync(values.root ?? process.cwd());
  safeDirectory(root);
  const dir = path.join(root, '.codemapa');
  const indexFile = path.join(dir, 'index.json');
  const aiFile = path.join(dir, 'topics.ai.json');
  const configFile = path.join(root, 'codemapa.config.json');

  if (command === 'init') {
    install(root);
    return console.log('Integração pronta em AGENTS.md e CLAUDE.md.');
  }
  if (command !== 'scan') {
    safeDirectory(dir);
    const index = readJSON(indexFile, null);
    if (!index) throw new Error('Gere o índice com codemapa scan.');
    const config = readJSON(configFile, { topics: [] });
    const inferred = readJSON(aiFile, { topics: [] });
    const topics = group(index.files, config, inferred);
    return console.log(command === 'brief' ? brief(topics, query) : JSON.stringify(find(topics, query, limit)));
  }

  safeDirectory(dir, true);
  const config = readJSON(configFile, { topics: [] });
  const index = scan(root, previousIndex(indexFile));
  const inferred = readJSON(aiFile, { topics: [] });
  let topics = group(index.files, config, inferred);
  const html = path.join(dir, 'index.html');
  atomic(html, report(index, topics));
  atomic(indexFile, JSON.stringify(index));
  const { inventoried, analyzed, reused, oversized, unreadable } = index.stats;
  console.log(inventoried + ' arquivos inventariados · ' + analyzed + ' analisados · ' + reused + ' do cache · ' + topics.length + ' tópicos');
  if (oversized || unreadable) console.log(oversized + ' fontes acima de 1 MiB · ' + unreadable + ' erros de acesso');
  console.log(html);
  if (values.ai) {
    const suggestion = annotate(values.ai, group(index.files, config));
    topics = group(index.files, config, suggestion);
    atomic(html, report(index, topics));
    atomic(aiFile, JSON.stringify(suggestion, null, 2) + '\n');
    console.log(suggestion.topics.length + ' tópicos sugeridos por ' + values.ai + '.');
  }
}

try {
  main();
} catch (error) {
  console.error('CodeMapa — ' + error.message);
  process.exitCode = 1;
}
