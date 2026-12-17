const SEVERITY_META = {
  erreur: { label: 'Erreur', icon: '⛔', className: 'severity-error' },
  avertissement: { label: 'Avertissement', icon: '⚠️', className: 'severity-warning' },
  info: { label: 'Information', icon: 'ℹ️', className: 'severity-info' },
  ok: { label: 'Conforme', icon: '✅', className: 'severity-ok' },
};

const KELVIN = 273.15;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function renderStatusBadge(store) {
  if (store.calculating) return '<span class="badge badge-neutral">Calcul…</span>';
  const results = store.results;
  if (!results) return '<span class="badge badge-neutral">Non calculé</span>';
  const status = results.diagnostics.status;
  const className = status === 'non-conforme' ? 'badge-error' : status === 'réserves' ? 'badge-warning' : 'badge-success';
  return `<span class="badge ${className}">${escapeHtml(status)}</span>`;
}

export function renderDiagnostics(store) {
  const results = store.results;
  if (!results) {
    return `<div class="empty-state">
      <h3>Aucun calcul lancé</h3>
      <p>Complétez le schéma puis lancez le calcul pour obtenir le diagnostic, les résultats et la note de calcul.</p>
      <button class="primary-button" data-action="calculate">Calculer l’installation</button>
    </div>`;
  }
  const { items, counts } = results.diagnostics;
  if (items.length === 0) return '<p class="empty">Aucun point de contrôle.</p>';

  const summary = `<div class="diagnostic-summary">
    <span class="summary-chip severity-error">${counts.erreur} erreur(s)</span>
    <span class="summary-chip severity-warning">${counts.avertissement} avertissement(s)</span>
    <span class="summary-chip severity-info">${counts.info} information(s)</span>
    <span class="summary-chip severity-ok">${counts.ok} conforme(s)</span>
  </div>`;

  const groups = ['erreur', 'avertissement', 'info', 'ok']
    .map((severity) => {
      const entries = items.filter((entry) => entry.severity === severity);
      if (entries.length === 0) return '';
      return `<section class="diagnostic-group">
        <h4>${SEVERITY_META[severity].label}s</h4>
        ${entries
          .map(
            (entry) => `<article class="diagnostic-item ${SEVERITY_META[severity].className}" ${
              entry.target?.id ? `data-select="${entry.target.type}:${entry.target.id}"` : ''
            }>
              <header>
                <span class="diagnostic-icon">${SEVERITY_META[severity].icon}</span>
                <strong>${escapeHtml(entry.title)}</strong>
                <code>${escapeHtml(entry.code)}</code>
              </header>
              <p>${escapeHtml(entry.message)}</p>
              ${entry.hint ? `<p class="hint">→ ${escapeHtml(entry.hint)}</p>` : ''}
              ${entry.reference ? `<p class="reference">Réf. : ${escapeHtml(entry.reference)}</p>` : ''}
            </article>`,
          )
          .join('')}
      </section>`;
    })
    .join('');

  return summary + groups;
}

export function renderResults(store) {
  const results = store.results;
  if (!results) return '<p class="empty">Lancez un calcul pour afficher les résultats.</p>';
  const { hydraulic, thermal, stress, summary } = results;
  const nodes = store.project.nodes;
  const links = store.project.links;

  const hydraulicBlock = hydraulic?.converged
    ? `<section class="result-block">
        <h4>Hydraulique — ${hydraulic.iterations} itérations</h4>
        <table class="data-table">
          <thead><tr><th>Élément</th><th>Débit</th><th>Vitesse</th><th>ΔP</th><th>Re</th><th>λ</th><th>Longueur</th></tr></thead>
          <tbody>
            ${links
              .map((link) => {
                const entry = hydraulic.links.get(link.id);
                if (!entry) return '';
                return `<tr data-select="link:${link.id}" class="${store.selection?.id === link.id ? 'selected' : ''}">
                  <td>${escapeHtml(link.name)}</td>
                  <td>${formatNumber(Math.abs(entry.volumeFlow), 2)} m³/h</td>
                  <td>${formatNumber(entry.velocity, 2)} m/s</td>
                  <td>${formatNumber(Math.abs(entry.pressureDrop) / 1000, 2)} kPa</td>
                  <td>${Math.round(entry.reynolds).toLocaleString('fr-FR')}</td>
                  <td>${entry.frictionFactor ? formatNumber(entry.frictionFactor, 4) : '—'}</td>
                  <td>${entry.length ? formatNumber(entry.length, 1) + ' m' : '—'}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
        <h4>Points</h4>
        <table class="data-table">
          <thead><tr><th>Point</th><th>Pression</th><th>Hauteur</th><th>Température</th></tr></thead>
          <tbody>
            ${nodes
              .map((node) => {
                const entry = hydraulic.nodes.get(node.id);
                if (!entry) return '';
                return `<tr data-select="node:${node.id}" class="${store.selection?.id === node.id ? 'selected' : ''}">
                  <td>${escapeHtml(node.name)}</td>
                  <td>${formatNumber(entry.pressureGauge / 1e5, 3)} bar</td>
                  <td>${formatNumber(entry.totalHead, 2)} m</td>
                  <td>${formatNumber((thermal?.nodeTemperatures.get(node.id) ?? entry.temperature) - KELVIN, 1)} °C</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>`
    : `<section class="result-block"><h4>Hydraulique</h4><p class="empty">${escapeHtml(hydraulic?.error ?? 'Non calculé')}</p></section>`;

  const pumpBlock =
    summary.pumps.length > 0
      ? `<section class="result-block">
          <h4>Points de fonctionnement</h4>
          <table class="data-table">
            <thead><tr><th>Pompe</th><th>Débit</th><th>Hauteur</th><th>Rendement</th><th>Puissance</th><th>NPSHa / NPSHr</th></tr></thead>
            <tbody>
              ${summary.pumps
                .map(
                  (pump) => `<tr>
                    <td>${escapeHtml(pump.name)}</td>
                    <td>${formatNumber(pump.volumeFlow, 2)} m³/h</td>
                    <td>${formatNumber(pump.head, 2)} m</td>
                    <td>${formatNumber((pump.efficiency ?? 0) * 100, 0)} %</td>
                    <td>${formatNumber((pump.shaftPower ?? 0) / 1000, 2)} kW</td>
                    <td>${formatNumber(pump.npsha, 2)} / ${formatNumber(pump.npshr, 2)} m</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </section>`
      : '';

  const stressBlock = stress?.pipes?.length
    ? `<section class="result-block">
        <h4>Vérifications ASME B31.3</h4>
        <table class="data-table">
          <thead><tr><th>Tuyau</th><th>DN</th><th>Durée SL/Sh</th><th>Dilatation SE/SA</th><th>Épaisseur</th><th>Statut</th></tr></thead>
          <tbody>
            ${stress.pipes
              .map((pipe) => {
                const sustained = pipe.checks.find((entry) => entry.code === 'DUREE');
                const expansion = pipe.checks.find((entry) => entry.code === 'DILATATION');
                const thickness = pipe.checks.find((entry) => entry.code === 'EPAISSEUR');
                return `<tr data-select="link:${pipe.linkId}" class="${pipe.status === 'fail' ? 'row-error' : pipe.status === 'warn' ? 'row-warning' : ''}">
                  <td>${escapeHtml(pipe.name)}</td>
                  <td>DN${pipe.dn}</td>
                  <td>${formatNumber(sustained.ratio * 100, 0)} %</td>
                  <td>${formatNumber(expansion.ratio * 100, 0)} %</td>
                  <td>${formatNumber(thickness.ratio * 100, 0)} %</td>
                  <td><span class="status-dot ${pipe.status}"></span>${pipe.status === 'fail' ? 'Non conforme' : pipe.status === 'warn' ? 'Réserve' : 'Conforme'}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
        <p class="muted small">Déplacement thermique maximal : ${formatNumber((summary.maxDisplacement ?? 0) * 1000, 0)} mm — Contrainte admissible Sh et SA calculées selon la température de service du tronçon.</p>
      </section>`
    : '';

  const thermalBlock = thermal?.converged
    ? `<section class="result-block">
        <h4>Bilan thermique</h4>
        <dl class="result-list">
          <div><dt>Déperditions totales</dt><dd>${formatNumber(thermal.totalHeatLoss / 1000, 2)} kW</dd></div>
          <div><dt>Apports totaux</dt><dd>${formatNumber(thermal.totalHeatGain / 1000, 2)} kW</dd></div>
          <div><dt>Plage de température</dt><dd>${formatNumber((summary.temperatureRange?.min ?? 0) - KELVIN, 1)} … ${formatNumber((summary.temperatureRange?.max ?? 0) - KELVIN, 1)} °C</dd></div>
        </dl>
      </section>`
    : '';

  const generatorsBlock =
    summary.generators?.length > 0
      ? `<section class="result-block">
          <h4>Générateurs de chaleur</h4>
          <table class="data-table">
            <thead><tr><th>Générateur</th><th>Type</th><th>Puissance utile</th><th>Rendement / COP</th><th>Puissance absorbée</th></tr></thead>
            <tbody>
              ${summary.generators
                .map(
                  (generator) => `<tr data-select="link:${generator.id}">
                    <td>${escapeHtml(generator.name)}</td>
                    <td>${escapeHtml(generator.variant)}</td>
                    <td>${formatNumber(generator.duty / 1000, 2)} kW</td>
                    <td>${formatNumber(generator.efficiency, 2)}</td>
                    <td>${formatNumber(generator.energyPower / 1000, 2)} kW <span class="muted">(${escapeHtml(generator.energyLabel.toLowerCase())})</span></td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
          <p class="muted small">Puissance utile = chaleur transmise au fluide. Puissance absorbée = puissance utile / rendement (ou COP pour une PAC).</p>
        </section>`
      : '';

  return hydraulicBlock + pumpBlock + generatorsBlock + stressBlock + thermalBlock;
}

export function renderCalculationNote(store) {
  const results = store.results;
  const project = store.project;
  if (!results) return '<p class="empty">Lancez un calcul pour générer la note de calcul.</p>';
  const settings = project.settings;
  const hydraulic = results.hydraulic;
  const stress = results.stress;
  const selectedLinkId = store.selection?.type === 'link' ? store.selection.id : null;
  const pipes = stress?.pipes ?? [];
  const pipe = pipes.find((entry) => entry.linkId === selectedLinkId) ?? pipes[0];

  const sections = [
    `<section class="note-block">
      <h4>1. Hypothèses générales</h4>
      <ul class="note-list">
        <li>Norme de référence : <strong>${escapeHtml(project.meta.standard)}</strong>.</li>
        <li>Fluide : ${escapeHtml(settings.fluid?.id === 'personnalise' ? 'fluide personnalisé' : settings.fluid?.id ?? 'eau')}, température de service ${formatNumber(settings.fluidTemperature - KELVIN, 1)} °C, température de pose ${formatNumber(settings.installationTemperature - KELVIN, 1)} °C.</li>
        <li>Pression de calcul ${formatNumber(settings.designPressure / 1e5, 2)} bar rel., pression atmosphérique ${formatNumber(settings.atmosphericPressure / 1000, 1)} kPa.</li>
        <li>Écoulement permanent, fluide incompressible, pertes de charge réparties (Darcy-Weisbach, facteur de Churchill) et singulières (ΣK).</li>
        <li>Analyse de flexibilité par éléments finis de poutre 3D (6 degrés de liberté par nœud), cas poids, dilatation thermique et pression.</li>
        <li>Épaisseur minimale calculée selon ASME B31.3 §304.1.2 avec tolérance de laminage 12,5 % et surépaisseur de corrosion.</li>
      </ul>
    </section>`,
  ];

  if (hydraulic?.converged) {
    const pump = [...hydraulic.links.values()].find((entry) => entry.pumpMode);
    sections.push(`<section class="note-block">
      <h4>2. Bilan hydraulique</h4>
      <ul class="note-list">
        <li>Convergence en ${hydraulic.iterations} itérations (résidu ${(hydraulic.residual ?? 0).toExponential(2)} kg/s).</li>
        <li>Débit total circulé : ${formatNumber((results.summary.totalFlow ?? 0) * 3600, 0)} kg/h.</li>
        <li>Vitesse maximale : ${formatNumber(results.summary.maxVelocity, 2)} m/s.</li>
        ${pump ? `<li>Point de fonctionnement : ${formatNumber(pump.volumeFlow, 2)} m³/h à ${formatNumber(pump.pumpHead, 2)} m, rendement ${formatNumber((pump.pumpEfficiency ?? 0) * 100, 0)} %, puissance absorbée ${formatNumber((pump.shaftPower ?? 0) / 1000, 2)} kW.</li>` : ''}
        <li>Plage de pression : ${formatNumber((results.summary.pressureRange?.min ?? 0) / 1e5, 3)} … ${formatNumber((results.summary.pressureRange?.max ?? 0) / 1e5, 3)} bar rel.</li>
      </ul>
    </section>`);
  }

  if (pipe) {
    const values = pipe.values;
    sections.push(`<section class="note-block">
      <h4>3. Vérification de contraintes — ${escapeHtml(pipe.name)} (DN${pipe.dn})</h4>
      <ul class="note-list">
        <li>Matériau : ${escapeHtml(pipe.material)} — S<sub>h</sub> = ${formatNumber(values.allowableSh / 1e6, 1)} MPa, S<sub>A</sub> = ${formatNumber(values.allowableSa / 1e6, 1)} MPa.</li>
        <li>Facteur d’intensification i = ${formatNumber(pipe.sif, 2)} (${escapeHtml(pipe.sifType)}), module Z = ${formatNumber(values.sectionModulus * 1e6, 0)} cm³.</li>
        <li>Épaisseur requise t<sub>m</sub> = ${formatNumber(values.requiredThickness * 1000, 2)} mm ; disponible = ${formatNumber(values.availableThickness * 1000, 2)} mm.</li>
        <li>Moment durable M<sub>A</sub> = ${formatNumber(values.momentSustained, 1)} N·m (poids ${formatNumber(values.momentWeight, 1)} + pression ${formatNumber((values.momentSustained - values.momentWeight), 1)}).</li>
        <li>Contrainte durable S<sub>L</sub> = ${formatNumber(values.sustainedStress / 1e6, 2)} MPa ≤ S<sub>h</sub> = ${formatNumber(values.allowableSh / 1e6, 1)} MPa.</li>
        <li>Moment thermique M<sub>C</sub> = ${formatNumber(values.momentThermal, 1)} N·m, torsion ${formatNumber(values.torsionThermal, 1)} N·m.</li>
        <li>Contrainte de dilatation S<sub>E</sub> = ${formatNumber(values.expansionStress / 1e6, 2)} MPa ≤ S<sub>A</sub> = ${formatNumber(values.allowableSa / 1e6, 1)} MPa.</li>
        <li>Dilatation libre du tronçon : α·L·ΔT = ${formatNumber(values.thermalMovement * 1000, 1)} mm.</li>
      </ul>
    </section>`);
  }

  const tableRows = pipes
    .map((entry) => {
      const sustained = entry.checks.find((check) => check.code === 'DUREE');
      const expansion = entry.checks.find((check) => check.code === 'DILATATION');
      const thickness = entry.checks.find((check) => check.code === 'EPAISSEUR');
      const span = entry.checks.find((check) => check.code === 'PORTEE');
      return `<tr>
        <td>${escapeHtml(entry.name)}</td>
        <td>DN${entry.dn}</td>
        <td>${formatNumber(thickness.value * 1000, 2)} / ${formatNumber(thickness.limit * 1000, 2)}</td>
        <td>${formatNumber(sustained.value / 1e6, 1)} / ${formatNumber(sustained.limit / 1e6, 1)}</td>
        <td>${formatNumber(expansion.value / 1e6, 1)} / ${formatNumber(expansion.limit / 1e6, 1)}</td>
        <td>${formatNumber(span.value, 2)} / ${formatNumber(span.limit, 2)}</td>
      </tr>`;
    })
    .join('');

  sections.push(`<section class="note-block">
    <h4>4. Tableau récapitulatif</h4>
    <table class="data-table">
      <thead><tr><th>Tuyau</th><th>DN</th><th>t (mm) calc./dispo</th><th>SL/Sh (MPa)</th><th>SE/SA (MPa)</th><th>Portée (m)</th></tr></thead>
      <tbody>${tableRows || '<tr><td colspan="6">Aucun tuyau.</td></tr>'}</tbody>
    </table>
  </section>`);

  sections.push(`<section class="note-block">
    <h4>5. Limites de la méthode</h4>
    <ul class="note-list">
      <li>Les coudes sont représentés par des nœuds simples : le facteur de flexibilité k n’est pas appliqué, ce qui rend le calcul légèrement conservatif sur les moments.</li>
      <li>Les charges occasionnelles (sismique, vent, coup de bélier) ne sont pas traitées.</li>
      <li>Le supportage doit être déclaré conformément au projet : ancrages, guides, patins, ressorts.</li>
      <li>Cette note ne se substitue pas à une analyse de flexibilité complète pour les lignes critiques (vapeur, grand diamètre, températures élevées).</li>
    </ul>
  </section>`);

  return sections.join('');
}

export function renderEmptyCanvasHint(store) {
  if (store.project.nodes.length > 0) return '';
  return `<div class="canvas-hint">
    <h3>Schéma vide</h3>
    <p>Choisissez un outil dans la palette, puis cliquez-glissez sur le plan pour tracer votre schéma de principe.</p>
    <div class="button-row">
      <button class="primary-button" data-action="loadDemo">Charger la démonstration</button>
      <button class="ghost-button" data-action="importPdf">Importer un PDF</button>
    </div>
  </div>`;
}

const HELP_SYMBOLS = [
  { icon: '━', label: 'Tuyau', text: 'Canalisation. Épaisseur du trait proportionnelle au DN. Couleur : circuit départ (rouge) ou retour (bleu), réglable dans l’inspecteur.' },
  { icon: 'Ⓟ', label: 'Pompe', text: 'Circulateur centrifuge. Défini par sa courbe H(Q) : hauteur à débit nul H₀ et débit à hauteur nulle Q₀, rendement et NPSH requis.' },
  { icon: '♨', label: 'Générateur', text: 'Chaudière gaz, fioul, bois, électrique ou pompe à chaleur. La puissance utile chauffe le fluide ; la puissance absorbée (combustible ou électrique) se déduit du rendement ou du COP.' },
  { icon: '▤', label: 'Émetteur', text: 'Radiateur, plancher chauffant, ventilo-convecteur ou batterie. Le type applique des valeurs types (débit, ΔP, puissance) modifiables.' },
  { icon: '≋', label: 'Échangeur', text: 'Échangeur ou batterie froide : transmet une puissance positive ou négative au fluide, avec débit et ΔP nominaux.' },
  { icon: '⧖', label: 'Vanne', text: 'Organe de réglage défini par son Kv (débit en m³/h sous 1 bar de ΔP) et son ouverture. Caractéristique linéaire ou égal pourcentage.' },
  { icon: '▷', label: 'Clapet', text: 'Clapet anti-retour : ne laisse passer le fluide que dans le sens direct.' },
  { icon: '◇', label: 'Filtre', text: 'Filtre / crépine : perte de charge singulière (coefficient K).' },
  { icon: '◁', label: 'Réduction', text: 'Changement de diamètre : perte de charge calculée sur le rapport de sections.' },
  { icon: '〰', label: 'Compensateur', text: 'Compensateur de dilatation : perte de charge singulière, à prévoir sur les lignes avec forte dilatation.' },
  { icon: 'Ⓘ', label: 'Instrument', text: 'Instrument de mesure (manomètre, débitmètre…) : perte de charge singulière.' },
  { icon: '▭', label: 'Bâche', text: 'Réservoir ouvert : impose la pression par le niveau d’eau et la pression de surface.' },
  { icon: '◎', label: 'Source', text: 'Raccordement à un réseau : pression ou débit imposé.' },
  { icon: '↦', label: 'Rejet', text: 'Rejet atmosphérique : écoulement libre à la pression atmosphérique.' },
];

export function renderHelp() {
  return `
    <section class="note-block">
      <h4>Construire le schéma</h4>
      <ul class="note-list">
        <li><strong>Poser un équipement</strong> : choisissez-le dans la palette puis cliquez sur le plan. Il est posé <strong>librement</strong>, avec deux ports (petits cercles) à raccorder.</li>
        <li><strong>Insérer sur un tuyau</strong> : avec l’outil équipement actif, cliquez <strong>sur un tuyau existant</strong> : il est coupé en deux et l’équipement s’insère dans le tronçon.</li>
        <li><strong>Tracer un tuyau</strong> : outil <strong>Tuyau</strong>, puis cliquez-glissez d’un point à un autre. Le tracé s’accroche à l’horizontale et à la verticale, et aux ports des équipements (clic sur le corps de l’équipement = départ depuis son port le plus proche).</li>
        <li><strong>Déplacer / orienter</strong> : outil Sélection, glisser un point. Glisser un port d’équipement l’oriente.</li>
        <li><strong>Éditer les propriétés</strong> : cliquez un élément pour le sélectionner, puis modifiez ses champs dans l’inspecteur à gauche (DN, matériau, courbe de pompe, puissance, Kv…).</li>
        <li><strong>Colorer le schéma</strong> : pour chaque tuyau, réglez le <strong>circuit</strong> (départ rouge / retour bleu) dans l’inspecteur.</li>
        <li><strong>Calculer</strong> : bouton <strong>Calculer</strong> (ou Ctrl+Entrée). Les onglets Diagnostic, Résultats et Note de calcul se remplient.</li>
      </ul>
    </section>
    <section class="note-block">
      <h4>Symboles</h4>
      <table class="data-table">
        <thead><tr><th></th><th>Élément</th><th>Rôle et propriétés</th></tr></thead>
        <tbody>
          ${HELP_SYMBOLS.map(
            (entry) => `<tr><td style="font-size:14px;text-align:center">${entry.icon}</td><td><strong>${escapeHtml(entry.label)}</strong></td><td>${escapeHtml(entry.text)}</td></tr>`,
          ).join('')}
        </tbody>
      </table>
    </section>
    <section class="note-block">
      <h4>Règles de calcul</h4>
      <ul class="note-list">
        <li><strong>Hydraulique</strong> : conservation des débits aux nœuds ; pertes de charge régulières par Darcy-Weisbach avec facteur de frottement de Churchill ; singularités par coefficients K (coudes, tés, filtres…) ; vannes par Kv ; pompes par courbe H(Q) = H₀·(1 − (Q/Q₀)²), avec lois de similitude si la vitesse varie. Le solveur Newton équilibre pressions et débits ; à défaut, un mode « débits imposés » calcule la hauteur nécessaire.</li>
        <li><strong>Thermique</strong> : bilan enthalpique m·cp·ΔT à chaque élément ; mélange des flux aux nœuds ; déperditions des tuyaux par résistances thermiques radiales (convection interne, isolation, convection externe).</li>
        <li><strong>Générateurs</strong> : la puissance utile est la chaleur transmise au fluide. La puissance absorbée (combustible ou électrique) = puissance utile / rendement, ou / COP pour une pompe à chaleur.</li>
        <li><strong>Contraintes (ASME B31.3)</strong> : épaisseur minimale §304.1.2 (tm = P·Do / (2·(S·E·W + P·y)) + corrosion, tolérance de laminage 12,5 %) ; contrainte longitudinale durable (équation 23a) ; contrainte de dilatation (équation 23b) avec facteurs d’intensification des coudes et tés. Analyse de flexibilité par éléments finis de poutre 3D (6 degrés de liberté par nœud) sous poids, dilatation et pression.</li>
        <li><strong>Limites</strong> : régimes permanents uniquement ; pas de coup de bélier, de sismique ni de vent ; les matériaux « informatifs » (cuivre, PER, PE) sont hors domaine ASME B31.3. Pour les lignes critiques (vapeur, grands diamètres, hautes températures), faites valider par une analyse de flexibilité complète.</li>
      </ul>
    </section>
  `;
}
