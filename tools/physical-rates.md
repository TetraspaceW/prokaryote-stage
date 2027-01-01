# Planetary rates on the geological clock

The [bibliography](../REFERENCES.md) groups sources by process and lists
background reading on possible changes to oxidative weathering separately.

[Planet chemistry](../js/planet.js) converts years to simulated seconds with
`GEO.myr × 10⁶`. Annual molar fluxes use `perSecond` and the receiving pool's
inventory and area. The biological flux conversion combines the
[physical copy time and cell mass](goe.md#standing-biomass-and-geological-turnover)
with `ecology.biologyMultiplier`, the representation of local patches across
the planet. Only `doublingHours` sets the physical duration of a copy.
The offline simulation advances 90 Myr per evolutionary turn. In the
game, `ecology.swimSecondsPerMyr` sets a fixed pace of 1.5 seconds of
active swimming per Myr. A player dividing after 90–180 seconds will
advance 60–120 Myr, with 135 seconds corresponding to one offline turn.
Time spent in the editor or paused adds nothing. Organic burial occurs
through deep-sea sedimentation.

Modern budgets, laboratory measurements and early-Earth estimates
constrain different parts of the model. The [calibration](goe.md)
uses one set of parameters for all starts. It varies how many cells a
patch represents, the supply of reactive phosphate and the removal of
uneaten organics. The reservoir volumes, clocks and stoichiometry stay fixed.

## Climate and environmental feedbacks

The [model table](../data/geology.json) separates external history from
feedback. The increase in subaerial volcanism near 2.4 Ga follows a timing
proxy from [Liebmann et al.](https://doi.org/10.1111/ter.12594). The midpoint,
20 Myr smoothing and volcanic fractions are scenario choices. The simulation
does not prescribe a change in atmospheric oxygen on that date.

Each latitude band exchanges heat with its neighbours. Ice reflects
sunlight and limits local light and gas exchange. Outgoing radiation
increases linearly with temperature up to the blackbody limit. CO₂ warming
grows logarithmically. Methane and nitrous oxide warming saturate. The
coefficients are approximations. Each era starts at 10 °C by default,
so changing the warming terms or the other starting gases also changes
the opening CO₂ inventory. The search holds every other gas at its
starting amount, including the trace gases the starting water supplies.

The same solar luminosity curve sets how much light reaches life. The
habitat tables give light as it was at 1.7 Ga, where the calibration runs
end. Earlier, each habitat receives that light times the Sun's brightness
relative to 1.7 Ga: 84% at 4.2 Ga, 92% at 2.8 Ga and 96% at 2.2 Ga. Ice
shading applies on top. The `sunlight` and `uvReach` variables in process
rates and virus decay keep only depth and ice shading, because incident UV
is set separately.

All eras share one reference climate. The temperature solver starts on
the warm branch at 288 K with present solar luminosity, $p_0 = 280$ ppm
CO₂ and no other gas. With the default table it settles at a global
mean of 288.83 K. Habitat temperature offsets use that reference's
latitude bands or deep temperature. Changing an era's opening atmosphere
leaves the reference unchanged.

Assume silicate weathering at this reference balances the model's
modern volcanic estimate of 7.5 Tmol C/yr ([Gerlach 2011](https://doi.org/10.1029/2011eo240001)). The early
volcanic supply is independently set to 15 Tmol C/yr. For pressure $p$
and temperature $T$, the common response is

$$f(p,T,T_0) = (p/p_0)^{0.3} e^{0.1(T-T_0)}.$$

Land gets three quarters of the reference rate, multiplied by $f$ at
the mean surface temperature and the ratio of current to reference
ice-free land area. This uses the same land emergence proxy as river
phosphate. Basalt gets the remaining quarter, multiplied by $f$ at deep
temperature. It can still consume CO₂ under a frozen surface.

Atmospheric pressure sets the equilibrium target for exposed waters.
Divide $C_0\sqrt{p/p_0}$ by the volume below the mixed layer, where
$C_0$ is 3.2 × 10¹⁸ mol. Each [water reservoir](../data/README.md#reservoirs)
holds its own carbon. Cells and minerals draw on the local inventory.
Air holds only the gas. The model
uses one inorganic carbon pool for bicarbonate, carbonate and dissolved
CO₂, including for cellular uptake. This omits differences in cells'
ability to use bicarbonate. Local sampling and uptake still limit access.
Inland waters use the same equilibrium by default.

At equilibrium the model lowers deep pH by half a unit for each
tenfold pressure increase relative to $p_0$. Each habitat responds to its
actual dissolved concentration relative to the reference concentration.
A tenfold decrease raises its pH by one unit times its local sensitivity.
Both changes are bounded to ±1.5 before local attenuation.

For a free virus the decay multiplier is
$1 + 6(1-f) + 24L + 8S$, where $f$ is environmental fit, $L$ is local
light and $S$ is silt. Each hazard adds to the same decay rate. The
swimming game and population model use this rule together.

## What one cell can do

A population out of sight is a [settled plan](../js/cell.js) of its
swimming cell: every store holds steady, so what the cells take in or
make equals what they use, give off or build into daughters. The plan
uses the swimming cell's own rules for each complex: its top rate in
this heat, acidity, light and oxygen, what it earns or costs in ATP,
and how a full store of its inputs limits it. Stores then drop out
except for three things they decide:

- Each complex makes only what is asked of it. Copying asks for
  building blocks, and each complex asks the makers of its inputs
  for enough to feed it and to keep their level where it can run as
  fast as it is asked (substrate saturation). So nitrogenase stops
  once the water holds enough ammonia for what uses it, as ammonium
  shuts it off in real cells. A complex that earns ATP also runs for
  that, faster the emptier the ATP store, and stops when the store is
  full and nothing needs its products, as a high energy charge shuts
  down catabolism in real cells. A store that its users have drained
  asks its makers for what the users are asked to make, so a chain
  refills from the end that is short.
- A compound that leaks out (a gas, or one the cell does not keep)
  sits inside at the water's level plus what the cell pushes out
  through it, so holding it where its users need it costs what leaks.
  A complex works on a leaking input at the level inside, so it idles
  more slowly in water that holds little of it, and its users need
  the water to supply it (substrate saturation, as tangent limits on
  uptake).
- A kept store holds what the cell uses. Whatever its makers make
  beyond that, such as a coproduct nothing uses or the waste of
  energy metabolism, overflows.
- Copying comes first on every store it draws from. It can spend ATP
  and each building block down to 30% of the store, while complexes
  only use what is above 35%.
- A daughter takes half of every store. Of the ATP store a newborn
  counts the 30% copying leaves, and then as much more, up to a full
  store, as the cell has energy to spare once it has grown: a cell
  that growth keeps short of ATP divides with its store near 30%, one
  that is not divides with it nearly full. Of the other stores a
  newborn counts only the 30% reserve that copying leaves. The rest of
  what a daughter takes returns to the water when it dies, so the
  population's books leave it in the water.

[Agreement tests](../tests/agreement.test.mjs) run swimming cells for
24,000 seconds in fixed water and compare their long-run average with
the plan, counting the stores each daughter takes as the plan does.
Founders and random mutants agree on growth to within about 10% at the
median (0.8–1.2 from the 10th to the 90th percentile), and growing
cells on exchange to within about 20% at the median. The rest of the
exchange gap is ATP: a swimming cell runs every ATP-earning complex by
the same share of its rate, while the plan uses the ones that need the
least running. Exchange is compared only for cells that copy within the
last 4,000 seconds or barely grow: a slower cell spends that whole
window in one phase of its cycle. Cells close to break-even can also
differ more, because a few per cent more uptake there can multiply
growth.

The [cell budget](../js/flux.js) solves the plan again on every
chemistry trial, as a linear programme over how far each reaction runs.
The cell pays for maintenance first, then runs the makers of leaking
products that the water feeds, then makes as many complete copies as
its food and energy allow, then runs what is left: makers that draw on
its own stores or pay with ATP, and its idling ATP routes. Each
reaction can slow independently. Its inputs, outputs, water and energy
change together. The water enters only as limits: uptake, catches of
flakes, the room it leaves for leaking products, and how saturated it
keeps leaking inputs. So richer or poorer water needs no new plan, and
the chemistry solver's Jacobian sees every one of these limits that
binds.

## How a habitat shares food

At the start of a chemistry substep, [each lineage](../js/biology.js)
works out what it can do in the opening water. A stock smaller than one
molecule across the entire habitat counts as unavailable for feeding.
The stock stays in the water.

The census predicts two outcomes for the same interval. In a feeding
patch the cells run their metabolism and can reproduce. Elsewhere they
rest or starve at the opening rate, without running reactions or copying
themselves. Both groups suffer losses to infection and crowding. Dead
bodies recycle locally. A compound completely supplied by recycling
needs no extra draw from the water.

For each remaining import, divide the planned per-cell uptake by the
membrane's collection rate per unit concentration. This gives the water
concentration needed to support the plan. The smallest ratio of available
to required concentration, capped at one, sets the fraction of patches
that can feed. For example, if the water supplies only half the required
acetate, half the patches can run the plan. They also account for half
its births, solvent use and exports.

If some cells run short of ATP, others may still reproduce fast enough
to replace them. Such a patch keeps feeding on its current diet. If
energy losses exceed births and the reference water supports net growth,
use the reference diet as the feeding case. Interpolate between the two
net rates to find the supply at which births just cover losses. Only the
food above that threshold supports feeding patches. For example, if
the threshold is at half the assay supply, a supply of three
quarters can support half the patches. A [recovery test](../tests/integration.test.mjs)
checks the surviving cells and methane against the acetate actually used.

The [water solver](../js/bulk.js) finds these fractions together with
mixing, weathering and reactions. It never awards the first species in
the list first access to the food. A reaction that returns a limiting
substrate can sustain more activity during the same interval. A pathway
that needs a new substrate or a different allocation can start at the
next substep.

For a prescribed diet, the solver can try the limiting food halfway
between starvation and full feeding. For a measured diet, several
inputs can substitute for one another. The solver brackets the change
in time spent feeding, then adjusts the trial concentrations of the
inputs the colony uses up. The solved water still has to pay for every
reaction and birth.

A trial changes no living population. The accepted census counts deaths
across all patches before retiring parent bodies. It uses the same body
composition for the water balance, the inventory check and the population
passed on to evolution. A [two-habitat test](../tests/integration.test.mjs)
follows oxygen from the shallows through the air to a spring, where
respiration continues after the producer disappears.

Each habitat interacts with its own water and the shared reservoirs.
The solver stores just those derivatives for each habitat, plus the full
rows for shared reservoirs. During backtracking, an error in one pool can
rule out a trial. Only a full balance can accept one. For repeated chemical
steps the solver can use the previous transfers as its first guess. If
the community can turn over rapidly, the solver starts each update from
the actual water and tries the full interval again. A brief shortage in
one community should not force its successor onto the same tiny steps.

When feeding crosses saturation, the solver can bounce between two
different estimates of the limiting nutrient. During damped recovery it
holds feeding fixed while estimating slopes in the pool with the largest
error. Each trial still recalculates the entire diet. The ordinary slopes
return when damping ends, and only the fluxes of the accepted balance
enter the inventories.

Near maintenance, a small change in one nutrient can flip a colony
between starving and feeding. In the narrow transition where only part
of a patch has enough power, the [population solver](../js/biology.js)
accounts for the shortfall through the occupied fraction. Charging the
same deficit to the fed cells would erode a colony under steady delivery.

The [bulk solver](../js/bulk.js) normally aims for a residual below
$10^{-14}+10^{-10}\max(q_0,q_1)$ in each inventory coordinate. When
rapid turnover stalls convergence it can use the existing fallback
ceiling of $10^5$ times this tolerance earlier. The solver still checks
each withdrawal against the available stock. Before committing, the
[planet](../js/processes.js) checks each pool's receipts and the balance
of atoms across water, air, cells, rock and external transfers. Those
checks protect the inventories. The [pulse tests](../tests/integration.test.mjs)
check the separate question of how accurately the solver follows a
changing rate over time.

For passive exchange, a difference in concentration below the smallest
normal floating-point number can lose precision when converted between
volumes. The solver leaves such gradients in place without crediting
either side. It still mixes fresh inputs and checks each withdrawal.

During swimming, a [worker](../js/chemistry-worker.js) solves a copy
of the inputs. Elapsed time stays pending until the result is accepted.
The game discards stale results after changes in the population or
genome. The [opening and worker tests](../tests/opening.test.mjs)
compare the inventories and populations with synchronous play.

## Background population clock

The [census conversion](goe.md#standing-biomass-and-geological-turnover)
assigns each unit of cellular material a fixed amount in moles. The
default clock converts 45 seconds of assay time to 12 hours, allowing
at most two copies per day before nutrient or energy limitations.
The player runs at game speed.

For each accepted chemistry substep, the population solver integrates
constant per-cell birth and death rates over that biological duration.
The time lived by feeding cells sets metabolic exchange and solvent
use. The cell-minutes recorded for selection include resting cells too.
Each death returns the full body to its biome's water, including the
last cells at extinction. Once a population dies out, it stops consuming
resources.

### Shared planetary steps

The evolution clock keeps its 0.5 Myr intervals. Within an interval,
the [planet](../js/planet.js) advances population, chemistry and climate
together. A change of genome starts with a short step so that cells can
replace their inherited machinery before the next assay.

Competition sets no step length of its own. Surface lineages share
attachment space by claims that grow at the same pace however an interval
is divided (see [competition and infection](#competition-and-infection)),
so a run of short steps neither hastens nor slows a takeover. Growth rates
are re-evaluated at every step, so changing food supplies can still
reverse a competitive advantage from one step to the next.

During the first interval, a planet with at least 10⁻⁶ of today's
oxygen starts with updates of at most 125,000 years. This resolves
the consumption of inherited oxygen as deep water mixes.

If a trial longer than 125,000 years changes atmospheric oxygen by
more than 25% of the larger endpoint, the planet retries at 125,000
years. For an ordinary 0.5 Myr interval this gives four updates of the
biosphere, atmosphere and climate. Use at least 10⁻⁶ of modern oxygen
as the comparison scale so noise near zero cannot force retries. The
test never clips oxygen. If a trial already crosses this bound and
needs further refinement or stalls, the solver can discard it and
request a shorter update. During a sustained transition, the last
accepted oxygen slope can select another short update directly. The
projection never sets a reservoir's contents.

Chemistry can still take smaller steps to balance the water. A newly
funded colony starts on the 125,000-year schedule. A genome change
starts with one shorter exposure to the inherited machinery. After
that census the new diet can try the rest of the interval directly
unless the observed change already exceeds the oxygen bound. A
trend measured on the parental diet cannot predict the new diet.
The same atmospheric change and budget checks still apply.
Recovery from a failed solve is more gradual. Each successful short
update doubles the next trial up to that same limit. Only accepted
updates change stocks, phages, births, deaths or elapsed time.
The [worker tests](../tests/planet-selection.test.mjs)
check this schedule and the rollback of rejected trials. Fast pulses
can shift in time or disappear at this resolution.

When a measured diet permits more than 1/ε² copies during an
update (100 at the default activity tolerance of 0.1), a failed full
trial can instead start with a logarithmic grid. The first attempt
at each segment ends at 0.1%, 1%, 10% and 100% of the update. The
solver can still subdivide each segment. It weights rate changes by
the fraction of the update affected, retaining local resolution when
few copies are possible. If most surplus ATP is unused because another
nutrient limits division, the solver also checks the births paid for
and how much of the current copying rate the remaining power can
support. A colony filling vacant space can reach the same population
with very different turnover. Refine a significant rate change if the
difference in potential births exceeds both a full habitat and all
births so far in this update. The [integration tests](../tests/integration.test.mjs)
compare a decaying surplus with its analytic birth count across four
interval lengths. The activity tolerance controls refinement and gives
no guarantee of a particular error for each lineage.

### Food in swimming water

At concentration `c[i]`, one grid square contains `c[i] × HOLDS[i]`
dissolved units of compound `i` in every biome. The same conversion
applies to uptake, spills, and the water sampled in growth and evolution
calculations. Starting concentrations still vary by habitat. Chemistry,
circulation, uptake and recycling change them as the world evolves.

A [swimmer](../js/world.js) senses concentrations along its body. Each
covered square receives a share of the cell's releases proportional to
the length of the body over it. At maximum uptake the most covered
square empties. A square with half as much coverage gives up half of
its own dissolved stock.

The dissolved concentration describes what remains after uptake. Cells
in the live window can also intercept fresh debris. Each accepted
population step records the mass of the dead across all chemistry
substeps. Dead biomass and excretions are already included in the
planetary mass balance. To sample these releases for swimming, multiply
their concentrations by the storage per square and `squaresPerFlux`
(the number of squares divided by `lifeScale`). This recovers the
activity of the local population over the accepted planetary interval.
Multiply by `GEO.myr × ecology.swimSecondsPerMyr` to sample that activity
for the swimming time covered by the interval. This keeps local food
delivery per swimming second independent of the speed of geological time.

For glucose, amino acids, lipids and nucleotides, the biome stores `CLUMPS` times
the dissolved inventory. The window treats `1 − 1 / CLUMPS` of the
release as particulate and samples the same fraction of the
population as it does for living cells. Half of each structural material
goes into flakes, as in local cell lysis. Patches release the rest
and sampled excretions into the shared grid where all cells feed.
Both clouds and flakes average 22 units apiece. The number of each
is stochastically rounded, so a single swimming window can differ
from its expected share of the inventory.

Newly explored water samples each biome's recent debris. The expected
amount decays with the existing 200-second patch and 380-second flake
times on the swimming clock. These are gameplay approximations. New
worlds and saves without debris initialize this estimate from the
biome's particulate inventory. In older saves with debris, only releases
above the estimated surviving initial stock are rescaled. New saves
retain the local estimate. Actual positions are sampled on entry.

### Outlets, brine and mats

The sulfur mat samples fresh sulfide, the cold seep samples methane and
sulfide, the hot spring samples hydrogen, ferrous iron and CO₂, and the
acidic pool samples sulfide and CO₂. The spring and pool are locally up to
22 and 40 °C warmer respectively. These peaks and the spacing of one
outlet per unobstructed 160 × 160 µm block are gameplay assumptions.
[Chocolate Pots](https://pubmed.ncbi.nlm.nih.gov/10858577/) motivates
putting ferrous iron within reach of sunlit cells.

The window samples each accepted delivery once, including hydrogen from
rock oxidation. Divide the delivery by liquid depth and use the local
time conversion for excretions. For a square receiving mass $M$ in
concentration units over $n$ changes of water, the excess over the
background tends towards $M/n$ by a fraction $1-e^{-n}$. As $n$ goes to
zero, the increment tends to $M$. A spring can flush many times in one
planetary step. The visible wisp marks fresh delivery, and cells compete
for it on the ordinary diffusion grid.

Sulfur mats have repeated bands 80 µm thick. A sine wave raises sulfide
towards the sediment and lowers O₂, nitrate and nitrite by the same
fraction. Each substance averages to its own bulk concentration through
a complete pair of bands. Swimming between them can reward nitrate
storage, as in [Thioploca](https://www.nature.com/articles/374713a0).
In polar water the model puts up to 60% of the nongaseous solutes into
forking channels. Each arm has a triangular concentration profile
normalised by its width. The ice and mat geometry is a local sample.
It adds no flux to the planetary budget.

### Competition and infection

The solver estimates the number of competitors in a step as the residents
plus the net offspring they could supply at their starting rates. Over a
whole 0.5 Myr interval each lineage's additional claim is `population × g`,
with `g = max(0, births − starvation) × duration` and rates per cell per
active second. A shorter step of `h` claims `population × ((1 + g)^(h /
0.5 Myr) − 1)`: the same share of the whole-interval growth, compounded.
Dividing an interval into N steps then claims exactly what one step does,
so competition proceeds at the same pace however finely it is resolved.
Even the shortest step spans many generations, so without this the claim
would reallocate the whole habitat once per step whatever its length, and
short steps would speed takeovers up in proportion.

In open water, the ice biome and the shallows, cells draw from the same
water. The coupled chemistry solve pays for every copy and slows growth
when any required substrate or ATP runs short. Plankton have no additional
standing-stock ceiling. Incoming cells can arrive in dense waters too.
Surface communities still compete for attachment space.

Each suspended lineage loses cells through aggregation. For equal spheres
of radius `a` and diffusivity `D`, the Brownian encounter volume per second
is `4π(2a)(2D)`. Stokes–Einstein makes `aD` independent of radius at a given
temperature. Divide by the sampled patch volume and convert from physical
to assay seconds. Each unordered pair contributes one encounter, and a
successful encounter removes both cells. Their bodies return to the local
detritus budget once, as with other mortality. This assumes recycling
within the habitat before any subsequent transport to the deep sea.

The effective removal probability per encounter is provisionally 0.1.
[Modern picocyanobacteria aggregate under some culture conditions](https://doi.org/10.3389/fmicb.2019.01864),
including interactions with other species. [Experiments with diatoms](https://doi.org/10.3354/meps159075)
illustrate how much sticking depends on species and conditions. The model
assumes a common efficiency. The survival of aggregated cells, fragmentation
and differences among ancient habitats are unresolved.

All plankton share the sampled volume `V`. With abundances `Nᵢ` and
total `N`, use one effective patch volume `V × Σ(Nᵢ/N)²` for the
[population calculation](../js/planet.js). At a common temperature,
summing the initial losses across lineages now gives the collision
rate for `N²/V`. Splitting a culture into two equal lineages gives
each half the volume and leaves total losses unchanged. The quadratic
loss still falls most heavily on abundant lineages, allowing rarer
competitors to establish.

This approximation holds the effective volume fixed during one
planetary step. The next step measures it again from the new populations.
Changes in their relative abundance between measurements can change
the timing and strength of a bloom.

With `k` the effective encounter coefficient, population `N` follows
`dN/dt = rN − kN²`, where `r` is per-cell growth net of starvation and
transient infection. During each chemistry substep the solver integrates
both population and cell-time analytically. At zero net growth,
`N(t) = N(0)/(1 + k N(0) t)`. For positive growth the unconstrained
equilibrium is `r/k`. A persistent phage can hold a lower density
only if the hosts replace the aggregation losses there. Once that density
is reached, lysis takes the remaining surplus.

For each strain and susceptible lineage the coexistence density is
`(decay + washout) / (encounter × (burst − 1))` when burst exceeds one and net host
growth is positive. On surfaces allocate space proportionally, fixing
each host that reaches this density and dividing the remaining budget
among the others. Lysis of surplus hosts still recycles their biomass.
The solver counts this mortality separately from competitive displacement.
When no growing host can sustain a strain, a finite outbreak and decay
replace the equilibrium approximation.

In plankton, estimate an encounter volume from the larger of the
diffusive and straight-swimming kernels
([Slomka et al. 2023](https://doi.org/10.1098/rsfs.2022.0059)).
Surface encounters still use a swept area. Both use the dispersed
fraction sampled in the swimming window, wall protection, receptor
compatibility and environmental fit. Rates use the water at the start
of a step. Shared hosts and multiple simultaneous outbreaks are approximate.

An infection can access protein already committed to division. Under
uniform copy progress x from zero to one, linear assembly gives an average
accessible fraction `mean(x/(1+x)) = 1 − ln 2` of existing protein.
Only growing hosts have this reserve. They still have to supply ATP and
nucleotides. Phage particles are a population proxy. On the geological
clock lysis and eventual particle decay return a single booked body.
[Wilson et al. 1996](https://doi.org/10.1111/j.0022-3646.1996.00506.x)
provide evidence for nutrient-dependent infection. The protein allocation,
burst sizes and dispersed fraction are game assumptions.

A local founder first takes available body materials from its water.
If any are missing, it can assemble them using its measured metabolism,
including the costs in ATP, substrates and water. This lets a producer
establish in the lower sunlit ocean before any food has reached it.
Assembly time is bounded by one population interval at the opening and
by the smaller of elapsed planetary time and one settlement interval
for later local founders. A colony carried by a current already has a
body paid for by its donor.

Before drawing a new patch, project the funded founders through one
population interval in the starting water. Let strains seek uncovered
hosts in that projection, then project again with those strains present.
Both projections use the same cell budgets because no food has moved.
Return excess bodies and pay for any increase in the standing population.
Only the actual assembly and disassembly exchanges affect the water.
Neither projection advances planetary time or runs geological reactions.
Nutrient mixing and colonisation can change this initial balance. Ensemble
runs initialise each habitat this way at time zero, keeping migration on
its ordinary schedule.

A settled plan costs about as much as one solver substep (about
0.3 ms). It is rebuilt only when its machinery changes, or when the
temperature, pH or light at home (and, for cells that oxygen harms,
the oxygen) has moved far enough to change its complexes' top rates:
0.5 K, 0.05 pH units, 2% of the light or a fifth of the oxygen. Solver
retries and subdivided substeps never rebuild it.
Each substep checks uptake and ATP against the opening water. The
[feeding fraction](#how-a-habitat-shares-food) responds to each trial
concentration as the water balance settles.

After each completed 0.5 Myr interval, every biome samples one uncovered
wild host by abundance, if any exist. A strain on a related receptor can
split off a variant targeting that host. Otherwise a strain can arrive
from the background population. A variant inherits a share of its parent's
density. A new colony that arrives without a matching strain also encounters
this pool before it starts growing. Every strain must establish through the
same infection dynamics. Solver retries give no extra arrivals. The camera
only determines which arrivals are sampled locally. Individual infections
and mutations still happen during play.

Food can return during a chemistry step. When the host starts copying,
a matching virus may then have enough material to hold it at the invasion
density. The conditional limit only restricts additional growth. If the
accepted population reaches it, the excess deaths count as lysis. Dividing
the lysis count by integrated host time and the encounter coefficient gives
the estimated virus density. A failed recovery gives the virus no credit.

### Wild evolution

The first wild producer in a community is evaluated without organic
food. It makes acetate from hydrogen and carbon dioxide or from sugar
made by an anoxygenic photosystem. A separate enzyme converts acetate
to fatty acids, carbon dioxide and water. The cell pays the usual costs
of encoding and building that enzyme. Other cells can import fatty acids
or acquire synthesis through mutation. The assay changes no reservoir.

An offscreen population able to reproduce without preformed organic
building blocks or acetate competes in that same water for a whole-lineage
replacement. The cell assay ranks candidates by complete, funded copies.
For lineages without a fatty acid synthesis pathway, the assay retains
the local fatty acid concentration for both the parent and its competitors.
This prevents a mutant that depends on the parent's organic output from
replacing the entire parent population on the strength of that subsidy.
This simplification can miss transitions to cross-feeding. Other lineages
and local selection retain the learned growth and mortality scores.
An unfinished replacement cannot branch offscreen and a failed mutation
does not create another identical planetary population.

Wild oxygen-evolving enzyme proposals require an existing light reaction
centre. When the enzyme draw proposes a different electron donor for
light-driven carbon fixation, an existing compatible centre can change
donors while keeping its other properties. Previously the proposal
also had to hit that exact gene in a second random draw from all parts.
Removing this draw increases the frequency of donor substitutions in
larger genomes. A candidate must still outcompete its parent.
[Cardona (2019)](https://doi.org/10.1098/rsob.180246) discusses the shared
evolutionary history of reaction centres. The prerequisites, mutation
probabilities and representation of a photosystem by a game part are
hypotheses. They give no age or oxygen trigger for the innovation.

At settlement checks (every 12 Myr) and between generations, an empty
biome can receive a colonist. If there is no viable donor, a new
founder draws its body materials from the biome. A snapshot taken just
after settlement may count a lineage that dies in the next chemistry step.

At the same checks, an occupied marine biome can receive colonists
while residents survive, including within the swimming window. Both
habitats must exchange water with the ocean. Plankton drift even in
dense populations. For attached cells, when the unused fraction
of the habitat budget is at least that of a founding community
(128 out of 10,752 squares), the probability of an attempt equals
that unused fraction. We sample by total abundance among viable donors whose species name is absent at
the destination. Transfer conserves volume-weighted cell counts, biomass
and associated phages. These are game approximations to dispersal.
The checks use no oxygen or age criterion.

## Air

Values are e-folding times unless specified. Several removal routes can act
on the same gas. The implicit integrator solves their rates together over
a 0.5 Myr step. A five-day atmospheric lifetime does not imply that the
simulation resolves daily variability.

| Pathway | Reference and implementation |
|---|---|
| O₂ weathering | [Three coupled rock oxidation pathways](#oxidative-weathering) consume 9.10 Tmol O₂/yr at modern oxygen and reference inventories. |
| Atmospheric oxidation | At modern oxygen and UV use [9.1 years for methane](https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-5/), [8.3 years for hydrogen chemistry](https://assets.publishing.service.gov.uk/media/624eca7fe90e0729f4400b99/atmospheric-implications-of-increased-hydrogen-use.pdf#page=53) and [3 days for sulfide](https://wwwn.cdc.gov/Tsp/PHS/PHS.aspx?phsid=387&toxid=67). The CH₄ and H₂S values are whole-atmosphere benchmarks used as proxies. |
| Photolysis and escape | At unit UV use [10 years for NH₃](https://public.websites.umich.edu/~atreya/Articles/1979_Ammonia_Photolysis.pdf#page=6), 0.12 years for N₂O and 27,000 years for upper-atmosphere CH₄ photolysis. H₂ escape has a separate 27,000-year lifetime. |
| Rainout | Five days for soluble non-gases, an effective [aerosol lifetime](https://www.nescaum.org/documents/memo3-traject.pdf#page=12). The global loss is distributed over biome areas once. |
| Lightning | [5 Tg N/yr](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2026JD046484) in the oxygen pathway at modern O₂. Retain the primitive estimate of 6.7 × 10⁷ mol N atoms/yr at 0.1 bar CO₂. Both are divided by two to obtain N₂ molecules. Neither depends on the rock sink. |

The runner's `--ch4` argument uses simulated seconds. `--kox` multiplies modern atmospheric oxidation rates and defaults to 1.

### Oxygen, ozone and shared UV

Air stores one inventory for $3\,\mathrm{O_2}\rightleftharpoons 2\,\mathrm{O_3}$.
Each solver trial partitions it algebraically. Let $x$ be the total in
present atmospheric levels (PAL), $f$ the free molecular oxygen in the
same units, and $z$ the ozone column relative to 300 Dobson units (DU).
One DU is $2.69\times10^{20}$ molecules per square metre
([NASA Ozone Watch](https://ozonewatch.gsfc.nasa.gov/facts/dobson_SH.html)).
Across Earth's surface this puts $a\simeq 2.76\times10^{-6}$ PAL of
oxygen into one modern ozone column.

$$
x=f+a z,\qquad
\underbrace{I\left(1+\frac{K}{1-a}\right)\frac{f}{K+f}}_{\text{ozone production}}
=\underbrace{z}_{\text{ozone loss}},\qquad U=I\exp(-\tau z).
$$

Production saturates as incoming photons become limiting. Loss is
proportional to the column. Both terms use the same arbitrary time unit,
which cancels at steady state. The normalisation gives $z=1$ at $x=I=1$.
The [implementation](../js/processes.js) solves for the positive free O₂
concentration, including when oxygen is scarce. Only free O₂ equilibrates
with the water. The solver debits the total inventory once per accepted
reaction or transfer. Ozone has no separate save slot.

* $I$ is `history.incidentUV`, fixed at one by default. The game keeps UV
  separate from bolometric luminosity. The effective optical depth
  $\tau=-\ln(\text{modernUV})$ keeps the previous assumption of 0.001
  transmission through a modern ozone column.
* $K=$ `ozoneHalfPAL` is 0.02. This simple column model gives about 102 DU
  at 1% PAL. [Ji et al. (2023)](https://doi.org/10.1098/rsos.230056)
  compare model estimates of 66 to 124 DU at that oxygen level.
* NH₃, N₂O and H₂S photolysis use $U$. Direct methane photolysis high in
  the atmosphere uses $I$.
* Iron photooxidation in water uses $U r$. The reach $r = s^3$ is the share
  of that UV which gets into a habitat's water, where $s$ is the habitat's
  sunlight relative to the shallows, from depth and ice. In the south east
  Pacific, UV-B at 305 nm fades with depth 3.1 to 5.3 times as fast as
  visible light, and UV-A at 340 nm 1.4 to 2.7 times
  ([Tedetti et al. 2007](https://doi.org/10.1029/2007GL029823), table 1).
  The cube falls between them. `photochemistry.reach` sets it.
* Loose viruses break up $24\,r\,U/\text{modernUV}$ times faster than in
  the dark. The rate describes sunlit surface water under today's ozone,
  25 times as fast in full sun, so a thinner ozone layer speeds it up. In
  full sun it is about 24,000 times the dark rate without oxygen, 2,300
  times at 1% PAL and 55 times at 13% PAL. Before oxygenation, loose
  viruses last only in dim water: their half-life is about 3 cell seconds
  in mats and 100 in mud and the lower sunlit ocean, against 200 in the
  dark. They survive as infections, in the dark habitats, and by drifting in.
* Without oxygen, UV can still break down H₂S. The net reaction
  $8\,\mathrm{H_2S}\rightarrow 8\,\mathrm{H_2}+\mathrm{S_8}$ represents
  [photolysis, hydrogen abstraction and sulfur polymerization](https://doi.org/10.1088/0004-637X/769/1/6).
  The gas stays in the atmosphere. The particles settle into `crust.sulfur`
  in mol S atoms. There is no return from this stock in the default model.
  At unit UV the assumed e-folding time is three days, borrowing the
  atmospheric lifetime of H₂S. This timescale is a proxy for the combined
  process. Sulfate formation competes for the same gas and requires O₂.
* For CH₄, H₂ and H₂S, the oxidation flux in mol/yr is
  $F_i=(N_i/t_i)(U/U_0) f/(1-a)$. Here $N_i$ is the atmospheric amount of
  gas $i$ in moles, $t_i$ its modern lifetime in years, $U_0$ is `modernUV`
  and $1-a$ is modern free O₂. At fixed UV the rate is proportional to
  free O₂. More O₂ also builds ozone, which reduces the UV reaching the
  lower atmosphere. We use one UV band as a proxy for radical production
  ([Jaziri et al. (2022), section 3](https://doi.org/10.5194/cp-18-2421-2022)).
  Applying the same linear oxygen and UV factors to all three gases is
  a model assumption.

`tools/planet.mjs` snapshots report `sky.o2` (free O₂ in game units),
`sky.ozoneDU`, `sky.uv` and `sky.incidentUV`. For continuity with saved
histories, `air.o2`, `Planet.oxygen()` and GOE traces count total oxygen
equivalents. The empirical rock and lightning laws also use that inventory.

### Atmospheric oxygen budget at high biological production

Two full `hadean-01` histories at revision `c1c5cca` used the pathway
limiter, `--ptc` and the [pilot settings](goe.md). Both reached 1.7 Gya
with zero skipped chemistry steps. Around 2.33 Gya, hydrogen oxidation
accounts for 81% and 70% of atmospheric O₂ demand. The O₂ inventory
divided by its influx gives about 8–9 hours. This is a bulk turnover time
inferred from the model. Its 0.25–0.5 Myr steps cannot resolve hourly
chemistry or vertical mixing.

#### What the fit covers

[Goldblatt et al. (2006)](https://doi.org/10.1038/nature05169), equations
9–10, give an O₂ sink of Ψ(O) M^0.7 mol/yr and half that CH₄ loss, with O
and M in mol. Revision `c1c5cca` used the same
polynomial in log₁₀(O), normalized to modern conditions. It used a
first-order methane lifetime and shared the normalized factor with H₂
and H₂S. The paper gives a range of 10⁸–10²⁰ mol O₂. Both inventories
at 2.33 Gya (1.41 and 1.65 × 10⁹ mol) are inside it. That range applies
to the methane fit only.

#### Atmospheric balance with fixed inputs

Average accepted atmospheric transfers and reaction extents over
2.34–2.31 Gya (elapsed 1860–1890 Myr). In the table, fluxes are
10¹² mol of the named gas per year. O₂ includes net air–water transfer
and N₂O photolysis less lightning and weathering. H₂ includes net
air–water transfer, ammonia photolysis and lightning. CH₄ and H₂S are
net air–water inputs. Recalculate methane photolysis internally.

| Input or result | 0.5 Myr | 0.25 Myr |
|---|---:|---:|
| O₂ input | 1.498262 | 1.638180 |
| H₂ input | 2.947832 | 2.663489 |
| CH₄ input | 0.125181 | 0.204978 |
| H₂S input | 0.047903 | 0.081117 |
| Full simulation O₂ at 2.33 Gya (PAL) | 3.792 × 10⁻¹¹ | 4.429 × 10⁻¹¹ |
| Steady O₂ with c1c5cca rates (PAL) | 3.794 × 10⁻¹¹ | 4.421 × 10⁻¹¹ |
| Only replace methane oxidation with the published fit | 4.283 × 10⁻¹¹ | 5.389 × 10⁻¹¹ |
| Only divide H₂ oxidation rate by 10 | 3.310 × 10⁻¹⁰ | 3.669 × 10⁻¹⁰ |
| Only divide H₂ oxidation rate by 100 | 2.434 × 10⁻⁹ | 2.691 × 10⁻⁹ |

To reproduce these historical steady states, use the code at `c1c5cca`
and convert inputs F to mol/yr. For a trial
oxygen level p in PAL, let k = `burnsMethane(0.15 * p)`. Use O = 3.717 ×
10¹⁹ p mol for the published fit. Solve for methane M, hydrogen H and
their oxidation rates B and D in mol of gas per year.

- B = k M / 9.1, or 0.5 Ψ(O) M^0.7 for the published fit.
- F(CH₄) = B + M / 27000.
- D = k H / 8.3, divided by the indicated factor in the H₂ tests.
- F(H₂) + 4 M / 27000 = D + H / 27000.
- Bisect p between 10⁻¹¹ and 10⁻⁶ until F(O₂) = 2 B + D / 2 + 2 F(H₂S).

At unchanged baseline inventories the methane O₂ sink in `c1c5cca` was
10.1–11.3 times the published fit. After rebalancing, slower oxidation
leaves more methane for photolysis. Each CH₄ then yields four H₂, which
together can consume the same two O₂ as direct methane oxidation. In the
coarse case the CH₄ sink falls from 0.194 to 0.052 Tmol O₂/yr while
the H₂ sink rises from 1.209 to 1.351. In this earlier calculation H₂S was lost only
by oxidation. At fixed supply its lifetime changes the steady inventory
but cancels from the O₂ budget.

The H₂ rate changes are sensitivity tests, not physical estimates.
These calculations hold the ocean, ecology, weathering and other inputs
fixed and only examine the low-O₂ branch. They cannot predict a new GOE
date. A more physical comparison would use joint H₂ and O₂ photochemical
loss tables as in [Laakso (2015), §6.3.7](https://nrs.harvard.edu/urn-3:HUL.InstRepos:17467352)
and check the coupled gas budget against [Wogan et al. (2022)](https://doi.org/10.1073/pnas.2205618119).
The default model now includes the competing route to elemental sulfur
([Catling and Zahnle, 2020](https://doi.org/10.1126/sciadv.aax1420)).

#### Where the atmospheric inputs come from

For the same 30 Myr interval, integrate each accepted process flux over
its duration and biome area. Divide by 30 million years. The following
rates are Tmol/yr of each gas. The ocean life row includes recycling at
death. Atmospheric methane photolysis is excluded as above.

| Source | O₂ | H₂ | CH₄ | H₂S |
|---|---:|---:|---:|---:|
| Ocean life, 0.5 Myr | 1.555 | 2.379 | 0.1238 | 0.0418 |
| Rocks, 0.5 Myr | 0 | 0.490 | 0.0014 | 0.0103 |
| Net ocean to air, 0.5 Myr | 1.481 | 2.869 | 0.1252 | 0.0479 |
| Ocean life, 0.25 Myr | 1.587 | 2.024 | 0.2032 | 0.0704 |
| Rocks, 0.25 Myr | 0 | 0.623 | 0.0018 | 0.0131 |
| Net ocean to air, 0.25 Myr | 1.517 | 2.648 | 0.2050 | 0.0811 |

Iron and sulfide oxidation remove the difference in O₂ before exchange.
N₂O photolysis adds 0.018 and 0.122 Tmol O₂/yr to air. Ammonia photolysis
adds 0.079 and 0.016 Tmol H₂/yr. In this historical run, the 3 Tmol/yr
geological H₂ reference was multiplied by the remaining crustal reducing
capacity (about 23% and 29%) and weighted for declining submarine volcanism. Vent biomes account
for 44.65% of the H₂ source area and retain 37.5% of their initial
volcanism factor. This gives an area-weighted factor of 0.721.

For each species, integrate the limited per-cell exchange times population,
area and bulk conversion. Of positive microbial H₂ releases, 98% and 85%
come from species with water splitting as their only H₂-producing reaction.
For CH₄, 97% and 96% come from species with glucose breakdown as their
only methane source. These are classifications by reaction list, not
measurements of individual enzyme turnover. Oxidizing the biological
H₂, CH₄ and H₂S alone would consume about 98% of the biological O₂ in
both runs. This comparison excludes nitrogen chemistry and escape.

These runs predate [ATP-based starvation](goe.md#starvation-from-the-atp-budget).
The earlier model could sustain a population on its starting ATP reserve. Species with **only** water splitting in their reaction lists
release 0.565 and 0.338 Tmol H₂/yr. This uphill reaction earns no ATP.
A cell can survive the measurement using its initial ATP reserve.
In a separate diagnostic, retain only the water-splitting enzyme and
non-enzyme parts of species 92 at 180 Myr in the coarse run. At 25 °C,
pH 8, light and food 1 and all solutes 0.1, the exchange reports H₂
release of 2.109 game units/s, zero births and no death. Continuing
the same cell with the same maintenance, swimming and water renewal
rules gives energy starvation at 169.5 s. The measurement ends at 70 s.
This test shows how unsustainable activity can be counted. It does
not quantify the effect on oxygenation because water splitting also
produces one O₂ per two H₂.

## Volcanic sulfide entering water

`processes.sulfide.rate.molYear` supplies 10 Gmol H₂S/yr (0.34 Tg/yr)
at unit volcanic activity, shared between the sulfur mat, seep and
black smokers. This fitted input represents the sulfide delivered to
these waters. For scale, [Aiuppa and Moussallam (2025)](https://doi.org/10.5802/crgeos.235)
estimate 1.4 Tg/yr from modern subaerial volcanism. That atmospheric
flux leaves the delivery to ancient waters uncertain. Dissolved iron,
oxidation and the activity of the simulated cells determine how much
of the input reaches sulfate.

## Oxidative weathering

We use the [erosion scaling in Ozaki et al., supplement p. 18](https://reinhard.gatech.edu/uploads/5/4/1/0/54106417/ozaki_geobiology_2018_si.pdf#page=18).
The exposure factor for kerogen, pyrite and ferrous minerals is
`erosionPgYear / modernErosionPgYear`. The calibrated scenario uses
12/19 (about 0.63). This falls within the paper's broad 0–1 exploration
and exceeds the 0.5 upper bound they used for their low- and high-oxygen
mid-Proterozoic scenarios. The 19 Pg/yr reference is the midpoint of
the modern 18–20 Pg/yr estimate.
The earlier 6.1 Pg/yr proxy was a Phanerozoic mean. Precambrian rock
exposure is uncertain, especially in the Hadean. At modern ferrous stock
the new scenario exposes 3.16 Tmol Fe/yr before partition between land
and water. The rates in the table below are modern references.

Each rock oxidation entry in [geology.json](../data/geology.json) runs a balanced
reaction. Oxidation removes atmospheric O₂, sends CO₂ to the buffered atmosphere and sends
pyrite-derived sulfate and ferric particles to the deep ocean. Oxidised
ferrous minerals stay on land. Water follows the accepted
reaction extent. The formulas use the game's representations of sulfate
and rust. FeO stands for the ferrous component of minerals.

| Rock oxidation | Modern reference | Tmol O₂/yr | Oxygen dependence |
|---|---|---:|---|
| C₂H₄O₂ + 2 O₂ → 2 CO₂ + 2 H₂O | [Zondervan2023](https://doi.org/10.1038/s41586-023-06581-9) estimates 68 Mt C/yr | 5.67 | Half-saturation at 0.334 PAL |
| FeS₂ + 3.75 O₂ + 3.5 H₂O → 2 H₂SO₄ + Fe(OH)₃ | [Burke2018](https://doi.org/10.1016/j.epsl.2018.05.022) gives 1.3 Tmol S/yr, or 0.65 Tmol pyrite/yr | 2.44 | Half-saturation at 0.017 PAL |
| FeO + 0.25 O₂ + 1.5 H₂O → Fe(OH)₃ | [Ozaki et al.](https://doi.org/10.1111/gbi.12317) use 5 Tmol Fe/yr | 1.25 | Oxidation competes with export |

For kerogen and pyrite, `stockMonod` uses the global weathering curves in
[Ozaki2022, equations 96–97](https://doi.org/10.5194/gmd-15-7593-2022).
For atmospheric oxygen x in present atmospheric levels (PAL), the rate
factor is (1 + K)x/(x + K). At 1% PAL this gives 3.88% of the modern
kerogen rate and 37.7% of the modern pyrite rate at reference inventories.
Both reach the modern flux at one PAL. Their high-oxygen limits are
(1 + K) times that flux. The stock budget reserves this upper bound.
The earlier model applied the same square-root dependence to both materials.

Ferrous minerals have **one** weathering budget. We use the total from
[Ozaki et al., equation S45](https://reinhard.gatech.edu/uploads/5/4/1/0/54106417/ozaki_geobiology_2018_si.pdf#page=14)
scaled by weatherable iron relative to modern. For atmospheric oxygen
$x$ in PAL, a fraction $x/(x+0.001)$ oxidises on land. This models
competition between oxidation proportional to oxygen and steady export.
Equal rates at 0.001 PAL are a scenario assumption. This replaces the
quadratic paleosol fit. At 1% PAL about 91% oxidises, consuming one O₂
per four Fe. Rivers carry the remaining 9% to coastal waters as Fe²⁺.
Both routes use the same trial oxygen and stock reservation. Oxidation
in water consumes local O₂.

The modern atmospheric O₂ inventory divided by reference demand gives
3.974 Myr. The optional `--air-o2` override sets that modern ratio in
simulated seconds and rescales all three rates before applying erosion.

### Finite crustal inventories

Saves and runner snapshots include `crustMol`. Loading an older save
preserves its mineral stocks and ignores its separate reducing capacity.

| Field | Modern reference | Added by | Removed by |
|---|---:|---|---|
| `organic` | 1.25 × 10²¹ mol C | Deep organic sedimentation | Kerogen oxidation, maturation of nucleotides and subduction |
| `sulfur` | 0 mol S | Atmospheric elemental sulfur fallout | None |
| `pyrite` | 1.00 × 10²⁰ mol FeS₂ | Water-column precipitation from sulfide and ferrous iron or rust | Oxidation and subduction |
| `gypsum` | 2.00 × 10²⁰ mol CaSO₄·2H₂O | Gypsum precipitation in the deep ocean | Dissolution into the shallows |
| `ferrous` | 1.83 × 10²² mol Fe | Siderite, vivianite and reduction of ferric iron by ammonium | Serpentinization, basalt oxidation, terrestrial oxidation and river export |
| `ferric` | 7.10 × 10²¹ mol Fe | Serpentinization, basalt oxidation, terrestrial oxidation and rust settling from waters | Metamorphic oxidation of ammonium |
| `ammonium` | 0 mol N initially | Clay burial and breakdown of sedimentary organics | Metamorphic oxidation |

[Ozaki2022, section 2.5](https://doi.org/10.5194/gmd-15-7593-2022)
provides the sedimentary carbon and sulfur references. Divide pyrite sulfur
by two for FeS₂. For iron, use the Ronov and Yaroshevsky column of
[Lecuyer1999, table 3](https://doi.org/10.1016/S0012-821X(98)00267-2).
Multiply 2.36 × 10²² kg of continental crust by 4.35% ferrous or 1.68%
ferric iron and divide by 0.055845 kg/mol. Count pyritic iron once by
subtracting it from the reduced iron assigned to other minerals.

The Hadean start assumes no inherited sedimentary organic carbon, pyrite
or gypsum and puts the corresponding iron in ferrous minerals. The
[later starts](goe.md#later-starts) have their own estimated stocks.
Saved stocks take precedence. Continuous histories carry their stocks
across eras. All three use the same reference fluxes and inventories.

Each oxidative weathering rate multiplies its reference flux by the erosion
ratio, inventory ratio and oxygen factor. Riverine Fe²⁺ also scales with
ferrous inventory. The joint demand cannot exceed the material present at
the start of the step. The model credits accepted burial after the solve,
weighted by biome area. Only the unretained share of ferrous iron enters the water.
Terrestrial oxidation credits the ferric inventory directly. This single stock
pools marine and continental deposits. Hydrothermal iron remains an external input.

Gypsum precipitation and dissolution are opposite reactions. Calcium
hydroxide represents the external calcium supply. Each mole of gypsum
binds one mole of sulfate. Dissolution scales with the opening gypsum
inventory [as in equation 99 of Ozaki2022](https://doi.org/10.5194/gmd-15-7593-2022).
The modern inventory divided by 1.5 Tmol S/yr gives a lifetime of 133 Myr.
The model previously supplied 2.3 Tmol S/yr of sulfate even on a lifeless
planet without evaporites. This included 0.8 Tmol S/yr of volcanic sulfur.
In the source model, that flux recycles sedimentary sulfur from gypsum
and pyrite (equations 101–102). We omit that recycling until the model
can account for its redox chemistry. The independent H₂S input remains.

Subduction transfers organic carbon from `crust.organic` into
`mantle.organic` without consuming O₂. [Clift2017](https://doi.org/10.1002/2016RG000531)
estimates a modern sedimentary carbon flux of about 60 Mt C/yr, roughly
20% organic. Dividing 12 Mt C/yr by 12 g/mol gives the reference
1 Tmol C/yr, equivalent to 0.5 Tmol glycolaldehyde/yr. Scaling this flux
by the crustal organic inventory gives a 1.25 Gyr residence time against
subduction alone. Weathering and subduction draw from the same finite
stock. Saves track the cumulative transfer, starting at zero in new
games and in saves that predate this process.

The modern flux is a proxy. The timing of early subduction, the survival
of sedimentary carbon at depth and its eventual return are uncertain.
The second stock counts carbon exported below the weathering zone.
The model omits arc recycling of that stock, metamorphism and exhumation
delays. It omits the carbonate and phosphate bound in ferrous minerals.

Both organic inventories count mol C. Inherited kerogen and saves without
composition use glycolaldehyde (C₂H₄O₂) as the reference material. Deposits
retain each substrate's formula. Glucose and acetate share the kerogen
fraction because they have the same atoms per carbon. Alanine, palmitate
and AMP occupy separate fractions. All fractions have the same subduction
and weathering rates per carbon. Two processes also alter the composition
of buried material before weathering or subduction, described below.
Balanced oxidation of one palmitate molecule uses 23 O₂ for its 16 C.
Alanine and AMP return nitrogen to the deep ocean as ammonia, and AMP
also returns phosphate. The solver charges the net water in each reaction.

**Sedimentary nutrient return.** Burial removes only the compounds that
reach the bottom water. Organic P and N can subsequently leave those
compounds without oxidising all of the carbon. The following reactions
use the same stoichiometric compiler and finite stocks as weathering.

- For each buried alanine, add one water and partition the products into
  three kerogen carbon equivalents (CH₂O) and one sedimentary NH₃.
- For each buried AMP, 7.5 carbon atoms remain in kerogen and 2.5 return
  as dissolved CO₂. Its five nitrogen atoms enter sedimentary ammonium.
  The one phosphorus atom either enters apatite or returns as dissolved
  phosphate. The two balanced reactions divide **one** turnover rate.
  The fraction retained is `(1 + r × oxygenAccess) / (1 + r)`, where
  `r = anoxicPReleaseRatio`. At zero O₂ the water gets r phosphates back
  for every one retained. The same factor scales direct apatite formation
  and [phosphate retained on rust](#iron-and-phosphate-burial).
- Heated ammonium can reduce ferric iron, returning nitrogen to the sea
  through 2 NH₃ + 3 Fe₂O₃ → N₂ + 6 FeO + 3 H₂O. When either stock runs
  out, this source of N₂ stops. The balances use oxide components and
  NH₃ equivalents throughout.

[Klein et al. (2019)](https://doi.org/10.1016/j.jcis.2019.03.086) show
abiotic phosphate release from nucleotides on minerals.
[Ingall and Jahnke (1994)](https://doi.org/10.1016/0016-7037(94)90033-7)
motivate the direction of the oxygen feedback.
[Pitcairn et al. (2005)](https://doi.org/10.1016/j.epsl.2005.01.029)
document changes in nitrogen content during metamorphism.
[Jacquemet and Prinzhofer (2024)](https://doi.org/10.1016/j.ijhydene.2023.07.265)
model N₂ production through ammonium oxidation by ferric iron.
Treat the lumped products, the retention ratio, the 1 Myr organic
phosphorus time and the 50 Myr rock heating time as scenario choices.
These processes draw on sedimentary stocks. Living organisms in the
simulation still have to perform water-column respiration.

Pyrite follows the same stock accounting. The modern estimate of
[0.17 ± 0.07 Tmol S/yr in subducted sediments](https://doi.org/10.2475/10.2021.01)
gives 0.085 Tmol FeS₂/yr at the reference stock, a lifetime of 1.18 Gyr.
The model scales this flux with weatherable pyrite and stores the iron and
both sulfur atoms together in `mantle.pyrite`. This is a one-way transfer
with no oxygen consumption. Its extrapolation to early Earth is uncertain.

### Sedimentary sulfate reduction

Cells in mud and other habitats can respire sulfate using their own
enzymes. For example, the glucose–sulfate respiratory chain runs

$$
\mathrm{C_6H_{12}O_6 + 3\,H_2SO_4 \rightarrow
6\,CO_2 + 6\,H_2O + 3\,H_2S}.
$$

The population callback charges the cell's substrates and releases its
net products into local water. A reducer can release sulfide without
iron. Sulfide can mix into other waters, feed another cell, oxidise back
to sulfate or react with dissolved ferrous iron or suspended rust.
Only [mineral precipitation](#water-particles-and-sediments) adds pyrite
to the crust. It needs two sulfides per iron and can run on geological
sulfide even in sterile water. Settled ferric iron is outside this pool.

The [earlier calibration](goe.md#calibration-with-sedimentary-sulfate-reduction)
included an automatic deep-sea reaction that used the burial timescale,
sulfate and crustal ferric iron to convert food directly into pyrite.
That reaction has been removed. No sediment community is assumed.

## Habitat areas and water exchange

The [hydrology table](../data/geology.json) sets planetary areas and
connections. The swimming map still determines which habitats are nearby.
Surface and seafloor patches together account for 50 m of water over the
ocean's area. Representing vent and seep water by allocating a small part
of this volume to seafloor patches is a geometric approximation. Inland
waters are additional. The fixed modern analogues are a modelling choice.
Actual Hadean habitat areas remain uncertain.

| Habitat | Area and assumptions | Water exchange |
|---|---|---|
| Shallows, mud and microbial mats | Split the 8.91% shelf share from [Harris et al. (2014), Table 6](https://doi.org/10.1016/j.margeo.2014.01.011) equally. | 4 m/yr |
| Polar waters | Assign the fraction of a sphere poleward of 70° in both hemispheres, about 6.03%. This latitude represents the cold biome. Actual ice cover varies with climate. | 4 m/yr |
| Cold seeps | Use the 10,000 km² estimate from [Ramirez-Llodra (2020)](https://doi.org/10.1163/9789004391567_004). | 4 m/yr |
| Hydrothermal mud | Assign 2,000 km² to dark, hot sediment porewater at 70 °C and pH 6.5. Assume a tenth of ordinary bottom exchange. | 0.4 m/yr |
| Alkaline vents and black smokers | Divide the upper estimate of 50 km² of active habitat from [Orcutt et al. (2020)](https://doi.org/10.1002/lno.11403) equally. | 720 pool volumes/yr |
| Open water | Remainder of the ocean, about 85.06%. The model assigns each patch to exactly one marine habitat. | 4 m/yr |
| Soda lakes | Use one Lake Van as a scenario, rounding 3,570 km² from [Litt et al. (2009)](https://doi.org/10.1016/j.quascirev.2009.03.002) to 3,600 km². [Reimer et al. (2009)](https://doi.org/10.1007/s10498-008-9049-9) describe the closed basin. | None |
| Hot springs and acid pools | Assume 50 km² each. Discharge to the shallows on illustrative residence times. | 1 and 0.1 volumes/yr respectively |

The remaining 98.65% of the ocean is divided into three habitats.
Depth boundaries follow [modern light zones](https://oceanexplorer.noaa.gov/ocean-fact/light-distributed/)
in a column of mean ocean depth. The model treats twilight as too dim
for photosynthesis. The reference light fractions and temperatures
are scenario assumptions for the early Earth. Reference light is the
light at 1.7 Ga, dimmed earlier by the fainter Sun.

| Habitat | Depth (m) | Volume (m³) | Reference light | Reference temperature |
|---|---:|---:|---:|---:|
| Lower sunlit ocean | 50–200 | 5.40 × 10¹⁶ | 2.5% | 15 °C |
| Twilight zone | 200–1,000 | 2.88 × 10¹⁷ | 0 | 7 °C |
| Midnight zone | 1,000–3,708 | 9.75 × 10¹⁷ | 0 | 2 °C |

The 4 m/yr exchange proxy from [François and Gérard (1986)](https://doi.org/10.1029/pa001i004p00355)
renews 50 m in 12.5 years. We use this same volume throughput between
neighbouring layers. This simplification omits separate deep currents.
Surface waters exchange with the lower sunlit layer, vents, seeps and hot mud
with the midnight zone. [German and Seyfried (2014)](https://doi.org/10.1016/B978-0-08-095975-7.00607-0)
describe entrainment of 100–1,000 volumes of seawater per volume of vent
fluid near a plume source. Using the low end for both vent types gives
100 × 1.8 × 10¹³ kg/yr ÷ 1,000 kg/m³ = 1.8 × 10¹² m³/yr across 2.5 km³
of habitat. This recirculates existing seawater. The [geological iron
input](#geological-inputs-and-vents) enters the deep ocean once.

Marine volumes sum to one ocean. Inland pools add 185 km³. Springs and
acidic pools discharge solutes straight to the shelf. The closed soda
lake has no such outflow. Groundwater and rivers are direct supplies.
There is no intermediate aquifer or estuary population.

### Concentration by freezing and evaporation

The solvent inventory includes ice and vapour. In a layer of volume $V$
with liquid fraction $f$, the same dissolved inventory $N$ occupies
$fV$. A change of climate rescales the stored concentration by
$f_{\rm old}/f_{\rm new}$ between accepted solves. The water depth for
habitat area and census conversions stays fixed.

* **Sea ice.** For local ice cover $I$, use $f=1-0.04I$, equivalent to
  2 m of ice in 50 m of water. [Brine drainage and melt](https://link.springer.com/article/10.1007/s00300-024-03296-z)
  transfer solutes to open water. The drainage coefficient per year is
  $1-f$. Warming adds a pulse proportional to the fractional expansion
  of the liquid. The next solver interval spreads this over its own
  duration, including after a retry.
* **Soda lake.** Use $f=1/(1+\max(0,T)/30)$ for local temperature $T$ in
  °C. At 30 °C half the reference volume remains. This approximates a
  seasonal water balance. There is no independent seasonal clock. Assume
  runoff containing 1 mmol/L of inorganic carbon replaces half the basin
  per year at full land exposure. Its 90 Gmol C/yr comes from external
  carbonate rock. The lake shares river phosphate and can precipitate
  apatite. [Last Chance Lake](https://www.nature.com/articles/s43247-023-01192-8)
  motivates the closed, evaporative setting. The coefficients in both
  basins are scenarios.
Vents and seeps exchange gases through the deep sea and receive no rain.
Rainfall fluxes are normalised over exposed area to preserve the
atmospheric lifetime.

The model weights biological inventories and migration by volume.
One cell per swimming window represents many more cells in the midnight
zone than in a spring. A lineage can survive at densities below one cell
per window, until fewer than one cell remains in its whole habitat.
Older saves distribute the old deep solutes uniformly over the column.
Where a compound now has both dissolved and clumped forms, the two
fractions together hold the original amount.

Seafloor gypsum, apatite and organic burial draw only from the bottom
layer. A whole-ocean lifetime $\tau$ translates to a local lifetime
$\tau V_{\rm bottom}/V_{\rm ocean}$ at the sediment interface.
That preserves the implied global flux at uniform concentration.

## Water, particles and sediments

### Marine snow and heated sediment

For glucose, amino acids, lipids and nucleotides, the default storage
capacity is 2.5. Dissolved exchange carries 40% of the inventory at the
water turnover rate. The other 60% can [settle as aggregates](https://twilightzone.whoi.edu/explore-the-otz/climate/).
Use 5 m/day divided by local liquid depth, borrowing the existing
particle speed as a scenario. Open and polar waters feed the lower
sunlit ocean, then twilight, then midnight. Shallows and sulfur mats
feed warm mud. Area-weighted losses in each source exactly fund gains
at the destination. Uptake by cells, further settling and dissolved
exchange compete for the same finite stock.

In the swimming window the transferred mass supplies drifting flakes.
They sink at 1.6 µm/s in clear water and slow as silt increases. This
is a visual speed. The planetary clock uses the settling speed above.
Half of the clumped food in a feeding assay is locked in intact flakes.
Cells need the matching secretor, spend amino acids and ATP and stop
harvesting when stores fill. A tether gives them the first share.
The assay uses net uptake after enzyme costs. The remaining loose
material represents the patches that cells can absorb directly.
Dark habitats also try founding cells that combine digestion with an
independent source of energy. For example, a cell can oxidise dissolved
acetate with nitrate and collect its membrane lipids from sinking flakes.
It has to pay for each of those parts and find both supplies.

The heated footprint receives a share of the bottom particle inventory at
the net burial rate scaled by its area. This avoids counting every pass
over the bottom as fresh deposition. Separately, heating mobilises a
fraction of buried carbohydrate as acetate. Each C₂H₄O₂ removed from the
finite stock supplies one C₂H₄O₂ in hot mud. Use the heated fraction of
the seabed and the existing 50 Myr rock heating time. Observations from
[Guaymas Basin](https://academic.oup.com/femsec/article/100/8/fiae093/7704441)
motivate a supply of small organic molecules. Its magnitude and the
single product are model assumptions. Fermentation requires living cells.

### Other reactions and sinks

| Process | Reference and implementation |
|---|---|
| Dissolved H₂S | [26-hour half-life](https://publications.gc.ca/collections/collection_2026/mpo-dfo/fs70-5/Fs70-5-2025-016-eng.pdf#page=9) at the reference open-water oxygen concentration. The rate is proportional to both reactants. Sulfur oxidation intermediates are combined into sulfate. |
| Dissolved CH₄ and H₂ | Assume negligible direct cold-water oxidation by molecular oxygen without catalysts. [Methane](https://www.nature.com/articles/s42004-022-00803-3) and [hydrogen](https://www.skb.se/publikation/977598/TR-05-09.pdf#page=67) have kinetic barriers. Microbial pathways and atmospheric oxidation still operate. |
| Ferric particles | Use [5 m/day](https://www.frontiersin.org/journals/marine-science/articles/10.3389/fmars.2020.00568/full) as a representative aggregate speed. Divide each layer depth by that speed. Particles settle directly to the crust from each layer. Settling carries [adsorbed phosphate](#iron-and-phosphate-burial). |
| Photochemical Fe oxidation | A [siderite UV study](https://pmc.ncbi.nlm.nih.gov/articles/PMC3690895/) estimates an upper capacity of 10¹³ mol Fe/yr. Use this as a proxy for the existing Fe²⁺ pathway at full light, scaling with local illumination, ozone transmission and Fe supply up to the reference concentration. The mineral and dissolved reactions differ. |
| Water-column pyrite | [Rickard's FeS conversion coefficient](https://www.sciencedirect.com/science/article/pii/S0016703796003213) of 1.03 × 10⁻⁴ L mol⁻¹ s⁻¹ at 25 °C multiplies molecular H₂S. Supersaturated Fe²⁺ or reactive rust stands in for the separate FeS intermediate. For Fe²⁺ we use [mackinawite dissolution at 23 °C](https://doi.org/10.1016/j.gca.2006.02.029), log K = 3.5 for FeS + 2 H⁺ ⇌ Fe²⁺ + H₂S. For marine habitats and the deep ocean, use the [seawater Fe²⁺ activity coefficient of 0.23](https://gmd.copernicus.org/articles/14/2713/2021/gmd-14-2713-2021.pdf#page=14). Assume unit activity coefficients for inland Fe²⁺ and molecular H₂S. We omit aqueous FeS complexes and changes in salinity over time. |
| Siderite and vivianite | Relax excess above saturation over two years and ten days, respectively. These are estimates informed by [slow siderite equilibration](https://orbit.dtu.dk/en/publications/the-solubility-of-rhodochrosite-mncosub3sub-and-siderite-fecosub3/) and [1–20 day phosphate precipitation](https://www.sciencedirect.com/science/article/pii/0016703778900352). Every layer uses the same kinetics. |
| Organic burial | Divide [660 Pg of dissolved C](https://pmc.ncbi.nlm.nih.gov/articles/PMC8482078/) by a scenario burial flux of 0.33 Pg C/yr, within the [modern estimate of 0.2–0.4 Pg C/yr](https://doi.org/10.1007/978-3-030-10822-9_4). This gives a 2,000-year whole-ocean reference time. The previous [0.16 Pg C/yr](https://depts.washington.edu/aog/pubs/hedges-keil-the-tome.pdf#page=6) gave 4,125 years. Both comparisons use total sediment burial as a proxy for loss of dissolved food. The actual flux depends on how much uneaten food reaches the bottom layer. |
| Apatite | [20,000 years for total marine P turnover](https://www.nature.com/articles/s43017-024-00603-4) with [roughly half](https://www.nature.com/articles/s41467-020-15673-3) assigned to apatite. The whole-ocean reference rate is `phosphateRetention / 40000` per year. The oxygen response uses [8 µM](https://gmd.copernicus.org/articles/14/2713/2021/gmd-14-2713-2021.pdf#page=14) as a proxy for half-saturation. It changes retention without consuming O₂. The reference lifetime approaches 40,000 years at high oxygen and is 40,000 × (1 + r) years in anoxia. Other P sinks are computed separately. |
| Ammonium burial | [Stüeken (2016), pp. 732–733](https://ntrs.nasa.gov/api/citations/20230001217/downloads/ast.2016.1478.pdf#page=3) estimates 5 × 10¹² kg of marine mud per year. At ammonium activity `a = 0.57 × [NH₄⁺]` in mol/L each kilogram binds `0.96 × a / (1/5.1 + a)` mol N. We calculate the NH₄⁺ share of total ammonia with pKₐ 9.25, scale mud delivery by the same ice-free land factor as river phosphorus and track all retained N in `crust.ammonium`. Full retention is an upper bound for this mud supply. The model omits direct desorption. Heating can return the nitrogen as N₂ while consuming ferric iron. |
| Gypsum and pyrite weathering | [1.5 and 1.3 Tmol S/yr](https://www.sciencedirect.com/science/article/pii/S0012821X18302991), respectively. Assume evaporite burial balances the first flux at 28 mmol sulfate/kg, giving 24.92 Myr. The [pyrite reaction](#oxidative-weathering) supplies the second flux directly as sulfate. |

### Aerobic recycling of marine food

Only simulated populations with suitable enzymes respire dissolved food.
The same population calculation accounts for growth, maintenance and
deaths. Cells in any layer can consume food arriving from adjacent
water. Uneaten material can reach the bottom and be buried intact.
Weathering of previously buried material draws from the crust separately.

[Probable Archean microfossils](https://doi.org/10.1038/35015063) come
from a subseafloor hydrothermal setting. The [Hadean LUCA estimate](https://doi.org/10.1038/s41559-024-02461-1)
is a molecular date. Neither establishes how many cells inhabited the
deep water column. The model allows settlement in every era and makes
growth depend on the energy and matter available to actual cells.

The former background respiration rule introduced in
[`9379f0a`](https://github.com/TetraspaceW/prokaryote-stage/commit/9379f0aad2c00904686bd194f3e39de51290dc6a)
applied a [coastal decay rate](https://doi.org/10.1029/2012GB004353) to all
five dissolved foods even without cells. It has been removed.

### Mineral and solvent accounting

The game balances the mineral reactions using the same element counts as
cell chemistry. The neutral equivalents for dissolved Fe²⁺ and Ca²⁺ are
Fe(OH)₂ and Ca(OH)₂. Sulfate and phosphate use H₂SO₄ and H₃PO₄. With this
convention gypsum binds two waters of hydration without a net change in
solvent. Hydroxyapatite releases nine waters per formula unit, siderite
releases one and vivianite consumes two. Pyrite releases two waters when
formed from ferrous iron or three when formed from rust.

Land and seafloor weathering both use the net reaction
CaSiO₃ + CO₂ → CaCO₃ + SiO₂. These are model equivalents. Calcium and
silicate supply are external, and the model does not track a separate
inventory for each buried mineral. The finite stocks still track carbon,
gypsum, pyrite and the two iron pools. Sedimentation moves organic compounds
intact. Kerogen oxidation uses each deposited fraction’s composition.
Settling, adsorption and already dissolved river and vent inputs remain
transfers. The water budget records solvent changes without changing the
assumed ocean volume or concentrations.

## Iron and phosphate burial

* **Settling rust.** [Rego et al., table 1](https://doi.org/10.1093/pnasnexus/pgad025)
  use a partition coefficient of 0.042 per µM phosphate at 0.67 mM silica.
  For dissolved phosphate P in µM, let a = 0.042 P. Each mole of settling
  ferric iron can carry a/(1 + a) mol P. The one-to-one saturation limit is
  an assumption to bound the extrapolation at high P.
* **Oxygen and retention.** Oxygen penetration into sediment helps iron
  oxides trap phosphate that would otherwise escape to the water
  [Laakso and Schrag, p. 83](https://doi.org/10.1016/j.epsl.2013.11.049).
  Use the oxygen in the source water as a proxy for that penetration.
  If O is local dissolved O₂ in µM and r is `anoxicPReleaseRatio`, net
  P burial per mole of settling Fe is
  `a/(1 + a) × (1 + r × O/(O + 8))/(1 + r)`.
  The second factor is the same `phosphateRetention` used for apatite
  and buried nucleotides. Its shape and strength are model assumptions.
  Low oxygen leaves more P available to cells. At higher oxygen the
  same iron flux removes more P, which can limit further production.
  Only the retained share leaves the water. This calculation neither
  reduces the iron nor adds a separate phosphate release flux.
  For context, [Dijkstra et al.](https://doi.org/10.1016/j.gca.2017.11.016)
  estimated total P burial efficiencies near 27% in the Black Sea
  and cited values below 12% in the Baltic. The pilots use 25% and
  10% retention in anoxia. Basin-wide efficiencies give a sense of the
  range but cannot pin down retention in any one reaction.
* **River supply.** Use 20 Gmol P/yr at full exposure, within the
  [12–30 Gmol/yr preindustrial range for dissolved reactive P](https://doi.org/10.1029/2010GB003827).
  The previous [28 Gmol/yr](https://doi.org/10.1038/s43017-024-00603-4)
  accounts for total dissolved P. The game makes the entire input
  available to cells as phosphate.
* **River clay.** Both dissolved phosphorus delivery and clay supply scale
  with ice-free exposed land, estimated from the model’s subaerial volcanism
  fraction relative to today. For the additional Fe²⁺-enhanced adsorption
  in [Cui et al., figs. 1 and 3 and eq. 2](https://doi.org/10.1038/s41467-026-69293-4),
  use 5 × 10¹⁵ g/yr of detritus, an assumed 15 m²/g and 0.8 µmol P/m².
  This gives 60 Gmol P/yr shared across the three receiving habitats.
  Scale linearly up to the 32.3 µM batch concentration and multiply by
  Fe²⁺/(Fe²⁺ + 5 µM), an approximation reaching 80% at 20 µM Fe²⁺.
  Dissolved Fe modifies adsorption. This term tracks only net P burial,
  omitting reversible sorption, clay-bound Fe and subsequent desorption.
* **Minerals.** For seeded siderite growth use
  [pKsp 10.24](https://doi.org/10.1016/j.gca.2022.01.029) for Fe²⁺ × CO₃²⁻.
  For vivianite use [pKsp 35.79](https://doi.org/10.1038/s41467-022-32815-x)
  for (Fe²⁺)³ × (PO₄³⁻)². Convert concentrations to molar activities,
  approximate marine divalent ions with an activity coefficient of 0.23
  and inland waters as ideal. This omits ion pairs, temperature corrections
  and salinity changes. Vivianite precipitation uses the smaller excess
  above saturation in formula units, so each three Fe removed require two P.
  The rock inventory tracks iron. Phosphorus crosses a geological boundary
  on mineral burial and weathering. Organic phosphorus follows buried AMP.

## Geological inputs and vents

Each source is divided over eligible area times relative catchment weight.
The defaults assign a weight of 100 to the hot spring for unretained Fe²⁺,
0.001 to it for hydrogen and 25,000 to the acidic pool for volcanic sulfide.
All other weights are one. These are illustrative catchments. In particular
the phosphate supply is shared by shallows, warm mud, sulfur mats and the
soda lake. Sulfate enters the shallows. Vent inputs then scale with
submarine activity. Initial
biome concentrations are transient. Gas inventories inferred from the ocean
are capped by geological supply where atmospheric loss exceeds supply.

| Input | Reference mol/yr |
|---|---:|
| [Riverine dissolved reactive phosphate](#iron-and-phosphate-burial) | 2 × 10¹⁰ |
| [River Fe²⁺ under anoxia](https://doi.org/10.1126/sciadv.aav2869), the unretained share of [rock weathering](#oxidative-weathering) | 5 × 10¹² |
| [Archean high-temperature fluids](https://doi.org/10.1029/2019GL081970), 3 × 10¹³ kg/yr × 80 mmol Fe²⁺/kg, scaled by submarine volcanism | 2.4 × 10¹² |
| [Early Earth H₂ outgassing scenario](https://research-repository.st-andrews.ac.uk/bitstream/handle/10023/5098/Claire2014GCA_SMIFmodel.pdf?sequence=2#page=5) | 3 × 10¹² |
| Volcanic H₂S, assumed net delivery to water, with [modern emissions](https://comptes-rendus.academie-sciences.fr/geoscience/item/10.5802/crgeos.235.pdf#page=19) as context | 1 × 10¹⁰ |
| [Gypsum weathering](#finite-crustal-inventories) at the modern inventory | 1.5 × 10¹² |
| [Geological methane estimate](https://escholarship.org/content/qt4f99s0jf/qt4f99s0jf.pdf#page=6) | 10¹⁰ |
| [Reduced fixed nitrogen scenario](https://research-repository.st-andrews.ac.uk/bitstream/handle/10023/32250/Stueken_2025_GPL_Igneous-rocks-source-nitrogen-prebiotic-world_CC.pdf) | 10⁹ |

### Oxidation by water circulating through basalt

Cold seawater circulates through the flanks of ocean ridges. Its oxygen
can oxidize ferrous minerals even when little dissolved iron remains.

$$
4\,\mathrm{FeO}+\mathrm{O_2}\longrightarrow 2\,\mathrm{Fe_2O_3}
$$

[Stolper et al. (2021), p. 1396](https://doi.org/10.2475/10.2021.01)
estimate that a flow of $3.7\times10^{15}$ kg/yr carrying 180 µmol O₂/kg
supplies about 0.67 Tmol O₂/yr. Their iron oxidation estimate is
0.45 Tmol O₂/yr. For water flow $Q$ in kg/yr, dissolved concentration
$c$ in mol O₂/m³ and ferrous inventory $F$ in mol Fe, the oxygen loss is

$$
J_{\mathrm{O_2}} = \frac{Q}{1000}\,c\,
\frac{0.45}{0.67}\,\frac{F}{F_{\mathrm{modern}}}.
$$

The final ratio approximates how the surface of accessible reduced
rock changes with its inventory. It is a model assumption. Halving
either the stock or the oxygen halves the rate. The equation in the
data file uses FeO as its basis, so its flux is four times this loss.
The paper's separate sulfide demand is omitted.
The reaction debits bottom water and competes with serpentinization
and weathering for the same finite ferrous inventory.

### Hydrogen from serpentinization

Both vent habitats share one reaction, expressed in iron oxide components
as in [Klein et al. (2019), equation 3](https://par.nsf.gov/servlets/purl/10126515#page=4).

$$
2\,\mathrm{FeO}+\mathrm{H_2O}\longrightarrow\mathrm{Fe_2O_3}+\mathrm{H_2}
$$

FeO represents ferrous iron in rock and Fe₂O₃ the ferric component of
magnetite or serpentine. In magnetite formation a third ferrous iron
remains ferrous. The model tracks the two irons that change oxidation
state. Every mole of H₂ produced consumes one mole of water.

The potential global flux in mol H₂/yr is

$$
F=3\times10^{12}\,v\,
\frac{N_{\mathrm{Fe(II)}}}{1.84\times10^{22}\ \mathrm{mol}}.
$$

Here $v$ is submarine activity relative to the Hadean start at the vents
and one at the terrestrial spring. The model
assigns the entire reference geological H₂ flux to this pathway. It
assumes the amount of reactive rock exposed to vent water scales with
the pooled ferrous inventory relative to its Hadean estimate. Both are
scenario assumptions. The vents and spring divide the flux by weighted area and compete
with weathering and river export for the same iron. The accepted extent
also respects the shared water budget.

Atmospheric escape removes H₂ once. It leaves mineral stocks and O₂
unchanged. Direct geological H₂S, CH₄ and NH₃ inputs remain external
fluxes with their existing geographic factors.

### Hydrothermal phosphate and carbon

The vents circulate deep water through rock. The model uses [0.5 µmol/L
of phosphate leaving North Cleft](https://doi.org/10.1029/93JB02509)
as a proxy for both outlets, approximating one litre as one kilogram.
At the reference flow this releases 9 million mol P/yr. The intake removes
phosphate at the deep concentration, so a deep ocean above 0.5 µM loses P
to the crust. These transfers cross the same geological boundary as river P.
[Anoxic basalt alteration](https://doi.org/10.1029/2021GL094442) can supply
phosphorus. The early vent concentrations are uncertain.

The [Snake Pit smoker fluid](https://www.vliz.be/imisdocs/publications/287723.pdf)
contained 10.63 mmol/L total CO₂. Using 10 mmol/kg as a proxy for volcanic
delivery through half the vent flow sends 90 billion mol/yr to the smokers.
The two terrestrial pools split another 10 billion mol/yr. The atmosphere
receives the remaining 14.90 trillion mol/yr. The split is
an assumption, since some dissolved carbon can arrive with the source water.
The reference volcanic budget limits total delivery even in a low-flux mod.

Vent synthesis uses a [fluid throughput of 1.8 × 10¹³ kg/yr](https://www.sciencedirect.com/science/article/pii/0012821X96000970)
shared over vent area. Nominal product ceilings per kg of processed water are
[10 µmol acetate](https://www.sciencedirect.com/science/article/pii/S001670370900684X),
[200 µmol methane](https://geosci.uchicago.edu/~kite/doc/Kasting_and_Catling_2003.pdf#page=26),
[1 µmol ammonium](https://www.jamstec.go.jp/jdb/ronbun/Ks00041842.pdf#page=4),
[1 µmol amino acids](https://www.sciencedirect.com/science/article/pii/S0146638013002520)
and 0.07 µmol fatty acids, rounded from the chain-growth estimate of 10 × 0.7¹⁴ µmol.
The rates decline linearly below 10 mmol/kg H₂. The reaction system consumes
all required substrates. Fluid concentrations provide approximate production bounds.
Abiotic yields remain uncertain. Direct geological inputs and local synthesis
may overlap in the observations.

Run the regression checks with `node --test --test-isolation=none tests/*.test.mjs`.
The earlier oxygenation ensembles predate these changes.
