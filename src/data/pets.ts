import type {
  BilingualText,
  IngredientId,
  PetId,
  PetSpecies,
  RecipeId,
  ScaleGroup,
  TrinketAssetId,
} from '@/types/game';

export type PetAnchorTag =
  | 'entry_rug'
  | 'sofa_front'
  | 'sofa_seat'
  | 'lamp_side'
  | 'living_rug'
  | 'dining_side'
  | 'fridge_front'
  | 'kitchen_front'
  | 'window_area';

export interface PetDefinition {
  id: PetId;
  species: PetSpecies;
  assetPrefix: string;
  scaleGroup: ScaleGroup;
  targetRelativeHeight: number;
  tier: 1 | 2 | 3;
  breedName: BilingualText;
  personalityShort: BilingualText;
  fullBio: BilingualText;
  unlockHint: BilingualText;
  activityBias: 'day' | 'night' | 'sunset' | 'any';
  preferredAnchors: PetAnchorTag[];
  favoriteRecipes: RecipeId[];
  preferredGiftIngredient: IngredientId;
  keepsake: {
    assetId: TrinketAssetId;
    shelfSlot: number;
    badgeColor: string;
    title: BilingualText;
    story: BilingualText;
  };
  /** Natural wobble/personality tweaks for animation */
  breathCycleSec: number;
  walkSpeedPxPerSec: number;
  waddleTiltDeg: number;
  canSleepOnSofa: boolean;
}

export const PETS: Record<PetId, PetDefinition> = {
  c01: {
    id: 'c01',
    species: 'cat',
    assetPrefix: 'pet_c01_siamese',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 1,
    breedName: { 'zh-CN': '暹罗猫', 'es-CL': 'Gato Siamés' },
    personalityShort: {
      'zh-CN': '嘴硬心软爱蹭暖灯，对抹茶味意外着迷',
      'es-CL': 'Un poco tímido pero cariñoso; adora la lámpara tibia y el aroma a matcha',
    },
    fullBio: {
      'zh-CN':
        '平时总摆出一副矜持的小绅士模样，却会在你刚把抹茶点心端出来时悄悄坐到桌角，盯着那抹绿色发呆半天。深夜落地灯亮起时，它最喜欢贴着暖灯打呼噜。',
      'es-CL':
        'Siempre finge ser muy serio, pero en cuanto aparece algo de matcha se sienta cerquita de la mesa a olfatear en silencio. De noche ronronea feliz bajo la lámpara de pie.',
    },
    unlockHint: {
      'zh-CN': '做过 3 种不同的中式家常菜后，可能会在门口留下爪印',
      'es-CL': 'Tras preparar 3 platos caseros chinos distintos, puede dejar huellitas en la entrada',
    },
    activityBias: 'any',
    preferredAnchors: ['lamp_side', 'sofa_seat', 'dining_side'],
    favoriteRecipes: ['d04', 'd09', 'd15', 'd16', 'd20'],
    preferredGiftIngredient: 'ing_sp_driedfish',
    keepsake: {
      assetId: 'trinket_fish_cookie',
      shelfSlot: 4,
      badgeColor: '#6E9C59',
      title: { 'zh-CN': '抹茶味小鱼饼干', 'es-CL': 'Galleta de Pez con Matcha' },
      story: {
        'zh-CN': '暹罗猫偷偷叼来放在灯座旁的烤小鱼饼干，边缘还留着它小小的一口牙印。',
        'es-CL': 'Una galletita que el siamés dejó junto a la lámpara, con una mini mordida suya.',
      },
    },
    breathCycleSec: 3.3,
    walkSpeedPxPerSec: 68,
    waddleTiltDeg: 3,
    canSleepOnSofa: true,
  },
  c02: {
    id: 'c02',
    species: 'cat',
    assetPrefix: 'pet_c02_orange',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 1,
    breedName: { 'zh-CN': '大橘猫', 'es-CL': 'Gato Naranja' },
    personalityShort: {
      'zh-CN': '贪吃外交官，什么热菜都给满分',
      'es-CL': 'El diplomático glotón: todo plato calientito saca nota siete',
    },
    fullBio: {
      'zh-CN':
        '圆滚滚的小白手套外交官。只要厨房飘出一点饭香，它就能从客厅地毯一路小跑过来，眼里亮晶晶地围着餐桌转圈，给每一顿家常饭打满分。',
      'es-CL':
        'Redondito y de guantes blancos. Apenas sale olor rico de la cocina corre desde la alfombra hasta la mesa y celebra cada comida casera como un banquete.',
    },
    unlockHint: {
      'zh-CN': '厨房累计端出 5 份热乎乎的家常热菜后，会闻香慢慢靠近',
      'es-CL': 'Tras cocinar 5 platos calientes en la cocina, se irá acercando por el aroma',
    },
    activityBias: 'any',
    preferredAnchors: ['dining_side', 'kitchen_front', 'living_rug'],
    favoriteRecipes: ['d01', 'd02', 'd06', 'd10', 'd19'],
    preferredGiftIngredient: 'ing_sp_driedfish',
    keepsake: {
      assetId: 'trinket_fish_cookie',
      shelfSlot: 5,
      badgeColor: '#E58D4E',
      title: { 'zh-CN': '酥脆黄金小鱼饼', 'es-CL': 'Galleta Dorada de Pez' },
      story: {
        'zh-CN': '大橘猫忍住没吃完的最后一块小鱼饼干，郑重其事地送给最会做饭的两位铲屎官。',
        'es-CL': 'La última galleta que logró no comerse, regalada con mucho orgullo a ambos.',
      },
    },
    breathCycleSec: 3.7,
    walkSpeedPxPerSec: 62,
    waddleTiltDeg: 4.5,
    canSleepOnSofa: true,
  },
  c03: {
    id: 'c03',
    species: 'cat',
    assetPrefix: 'pet_c03_tuxedo',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 1,
    breedName: { 'zh-CN': '奶牛猫', 'es-CL': 'Gato Vaquita' },
    personalityShort: {
      'zh-CN': '古灵精怪小话痨，爱守在冰箱门前打报告',
      'es-CL': 'Curioso y conversador; siempre vigila el refrigerador para contar novedades',
    },
    fullBio: {
      'zh-CN':
        '像歪戴着一顶小黑帽的情报员，最热衷于监督谁收了清晨篮、谁又在冰箱门上贴了新贴纸，一见面就喵喵叫着把家里的新鲜事全抖出来。',
      'es-CL':
        'Parece llevar un gorrito negro chueco. Vigila cada canasta matutina y cada notita nueva en el refri para contártelo todo apenas llegas.',
    },
    unlockHint: {
      'zh-CN': '累计收下 3 个不同的清晨补给篮（帮 TA 代收也算）后会被吸引',
      'es-CL': 'Recoge 3 canastas matutinas distintas (también cuenta ayudar a la otra persona)',
    },
    activityBias: 'any',
    preferredAnchors: ['fridge_front', 'kitchen_front', 'entry_rug'],
    favoriteRecipes: ['d03', 'd05', 'd07', 'd12'],
    preferredGiftIngredient: 'ing_sp_driedfish',
    keepsake: {
      assetId: 'trinket_fish_cookie',
      shelfSlot: 6,
      badgeColor: '#4A3528',
      title: { 'zh-CN': '黑白斑点小鱼徽章', 'es-CL': 'Insignia de Pez Vaquita' },
      story: {
        'zh-CN': '奶牛猫从冰箱底下翻出来的宝藏小鱼徽章，声称那是“冰箱巡逻队长”的专属信物。',
        'es-CL': 'Un tesorito que encontró cerca del refri: la insignia oficial del capitán curioso.',
      },
    },
    breathCycleSec: 3.0,
    walkSpeedPxPerSec: 76,
    waddleTiltDeg: 3.5,
    canSleepOnSofa: true,
  },
  c04: {
    id: 'c04',
    species: 'cat',
    assetPrefix: 'pet_c04_calico',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 2,
    breedName: { 'zh-CN': '三花猫', 'es-CL': 'Gata Calicó' },
    personalityShort: {
      'zh-CN': '爱在阳光大窗边打滚的温柔白班少女',
      'es-CL': 'Dulce y tranquila; ama tomar siestas de día bajo la luz de la ventana',
    },
    fullBio: {
      'zh-CN':
        '橘黑奶白三色交织的文静小猫，最爱在晴朗的白天趴在客厅暖融融的光斑里伸懒腰。只要闻到牛油果和三文鱼的清香，她就会踩着轻盈小碎步过来蹭蹭手背。',
      'es-CL':
        'De manchas suaves y pasitos silenciosos. Le encanta estirarse al sol del mediodía y acercarse suavemente cuando huele a palta y salmón.',
    },
    unlockHint: {
      'zh-CN': '做过 3 种不同的跨半球融合菜（至少一种含三文鱼或牛油果）后吸引她来访',
      'es-CL': 'Prepara 3 platos fusión distintos (al menos uno con salmón o palta) para invitarla',
    },
    activityBias: 'day',
    preferredAnchors: ['window_area', 'sofa_seat', 'living_rug'],
    favoriteRecipes: ['d05', 'd06', 'd09', 'd10', 'd14'],
    preferredGiftIngredient: 'ing_sp_honey',
    keepsake: {
      assetId: 'trinket_marble',
      shelfSlot: 7,
      badgeColor: '#E8A87C',
      title: { 'zh-CN': '暖阳折射玻璃珠', 'es-CL': 'Canica de Sol Tibio' },
      story: {
        'zh-CN': '三花猫在阳光飘窗上滚着玩的玻璃弹珠，对着光看像把两地的晴天都装进了里面。',
        'es-CL': 'La canica con la que jugaba junto a la ventana; refleja el cielo de ambos hemisferios.',
      },
    },
    breathCycleSec: 3.5,
    walkSpeedPxPerSec: 65,
    waddleTiltDeg: 2.5,
    canSleepOnSofa: true,
  },
  c05: {
    id: 'c05',
    species: 'cat',
    assetPrefix: 'pet_c05_black',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 2,
    breedName: { 'zh-CN': '黑猫', 'es-CL': 'Gato Negro' },
    personalityShort: {
      'zh-CN': '安静巡逻的夜班守护者，白天爱蜷成毛绒小煤球',
      'es-CL': 'Guardián nocturno silencioso; de día duerme hecho una bolita de carbón',
    },
    fullBio: {
      'zh-CN':
        '有着亮晶晶金黄大眼睛的夜班小煤球。当你深夜还亮着灯给地球另一端留饭时，它总是默默陪在一旁；等对方天亮推门时，它早已蜷在沙发里呼呼大睡。',
      'es-CL':
        'De ojos dorados brillantes. Te hace compañía cuando cocinas de madrugada para dejar comida, y cuando amanece al otro lado duerme hecho bolita en el sofá.',
    },
    unlockHint: {
      'zh-CN': '在 3 个不同的当地夜晚（22:00～次日 05:00）开灯给 TA 留饭后悄悄靠近',
      'es-CL': 'Deja comida en 3 noches locales distintas (22:00–05:00) para atraerlo',
    },
    activityBias: 'night',
    preferredAnchors: ['sofa_seat', 'lamp_side', 'window_area'],
    favoriteRecipes: ['d13', 'd15', 'd17', 'd19'],
    preferredGiftIngredient: 'ing_sp_mushroom',
    keepsake: {
      assetId: 'trinket_marble',
      shelfSlot: 8,
      badgeColor: '#2E3B59',
      title: { 'zh-CN': '夜空星尘玻璃弹珠', 'es-CL': 'Canica de Cielo Nocturno' },
      story: {
        'zh-CN': '黑猫在深夜窗台捡到的深蓝弹珠，里面仿佛浮着南北半球共望的微光星尘。',
        'es-CL': 'Una canica azul nocturno que el gato negro cuidó en sus rondas de medianoche.',
      },
    },
    breathCycleSec: 3.9,
    walkSpeedPxPerSec: 64,
    waddleTiltDeg: 2.5,
    canSleepOnSofa: true,
  },
  c06: {
    id: 'c06',
    species: 'cat',
    assetPrefix: 'pet_c06_britishblue',
    scaleGroup: 'cat',
    targetRelativeHeight: 0.6,
    tier: 3,
    breedName: { 'zh-CN': '英短蓝猫', 'es-CL': 'Gato Británico Azul' },
    personalityShort: {
      'zh-CN': '慢热小绅士，最爱守在咕嘟冒泡的暖锅旁打呼噜',
      'es-CL': 'Caballerito pausado; adora ronronear cerquita de la olla a fuego lento',
    },
    fullBio: {
      'zh-CN':
        '雾霾蓝灰的圆鼓鼓大包子脸，起初有些害羞慢热，但看到两个人跨越半个地球接力炖出一整锅热汤后，便安心地住进了厨房旁最暖和的小角落。',
      'es-CL':
        'De mejillas redondas y mirada serena. Al ver que dos amigos cocinan juntos por relevos a través del planeta, decidió quedarse junto al calor de la olla.',
    },
    unlockHint: {
      'zh-CN': '两人共同揭开 5 锅常规双人接力料理后，会在屋檐下留踪迹',
      'es-CL': 'Completen juntos 5 ollas en relevo para que se acerque con calma',
    },
    activityBias: 'any',
    preferredAnchors: ['kitchen_front', 'dining_side', 'sofa_front'],
    favoriteRecipes: ['d17', 'd18', 'd19', 'd20'],
    preferredGiftIngredient: 'ing_sp_mushroom',
    keepsake: {
      assetId: 'trinket_fish_cookie',
      shelfSlot: 9,
      badgeColor: '#6D7E96',
      title: { 'zh-CN': '蓝灰釉面小鱼瓷章', 'es-CL': 'Medallón de Pez Azul' },
      story: {
        'zh-CN': '英短蓝猫端端正正摆在慢炖锅旁的精致小鱼徽章，代表它正式把这里当成了家。',
        'es-CL': 'Lo dejó ordenadamente al lado de la olla lenta como señal de confianza total.',
      },
    },
    breathCycleSec: 4.1,
    walkSpeedPxPerSec: 54,
    waddleTiltDeg: 3.5,
    canSleepOnSofa: true,
  },
  g01: {
    id: 'g01',
    species: 'dog',
    assetPrefix: 'pet_g01_yellowdog',
    scaleGroup: 'large_dog',
    targetRelativeHeight: 1.0,
    tier: 1,
    breedName: { 'zh-CN': '金毛寻回犬', 'es-CL': 'Golden Retriever' },
    personalityShort: {
      'zh-CN': '温柔忠诚的头号守家暖男，爱趴在玄关地毯等你们回家',
      'es-CL': 'El guardián más tierno y leal; siempre espera junto a la entrada',
    },
    fullBio: {
      'zh-CN':
        '从推开小家木门的第一天起就守在这里的大黄狗。一对软乎乎的大垂耳和弯弯笑眼总让人瞬间安心——不管外面是上海的深夜还是圣地亚哥的清晨，它都在门毯旁摇着尾巴等你。',
      'es-CL':
        'Desde el primer día cuida la casa con sus orejas caídas y sonrisa cálida. No importa si es de noche en Shanghái o de mañana en Santiago: siempre te recibe moviendo la cola.',
    },
    unlockHint: {
      'zh-CN': '新房首位确认身份时推门迎接的第一位家人',
      'es-CL': 'El primer amigo que reciben al confirmar quién entra a la casa',
    },
    activityBias: 'any',
    preferredAnchors: ['entry_rug', 'living_rug', 'dining_side'],
    favoriteRecipes: ['d01', 'd02', 'd11', 'd17', 'd19'],
    preferredGiftIngredient: 'ing_sp_mushroom',
    keepsake: {
      assetId: 'trinket_pinecone',
      shelfSlot: 10,
      badgeColor: '#D99B52',
      title: { 'zh-CN': '玄关暖阳小松果', 'es-CL': 'Piña Dorada de Bienvenida' },
      story: {
        'zh-CN': '大黄狗在门口散步时挑出的最圆润一颗松果，系着小麻绳放在门毯边等你回家。',
        'es-CL': 'La piña más linda que encontró en su paseo, dejada con un lacito en la entrada.',
      },
    },
    breathCycleSec: 3.6,
    walkSpeedPxPerSec: 72,
    waddleTiltDeg: 3.5,
    canSleepOnSofa: false,
  },
  g02: {
    id: 'g02',
    species: 'dog',
    assetPrefix: 'pet_g02_dachshund',
    scaleGroup: 'small_dog',
    targetRelativeHeight: 0.65,
    tier: 1,
    breedName: { 'zh-CN': '德国腊肠犬', 'es-CL': 'Perro Salchicha' },
    personalityShort: {
      'zh-CN': '走路一摇一摆的小短腿，爱钻在沙发前探头闻肉香',
      'es-CL': 'Camina meneando la colita; ama asomarse frente al sofá cuando huelen empanadas',
    },
    fullBio: {
      'zh-CN':
        '身子长长、腿短短的巧克力色小腊肠。走路时屁股一扭一扭的格外有节奏感，每当煎饺或拉丝芝士烤馅饼刚出炉，它就会哒哒哒从沙发旁一路小跑过来。',
      'es-CL':
        'De patitas cortas y cuerpo largo color chocolate. Camina con un vaivén adorable y corre en cuanto salen gyozas o empanadas de queso recién horneadas.',
    },
    unlockHint: {
      'zh-CN': '累计制作煎饺（D02）、烤馅饼（D07）或热狗（D08）共 3 次',
      'es-CL': 'Cocina 3 veces entre gyozas (D02), empanadas de queso (D07) o completo (D08)',
    },
    activityBias: 'any',
    preferredAnchors: ['sofa_front', 'living_rug', 'dining_side'],
    favoriteRecipes: ['d02', 'd07', 'd08', 'd18'],
    preferredGiftIngredient: 'ing_sp_mushroom',
    keepsake: {
      assetId: 'trinket_pinecone',
      shelfSlot: 11,
      badgeColor: '#7A4B33',
      title: { 'zh-CN': '焦糖丝带小长松果', 'es-CL': 'Piña Acaramelada del Salchicha' },
      story: {
        'zh-CN': '腊肠犬从沙发底悄悄拱出来的收藏松果，还细心蹭掉了上面的灰尘。',
        'es-CL': 'Una piñita que guardaba como tesoro debajo del sofá, súper lustradita.',
      },
    },
    breathCycleSec: 3.1,
    walkSpeedPxPerSec: 64,
    waddleTiltDeg: 6.5,
    canSleepOnSofa: false,
  },
  g03: {
    id: 'g03',
    species: 'dog',
    assetPrefix: 'pet_g03_shiba',
    scaleGroup: 'medium_dog',
    targetRelativeHeight: 0.82,
    tier: 2,
    breedName: { 'zh-CN': '赤柴犬', 'es-CL': 'Shiba Inu' },
    personalityShort: {
      'zh-CN': '固执认真的美食观察员，闻到融合菜香味端坐得笔直',
      'es-CL': 'Catador serio y adorable; se sienta derechito frente a la cocina al oler algo rico',
    },
    fullBio: {
      'zh-CN':
        '有着标志性豆豆眉和甜甜圈卷尾巴的赤柴犬。对跨半球融合料理怀有近乎庄严的尊重——只要有人在灶台忙碌，它就坐得端端正正全程围观。',
      'es-CL':
        'Con cejitas redondas y colita enroscada. Siente un respeto enorme por la cocina fusión: se sienta muy derechito a observar cada paso.',
    },
    unlockHint: {
      'zh-CN': '累计完成对方点单 5 笔（快手菜与接力单均计入）后吸引它来访',
      'es-CL': 'Completa 5 pedidos de la otra persona (rápidos o en relevo) para atraerlo',
    },
    activityBias: 'any',
    preferredAnchors: ['kitchen_front', 'dining_side', 'entry_rug'],
    favoriteRecipes: ['d09', 'd11', 'd12', 'd13', 'd14'],
    preferredGiftIngredient: 'ing_sp_honey',
    keepsake: {
      assetId: 'trinket_pinecone',
      shelfSlot: 12,
      badgeColor: '#C86D44',
      title: { 'zh-CN': '赤红蝴蝶结松果', 'es-CL': 'Piña con Lazo del Shiba' },
      story: {
        'zh-CN': '赤柴犬端端正正叼来放在菜板前的小松果，仿佛颁给厨房的一枚“米其林认证”。',
        'es-CL': 'La dejó frente a la tabla de cortar como una estrella Michelin perruna.',
      },
    },
    breathCycleSec: 3.4,
    walkSpeedPxPerSec: 74,
    waddleTiltDeg: 3.5,
    canSleepOnSofa: false,
  },
  g04: {
    id: 'g04',
    species: 'dog',
    assetPrefix: 'pet_g04_corgi',
    scaleGroup: 'small_dog',
    targetRelativeHeight: 0.65,
    tier: 2,
    breedName: { 'zh-CN': '柯基', 'es-CL': 'Corgi' },
    personalityShort: {
      'zh-CN': '圆屁股小雷达，爱踮着短腿偷看餐桌上的留饭卡片',
      'es-CL': 'Alegre y curioso; se empina junto a la mesa para espiar las tarjetitas de comida',
    },
    fullBio: {
      'zh-CN':
        '大立耳配上吐司面包般的圆屁股。每当圣地亚哥的阳光洒进拱形小窗，或两地迎来橘粉色霞光交汇，它就会欢快地绕着餐桌巡逻，悄悄数今天又多了几张小卡片。',
      'es-CL':
        'Orejas grandes y pasitos saltarines. Cuando brilla el sol de Santiago o llega el atardecer compartido, patrulla feliz alrededor de la mesa.',
    },
    unlockHint: {
      'zh-CN': '累计 5 份留给 TA 的餐食被对方实际收下后会被吸引',
      'es-CL': 'Cuando la otra persona reciba 5 comidas que le dejaste, vendrá de visita',
    },
    activityBias: 'sunset',
    preferredAnchors: ['dining_side', 'entry_rug', 'living_rug'],
    favoriteRecipes: ['d05', 'd08', 'd10', 'd12', 'd16'],
    preferredGiftIngredient: 'ing_sp_honey',
    keepsake: {
      assetId: 'trinket_marble',
      shelfSlot: 13,
      badgeColor: '#F4A582',
      title: { 'zh-CN': '霞光吐司玻璃珠', 'es-CL': 'Canica de Atardecer' },
      story: {
        'zh-CN': '柯基最喜欢的霞光色玻璃珠，总是被它推着滚到餐桌腿旁边晒太阳。',
        'es-CL': 'Su canica favorita de tonos rosados y dorados, siempre rodando cerca de la mesa.',
      },
    },
    breathCycleSec: 2.9,
    walkSpeedPxPerSec: 78,
    waddleTiltDeg: 5.5,
    canSleepOnSofa: false,
  },
  g05: {
    id: 'g05',
    species: 'dog',
    assetPrefix: 'pet_g05_samoyed',
    scaleGroup: 'large_dog',
    targetRelativeHeight: 1.0,
    tier: 3,
    breedName: { 'zh-CN': '萨摩耶', 'es-CL': 'Samoyedo' },
    personalityShort: {
      'zh-CN': '软乎乎的微笑大云朵，“可爱小毛球”头号制造者',
      'es-CL': 'Una gran nube sonriente y esponjosa; creador oficial de pelusitas adorables',
    },
    fullBio: {
      'zh-CN':
        '像一整朵飘进屋里的大白云，走过的地方偶尔会滚出一两团圆滚滚的小毛球。闻到排骨玉米暖锅和山海海鲜锅的香气后，它决定长期驻扎在客厅地毯当大家的移动靠枕。',
      'es-CL':
        'Como una nube blanca que entró a vivir al living. Llegó atraído por las ollas compartidas y a veces deja rodar alguna pelusita esponjosa.',
    },
    unlockHint: {
      'zh-CN': '共同完成 8 锅常规接力（含至少 1 次 D17 和 1 次 D19）后吸引它',
      'es-CL': 'Completen 8 ollas en relevo (al menos 1 cazuela D17 y 1 de mariscos D19)',
    },
    activityBias: 'any',
    preferredAnchors: ['living_rug', 'sofa_front', 'window_area'],
    favoriteRecipes: ['d17', 'd19', 'd20', 'd15'],
    preferredGiftIngredient: 'ing_sp_honey',
    keepsake: {
      assetId: 'trinket_marble',
      shelfSlot: 14,
      badgeColor: '#98B4D4',
      title: { 'zh-CN': '云朵雪白地球弹珠', 'es-CL': 'Canica Nube del Samoyedo' },
      story: {
        'zh-CN': '萨摩耶从自己蓬松大尾巴里抖落的一颗冰蓝地球弹珠，暖烘烘的带着阳光味。',
        'es-CL': 'Una canica celeste que guardaba entre su pelaje esponjoso, tibiecita como un abrazo.',
      },
    },
    breathCycleSec: 3.8,
    walkSpeedPxPerSec: 68,
    waddleTiltDeg: 3.2,
    canSleepOnSofa: false,
  },
  g06: {
    id: 'g06',
    species: 'dog',
    assetPrefix: 'pet_g06_bordercollie',
    scaleGroup: 'large_dog',
    targetRelativeHeight: 1.0,
    tier: 3,
    breedName: { 'zh-CN': '边境牧羊犬', 'es-CL': 'Border Collie' },
    personalityShort: {
      'zh-CN': '全屋最机灵的小管家，会替不在场的那个人稳稳叼纸条',
      'es-CL': 'El ayudante más listo de la casa; cuida los recados cuando uno está durmiendo',
    },
    fullBio: {
      'zh-CN':
        '黑白分明、眼神清亮的聪明管家。只有见证过两位主人在彼此忙碌时互相救场、又跨时差接力煮过热腾腾的大锅饭后，它才会郑重地敲门加入这个从不打烊的小家。',
      'es-CL':
        'Inteligente y atento a todo. Solo se une al hogar cuando comprueba que ambos se cuidan la casa mutuamente y cocinan en equipo a distancia.',
    },
    unlockHint: {
      'zh-CN': '累计 12 次有效双人互助，且家里至少有 5 位伙伴亲密度 ≥60',
      'es-CL': 'Acumulen 12 ayudas mutuas y al menos 5 mascotas con vínculo ≥60',
    },
    activityBias: 'any',
    preferredAnchors: ['entry_rug', 'dining_side', 'fridge_front'],
    favoriteRecipes: ['d17', 'd18', 'd19', 'd20'],
    preferredGiftIngredient: 'ing_sp_mushroom',
    keepsake: {
      assetId: 'trinket_pinecone',
      shelfSlot: 15,
      badgeColor: '#4A5D4E',
      title: { 'zh-CN': '小管家勋章松果', 'es-CL': 'Piña del Mayordomo' },
      story: {
        'zh-CN': '边境牧羊犬亲手系紧蝴蝶结的松果信物，见证这个家无论相隔多远都彼此照应。',
        'es-CL': 'Atada con un lazo prolijo por el border collie en honor a este hogar compartido.',
      },
    },
    breathCycleSec: 3.2,
    walkSpeedPxPerSec: 84,
    waddleTiltDeg: 2.8,
    canSleepOnSofa: false,
  },
};

export const PET_LIST: PetDefinition[] = Object.values(PETS);
export const PET_IDS: PetId[] = PET_LIST.map((p) => p.id);

/** Three bilingual naming suggestions for the seat that unlocked each pet. */
export const PET_RECOMMENDED_NAMES: Record<PetId, BilingualText[]> = {
  g01: [
    { 'zh-CN': '小金', 'es-CL': 'Sol' },
    { 'zh-CN': '团子', 'es-CL': 'Toby' },
    { 'zh-CN': '麦芽', 'es-CL': 'Panqueque' },
  ],
  g02: [
    { 'zh-CN': '香肠', 'es-CL': 'Chorizo' },
    { 'zh-CN': '短腿豆', 'es-CL': 'Frijolito' },
    { 'zh-CN': '可可', 'es-CL': 'Cacao' },
  ],
  g03: [
    { 'zh-CN': '小柴', 'es-CL': 'Shiba' },
    { 'zh-CN': '豆豆', 'es-CL': 'Mochi' },
    { 'zh-CN': '栗子', 'es-CL': 'Castaña' },
  ],
  g04: [
    { 'zh-CN': '吐司', 'es-CL': 'Tostada' },
    { 'zh-CN': '柯基豆', 'es-CL': 'Corgito' },
    { 'zh-CN': '黄油', 'es-CL': 'Mantequilla' },
  ],
  g05: [
    { 'zh-CN': '云朵', 'es-CL': 'Nube' },
    { 'zh-CN': '雪球', 'es-CL': 'Copito' },
    { 'zh-CN': '棉花', 'es-CL': 'Algodón' },
  ],
  g06: [
    { 'zh-CN': '小管家', 'es-CL': 'Mayordomo' },
    { 'zh-CN': '墨墨', 'es-CL': 'Tinta' },
    { 'zh-CN': '闪电', 'es-CL': 'Rayito' },
  ],
  c01: [
    { 'zh-CN': '暹暹', 'es-CL': 'Michi' },
    { 'zh-CN': '奶茶', 'es-CL': 'Latte' },
    { 'zh-CN': '可可', 'es-CL': 'Coco' },
  ],
  c02: [
    { 'zh-CN': '橘子', 'es-CL': 'Mandarina' },
    { 'zh-CN': '大橘', 'es-CL': 'Naranjito' },
    { 'zh-CN': '南瓜', 'es-CL': 'Calabaza' },
  ],
  c03: [
    { 'zh-CN': '奶牛', 'es-CL': 'Vaquita' },
    { 'zh-CN': '芝麻', 'es-CL': 'Sésamo' },
    { 'zh-CN': '豆花', 'es-CL': 'Panda' },
  ],
  c04: [
    { 'zh-CN': '三花', 'es-CL': 'Calicó' },
    { 'zh-CN': '花卷', 'es-CL': 'Manchas' },
    { 'zh-CN': '桃桃', 'es-CL': 'Durazno' },
  ],
  c05: [
    { 'zh-CN': '煤球', 'es-CL': 'Carbón' },
    { 'zh-CN': '夜夜', 'es-CL': 'Noche' },
    { 'zh-CN': '黑豆', 'es-CL': 'Olivia' },
  ],
  c06: [
    { 'zh-CN': '蓝蓝', 'es-CL': 'Azulito' },
    { 'zh-CN': '灰灰', 'es-CL': 'Gris' },
    { 'zh-CN': '雾雾', 'es-CL': 'Niebla' },
  ],
};
