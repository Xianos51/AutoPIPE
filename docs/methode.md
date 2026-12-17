# Note de méthode

Ce document décrit les hypothèses, les équations et les références utilisées par AutoPIPE Web. Il constitue la justification de la note de calcul produite par l'application.

## 1. Périmètre

L'outil traite les réseaux de tuyauterie **en fluide incompressible** (eau, eau glycolée, fluide personnalisé) en régime **permanent**, sous les aspects :

1. hydraulique (débits, vitesses, pressions, pertes de charge, pompes) ;
2. thermique (températures, déperditions, puissances) ;
3. mécanique (épaisseur, contraintes, dilatation, supportage) selon **ASME B31.3**.

Les fluides compressibles (vapeur, gaz) et les régimes transitoires sont hors périmètre.

## 2. Hydraulique

### 2.1 Formulation

À chaque nœud `i`, on écrit la conservation de la masse :

```
Σ q_sortants − Σ q_entrants − injection_i = 0
```

Les inconnues sont les pressions absolues aux nœuds non contraints. Pour chaque élément, le débit est une fonction du potentiel moteur :

```
Δp⁺ = p_amont − p_aval + ρ·g·(z_amont − z_aval)
```

### 2.2 Loi d'écoulement

Pour un tuyau de diamètre intérieur `D`, de longueur `L`, de rugosité relative `ε/D` et de somme de singularités `ΣK` :

```
Δp = ( λ·L/D + ΣK ) · ρ·v²/2 ,   v = q / (ρ·A)
```

Le facteur de frottement `λ` est donné par la **corrélation de Churchill (1977)**, continue pour tous les régimes :

```
λ = 8·[ (8/Re)¹² + 1/(A + B)^1,5 ]^(1/12)
A = [ 2,457·ln( 1/((7/Re)^0,9 + 0,27·ε/D) ) ]^16
B = (37530/Re)^16
```

Cette formulation reproduit `λ = 64/Re` en laminaire et l'équation de Colebrook-White en turbulent rugueux.

Aux très faibles débits, la conductivité est bornée par la pente laminaire afin de garantir la stabilité numérique ; la borne est fixée à une vitesse de référence de 0,02 m/s (négligeable pour le dimensionnement).

### 2.3 Pompes

La courbe caractéristique est modélisée par une parabole passant par `H₀` (hauteur à débit nul) et `Q₀` (débit à hauteur nulle) :

```
H(Q) = H₀ · (1 − (Q/Q₀)²)
```

La loi de similitude est appliquée au rapport de vitesse `n` : `H ∝ n²`, `Q ∝ n`. Le rendement varie selon une parabole centrée sur 75 % du débit nominal. La puissance à l'arbre vaut `P = ρ·g·H·Q / η`.

Le NPSH disponible est calculé à l'aspiration :

```
NPSHd = (p_asp − p_vapeur)/(ρ·g) + v_asp²/(2·g)
```

La pression de vapeur saturante est estimée par la formule d'Antoine simplifiée (valable pour l'eau) ; elle est transposée aux mélanges glycolés, ce qui reste conservatif.

### 2.4 Vannes et clapets

La relation Kv normalisée est utilisée :

```
Δp[bar] = ( Q[m³/h] / Kv_eff )² · (ρ/ρ_eau)
```

avec `Kv_eff = Kv_max · f(ouverture)`, `f` linéaire ou égal pourcentage (`Kv = Kv_max·50^(ouverture−1)`). Les clapets interdisent le débit inverse.

### 2.5 Résolution

Le système non linéaire est résolu par **Newton-Raphson** avec :

- jacobien assemblé à partir des conductances tangentielles exactes `dq/dΔp` (vérifié par différences finies, erreur relative < 1e-9) ;
- recherche linéaire sur la norme L2 du résidu ;
- amortissement de Levenberg-Marquardt adaptatif et plafonnement du pas de pression ;
- critère de convergence : résidu maximal < 1e-7 × échelle des débits imposés.

Lorsque le réseau est **sur-contraint** (tous les débits imposés et courbe de pompe incompatible), le calcul bascule automatiquement en régime « débits imposés » : la pompe est traitée comme un élément à perte négligeable et la **hauteur réellement demandée** est comparée à la courbe, ce qui permet de conclure sur le dimensionnement.

## 3. Thermique

### 3.1 Transport le long d'un tuyau

Pour un tronçon de longueur `L`, de périmètre thermique `UA` (W/K) et de capacité `ṁ·cp` :

```
T_sortie = T_amb + (T_entrée − T_amb) · exp( −UA / (ṁ·cp) )
```

La résistance thermique linéique combine trois termes :

```
1/UA' = 1/(h_int·2π·r_int) + ln(r_iso/r_ext)/(2π·λ_iso) + 1/(h_ext·2π·r_iso)
```

avec `h_int ≈ 350 W/(m²·K)` (convection forcée), `h_ext ≈ 9 W/(m²·K)` (convection naturelle + rayonnement). L'épaisseur et la conductivité de l'isolation sont saisies par tronçon.

### 3.2 Échangeurs, terminaux et pompes

- Échangeur et terminal : `T_sortie = T_entrée + P/(ṁ·cp)`, avec `P` la puissance échangée (positive = apport au fluide).
- Chaudière / source de chaleur : même loi qu'un échangeur à puissance imposée (`P > 0`), avec une résistance hydraulique donnée par le débit et la perte de charge nominaux. Une puissance nulle ou négative est bloquante et signalée par le diagnostic.
- Batterie froide : échangeur à puissance négative (`P < 0`), utilisée pour refroidir l'eau glacée.
- Pompe : échauffement par les pertes internes `P_pertes = P_arbre·(1 − η)`.

### 3.3 Mélange aux nœuds

```
T_nœud = Σ (ṁ_i·cp_i·T_i) / Σ (ṁ_i·cp_i)   puis   T_nœud += P_nœud / Σ(ṁ·cp)
```

Le système est résolu par itérations de point fixe avec relaxation (0,7), la convergence étant atteinte lorsque le écart maximal de température entre deux itérations est inférieur à 1 mK.

### 3.4 Couplage

Deux boucles de couplage hydraulique → thermique sont exécutées : les propriétés du fluide (masse volumique, viscosité, `cp`, conductivité) sont interpolées à la température de chaque nœud, ce qui rend le calcul cohérent pour les réseaux chauds ou glacés.

## 4. Mécanique — ASME B31.3

### 4.1 Épaisseur minimale (§304.1.2)

```
t_m = P·Do / (2·(S·E·W + P·y)) + c
```

- `S` : contrainte admissible à la température de calcul (Tab. A-1) ;
- `E` : facteur de qualité de joint (1,0 sans soudure ; 0,85 soudé) ;
- `W` : facteur de réduction à chaud (1,0) ;
- `y` : coefficient du tableau 304.1.1 (0,4 pour les aciers ferritiques et austénitiques ≤ 482 °C) ;
- `c` : surépaisseur de corrosion (1,0 mm par défaut pour l'acier carbone en circuit fermé).

L'épaisseur disponible vaut `t_dispo = t_nominale·(1 − 12,5 %) − c`.

### 4.2 Contrainte durable (§302.3.5, équation 23a)

```
S_L = √[ ( |F_a|/A_p + P·Do/(4·t) )² + ( 0,75·i·M_A/Z )² ] ≤ S_h
```

`M_A` est le moment résultant dû au **poids** et à la **poussée de pression**, calculé par l'analyse de flexibilité.

### 4.3 Amplitude de contrainte de dilatation (équation 23b)

```
S_E = √[ (i·M_C/Z)² + 4·(i·M_T/Z)² ] ≤ S_A
S_A = f·(1,25·S_c + 0,25·S_h)
```

`M_C` et `M_T` sont les moments de flexion et de torsion issus du **cas thermique** ; `f = 1,0` (facteur d'amplitude admissible pour un nombre de cycles ≤ 7000).

### 4.4 Facteur d'intensification (App. D)

Pour un coude lisse :

```
h = t·R / r_m² ,  i = 0,9 / h^(2/3) ,  1 ≤ i ≤ 5
```

avec `R = 1,5·Do` (grand rayon) et `r_m` le rayon moyen. Les tés reçoivent un facteur majoré.

### 4.5 Analyse de flexibilité

Le modèle est discrétisé en éléments de poutre 3D (matrice de rigidité 12×12 : traction, torsion, flexion dans deux plans). Trois cas de charge indépendants sont assemblés et résolus :

| Cas | Charges | Usage |
| --- | --- | --- |
| Poids | charges réparties = masse acier + fluide + isolation | `M_A` (avec pression) |
| Thermique | déformation empêchée `E·A·α·ΔT` par élément | `M_C`, `M_T`, déplacements |
| Pression | poussée aux extrémités libres `P·A_i` | efforts axiaux |

Le supportage (ancrage 6 DDL, guide, butée axiale, patin, ressort) est appliqué par élimination des degrés de liberté bloqués. Une raideur de rappel très faible est ajoutée sur chaque degré de liberté afin de détecter les mécanismes : un déplacement aberrant signale un modèle sous-encré, que le diagnostic remonte explicitement.

**Validation** (tests automatisés) : pour un porte-à-faux chargé par son poids, le moment d'encastrement et la flèche calculés sont à moins de 2 % des valeurs analytiques `w·L²/2` et `w·L⁴/(8·E·I)`. La dilatation libre `α·L·ΔT` et l'effort axial `E·A·α·ΔT` d'un tuyau bi-encré sont également vérifiés.

### 4.6 Portées de supportage

Les portées maximales recommandées suivent les tables usuelles par DN pour une tuyauterie remplie d'eau (MSS SP-58). Une portée supérieure à la valeur recommandée est signalée en réserve, au-delà de 102 % en non-conformité.

## 5. Diagnostic

Le moteur de règles confronte les résultats aux critères suivants :

| Code | Critère |
| --- | --- |
| `LIMITE_PRESSION` | au moins une condition limite de pression |
| `DONNEES_MANQUANTES` | courbe de pompe, débit/ΔP des terminaux, températures, pression de calcul |
| `NOEUD_ISOLE` | points non raccordés |
| `VITESSE_HAUTE` | vitesse > 3 m/s (paramétrable) |
| `VITESSE_ASPIRATION` | vitesse d'aspiration > 1,5 m/s |
| `NPSH` | NPSHd < NPSHr (erreur) ou marge < 0,5 m (avertissement) |
| `DEPRESSION` | pression relative < −50 kPa |
| `PERTE_LINEAIRE` | perte de charge > 0,5 kPa/m |
| `DESEQUILIBRE` | débit d'un terminal hors de 80–120 % du débit de conception |
| `POMPE_DEBIT` / `POMPE_BUTEE` | point de fonctionnement hors plage |
| `CHUTE_TEMPERATURE` | écart > 5 K sur un tronçon |
| `BILAN_THERMIQUE` | écart > 10 % entre puissance produite et émise |
| `B313_EPAISSEUR`, `B313_DUREE`, `B313_DILATATION`, `B313_PORTEE` | vérifications mécaniques |
| `INSTABILITE` | modèle de flexibilité sous-encré |

Chaque écart est assorti d'une recommandation d'action.

## 6. Validation numérique

Les tests du dossier `tests/` vérifient :

- conservation de la masse et loi quadratique ;
- point de fonctionnement sur la courbe de pompe ;
- équilibre énergétique global ;
- comparaison analytique de la poutre (moment, flèche) ;
- dilatation libre et effort axial empêché ;
- formule d'épaisseur et facteur d'intensification ;
- conversions d'unités et propriétés des fluides ;
- décompression DEFLATE et extraction PDF.

## 7. Références

- **ASME B31.3** — *Process Piping*, édition 2018 : §302.3.5, §304.1.2, Annexe D, Tableau A-1.
- **MSS SP-58** — *Pipe Hangers and Supports — Materials, Design and Manufacture*.
- **NF EN ISO 9906** — *Pompes rotodynamiques — Essais de réception hydrauliques*.
- **Crane TP-410** — *Flow of Fluids Through Valves, Fittings and Pipe*.
- **Idelchik** — *Handbook of Hydraulic Resistance*.
- **Churchill, S.W. (1977)** — *Friction factor equation spans all fluid-flow regimes*, Chemical Engineering.
- **Wood, D.J. & Charles, C.O.A. (1972)** — *Hydraulic network analysis using linear theory*, Journal of the Hydraulics Division, ASCE.
- **Incropera & DeWitt** — *Fundamentals of Heat and Mass Transfer*.
