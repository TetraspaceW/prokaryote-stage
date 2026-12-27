# Named metabolic complexes

Audit of [KNOWN](js/chem.js#L34) at 632cd51, using the default molecules. Name the part a player installs. Use a recognizable enzyme, complex or chain. A signature enzyme can stand for several steps. The editor's “Seen in” claim should mean that the cited organism can account for the net transformation, allowing for the game's representative molecules and omitted cofactors. A community balance, a different terminal product, or a signature enzyme standing for many steps deserves a short explanation in the tooltip.

**54 distinct named reactions out of 977 generated reactions.** The original 70 declarations included an identical second copy of the 16 entries from Knallgas hydrogenase through syntrophic beta-oxidation. This PR removes that copy. All 54 names resolve in the default catalog. The remaining changes below are recommendations.

The sulfur starter already uses the Thioploca ammonium branch and [anammox](https://pmc.ncbi.nlm.nih.gov/articles/PMC13822523/) already uses nitrite. For consistency, rename “Anammox pathway” to “Hydrazine synthase” and “Ammonia oxidation pathway” to “Ammonia monooxygenase”.

## Highest priority corrections

Review these seven entries. Keep the balanced reactions available and distinguish model approximations from organism examples.

| Key | Finding and recommended treatment |
|---|---|
| `h2+n2>nh3` | **Nitrogenase** consumes ATP and reducing equivalents and evolves hydrogen. Here three H₂ are consumed and the cell can bank energy at 25 °C. Mark as a hydrogen-driven nitrogen fixation proxy and review ATP cost before promoting it as biological fixation. [Nitrogen fixation](https://journals.asm.org/doi/10.1128/mr.44.3.449-467.1980) |
| `h2o>h2+o2` | **Photosystem II core** releases O₂, electrons and protons. H₂ evolution requires additional machinery. Use “Photosystem–hydrogenase chain” for the combined machinery. Preserve the key used in light and exchange tests. [PSII chemistry](https://pmc.ncbi.nlm.nih.gov/articles/PMC2614092/) |
| `ch4+no3>co2+h2o+n2` | **Methylomirabilis** uses nitrite. Retain nitrate-to-N₂ methane oxidation as a community balance when another organism supplies nitrite. See the ammonium alternative below. [Methane oxidation pathways](https://journals.asm.org/doi/10.1128/AEM.00124-19) |
| `fe3+nh3>fe2+h2o+n2` | Reserve **Feammox complex** for the nitrite branch below. The cited Acidimicrobiaceae sp. strain A6 produces nitrite. Remove A6 from the N₂ endpoint. [A6 study](https://journals.asm.org/doi/10.1128/AEM.02029-18) |
| `glc+h2o>co2+h2` | **Thermotoga** would have to yield 12 H₂ per glucose here. Its familiar acetate-producing fermentation yields four and retains carbon in organic acids. Remove this example. Adding acetate to the equation also introduces multiple balances under [rule 1](js/chem.js#L245). [Fermentation products](https://www.sciencedirect.com/science/article/pii/S0360319919302563) |
| `aa+h2o>ace+nh3` | **Stickland** fermentation pairs donor and acceptor amino acids. The model converts two alanines to three acetates and two ammonia. Use “Amino acid fermentation complex” as a proxy. [Stickland's experiments](https://portlandpress.com/biochemj/article-pdf/29/2/288/790723/bj0290288.pdf) |
| `fe2+h2o+no3>fe3+n2` | **Acidovorax** experiments complicate the direct oxidase claim through organic cosubstrates and chemical oxidation by nitrite. Use “Iron–nitrate respiratory chain” with a qualification. [Mechanism study](https://pubmed.ncbi.nlm.nih.gov/25612223/) |

Also separate the three community cases. Both `glc>ch4+co2` and `aa+h2o>ch4+co2+nh3` already say “consortium” but still qualify as individual founders' power sources. Keep “Methanogenic consortium chain” with a community tag. For `ch4+so4>co2+h2o+h2s`, replace “Reverse methanogenase” with “Methane–sulfate consortium chain” and cite the [ANME–sulfate reducer partnership](https://acris.aalto.fi/ws/portalfiles/portal/32961299/CHEM_Scheller_Ermler_Shima_Methane_2017_chapter_Anaerobic_Utilization.pdf).

## Additions in priority order

| Existing key | Suggested label and evidence | Why it matters |
|---|---|---|
| `ch4+no2>co2+h2o+n2` | **Nitrite-dependent methane oxidation chain**, [Methylomirabilis](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Move the organism example here from the nitrate reaction. |
| `fe3+nh3>fe2+h2o+no2` | **Feammox complex**, [Acidimicrobiaceae sp. A6](https://journals.asm.org/doi/10.1128/AEM.02029-18) | Move the A6 attribution here. The model charges energy at 25 °C, so review its energetics separately. |
| `ace>co2+fa+h2o` | **Acetate-fed fatty acid synthase complex**, [E. coli fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) | [Every cell](js/cell.js#L325) already uses this balance for membrane growth. Give the reaction a display name independently of its discovery weight. |
| `glc>co2+fa+h2o` | **Glycolytic fatty acid synthase complex**, [cyanobacterial type II fatty acid synthesis](https://www.osti.gov/servlets/purl/1171495) | Both routes group precursor supply with fatty acid synthesis. Their exact yields are model balances. |
| `ace+no3>co2+h2o+n2` | **Acetate denitrification chain**, [Paracoccus denitrificans](https://ir.lib.nycu.edu.tw/server/api/core/bitstreams/7559d3ce-103f-4573-afdc-155d90c33667/content) | Connects the starting acetogen's product to nitrate respiration and nitrogen loss. |
| `ace+no3>co2+h2o+nh3` | **Acetate–nitrate ammonifying chain**, [Geobacter lovleyi](https://pmc.ncbi.nlm.nih.gov/articles/PMC4579468/) | Currently shares the preceding reaction's generic name despite retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | **Reverse Wood–Ljungdahl complex**, [Thermacetogenium phaeum](https://journals.asm.org/doi/10.1128/jb.187.10.3471-3476.2005) | Reverse of the starter's Wood–Ljungdahl reaction. The bacterium performs this half while a partner removes hydrogen. The game charges energy at 25 °C. |
| `ch4+no3>co2+h2o+nh3` | **Methane–nitrate ammonifying chain**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Qualify as the ammonium branch. Nitrite is also a major endpoint. |

## Other names and evidence

Keep **methyl-CoM reductase** and **methane monooxygenase** as recognizable signature enzymes. For the other four entries, use these display names. Chain and complex names here describe the game's grouped machinery. They need not denote a single isolated protein assembly.

| Current name | Suggested display name | What the tooltip should explain |
|---|---|---|
| Complete nitrification | **Comammox respiratory chain** | [Comammox Nitrospira](https://www.nature.com/articles/nature16461) carries oxidation through nitrite to nitrate. |
| Transaminase | **Alanine aminotransferase** | Alanine represents the amino acid pool. The game groups glucose breakdown and nitrogen assimilation with the final transfer step. |
| Glyoxylate shunt | **Isocitrate lyase** | The enzyme stands for the glyoxylate shunt and the additional steps that make sugar from acetate. |
| Homoacetic fermentase | **Homoacetogenic complex** | The part combines glucose breakdown and the Wood–Ljungdahl machinery that produces the remaining acetate. |

Keep the three nucleotide pathways as coarse models pending evidence for the exact AMP balances. In particular, purine utilization alone does not establish the fate of the ribose. Also verify complete glucose oxidation for the named [Desulfotomaculum strains](https://pmc.ncbi.nlm.nih.gov/articles/PMC4149029/) before treating the sulfate route as strain-specific. The remaining entries passed the initial pathway screen. This is not experimental validation of every strain, ratio or energy yield.

## Implementation impact

- In a separate in-memory import, setting the [known lookup](js/chem.js#L214) to null left all 977 keys available despite the exemptions from rules 3 and 4. Removing a name alone cannot remove a reaction from this catalog.
- [Discovery](js/parts.js#L43) gives named reactions 20 times the base weight. [Genome generation](js/species.js#L91) gives them 32 times the weight in one selection step and [restricts the initial power pool](js/species.js#L155) to named reactions. Changing attribution can change seeded worlds.
- Separate display name, evidence type, example and sampling preference. Preserve current weights during copy edits. Replace the [editor's](js/editor.js#L120) blanket “not known from any living cell” with “No example recorded” for uncurated reactions.
- Before reweighting, check energyAt at 25 °C. Nitrogenase returns −0.072 and glucose-to-fatty-acid synthesis −7.13 MJ per balanced reaction, both eligible to supply energy. Compare founder and phototroph outcomes after any change.
- Check duplicate keys before object construction, verify curated keys resolve in the default catalog, and test that changing attribution alone preserves sampling. A runtime check of Object.keys(KNOWN) cannot see overwritten duplicates.
