import { readFileSync } from 'node:fs';

const template = readFileSync(new URL('report.html', import.meta.url), 'utf8');
const client = readFileSync(new URL('viewer.js', import.meta.url), 'utf8');

export function report(index, topics) {
  const data = {
    project: index.project,
    stats: index.stats,
    topics: topics.map(topic => ({
      ...topic,
      links: [...topic.links].sort((a, b) => b[1] - a[1]),
      files: topic.files.map(({ path, symbols, imports, inheritance }) => ({
        path, symbols: symbols.map(({ name, kind, line }) => ({ name, kind, line })), imports, inheritance,
      })),
    })),
  };
  const safe = JSON.stringify(data).replaceAll('<', '\\u003c');
  return template.replace('/* APP */', () => client).replace('/* DATA */', () => safe);
}
