# Concept art prompts

Prompts for Nano Banana. `bun run concept 2 3` draws shots 2 and 3 through `agy`:
each gets the style block, its own text and the references that it names. The
pictures go to this folder.

The references are pictures of the game with no HUD, taken with:

```bash
bun run look fight-1/0.8 fight-2/0.8 fight-3/0.8 --size=1600x900
bun run look place-boneyard/0.3 place-trench/0.6 place-womb/0.6 place-court/0.6 --size=1600x900
bun run look scout fighter heavy interceptor --size=900x900
(cd dist/look && belt-webdriver sheet hulls.png {scout,fighter,heavy,interceptor}-900x900-0.png)
```

Do not use `docs/hero.png`: it shows an old look. Shots 2 to 5 also take the hull
sheet from shot 6, so that every picture has the same finish.

`7-yellow-monk-sheet.png` and `8-pharaoh-and-monk-sheet.png` were not drawn from
this file. They are the sheets that the bodies of the Black Court were built from.

## Style block

> Concept art for GANYMEDE, a cosmic horror arcade shooter. Ganymede is not a
> moon. It is a thing asleep, and the light in its core is its dream. Everything
> that flies here was once a ship and has been grown over: bone where there was
> plating, sinew where there was cable, one eye where there was a cockpit. Nothing
> is manufactured. Everything is ossified, barnacled, ritual, patient.
>
> Rendering: finished painterly concept art for a AAA game, with sculpted
> three-dimensional forms, crisp edges on the actors and soft, smoky edges on the
> world. Tactile materials that each answer light in their own way: dry porous bone
> with hairline cracks and dirt in the pores; wet void-purple carapace with a tight
> oily highlight; translucent membrane that glows blood-orange where light passes
> through it; suckers with a ring of wet shine; black glass eyes that hold one small
> cold reflection.
>
> Value plan, in three separate planes. The world sits in the darkest quarter of
> the range, but it is never empty black: it always has readable shapes and a hue.
> The creature sits in the middle, cut out from the world by a strong rim light.
> Only the eyes, the sigils and the shots reach white. Squint, and three planes
> remain.
>
> Colour is a language. Cyan and teal belong to the pilot only. Magenta with a
> white-hot centre is enemy fire only. Molten amber-gold is ritual: sigils, halos,
> wards. Acid green is living engine fire and the light of the deep. Bone ivory and
> void purple are flesh. Each place adds one ambient hue and no more.
>
> Mood: awe before fear. Vast scale, stillness, reverence, doom without gore. The
> picture contains no writing, no interface, no logo, no border and no watermark.
> Marks on stone and sigils are abstract glyphs that belong to no real alphabet.
>
> The references are of two kinds. Those from a small real-time renderer are rough
> blockouts: take from them only who is there, roughly where, and where each colour
> sits. Do not trace them. Give the creature new anatomy, weight and overlap, and
> repaint every surface from nothing: real bone, real carapace, real light and cast
> shadow. A painted sheet of four ships, if there is one, sets the finish: match its
> materials and its detail, and draw the pilot as its second ship. No flat cartoon
> shading and no outlines.

## Shots

### 1. Key art: the descent (16:9)

References: `dist/look/fighter-900x900-0.png` (ship),
`dist/look/place-boneyard-0.3-1600x900-0.png` (place).

> A lone bone fighter falls toward the moon, seen from behind and above, small in
> the lower third and slightly left of centre. It is the ship in the first
> reference, grown richer: a horned ivory prow, three pairs of curved rib-wings with
> faded cyan war paint, a segmented purple abdomen, twin acid-green engine sacs that
> trail pale cyan fire. A thin cyan shield bubble wraps it, broken into crescents
> like a cracked halo.
>
> Below it, filling the frame from edge to edge, is the night side of Ganymede: a
> cracked ice crust, near-black umber, seen only where light grazes the edges of the
> cracks. Under the ice glows a faint amber light in the shape of a closed eyelid
> several hundred kilometres wide. The eyelid has begun to part. One
> hairline of gold escapes it and is the brightest long shape in the picture.
>
> Between the ship and the moon drifts the first fleet: the ribcages and horned
> skulls of ships as large as cathedrals, in receding layers of brown haze, all
> facing down, as if they had died in prayer. Behind the horizon hangs Jupiter in
> dark umber bands, its red storm a slit-pupilled eye that looks at the pilot.
>
> Wide 24mm lens, deep atmospheric perspective, a strong diagonal from the ship to
> the gold line. The only cold light is the pilot.

### 2. Approach: the Seraph (16:9)

References: `dist/look/fight-1-0.8-1600x900-0.png` (blockout),
`dist/look/place-boneyard-0.3-1600x900-0.png` (place),
`docs/concept-art/6-the-four-hulls.1.jpg` (finish).

> A gameplay-angle view, looking straight down on a boss fight in a graveyard of
> ships. In the upper half burns the Seraph: a wheel of six long bone wings with
> flayed, feathered edges, folded over and under each other around one enormous
> black glass eye. A smaller eye opens at each joint of the wings, and all of them
> look at the pilot. Thin copper tendrils orbit it like the rings of an armillary
> sphere. Around everything turns one broken halo of molten gold, which throws hot
> light on the inside of each wing and leaves the outside in cold umber shadow. A
> scrap of fleet plating with a worn hull stripe is still fused into its breastbone:
> it was the first ship to arrive.
>
> A curved necklace of magenta crescents with white centres falls from it, with
> clear, even gaps. Under the gap at the lower left waits the pilot in a cyan
> bubble: a small living ship of dry ivory bone, with a horned beak of a skull, three
> pairs of curved rib-wings with cyan war paint and two acid-green engine sacs. It is
> a flying skeleton, not a jet: it has no metal, no cockpit and no straight wings.
>
> The floor of the picture is the boneyard, where every wreck is bone and none is
> metal: one colossal horned skeleton of a ship,
> its spine a long S-curve that leads the eye to the boss, half sunk in umber fog,
> lit only along its upper edges by the halo. Ambient hue: burnt umber.

### 3. Orbital Trench: the Dreamer (16:9)

References: `dist/look/fight-2-0.8-1600x900-0.png` (blockout),
`dist/look/place-trench-0.6-1600x900-0.png` (place),
`docs/concept-art/6-the-four-hulls.1.jpg` (finish).

> A drowned canyon cut into blue-black ice by something with many hands: the long
> parallel gouges of its fingers still mark both walls. At the bottom stands a
> cyclopean city whose angles are wrong. Towers lean toward each other, stairs climb
> the undersides of arches, and a few narrow windows are lit. In the middle a
> monolithic door stands open and pours out a slab of thick acid-green light, full
> of drifting silt.
>
> Over the door rises the Dreamer, crowned: a swollen, sea-green cephalopod head
> with translucent skin and slow teal veins of light, half-lidded eyes with vertical
> ember pupils, not angry but freshly woken. A crown of ridged horns holds seven
> small amber lights, one of them split by a crack of gold. Torn bat wings open
> behind it, bone fingers with a violet membrane, and the door's green light shines
> through the holes. A curtain of heavy tentacles hangs from the face, each with
> its own weight and curl, wet suckers catching green from below and amber from
> above.
>
> Magenta eight-pointed stars spread from it in a wide ring. The pilot's tiny ivory
> and cyan fighter hovers in front of the green door, a clear silhouette against it.
> Ambient hue: deep teal.

### 4. Ganymede Core: the Elder (16:9)

References: `dist/look/fight-3-0.8-1600x900-0.png` (blockout),
`dist/look/place-womb-0.6-1600x900-0.png` (place),
`docs/concept-art/6-the-four-hulls.1.jpg` (finish).

> Inside the sleeping thing. The walls are folds of dark crimson muscle, wet and
> slow, crossed by vessels in which a dim light travels. Behind everything, as wide
> as the whole frame and far out of focus, one eye is half open: an amber iris with
> fibres like a solar corona and a vertical pupil as black as a door. It is the
> background, not the enemy, and it is waking.
>
> In front of it hangs the Elder, a radial being with five-fold symmetry: five thick
> petals of ridged grey-ivory flesh, like a starfish carved from driftwood, each
> petal set with three black glass eyes, all open around a throat of small teeth.
> Behind the petals coils a barrel body in void purple with branching limbs like
> coral. Veins of molten gold run through the cracks of the petals. A thick ring of
> gold with five spikes holds the creature the way a lock holds a key: it is not the
> master here, it is the lock, and the ring has started to break.
>
> Small orange suns and one green shapeless servant circle it. A spiral of magenta
> shots opens outward. The pilot's small ivory and cyan fighter is at the lower
> left, its cyan light the only cold note in the picture. Ambient hue: deep crimson.

### 5. The Black Court: Nyarlathotep (16:9)

References: `dist/look/place-court-0.6-1600x900-0.png` (place),
`docs/concept-art/6-the-four-hulls.1.jpg` (finish). There is no picture of the
fight here: two takes traced its pose.

> A throne room with no roof and no floor. Two ranks of colossal black obelisks with
> dull gold caps make an aisle, their faces cut with vertical columns of glyphs that
> glow like cooling iron. Between them a black step pyramid rises to a point, and
> the violet-red sky turns slowly round that point like water round a drain. Three
> burning red eyes sit in the drain, in a triangle.
>
> Before the pyramid stands the Haunter becoming the Howler: a tall, thin figure of
> polished obsidian-violet flesh, too many long jointed arms spread in a priest's
> blessing, each hand a fan of pale bone needles. It wears the remains of a pharaoh's
> collar and headdress in tarnished gold and lapis. Where the face should be there is
> only smooth dark, and from the neck the head has started to stretch into one long
> blood-red tentacle that curls up out of the frame. A great wheel of pale gold
> glyphs stands behind it like a halo, bright enough to throw the shadows of the arms
> toward us.
>
> A straight, ceremonial rank of white-and-magenta fangs descends from its hands. The
> pilot's tiny ivory and cyan fighter stands alone at the bottom of the aisle, in the
> exact centre, like a petitioner. Strict symmetry in the place, broken only by the
> tentacle. Ambient hue: dried-blood violet.

### 6. The four hulls (16:9 sheet)

References: `dist/look/hulls.png` (all four ships).

> A clean model sheet of four living ships on a plain, very dark blue-grey ground.
> One row, four ships, equal spacing, each seen exactly from above with its nose
> pointing up, perfectly symmetric, with the same soft key light from the upper left
> and a cool rim light. No shield bubbles. Under each ship, the same ship as a small
> flat black silhouette on a pale disc, to prove that the outline alone tells them
> apart.
>
> From left to right. SCOUT, a lamprey: a slim dart of wet grey-green eel skin, a
> round toothed mouth at the prow, two swept fins, a long whipping tail. FIGHTER, an
> ossuary: a cross of dry ivory bone, a horned prow, three pairs of curved rib-wings
> with cyan war paint, an open ribcage with purple organs inside. HEAVY, a leviathan:
> a wide slab of barnacled shell plates with furnace light in the seams, two tusks
> round a dark maw, thick gun-barnacles on the shoulders. INTERCEPTOR, a stinger: a
> long needle of iridescent beetle glass, green to violet, two thin sickle wings that
> curve forward, a striped wasp abdomen.
>
> Each has exactly one eye, on the centre line: cold blue, lit from inside, with a
> slit pupil. Each has acid-green glowing engine sacs at the tail. They look grown,
> not built.

### 7. Fighter sheet: the Ossuary (16:9 sheet)

References: `docs/concept-art/6-the-four-hulls.1.jpg` (identity and finish: its
second ship), `dist/look/fighter-900x900-0.png` (proportions).

> A character turnaround sheet of one living ship, the FIGHTER, called the Ossuary:
> a winged ribcage behind a beaked skull. It is the second ship from the left in the
> painted sheet. Draw that ship only, and draw the same individual in every view:
> the same bones, the same cracks, the same paint marks in the same places. The other
> reference is a rough blockout. Take from it only the sweep and the relative length
> of the wing bones. Ignore its green tint and its bubble. Where the two differ, the
> painted sheet is right.
>
> Layout, on one plain, very dark blue-grey ground, with wide empty space round each
> drawing and no overlap, no frames and no lines between them:
>
> LEFT, the full height of the sheet and the largest drawing: the ship seen exactly
> from above, nose up, perfectly symmetric, wings fully spread. This is the view of
> the game and the master for all the others.
>
> CENTRE, stacked, both at the same scale as each other: on top, an exact side view,
> nose to the left; below it, an exact front view, with the beak pointing at us. Both
> are flat and orthographic, with no perspective.
>
> RIGHT, upper two thirds: a dramatic three-quarter view from above and in front. The
> ship banks hard into a turn, the near wing dips toward us, the far wing rises, and
> the engines burn at full power. This one has perspective, weight and cast shadow.
>
> RIGHT, lower third: four round close-ups in a row, each filled to its edge: the
> eye; one wing bone with its paint; the ribs over the organs; one engine sac. After
> them, one small solid black silhouette of the top view on a pale disc.
>
> Anatomy, from nose to tail. The skull is a long three-sided beak of ivory bone that
> ends in a fang, with one slim fang on each side that curves in toward its tip. The
> single eye is set in the TOP of the skull, on the centre line, and looks straight
> up. From above it is seen whole. From the side it is a low glass dome on the brow.
> From the front it is a thin bright sliver above the beak. It is cold blue, lit from
> inside, with a vertical slit pupil, in a socket of cracked bone. There are no other
> eyes and no cockpit.
>
> Behind the skull runs a spine of worn vertebrae. Four pairs of thin ribs arch up
> and over the back like the fingers of two hands that almost meet, and wet purple
> organs show in the gaps between them. The chest is deep in the middle and narrow at
> the waist, so the side view has the profile of a greyhound.
>
> Exactly three wing bones grow from each shoulder, six in all. The first is the
> longest and reaches out, then curves gently back. The second is shorter and the
> third is the shortest, swept well back. From the side they are stacked like stairs,
> each root tucked under the one in front. Each is a flattened blade, thick at the
> knuckle and sharp at the tip. Between them hangs old torn membrane, dull brown in
> shadow and blood-orange where light passes through it.
>
> At the tail hang exactly two engines, side by side: ringed casings of bone, like
> the abdomen of a grub, each ending in one swollen acid-green sac that lights the
> bone round it from below.
>
> Surface. The bone is dry, porous and old, ivory with umber dirt in its hairline
> cracks and faint growth rings along each wing bone. The war paint is cyan, brushed
> on by hand: two ragged bars across each wing bone, one broad and one narrow, and
> one thin stripe down each side of the skull. It is chipped, so that bone shows
> through. Cyan appears nowhere else but in the eye.
>
> Light. The same soft key light from the upper left and the same cool rim light in
> each drawing, so that the forms can be compared. Only the eye and the engine sacs
> glow. No shield bubble, no shots, no scenery, no pilot, no metal, no rivets, no
> gun barrels. It looks grown, not built: a relic that learned to fly.
