import { getMaterial } from '../core/materials.js';
import { getFluid, CUSTOM_FLUID_ID, freezingPointOf } from '../core/fluids.js';
import { linkDimensions } from '../hydraulics/elements.js';
import { supportSpacingDefault, supportStationsFor } from '../model/network.js';

const SEVERITY_ORDER = { erreur: 0, avertissement: 1, info: 2, ok: 3 };

function item(severity, code, title, message, target = null, hint = null, reference = null) {
  return { severity, code, title, message, target, hint, reference };
}

export function runDiagnostics(context) {
  const { project, hydraulic, thermal, stress } = context;
  const settings = project.settings;
  const items = [];
  const nodes = new Map(project.nodes.map((node) => [node.id, node]));
  const links = new Map(project.links.map((link) => [link.id, link]));

  const push = (...args) => items.push(item(...args));

  const pressureBoundaries = project.nodes.filter((node) => hydraulic?.nodes?.get(node.id)?.fixedPressure);
  if (pressureBoundaries.length === 0) {
    push(
      'erreur',
      'LIMITE_PRESSION',
      'Aucune condition limite de pression',
      'Le réseau doit comporter au moins un réservoir, une source à pression imposée ou un rejet atmosphérique.',
      { type: 'project' },
      'Ajoutez un réservoir (niveau + pression de surface) sur le retour, ou une source réseau en amont de la pompe.',
    );
  }

  if (project.nodes.length === 0) {
    push('erreur', 'SCHEMA_VIDE', 'Schéma vide', 'Aucun point ni aucune tuyauterie : commencez par dessiner le schéma de principe.', { type: 'project' });
    return finish(items);
  }
  if (project.links.length === 0) {
    push('erreur', 'AUCUNE_LIAISON', 'Aucun élément', 'Les points existent mais aucun tuyau ne les relie.', { type: 'project' });
    return finish(items);
  }

  const pipeLinks = project.links.filter((link) => link.kind === 'tuyau');
  const terminalLinks = project.links.filter((link) => link.kind === 'terminal');
  const pumps = project.links.filter((link) => link.kind === 'pompe');

  if (pipeLinks.length === 0) {
    push('erreur', 'AUCUN_TUYAU', 'Aucune tuyauterie', 'Ajoutez au moins un tuyau pour que le calcul de flexibilité soit possible.', { type: 'project' });
  }
  if (pumps.length === 0) {
    push(
      'avertissement',
      'AUCUNE_POMPE',
      'Aucune pompe dans le schéma',
      'Le réseau est calculé sans source de pression dynamique : vérifiez que le circuit est bien alimenté par une pression disponible.',
      { type: 'project' },
      'Ajoutez une pompe centrifuge avec sa courbe H(Q).',
    );
  }
  if (terminalLinks.length === 0 && !project.nodes.some((node) => node.type === 'terminal')) {
    push(
      'info',
      'AUCUN_TERMINAL',
      'Aucun terminal identifié',
      'Les terminaux à débit imposé permettent de dimensionner les débits et de vérifier le déséquilibre hydraulique.',
      { type: 'project' },
      'Ajoutez un élément « Terminal » entre l’aller et le retour, ou un point de type Terminal à débit imposé.',
    );
  }

  const degree = new Map(project.nodes.map((node) => [node.id, 0]));
  for (const link of project.links) {
    degree.set(link.from, (degree.get(link.from) ?? 0) + 1);
    degree.set(link.to, (degree.get(link.to) ?? 0) + 1);
  }
  for (const node of project.nodes) {
    if ((degree.get(node.id) ?? 0) === 0) {
      push('erreur', 'NOEUD_ISOLE', `Point isolé : ${node.name}`, 'Ce point n’est relié à aucun élément et fausse le calcul.', { type: 'node', id: node.id }, 'Reliez-le ou supprimez-le.');
    }
  }

  for (const pump of pumps) {
    const curve = pump.pump ?? {};
    if (!(Number(curve.shutoffHead) > 0) || !(Number(curve.maxFlow) > 0)) {
      push('erreur', 'COURBE_POMPE', `Courbe de pompe incomplète : ${pump.name}`, 'La hauteur à débit nul et le débit à hauteur nulle sont nécessaires au calcul.', { type: 'link', id: pump.id }, 'Saisissez H0 et Qmax d’après la fiche technique du circulateur.');
    }
    if (!(Number(curve.npshRequired) > 0)) {
      push('info', 'NPSHR_ABSENT', `NPSH requis non renseigné : ${pump.name}`, 'Sans NPSHr, la vérification de cavitation ne peut pas conclure.', { type: 'link', id: pump.id }, 'Relevez le NPSHr sur la courbe de la pompe.');
    }
  }

  for (const link of project.links.filter((entry) => entry.kind === 'chaudiere')) {
    const duty = Number(link.exchanger?.duty) || 0;
    if (duty <= 0) {
      push(
        'erreur',
        'CHAUDIERE_PUISSANCE',
        `Puissance de chauffe invalide : ${link.name}`,
        'Une chaudière doit apporter de la chaleur au fluide (puissance positive).',
        { type: 'link', id: link.id },
        'Saisissez une puissance positive en kW, ou utilisez un échangeur pour un refroidissement.',
      );
    }
    if (!(Number(link.exchanger?.designFlow) > 0) || !(Number(link.exchanger?.designDrop) > 0)) {
      push(
        'avertissement',
        'CHAUDIERE_HYDRAULIQUE',
        `Perte de charge non renseignée : ${link.name}`,
        'Le débit et la perte de charge nominaux sont nécessaires pour répartir les débits.',
        { type: 'link', id: link.id },
      );
    }
  }

  if (project.links.some((entry) => entry.kind === 'chaudiere') === false && terminalLinks.some((entry) => (Number(entry.terminal?.duty) || 0) < 0)) {
    push(
      'avertissement',
      'AUCUNE_CHAUDIERE',
      'Aucune source de chaleur déclarée',
      'Des terminaux émettent de la chaleur mais aucun élément n’en produit : le bilan thermique sera déséquilibré.',
      { type: 'project' },
      'Ajoutez une chaudière (palette « Chaudière ») avec sa puissance.',
    );
  }

  for (const link of terminalLinks) {
    const terminal = link.terminal ?? {};
    if (!(Number(terminal.designFlow) > 0) || !(Number(terminal.designDrop) > 0)) {
      push(
        'avertissement',
        'TERMINAL_INCOMPLET',
        `Terminal sans caractéristique hydraulique : ${link.name}`,
        'Le débit et la perte de charge de conception sont nécessaires pour répartir les débits.',
        { type: 'link', id: link.id },
        'Renseignez le débit nominal (m³/h) et la perte de charge nominale (kPa) de l’émetteur.',
      );
    }
    if (!Number(terminal.duty)) {
      push('info', 'TERMINAL_PUISSANCE', `Puissance non renseignée : ${link.name}`, 'Sans puissance, le bilan thermique ne peut pas être établi.', { type: 'link', id: link.id }, 'Saisissez la puissance émise (négative pour un émetteur).');
    }
  }

  for (const link of pipeLinks) {
    const dimensions = linkDimensions(link);
    if (dimensions.outer <= 0) {
      push('erreur', 'DIAMETRE', `Diamètre non défini : ${link.name}`, 'Sélectionnez un DN normalisé ou saisissez les dimensions.', { type: 'link', id: link.id });
    }
    const nodesLength = (() => {
      const from = nodes.get(link.from);
      const to = nodes.get(link.to);
      if (!from || !to) return 0;
      return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    })();
    if (nodesLength < 0.05 && !(Number(link.lengthOverride) > 0)) {
      push('avertissement', 'LONGUEUR_NULLE', `Tuyau de longueur nulle : ${link.name}`, 'La longueur géométrique est nulle : le calcul de perte de charge sera nul.', { type: 'link', id: link.id }, 'Déplacez le point ou saisissez une longueur développée.');
    }
    const hydraulicLink = hydraulic?.links?.get(link.id);
    const temperature = hydraulicLink?.temperature ?? settings.fluidTemperature;
    const deltaAmbient = Math.abs(temperature - settings.ambientTemperature);
    if (deltaAmbient > 10 && !link.insulation?.enabled) {
      push(
        'avertissement',
        'ISOLATION',
        `Isolation absente : ${link.name}`,
        `L’écart avec l’ambiance est de ${deltaAmbient.toFixed(1)} K : les déperditions et le risque de condensation ne sont pas maîtrisés.`,
        { type: 'link', id: link.id },
        'Activez l’isolation et saisissez l’épaisseur et la conductivité.',
      );
    }
  }

  if (!(Number(settings.designPressure) > 0)) {
    push('erreur', 'PRESSION_SERVICE', 'Pression de service non renseignée', 'Le calcul d’épaisseur et les contraintes ne peuvent pas être vérifiés.', { type: 'project' }, 'Saisissez la pression de calcul (bar relatif).');
  }
  if (!(Number(settings.fluidTemperature) > 0)) {
    push('erreur', 'TEMPERATURE_FLUIDE', 'Température du fluide non renseignée', 'Les propriétés du fluide et la dilatation ne peuvent pas être évaluées.', { type: 'project' });
  }
  if (!(Number(settings.installationTemperature) > 0)) {
    push('erreur', 'TEMPERATURE_POSE', 'Température de pose non renseignée', 'La dilatation thermique se calcule par rapport à la température de pose.', { type: 'project' });
  }

  const fluid = settings.fluid?.id === CUSTOM_FLUID_ID ? null : getFluid(settings.fluid?.id);
  if (fluid) {
    const freezing = freezingPointOf(settings.fluid);
    const coldest = hydraulic ? Math.min(...[...hydraulic.nodes.values()].map((entry) => entry.temperature)) : settings.fluidTemperature;
    if (freezing !== null && freezing !== undefined && coldest - 273.15 < freezing + 2) {
      push(
        'erreur',
        'GEL',
        'Risque de gel du fluide',
        `La température la plus froide du réseau (${(coldest - 273.15).toFixed(1)} °C) est proche ou inférieure au point de congélation (${freezing} °C).`,
        { type: 'project' },
        'Augmentez la teneur en glycol ou réchauffez le fluide.',
      );
    }
  }

  if (hydraulic && !hydraulic.converged) {
    push(
      'erreur',
      'HYDRAULIQUE_NON_CONVERGEE',
      'Le calcul hydraulique n’a pas convergé',
      hydraulic.error ?? 'Le réseau est probablement sur-contraint ou comporte une boucle sans condition limite.',
      { type: 'project' },
      'Vérifiez les conditions limites (pression/débit), les diamètres et l’absence de vanne fermée.',
    );
  }

  if (hydraulic?.converged) {
    const velocityTarget = settings.velocityTargets ?? { min: 0.5, maxLiquid: 3.0, maxSuction: 1.5 };
    const slowPipes = [];
    for (const link of project.links) {
      const result = hydraulic.links.get(link.id);
      if (!result) continue;
      if (result.velocity > velocityTarget.maxLiquid) {
        push(
          'avertissement',
          'VITESSE_HAUTE',
          `Vitesse élevée : ${link.name}`,
          `${result.velocity.toFixed(2)} m/s dépasse la limite recommandée de ${velocityTarget.maxLiquid} m/s (bruit, érosion, pertes de charge).`,
          { type: 'link', id: link.id },
          'Augmentez le diamètre d’un cran.',
        );
      }
      if (link.kind === 'tuyau' && result.velocity > 0 && result.velocity < 0.2 && result.diameter >= 0.08) {
        slowPipes.push({ name: link.name, velocity: result.velocity, id: link.id });
      }
      if (result.pumpMode === 'courbe' && result.suctionVelocity > velocityTarget.maxSuction) {
        push(
          'avertissement',
          'VITESSE_ASPIRATION',
          `Vitesse d’aspiration élevée : ${link.name}`,
          `${result.suctionVelocity.toFixed(2)} m/s à l’aspiration : risque de cavitation et de bruit.`,
          { type: 'link', id: link.id },
          'Élargissez l’aspiration (DN +1).',
        );
      }
      if (result.npsha !== undefined && result.npshr !== undefined && result.npshr > 0) {
        if (result.npsha < result.npshr) {
          push(
            'erreur',
            'NPSH',
            `Cavitation : ${link.name}`,
            `NPSH disponible ${result.npsha.toFixed(2)} m < NPSH requis ${result.npshr.toFixed(2)} m.`,
            { type: 'link', id: link.id },
            'Augmentez le niveau d’aspiration, réduisez la température ou élargissez la conduite d’aspiration.',
          );
        } else if (result.npsha < result.npshr + 0.5) {
          push('avertissement', 'NPSH_MARGE', `Marge NPSH faible : ${link.name}`, `Marge de ${(result.npsha - result.npshr).toFixed(2)} m seulement.`, { type: 'link', id: link.id });
        }
      }
      if (link.kind === 'tuyau' && result.linearLoss > 500) {
        push(
          'avertissement',
          'PERTE_LINEAIRE',
          `Perte de charge linéaire élevée : ${link.name}`,
          `${(result.linearLoss / 1000).toFixed(2)} kPa/m dépasse 0,5 kPa/m.`,
          { type: 'link', id: link.id },
          'Augmentez le diamètre ou réduisez la longueur.',
        );
      }
      if (link.kind === 'terminal' && result.designMassFlow) {
        const ratio = Math.abs(result.massFlow) / result.designMassFlow;
        if (ratio > 1.2 || ratio < 0.8) {
          push(
            'avertissement',
            'DESEQUILIBRE',
            `Déséquilibre hydraulique : ${link.name}`,
            `Débit réel ${(ratio * 100).toFixed(0)} % du débit de conception.`,
            { type: 'link', id: link.id },
            'Ajoutez une vanne d’équilibrage ou ajustez le Kv du terminal.',
          );
        }
      }
      if (link.kind === 'pompe' && result.pumpMode === 'courbe' && result.ratedFlow) {
        const volumetric = (Math.abs(result.massFlow) * 3600) / result.density;
        if (volumetric > result.ratedFlow) {
          push(
            'avertissement',
            'POMPE_DEBIT',
            `Pompe au-delà de son débit nominal : ${link.name}`,
            `${volumetric.toFixed(2)} m³/h > ${result.ratedFlow.toFixed(2)} m³/h.`,
            { type: 'link', id: link.id },
            'Vérifiez le point de fonctionnement et la puissance absorbée.',
          );
        }
        if (volumetric < result.ratedFlow * 0.1) {
          push('avertissement', 'POMPE_BUTEE', `Pompe proche du débit nul : ${link.name}`, 'La pompe fonctionne près de sa hauteur maximale, risque de surchauffe.', { type: 'link', id: link.id });
        }
        if (result.pumpEfficiency !== undefined && result.pumpEfficiency < 0.25) {
          push('info', 'POMPE_RENDEMENT', `Rendement faible : ${link.name}`, `${(result.pumpEfficiency * 100).toFixed(0)} % : consommation électrique pénalisée.`, { type: 'link', id: link.id });
        }
      }
    }

    if (slowPipes.length > 0) {
      const slowest = slowPipes.reduce((worst, entry) => (entry.velocity < worst.velocity ? entry : worst), slowPipes[0]);
      push(
        'info',
        'VITESSE_BASSE',
        `Vitesse faible sur ${slowPipes.length} tronçon(s)`,
        `Le plus lent : ${slowest.name} à ${slowest.velocity.toFixed(2)} m/s. Sous 0,2 m/s, l’air et les dépôts s’accumulent.`,
        { type: 'link', id: slowest.id },
        'Réduisez le diamètre des antennes ou augmentez le débit.',
      );
    }

    for (const [id, result] of hydraulic.nodes) {
      const node = nodes.get(id);
      if (!node) continue;
      if (result.pressureGauge < -50000) {
        push('erreur', 'DEPRESSION', `Dépression importante : ${node.name}`, `Pression ${(result.pressureGauge / 1000).toFixed(1)} kPa relatif : risque de cavitation et d’entrée d’air.`, { type: 'node', id }, 'Vérifiez les pertes de charge et la hauteur de la pompe.');
      } else if (result.pressureGauge < 0) {
        push('avertissement', 'PRESSION_NEGATIVE', `Pression négative : ${node.name}`, `${(result.pressureGauge / 1000).toFixed(1)} kPa relatif.`, { type: 'node', id });
      }
    }

    const pumpsAfter = project.links.filter((link) => link.kind === 'pompe');
    for (const pump of pumpsAfter) {
      const result = hydraulic.links.get(pump.id);
      if (!result) continue;
      const suctionLinks = project.links.filter((link) => (link.to === pump.from || link.from === pump.from) && link.id !== pump.id);
      if (!suctionLinks.some((link) => link.kind === 'clapet')) {
        push('info', 'CLAPET_ABSENT', `Clapet anti-retour : ${pump.name}`, 'Aucun clapet anti-retour n’est repéré en aval de la pompe.', { type: 'link', id: pump.id }, 'Ajoutez un clapet anti-retour pour éviter la marche en turbine.');
      }
      const suctionValve = project.links.some((link) => (link.to === pump.from || link.from === pump.from) && link.kind === 'vanne');
      if (!suctionValve) {
        push('info', 'VANNE_ASPIRATION', `Vanne d’isolement : ${pump.name}`, 'Prévoyez une vanne d’isolement à l’aspiration pour la maintenance.', { type: 'link', id: pump.id });
      }
    }
  }

  if (thermal?.converged) {
    const hot = [...thermal.nodeTemperatures.entries()].map(([id, temperature]) => ({ id, temperature, node: nodes.get(id) })).filter((entry) => entry.node);
    for (const link of pipeLinks) {
      const result = thermal.links.get(link.id);
      if (!result) continue;
      const drop = (result.upstreamTemperature ?? 0) - (result.outletTemperature ?? 0);
      if (Math.abs(drop) > 5) {
        push(
          'avertissement',
          'CHUTE_TEMPERATURE',
          `Écart de température important : ${link.name}`,
          `${drop.toFixed(1)} K sur la longueur : ${link.insulation?.enabled ? 'isolation insuffisante' : 'tuyau non isolé'}.`,
          { type: 'link', id: link.id },
          'Augmentez l’épaisseur d’isolation ou réduisez la longueur.',
        );
      }
    }
    const terminalDuty = terminalLinks.reduce((sum, link) => sum + Math.abs(Number(link.terminal?.duty) || 0), 0);
    const sourceDuty = project.links
      .filter((link) => link.kind === 'echangeur' || link.kind === 'chaudiere')
      .reduce((sum, link) => sum + Math.max(Number(link.exchanger?.duty) || 0, 0), 0);
    if (terminalDuty > 0 && sourceDuty > 0) {
      const gap = Math.abs(terminalDuty - sourceDuty) / Math.max(terminalDuty, sourceDuty);
      if (gap > 0.1) {
        push(
          'avertissement',
          'BILAN_THERMIQUE',
          'Bilan thermique déséquilibré',
          `Puissance produite ${(sourceDuty / 1000).toFixed(1)} kW contre ${(terminalDuty / 1000).toFixed(1)} kW émis : écart ${(gap * 100).toFixed(0)} %.`,
          { type: 'project' },
          'Équilibrez les puissances ou vérifiez les déperditions.',
        );
      }
    }
    const maxTemperature = Math.max(...hot.map((entry) => entry.temperature));
    for (const link of pipeLinks) {
      const material = getMaterial(link.materialId ?? settings.defaultMaterialId);
      const limit = material.informative ? material.allowable[material.allowable.length - 1][0] : null;
      if (limit !== null && maxTemperature - 273.15 > limit) {
        push(
          'erreur',
          'LIMITE_MATERIAU',
          `Température au-delà du domaine du matériau : ${link.name}`,
          `${(maxTemperature - 273.15).toFixed(0)} °C > ${limit} °C pour ${material.label}.`,
          { type: 'link', id: link.id },
          'Choisissez un matériau adapté (acier, inox) ou réduisez la température.',
        );
      }
    }
  }

  if (stress && stress.pipes) {
    for (const pipe of stress.pipes) {
      const link = links.get(pipe.linkId);
      for (const check of pipe.checks) {
        if (check.status === 'fail') {
          push(
            'erreur',
            `B313_${check.code}`,
            `${check.label} — ${pipe.name}`,
            `${formatCheckValue(check)} (limite ${formatLimitValue(check)}) — ${check.reference}`,
            { type: 'link', id: pipe.linkId },
            suggestionForCheck(check, link, project),
          );
        } else if (check.status === 'warn' && check.message) {
          push('avertissement', `B313_${check.code}`, `${check.label} — ${pipe.name}`, check.message, { type: 'link', id: pipe.linkId });
        } else if (check.status === 'warn') {
          push(
            'avertissement',
            `B313_${check.code}`,
            `${check.label} — ${pipe.name}`,
            `${formatCheckValue(check)} proche de la limite (${formatLimitValue(check)}).`,
            { type: 'link', id: pipe.linkId },
            suggestionForCheck(check, link, project),
          );
        }
      }
      if (pipe.status === 'ok') {
        push('ok', 'B313_CONFORME', `Conforme : ${pipe.name}`, 'Toutes les vérifications ASME B31.3 passent.', { type: 'link', id: pipe.linkId });
      }
    }

    if (stress.frame?.frame?.supportPlacement?.autoAnchors?.length) {
      push(
        'info',
        'ANCRAGE_AUTO',
        'Ancrages automatiques',
        `Ancrages ajoutés automatiquement pour stabiliser le modèle : ${stress.frame.frame.supportPlacement.autoAnchors.length}.`,
        { type: 'project' },
        'Déclarez les supports réels (ancrages, guides, patins) pour un calcul conforme au chantier.',
      );
    }
    if (stress.frame?.frame?.supportPlacement?.autoSupports?.length) {
      push(
        'info',
        'SUPPORT_AUTO',
        'Supports automatiques',
        'Des patins ont été placés automatiquement à l’espacement recommandé.',
        { type: 'project' },
        'Ajustez les portées selon le supportage réel.',
      );
    }
    if (stress.summary.maxDisplacement > 0.05) {
      push(
        'avertissement',
        'DEPLACEMENT',
        'Déplacement thermique important',
        `${(stress.summary.maxDisplacement * 1000).toFixed(0)} mm de déplacement maximal : vérifiez les dégagements et la nécessité de compensateurs.`,
        { type: 'project' },
      );
    }
    if (stress.frame?.unstable) {
      push('erreur', 'INSTABILITE', 'Structure instable', stress.frame.warning ?? 'Ajoutez des ancrages et des guides.', { type: 'project' });
    }
  }

  for (const link of pipeLinks) {
    const length = (() => {
      const from = nodes.get(link.from);
      const to = nodes.get(link.to);
      if (!from || !to) return 0;
      return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    })();
    const stations = supportStationsFor(link, project, length);
    const spacing = supportSpacingDefault(link.dn);
    if (stations.length === 0 && length > spacing) {
      push(
        'avertissement',
        'SANS_SUPPORT',
        `Aucun support : ${link.name}`,
        `Longueur ${length.toFixed(1)} m sans support déclaré (portée recommandée ${spacing.toFixed(1)} m).`,
        { type: 'link', id: link.id },
        'Ajoutez des supports tous les ' + spacing.toFixed(1) + ' m.',
      );
    }
  }

  const unconnected = project.links.filter((link) => !nodes.has(link.from) || !nodes.has(link.to));
  for (const link of unconnected) {
    push('erreur', 'LIEN_ORPHELIN', `Élément orphelin : ${link.name}`, 'Cet élément référence un point qui n’existe plus.', { type: 'link', id: link.id }, 'Supprimez-le ou reconnectez-le.');
  }

  return finish(items);
}

function formatCheckValue(check) {
  if (check.unit === 'Pa') return `${(check.value / 1e6).toFixed(1)} MPa`;
  if (check.unit === 'm') return `${(check.value * 1000).toFixed(1)} mm`;
  return `${Number(check.value).toFixed(2)} ${check.unit ?? ''}`;
}

function formatLimitValue(check) {
  if (check.unit === 'Pa') return `${(check.limit / 1e6).toFixed(1)} MPa`;
  if (check.unit === 'm') return `${(check.limit * 1000).toFixed(1)} mm`;
  return `${Number(check.limit).toFixed(2)} ${check.unit ?? ''}`;
}

function suggestionForCheck(check, link, project) {
  if (!link) return null;
  switch (check.code) {
    case 'EPAISSEUR':
      return `Augmentez la gamme d’épaisseur (${link.schedule}) ou réduisez la pression de calcul.`;
    case 'CIRCONFERENTIEL':
      return 'Vérifiez la pression de service, le diamètre et la température de calcul.';
    case 'DUREE':
      return 'Réduisez la portée entre supports ou augmentez le diamètre.';
    case 'DILATATION':
      return 'Ajoutez une lyre de dilatation, un compensateur ou réduisez la longueur entre ancrages.';
    case 'PORTEE':
      return 'Ajoutez un support : la portée recommandée est indiquée à droite.';
    default:
      return null;
  }
}

function finish(items) {
  const sorted = items.slice().sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const counts = sorted.reduce(
    (accumulator, entry) => {
      accumulator[entry.severity] = (accumulator[entry.severity] ?? 0) + 1;
      return accumulator;
    },
    { erreur: 0, avertissement: 0, info: 0, ok: 0 },
  );
  return {
    items: sorted,
    counts,
    status: counts.erreur > 0 ? 'non-conforme' : counts.avertissement > 0 ? 'réserves' : 'conforme',
  };
}
