// Log what happens to a lead.
//   node track.mjs add <slug> <type> ["note"]     types: sent followup reply positive negative opt_out bounce call pilot won lost note
//   node track.mjs list [slug]                    show events
// Then run: node report.mjs   (rebuilds outreach/dashboard.html)
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from './csv.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../outreach');
const EV = join(root, 'events.csv'), LEADS = join(root, 'leads.csv');
const TYPES = ['sent', 'followup', 'reply', 'positive', 'negative', 'opt_out', 'bounce', 'call', 'pilot', 'won', 'lost', 'note'];
const STATUS = { sent: 'sent', followup: 'sent', reply: 'replied', positive: 'replied', negative: 'no', opt_out: 'opted_out', bounce: 'bounced', call: 'call', pilot: 'pilot', won: 'client', lost: 'lost' };
const [cmd, slug, type, ...note] = process.argv.slice(2);
if (!existsSync(EV)) writeFileSync(EV, 'date,slug,type,note\n');
const q = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;

if (cmd === 'add') {
  if (!TYPES.includes(type)) { console.error('type must be one of: ' + TYPES.join(' ')); process.exit(1); }
  const { head, rows } = parse(readFileSync(LEADS, 'utf8'));
  const lead = rows.find(r => r.slug === slug);
  if (!lead) { console.error('no lead with slug ' + slug); process.exit(1); }
  const date = new Date().toISOString().slice(0, 10);
  appendFileSync(EV, [date, slug, type, q(note.join(' '))].join(',') + '\n');
  if (STATUS[type]) lead.status = STATUS[type];
  if (type === 'sent') lead.sent_date ||= date;
  if (type === 'followup') lead.followups = String((+lead.followups || 0) + 1);
  writeFileSync(LEADS, stringify(head, rows));
  console.log(`${slug}: ${type} logged`);
} else if (cmd === 'list') {
  const { rows } = parse(readFileSync(EV, 'utf8'));
  for (const r of rows.filter(r => !slug || r.slug === slug)) console.log(`${r.date}  ${r.slug}  ${r.type}  ${r.note}`);
} else console.log('usage: node track.mjs add <slug> <type> ["note"] | list [slug]');
