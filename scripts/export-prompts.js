const fs = require('fs');
const path = require('path');

const registry = require('../services/promptRegistry').listPrompts();
const inline = require('../services/promptInventory').listInlinePrompts();

const normalizeRegistry = registry.map((prompt) => ({
  source: 'registry',
  id: prompt.id,
  version: prompt.version || '',
  status: 'registered',
  category: prompt.category || [],
  description: prompt.description || '',
  usage: '',
  sourceFile: prompt.sourceFile || '',
  sourceLineHint: prompt.sourceLineHint || '',
  inputs: prompt.inputs || [],
  output: prompt.outputSchema || {},
  hrSources: prompt.hrSources || [],
  lastModified: prompt.lastModified || '',
  preview: ''
}));

const normalizeInline = inline.map((prompt) => ({
  source: 'runtime',
  id: prompt.id,
  version: '',
  status: prompt.status || '',
  category: prompt.category || [],
  description: prompt.description || '',
  usage: prompt.usage || '',
  sourceFile: prompt.sourceFile || '',
  sourceLineHint: prompt.sourceLineHint || '',
  inputs: prompt.inputs || [],
  output: prompt.output || '',
  hrSources: [],
  lastModified: '',
  preview: prompt.preview || ''
}));

const allPrompts = [...normalizeRegistry, ...normalizeInline];
const outDir = path.join(process.cwd(), 'exports');

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'prompt-export.json'), JSON.stringify(allPrompts, null, 2), 'utf8');

const headers = [
  'source',
  'id',
  'version',
  'status',
  'category',
  'description',
  'usage',
  'sourceFile',
  'sourceLineHint',
  'inputs',
  'output',
  'hrSources',
  'lastModified',
  'preview'
];

const escapeCsv = (value) => {
  const stringValue = typeof value === 'string' ? value : JSON.stringify(value);
  const safeValue = String(stringValue ?? '');
  if (/[",\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
};

const lines = [headers.join(',')].concat(
  allPrompts.map((row) => headers.map((key) => escapeCsv(row[key] ?? '')).join(','))
);

fs.writeFileSync(path.join(outDir, 'prompt-export.csv'), lines.join('\n'), 'utf8');

console.log(`Wrote ${allPrompts.length} prompts to ${outDir}`);
