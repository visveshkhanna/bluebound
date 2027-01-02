import type { Body } from '../site/waters'
import type { KindId, Resident } from './fish/species'

/** What the notebook says about a kind of animal. */
export interface Entry {
  name: string
  latin: string
  note: string
  /** Where to look, for animals that no fish survey places. */
  where?: string
}

export const FISH: Readonly<Record<KindId, Entry>> = {
  convict: { name: 'Convict tang', latin: 'Acanthurus triostegus', note: 'Grazes in crowds, which lets it feed on patches that other fish defend. Called manini in Hawaiʻi.' },
  brown: { name: 'Brown surgeonfish', latin: 'Acanthurus nigrofuscus', note: 'Nibbles fine algae off the rock for most of the day.' },
  palenose: { name: 'Palenose parrotfish', latin: 'Scarus psittacus', note: 'Scrapes algae from rock with teeth fused into a beak.' },
  saddle: { name: 'Saddle wrasse', latin: 'Thalassoma duperrey', note: 'One of the commonest reef fish in Hawaiʻi, and hardly found anywhere else.' },
  belted: { name: 'Belted wrasse', latin: 'Stethojulis balteata', note: 'Rows itself along with its side fins, seldom still for long.' },
  orangespine: { name: 'Orangespine unicornfish', latin: 'Naso lituratus', note: 'The orange patches by its tail each hold a fixed, sharp spine.' },
  sergeant: { name: 'Blackspot sergeant', latin: 'Abudefduf sordidus', note: 'Likes the shallow, splashy edge of the rocks. Look for the dark spot before the tail.' },
  yellowfin: { name: 'Yellowfin surgeonfish', latin: 'Acanthurus xanthopterus', note: 'One of the largest surgeonfish, often seen feeding over sand.' },
  toby: { name: 'Hawaiian whitespotted toby', latin: 'Canthigaster jactator', note: 'A tiny pufferfish found only around Hawaiʻi. It can swell up when frightened.' },
  bird: { name: 'Bird wrasse', latin: 'Gomphosus varius', note: 'Its long snout reaches small prey hidden between coral branches.' },
  trevally: { name: 'Bluefin trevally', latin: 'Caranx melampygus', note: 'A quick hunter that sweeps along the reef edge. Called ʻōmilu in Hawaiʻi.' },
  trigger: { name: 'Reef triggerfish', latin: 'Rhinecanthus rectangulus', note: 'The state fish of Hawaiʻi, humuhumunukunukuāpuaʻa. It can lock itself into a crevice with a spine.' },
  ringtail: { name: 'Ringtail surgeonfish', latin: 'Acanthurus blochii', note: 'Named for the pale ring where its body meets its tail.' },
  goat: { name: 'Manybar goatfish', latin: 'Parupeneus multifasciatus', note: 'Feels for food in the sand with two whiskers under its chin.' },
  redlip: { name: 'Redlip parrotfish', latin: 'Scarus rubroviolaceus', note: 'A large parrotfish. The sand it passes after grazing helps to make beaches.' },
  blueTang: { name: 'Blue tang', latin: 'Acanthurus coeruleus', note: 'Starts life bright yellow and turns blue as it grows.' },
  atlanticSergeant: { name: 'Sergeant major', latin: 'Abudefduf saxatilis', note: 'Named for its five dark stripes. Males guard the eggs.' },
  stoplight: { name: 'Stoplight parrotfish', latin: 'Sparisoma viride', note: 'Begins red and white, and may later turn green with a yellow spot by the tail.' },
  bluehead: { name: 'Bluehead wrasse', latin: 'Thalassoma bifasciatum', note: 'Most are small and yellow. Only the largest males have the blue head.' },
  frenchGrunt: { name: 'French grunt', latin: 'Haemulon flavolineatum', note: 'Rests in schools by day and feeds over grass and sand at night. It grunts by grinding its teeth.' },
  yellowtailSnapper: { name: 'Yellowtail snapper', latin: 'Ocyurus chrysurus', note: 'Keeps well off the bottom, often in loose schools.' },
  barracuda: { name: 'Great barracuda', latin: 'Sphyraena barracuda', note: 'Hangs almost still, then strikes in a burst. It is curious, and often just watches swimmers.' },
  blacksmith: { name: 'Blacksmith', latin: 'Chromis punctipinnis', note: 'Feeds on plankton in open water by day and shelters in the rocks at night.' },
  senorita: { name: 'Señorita', latin: 'Oxyjulis californica', note: 'A slim wrasse that picks parasites off other fish and buries itself in sand to sleep.' },
  garibaldi: { name: 'Garibaldi', latin: 'Hypsypops rubicundus', note: 'The state marine fish of California. Males tend a nest of red algae and guard it boldly.' },
  'kelp-bass': { name: 'Kelp bass', latin: 'Paralabrax clathratus', note: 'Waits among the kelp, where its pale blotches hide it well.' },
  opaleye: { name: 'Opaleye', latin: 'Girella nigricans', note: 'Named for its blue-green eyes. Look for a pale spot on its back.' },
  sheephead: { name: 'California sheephead', latin: 'Bodianus pulcher', note: 'Crushes urchins and shellfish with strong teeth. All begin life female, and some later become male.' },
  redside: { name: 'Lahontan redside', latin: 'Richardsonius egregius', note: 'The small fish of the shallows. In early summer both sexes wear a bright red stripe to spawn over gravel.' },
  rainbowTrout: { name: 'Rainbow trout', latin: 'Oncorhynchus mykiss', note: 'Brought here in the 1800s. Spots cover it right to the tip of its tail.' },
  brownTrout: { name: 'Brown trout', latin: 'Salmo trutta', note: 'A wary trout from Europe that lies in the shade of a boulder and hunts at dusk.' },
  lakeTrout: { name: 'Lake trout', latin: 'Salvelinus namaycush', note: 'The largest hunter of the lake, called mackinaw here. It keeps to deep water, which is cold all year.' },
  emeraldRockcod: { name: 'Emerald rockcod', latin: 'Trematomus bernacchii', note: 'It props itself on its fins on the bottom and waits. Proteins in its blood keep ice from growing in it.' },
  icefish: { name: 'Blackfin icefish', latin: 'Chaenocephalus aceratus', note: 'Its blood is clear. Water this cold holds so much oxygen that it lives without red cells.' },
  baldRockcod: { name: 'Bald rockcod', latin: 'Pagothenia borchgrevinki', note: 'While its relatives lie on the bottom, this one lives just under the sea ice and hides among the crystals.' },
  silverfish: { name: 'Antarctic silverfish', latin: 'Pleuragramma antarctica', note: 'A small fish of open water that feeds penguins, seals and whales. Its eggs hatch under sea ice.' },
  kokanee: { name: 'Kokanee salmon', latin: 'Oncorhynchus nerka', note: 'A sockeye salmon that never goes to sea. Silver in the open lake, it turns red in autumn and swims up a creek to spawn.' },
  redbreast: { name: 'Redbreast sunfish', latin: 'Lepomis auritus', note: 'Has the longest dark ear flap of the sunfish here. It likes moving water, and will come and look at your mask.' },
  bluegill: { name: 'Bluegill', latin: 'Lepomis macrochirus', note: 'Fans a round nest in the sand, and the male guards it. In the springs it drifts over the vents as if in air.' },
  largemouthBass: { name: 'Largemouth bass', latin: 'Micropterus salmoides', note: 'The state freshwater fish of Florida. It waits by a log or in weed, and its jaw reaches back past its eye.' },
  mullet: { name: 'Striped mullet', latin: 'Mugil cephalus', note: 'Swims a long way up from the sea to graze in the springs, and leaps clear of the water for reasons nobody is sure of.' },
  gar: { name: 'Florida gar', latin: 'Lepisosteus platyrhincus', note: 'Hangs still just under the surface. It is an ancient kind of fish with scales like tiles, and can gulp air.' },
}

/** Animals of fresh water that are neither fish nor large. */
export const SMALL: Readonly<Record<string, Entry>> = {
  'Signal crayfish': { name: 'Signal crayfish', latin: 'Pacifastacus leniusculus', note: 'Named for the pale patch at the hinge of each claw. Millions live in the lake, and most come out at night.', where: 'Between the boulders, from a few metres down.' },
  Osprey: { name: 'Osprey', latin: 'Pandion haliaetus', note: 'A hawk that lives on fish. It nests on the tops of dead pines near the water.', where: 'Circling over the shore.' },
  'Antarctic krill': { name: 'Antarctic krill', latin: 'Euphausia superba', note: 'A finger-long crustacean that feeds nearly everything here. All the krill together weigh about as much as all the people on Earth.', where: 'In loose swarms beside icebergs and under the edge of the sea ice.' },
  'Red sea star': { name: 'Red sea star', latin: 'Odontaster validus', note: 'It eats almost anything, slowly. In water this cold it may live for a hundred years.', where: 'On the bottom, from a few metres down.' },
  'Antarctic sea urchin': { name: 'Antarctic sea urchin', latin: 'Sterechinus neumayeri', note: 'It covers itself with bits of weed and shell, perhaps to keep anemones off.', where: 'On stones and among the brown weeds.' },
  'Brown skua': { name: 'Brown skua', latin: 'Stercorarius antarcticus', note: 'A heavy brown seabird with white flashes in its wings. It patrols the colony for eggs and scraps, and defends its own nest by diving at heads.', where: 'Over the penguin rocks, and standing among the nests.' },
  'Snowy sheathbill': { name: 'Snowy sheathbill', latin: 'Chionis albus', note: 'White and plump as a pigeon, and the only bird here without webbed feet. It lives on what penguins and seals leave behind.', where: 'On foot around the nests and the landing beach.' },
  'Southern giant petrel': { name: 'Southern giant petrel', latin: 'Macronectes giganteus', note: 'Two metres across the wings, with a tube on its bill through which it sneezes out salt.', where: 'Gliding low over the bay.' },
  'Snow petrel': { name: 'Snow petrel', latin: 'Pagodroma nivea', note: 'Pure white with a black bill and eyes. It hardly ever leaves the ice, and nests farther south than almost any other bird.', where: 'Around the icebergs.' },
  'Antarctic tern': { name: 'Antarctic tern', latin: 'Sterna vittata', note: 'Black cap, red bill and a forked tail. It hovers over the water, then drops on krill and small fish.', where: 'Over the water off the landing beach.' },
  'Common merganser': { name: 'Common merganser', latin: 'Mergus merganser', note: 'A diving duck with a saw-edged bill. A mother may lead more than a dozen young.', where: 'Paddling near the boulders.' },
}

/** Animals placed one by one, under the names they carry in the drone's view. */
export const LARGE: Readonly<Record<string, Entry>> = {
  'Green turtle': { name: 'Green turtle', latin: 'Chelonia mydas', note: 'Adults feed mostly on seagrass and algae. Keep a few metres away and let it pass.', where: 'Near its feeding ground in shallow water.' },
  Manatee: { name: 'Florida manatee', latin: 'Trichechus manatus latirostris', note: 'Comes up the river in the cold months, as the springs never cool below 22 °C. Keep your distance and let it choose. Touching or chasing one is against the law.', where: 'Over the eelgrass at Twin Spring and in the runs, November to March.' },
  'Suwannee cooter': { name: 'Suwannee cooter', latin: 'Pseudemys suwanniensis', note: 'A large river turtle that eats almost nothing but water plants. It warms itself on logs and slides off when boats come near.', where: 'On fallen trees in the sun, and grazing in the eelgrass.' },
  'Hawksbill turtle': { name: 'Hawksbill turtle', latin: 'Eretmochelys imbricata', note: 'Uses its narrow beak to pull sponges out of the reef. It is critically endangered.', where: 'Along the coral, close to the bottom.' },
  'Eagle ray': { name: 'Spotted eagle ray', latin: 'Aetobatus ocellatus', note: 'Flies through the water on wide wings and digs for shellfish in the sand.', where: 'Cruising over sand in deeper water.' },
  'Southern stingray': { name: 'Southern stingray', latin: 'Hypanus americanus', note: 'Settles on the sand and digs out prey. It is calm if you leave it room.', where: 'On open sand.' },
  'California sea lion': { name: 'California sea lion', latin: 'Zalophus californianus', note: 'Unlike true seals, it has small outer ears and can walk on its flippers.', where: 'On the ledges by the cove, and in the water below them.' },
  'Gentoo penguin': { name: 'Gentoo penguin', latin: 'Pygoscelis papua', note: 'Orange bill, white band over the head. Clumsy on land and a marvel under water. Keep 5 m away, and let it come nearer if it wants to.', where: 'On the rocks above the landing, on their way to the water, and west of the beach.' },
  'Weddell seal': { name: 'Weddell seal', latin: 'Leptonychotes weddellii', note: 'Round, spotted and sleepy. It dives for over an hour and returns to the same hole to breathe. Keep 15 m away.', where: 'On the snow east of the landing, and around the hole in the sea ice.' },
  'Crabeater seal': { name: 'Crabeater seal', latin: 'Lobodon carcinophaga', note: 'Pale and slender, often scarred. Sleeps on drifting floes by day. Keep 15 m away, or it will slip into the water.', where: 'On the flat floes to the north-west.' },
  'Leopard seal': { name: 'Leopard seal', latin: 'Hydrurga leptonyx', note: 'Long neck, wide mouth, dark spots. A hunter of penguins, and very curious about divers. Face it, stay calm and give it room.', where: 'Off the penguins’ landing, and at times on a floe to the south-west.' },
  'Leopard shark': { name: 'Leopard shark', latin: 'Triakis semifasciata', note: 'Harmless to people. Many gather in the warm shallows here in summer.', where: 'Over the shallow sand off Shores.' },
  'Gray whale': { name: 'Gray whale', latin: 'Eschrichtius robustus', note: 'Migrates along California between northern feeding grounds and lagoons in Mexico.', where: 'Blue water west of the kelp, December to March.' },
  'Humpback whale': { name: 'Humpback whale', latin: 'Megaptera novaeangliae', note: 'Spends the winter in Hawaiʻi to breed. Only males sing.', where: 'Far out in deep water. Take the boat.' },
  'Antarctic minke whale': { name: 'Antarctic minke whale', latin: 'Balaenoptera bonaerensis', note: 'Small, slender and sharp-nosed, with a hooked fin far back. It feeds on krill right among the ice, and may turn aside to look at a quiet boat.', where: 'Between the icebergs, north-west of the landing.' },
  'Spinner dolphin': { name: 'Spinner dolphin', latin: 'Stenella longirostris', note: 'Leaps and spins on its long axis. It rests by day, so it is best watched from a distance.', where: 'Out in deep water.' },
  'Tiger shark': { name: 'Tiger shark', latin: 'Galeocerdo cuvier', note: 'A large, unhurried hunter with faded stripes. Face it, stay together and leave the water calmly.', where: 'Rarely seen. Most likely off the reef at dawn and dusk.' },
  'White shark': { name: 'White shark', latin: 'Carcharodon carcharias', note: 'Hunts seals and sea lions. It seldom troubles people, but keep it in sight and get out.', where: 'Rarely seen. Passes through deeper water off the kelp.' },
  'Caribbean reef shark': { name: 'Caribbean reef shark', latin: 'Carcharhinus perezi', note: 'Patrols the reef edge and is curious about swimmers. Dropped side fins mean it wants room.', where: 'Rarely seen. Along the deeper edge of the reef.' },
}

const GROUND = { reef: 'Around the reef', sand: 'Over sand', edge: 'Where reef meets sand', any: 'Almost anywhere', ice: 'Just under the sea ice' } as const

const LAKE_GROUND = { reef: 'Among the boulders', sand: 'Over sand', edge: 'Where boulders meet sand', any: 'Almost anywhere', ice: 'Just under the ice' } as const

const RIVER_GROUND = { reef: 'By the ledges', sand: 'Over sand', edge: 'Along the ledges', any: 'Almost anywhere', ice: 'Just under the ice' } as const

export const placeOf = ({ depth: [from, to], ground }: Pick<Resident, 'depth' | 'ground'>, body: Body = 'sea') =>
  ground === 'ice' ? `${GROUND.ice}.` : `${(body === 'lake' ? LAKE_GROUND : body === 'river' ? RIVER_GROUND : GROUND)[ground]}, ${from} to ${to} m down.`
