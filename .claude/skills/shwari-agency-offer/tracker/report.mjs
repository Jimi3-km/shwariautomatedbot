// node report.mjs  ->  outreach/dashboard.html (open it in a browser; data stays on this machine)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from './csv.mjs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../../outreach');
const leads = parse(readFileSync(join(root, 'leads.csv'), 'utf8')).rows.filter(r => r.slug && !r.slug.startsWith('_'));
const events = existsSync(join(root, 'events.csv')) ? parse(readFileSync(join(root, 'events.csv'), 'utf8')).rows : [];
const has = (slug, ...t) => events.some(e => e.slug === slug && t.includes(e.type));
const built = s => existsSync(join(root, s, 'ad.mp4'));
const data = leads.map(l => ({
  business: l.business, slug: l.slug, country: l.country || '', city: l.city, email: l.email, status: l.status, sent_date: l.sent_date,
  ad: built(l.slug), drafted: ['drafted', 'sent'].includes(l.status) || has(l.slug, 'sent'),
  sent: has(l.slug, 'sent'), followups: events.filter(e => e.slug === l.slug && e.type === 'followup').length,
  replied: has(l.slug, 'reply', 'positive', 'negative'), positive: has(l.slug, 'positive'), negative: has(l.slug, 'negative', 'opt_out'),
  bounced: has(l.slug, 'bounce'), call: has(l.slug, 'call', 'pilot', 'won'), won: has(l.slug, 'won'),
}));
const out = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shwari outreach</title>
<style>
:root{--bg:#f6f5f1;--card:#fff;--ink:#14151f;--mute:#5b6072;--line:#e3e2dc;--acc:#4b3bdb;--ok:#14804a;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#0e0f1a;--card:#171829;--ink:#ecedf6;--mute:#a1a6bd;--line:#2a2c42;--acc:#9b8cff;--ok:#4cc38a;--bad:#ff7b72}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif;padding:20px 16px 60px}
main{max-width:1000px;margin:auto}h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px}.sub{color:var(--mute);margin:0 0 18px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.k{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px}.k b{display:block;font-size:28px;line-height:1.1}.k span{color:var(--mute);font-size:13px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px}
.bar{display:grid;grid-template-columns:120px 1fr 44px;gap:10px;align-items:center;margin:6px 0}.bar i{display:block;height:14px;border-radius:7px;background:var(--acc);min-width:2px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--mute);font-weight:600;font-size:12px}
.t{display:inline-block;border-radius:20px;padding:1px 9px;font-size:12px;border:1px solid var(--line)}.pos{color:var(--ok)}.neg{color:var(--bad)}
.tbl{overflow-x:auto}select{font:inherit;padding:4px 8px;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:8px}
</style></head><body><main>
<h1>Shwari outreach</h1><p class="sub">Updated <span id="d"></span>. Private: lives on this computer only. <label>Market <select id="m"><option value="">All</option></select></label></p>
<div class="kpis" id="kpis"></div>
<h2>Funnel</h2><div class="card" id="funnel"></div>
<h2>Leads</h2><div class="card tbl"><table><thead><tr><th>Business</th><th>Market</th><th>Status</th><th>Ad</th><th>Sent</th><th>Replied</th><th>Latest</th></tr></thead><tbody id="rows"></tbody></table></div>
<h2>Feedback and activity</h2><div class="card tbl"><table><thead><tr><th>Date</th><th>Lead</th><th>Event</th><th>Note</th></tr></thead><tbody id="ev"></tbody></table></div>
</main><script>
const L=${JSON.stringify(data).replace(/</g, '\\u003c')},E=${JSON.stringify(events).replace(/</g, '\\u003c')};
const $=id=>document.getElementById(id),name=Object.fromEntries(L.map(l=>[l.slug,l.business]));
$('d').textContent=new Date(${Date.now()}).toLocaleString();
[...new Set(L.map(l=>l.country).filter(Boolean))].forEach(c=>$('m').add(new Option(c,c)));
const lbl={sent:'Sent',followup:'Follow-up',reply:'Replied',positive:'Interested',negative:'Not interested',opt_out:'Opted out',bounce:'Bounced',call:'Call',pilot:'Pilot',won:'Client',lost:'Lost',note:'Note'};
function draw(){const m=$('m').value,l=L.filter(x=>!m||x.country===m),n=f=>l.filter(f).length,sent=n(x=>x.sent);
const steps=[['Leads found',l.length],['Ad built',n(x=>x.ad)],['Email drafted',n(x=>x.drafted)],['Email sent',sent],['Replied',n(x=>x.replied)],['Interested',n(x=>x.positive)],['Call or pilot',n(x=>x.call)],['Clients',n(x=>x.won)]];
$('kpis').innerHTML=[['Leads',l.length],['Emails sent',sent],['Follow-ups',l.reduce((a,x)=>a+x.followups,0)],['Replies',n(x=>x.replied)],['Reply rate',sent?Math.round(100*n(x=>x.replied)/sent)+'%':'–'],['Bounced',n(x=>x.bounced)],['Clients',n(x=>x.won)]].map(([a,b])=>'<div class="k"><b>'+b+'</b><span>'+a+'</span></div>').join('');
const top=Math.max(1,steps[0][1]);$('funnel').innerHTML=steps.map(([a,b])=>'<div class="bar"><span>'+a+'</span><i style="width:'+(100*b/top)+'%"></i><b>'+b+'</b></div>').join('');
const last=s=>E.filter(e=>e.slug===s).pop();
$('rows').innerHTML=l.map(x=>{const e=last(x.slug);return '<tr><td><b>'+x.business+'</b><br><small>'+(x.city||'')+(x.email?' · '+x.email:'')+'</small></td><td>'+x.country+'</td><td><span class="t">'+x.status+'</span></td><td>'+(x.ad?'✓':'')+'</td><td>'+(x.sent_date||'')+'</td><td class="'+(x.positive?'pos':x.negative?'neg':'')+'">'+(x.replied?(x.positive?'Interested':x.negative?'No':'Yes'):'')+'</td><td>'+(e?lbl[e.type]+' '+e.date:'')+'</td></tr>'}).join('')||'<tr><td colspan=7>No leads yet.</td></tr>';
const slugs=new Set(l.map(x=>x.slug));
$('ev').innerHTML=E.filter(e=>slugs.has(e.slug)).reverse().map(e=>'<tr><td>'+e.date+'</td><td>'+(name[e.slug]||e.slug)+'</td><td><span class="t '+(['positive','won','pilot'].includes(e.type)?'pos':['negative','opt_out','bounce','lost'].includes(e.type)?'neg':'')+'">'+lbl[e.type]+'</span></td><td>'+e.note.replace(/</g,'&lt;')+'</td></tr>').join('')||'<tr><td colspan=4>Nothing logged yet.</td></tr>';}
$('m').onchange=draw;draw();
</script></body></html>`;
writeFileSync(join(root, 'dashboard.html'), out);
console.log('wrote outreach/dashboard.html: ' + data.length + ' leads, ' + events.length + ' events');
