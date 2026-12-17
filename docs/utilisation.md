# Guide utilisateur

Ce guide décrit un flux de travail complet, de la saisie du schéma à la production de la note de calcul.

## 1. Préparer le projet

Ouvrir le panneau **Projet** (cliquer dans le vide du plan ou sur l'onglet de gauche) et renseigner :

| Champ | Rôle |
| --- | --- |
| Nom, client, site, ingénieur, indice | repris en en-tête du rapport |
| Norme de calcul | affichée dans la note (ASME B31.3 par défaut) |
| Fluide caloporteur | eau, eau glycolée (30/40 % PG ou EG) ou fluide personnalisé |
| Température de service | température de calcul du fluide chaud/froid |
| Température ambiante | base des déperditions |
| Température de pose | référence de la dilatation thermique |
| Pression de calcul | pression relative de service (bar) |
| Température de calcul | température retenue pour les contraintes admissibles |
| Matériau et épaisseur par défaut | appliqués aux nouveaux tuyaux |
| Supportage automatique | place des patins à l'espacement recommandé |
| Vitesses cibles | seuils d'alerte |

> **Conseil** : la température de pose conditionne toutes les contraintes de dilatation. En rénovation, utiliser la température ambiante du local au moment du montage.

## 2. Tracer le schéma

### 2.1 Tuyaux et équipements

Un équipement est un **élément posable**, pas un tronçon de tuyau : il se pose d'un seul clic, librement ou dans une canalisation existante, et il est dessiné comme un symbole dans une boîte (jamais comme une longueur de tube).

1. **Poser un équipement** : choisir l'élément dans la palette (Pompe, Chaudière, Batterie froide, Vanne, Clapet, Échangeur, Terminal, Filtre, Réduction, Compensateur, Instrument), puis **un clic** sur le plan.
   - Un clic **dans le vide** pose l'élément librement : il apparaît avec ses deux raccords, prêt à être relié.
   - Un clic **sur une canalisation** l'insère dedans : le tronçon est coupé en deux et les deux morceaux conservent le DN, la série, le matériau, l'isolation et les supports.
   - L'élément devient la sélection : le panneau de droite affiche ses propriétés.
   - Un élément occupe 0,8 m entre ses deux raccords : c'est une commodité de dessin (et une longueur réelle pour les calculs), pas un tronçon de tube à saisir.
2. **Tracer la tuyauterie** : outil **Tuyau**, cliquer à l'endroit de départ et glisser jusqu'au point d'arrivée.
   - Un tuyau tracé jusqu'au **corps d'un élément** s'accroche automatiquement au raccord le plus proche.
   - Si l'on part d'un point existant, le tuyau s'y raccorde ; sinon un point est créé à chaque extrémité.
   - Pour repartir d'un tronçon déjà tracé, cliquer dessus : un point de piquage y est créé et le tracé continue.
3. **Insérer un point** : outil **Point**, cliquer sur un tronçon pour le couper à la position exacte (piquage, changement de direction).

La palette affiche en permanence ce rappel sous les boutons, et l'étiquette au-dessus du plan indique l'outil actif (« Poser : Vanne — cliquez sur le plan ou sur un tronçon »).

### 2.2 Conditions aux limites

Tout réseau doit comporter **au moins une pression imposée** :

- **Bâche / réservoir** : niveau d'eau + pression de surface (pression absolue) → la pression au piquage est calculée ;
- **Source** : pression imposée (raccordement réseau) et/ou débit imposé ;
- **Rejet atmosphérique** : sortie libre à la pression atmosphérique.

Les **terminaux** peuvent être de deux natures :

- **élément Terminal** (recommandé) : placé entre l'aller et le retour, il possède un débit et une perte de charge de conception ; il se comporte comme un émetteur avec sa propre résistance hydraulique ;
- **point Terminal** à débit imposé : utilisé en dimensionnement quand le débit est fixé.

### 2.3 Annotations

L'outil **Texte** de la palette pose une légende libre à l'endroit cliqué : diamètre nominal (`DN80`), température (`65/60 °C`), repère d'équipement (`PAC 50 kW`), renvoi de plan. Les annotations font partie du projet : elles sont enregistrées et réutilisées dans le rapport.

Les tuyaux affichent déjà leur **DN** et, après calcul, leur débit (`DN65 · 2,16 m³/h`).

### 2.4 Propriétés d'un tuyau

| Champ | Remarque |
| --- | --- |
| DN, gamme, épaisseur | ASME B36.10 (Sch 40/80/160/XS), EN 10255, EN 10220 |
| Matériau | les matériaux hors B31.3 (cuivre, PPR, PEHD) sont signalés |
| Longueur développée | à renseigner si la longueur réelle diffère du dessin |
| Singularités (ΣK) | coudes, tés, réductions, vannes, filtres… avec quantités |
| Isolation | épaisseur + conductivité ; obligatoire si l'écart avec l'ambiance dépasse 10 K |
| Supportage | ancrages, guides, butées, patins, ressorts avec position relative (0 → 1) |

### 2.5 Supportage

Deux approches :

1. **Automatique** (par défaut) : des patins sont placés à l'espacement recommandé et un ancrage stabilise chaque ensemble connecté. Le diagnostic rappelle qu'il faut déclarer le supportage réel.
2. **Déclarée** : sélectionner un tuyau, choisir un type de support dans le panneau, puis cliquer sur le tuyau à l'endroit voulu. La position relative est ensuite ajustable.

Un tuyau sans support au-delà de la portée recommandée est signalé.

## 3. Calculer et interpréter

Cliquer sur **Calculer** (`Ctrl + Entrée`).

### 3.1 Onglet Diagnostic

Les écarts sont classés par gravité :

| Gravité | Signification |
| --- | --- |
| ⛔ Erreur | le calcul ne peut pas conclure ou l'installation est non conforme |
| ⚠️ Avertissement | réserve à lever avant validation |
| ℹ️ Information | recommandation d'amélioration |
| ✅ Conforme | point de contrôle satisfait |

Cliquer sur une ligne sélectionne l'élément concerné sur le plan.

### 3.2 Onglet Résultats

- **Hydraulique** : débit, vitesse, perte de charge, Reynolds et facteur de frottement par élément ; pression et hauteur piézométrique par point.
- **Points de fonctionnement** : débit, hauteur, rendement, puissance absorbée, NPSH disponible/requis.
- **Vérifications ASME B31.3** : ratios SL/Sh, SE/SA, épaisseur et portée, avec statut par tuyau.
- **Bilan thermique** : déperditions, apports, plage de température.

### 3.3 Coloration du plan

Le sélecteur **Coloration** applique une échelle de couleurs aux éléments :

- *Conformité B31.3* : vert / orange / rouge ;
- *Vitesse*, *Pression*, *Température*, *Perte de charge* : dégradés.

### 3.4 Note de calcul

L'onglet **Note de calcul** détaille, pour le tuyau sélectionné :

- les contraintes admissibles `Sh` et `SA` à la température de service ;
- le facteur d'intensification et le module de flexion ;
- l'épaisseur requise et disponible ;
- les moments durable et thermique ;
- `SL` vs `Sh`, `SE` vs `SA` ;
- la dilatation libre `α·L·ΔT` ;
- les limites de la méthode.

## 4. Corriger les écarts les plus fréquents

| Message | Action |
| --- | --- |
| *Courbe de pompe incomplète* | saisir H₀ et Q₀ d'après la fiche du circulateur |
| *Réseau non relié à une condition limite* | ajouter une bâche ou une source |
| *Déséquilibre hydraulique* | ajouter une vanne d'équilibrage (Kv) sur les antennes défavorisées |
| *Vitesse élevée* | augmenter le DN d'un cran |
| *NPSH insuffisant* | surélever la bâche, réduire la température, élargir l'aspiration |
| *Contrainte de dilatation > SA* | ajouter une lyre, un compensateur ou rapprocher les ancrages |
| *Portée > limite* | ajouter un support intermédiaire |
| *Isolation absente* | activer l'isolation et saisir l'épaisseur |
| *Modèle instable* | déclarer au moins un ancrage par ensemble connecté |

## 5. Produire le rapport

1. Lancer le calcul.
2. Cliquer sur **Rapport** : un document imprimable s'ouvre (nouvel onglet).
3. Imprimer en PDF (`Ctrl + P`) ou enregistrer.

Le rapport contient :

- l'en-tête (projet, client, site, indice, norme, date, référence de calcul) ;
- la synthèse (KPI) ;
- les données d'entrée ;
- les points de fonctionnement ;
- les résultats hydrauliques et thermiques ;
- les vérifications ASME B31.3 ;
- le diagnostic ;
- l'attestation et les cases de visa.

> La référence de calcul est une empreinte déterministe du projet : toute modification des données change la référence et invalide l'attestation précédente.

## 6. Enregistrer et partager

- **Enregistrer** : exporte le projet au format `*.autopipe.json` (archive locale, versionnable) ;
- **Ouvrir** : recharge un projet ;
- **Export CSV** : résultats et diagnostic pour tableur.

## 7. Importer un schéma PDF

1. Cliquer sur **Importer un PDF** et sélectionner le fichier.
2. L'application affiche la progression (lecture, analyse des tracés, préparation du fond), puis recadre le plan automatiquement.
3. La boîte de dialogue indique le nombre de tracés affichés, de segments exploitables et de libellés reconnus.
4. Deux options :
   - **Garder en fond de plan** : le plan reste affiché pour tracer manuellement par-dessus (méthode recommandée pour reproduire un schéma de principe existant) ;
   - **Convertir en schéma** : crée des points aux extrémités des segments et des tuyaux, à ajuster ensuite (les 600 segments les plus longs, pour garder un projet exploitable).

Ce qui est fait pour que ça reste utilisable, même sur un plan de CAO chargé :

- seuls les tracés nécessaires à la lisibilité sont conservés (les détails les plus fins sont écartés et la fenêtre de résultat le signale) ;
- les courbes et les cercles sont convertis en polylignes, donc les symboles restent reconnaissables ;
- le fond de plan est calculé une fois puis réutilisé : zoomer et déplacer le plan ne relance plus le dessin de milliers de tracés ;
- fichiers refusés au-delà de 40 Mo, avec un message explicite.

**Attention à l'échelle** : le fond de plan est normalisé pour tenir dans la zone de dessin (le schéma n'est pas à l'échelle réelle). Les longueurs des tuyaux que vous tracez sont des longueurs de dessin : renseignez la **Longueur développée** de chaque tronçon pour les calculs, elle prime sur la géométrie.

## 8. Raccourcis clavier

| Raccourci | Action |
| --- | --- |
| `Ctrl + Entrée` | lancer le calcul |
| `Ctrl + Z` / `Ctrl + Y` | annuler / rétablir |
| `Suppr` | supprimer la sélection |
| `Échap` | annuler l'outil en cours |
| `Espace` + glisser | déplacer le plan |
| Molette | zoom |
