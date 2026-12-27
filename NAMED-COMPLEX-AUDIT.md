# Named metabolic complexes

This audit covers the [default catalog](js/chem.js#L35) on `codex/named-complex-audit` ([PR #38](https://github.com/TetraspaceW/prokaryote-stage/pull/38), based on `codex/clade-audits`).

**Completed.** Removed 16 identical declarations, from Knallgas hydrogenase through syntrophic beta-oxidation. All 977 generated reactions and 54 named entries were unchanged. The recommendations below have no effect on gameplay until implemented.

**Use the signature enzyme when it identifies one reaction.** If the name could mean several reactions, name the chain or complex that distinguishes them. Include the substrate, product or direction in the name only where needed. Each display name should stand on its own. Reserve “Seen in” for supported organism examples. Keep a broader label when the catalyst is uncertain.

## Proposed catalog

Only 45 reactions change. 36 already have curated entries and 9 currently use generated names. **Bold** marks the proposed values that differ. A dash means no organism is listed.

| Key | Current name | Proposed name | Current “Found in” organism | Proposed “Found in” organism | Wikipedia page | Why |
|---|---|---|---|---|---|---|
| `glc+o2>co2+h2o` | Aerobic respiratory chain | **Cytochrome bo₃ ubiquinol oxidase** | Escherichia coli | Escherichia coli | [Electron transport chain](https://en.wikipedia.org/wiki/Electron_transport_chain) | Cytochrome bo₃ is a terminal oxygen reductase in glucose respiration. |
| `glc>ace` | Homoacetic fermentase | **Homoacetogenic complex** | Moorella thermoacetica | Moorella thermoacetica | [Acetogenesis](https://en.wikipedia.org/wiki/Acetogenesis) | Carbon fixation recovers CO₂ from glucose breakdown to yield a third acetate. |
| `ch4+no3>co2+h2o+n2` | Denitrifying methane oxidase | **Methane denitrification chain** | Methylomirabilis | **Methanoperedens and Methylomirabilis community** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | One partner makes nitrite from nitrate. The other reduces nitrite to N₂. |
| `ch4+so4>co2+h2o+h2s` | Reverse methanogenase | **Methane–sulfate respiratory chain** | ANME archaea | **ANME archaea and sulfate reducers** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | The archaea oxidize methane and their partners reduce sulfate to sulfide. |
| `ch4+no2>co2+h2o+n2` | Methane nitrite oxidoreductase | **Nitrite-dependent methane oxidation chain** | — | **Methylomirabilis** | [Methane monooxygenase](https://en.wikipedia.org/wiki/Methane_monooxygenase) | Internally generated O₂ activates methane. The nitrogen substrate is nitrite. |
| `ch4+no3>co2+h2o+no2` | Methane nitrate oxidoreductase | **Methane–nitrate reductase complex** | — | **Ca. Methanoperedens nitroreducens** | [Anaerobic oxidation of methane](https://en.wikipedia.org/wiki/Anaerobic_oxidation_of_methane) | Methane supplies electrons to nitrate reductase. Nitrite remains available to partners. |
| `ch4+no3>co2+h2o+nh3` | Methane nitrate oxidoreductase | **Methane-driven nitrate ammonification chain** | — | **Ca. Methanoperedens nitroreducens** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The proposed ammonifying branch reduces nitrite further and retains fixed nitrogen. |
| `h2+so4>h2o+h2s` | Sulfate reductase | **Hydrogen–sulfate respiratory chain** | Desulfovibrio | Desulfovibrio | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Hydrogen supplies the electrons for sulfate reduction to sulfide. |
| `ace+so4>co2+h2o+h2s` | Acetate–sulfate reductase | **Acetate–sulfate respiratory chain** | Desulfobacter | Desulfobacter | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Complete acetate oxidation supplies electrons for sulfate respiration. |
| `glc+so4>co2+h2o+h2s` | Sulfate respiratory chain | **Glucose–sulfate respiratory chain** | Desulfotomaculum | **—** | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Glucose use occurs in Desulfotomaculum, but complete oxidation to CO₂ needs strain-level evidence. |
| `fa+so4>co2+h2o+h2s` | Fatty acid–sulfate reductase | **Fatty acid–sulfate respiratory chain** | Desulfococcus | Desulfococcus | [Sulfate-reducing microorganism](https://en.wikipedia.org/wiki/Sulfate-reducing_microorganism) | Fatty acid breakdown supports sulfate reduction. Palmitate represents the lipid pool. |
| `h2s+no3>h2o+n2+so4` | Sulfide–nitrate oxidase | **Sulfide denitrification chain** | Thiomargarita | **Thiobacillus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Sulfide supplies electrons and nitrogen leaves as N₂. |
| `h2o+h2s+no3>nh3+so4` | Sulfide-dependent nitrate ammonifier | **Sulfide-driven nitrate ammonification chain** | Thioploca | Thioploca | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | Marine filaments couple sulfur oxidation to nitrate reduction and release ammonium. |
| `nh3+o2>h2o+no2` | Ammonia oxidation pathway | **Ammonia monooxygenase** | Nitrosopumilus | Nitrosopumilus | [Ammonia monooxygenase](https://en.wikipedia.org/wiki/Ammonia_monooxygenase) | The signature enzyme initiates ammonia oxidation. The modeled endpoint is nitrite. |
| `nh3+o2>h2o+no3` | Complete nitrification | **Comammox respiratory chain** | Nitrospira | **Comammox Nitrospira** | [Comammox](https://en.wikipedia.org/wiki/Comammox) | A single cell carries out both nitrification steps through to nitrate. |
| `nh3+no2>h2o+n2` | Anammox pathway | **Hydrazine synthase** | Brocadia | **Ca. Brocadia** | [Hydrazine synthase](https://en.wikipedia.org/wiki/Hydrazine_synthase) | Hydrazine is the characteristic intermediate of anammox, which combines ammonium and nitrite. |
| `h2+no3>h2o+n2` | Denitrification chain | **Hydrogen denitrification chain** | Paracoccus | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Hydrogen drives the complete sequence of nitrate reduction to N₂. |
| `h2+no3>h2o+nh3` | Nitrate ammonifier | **Hydrogen-driven nitrate ammonification chain** | Wolinella | **Wolinella succinogenes** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | Hydrogen oxidation supports nitrate reduction through nitrite to ammonium. |
| `h2+n2>nh3` | Nitrogenase | Nitrogenase | Azotobacter | **—** | [Nitrogenase](https://en.wikipedia.org/wiki/Nitrogenase) | Azotobacter uses nitrogenase, but the enzyme spends ATP and evolves H₂. The modeled reaction consumes H₂ and can earn ATP. |
| `co2+h2>glc+h2o` | Reverse Krebs complex | **ATP citrate lyase** | Chlorobium | Chlorobium | [Reverse Krebs cycle](https://en.wikipedia.org/wiki/Reverse_Krebs_cycle) | ATP citrate lyase cleaves citrate in the reductive cycle. Glucose represents fixed carbon. |
| `glc+nh3>aa+h2o` | Transaminase | **Alanine aminotransferase** | nearly all cells | **Escherichia coli** | [Alanine transaminase](https://en.wikipedia.org/wiki/Alanine_transaminase) | Alanine aminotransferase links pyruvate and alanine. The balance includes glucose breakdown and nitrogen assimilation. |
| `co2+h2+nh3>aa+h2o` | Reductive aminase | Reductive aminase | Methanococcus | **—** | [Alanine dehydrogenase](https://en.wikipedia.org/wiki/Alanine_dehydrogenase) | Autotrophic growth supplies carbon skeletons for amino acids. The alanine balance groups several steps. |
| `aa+o2>co2+h2o+nh3` | Amino acid oxidase | Amino acid oxidase | Pseudomonas | **—** | [L-amino-acid oxidase](https://en.wikipedia.org/wiki/L-amino-acid_oxidase) | Deamination liberates ammonia. Respiration of the remaining carbon accounts for the CO₂. |
| `glc+no3>co2+h2o+n2` | Nitrate respiratory chain | **Glucose denitrification chain** | Pseudomonas | **Denitrifying Pseudomonas strains** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Glucose supplies electrons to the chain ending in N₂. Donor use varies among strains. |
| `ace+no3>co2+h2o+n2` | Acetate nitrate oxidoreductase | **Acetate denitrification chain** | — | **Paracoccus denitrificans** | [Denitrification](https://en.wikipedia.org/wiki/Denitrification) | Acetate supports nitrate respiration with loss of fixed nitrogen as N₂. |
| `ace+no3>co2+h2o+nh3` | Acetate nitrate oxidoreductase | **Acetate-driven nitrate ammonification chain** | — | **Geobacter lovleyi** | [Dissimilatory nitrate reduction to ammonium](https://en.wikipedia.org/wiki/Dissimilatory_nitrate_reduction_to_ammonium) | The same donor and acceptor yield ammonium, retaining fixed nitrogen. |
| `ace>glc` | Glyoxylate shunt | **Isocitrate lyase** | Escherichia coli | Escherichia coli | [Isocitrate lyase](https://en.wikipedia.org/wiki/Isocitrate_lyase) | The glyoxylate shunt conserves acetate carbon for sugar synthesis. The exact yield is idealized. |
| `ace+h2o>co2+h2` | Acetate dehydrogenase | **Reverse Wood–Ljungdahl complex** | — | **Thermacetogenium phaeum** | [Wood–Ljungdahl pathway](https://en.wikipedia.org/wiki/Wood–Ljungdahl_pathway) | The pathway runs in reverse during acetate oxidation while a partner removes hydrogen. |
| `h2o>h2+o2` | Photosystem II core | **Photosystem II** | Cyanobacteria | **—** | [Photosystem II](https://en.wikipedia.org/wiki/Photosystem_II) | Photosystem II releases O₂, electrons and protons. Molecular hydrogen requires additional machinery. |
| `glc+h2o>co2+h2` | Dark-fermentation hydrogenase | **Bifurcating hydrogenase** | Thermotoga | **—** | [Hydrogenase](https://en.wikipedia.org/wiki/Hydrogenase) | Thermotoga illustrates the enzyme, but its acetate-producing route yields four H₂ per glucose. The model yields twelve. |
| `glc>ch4+co2` | Methanogenic consortium chain | **Glucose methanogenic chain** | anaerobic digesters | **Fermenters and methanogens** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Fermenters convert glucose to substrates that methanogens can consume. |
| `aa+h2o>ch4+co2+nh3` | Methanogenic consortium chain | **Amino acid methanogenic chain** | anaerobic digesters | **Amino acid fermenters and methanogens** | [Methanogenesis](https://en.wikipedia.org/wiki/Methanogenesis) | Partners release ammonia while breaking down amino acids before methane formation. |
| `aa+h2o>ace+nh3` | Stickland complex | **Alanine dehydrogenase** | Clostridium sporogenes | **—** | [Alanine dehydrogenase](https://en.wikipedia.org/wiki/Alanine_dehydrogenase) | This enzyme accounts for deamination. The two-alanine balance lacks the distinct donor and acceptor of a Stickland pair. |
| `ace>co2+fa+h2o` | Acetate lyase | **Acetate-fed fatty acid synthase complex** | — | **Escherichia coli** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Acetate supplies acetyl-CoA for fatty acid synthesis. The model oxidizes some acetate for reducing power. |
| `glc>co2+fa+h2o` | Glucose lyase | **Glucose-fed fatty acid synthase complex** | — | **Synechocystis** | [Fatty acid synthesis](https://en.wikipedia.org/wiki/Fatty_acid_synthesis) | Sugar metabolism supplies precursors for type II fatty acid synthesis. The game uses an idealized palmitate yield. |
| `fa+o2>co2+h2o` | Beta-oxidation chain | **Acyl-CoA dehydrogenase** | Escherichia coli | Escherichia coli | [Acyl-CoA dehydrogenase](https://en.wikipedia.org/wiki/Acyl-CoA_dehydrogenase) | FadE oxidizes activated fatty acids during beta oxidation. Respiration completes carbon oxidation. |
| `h2o+nuc>ace+co2+nh3+pho` | Purine fermentase | Purine fermentase | Clostridium purinilyticum | **—** | [Purine metabolism](https://en.wikipedia.org/wiki/Purine_metabolism) | Clostridium purinilyticum ferments purines. The complete AMP balance also requires accounting for ribose. |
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
| `h2o>h2+o2` | Keep **Photosystem II** for the water-oxidizing step. Explain that it releases O₂, electrons and protons, and that a hydrogenase produces the H₂ in this model. [PSII chemistry](https://pmc.ncbi.nlm.nih.gov/articles/PMC2614092/) |
| `ch4+no3>co2+h2o+n2` | **Methylomirabilis** uses nitrite. Retain nitrate-to-N₂ methane oxidation as a community balance when another organism supplies nitrite. See the ammonium alternative below. [Methane oxidation pathways](https://journals.asm.org/doi/10.1128/AEM.00124-19) |
| `fe3+nh3>fe2+h2o+n2` | Use **Dinitrogen-forming Feammox complex** here and **Nitrite-forming Feammox complex** below. The cited Acidimicrobiaceae sp. strain A6 produces nitrite. Remove A6 from the N₂ endpoint. [A6 study](https://journals.asm.org/doi/10.1128/AEM.02029-18) |
| `glc+h2o>co2+h2` | Use **[Bifurcating hydrogenase](https://pubmed.ncbi.nlm.nih.gov/31823008/)** for the hydrogen-producing step. *Thermotoga* would have to yield 12 H₂ per glucose here. Its familiar acetate-producing fermentation yields four and retains carbon in organic acids. Remove the organism attribution for the full balance. Adding acetate to the equation also introduces multiple balances under [rule 1](js/chem.js#L245). [Fermentation products](https://www.sciencedirect.com/science/article/pii/S0360319919302563) |
| `aa+h2o>ace+nh3` | **Stickland** fermentation pairs donor and acceptor amino acids. The model converts two alanines to three acetates and two ammonia. Use **[Alanine dehydrogenase](https://pubmed.ncbi.nlm.nih.gov/2501471/)** for the deamination step only. Drop the Stickland attribution for the full balance. [Stickland's experiments](https://portlandpress.com/biochemj/article-pdf/29/2/288/790723/bj0290288.pdf) |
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
| `ch4+no3>co2+h2o+no2` | **Methane–nitrate reductase complex**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | This branch supplies nitrite to the methane oxidizer above. Together the two reactions explain the community balance. |
| `ace>co2+fa+h2o` | **Acetate-fed fatty acid synthase complex**, [E. coli fatty acid synthesis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) | Prioritize the reaction already used for membrane growth. |
| `glc>co2+fa+h2o` | **Glucose-fed fatty acid synthase complex**, [cyanobacterial type II fatty acid synthesis](https://www.osti.gov/servlets/purl/1171495) | Both routes group precursor supply with fatty acid synthesis. Their exact yields are model balances. |
| `ace+no3>co2+h2o+n2` | **Acetate denitrification chain**, [Paracoccus denitrificans](https://ir.lib.nycu.edu.tw/server/api/core/bitstreams/7559d3ce-103f-4573-afdc-155d90c33667/content) | Connects the starting acetogen's product to nitrate respiration and nitrogen loss. |
| `ace+no3>co2+h2o+nh3` | **Acetate-driven nitrate ammonification chain**, [Geobacter lovleyi](https://pmc.ncbi.nlm.nih.gov/articles/PMC4579468/) | Currently shares the preceding reaction's generic name despite retaining fixed nitrogen. |
| `ace+h2o>co2+h2` | **Reverse Wood–Ljungdahl complex**, [Thermacetogenium phaeum](https://journals.asm.org/doi/10.1128/jb.187.10.3471-3476.2005) | Reverse of the starter's Wood–Ljungdahl reaction. The bacterium performs this half while a partner removes hydrogen. The game charges energy at 25 °C. |
| `ch4+no3>co2+h2o+nh3` | **Methane-driven nitrate ammonification chain**, [Ca. Methanoperedens nitroreducens](https://journals.asm.org/doi/10.1128/AEM.00124-19) | Qualify as the ammonium branch. Nitrite is also a major endpoint. |

## Why prioritize acetate for palmitate?

Both acetate and glucose can supply acetyl-CoA. Use **Acetate-fed fatty acid synthase complex** and **Glucose-fed fatty acid synthase complex** to distinguish the two precursor routes. The [type II system](https://pmc.ncbi.nlm.nih.gov/articles/PMC3856887/) uses activated intermediates and reducing equivalents that the game combines into a net balance.

| Modeled inputs | Modeled products | Recommendation |
|---|---|---|
| 23 acetate | 2 palmitate + 14 CO₂ + 14 H₂O | Name first. The model oxidizes some carbon to supply reducing power. |
| 23 glucose | 6 palmitate + 42 CO₂ + 42 H₂O | The glucose route includes the conversion of sugar into precursors. |

[Built-in membrane synthesis](js/cell.js#L414) uses acetate when a cell is short of fatty acids. It releases excess energy as heat. A separately installed complex using the same key can earn ATP under the general reaction rules. Keep these cases distinct when reviewing the energy budget.

## Other display names

Three routes share [acetyl-CoA synthase](https://pubs.acs.org/achre4/article/37/10/775/3453492/Unraveling-the-Structure-and-Mechanism-of-Acetyl), so use complex names to distinguish CO₂ fixation, acetate oxidation and glucose fermentation.

| Current name | Suggested display name | Reason for the name |
|---|---|---|
| Sulfide-dependent nitrate ammonifier | **Sulfide-driven nitrate ammonification chain** | The sulfur starter retains fixed nitrogen as ammonium. |
| Anammox pathway | **Hydrazine synthase** | This signature enzyme represents the full ammonium–nitrite reaction. |
| Ammonia oxidation pathway | **Ammonia monooxygenase** | The chain produces nitrite, which other cells can oxidize further. |
| Complete nitrification | **Comammox respiratory chain** | [Comammox Nitrospira](https://www.nature.com/articles/nature16461) carries oxidation through nitrite to nitrate. |
| Aerobic respiratory chain | **Cytochrome bo₃ ubiquinol oxidase** | This [E. coli terminal oxidase](https://www.nature.com/articles/nsb1000_910) reduces oxygen at the end of glucose respiration. |
| Beta-oxidation chain | **Acyl-CoA dehydrogenase** | [FadE](https://www.kegg.jp/entry/eco%3Ab0221) acts on activated fatty acids. Other enzymes complete oxidation. |
| Sulfate reductase | **Hydrogen–sulfate respiratory chain** | [DsrAB](https://www.sciencedirect.com/science/article/pii/S0006291X1301807X) acts on sulfite after sulfate activation and reduction. The other sulfate routes share this enzyme, so name each chain for its donor. |
| Acetate–sulfate reductase | **Acetate–sulfate respiratory chain** | Acetate supplies electrons. |
| Sulfate respiratory chain | **Glucose–sulfate respiratory chain** | Glucose supplies electrons. |
| Fatty acid–sulfate reductase | **Fatty acid–sulfate respiratory chain** | Fatty acids supply electrons. |
| Nitrate respiratory chain | **Glucose denitrification chain** | Glucose supplies electrons and the chain releases N₂. |
| Sulfide–nitrate oxidase | **Sulfide denitrification chain** | The N₂ endpoint distinguishes this chain from sulfide-driven ammonification. |
| Denitrification chain | **Hydrogen denitrification chain** | Hydrogen supplies electrons and the chain releases N₂. |
| Nitrate ammonifier | **Hydrogen-driven nitrate ammonification chain** | The cell uses hydrogen to reduce nitrate through nitrite to ammonium. |
| Transaminase | **Alanine aminotransferase** | Alanine represents the amino acid pool. The game groups glucose breakdown and nitrogen assimilation with the final transfer step. |
| Glyoxylate shunt | **Isocitrate lyase** | The enzyme stands for the glyoxylate shunt and the additional steps that make sugar from acetate. |
| Reverse Krebs complex | **ATP citrate lyase** | Citrate cleavage is a distinguishing step in the [reverse cycle in green sulfur bacteria](https://journals.asm.org/doi/10.1128/AEM.02473-10). |
| Homoacetic fermentase | **Homoacetogenic complex** | The part combines glucose breakdown and the Wood–Ljungdahl machinery that produces the remaining acetate. |

Keep the three nucleotide pathways as coarse models pending evidence for the exact AMP balances. In particular, purine utilization alone does not establish the fate of the ribose. Also verify complete glucose oxidation for the named [Desulfotomaculum strains](https://pmc.ncbi.nlm.nih.gov/articles/PMC4149029/) before treating the sulfate route as strain-specific. The remaining entries passed the initial pathway screen. This is not experimental validation of every strain, ratio or energy yield.

## Implementation impact

- In a separate in-memory import, setting the [known lookup](js/chem.js#L214) to null left all 977 keys available despite the exemptions from rules 3 and 4. Removing a name alone cannot remove a reaction from this catalog.
- [Discovery](js/parts.js#L43) gives named reactions 20 times the base weight. [Genome generation](js/species.js#L91) gives them 32 times the weight in one selection step and [restricts the initial power pool](js/species.js#L155) to named reactions. Adding or removing a nonempty organism example can change seeded worlds. Changing the display name alone preserves these weights.
- Separate display name, evidence type, example and sampling preference. Preserve current weights during copy edits. Replace the [editor's](js/editor.js#L120) blanket “not known from any living cell” with “No example recorded” for uncurated reactions.
- Before reweighting, check energyAt at 25 °C. For installed complexes, nitrogenase returns −0.072, acetate-fed fatty acid synthesis −0.690 and glucose-fed synthesis −7.130 MJ per balanced reaction. All three can supply energy in the model. Compare founder and phototroph outcomes after any change.
- Check duplicate keys before object construction, verify curated keys resolve in the default catalog, and test that changing attribution alone preserves sampling. A runtime check of Object.keys(KNOWN) cannot see overwritten duplicates.

</details>
