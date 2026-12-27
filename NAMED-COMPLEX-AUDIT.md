# Named metabolic complexes

This audit covers the [default catalog](js/chem.js#L35) on `codex/named-complex-audit` ([PR #38](https://github.com/TetraspaceW/prokaryote-stage/pull/38), based on `codex/clade-audits`).

**Completed.** Removed 16 identical declarations, from Knallgas hydrogenase through syntrophic beta-oxidation. All 977 generated reactions and 54 named entries were unchanged. The recommendations below have no effect on gameplay until implemented.

**Choose the machinery players will recognize from the reaction.** Keep a familiar chain or complex name when it captures the whole reaction. Glucose plus oxygen is the textbook case for **Aerobic respiratory chain**. Naming a particular terminal oxidase would imply a choice the equation leaves open. Use a signature enzyme when it identifies the reaction directly, as **Nitrogenase** does for nitrogen fixation. Add a donor or product only when it helps distinguish routes.

**Choose the most familiar group the evidence supports.** Use “prokaryotes” for widespread traits across both domains. Use Bacteria, Archaea or a narrower scientific name when the trait is concentrated there. For specialist routes, prefer a familiar example such as *Escherichia coli* when it performs the relevant chemistry. The group identifies the biological machinery. Exact yields, representative substrates and omitted cofactors are features of the game model.

## Proposed catalog

The table shows 47 proposed changes, covering 35 curated entries and 12 reactions with generated names. **Bold** marks the proposed values that differ. A dash leaves the attribution empty for an unsupported balance or a partnership spanning multiple groups. [See the constituent reactions](#constituent-reactions-behind-removed-attributions).

| Key | Current name | Proposed name | Current “Found in” group | Proposed “Found in” group | Wikipedia page | Why |
|---|---|---|---|---|---|---|
| `glc+o2>co2+h2o` | Aerobic respiratory chain | Aerobic respiratory chain | Escherichia coli | **Bacteria** | [Electron transport chain](https://en.wikipedia.org/wiki/Electron_transport_chain) | Aerobic respiration is widespread across bacterial lineages. Glucose represents a respiratory fuel in this balance. |
| `co2+h2>ch4+h2o` | Methyl-CoM reductase | Methyl-CoM reductase | Methanocaldococcus | **Methanobacteriales** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Hydrogen-driven CO₂ reduction is characteristic of this order, which includes the common gut methanogen Methanobrevibacter smithii. |
| `glc>ace` | Homoacetic fermentase | **Homoacetogenic complex** | Moorella thermoacetica | Moorella thermoacetica | [Acetogenesis](https://en.wikipedia.org/wiki/Acetogenesis) | Carbon fixation recovers CO₂ from glucose breakdown to yield a third acetate. |
| `ch4+no3>co2+h2o+n2` | Denitrifying methane oxidase | **Methane denitrification chain** | Methylomirabilis | **—** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | This community balance combines nitrate reduction by Methanoperedens with nitrite use by Methylomirabilis. |
| `ch4+so4>co2+h2o+h2s` | Reverse methanogenase | **Methane–sulfate respiratory chain** | ANME archaea | **—** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Anaerobic methane-oxidizing archaea and sulfate-reducing bacteria share the reaction. |
| `ch4+no2>co2+h2o+n2` | Methane nitrite oxidoreductase | **Nitrite-dependent methane oxidation chain** | — | **Candidatus Methylomirabilis** | [Methane monooxygenase](https://en.wikipedia.org/wiki/Methane_monooxygenase) | Internally generated oxygen activates methane. The nitrogen substrate is nitrite. |
| `ch4+no3>co2+h2o+no2` | Methane nitrate oxidoreductase | **Methane–nitrate respiratory chain** | — | **Candidatus Methanoperedens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Nitrate reduction to nitrite is documented in Candidatus Methanoperedens nitroreducens. |
| `ch4+no3>co2+h2o+nh3` | Methane nitrate oxidoreductase | **Methane-dependent nitrate ammonifier** | — | **Candidatus Methanoperedens nitroreducens** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The proposed ammonifying branch reduces nitrite further. Evidence for this endpoint is narrower. |
| `h2+so4>h2o+h2s` | Sulfate reductase | **Hydrogen–sulfate respiratory chain** | Desulfovibrio | Desulfovibrio | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Hydrogen supplies the electrons for sulfate reduction to sulfide. |
| `ace+so4>co2+h2o+h2s` | Acetate–sulfate reductase | **Acetate–sulfate respiratory chain** | Desulfobacter | Desulfobacter | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Complete acetate oxidation supplies electrons for sulfate respiration. |
| `glc+so4>co2+h2o+h2s` | Sulfate respiratory chain | Sulfate respiratory chain | Desulfotomaculum | **—** | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Glucose use occurs in Desulfotomaculum, but complete oxidation to CO₂ needs strain-level evidence. |
| `fa+so4>co2+h2o+h2s` | Fatty acid–sulfate reductase | **Fatty acid–sulfate respiratory chain** | Desulfococcus | Desulfococcus | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Fatty acid breakdown supports sulfate reduction. Palmitate represents the lipid pool. |
| `h2s+no3>h2o+n2+so4` | Sulfide–nitrate oxidase | **Sulfide denitrification chain** | Thiomargarita | **Thiobacillus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Sulfide supplies electrons and nitrogen leaves as N₂. |
| `nh3+o2>h2o+no2` | Ammonia oxidation pathway | **Ammonia oxidation chain** | Nitrosopumilus | **Nitrosomonas** | [Nitrification](https://en.wikipedia.org/wiki/Nitrification) | This textbook ammonia oxidizer releases nitrite. Nitrosomonas europaea is a well-studied example. |
| `no2+o2>no3` | Nitrite oxidoreductase | Nitrite oxidoreductase | Nitrospira | **Nitrobacter** | [Nitrite oxidoreductase](https://en.wikipedia.org/wiki/Nitrite_oxidoreductase) | This familiar nitrite oxidizer illustrates the second step of nitrification. |
| `nh3+o2>h2o+no3` | Complete nitrification | **Comammox respiratory chain** | Nitrospira | **Nitrospira inopinata** | [Comammox](https://en.wikipedia.org/wiki/Comammox) | Complete nitrification occurs in a subset of Nitrospira. This species carries out both steps. |
| `nh3+no2>h2o+n2` | Anammox pathway | **Anammox complex** | Brocadia | **Candidatus Brocadiia** | [Anammox](https://en.wikipedia.org/wiki/Anammox) | This class includes multiple anammox genera, including Brocadia and Scalindua. |
| `h2+no3>h2o+no2` | Nitrate reductase | Nitrate reductase | Paracoccus | **Escherichia coli** | [Nitrate reductase](https://en.wikipedia.org/wiki/Nitrate_reductase) | Its hydrogenases support nitrate reduction to nitrite. The ammonium endpoint requires a further reduction step. |
| `h2+n2>nh3` | Nitrogenase | Nitrogenase | Azotobacter | **—** | [Nitrogenase](https://en.wikipedia.org/wiki/Nitrogenase) | Azotobacter uses nitrogenase, but the enzyme spends ATP and evolves H₂. The modeled reaction consumes H₂ and can earn ATP. |
| `co2+h2o+h2s>glc+so4` | Purple sulfur photosystem | Purple sulfur photosystem | Allochromatium | **Chromatiaceae** | [Purple sulfur bacteria](https://en.wikipedia.org/wiki/Purple_sulfur_bacteria) | Purple sulfur bacteria in this family use light and sulfide to fix carbon. The model includes oxidation of stored sulfur to sulfate. |
| `co2+h2>glc+h2o` | Reverse Krebs complex | Reverse Krebs complex | Chlorobium | **Chlorobiaceae** | [Reverse Krebs cycle](https://en.wikipedia.org/wiki/Reverse_Krebs_cycle) | The reverse citric acid cycle is characteristic of green sulfur bacteria. The electron donor varies among species. |
| `glc+nh3>aa+h2o` | Transaminase | Transaminase | nearly all cells | **prokaryotes** | [Amino acid synthesis](https://en.wikipedia.org/wiki/Amino_acid_synthesis) | Both domains make amino acids from central carbon intermediates and assimilated nitrogen. Alanine represents the amino acid pool. |
| `co2+h2+nh3>aa+h2o` | Reductive aminase | Reductive aminase | Methanococcus | **—** | [Alanine dehydrogenase](https://en.wikipedia.org/wiki/Alanine_dehydrogenase) | Autotrophic growth supplies carbon skeletons for amino acids. The alanine balance groups several steps. |
| `ace+o2>co2+h2o` | Acetate oxidase | Acetate oxidase | Pseudomonas | **Escherichia coli** | [Citric acid cycle](https://en.wikipedia.org/wiki/Citric_acid_cycle) | This familiar example respires acetate through acetyl-CoA and the citric acid cycle. |
| `aa+o2>co2+h2o+nh3` | Amino acid oxidase | Amino acid oxidase | Pseudomonas | **Escherichia coli** | [L-amino-acid oxidase](https://en.wikipedia.org/wiki/L-amino-acid_oxidase) | This species can use alanine as a carbon or nitrogen source. The model combines deamination with aerobic oxidation. |
| `glc+no3>co2+h2o+n2` | Nitrate respiratory chain | Nitrate respiratory chain | Pseudomonas | **Pseudomonas aeruginosa** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | This species uses glucose during anaerobic nitrate respiration and can complete denitrification. |
| `ace+no3>co2+h2o+n2` | Acetate nitrate oxidoreductase | **Acetate denitrification chain** | — | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Acetate supports nitrate respiration with loss of fixed nitrogen as N₂. |
| `ace+no3>co2+h2o+nh3` | Acetate nitrate oxidoreductase | **Acetate-dependent nitrate ammonifier** | — | **Geobacter lovleyi** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The same donor and acceptor yield ammonium, retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | Acetate dehydrogenase | **Reverse Wood–Ljungdahl complex** | — | **Thermacetogenium phaeum** | [Wood–Ljungdahl pathway](https://en.wikipedia.org/wiki/Wood–Ljungdahl_pathway) | The pathway runs in reverse during acetate oxidation while a partner removes hydrogen. |
| `h2o>h2+o2` | Photosystem II core | **Photosystem–hydrogenase chain** | Cyanobacteria | **—** | [Photosystem II](https://en.wikipedia.org/wiki/Photosystem_II) | Photosystem II splits water and a hydrogenase produces H₂. The name covers both ends of the modeled chain. |
| `glc+h2o>co2+h2` | Dark-fermentation hydrogenase | Dark-fermentation hydrogenase | Thermotoga | **—** | [Dark fermentation](https://en.wikipedia.org/wiki/Dark_fermentation) | Dark fermentation identifies the source of H₂. Thermotoga yields four H₂ per glucose in its acetate-producing route, while the model yields twelve. |
| `glc>ch4+co2` | Methanogenic consortium chain | **Glucose methanogenic chain** | anaerobic digesters | **—** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | This digester balance spans fermenters that break down sugar and methanogens that consume their products. |
| `aa+h2o>ch4+co2+nh3` | Methanogenic consortium chain | **Amino acid methanogenic chain** | anaerobic digesters | **—** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Amino acid fermenters release ammonia. Methanogens use the fermentation products. |
| `aa+h2o>ace+nh3` | Stickland complex | **Amino acid fermentation complex** | Clostridium sporogenes | **—** | [Fermentation](https://en.wikipedia.org/wiki/Fermentation) | The model releases ammonia and acetate from a single amino acid pool. It lacks the paired substrates of Stickland fermentation. |
| `ace>co2+fa+h2o` | Acetate lyase | **Acetate-fed fatty acid synthase** | — | **Bacteria** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Most bacteria use type II fatty acid synthesis. Escherichia coli illustrates the acetate supply route. |
| `glc>co2+fa+h2o` | Glucose lyase | **Glucose-fed fatty acid synthase** | — | **Bacteria** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | The same bacterial machinery can use acetyl-CoA derived from sugars. Escherichia coli illustrates the glucose route. |
| `co2+glc+nh3+pho>h2o+nuc` | Purine synthesis pathway | Purine synthesis pathway | Escherichia coli | **prokaryotes** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | De novo purine synthesis is widespread in both domains. The model uses AMP to represent nucleotides. |
| `h2o+nuc>ace+co2+nh3+pho` | Purine fermentase | **Purine fermentation complex** | Clostridium purinilyticum | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | The model combines purine fermentation and ribose breakdown. Purine utilization alone does not establish the full AMP balance. |
| `h2o+nuc+o2>co2+nh3+pho` | Purine oxidation chain | Purine oxidation chain | Bacillus subtilis | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | Bacillus subtilis uses purines, but complete aerobic mineralization of the modeled nucleotide needs confirmation. |
| `glc+no3>co2+h2o+n2o` | Truncated denitrification chain | Truncated denitrification chain | Agrobacterium | **Agrobacterium fabrum** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Strain C58 illustrates truncated denitrification. The N₂O endpoint depends on the strain. |
| `fe2+h2o+no3>fe3+n2` | Nitrate-dependent iron oxidase | **Iron–nitrate respiratory chain** | Acidovorax | **—** | [Iron-oxidizing bacteria](https://en.wikipedia.org/wiki/Iron-oxidizing_bacteria) | Acidovorax studies implicate organic cosubstrates and chemical oxidation by nitrite. A direct chain remains uncertain. |
| `fe3+nh3>fe2+h2o+n2` | Feammox complex | **Dinitrogen-forming Feammox complex** | Acidimicrobium A6 | **—** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | The balance ends in N₂. Strain A6 produces nitrite, so its attribution does not fit here. |
| `fe3+nh3>fe2+h2o+no2` | Ammonia rust oxidoreductase | **Nitrite-forming Feammox complex** | — | **Acidimicrobiaceae sp. strain A6** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | A6 produces nitrite during iron-dependent ammonium oxidation. The evidence is specific to this strain. |
| `ch4+fe3>co2+fe2+h2o` | Iron-dependent methane oxidase | Iron-dependent methane oxidase | Methanoperedens | **Candidatus Methanoperedens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Iron-reducing members of this genus oxidize methane without oxygen. |
| `ch4+h2o>co2+h2` | Methane dehydrogenase | **Reverse methanogenesis complex** | — | — | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Model proxy only. H₂ carries the electrons in this balance. Leave the organism blank. |
| `fe2+h2o+no3>fe3+no2` | Iron nitrate oxidoreductase | **Iron-dependent nitrate reductase** | — | **Pseudogulbenkiania sp. strain 2002** | [Iron-oxidizing bacteria](https://en.wikipedia.org/wiki/Iron-oxidizing_bacteria) | Washed cells reduced nitrate to nitrite with Fe²⁺. This assay supports the reaction, not growth on it alone. |
| `fe2+h2o+no2>fe3+n2` | Iron nitrite oxidoreductase | **Iron–nitrite respiratory chain** | — | — | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | Model proxy only. The N₂ endpoint balances, but strain 2002 did not oxidize Fe²⁺ with nitrite alone. |

## Constituent reactions behind removed attributions

All 14 removals are covered below. **Existing** refers to a key already named in the game. **Add** marks a proposed addition. A **proxy** has no supported organism for its full balance. Keep proxies out of the biologically attributed pool. Counts multiply the game’s smallest integer balances, including water.

### Routes with independently attributed steps

These pairs reproduce the net balance. A cell or community still needs access to the intermediate and enough energy.

| Parent losing its example | First complex | Second complex | What cancels and why it matters |
|---|---|---|---|
| `glc>ch4+co2` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Acetoclastic complex · `ace>ch4+co2` · existing · Methanosarcina | Three acetates pass from the fermenter to the methanogen. |
| `glc+so4>co2+h2o+h2s` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Acetate–sulfate respiratory chain · `ace+so4>co2+h2o+h2s` · existing · Desulfobacter | Three acetates pass to the sulfate reducer. This is one possible community route. |
| `co2+h2+nh3>aa+h2o` | 1 × Reverse Krebs complex · `co2+h2>glc+h2o` · existing · Chlorobiaceae | 1 × Transaminase · `glc+nh3>aa+h2o` · existing · prokaryotes | One glucose cancels, giving two parent balances. Carbon fixation and assimilation can occur in one cell. |
| `glc+h2o>co2+h2` | 1 × Homoacetogenic complex · `glc>ace` · existing · Moorella thermoacetica | 3 × Reverse Wood–Ljungdahl complex · `ace+h2o>co2+h2` · **add** · Thermacetogenium phaeum | Three acetate oxidations yield twelve H₂. This alternative needs a hydrogen sink in nature. It does not establish that yield for Thermotoga. |
| `ch4+no3>co2+h2o+n2` | 2 × Methane–nitrate respiratory chain · `ch4+no3>co2+h2o+no2` · **add** · Candidatus Methanoperedens | 1 × Nitrite-dependent methane oxidation chain · `ch4+no2>co2+h2o+n2` · **add** · Candidatus Methylomirabilis | Eight nitrites cancel. [Both partners consume methane](https://journals.asm.org/doi/10.1128/AEM.00124-19). |
| `fe3+nh3>fe2+h2o+n2` | 1 × Nitrite-forming Feammox complex · `fe3+nh3>fe2+h2o+no2` · **add** · Acidimicrobiaceae sp. strain A6 | 1 × Anammox complex · `nh3+no2>h2o+n2` · existing · Candidatus Brocadiia | One nitrite cancels. Each step consumes one ammonia. [Coupling is documented](https://www.sciencedirect.com/science/article/abs/pii/S0960852424000361). |

### Exact sums with unresolved biology

| Parent losing its example | First complex | Second complex | What cancels and why it matters |
|---|---|---|---|
| `ch4+so4>co2+h2o+h2s` | 1 × Reverse methanogenesis complex · `ch4+h2o>co2+h2` · **add** proxy | 1 × Hydrogen–sulfate respiratory chain · `h2+so4>h2o+h2s` · existing · Desulfovibrio | Four H₂ cancel. The [observed partnership](https://www.nature.com/articles/nature15512) can transfer electrons directly. Do not attribute H₂ release to the archaea. |
| `fe2+h2o+no3>fe3+n2` | 2 × Iron-dependent nitrate reductase · `fe2+h2o+no3>fe3+no2` · **add** · Pseudogulbenkiania sp. strain 2002 | 1 × Iron–nitrite respiratory chain · `fe2+h2o+no2>fe3+n2` · **add** proxy | Two nitrites cancel. [Washed cells of strain 2002](https://journals.asm.org/doi/10.1128/aem.72.1.686-694.2006) supported only the first step. Evidence for the second remains insufficient. |
| `aa+h2o>ch4+co2+nh3` | 1 × Amino acid fermentation complex · `aa+h2o>ace+nh3` · existing proxy | 3 × Acetoclastic complex · `ace>ch4+co2` · existing · Methanosarcina | Three acetates cancel. The first step itself loses its attribution. See the alanine route below. |
| `h2o+nuc+o2>co2+nh3+pho` | 1 × Purine fermentation complex · `h2o+nuc>ace+co2+nh3+pho` · existing proxy | 15 × Acetate oxidase · `ace+o2>co2+h2o` · existing · Escherichia coli | Fifteen acetates cancel, giving two parent balances. The first step is unresolved. [Aerobic purine catabolism](https://link.springer.com/article/10.1007/s44351-025-00025-7) can instead proceed through urate. |

### Proposed additions requiring chemistry changes

These parts cannot yet run independently. The names identify proposed roles. Organisms here illustrate individual steps only.

| Parent losing its example | Proposed steps | Missing chemistry or model change |
|---|---|---|
| `h2o>h2+o2` | **Photosystem II** → **Photosystem I** → **Hydrogenase** | Cyanobacteria illustrate photosynthetic electron transfer. The existing PSII label covers the combined key. [Direct photolysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC4425080/) needs electron carriers including ferredoxin to separate the steps. |
| `aa+h2o>ace+nh3` | **Alanine dehydrogenase** → **Pyruvate oxidation complex** → **Acetate kinase**, with hydrogenase for electron disposal | Aminobacterium colombiense illustrates alanine fermentation. Pyruvate and activated acetate intermediates are absent. [Alanine fermentation](https://journals.asm.org/doi/10.1128/AEM.72.2.1079-1085.2006) can also produce CO₂ and H₂. For the methane route, the existing Methyl-CoM reductase in Methanobacteriales, `co2+h2>ch4+h2o`, can use these alongside the acetate-consuming partner. |
| `h2o+nuc>ace+co2+nh3+pho` | **AMP nucleosidase** → separate **Purine fermentation complex** and **Ribose phosphate catabolic chain** | In [Escherichia coli](https://link.springer.com/article/10.1007/s44351-025-00025-7), AMP cleavage can yield adenine and ribose phosphate. Both are missing. The sugar branch must also account for phosphate. [Purine fermentation](https://journals.asm.org/doi/10.1128/microbiolspec.tbs-0010-2012) can yield formate. The aerobic parent also needs an **Aerobic purine degradation chain** for the base. |
| `h2+n2>nh3` | **Uptake hydrogenase** and an electron carrier feeding the existing **Nitrogenase** | Azotobacter illustrates fixation. An energy correction is essential. Nitrogenase consumes ATP and evolves H₂. Some cells recycle hydrogen, but there is no obligatory second partner. The current net reaction cannot express those costs. |

Two other routes need changes to represent the biology directly. Methane oxidation with sulfate needs **Reverse methanogenesis** and **Sulfate reduction** complexes linked by electron transfer. A faithful *Thermotoga* route needs a **Glucose fermentation complex** producing two acetate, two CO₂ and four H₂ per glucose. The unique-balance rule cannot select that ratio.

<details>
<summary>Evidence and implementation notes for the proposed changes</summary>

## Evidence for attribution choices

- **Prokaryotes.** Comparative surveys document the distribution of [amino acid biosynthesis](https://link.springer.com/article/10.1186/gb-2008-9-6-r95) and [purine biosynthesis](https://academic.oup.com/gbe/article/11/4/1235/5345563) across Bacteria and Archaea. Individual pathways and dependencies vary.
- **Bacteria.** Surveys support the breadth of [oxygen respiration](https://www.nature.com/articles/nrmicro2970) and [type II fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9260719/). The glucose and acetate balances illustrate different ways to supply the shared machinery.
- **Escherichia coli.** Evidence covers [acetate consumption](https://pmc.ncbi.nlm.nih.gov/articles/PMC6304666/), [alanine use](https://journals.asm.org/doi/full/10.1128/ecosalplus.3.4.7), [lipids from glucose](https://pmc.ncbi.nlm.nih.gov/articles/PMC6589753/) and [hydrogen oxidation coupled to nitrate reduction](https://pubmed.ncbi.nlm.nih.gov/11506918/). The last study found no corresponding coupling to nitrite.
- **Nitrogen metabolism.** [Nitrosomonas](https://pubmed.ncbi.nlm.nih.gov/11318035/) and [Nitrobacter](https://pubmed.ncbi.nlm.nih.gov/3733717/) illustrate successive steps. [Nitrospira inopinata](https://pubmed.ncbi.nlm.nih.gov/28847001/) performs both. [Candidatus Brocadiia](https://www.sciencedirect.com/science/article/pii/S0723202021000953) groups anammox bacteria. [Pseudomonas aeruginosa](https://pubmed.ncbi.nlm.nih.gov/6404887/) and [Agrobacterium fabrum](https://pubmed.ncbi.nlm.nih.gov/33206969/) illustrate different denitrification endpoints.
- **Carbon metabolism.** [Hydrogen-consuming methanogens](https://pmc.ncbi.nlm.nih.gov/articles/PMC6546324/), [purple sulfur bacteria](https://doi.org/10.1111/1462-2920.16591) and [green sulfur bacteria](https://pmc.ncbi.nlm.nih.gov/articles/PMC2975208/) illustrate the group-level choices for methane production and anoxygenic carbon fixation.

## Biological attributions to review

Prioritize the nitrogenase energy budget and the hydrogen yield attributed to Thermotoga. For the other five entries, correct the example or explain the approximation. Keep the balanced reactions available.

| Key | Finding and recommended treatment |
|---|---|
| `h2+n2>nh3` | **Nitrogenase** consumes ATP and reducing equivalents and evolves hydrogen. Here three H₂ are consumed and the cell can bank energy at 25 °C. Mark as a hydrogen-driven nitrogen fixation proxy and review ATP cost before promoting it as biological fixation. [Nitrogen fixation](https://journals.asm.org/doi/10.1128/mr.44.3.449-467.1980) |
| `h2o>h2+o2` | Use **Photosystem–hydrogenase chain** for the combined reaction. Photosystem II supplies electrons and protons, and hydrogenase releases H₂. [PSII chemistry](https://pmc.ncbi.nlm.nih.gov/articles/PMC2614092/) |
| `ch4+no3>co2+h2o+n2` | **Methylomirabilis** uses nitrite. Retain nitrate-to-N₂ methane oxidation as a community balance when another organism supplies nitrite. See the ammonium alternative below. [Methane oxidation pathways](https://journals.asm.org/doi/10.1128/AEM.00124-19) |
| `fe3+nh3>fe2+h2o+n2` | Use **Dinitrogen-forming Feammox complex** here and **Nitrite-forming Feammox complex** below. The cited Acidimicrobiaceae sp. strain A6 produces nitrite. Remove A6 from the N₂ endpoint. [A6 study](https://journals.asm.org/doi/10.1128/AEM.02029-18) |
| `glc+h2o>co2+h2` | Keep **Dark-fermentation hydrogenase**. [Bifurcating hydrogenase](https://pubmed.ncbi.nlm.nih.gov/31823008/) describes one mechanism. *Thermotoga* would have to yield 12 H₂ per glucose here. Its familiar acetate-producing fermentation yields four and retains carbon in organic acids. Remove the organism attribution for the full balance. Adding acetate to the equation also introduces multiple balances under [rule 1](js/chem.js#L245). [Fermentation products](https://www.sciencedirect.com/science/article/pii/S0360319919302563) |
| `aa+h2o>ace+nh3` | **Stickland** fermentation pairs donor and acceptor amino acids. The model converts two alanines to three acetates and two ammonia. Use **Amino acid fermentation complex**. [Alanine dehydrogenase](https://pubmed.ncbi.nlm.nih.gov/2501471/) explains only the deamination step. Drop the Stickland attribution. [Stickland's experiments](https://portlandpress.com/biochemj/article-pdf/29/2/288/790723/bj0290288.pdf) |
| `fe2+h2o+no3>fe3+n2` | **Acidovorax** experiments complicate the direct oxidase claim through organic cosubstrates and chemical oxidation by nitrite. Use **Iron–nitrate respiratory chain** as a provisional label because the direct catalyst is uncertain. [Mechanism study](https://pubmed.ncbi.nlm.nih.gov/25612223/) |

## Community examples

Use chain names for these community balances because several partners contribute and the same enzyme appears in multiple routes. The game currently lets founders use the two digester balances as individual power sources.

| Reaction | Suggested display name | Contribution |
|---|---|---|
| `glc>ch4+co2` | **Glucose methanogenic chain** | A methanogen completes methane formation after partners ferment glucose. |
| `aa+h2o>ch4+co2+nh3` | **Amino acid methanogenic chain** | Partners first break down the amino acids. |
| `ch4+so4>co2+h2o+h2s` | **Methane–sulfate respiratory chain** | ANME archaea activate methane in the [partnership with sulfate reducers](https://acris.aalto.fi/ws/portalfiles/portal/32961299/CHEM_Scheller_Ermler_Shima_Methane_2017_chapter_Anaerobic_Utilization.pdf). |
| `ch4+no3>co2+h2o+n2` | **Methane denitrification chain** | A partner supplies nitrite. [Methylomirabilis](https://journals.asm.org/doi/10.1128/AEM.00124-19) produces oxygen internally and uses it to activate methane. |

## Proposed additions

For nitrogen respiration, distinguish chains by their electron donor and nitrogen product. [Nitrous oxide reductase](https://pubmed.ncbi.nlm.nih.gov/37737639/) completes N₂ formation. Ammonifying nitrite reductase makes ammonium. Both routes include earlier steps. The [Methanoperedens model](https://pmc.ncbi.nlm.nih.gov/articles/PMC4683180/) proposes separate nitrate and nitrite reductases.

| Existing key | Suggested label and evidence | Why it matters |
|---|---|---|
| `ch4+no2>co2+h2o+n2` | **Nitrite-dependent methane oxidation chain**, [Methylomirabilis](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Move the organism example here from the nitrate reaction. |
| `fe3+nh3>fe2+h2o+no2` | **Nitrite-forming Feammox complex**, [Acidimicrobiaceae sp. A6](https://journals.asm.org/doi/10.1128/AEM.02029-18) | Move the A6 attribution here. Keep a descriptive label until the catalyst is established. The model charges energy at 25 °C, so review its energetics separately. |
| `ch4+no3>co2+h2o+no2` | **Methane–nitrate respiratory chain**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | This branch supplies nitrite to the methane oxidizer above. Together the two reactions explain the community balance. |
| `ace>co2+fa+h2o` | **Acetate-fed fatty acid synthase**, [E. coli fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) | Prioritize the reaction already used for membrane growth. |
| `glc>co2+fa+h2o` | **Glucose-fed fatty acid synthase**, [bacterial type II fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC9260719/) | Both routes group precursor supply with fatty acid synthesis. Their exact yields are model balances. |
| `ace+no3>co2+h2o+n2` | **Acetate denitrification chain**, [Paracoccus denitrificans](https://ir.lib.nycu.edu.tw/server/api/core/bitstreams/7559d3ce-103f-4573-afdc-155d90c33667/content) | Connects the starting acetogen's product to nitrate respiration and nitrogen loss. |
| `ace+no3>co2+h2o+nh3` | **Acetate-dependent nitrate ammonifier**, [Geobacter lovleyi](https://pmc.ncbi.nlm.nih.gov/articles/PMC4579468/) | Currently shares the preceding reaction's generic name despite retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | **Reverse Wood–Ljungdahl complex**, [Thermacetogenium phaeum](https://journals.asm.org/doi/10.1128/jb.187.10.3471-3476.2005) | Reverse of the starter's Wood–Ljungdahl reaction. The bacterium performs this half while a partner removes hydrogen. The game charges energy at 25 °C. |
| `ch4+no3>co2+h2o+nh3` | **Methane-dependent nitrate ammonifier**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Qualify as the ammonium branch. Nitrite is also a major endpoint. |
| `ch4+h2o>co2+h2` | **Reverse methanogenesis complex**, [electron transfer study](https://www.nature.com/articles/nature15512) | Model proxy only. H₂ carries the electrons in this balance. Leave the organism blank. |
| `fe2+h2o+no3>fe3+no2` | **Iron-dependent nitrate reductase**, [strain 2002](https://www.sciencedirect.com/science/article/pii/S0016703713003207) and [nitrite endpoint](https://journals.asm.org/doi/10.1128/aem.72.1.686-694.2006) | Washed cells reduced nitrate to nitrite with Fe²⁺. This assay supports the reaction, not growth on it alone. |
| `fe2+h2o+no2>fe3+n2` | **Iron–nitrite respiratory chain**, [nitrite control](https://journals.asm.org/doi/10.1128/aem.72.1.686-694.2006) | Model proxy only. The N₂ endpoint balances, but strain 2002 did not oxidize Fe²⁺ with nitrite alone. |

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

Keep the three nucleotide pathways as coarse models pending evidence for the exact AMP balances. In particular, purine utilization alone does not establish the fate of the ribose. Also verify complete glucose oxidation for the named [Desulfotomaculum strains](https://pmc.ncbi.nlm.nih.gov/articles/PMC4149029/) before treating the sulfate route as strain-specific. The remaining entries passed the initial pathway screen. This is not experimental validation of every strain, ratio or energy yield.

## Implementation impact

- In a separate in-memory import, setting the [known lookup](js/chem.js#L214) to null left all 977 keys available despite the exemptions from rules 3 and 4. Removing a name alone cannot remove a reaction from this catalog.
- [Discovery](js/parts.js#L43) gives named reactions 20 times the base weight. [Genome generation](js/species.js#L91) gives them 32 times the weight in one selection step and [restricts the initial power pool](js/species.js#L155) to named reactions. Adding or removing a nonempty organism example can change seeded worlds. Changing the display name alone preserves these weights.
- Separate display name, evidence type, example and sampling preference. Preserve current weights during copy edits. Replace the [editor's](js/editor.js#L120) blanket “not known from any living cell” with “No example recorded” for uncurated reactions.
- Before reweighting, check energyAt at 25 °C. For installed complexes, nitrogenase returns −0.072, acetate-fed fatty acid synthesis −0.690 and glucose-fed synthesis −7.130 MJ per balanced reaction. All three can supply energy in the model. Compare founder and phototroph outcomes after any change.
- Check duplicate keys before object construction, verify curated keys resolve in the default catalog, and test that changing attribution alone preserves sampling. A runtime check of Object.keys(KNOWN) cannot see overwritten duplicates.

</details>
