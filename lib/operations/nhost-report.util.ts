import type {
  dashboard,
  inspectApplication,
} from './nhost-diagnostics.util.js';

function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
/** A self-contained, offline snapshot. Contains no links, executable scripts or credentials. */
export function renderDashboard(
  report: Awaited<ReturnType<typeof dashboard>>,
  app?: ReturnType<typeof inspectApplication>,
) {
  const projects = report
    .map((p) => {
      const rows = p.services
        .map(
          (s) =>
            `<tr><th>${escape(s.service)}</th><td class="${escape(s.state)}">${escape(s.state)}</td><td>${s.ms === undefined ? '—' : s.ms.toFixed(1) + ' ms'}</td></tr>`,
        )
        .join('');
      return `<section><h2>${escape(p.name)}</h2><table><thead><tr><th>Service</th><th>Status</th><th>Latency</th></tr></thead><tbody>${rows}</tbody></table></section>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Nhost project health</title>
<style>body{font:16px system-ui;color:#162739;background:#f3f6f9;max-width:70rem;margin:auto;padding:2rem}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:1rem}section,details{padding:1.2rem;background:white;border-radius:.8rem}table{width:100%;text-align:left;border-collapse:collapse}th,td{padding:.6rem;border-bottom:1px solid #dfe6ee}td:last-child{text-align:right;font-variant-numeric:tabular-nums}.up{color:#006241}.down{color:#ac223b}pre{overflow:auto}details{margin-top:1rem}</style>
<h1>Nhost project health</h1><p>${new Date().toISOString()}</p><main>${projects}</main>${app ? '<details><summary>Nest application</summary><pre>' + escape(JSON.stringify(app, null, 2)) + '</pre></details>' : ''}</html>`;
}
