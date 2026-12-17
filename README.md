# AutoPIPE Web

**Simulation hydraulique, thermique et vérification de contraintes de tuyauterie CVC — directement dans le navigateur.**

AutoPIPE Web est une application web autonome (aucune installation, aucun serveur) qui permet de :

1. **dessiner un schéma de principe** de tuyauterie (ou d'importer un PDF existant) ;
2. **simuler le fonctionnement** de l'installation : débits, vitesses, pressions, pertes de charge, températures ;
3. **vérifier la tenue mécanique** des tuyaux selon **ASME B31.3** (épaisseur, contrainte durable, amplitude de dilatation, portées de supportage) ;
4. **alerter sur les données manquantes** et proposer des corrections ;
5. **produire une note de calcul** imprimable servant de support à la certification de l'installation.

> ⚠️ Ce projet est un outil d'ingénierie indépendant. Il n'est ni édité, ni sponsorisé, ni affilié à Bentley Systems. AutoPIPE® est une marque de Bentley Systems. Le présent outil propose une approche *simplifiée* et documentée : il ne remplace pas une analyse de flexibilité complète pour les lignes critiques.

---

## Sommaire

- [Accès à l'application](#accès-à-lapplication)
- [Démarrage rapide](#démarrage-rapide)
- [Fonctionnalités](#fonctionnalités)
- [Modèles de calcul](#modèles-de-calcul)
- [Structure du dépôt](#structure-du-dépôt)
- [Développement et tests](#développement-et-tests)
- [Limites connues](#limites-connues)
- [Licence](#licence)

---

## Accès à l'application

L'application est 100 % statique et se déploie telle quelle sur GitHub Pages :

**https://xianos51.github.io/AutoPIPE/**

Aucune installation n'est requise sur le poste de travail : un navigateur récent (Chrome, Edge, Firefox, Safari) suffit. Les projets sont enregistrés localement au format JSON, ce qui permet de les archiver ou de les transmettre.

### Activer GitHub Pages (une seule fois)

`Settings` → `Pages` → `Source : GitHub Actions`. Le workflow `.github/workflows/pages.yml` publie automatiquement la racine du dépôt à chaque poussée sur `main`.

---

## Démarrage rapide

1. Ouvrir l'application.
2. Cliquer sur **Démonstration** pour charger un réseau complet (bâche, pompe, chaudière, trois radiateurs).
3. Cliquer sur **Calculer** (ou `Ctrl + Entrée`).
4. Lire l'onglet **Diagnostic** : erreurs, avertissements, informations et recommandations.
5. Ouvrir l'onglet **Note de calcul** pour les formules et les valeurs, puis **Rapport** pour le document imprimable.

### Dessiner un schéma

| Action | Geste |
| --- | --- |
| Poser un équipement | Palette → **Pompe / Chaudière / Vanne / Échangeur…**, puis **un clic** sur le plan : l'élément est posé librement avec ses deux raccords |
| Implanter un équipement dans une canalisation | Même geste, mais un clic **sur le tronçon** : il est coupé en deux, l'élément prend sa place et les deux morceaux héritent du DN, du matériau et de l'isolation |
| Tracer un tuyau | Palette → **Tuyau**, puis cliquer-glisser d'un point à un autre (un point est créé automatiquement) |
| Relier un élément | Tracer un tuyau jusqu'au corps de l'élément : le raccord le plus proche est accroché automatiquement |
| Insérer un point sur un tronçon | Palette → **Point**, puis cliquer sur le tronçon : il est coupé en deux au point cliqué |
| Annoter le schéma | Palette → **Texte**, puis cliquer sur le plan : la légende saisie (DN, température, repère) est posée à cet endroit |
| Repartir d'un tronçon existant | Palette → **Tuyau**, puis cliquer sur un tronçon pour y créer le point de départ et glisser |
| Placer un point | Palette → **Point / Bâche / Source / Rejet**, puis cliquer sur le plan |
| Déplacer un point | Outil **Sélection**, glisser le point (aimantation au demi-mètre) |
| Modifier un élément | Cliquer dessus : le panneau de droite affiche ses propriétés |
| Ajouter un support | Sélectionner un tuyau, choisir le type de support, puis cliquer sur le tuyau |
| Supprimer | Sélectionner puis `Suppr` |
| Naviguer | Molette = zoom, `Espace` + glisser (ou bouton du milieu) = déplacement du plan |
| Annuler / rétablir | `Ctrl+Z` / `Ctrl+Y` |

### Importer un PDF

**Importer un PDF** affiche le plan en fond de plan et en extrait automatiquement :

- les **tracés vectoriels**, recadrés et mis à l'échelle pour tenir dans la zone de dessin (le cadrage est automatique) ;
- les **courbes et cercles** sont aplatis en polylignes, donc les symboles ronds restent ronds ;
- les **segments rectilignes** de longueur significative, convertibles en tuyaux d'un clic ;
- les **libellés techniques** (pompe, vanne, chaudière, radiateur, DN…) comme suggestions d'équipements.

L'import est **allégé automatiquement** pour rester fluide : les tracés les plus fins sont écartés au-delà d'un budget d'affichage, le fond de plan est mis en cache (plus de ralentissement pendant le zoom ou le déplacement), et l'analyse affiche sa progression. Limite : 40 Mo de PDF. Un plan très détaillé est signalé comme allégé dans la fenêtre de résultat.

Les PDF purement scannés (images) ne contiennent pas de tracés vectoriels : l'application le signale explicitement.

---

## Fonctionnalités

### Édition du schéma

- Planche de dessin vectorielle avec grille, aimantation, zoom et déplacement.
- Catalogue d'éléments : tuyau, pompe centrifuge, chaudière / source de chaleur (puissance de chauffe imposée), batterie froide, vanne (linéaire ou égal pourcentage), clapet anti-retour, échangeur, terminal (radiateur, ventilo-convecteur), filtre, réduction, compensateur, instrument.
- Points remarquables : jonction, réservoir/bâche (niveau + pression de surface), source réseau, rejet atmosphérique, terminal à débit imposé.
- Supportage : ancrage, guide, butée axiale, patin, suspente, support à ressort, avec position relative sur le tuyau.
- Catalogue de singularités avec coefficients K (coudes, tés, réductions, vannes, filtres, entrées/sorties de réservoir…).
- Isolation thermique par tronçon (épaisseur + conductivité), température ambiante locale.
- Unités SI ou US (m/ft, bar/psi, °C/°F, m³/h/gpm, MPa/ksi…) commutable à tout moment.
- Étiquettes de tuyaux au format **DN + débit**, annotations texte libres pour les DN, températures et repères, fond de plan PDF superposable.

### Simulation

- Calcul nodal du réseau maillé : Newton-Raphson avec conductance tangente exacte, convergence quadratique.
- Régimes laminaire, transitionnel et turbulent via la corrélation de **Churchill** (continue sur tout le domaine de Reynolds).
- Pertes de charge réparties **Darcy-Weisbach** + singulières `ΣK·ρv²/2`.
- Pompes : courbe quadratique H(Q) (H₀ à débit nul, Q₀ à hauteur nulle), loi de similitude sur la vitesse, rendement, NPSH.
- Vannes et clapets : Kv, taux d'ouverture, caractéristique linéaire ou égal pourcentage, anti-retour.
- Bilan thermique : déperditions par tronçon (convection interne + conduction dans l'isolation + convection externe), apports chaudière, émissions des terminaux, mélange aux nœuds, échauffement par les pompes.
- Couplage thermique/hydraulique : les propriétés du fluide sont recalculées à la température de chaque nœud.

### Vérifications ASME B31.3

- Épaisseur minimale requise : `tm = P·Do / (2·(S·E·W + P·y)) + c`, avec tolérance de laminage 12,5 %.
- Contrainte circonférentielle.
- Contrainte longitudinale durable (équation 23a) : `SL = √[(|Fa|/Ap + P·Do/4t)² + (0,75·i·MA/Z)²] ≤ Sh`.
- Amplitude de contrainte de dilatation (équation 23b) : `SE = √[(i·MC/Z)² + 4·(i·MT/Z)²] ≤ SA = f(1,25·Sc + 0,25·Sh)`.
- Facteur d'intensification `i` des coudes et tés (App. D), portées de supportage recommandées.
- Analyse de flexibilité par **éléments finis de poutre 3D** (6 degrés de liberté par nœud) : cas poids, dilatation thermique, poussée de pression ; réactions aux supports ; déplacements.
- Matériaux : A106-B, A53-B, A333-6, TP304L, TP316L (ASME B31.3 Tab. A-1) ; cuivre, PPR, PEHD signalés comme hors B31.3.

### Diagnostic et rapport

- Contrôle de complétude des données (courbe de pompe, débit/ΔP des terminaux, longueurs, diamètres, isolation, températures, pression de calcul).
- Alertes physiques : vitesse excessive ou trop faible, NPSH insuffisant, pression négative, perte de charge linéaire, déséquilibre entre terminaux, pompe hors plage, risque de gel, écart de température, bilan thermique déséquilibré.
- Suggestions concrètes : ajouter un support à telle portée, élargir une conduite, ajouter une lyre ou un compensateur, ajouter une vanne d'équilibrage, déclarer les supports réels.
- Note de calcul détaillée (hypothèses, formules, valeurs) et rapport imprimable avec attestation et cases de visa.
- Exports : projet JSON, résultats CSV, rapport HTML imprimable.

---

## Modèles de calcul

Les hypothèses, formules et références sont détaillées dans **[docs/methode.md](docs/methode.md)**. En résumé :

| Domaine | Méthode | Référence |
| --- | --- | --- |
| Hydraulique | Nœuds à pression inconnue, Newton-Raphson, conductance tangente | Wood & Charles, théorie linéaire |
| Frottement | Corrélation de Churchill (laminaire → rugueux) | Churchill (1977) |
| Singularités | Coefficients K | Idelchik, Crane TP-410 |
| Pompes | Courbe quadratique H(Q), similitude | NF EN ISO 9906 |
| Thermique | `T_s = T_amb + (T_e − T_amb)·e^(−UA/ṁcp)` | Incropera, bases du transfert thermique |
| Épaisseur | §304.1.2 | ASME B31.3 |
| Contraintes | Équations 23a / 23b, App. D | ASME B31.3 |
| Flexibilité | Poutre 3D, matrice de rigidité 12×12 | Résistance des matériaux |
| Portées | Tables indicatives par DN | MSS SP-58, règles de l'art |

---

## Structure du dépôt

```
index.html                 Interface (aucune compilation nécessaire)
assets/                    Feuille de style, icône
src/
  core/                    Unités, tubes, matériaux, fluides, algèbre linéaire
  model/                   Modèle de données du projet (nœuds, éléments, réglages)
  hydraulics/              Éléments hydrauliques et solveur nodal
  thermics/                Solveur thermique stationnaire
  stress/                  Analyse de flexibilité (poutre 3D) et vérifications B31.3
  diagnostics/             Moteur de règles (contrôles, alertes, suggestions)
  engine/                  Orchestrateur (couplage hydraulique ↔ thermique → contraintes)
  ui/                      Éditeur de schéma (canvas), inspecteur, panneaux, état
  io/                      Projet JSON, CSV, rapport imprimable
  pdf/                     Décodeur DEFLATE, analyseur PDF, extraction de tracés
tests/                     Tests unitaires (node --test)
docs/                      Guide utilisateur et note de méthode
```

Le code est en **JavaScript ES modules natifs**, sans dépendance ni étape de build : ce qui est dans le dépôt est exactement ce qui s'exécute dans le navigateur.

---

## Développement et tests

```bash
# tests unitaires (solveurs, contraintes, unités, PDF)
npm test

# servir l'application en local (n'importe quel serveur statique convient)
python3 -m http.server 8080
# → http://localhost:8080
```

Les tests couvrent notamment :

- conservation de la masse et loi quadratique des pertes de charge ;
- point de fonctionnement sur la courbe de pompe ;
- équilibre énergétique chaudière/radiateurs ;
- **validation analytique de la poutre** (moment et flèche d'un porte-à-faux à 2 % près) ;
- dilatation libre `α·L·ΔT` et effort axial `E·A·α·ΔT` d'un tuyau bi-encré ;
- épaisseur minimale B31.3 et facteurs d'intensification ;
- conversions d'unités, tables de tubes, propriétés des fluides ;
- décompression DEFLATE et analyse d'un PDF de test.

---

## Limites connues

- Les coudes sont modélisés par des nœuds : le **facteur de flexibilité k** de l'App. D n'est pas appliqué (résultat légèrement conservatif sur les moments).
- Les charges **occasionnelles** (sismique, vent, coup de bélier) ne sont pas traitées.
- La **vapeur** et les fluides compressibles ne sont pas supportés par le solveur hydraulique (fluides incompressibles uniquement).
- L'analyse de flexibilité est limitée à 2400 degrés de liberté.
- L'import PDF ne traite pas les scans raster (pas d'OCR) ; il lit les tracés vectoriels et les textes.
- Le supportage automatique placé par défaut doit être remplacé par le supportage réel du projet avant validation.

Ces limites sont rappelées dans chaque note de calcul.

---

## Licence

MIT — voir [LICENSE](LICENSE).
