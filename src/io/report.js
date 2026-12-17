const KELVIN = 273.15;
const APP_VERSION = '1.0.0';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function num(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function hashOf(value) {
  let hash = 0;
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 1e9;
  }
  return hash.toString(36).toUpperCase().padStart(6, '0');
}

export function buildReportDocument(store) {
  const project = store.project;
  const results = store.results;
  const settings = project.settings;
  const meta = project.meta;
  const date = new Date().toLocaleString('fr-FR');
  const identifier = hashOf(JSON.stringify(project));
  const diagnostics = results?.diagnostics;
  const status = diagnostics?.status ?? 'non calculé';

  const pumpRows = (results?.summary?.pumps ?? [])
    .map(
      (pump) => `<tr>
        <td>${escapeHtml(pump.name)}</td>
        <td>${num(pump.volumeFlow, 2)} m³/h</td>
        <td>${num(pump.head, 2)} m</td>
        <td>${num((pump.efficiency ?? 0) * 100, 0)} %</td>
        <td>${num((pump.shaftPower ?? 0) / 1000, 2)} kW</td>
        <td>${num(pump.npsha, 2)} / ${num(pump.npshr, 2)} m</td>
      </tr>`,
    )
    .join('');

  const hydraulicRows = project.links
    .map((link) => {
      const entry = results?.hydraulic?.links?.get(link.id);
      if (!entry) return '';
      return `<tr>
        <td>${escapeHtml(link.name)}</td>
        <td>${link.kind === 'tuyau' ? `DN${link.dn} ${escapeHtml(link.schedule)}` : escapeHtml(link.kind)}</td>
        <td>${num(Math.abs(entry.volumeFlow), 2)}</td>
        <td>${num(Math.abs(entry.massFlow * 3600), 0)}</td>
        <td>${num(entry.velocity, 2)}</td>
        <td>${num(Math.abs(entry.pressureDrop) / 1000, 2)}</td>
        <td>${entry.length ? num(entry.length, 2) : '—'}</td>
      </tr>`;
    })
    .join('');

  const nodeRows = project.nodes
    .map((node) => {
      const entry = results?.hydraulic?.nodes?.get(node.id);
      if (!entry) return '';
      return `<tr>
        <td>${escapeHtml(node.name)}</td>
        <td>${num(entry.pressureGauge / 1e5, 3)}</td>
        <td>${num(entry.totalHead, 2)}</td>
        <td>${num((results.thermal?.nodeTemperatures?.get(node.id) ?? entry.temperature) - KELVIN, 1)}</td>
      </tr>`;
    })
    .join('');

  const pipeRows = (results?.stress?.pipes ?? [])
    .map((pipe) => {
      const sustained = pipe.checks.find((entry) => entry.code === 'DUREE');
      const expansion = pipe.checks.find((entry) => entry.code === 'DILATATION');
      const thickness = pipe.checks.find((entry) => entry.code === 'EPAISSEUR');
      const span = pipe.checks.find((entry) => entry.code === 'PORTEE');
      return `<tr class="${pipe.status === 'fail' ? 'fail' : pipe.status === 'warn' ? 'warn' : ''}">
        <td>${escapeHtml(pipe.name)}</td>
        <td>DN${pipe.dn}</td>
        <td>${num(thickness.value * 1000, 2)} / ${num(thickness.limit * 1000, 2)}</td>
        <td>${num(sustained.value / 1e6, 1)} / ${num(sustained.limit / 1e6, 1)}</td>
        <td>${num(expansion.value / 1e6, 1)} / ${num(expansion.limit / 1e6, 1)}</td>
        <td>${num(span.value, 2)} / ${num(span.limit, 2)}</td>
        <td>${pipe.status === 'fail' ? 'Non conforme' : pipe.status === 'warn' ? 'Réserve' : 'Conforme'}</td>
      </tr>`;
    })
    .join('');

  const diagnosticRows = (diagnostics?.items ?? [])
    .filter((item) => item.severity !== 'ok')
    .map(
      (item) => `<tr class="${item.severity === 'erreur' ? 'fail' : item.severity === 'avertissement' ? 'warn' : ''}">
        <td>${escapeHtml(item.severity)}</td>
        <td>${escapeHtml(item.title)}</td>
        <td>${escapeHtml(item.message)}</td>
        <td>${escapeHtml(item.hint ?? '')}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Note de calcul — ${escapeHtml(meta.name)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { font-family: "Inter", "Segoe UI", system-ui, sans-serif; margin: 0; padding: 28px 36px; color: #0f172a; font-size: 12px; line-height: 1.5; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 14px; margin: 26px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #cbd5e1; text-transform: uppercase; letter-spacing: 0.04em; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: 11px; }
  th, td { border: 1px solid #e2e8f0; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 600; }
  tr.fail td { background: #fee2e2; }
  tr.warn td { background: #fef3c7; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 24px; margin: 14px 0; }
  .meta-grid div span { color: #64748b; display: block; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-weight: 600; font-size: 11px; }
  .badge-ok { background: #dcfce7; color: #166534; }
  .badge-warn { background: #fef3c7; color: #92400e; }
  .badge-fail { background: #fee2e2; color: #991b1b; }
  .kpi { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 10px 0 18px; }
  .kpi div { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; }
  .kpi span { display: block; color: #64748b; font-size: 10px; text-transform: uppercase; }
  .kpi strong { font-size: 15px; }
  ul { margin: 6px 0 12px; padding-left: 18px; }
  li { margin-bottom: 3px; }
  .signature { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; margin-top: 26px; }
  .signature div { border: 1px solid #cbd5e1; border-radius: 8px; height: 90px; padding: 8px; color: #94a3b8; font-size: 10px; }
  footer { margin-top: 26px; border-top: 1px solid #e2e8f0; padding-top: 8px; color: #64748b; font-size: 10px; display: flex; justify-content: space-between; }
  @media print { body { padding: 12mm; } h2 { break-after: avoid; } table { break-inside: auto; } tr { break-inside: avoid; } }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Note de calcul — ${escapeHtml(meta.name)}</h1>
      <p>Simulation hydraulique, thermique et vérification de contraintes ASME B31.3</p>
    </div>
    <div style="text-align:right">
      <span class="badge ${status === 'conforme' ? 'badge-ok' : status === 'réserves' ? 'badge-warn' : 'badge-fail'}">${escapeHtml(status)}</span>
      <p style="margin:6px 0 0;font-size:10px;color:#64748b">Réf. calcul ${identifier}</p>
    </div>
  </div>

  <div class="meta-grid">
    <div><span>Client</span>${escapeHtml(meta.client || '—')}</div>
    <div><span>Site</span>${escapeHtml(meta.site || '—')}</div>
    <div><span>Indice</span>${escapeHtml(meta.revision || '—')}</div>
    <div><span>Ingénieur</span>${escapeHtml(meta.engineer || '—')}</div>
    <div><span>Norme</span>${escapeHtml(meta.standard)}</div>
    <div><span>Date du calcul</span>${escapeHtml(date)}</div>
  </div>

  <h2>1. Synthèse</h2>
  <div class="kpi">
    <div><span>Longueur totale</span><strong>${num(results?.summary?.pipeLength ?? 0, 1)} m</strong></div>
    <div><span>Débit total</span><strong>${num((results?.summary?.totalFlow ?? 0) * 3600, 0)} kg/h</strong></div>
    <div><span>Vitesse maxi</span><strong>${num(results?.summary?.maxVelocity ?? 0, 2)} m/s</strong></div>
    <div><span>Puissance pompes</span><strong>${num((results?.summary?.totalShaftPower ?? 0) / 1000, 2)} kW</strong></div>
    <div><span>Pression mini / maxi</span><strong>${num((results?.summary?.pressureRange?.min ?? 0) / 1e5, 2)} … ${num((results?.summary?.pressureRange?.max ?? 0) / 1e5, 2)} bar</strong></div>
    <div><span>Température</span><strong>${num((results?.summary?.temperatureRange?.min ?? 0) - KELVIN, 1)} … ${num((results?.summary?.temperatureRange?.max ?? 0) - KELVIN, 1)} °C</strong></div>
    <div><span>Déperditions</span><strong>${num((results?.summary?.heatLoss ?? 0) / 1000, 2)} kW</strong></div>
    <div><span>Déplacement maxi</span><strong>${num((results?.summary?.maxDisplacement ?? 0) * 1000, 0)} mm</strong></div>
  </div>

  <h2>2. Données d'entrée</h2>
  <ul>
    <li>Fluide : ${escapeHtml(settings.fluid?.id ?? 'eau')} — masse volumique ${num(results?.fluidDensity ?? 0, 1)} kg/m³ à ${num(settings.fluidTemperature - KELVIN, 1)} °C.</li>
    <li>Température de pose : ${num(settings.installationTemperature - KELVIN, 1)} °C ; température ambiante : ${num(settings.ambientTemperature - KELVIN, 1)} °C.</li>
    <li>Pression de calcul : ${num(settings.designPressure / 1e5, 2)} bar rel. ; température de calcul : ${num(settings.designTemperature - KELVIN, 1)} °C.</li>
    <li>Matériau par défaut : ${escapeHtml(settings.defaultMaterialId)} — gamme ${escapeHtml(settings.defaultSchedule)} ; tolérance de laminage 12,5 %.</li>
    <li>Supportage automatique : ${settings.autoSupportSpacing ? 'activé (patins à l’espacement recommandé)' : 'désactivé'}.</li>
  </ul>

  <h2>3. Points de fonctionnement</h2>
  <table>
    <thead><tr><th>Pompe</th><th>Débit</th><th>Hauteur</th><th>Rendement</th><th>Puissance à l’arbre</th><th>NPSHa / NPSHr</th></tr></thead>
    <tbody>${pumpRows || '<tr><td colspan="6">Aucune pompe.</td></tr>'}</tbody>
  </table>

  <h2>4. Résultats hydrauliques</h2>
  <table>
    <thead><tr><th>Élément</th><th>Type / DN</th><th>Débit m³/h</th><th>Débit kg/h</th><th>Vitesse m/s</th><th>ΔP kPa</th><th>Longueur m</th></tr></thead>
    <tbody>${hydraulicRows || '<tr><td colspan="7">Aucun résultat.</td></tr>'}</tbody>
  </table>

  <h2>5. Pressions et températures aux points</h2>
  <table>
    <thead><tr><th>Point</th><th>Pression bar rel.</th><th>Hauteur piézométrique m</th><th>Température °C</th></tr></thead>
    <tbody>${nodeRows || '<tr><td colspan="4">Aucun résultat.</td></tr>'}</tbody>
  </table>

  <h2>6. Vérification de contraintes ASME B31.3</h2>
  <table>
    <thead><tr><th>Tuyau</th><th>DN</th><th>Épaisseur (mm) calc./dispo</th><th>SL / Sh (MPa)</th><th>SE / SA (MPa)</th><th>Portée (m) réelle/limite</th><th>Statut</th></tr></thead>
    <tbody>${pipeRows || '<tr><td colspan="7">Aucune vérification.</td></tr>'}</tbody>
  </table>
  <p style="font-size:10px;color:#64748b">SL = contrainte longitudinale durable (équation 23a), Sh = contrainte admissible à la température de service. SE = amplitude de contrainte de dilatation (équation 23b), SA = 1,25 Sc + 0,25 Sh.</p>

  <h2>7. Diagnostic</h2>
  <table>
    <thead><tr><th>Gravité</th><th>Objet</th><th>Message</th><th>Recommandation</th></tr></thead>
    <tbody>${diagnosticRows || '<tr><td colspan="4">Aucun écart.</td></tr>'}</tbody>
  </table>

  <h2>8. Attestation</h2>
  <p>
    Le calcul a été réalisé avec AutoPIPE Web ${APP_VERSION}. Les hypothèses, méthodes et limites sont décrites dans la note de calcul intégrée.
    Le présent document atteste que, sur la base des données saisies, l’installation satisfait aux vérifications listées ci-dessus.
    Toute modification des données d’entrée (débits, températures, tracés, supportage) invalide cette attestation et nécessite un nouveau calcul.
  </p>
  <div class="signature">
    <div>Visa du bureau d’études — nom, date, signature</div>
    <div>Visa de l’exploitant — nom, date, signature</div>
  </div>

  <footer>
    <span>AutoPIPE Web ${APP_VERSION} — calculs indicatifs conformes aux méthodes ASME B31.3 simplifiées</span>
    <span>Réf. ${identifier} — ${escapeHtml(date)}</span>
  </footer>
</body>
</html>`;
}

export function openReport(store) {
  const html = buildReportDocument(store);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (!win) {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'note-de-calcul.html';
    anchor.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
