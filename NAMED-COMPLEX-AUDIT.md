# Named metabolic complexes

This audit covers the [default catalog](js/chem.js#L35) on `codex/named-complex-audit` ([PR #38](https://github.com/TetraspaceW/prokaryote-stage/pull/38), based on `codex/clade-audits`).

**Completed.** Removed 16 identical declarations, from Knallgas hydrogenase through syntrophic beta-oxidation. All 977 generated reactions and 54 named entries were unchanged. The recommendations below have no effect on gameplay until implemented.

**Choose the machinery players will recognize from the reaction.** Keep a familiar chain or complex name when it captures the whole reaction. Glucose plus oxygen is the textbook case for **Aerobic respiratory chain**. Naming a particular terminal oxidase would imply a choice the equation leaves open. Use a signature enzyme when it identifies the reaction directly, as **Nitrogenase** does for nitrogen fixation. Add a donor or product only when it helps distinguish routes.

## Proposed catalog

The table shows 40 proposed changes, covering 31 curated entries and 9 reactions with generated names. **Bold** marks the proposed values that differ. A dash means no organism is listed.

| Key | Current name | Proposed name | Current “Found in” organism | Proposed “Found in” organism | Wikipedia page | Why |
|---|---|---|---|---|---|---|
| `glc>ace` | Homoacetic fermentase | **Homoacetogenic complex** | Moorella thermoacetica | Moorella thermoacetica | [Acetogenesis](https://en.wikipedia.org/wiki/Acetogenesis) | Carbon fixation recovers CO₂ from glucose breakdown to yield a third acetate. |
| `ch4+no3>co2+h2o+n2` | Denitrifying methane oxidase | **Methane denitrification chain** | Methylomirabilis | **Methanoperedens and Methylomirabilis community** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | One partner makes nitrite from nitrate. The other reduces nitrite to N₂. |
| `ch4+so4>co2+h2o+h2s` | Reverse methanogenase | **Methane–sulfate respiratory chain** | ANME archaea | **ANME archaea and sulfate reducers** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | The archaea oxidize methane and their partners reduce sulfate to sulfide. |
| `ch4+no2>co2+h2o+n2` | Methane nitrite oxidoreductase | **Nitrite-dependent methane oxidation chain** | — | **Methylomirabilis** | [Methane monooxygenase](https://en.wikipedia.org/wiki/Methane_monooxygenase) | Internally generated O₂ activates methane. The nitrogen substrate is nitrite. |
| `ch4+no3>co2+h2o+no2` | Methane nitrate oxidoreductase | **Methane–nitrate respiratory chain** | — | **Ca. Methanoperedens nitroreducens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | The chain reduces nitrate to nitrite. The ammonifying branch continues to ammonium. |
| `ch4+no3>co2+h2o+nh3` | Methane nitrate oxidoreductase | **Methane-dependent nitrate ammonifier** | — | **Ca. Methanoperedens nitroreducens** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The proposed ammonifying branch reduces nitrite further and retains fixed nitrogen. |
| `h2+so4>h2o+h2s` | Sulfate reductase | **Hydrogen–sulfate respiratory chain** | Desulfovibrio | Desulfovibrio | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Hydrogen supplies the electrons for sulfate reduction to sulfide. |
| `ace+so4>co2+h2o+h2s` | Acetate–sulfate reductase | **Acetate–sulfate respiratory chain** | Desulfobacter | Desulfobacter | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Complete acetate oxidation supplies electrons for sulfate respiration. |
| `glc+so4>co2+h2o+h2s` | Sulfate respiratory chain | Sulfate respiratory chain | Desulfotomaculum | **—** | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Glucose use occurs in Desulfotomaculum, but complete oxidation to CO₂ needs strain-level evidence. |
| `fa+so4>co2+h2o+h2s` | Fatty acid–sulfate reductase | **Fatty acid–sulfate respiratory chain** | Desulfococcus | Desulfococcus | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Fatty acid breakdown supports sulfate reduction. Palmitate represents the lipid pool. |
| `h2s+no3>h2o+n2+so4` | Sulfide–nitrate oxidase | **Sulfide denitrification chain** | Thiomargarita | **Thiobacillus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Sulfide supplies electrons and nitrogen leaves as N₂. |
| `nh3+o2>h2o+no2` | Ammonia oxidation pathway | **Ammonia oxidation chain** | Nitrosopumilus | Nitrosopumilus | [Nitrification](https://en.wikipedia.org/wiki/Nitrification) | This chain stops at nitrite. Ammonia monooxygenase performs only the first step. |
| `nh3+o2>h2o+no3` | Complete nitrification | **Comammox respiratory chain** | Nitrospira | **Comammox Nitrospira** | [Comammox](https://en.wikipedia.org/wiki/Comammox) | Comammox identifies both nitrification steps in a single cell, ending in nitrate. |
| `nh3+no2>h2o+n2` | Anammox pathway | **Anammox complex** | Brocadia | **Ca. Brocadia** | [Anammox](https://en.wikipedia.org/wiki/Anammox) | Anammox identifies the conversion of ammonium and nitrite to N₂. Hydrazine synthesis is one intermediate step. |
| `h2+no3>h2o+n2` | Denitrification chain | Denitrification chain | Paracoccus | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Hydrogen drives the complete sequence of nitrate reduction to N₂. |
| `h2+no3>h2o+nh3` | Nitrate ammonifier | Nitrate ammonifier | Wolinella | **Wolinella succinogenes** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | Hydrogen oxidation supports nitrate reduction through nitrite to ammonium. |
| `h2+n2>nh3` | Nitrogenase | Nitrogenase | Azotobacter | **—** | [Nitrogenase](https://en.wikipedia.org/wiki/Nitrogenase) | Azotobacter uses nitrogenase, but the enzyme spends ATP and evolves H₂. The modeled reaction consumes H₂ and can earn ATP. |
| `glc+nh3>aa+h2o` | Transaminase | Transaminase | nearly all cells | **Escherichia coli** | [Amino acid synthesis](https://en.wikipedia.org/wiki/Amino_acid_synthesis) | Alanine represents the entire amino acid pool. E. coli illustrates synthesis from glucose and ammonia. |
| `co2+h2+nh3>aa+h2o` | Reductive aminase | Reductive aminase | Methanococcus | **—** | [Alanine dehydrogenase](https://en.wikipedia.org/wiki/Alanine_dehydrogenase) | Autotrophic growth supplies carbon skeletons for amino acids. The alanine balance groups several steps. |
| `aa+o2>co2+h2o+nh3` | Amino acid oxidase | Amino acid oxidase | Pseudomonas | **—** | [L-amino-acid oxidase](https://en.wikipedia.org/wiki/L-amino-acid_oxidase) | Deamination liberates ammonia. Respiration of the remaining carbon accounts for the CO₂. |
| `glc+no3>co2+h2o+n2` | Nitrate respiratory chain | Nitrate respiratory chain | Pseudomonas | **Denitrifying Pseudomonas strains** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Glucose supplies electrons to the chain ending in N₂. Donor use varies among strains. |
| `ace+no3>co2+h2o+n2` | Acetate nitrate oxidoreductase | **Acetate denitrification chain** | — | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Acetate supports nitrate respiration with loss of fixed nitrogen as N₂. |
| `ace+no3>co2+h2o+nh3` | Acetate nitrate oxidoreductase | **Acetate-dependent nitrate ammonifier** | — | **Geobacter lovleyi** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The same donor and acceptor yield ammonium, retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | Acetate dehydrogenase | **Reverse Wood–Ljungdahl complex** | — | **Thermacetogenium phaeum** | [Wood–Ljungdahl pathway](https://en.wikipedia.org/wiki/Wood–Ljungdahl_pathway) | The pathway runs in reverse during acetate oxidation while a partner removes hydrogen. |
| `h2o>h2+o2` | Photosystem II core | **Photosystem–hydrogenase chain** | Cyanobacteria | **—** | [Photosystem II](https://en.wikipedia.org/wiki/Photosystem_II) | Photosystem II splits water and a hydrogenase produces H₂. The name covers both ends of the modeled chain. |
| `glc+h2o>co2+h2` | Dark-fermentation hydrogenase | Dark-fermentation hydrogenase | Thermotoga | **—** | [Dark fermentation](https://en.wikipedia.org/wiki/Dark_fermentation) | Dark fermentation identifies the source of H₂. Thermotoga yields four H₂ per glucose in its acetate-producing route, while the model yields twelve. |
| `glc>ch4+co2` | Methanogenic consortium chain | **Glucose methanogenic chain** | anaerobic digesters | **Fermenters and methanogens** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Fermenters convert glucose to substrates that methanogens can consume. |
| `aa+h2o>ch4+co2+nh3` | Methanogenic consortium chain | **Amino acid methanogenic chain** | anaerobic digesters | **Amino acid fermenters and methanogens** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Partners release ammonia while breaking down amino acids before methane formation. |
| `aa+h2o>ace+nh3` | Stickland complex | **Amino acid fermentation complex** | Clostridium sporogenes | **—** | [Fermentation](https://en.wikipedia.org/wiki/Fermentation) | The model releases ammonia and acetate from a single amino acid pool. It lacks the paired substrates of Stickland fermentation. |
| `ace>co2+fa+h2o` | Acetate lyase | **Acetate-fed fatty acid synthase** | — | **Escherichia coli** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Acetate supplies acetyl-CoA for fatty acid synthesis. The model oxidizes some acetate for reducing power. |
| `glc>co2+fa+h2o` | Glucose lyase | **Glucose-fed fatty acid synthase** | — | **Synechocystis** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Sugar metabolism supplies precursors for type II fatty acid synthesis. The game uses an idealized palmitate yield. |
| `h2o+nuc>ace+co2+nh3+pho` | Purine fermentase | **Purine fermentation complex** | Clostridium purinilyticum | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | The model combines purine fermentation and ribose breakdown. Purine utilization alone does not establish the full AMP balance. |
| `h2o+nuc+o2>co2+nh3+pho` | Purine oxidation chain | Purine oxidation chain | Bacillus subtilis | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | Bacillus subtilis uses purines, but complete aerobic mineralization of the modeled nucleotide needs confirmation. |
| `glc+no3>co2+h2o+n2o` | Truncated denitrification chain | Truncated denitrification chain | Agrobacterium | **Agrobacterium strains lacking N₂O reduction** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | The chain stops at N₂O because the final reduction step is absent. |
| `h2+n2o>h2o+n2` | Nitrous oxide reductase | Nitrous oxide reductase | Wolinella | **Wolinella succinogenes** | [Nitrous-oxide reductase](https://en.wikipedia.org/wiki/Nitrous-oxide_reductase) | Nitrous oxide reductase converts N₂O to N₂. The model uses hydrogen as donor. |
| `ace+fe3>co2+fe2+h2o` | Iron respiratory chain | Iron respiratory chain | Geobacter | **Geobacter sulfurreducens** | [Geobacter sulfurreducens](https://en.wikipedia.org/wiki/Geobacter_sulfurreducens) | Acetate oxidation powers electron transfer to extracellular ferric iron. |
| `fe2+h2o+no3>fe3+n2` | Nitrate-dependent iron oxidase | **Iron–nitrate respiratory chain** | Acidovorax | **—** | [Iron-oxidizing bacteria](https://en.wikipedia.org/wiki/Iron-oxidizing_bacteria) | Acidovorax studies implicate organic cosubstrates and chemical oxidation by nitrite. A direct chain remains uncertain. |
| `fe3+nh3>fe2+h2o+n2` | Feammox complex | **Dinitrogen-forming Feammox complex** | Acidimicrobium A6 | **—** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | The balance ends in N₂. Strain A6 produces nitrite, so its attribution does not fit here. |
| `fe3+nh3>fe2+h2o+no2` | Ammonia rust oxidoreductase | **Nitrite-forming Feammox complex** | — | **Acidimicrobiaceae sp. strain A6** | [Iron cycle](https://en.wikipedia.org/wiki/Iron_cycle) | A6 couples ammonium oxidation to ferric iron reduction with nitrite as the nitrogen product. |
| `ch4+fe3>co2+fe2+h2o` | Iron-dependent methane oxidase | Iron-dependent methane oxidase | Methanoperedens | **Ca. Methanoperedens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Methane oxidation supplies electrons to ferric iron in the absence of oxygen. |

<details>
<summary>Evidence and implementation notes for the proposed changes</summary>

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

## Existing reactions worth naming

For nitrogen respiration, distinguish chains by their electron donor and nitrogen product. [Nitrous oxide reductase](https://pubmed.ncbi.nlm.nih.gov/37737639/) completes N₂ formation. Ammonifying nitrite reductase makes ammonium. Both routes include earlier steps. The [Methanoperedens model](https://pmc.ncbi.nlm.nih.gov/articles/PMC4683180/) proposes separate nitrate and nitrite reductases.

| Existing key | Suggested label and evidence | Why it matters |
|---|---|---|
| `ch4+no2>co2+h2o+n2` | **Nitrite-dependent methane oxidation chain**, [Methylomirabilis](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Move the organism example here from the nitrate reaction. |
| `fe3+nh3>fe2+h2o+no2` | **Nitrite-forming Feammox complex**, [Acidimicrobiaceae sp. A6](https://journals.asm.org/doi/10.1128/AEM.02029-18) | Move the A6 attribution here. Keep a descriptive label until the catalyst is established. The model charges energy at 25 °C, so review its energetics separately. |
| `ch4+no3>co2+h2o+no2` | **Methane–nitrate respiratory chain**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | This branch supplies nitrite to the methane oxidizer above. Together the two reactions explain the community balance. |
| `ace>co2+fa+h2o` | **Acetate-fed fatty acid synthase**, [E. coli fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) | Prioritize the reaction already used for membrane growth. |
| `glc>co2+fa+h2o` | **Glucose-fed fatty acid synthase**, [cyanobacterial type II fatty acid synthesis](https://www.osti.gov/servlets/purl/1171495) | Both routes group precursor supply with fatty acid synthesis. Their exact yields are model balances. |
| `ace+no3>co2+h2o+n2` | **Acetate denitrification chain**, [Paracoccus denitrificans](https://ir.lib.nycu.edu.tw/server/api/core/bitstreams/7559d3ce-103f-4573-afdc-155d90c33667/content) | Connects the starting acetogen's product to nitrate respiration and nitrogen loss. |
| `ace+no3>co2+h2o+nh3` | **Acetate-dependent nitrate ammonifier**, [Geobacter lovleyi](https://pmc.ncbi.nlm.nih.gov/articles/PMC4579468/) | Currently shares the preceding reaction's generic name despite retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | **Reverse Wood–Ljungdahl complex**, [Thermacetogenium phaeum](https://journals.asm.org/doi/10.1128/jb.187.10.3471-3476.2005) | Reverse of the starter's Wood–Ljungdahl reaction. The bacterium performs this half while a partner removes hydrogen. The game charges energy at 25 °C. |
| `ch4+no3>co2+h2o+nh3` | **Methane-dependent nitrate ammonifier**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Qualify as the ammonium branch. Nitrite is also a major endpoint. |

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
- **Keep examples separate from display names.** An organism can illustrate one step without demonstrating the full balance. Reserve “Seen in” for supported examples.

Keep the three nucleotide pathways as coarse models pending evidence for the exact AMP balances. In particular, purine utilization alone does not establish the fate of the ribose. Also verify complete glucose oxidation for the named [Desulfotomaculum strains](https://pmc.ncbi.nlm.nih.gov/articles/PMC4149029/) before treating the sulfate route as strain-specific. The remaining entries passed the initial pathway screen. This is not experimental validation of every strain, ratio or energy yield.

## Implementation impact

- In a separate in-memory import, setting the [known lookup](js/chem.js#L214) to null left all 977 keys available despite the exemptions from rules 3 and 4. Removing a name alone cannot remove a reaction from this catalog.
- [Discovery](js/parts.js#L43) gives named reactions 20 times the base weight. [Genome generation](js/species.js#L91) gives them 32 times the weight in one selection step and [restricts the initial power pool](js/species.js#L155) to named reactions. Adding or removing a nonempty organism example can change seeded worlds. Changing the display name alone preserves these weights.
- Separate display name, evidence type, example and sampling preference. Preserve current weights during copy edits. Replace the [editor's](js/editor.js#L120) blanket “not known from any living cell” with “No example recorded” for uncurated reactions.
- Before reweighting, check energyAt at 25 °C. For installed complexes, nitrogenase returns −0.072, acetate-fed fatty acid synthesis −0.690 and glucose-fed synthesis −7.130 MJ per balanced reaction. All three can supply energy in the model. Compare founder and phototroph outcomes after any change.
- Check duplicate keys before object construction, verify curated keys resolve in the default catalog, and test that changing attribution alone preserves sampling. A runtime check of Object.keys(KNOWN) cannot see overwritten duplicates.

</details>
