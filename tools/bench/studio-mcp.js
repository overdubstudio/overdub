// The bench's studio as an MCP server (stdio), for an agent under test (tools/bench/agent.js starts it). It lists and
// answers as server/mcp.js does, but the studio is tools/bench/studio.js, in this process: no tab, no browser, no sound.
//
//   node tools/bench/studio-mcp.js <start.json> <out dir>
//     <out dir>/calls.jsonl   every tool call: { tool, input, result, ms, asked }
//     <out dir>/final.json    the song, written after every change
import fs from 'node:fs';
import path from 'node:path';
import { openStudio } from './studio.js';
import { toMcpTool, toContent, withNote } from '../../server/mcp.js';

const [, , startFile, outDir] = process.argv;
const final = path.join(outDir, 'final.json');
const save = (song) => { fs.writeFileSync(final + '.tmp', JSON.stringify(song)); fs.renameSync(final + '.tmp', final); };
// stdout is the protocol's: anything a tool logs goes to stderr
console.log = console.info = console.warn = console.error = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');

const studio = await openStudio(JSON.parse(fs.readFileSync(startFile, 'utf8')), { onChange: save });
save(studio.song());

async function handle({ id, method, params = {} }) {
  if (id === undefined || id === null) return;
  const reply = (result) => send({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return reply({ protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'overdub', version: 'bench' } });
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: studio.schemas.map(toMcpTool) });
  if (method === 'tools/call') {
    const t0 = Date.now(), before = studio.asked;
    const result = await studio.run(params.name, params.arguments || {});
    const { image, ...rest } = result && typeof result === 'object' ? result : { result };
    fs.appendFileSync(path.join(outDir, 'calls.jsonl'), JSON.stringify({ tool: params.name, input: params.arguments || {}, result: rest, ms: Date.now() - t0, asked: studio.asked - before }) + '\n');
    return reply({ content: toContent(withNote(params.name, result)), isError: !!(result && result.error) });
  }
  if (method === 'resources/list') return reply({ resources: [] });
  if (method === 'prompts/list') return reply({ prompts: [] });
  send({ jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } });
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) handle(JSON.parse(line)).catch((e) => process.stderr.write(`studio-mcp: ${e.stack}\n`));
  }
});
process.stdin.on('end', () => process.exit(0));
