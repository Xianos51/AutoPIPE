import { SCHEMA_VERSION } from '../model/network.js';

export function serializeProject(project) {
  return JSON.stringify({ ...project, schemaVersion: SCHEMA_VERSION }, null, 2);
}

export function downloadFile(filename, content, mime = 'application/json') {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slugify(value) {
  return String(value ?? 'installation')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase() || 'installation';
}

export function exportProjectFile(project) {
  downloadFile(`${slugify(project.meta?.name)}.autopipe.json`, serializeProject(project), 'application/json');
}

export function readProjectFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (error) {
        reject(new Error('Le fichier n’est pas un projet JSON valide.'));
      }
    };
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.readAsText(file);
  });
}

export function exportCsv(store) {
  const results = store.results;
  const project = store.project;
  const lines = [];
  const separator = ';';
  const csvEscape = (value) => {
    const text = String(value ?? '').replace(/\./g, ',');
    return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const decimal = (value, digits = 3) => (value === null || value === undefined || Number.isNaN(value) ? '' : Number(value).toFixed(digits)).replace('.', ',');

  lines.push(['Type', 'Nom', 'DN', 'Débit m3/h', 'Vitesse m/s', 'Perte de charge kPa', 'Longueur m', 'Température °C'].join(separator));
  for (const link of project.links) {
    const entry = results?.hydraulic?.links?.get(link.id);
    lines.push(
      [
        link.kind,
        link.name,
        link.kind === 'tuyau' ? `DN${link.dn}` : '',
        entry ? decimal(Math.abs(entry.volumeFlow), 3) : '',
        entry ? decimal(entry.velocity, 3) : '',
        entry ? decimal(Math.abs(entry.pressureDrop) / 1000, 3) : '',
        entry?.length ? decimal(entry.length, 2) : '',
        entry ? decimal(entry.temperature - 273.15, 1) : '',
      ]
        .map(csvEscape)
        .join(separator),
    );
  }

  if (results?.stress?.pipes) {
    lines.push('');
    lines.push(['Vérifications ASME B31.3'].join(separator));
    lines.push(['Tuyau', 'DN', 'SL/Sh', 'SE/SA', 'Épaisseur', 'Portée m', 'Statut'].join(separator));
    for (const pipe of results.stress.pipes) {
      const sustained = pipe.checks.find((entry) => entry.code === 'DUREE');
      const expansion = pipe.checks.find((entry) => entry.code === 'DILATATION');
      const thickness = pipe.checks.find((entry) => entry.code === 'EPAISSEUR');
      const span = pipe.checks.find((entry) => entry.code === 'PORTEE');
      lines.push(
        [pipe.name, `DN${pipe.dn}`, decimal(sustained.ratio, 3), decimal(expansion.ratio, 3), decimal(thickness.ratio, 3), decimal(span.value, 2), pipe.status]
          .map(csvEscape)
          .join(separator),
      );
    }
  }

  if (results?.diagnostics?.items) {
    lines.push('');
    lines.push(['Diagnostic'].join(separator));
    lines.push(['Gravité', 'Code', 'Titre', 'Message'].join(separator));
    for (const entry of results.diagnostics.items) {
      lines.push([entry.severity, entry.code, entry.title, entry.message].map(csvEscape).join(separator));
    }
  }

  downloadFile(`${slugify(project.meta?.name)}.csv`, `\ufeff${lines.join('\n')}`, 'text/csv');
}
