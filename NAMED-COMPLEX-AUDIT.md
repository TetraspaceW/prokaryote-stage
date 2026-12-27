# Named metabolic complexes

This audit covers the [default catalog](js/chem.js#L35) on `codex/named-complex-audit` ([PR #38](https://github.com/TetraspaceW/prokaryote-stage/pull/38), based on `codex/clade-audits`).

**58 curated reactions out of 977.** Removing 16 duplicate declarations left 54 distinct entries on the base branch. This change retains 44, removes 10 and adds 14. The hydrogen-producing reverse of methanogenesis still lacks a biological example and remains procedural.

**Choose the machinery players will recognize from the reaction.** Keep a familiar chain or complex name when it captures the whole reaction. Glucose plus oxygen is the textbook case for **Aerobic respiratory chain**. Naming a particular terminal oxidase would imply a choice the equation leaves open. Use a signature enzyme when it identifies the reaction directly, as **Nitrite oxidoreductase** does for nitrite oxidation. Specify a donor when a biologist would not infer it from the name. Only individually attributed reactions receive curated names.

**Choose the most familiar group the evidence supports.** Use “prokaryotes” for widespread traits across both domains. Use Bacteria, Archaea or a narrower scientific name when the trait is concentrated there. For specialist routes, prefer a familiar example such as *Escherichia coli* when it performs the relevant chemistry. The group identifies the biological machinery. Exact yields, representative substrates and omitted cofactors are features of the game model.

<a id="proposed-catalog"></a>
## Catalog changes

The 54 rows compare the base branch with this PR. **Bold** marks differences. A dash in the new group column means the name is generated from the formula and receives no discovery bonus. [See the constituent reactions](#constituent-reactions-behind-removed-attributions).

| Key | Previous name | New name | Previous “Found in” group | New “Found in” group | Wikipedia page | Why |
|---|---|---|---|---|---|---|
| `glc+o2>co2+h2o` | Aerobic respiratory chain | Aerobic respiratory chain | Escherichia coli | **Bacteria** | [Electron transport chain](https://en.wikipedia.org/wiki/Electron_transport_chain) | Aerobic respiration is widespread across bacterial lineages. Glucose represents a respiratory fuel in this balance. |
| `co2+h2>ch4+h2o` | Methyl-CoM reductase | Methyl-CoM reductase | Methanocaldococcus | **Methanobacteriales** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Hydrogen-driven CO₂ reduction is characteristic of this order, which includes the common gut methanogen Methanobrevibacter smithii. |
| `glc>ace` | Homoacetic fermentase | **Homoacetogenic complex** | Moorella thermoacetica | Moorella thermoacetica | [Acetogenesis](https://en.wikipedia.org/wiki/Acetogenesis) | Carbon fixation recovers CO₂ from glucose breakdown to yield a third acetate. |
| `ch4+no3>co2+h2o+n2` | Denitrifying methane oxidase | **Methane nitrate oxidoreductase** | Methylomirabilis | **—** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | This community balance combines nitrate reduction by Methanoperedens with nitrite use by Methylomirabilis. |
| `ch4+so4>co2+h2o+h2s` | Reverse methanogenase | **Methane sulfate oxidoreductase** | ANME archaea | **—** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Anaerobic methane-oxidizing archaea and sulfate-reducing bacteria share the reaction. |
| `ch4+no2>co2+h2o+n2` | Methane nitrite oxidoreductase | **Nitrite-dependent methane oxidation chain** | — | **Candidatus Methylomirabilis** | [Methane monooxygenase](https://en.wikipedia.org/wiki/Methane_monooxygenase) | Internally generated oxygen activates methane. The nitrogen substrate is nitrite. |
| `ch4+no3>co2+h2o+no2` | Methane nitrate oxidoreductase | **Methane–nitrate respiratory chain** | — | **Candidatus Methanoperedens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Nitrate reduction to nitrite is documented in Candidatus Methanoperedens nitroreducens. |
| `ch4+no3>co2+h2o+nh3` | Methane nitrate oxidoreductase | **Methane-dependent nitrate ammonifier** | — | **Candidatus Methanoperedens nitroreducens** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The proposed ammonifying branch reduces nitrite further. Evidence for this endpoint is narrower. |
| `fe2+h2o+so4>fe3+h2s` | Iron sulfate oxidoreductase | **Iron–sulfate respiratory chain** | — | **Candidatus Desulfofervidus** | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Environmental iron represents electron transfer from a methane-oxidizing partner. Direct use of dissolved ferrous iron remains unverified. |
| `h2+so4>h2o+h2s` | Sulfate reductase | **Hydrogen–sulfate respiratory chain** | Desulfovibrio | Desulfovibrio | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Hydrogen supplies the electrons for sulfate reduction to sulfide. |
| `ace+so4>co2+h2o+h2s` | Acetate–sulfate reductase | **Acetate–sulfate respiratory chain** | Desulfobacter | Desulfobacter | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Complete acetate oxidation supplies electrons for sulfate respiration. |
| `glc+so4>co2+h2o+h2s` | Sulfate respiratory chain | **Glucose sulfate oxidoreductase** | Desulfotomaculum | **—** | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Glucose use occurs in Desulfotomaculum, but complete oxidation to CO₂ needs strain-level evidence. |
| `fa+so4>co2+h2o+h2s` | Fatty acid–sulfate reductase | **Fatty acid–sulfate respiratory chain** | Desulfococcus | Desulfococcus | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Fatty acid breakdown supports sulfate reduction. Palmitate represents the lipid pool. |
| `h2s+no3>h2o+n2+so4` | Sulfide–nitrate oxidase | **Sulfide denitrification chain** | Thiomargarita | **Thiobacillus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Sulfide supplies electrons and nitrogen leaves as N₂. |
| `nh3+o2>h2o+no2` | Ammonia oxidation pathway | **Ammonia oxidation chain** | Nitrosopumilus | **Nitrosomonas** | [Nitrification](https://en.wikipedia.org/wiki/Nitrification) | This textbook ammonia oxidizer releases nitrite. Nitrosomonas europaea is a well-studied example. |
| `no2+o2>no3` | Nitrite oxidoreductase | Nitrite oxidoreductase | Nitrospira | **Nitrobacter** | [Nitrite oxidoreductase](https://en.wikipedia.org/wiki/Nitrite_oxidoreductase) | This familiar nitrite oxidizer illustrates the second step of nitrification. |
| `nh3+o2>h2o+no3` | Complete nitrification | **Comammox respiratory chain** | Nitrospira | **Nitrospira inopinata** | [Comammox](https://en.wikipedia.org/wiki/Comammox) | Complete nitrification occurs in a subset of Nitrospira. This species carries out both steps. |
| `nh3+no2>h2o+n2` | Anammox pathway | **Anammox complex** | Brocadia | **Candidatus Brocadiia** | [Anammox](https://en.wikipedia.org/wiki/Anammox) | This class includes multiple anammox genera, including Brocadia and Scalindua. |
| `h2+no3>h2o+no2` | Nitrate reductase | **Hydrogen-dependent nitrate reductase** | Paracoccus | **Escherichia coli** | [Nitrate reductase](https://en.wikipedia.org/wiki/Nitrate_reductase) | Its hydrogenases support nitrate reduction to nitrite. The ammonium endpoint requires a further reduction step. |
| `co2+h2o+h2s>glc+so4` | Purple sulfur photosystem | Purple sulfur photosystem | Allochromatium | **Chromatiaceae** | [Purple sulfur bacteria](https://en.wikipedia.org/wiki/Purple_sulfur_bacteria) | Purple sulfur bacteria in this family use light and sulfide to fix carbon. The model includes oxidation of stored sulfur to sulfate. |
| `co2+h2>glc+h2o` | Reverse Krebs complex | Reverse Krebs complex | Chlorobium | **Chlorobiaceae** | [Reverse Krebs cycle](https://en.wikipedia.org/wiki/Reverse_Krebs_cycle) | The reverse citric acid cycle is characteristic of green sulfur bacteria. The electron donor varies among species. |
| `glc+nh3>aa+h2o` | Transaminase | Transaminase | nearly all cells | **prokaryotes** | [Amino acid synthesis](https://en.wikipedia.org/wiki/Amino_acid_synthesis) | Both domains make amino acids from central carbon intermediates and assimilated nitrogen. Alanine represents the amino acid pool. |
| `co2+h2+nh3>aa+h2o` | Reductive aminase | **Ammonia–amino acid reductase** | Methanococcus | **—** | [Alanine dehydrogenase](https://en.wikipedia.org/wiki/Alanine_dehydrogenase) | Autotrophic growth supplies carbon skeletons for amino acids. The alanine balance groups several steps. |
| `ace+o2>co2+h2o` | Acetate oxidase | Acetate oxidase | Pseudomonas | **Escherichia coli** | [Citric acid cycle](https://en.wikipedia.org/wiki/Citric_acid_cycle) | This familiar example respires acetate through acetyl-CoA and the citric acid cycle. |
| `aa+o2>co2+h2o+nh3` | Amino acid oxidase | Amino acid oxidase | Pseudomonas | **Escherichia coli** | [L-amino-acid oxidase](https://en.wikipedia.org/wiki/L-amino-acid_oxidase) | This species can use alanine as a carbon or nitrogen source. The model combines deamination with aerobic oxidation. |
| `glc+no3>co2+h2o+n2` | Nitrate respiratory chain | **Glucose denitrification chain** | Pseudomonas | **Pseudomonas aeruginosa** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | This species uses glucose during anaerobic nitrate respiration and can complete denitrification. |
| `ace+no3>co2+h2o+n2` | Acetate nitrate oxidoreductase | **Acetate denitrification chain** | — | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Acetate supports nitrate respiration with loss of fixed nitrogen as N₂. |
| `ace+no3>co2+h2o+nh3` | Acetate nitrate oxidoreductase | **Acetate-dependent nitrate ammonifier** | — | **Geobacter lovleyi** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The same donor and acceptor yield ammonium, retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | Acetate dehydrogenase | **Reverse Wood–Ljungdahl complex** | — | **Thermacetogenium phaeum** | [Wood–Ljungdahl pathway](https://en.wikipedia.org/wiki/Wood–Ljungdahl_pathway) | The pathway runs in reverse during acetate oxidation while a partner removes hydrogen. |
| `fe3>fe2+h2o+o2` | Rust lyase | **Oxygenic photosynthetic electron transport chain** | — | **Cyanobacteria** | [Photosystem](https://en.wikipedia.org/wiki/Photosystem) | Photosystems II and I transfer electrons from water to ferredoxin. The game represents reduction of the carrier with Fe³⁺ → Fe²⁺. |
| `fe2+h2o>fe3+h2` | Iron dehydrogenase | **Ferredoxin-dependent hydrogenase** | — | **Synechocystis** | [Hydrogenase](https://en.wikipedia.org/wiki/Hydrogenase) | Reduced ferredoxin supplies electrons for H₂ production. Fe²⁺ → Fe³⁺ represents oxidation of the carrier. |
| `h2o>h2+o2` | Photosystem II core | **Water dehydrogenase** | Cyanobacteria | **—** | [Photosystem II](https://en.wikipedia.org/wiki/Photosystem_II) | Photosystem II splits water and a hydrogenase produces H₂. The combined balance stays procedural. |
| `glc+h2o>co2+h2` | Dark-fermentation hydrogenase | **Glucose dehydrogenase** | Thermotoga | **—** | [Dark fermentation](https://en.wikipedia.org/wiki/Dark_fermentation) | Dark fermentation identifies the source of H₂. Thermotoga yields four H₂ per glucose in its acetate-producing route, while the model yields twelve. |
| `glc>ch4+co2` | Methanogenic consortium chain | **Glucose lyase** | anaerobic digesters | **—** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | This digester balance spans fermenters that break down sugar and methanogens that consume their products. |
| `aa+h2o>ch4+co2+nh3` | Methanogenic consortium chain | **Amino acid lyase** | anaerobic digesters | **—** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Amino acid fermenters release ammonia. Methanogens use the fermentation products. |
| `aa+h2o>ace+nh3` | Stickland complex | **Alanine fermentation complex** | Clostridium sporogenes | **Acetobacterium woodii** | [Acetogenesis](https://en.wikipedia.org/wiki/Acetogenesis) | This acetogen ferments alanine to acetate and ammonium using a single amino acid substrate. |
| `ace>co2+fa+h2o` | Acetate lyase | **Acetate-fed fatty acid synthase** | — | **Bacteria** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Most bacteria use type II fatty acid synthesis. Escherichia coli illustrates the acetate supply route. |
| `glc>co2+fa+h2o` | Glucose lyase | **Glucose-fed fatty acid synthase** | — | **Bacteria** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | The same bacterial machinery can use acetyl-CoA derived from sugars. Escherichia coli illustrates the glucose route. |
| `co2+glc+nh3+pho>h2o+nuc` | Purine synthesis pathway | Purine synthesis pathway | Escherichia coli | **prokaryotes** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | De novo purine synthesis is widespread in both domains. The model uses AMP to represent nucleotides. |
| `h2o+nuc>ace+co2+nh3+pho` | Purine fermentase | **Nucleotide fermentation complex** | Clostridium purinilyticum | **Peptococcus prevotii** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | [Reece et al.](https://pubmed.ncbi.nlm.nih.gov/993787/) measured fermentation of adenosine, adenine and ribose. The game assumes AMP dephosphorylation and represents both acetate and butyrate as acetate. |
| `h2o+nuc+o2>co2+nh3+pho` | Purine oxidation chain | **Nucleotide oxidase** | Bacillus subtilis | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | Bacillus subtilis uses purines, but complete aerobic mineralization of the modeled nucleotide needs confirmation. |
| `glc+no3>co2+h2o+n2o` | Truncated denitrification chain | **Truncated glucose denitrification chain** | Agrobacterium | **Agrobacterium fabrum** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Strain C58 illustrates truncated denitrification. The N₂O endpoint depends on the strain. |
| `fe2+h2o+no3>fe3+n2` | Nitrate-dependent iron oxidase | **Iron–nitrate respiratory chain** | Acidovorax | **Pseudogulbenkiania sp. strain 2002** | [Iron-oxidizing bacteria](https://en.wikipedia.org/wiki/Iron-oxidizing_bacteria) | [Growing cultures of strain 2002](https://pubmed.ncbi.nlm.nih.gov/16391108/) reduced nitrate to gaseous products. The game uses N₂ as the endpoint and omits N₂O. [Chemical oxidation by nitrite](https://pubmed.ncbi.nlm.nih.gov/29676145/) may contribute to the overall reaction. |
| `fe3+nh3>fe2+h2o+n2` | Feammox complex | **Ammonia rust oxidoreductase** | Acidimicrobium A6 | **—** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | The balance ends in N₂. Strain A6 produces nitrite, so its attribution does not fit here. |
| `fe3+nh3>fe2+h2o+no2` | Ammonia rust oxidoreductase | **Nitrite-forming Feammox complex** | — | **Acidimicrobiaceae sp. strain A6** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | A6 produces nitrite during iron-dependent ammonium oxidation. The evidence is specific to this strain. |
| `ch4+fe3>co2+fe2+h2o` | Iron-dependent methane oxidase | Iron-dependent methane oxidase | Methanoperedens | **Candidatus Methanoperedens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Iron-reducing members of this genus oxidize methane without oxygen. |
| `fe2+h2o+no3>fe3+no2` | Iron nitrate oxidoreductase | **Iron-dependent nitrate reductase** | — | **Pseudogulbenkiania sp. strain 2002** | [Iron-oxidizing bacteria](https://en.wikipedia.org/wiki/Iron-oxidizing_bacteria) | Washed cells reduced nitrate to nitrite with Fe²⁺. The assay leaves growth on this reaction alone unverified. |
| `fe2+h2o+no2>fe3+n2` | Iron nitrite oxidoreductase | **Iron–nitrite respiratory chain** | — | **Pseudogulbenkiania sp. strain 2002** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | The attribution is inferred from the transient nitrite observed as strain 2002 reduced nitrate to N₂ with Fe²⁺. The experiment started with nitrate. |
| `fa+h2o>ace+h2` | Syntrophic beta-oxidation | **Syntrophic beta-oxidation chain** | Syntrophomonas | Syntrophomonas | [Beta oxidation](https://en.wikipedia.org/wiki/Beta_oxidation) | The chain releases acetate and hydrogen. A partner removes hydrogen. |
| `nh3+o2>h2o+n2o` | Nitrifier denitrification | **Nitrifier denitrification chain** | Nitrosomonas | Nitrosomonas | [Nitrification](https://en.wikipedia.org/wiki/Nitrification) | The name identifies the chain that produces N₂O. |
| `ace+fe3>co2+fe2+h2o` | Iron respiratory chain | **Acetate–iron respiratory chain** | Geobacter | Geobacter | [Geobacter](https://en.wikipedia.org/wiki/Geobacter) | Acetate supplies electrons for iron reduction. |
| `fe3+glc>co2+fe2+h2o` | Glucose–rust respiratory chain | **Glucose–iron respiratory chain** | Rhodoferax ferrireducens | Rhodoferax ferrireducens | [Rhodoferax ferrireducens](https://en.wikipedia.org/wiki/Rhodoferax_ferrireducens) | Distinguish glucose from acetate and use iron consistently. |
| `h2+no3>h2o+n2` | Denitrification chain | **Hydrogen denitrification chain** | Paracoccus | Paracoccus | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Hydrogen supplies electrons for complete denitrification. |
| `h2+no3>h2o+nh3` | Nitrate ammonifier | **Hydrogen-dependent nitrate ammonifier** | Wolinella | Wolinella | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | Hydrogen supplies electrons for the ammonium branch. |

## Constituent reactions behind removed attributions

All 10 removals are covered below. **Added** marks newly curated reactions. A **proxy** is an unattributed, generated reaction. Counts multiply the smallest integer balances, including water.

### Routes with independently attributed steps

These pairs reproduce the net balance. A cell or community still needs access to the intermediate and enough energy.

| Parent losing its example | First complex | Second complex | What cancels and why it matters |
|---|---|---|---|
| `aa+h2o>ch4+co2+nh3` | 1 × Alanine fermentation complex · `aa+h2o>ace+nh3` · renamed · Acetobacterium woodii | 3 × Acetoclastic complex · `ace>ch4+co2` · existing · Methanosarcina | Two alanines yield three acetates and two ammonia. The methanogen converts the three acetates into three methane and three CO₂. |
| `glc>ch4+co2` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Acetoclastic complex · `ace>ch4+co2` · existing · Methanosarcina | Three acetates pass from the fermenter to the methanogen. |
| `glc+so4>co2+h2o+h2s` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Acetate–sulfate respiratory chain · `ace+so4>co2+h2o+h2s` · existing · Desulfobacter | Three acetates pass to the sulfate reducer. This is one possible community route. |
| `co2+h2+nh3>aa+h2o` | 1 × Reverse Krebs complex · `co2+h2>glc+h2o` · existing · Chlorobiaceae | 1 × Transaminase · `glc+nh3>aa+h2o` · existing · prokaryotes | One glucose cancels, giving two parent balances. Carbon fixation and assimilation can occur in one cell. |
| `glc+h2o>co2+h2` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Reverse Wood–Ljungdahl complex · `ace+h2o>co2+h2` · **added** · Thermacetogenium phaeum | Three acetate oxidations yield twelve H₂. This alternative needs a hydrogen sink in nature. It does not establish that yield for Thermotoga. |
| `ch4+no3>co2+h2o+n2` | 2 × Methane–nitrate respiratory chain · `ch4+no3>co2+h2o+no2` · **added** · Candidatus Methanoperedens | 1 × Nitrite-dependent methane oxidation chain · `ch4+no2>co2+h2o+n2` · **added** · Candidatus Methylomirabilis | Eight nitrites cancel. [Both partners consume methane](https://journals.asm.org/doi/10.1128/AEM.00124-19). |
| `fe3+nh3>fe2+h2o+n2` | 1 × Nitrite-forming Feammox complex · `fe3+nh3>fe2+h2o+no2` · **added** · Acidimicrobiaceae sp. strain A6 | 1 × Anammox complex · `nh3+no2>h2o+n2` · existing · Candidatus Brocadiia | One nitrite cancels. Each step consumes one ammonia. [Coupling is documented](https://www.sciencedirect.com/science/article/abs/pii/S0960852424000361). |
| `ch4+so4>co2+h2o+h2s` | 1 × Iron-dependent methane oxidase · `ch4+fe3>co2+fe2+h2o` · existing · Candidatus Methanoperedens | 1 × Iron–sulfate respiratory chain · `fe2+h2o+so4>fe3+h2s` · **added** · Candidatus Desulfofervidus | Eight Fe²⁺ and eight Fe³⁺ cancel. These examples illustrate the two game roles. The actual partnership can transfer electrons directly. Both game steps cost ATP at 25 °C. |
| `h2o>h2+o2` | 1 × Oxygenic photosynthetic electron transport chain · `fe3>fe2+h2o+o2` · **added** · Cyanobacteria | 2 × Ferredoxin-dependent hydrogenase · `fe2+h2o>fe3+h2` · **added** · Synechocystis | Four Fe³⁺ and four Fe²⁺ cancel, leaving 2 H₂O → 2 H₂ + O₂. Both steps can take place in one cell. |
| `h2o+nuc+o2>co2+nh3+pho` | 1 × Nucleotide fermentation complex · `h2o+nuc>ace+co2+nh3+pho` · renamed · Peptococcus prevotii | 15 × Acetate oxidase · `ace+o2>co2+h2o` · existing · Escherichia coli | Fifteen acetates cancel, giving two parent balances. [Aerobic purine catabolism](https://link.springer.com/article/10.1007/s44351-025-00025-7) can instead proceed through urate. |

### Alternative route with unresolved biology

| Parent losing its example | First complex | Second complex | What cancels and why it matters |
|---|---|---|---|
| `ch4+so4>co2+h2o+h2s` | 1 × `ch4+h2o>co2+h2` · proxy | 1 × Hydrogen–sulfate respiratory chain · `h2+so4>h2o+h2s` · existing · Desulfovibrio | Four H₂ cancel. The [observed partnership](https://www.nature.com/articles/nature15512) can transfer electrons directly. Do not attribute H₂ release to the archaea. |

### Gaps requiring chemistry changes

Splitting nucleotide fermentation into **AMP nucleosidase**, **Purine fermentation complex** and **Ribose phosphate catabolic chain** would require adenine and ribose phosphate. [Escherichia coli](https://link.springer.com/article/10.1007/s44351-025-00025-7) illustrates the cleavage step. The game currently releases phosphate in the overall reaction.

Two other routes need changes to represent the biology directly. Methane oxidation with sulfate needs **Reverse methanogenesis** and **Sulfate reduction** complexes linked by electron transfer. A faithful *Thermotoga* route needs a **Glucose fermentation complex** producing two acetate, two CO₂ and four H₂ per glucose. The unique-balance rule cannot select that ratio.

<details>
<summary>Evidence and implementation notes for the catalog changes</summary>

## Evidence for attribution choices

- **Prokaryotes.** Comparative surveys document the distribution of [amino acid biosynthesis](https://link.springer.com/article/10.1186/gb-2008-9-6-r95) and [purine biosynthesis](https://academic.oup.com/gbe/article/11/4/1235/5345563) across Bacteria and Archaea. Individual pathways and dependencies vary.
- **Bacteria.** Surveys support the breadth of [oxygen respiration](https://www.nature.com/articles/nrmicro2970) and [type II fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9260719/). The glucose and acetate balances illustrate different ways to supply the shared machinery.
- **Alanine fermentation.** [Acetobacterium woodii](https://journals.asm.org/doi/10.1128/aem.02023-18) produced acetate and ammonium during growth on alanine. The model idealizes the measured yields as three acetates and two ammonia per two alanines. [Stickland fermentation](https://portlandpress.com/biochemj/article-pdf/29/2/288/790723/bj0290288.pdf) requires paired amino acid substrates.
- **Escherichia coli.** Evidence covers [acetate consumption](https://pmc.ncbi.nlm.nih.gov/articles/PMC6304666/), [alanine use](https://journals.asm.org/doi/full/10.1128/ecosalplus.3.4.7), [lipids from glucose](https://pmc.ncbi.nlm.nih.gov/articles/PMC6589753/) and [hydrogen oxidation coupled to nitrate reduction](https://pubmed.ncbi.nlm.nih.gov/11506918/). The last study found no corresponding coupling to nitrite.
- **Nitrogen metabolism.** [Nitrosomonas](https://pubmed.ncbi.nlm.nih.gov/11318035/) and [Nitrobacter](https://pubmed.ncbi.nlm.nih.gov/3733717/) illustrate successive steps. [Nitrospira inopinata](https://pubmed.ncbi.nlm.nih.gov/28847001/) performs both. [Candidatus Brocadiia](https://www.sciencedirect.com/science/article/pii/S0723202021000953) groups anammox bacteria. [Pseudomonas aeruginosa](https://pubmed.ncbi.nlm.nih.gov/6404887/) and [Agrobacterium fabrum](https://pubmed.ncbi.nlm.nih.gov/33206969/) illustrate different denitrification endpoints.
- **Carbon metabolism.** [Hydrogen-consuming methanogens](https://pmc.ncbi.nlm.nih.gov/articles/PMC6546324/), [purple sulfur bacteria](https://doi.org/10.1111/1462-2920.16591) and [green sulfur bacteria](https://pmc.ncbi.nlm.nih.gov/articles/PMC2975208/) illustrate the group-level choices for methane production and anoxygenic carbon fixation.
- **Nitrogen fixation.** The game retains **Nitrogenase** and *Azotobacter* for `h2+n2>nh3`. The energy discrepancy is a separate issue. [Nitrogenase](https://journals.asm.org/doi/10.1128/mr.44.3.449-467.1980) consumes ATP and releases hydrogen.

## Why the combined reactions remain procedural

- [Photosystem II](https://pmc.ncbi.nlm.nih.gov/articles/PMC2614092/) releases electrons and protons. Hydrogen production requires additional machinery.
- [Thermotoga fermentation](https://www.sciencedirect.com/science/article/pii/S0360319919302563) retains carbon in organic acids.
- [Acidovorax experiments](https://pubmed.ncbi.nlm.nih.gov/25612223/) leave a role for cosubstrates and chemical oxidation. [Direct electron transfer](https://www.nature.com/articles/nature15512) can couple methane oxidation to sulfate reduction without a hydrogen intermediate.

## Newly curated reactions

For nitrogen respiration, distinguish chains by their electron donor and nitrogen product. [Nitrous oxide reductase](https://pubmed.ncbi.nlm.nih.gov/37737639/) completes N₂ formation. Ammonifying nitrite reductase makes ammonium. Both routes include earlier steps. The [Methanoperedens model](https://pmc.ncbi.nlm.nih.gov/articles/PMC4683180/) proposes separate nitrate and nitrite reductases.

| Existing key | Name and evidence | Why it matters |
|---|---|---|
| `fe3>fe2+h2o+o2` | **Oxygenic photosynthetic electron transport chain**, [Cyanobacteria](https://academic.oup.com/femsre/article/doi/10.1093/femsre/fuag030/8734846) | The two photosystems reduce ferredoxin using light and electrons from water. Carbon fixation is a separate use of that reducing power. |
| `fe2+h2o>fe3+h2` | **Ferredoxin-dependent hydrogenase**, [Synechocystis sp. PCC 6803](https://pubmed.ncbi.nlm.nih.gov/24311779/) | The bidirectional NiFe hydrogenase can accept electrons from ferredoxin or flavodoxin. The game uses its iron pools as a proxy for the carrier. These studies do not establish direct use of environmental iron for either reaction. |
| `fe2+h2o+so4>fe3+h2s` | **Iron–sulfate respiratory chain**, [Candidatus Desulfofervidus](https://pubmed.ncbi.nlm.nih.gov/40845095/) | The measured ANME-1 partnership conducts electrons through redox-active material consistent with multiheme cytochromes. The game substitutes its existing iron pools. |
| `ch4+no2>co2+h2o+n2` | **Nitrite-dependent methane oxidation chain**, [Methylomirabilis](https://journals.asm.org/doi/10.1128/AEM.00124-19) | The example moved here from the nitrate reaction. |
| `fe3+nh3>fe2+h2o+no2` | **Nitrite-forming Feammox complex**, [Acidimicrobiaceae sp. A6](https://journals.asm.org/doi/10.1128/AEM.02029-18) | The A6 attribution moved here. Keep a descriptive label until the catalyst is established. The model charges energy at 25 °C, so review its energetics separately. |
| `ch4+no3>co2+h2o+no2` | **Methane–nitrate respiratory chain**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | This branch supplies nitrite to the methane oxidizer above. Together the two reactions explain the community balance. |
| `ace>co2+fa+h2o` | **Acetate-fed fatty acid synthase**, [E. coli fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) | Prioritize the reaction already used for membrane growth. |
| `glc>co2+fa+h2o` | **Glucose-fed fatty acid synthase**, [bacterial type II fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9260719/) | Both routes group precursor supply with fatty acid synthesis. Their exact yields are model balances. |
| `ace+no3>co2+h2o+n2` | **Acetate denitrification chain**, [Paracoccus denitrificans](https://ir.lib.nycu.edu.tw/server/api/core/bitstreams/7559d3ce-103f-4573-afdc-155d90c33667/content) | Connects the starting acetogen's product to nitrate respiration and nitrogen loss. |
| `ace+no3>co2+h2o+nh3` | **Acetate-dependent nitrate ammonifier**, [Geobacter lovleyi](https://pmc.ncbi.nlm.nih.gov/articles/PMC4579468/) | The distinct name highlights that this branch retains fixed nitrogen. |
| `ace+h2o>co2+h2` | **Reverse Wood–Ljungdahl complex**, [Thermacetogenium phaeum](https://journals.asm.org/doi/10.1128/jb.187.10.3471-3476.2005) | Reverse of the starter's Wood–Ljungdahl reaction. The bacterium performs this half while a partner removes hydrogen. The game charges energy at 25 °C. |
| `ch4+no3>co2+h2o+nh3` | **Methane-dependent nitrate ammonifier**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Qualify as the ammonium branch. Nitrite is also a major endpoint. |
| `fe2+h2o+no3>fe3+no2` | **Iron-dependent nitrate reductase**, [strain 2002](https://www.sciencedirect.com/science/article/pii/S0016703713003207) and [nitrite endpoint](https://journals.asm.org/doi/10.1128/aem.72.1.686-694.2006) | Washed cells reduced nitrate to nitrite with Fe²⁺. The assay leaves growth on this reaction alone unverified. |
| `fe2+h2o+no2>fe3+n2` | **Iron–nitrite respiratory chain**, [strain 2002](https://www.sciencedirect.com/science/article/pii/S0016703713003207) | Two runs of Iron-dependent nitrate reductase supply the two nitrites consumed by one run of this chain. Together they reproduce the Iron–nitrate respiratory chain. [Mixed cultures supplied with nitrite](https://goldschmidtabstracts.info/2025/26818.pdf) support biological iron oxidation at low nitrite levels. Growth of strain 2002 on nitrite alone remains unverified. |

## Why prioritize acetate for palmitate?

Both acetate and glucose can supply acetyl-CoA. Use **Acetate-fed fatty acid synthase** and **Glucose-fed fatty acid synthase** to distinguish the two precursor routes. The [type II system](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) uses activated intermediates and reducing equivalents that the game combines into a net balance.

| Modeled inputs | Modeled products | Recommendation |
|---|---|---|
| 23 acetate | 2 palmitate + 14 CO₂ + 14 H₂O | Name first. The model oxidizes some carbon to supply reducing power. |
| 23 glucose | 6 palmitate + 42 CO₂ + 42 H₂O | The glucose route includes the conversion of sugar into precursors. |

[Built-in membrane synthesis](js/cell.js#L414) uses acetate when a cell is short of fatty acids. It releases excess energy as heat. A separately installed complex using the same key can earn ATP under the general reaction rules. Keep these cases distinct when reviewing the energy budget.

## How the names were chosen

- **Keep familiar names.** Beta-oxidation chain, Reverse Krebs complex and Glyoxylate shunt each describe more of the modeled route than [acyl-CoA dehydrogenase](https://www.kegg.jp/entry/eco%3Ab0221), [ATP citrate lyase](https://journals.asm.org/doi/10.1128/AEM.02473-10) or isocitrate lyase alone.
- **Keep the defining distinction.** Anammox combines ammonium with nitrite. [Comammox](https://www.nature.com/articles/nature16461) oxidizes ammonia all the way to nitrate in one organism. The two names tell players which chemistry to expect.
- **Name the direction when it matters.** The starting acetogen and the acetate oxidizer share [acetyl-CoA synthase](https://pubs.acs.org/achre4/article/37/10/775/3453492/Unraveling-the-Structure-and-Mechanism-of-Acetyl). Wood–Ljungdahl complex and Reverse Wood–Ljungdahl complex distinguish which way carbon flows.
- **Keep examples separate from display names.** An organism can illustrate one step without demonstrating the full balance. Leave “Found in” empty for a community balance or an unverified example.

Purine utilization alone does not establish the fate of ribose. Complete glucose oxidation by the named [Desulfotomaculum strains](https://pmc.ncbi.nlm.nih.gov/articles/PMC4149029/) also needs confirmation.

## Implementation impact

- All 977 balances and energy values are unchanged. The [catalog](js/chem.js#L36) rejects duplicate keys and missing examples. Unattributed reactions use generated labels, which can repeat.
- [Discovery](js/parts.js#L43) gives curated reactions 20 times the base weight. [Genome generation](js/species.js#L91) gives them 32 times the weight in one selection step and [restricts the initial power pool](js/species.js#L155) to curated reactions. Catalog membership can change seeded worlds.
- [Regression tests](tests/named-complexes.test.mjs) check catalog membership and eleven constituent balances. Energy modeling remains a separate issue. At 25 °C the nitrogen fixation balance and both installed lipid synthesis routes can still supply energy. Built-in membrane synthesis dissipates the surplus.

</details>
