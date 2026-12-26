import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PetRig } from '@/components/pets/PetRig';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { getAssetUrl } from '@/data/assets';
import { PLAYERS } from '@/data/config';
import { ALL_INGREDIENT_IDS, INGREDIENTS } from '@/data/ingredients';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import { V22_CONFIG } from '@/data/v22/config';
import { FESTIVE_RECIPES } from '@/data/v22/festiveRecipes';
import { MUG_DRINK_LIST, MUG_DRINKS, PLACEABLE_GOODS } from '@/data/v22/goods';
import { SERIES_1_BY_ID } from '@/data/v2Series';
import { RECIPES } from '@/data/recipes';
import { getPetDisplayName } from '@/game/pets/petEngine';
import { countGraphemes, formatStampLine } from '@/game/v2/format';
import { getOrdersAffectedByIngredients } from '@/game/v2/orders';
import { pickText } from '@/i18n';
import { createAmbientAudioEngine, type AmbientAudioEngine } from '@/utils/ambientAudio';
import '@/styles/v22Goods.css';
import type {
  IngredientId,
  Locale,
  MealOrder,
  MugDrinkId,
  PetId,
  PlaceableGoodId,
  PlayerId,
  RoomSnapshot,
  StampId,
} from '@/types/game';

export interface HomeGoodInteractDrawerProps {
  goodId: PlaceableGoodId;
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  onSetMoonLamp: (on: boolean, note?: string, replyMorning?: boolean) => Promise<boolean>;
  onSendMugDrink: (drinkId: string, festiveMealId?: string) => Promise<boolean>;
  onClaimMugDrink: (stamp?: StampId | null) => Promise<boolean>;
  onShakeSnowGlobe: (sendSnowToPartner: boolean) => Promise<boolean>;
  onHugPlush: () => Promise<boolean>;
  onBakeCookies: (ingredients: IngredientId[], confirmOrderImpact?: boolean) => Promise<boolean>;
  onTakeCookie: () => Promise<boolean>;
  onToggleFairyLights: (on: boolean) => Promise<boolean>;
  onUpdateVinyl: (playing: boolean, wind: number, rain: number, purr: number) => Promise<boolean>;
  onToggleCorkboardPin: (cardId: string) => Promise<boolean>;
  onOpenCatchGame: () => void;
  onPlaceOrStore: () => void;
  onClose: () => void;
}

export const HomeGoodInteractDrawer: React.FC<HomeGoodInteractDrawerProps> = ({
  goodId,
  snapshot,
  seat,
  locale,
  nowMs,
  onSetMoonLamp,
  onSendMugDrink,
  onClaimMugDrink,
  onShakeSnowGlobe,
  onHugPlush,
  onBakeCookies,
  onTakeCookie,
  onToggleFairyLights,
  onUpdateVinyl,
  onToggleCorkboardPin,
  onOpenCatchGame,
  onPlaceOrStore,
  onClose,
}) => {
  const def = PLACEABLE_GOODS[goodId];
  const partner: PlayerId = seat === 'cn' ? 'cl' : 'cn';
  const [busy, setBusy] = useState(false);

  // Moon lamp state
  const [moonNote, setMoonNote] = useState('');

  // Mug pair state
  const [selectedDrink, setSelectedDrink] = useState<MugDrinkId>('hot_cocoa');
  const [selectedDishId, setSelectedDishId] = useState<string | null>(null);
  const [claimStamp, setClaimStamp] = useState<StampId | null>('stamp_cheers');

  // Snow globe shake state
  const [isShaking, setIsShaking] = useState(false);

  // Cookie jar baking state
  const [pickedIngredients, setPickedIngredients] = useState<IngredientId[]>([]);
  const [orderWarning, setOrderWarning] = useState<MealOrder[] | null>(null);

  // Vinyl player local ambient audio (MUTED by default, disposed on unmount!)
  const audioRef = useRef<AmbientAudioEngine | null>(null);
  const [vinylMuted, setVinylMuted] = useState(true);
  const [vinylPlaying, setVinylPlaying] = useState(snapshot.goods.decor.vinylPlaying);
  const [windLevel, setWindLevel] = useState(snapshot.goods.decor.ambientWind ?? 0.35);
  const [rainLevel, setRainLevel] = useState(snapshot.goods.decor.ambientRain ?? 0.35);
  const [purrLevel, setPurrLevel] = useState(0.25);

  useEffect(() => {
    if (goodId !== 'card_s1_decor_vinyl') return;
    const engine = createAmbientAudioEngine();
    audioRef.current = engine;
    return () => {
      engine.stop();
      engine.dispose();
      audioRef.current = null;
    };
  }, [goodId]);

  useEffect(() => {
    if (goodId !== 'card_s1_decor_vinyl' || !audioRef.current) return;
    audioRef.current.setState({
      playing: vinylPlaying,
      muted: vinylMuted,
      wind: windLevel,
      rain: rainLevel,
      purr: purrLevel,
    });
  }, [goodId, vinylPlaying, vinylMuted, windLevel, rainLevel, purrLevel]);

  const availableFestiveDrinks = useMemo(
    () =>
      (snapshot.christmas?.dishes ?? []).filter(
        (d) => d.status === 'available' && (d.recipeId === 'x02' || d.recipeId === 'x05')
      ),
    [snapshot.christmas]
  );

  const ownedPostcards = useMemo(() => {
    return snapshot.series.cards
      .filter((c) => c.ownedAt !== null && SERIES_1_BY_ID[c.cardId]?.kind === 'postcard')
      .map((c) => c.cardId);
  }, [snapshot.series.cards]);

  const pinnedSet = useMemo(
    () => new Set(snapshot.goods.decor.corkboardPinnedCardIds ?? []),
    [snapshot.goods.decor.corkboardPinnedCardIds]
  );

  const reviewByCard = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of snapshot.series.reviews ?? []) {
      map.set(r.cardId, r.text);
    }
    return map;
  }, [snapshot.series.reviews]);

  const ingredientCounts = useMemo(() => {
    return ALL_INGREDIENT_IDS.filter((id) => (snapshot.inventory[id] ?? 0) > 0);
  }, [snapshot.inventory]);

  const renderMoonLamp = () => {
    const lamp = snapshot.goods.moonLamp;
    const hasPartnerNote = Boolean(lamp.note && lamp.noteAuthor && lamp.noteAuthor !== seat);
    const maxLen = V22_CONFIG.goods.moonNoteMaxGraphemes;
    const noteCount = countGraphemes(moonNote);
    return (
      <>
        <div className={`v22-stage ${lamp.isOn ? 'is-night' : ''}`}>
          {lamp.isOn && (
            <div
              className="v22-moon-halo"
              style={{ left: '50%', top: '50%', width: 190, height: 190, transform: 'translate(-50%, -50%)' }}
            />
          )}
          <img
            className="v22-stage-img"
            src={getV22AssetUrl(lamp.isOn ? 'home_moon_lamp_on' : 'home_moon_lamp')}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 12.5, fontWeight: 700, position: 'relative', zIndex: 2 }}>
            {lamp.isOn
              ? pickText({ 'zh-CN': '夜灯正亮着', 'es-CL': 'Encendida con luz tibia' }, locale)
              : pickText({ 'zh-CN': '夜灯已轻轻熄灭', 'es-CL': 'Apagada suavemente' }, locale)}
          </div>
        </div>

        {(lamp.note || lamp.reply) && (
          <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {lamp.note && (
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#8C5A3C' }}>
                  {pickText(
                    {
                      'zh-CN': `${lamp.noteAuthor ? pickText(PLAYERS[lamp.noteAuthor].shortLabel, locale) : 'TA'} 的晚安纸条`,
                      'es-CL': `Nota de buenas noches de ${lamp.noteAuthor ? pickText(PLAYERS[lamp.noteAuthor].shortLabel, locale) : 'tu pareja'}`,
                    },
                    locale
                  )}
                </div>
                <div style={{ fontSize: 13.5, marginTop: 2, wordBreak: 'break-word' }}>{lamp.note}</div>
                {lamp.noteAt && (
                  <div style={{ fontSize: 11, color: '#927764', marginTop: 2 }}>
                    {formatStampLine(lamp.noteAt, locale)}
                  </div>
                )}
              </div>
            )}
            {lamp.reply && (
              <div style={{ paddingTop: 6, borderTop: '1px dashed #E5D4BE' }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#4E783D' }}>
                  {pickText(
                    {
                      'zh-CN': `${lamp.replyAuthor ? pickText(PLAYERS[lamp.replyAuthor].shortLabel, locale) : 'TA'} 的早安回复`,
                      'es-CL': `Respuesta de buenos días de ${lamp.replyAuthor ? pickText(PLAYERS[lamp.replyAuthor].shortLabel, locale) : 'tu pareja'}`,
                    },
                    locale
                  )}
                </div>
                <div style={{ fontSize: 13.5, marginTop: 2 }}>{lamp.reply}</div>
              </div>
            )}
          </div>
        )}

        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="v22-counter-row">
            <strong>
              {hasPartnerNote && !lamp.reply
                ? pickText(
                    { 'zh-CN': '写一句早安或留晚安纸条', 'es-CL': 'Responde buenos días o deja una nota' },
                    locale
                  )
                : pickText({ 'zh-CN': '留一句晚安纸条', 'es-CL': 'Deja un buenas noches' }, locale)}
            </strong>
            <span>
              {noteCount}/{maxLen}
            </span>
          </div>
          <textarea
            className="story-textarea"
            rows={2}
            value={moonNote}
            onChange={(e) => setMoonNote(e.target.value)}
            placeholder={pickText(
              { 'zh-CN': '今晚先睡啦，醒来记得喝水…', 'es-CL': 'Me voy a dormir, que tengas bonito día…' },
              locale
            )}
          />
          <div className="v22-action-row">
            <button
              type="button"
              className="story-btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const ok = await onSetMoonLamp(true, moonNote.trim() || undefined, false);
                  if (ok) setMoonNote('');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {pickText({ 'zh-CN': '点亮并留晚安', 'es-CL': 'Encender y dejar nota' }, locale)}
            </button>
            <button
              type="button"
              className="story-btn moss"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const ok = await onSetMoonLamp(false, moonNote.trim() || undefined, true);
                  if (ok) setMoonNote('');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {pickText({ 'zh-CN': '回早安并关灯', 'es-CL': 'Responder buenos días y apagar' }, locale)}
            </button>
            <button
              type="button"
              className="story-btn soft"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onSetMoonLamp(!lamp.isOn);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {lamp.isOn
                ? pickText({ 'zh-CN': '只关灯', 'es-CL': 'Solo apagar' }, locale)
                : pickText({ 'zh-CN': '只开灯', 'es-CL': 'Solo encender' }, locale)}
            </button>
          </div>
        </div>
      </>
    );
  };

  const renderMugPair = () => {
    const mySlot = snapshot.goods.mugPair[seat];
    const partnerSlot = snapshot.goods.mugPair[partner];
    const shownState = mySlot?.visualState ?? partnerSlot?.visualState ?? null;
    const mugAsset: V22AssetId =
      shownState === 'cold'
        ? 'home_mug_pair_cold'
        : shownState === 'hot'
          ? 'home_mug_pair_hot'
          : 'home_mug_pair';

    return (
      <>
        <div className="v22-stage">
          <img className="v22-stage-img" src={getV22AssetUrl(mugAsset)} alt={pickText(def.name, locale)} />
        </div>

        <div className="v22-mug-pair-grid">
          {(['cn', 'cl'] as PlayerId[]).map((pid) => {
            const slot = snapshot.goods.mugPair[pid];
            const isMine = pid === seat;
            return (
              <div key={pid} className="v22-mug-slot-card">
                <strong>{pickText(PLAYERS[pid].shortLabel, locale)}</strong>
                {slot ? (
                  <>
                    <div>{pickText(MUG_DRINKS[slot.drinkId].name, locale)}</div>
                    <div style={{ fontSize: 11, color: '#8C5A3C' }}>
                      {slot.source === 'festive_dish'
                        ? pickText({ 'zh-CN': '节日特饮', 'es-CL': 'Edición navideña' }, locale)
                        : pickText({ 'zh-CN': '常备饮品', 'es-CL': 'Clásico' }, locale)}
                    </div>
                    {isMine && (
                      <span className="v22-badge placed">
                        {pickText({ 'zh-CN': '留给你的', 'es-CL': 'Para ti' }, locale)}
                      </span>
                    )}
                  </>
                ) : (
                  <div style={{ color: '#927764' }}>
                    {pickText({ 'zh-CN': '空杯子', 'es-CL': 'Tazón vacío' }, locale)}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {mySlot && (
          <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>
              {pickText(
                {
                  'zh-CN': `喝下 TA 留的「${pickText(MUG_DRINKS[mySlot.drinkId].name, locale)}」`,
                  'es-CL': `Toma tu «${pickText(MUG_DRINKS[mySlot.drinkId].name, locale)}»`,
                },
                locale
              )}
            </div>
            <StampPicker locale={locale} selected={claimStamp} onSelect={setClaimStamp} />
            <button
              type="button"
              className="story-btn moss"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onClaimMugDrink(claimStamp);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {pickText({ 'zh-CN': '端起来喝并回盖章', 'es-CL': 'Tomar y dejar timbre' }, locale)}
            </button>
          </div>
        )}

        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
            {pickText(
              {
                'zh-CN': `给 ${pickText(PLAYERS[partner].shortLabel, locale)} 泡一杯`,
                'es-CL': `Prepárale algo a ${pickText(PLAYERS[partner].shortLabel, locale)}`,
              },
              locale
            )}
          </div>
          {partnerSlot ? (
            <div style={{ fontSize: 12.5, color: '#8C5A3C' }}>
              {pickText(
                {
                  'zh-CN': 'TA 的杯子里已经有一杯还没喝完哦，等喝完再倒新的吧。',
                  'es-CL': 'Su tazón ya tiene una bebida esperando.',
                },
                locale
              )}
            </div>
          ) : (
            <>
              <div style={{ fontSize: 12, color: '#6F5442' }}>
                {pickText({ 'zh-CN': '5 款常备饮品（免费无限泡）', 'es-CL': '5 bebidas clásicas gratis' }, locale)}
              </div>
              <div className="v22-drink-grid">
                {MUG_DRINK_LIST.map((d) => {
                  const selected = selectedDishId === null && selectedDrink === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`v22-drink-chip ${selected ? 'selected' : ''}`}
                      onClick={() => {
                        setSelectedDishId(null);
                        setSelectedDrink(d.id);
                      }}
                    >
                      <img
                        src={getV22AssetUrl(d.visualState === 'cold' ? 'home_mug_pair_cold' : 'home_mug_pair_hot')}
                        alt=""
                      />
                      <span>{pickText(d.name, locale)}</span>
                    </button>
                  );
                })}
              </div>

              {availableFestiveDrinks.length > 0 && (
                <>
                  <div style={{ fontSize: 12, color: '#6F5442', marginTop: 4 }}>
                    {pickText(
                      { 'zh-CN': '已做好的节日饮品（X02 / X05）', 'es-CL': 'Bebidas navideñas listas (X02 / X05)' },
                      locale
                    )}
                  </div>
                  <div className="v22-drink-grid">
                    {availableFestiveDrinks.map((dish) => {
                      const rDef = FESTIVE_RECIPES[dish.recipeId];
                      const targetDrink = rDef.canServeInMug ?? 'hot_cocoa';
                      const selected = selectedDishId === dish.id;
                      return (
                        <button
                          key={dish.id}
                          type="button"
                          className={`v22-drink-chip ${selected ? 'selected' : ''}`}
                          onClick={() => {
                            setSelectedDishId(dish.id);
                            setSelectedDrink(targetDrink);
                          }}
                        >
                          <img src={getV22AssetUrl(rDef.assetId as V22AssetId)} alt="" />
                          <span>{pickText(rDef.name, locale)}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <button
                type="button"
                className="story-btn primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const ok = await onSendMugDrink(selectedDrink, selectedDishId ?? undefined);
                    if (ok) setSelectedDishId(null);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {pickText({ 'zh-CN': '倒好端给 TA', 'es-CL': 'Servir en su tazón' }, locale)}
              </button>
            </>
          )}
        </div>
      </>
    );
  };

  const renderSnowGlobe = () => {
    const globe = snapshot.goods.snowGlobe;
    const isSnowing = isShaking || (globe.lastShakenAt !== null && nowMs - globe.lastShakenAt < 60_000);
    return (
      <>
        <div className="v22-stage">
          <img
            className={`v22-stage-img ${isShaking ? 'is-shaking' : ''}`}
            src={getV22AssetUrl(isSnowing ? 'home_andes_globe_snow' : 'home_andes_globe')}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 12.5, color: '#6F5442' }}>
            {pickText(
              {
                'zh-CN': `已经轻轻摇过 ${globe.shakeCount} 次`,
                'es-CL': `Sacudida ${globe.shakeCount} veces`,
              },
              locale
            )}
          </div>
        </div>
        <div className="v22-action-row">
          <button
            type="button"
            className="story-btn soft"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setIsShaking(true);
              window.setTimeout(() => setIsShaking(false), 700);
              try {
                await onShakeSnowGlobe(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {pickText({ 'zh-CN': '本地摇一摇', 'es-CL': 'Sacudir aquí' }, locale)}
          </button>
          <button
            type="button"
            className="story-btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setIsShaking(true);
              window.setTimeout(() => setIsShaking(false), 700);
              try {
                await onShakeSnowGlobe(true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {pickText(
              {
                'zh-CN': seat === 'cn' ? '把小雪寄到圣地亚哥' : '把小雪寄到上海',
                'es-CL': seat === 'cn' ? 'Enviar nieve a Santiago' : 'Enviar nieve a Shanghái',
              },
              locale
            )}
          </button>
        </div>
      </>
    );
  };

  const renderPlush = () => {
    const plush = snapshot.goods.goldenPlush;
    const isAttractActive =
      plush.attractedPetId !== null && plush.attractedUntil !== null && plush.attractedUntil > nowMs;
    const attractedId = isAttractActive ? (plush.attractedPetId as PetId) : null;
    const isAttractedUnlocked =
      attractedId !== null && snapshot.pets[attractedId]?.unlockedAt !== null;

    return (
      <>
        <div className="v22-stage">
          <img
            className="v22-stage-img"
            src={getV22AssetUrl('home_golden_plush')}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 12.5, color: '#6F5442' }}>
            {pickText(
              {
                'zh-CN': `被抱抱了 ${plush.hugCount} 次`,
                'es-CL': `Abrazado ${plush.hugCount} veces`,
              },
              locale
            )}
          </div>
        </div>

        {attractedId && isAttractedUnlocked && (
          <div className="story-card highlight" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 64, height: 64, flexShrink: 0 }}>
              <PetRig petId={attractedId} pose="happy" />
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.45 }}>
              {pickText(
                {
                  'zh-CN': `${getPetDisplayName(attractedId, snapshot, locale)} 被软软的玩偶吸引过来陪你啦。`,
                  'es-CL': `${getPetDisplayName(attractedId, snapshot, locale)} se acercó a hacerte compañía junto al peluche.`,
                },
                locale
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          className="story-btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onHugPlush();
            } finally {
              setBusy(false);
            }
          }}
        >
          {pickText({ 'zh-CN': '抱一抱金毛玩偶', 'es-CL': 'Abrazar el peluche' }, locale)}
        </button>
      </>
    );
  };

  const toggleIngredient = (id: IngredientId) => {
    setOrderWarning(null);
    setPickedIngredients((prev) => {
      if (prev.length >= V22_CONFIG.goods.cookieBakeCost) {
        return [...prev.slice(1), id];
      }
      const nextCount = prev.filter((x) => x === id).length + 1;
      if (nextCount > (snapshot.inventory[id] ?? 0)) return prev;
      return [...prev, id];
    });
  };

  const removePickedAt = (idx: number) => {
    setOrderWarning(null);
    setPickedIngredients((prev) => prev.filter((_, i) => i !== idx));
  };

  const attemptBake = async (confirmImpact: boolean) => {
    if (pickedIngredients.length !== V22_CONFIG.goods.cookieBakeCost) return;
    if (!confirmImpact) {
      const affected = getOrdersAffectedByIngredients(snapshot, pickedIngredients);
      if (affected.length > 0) {
        setOrderWarning(affected);
        return;
      }
    }
    setBusy(true);
    try {
      const ok = await onBakeCookies(pickedIngredients, confirmImpact);
      if (ok) {
        setPickedIngredients([]);
        setOrderWarning(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const renderCookieJar = () => {
    const jar = snapshot.goods.cookieJar;
    const cap = V22_CONFIG.goods.cookieJarCap;
    const canBakeMore = jar.count + V22_CONFIG.goods.cookieBakeYield <= cap;
    return (
      <>
        <div className="v22-stage">
          <img
            className="v22-stage-img"
            src={getV22AssetUrl(jar.count > 0 ? 'home_cookie_jar' : 'home_cookie_jar_empty')}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>
            {jar.count} / {cap}{' '}
            {pickText({ 'zh-CN': '块曲奇（不会变质）', 'es-CL': 'galletas (no vencen)' }, locale)}
          </div>
          <div className="v22-action-row">
            <button
              type="button"
              className="story-btn moss"
              disabled={busy || jar.count <= 0}
              onClick={async () => {
                setBusy(true);
                try {
                  await onTakeCookie();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {pickText({ 'zh-CN': '拿 1 块曲奇吃', 'es-CL': 'Sacar 1 galleta' }, locale)}
            </button>
          </div>
        </div>

        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
            {pickText(
              { 'zh-CN': '用 2 份可收集食材烤 4 块曲奇', 'es-CL': 'Hornea 4 galletas con 2 ingredientes' },
              locale
            )}
          </div>
          <div style={{ fontSize: 12, color: '#6F5442' }}>
            {canBakeMore
              ? pickText(
                  {
                    'zh-CN': '仅消耗背包里的可收集食材（不使用常备基础面粉/鸡蛋）。',
                    'es-CL': 'Solo usa ingredientes recolectados (no despensa básica).',
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': '曲奇罐快装满啦（上限 12 块），先吃几块再烤吧。',
                    'es-CL': 'El frasco está casi lleno (máximo 12). ¡Disfruten algunas primero!',
                  },
                  locale
                )}
          </div>

          {pickedIngredients.length > 0 && (
            <div className="v22-slot-picker">
              {pickedIngredients.map((id, idx) => (
                <button
                  key={`${id}-${idx}`}
                  type="button"
                  className="v22-slot-chip current"
                  onClick={() => removePickedAt(idx)}
                >
                  {pickText(INGREDIENTS[id].name, locale)} ×
                </button>
              ))}
            </div>
          )}

          <div className="v22-ing-grid">
            {ingredientCounts.map((id) => {
              const have = snapshot.inventory[id] ?? 0;
              const pickedCount = pickedIngredients.filter((x) => x === id).length;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!canBakeMore || pickedCount >= have}
                  className={`v22-ing-chip ${pickedCount > 0 ? 'selected' : ''}`}
                  onClick={() => toggleIngredient(id)}
                >
                  <span>{pickText(INGREDIENTS[id].name, locale)}</span>
                  <span>{have}</span>
                </button>
              );
            })}
          </div>

          {ingredientCounts.length === 0 && (
            <div style={{ fontSize: 12, color: '#927764' }}>
              {pickText(
                { 'zh-CN': '背包暂时没有多余食材，先去玄关领清晨补给篮吧。', 'es-CL': 'No hay ingredientes en la mochila por ahora.' },
                locale
              )}
            </div>
          )}

          {orderWarning && orderWarning.length > 0 && (
            <div className="v22-order-warn">
              <div>
                {pickText(
                  {
                    'zh-CN': `提醒：当前进行中的点菜需要这些食材：${orderWarning
                      .map((o) => `${pickText(PLAYERS[o.orderedBy].shortLabel, locale)}「${pickText(RECIPES[o.recipeId].name, locale)}」`)
                      .join('、')}。确认仍要用于烤曲奇吗？`,
                    'es-CL': `Ojo: estos ingredientes los necesita un pedido activo (${orderWarning
                      .map((o) => pickText(RECIPES[o.recipeId].name, locale))
                      .join(', ')}). ¿Igual quieres hornear galletas?`,
                  },
                  locale
                )}
              </div>
              <div className="v22-action-row">
                <button
                  type="button"
                  className="story-btn primary"
                  disabled={busy}
                  onClick={() => void attemptBake(true)}
                >
                  {pickText({ 'zh-CN': '仍然烤曲奇', 'es-CL': 'Hornear igual' }, locale)}
                </button>
                <button
                  type="button"
                  className="story-btn soft"
                  onClick={() => setOrderWarning(null)}
                >
                  {pickText({ 'zh-CN': '留给点菜', 'es-CL': 'Guardar para el pedido' }, locale)}
                </button>
              </div>
            </div>
          )}

          {!orderWarning && (
            <button
              type="button"
              className="story-btn primary"
              disabled={busy || !canBakeMore || pickedIngredients.length !== V22_CONFIG.goods.cookieBakeCost}
              onClick={() => void attemptBake(false)}
            >
              {pickText({ 'zh-CN': '开烤箱（+4 块曲奇）', 'es-CL': 'Hornear (+4 galletas)' }, locale)}
            </button>
          )}
        </div>
      </>
    );
  };

  const renderHandheld = () => {
    const pendingCount = (snapshot.catchGame?.challenges ?? []).filter(
      (c) => c.targetSeat === seat && c.response === null
    ).length;
    return (
      <>
        <div className="v22-stage">
          <img
            className="v22-stage-img"
            src={getV22AssetUrl(
              pendingCount > 0 || snapshot.christmas?.cartridgeUnlocked
                ? 'home_handheld_on'
                : 'home_handheld'
            )}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 12.5, color: '#6F5442', textAlign: 'center' }}>
            {pendingCount > 0
              ? pickText(
                  {
                    'zh-CN': `你有 ${pendingCount} 条待回应的同种子挑战！`,
                    'es-CL': `¡Tienes ${pendingCount} desafíos pendientes!`,
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': '打开玩《圣诞接礼物》，也可以把同种子关卡寄给 TA。',
                    'es-CL': 'Abre Atrapa los regalos y deja desafíos con la misma semilla.',
                  },
                  locale
                )}
          </div>
        </div>
        <button type="button" className="story-btn moss" onClick={onOpenCatchGame}>
          {pickText({ 'zh-CN': '启动《圣诞接礼物》', 'es-CL': 'Abrir Atrapa los regalos' }, locale)}
        </button>
      </>
    );
  };

  const renderFairyLights = () => {
    const isOn = snapshot.goods.decor.fairyLightsOn;
    return (
      <>
        <div className={`v22-stage ${isOn ? 'is-night' : ''}`}>
          {isOn && (
            <div
              className="v22-lights-glow"
              style={{ inset: '10px 18px', borderRadius: 20 }}
            />
          )}
          <img
            className="v22-stage-img"
            src={getV22AssetUrl('decor_lights_room')}
            alt={pickText(def.name, locale)}
            style={{ width: 220, height: 96 }}
          />
        </div>
        <button
          type="button"
          className={`story-btn ${isOn ? 'soft' : 'primary'}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onToggleFairyLights(!isOn);
            } finally {
              setBusy(false);
            }
          }}
        >
          {isOn
            ? pickText({ 'zh-CN': '关掉星星灯串', 'es-CL': 'Apagar las luces' }, locale)
            : pickText({ 'zh-CN': '点亮星星灯串', 'es-CL': 'Encender las luces' }, locale)}
        </button>
      </>
    );
  };

  const commitVinyl = async (
    nextPlaying: boolean,
    nextWind: number,
    nextRain: number,
    nextPurr: number
  ) => {
    setVinylPlaying(nextPlaying);
    setWindLevel(nextWind);
    setRainLevel(nextRain);
    setPurrLevel(nextPurr);
    await onUpdateVinyl(nextPlaying, nextWind, nextRain, nextPurr);
  };

  const renderVinyl = () => {
    return (
      <>
        <div className="v22-stage">
          <img
            className={`v22-stage-img ${vinylPlaying ? 'v22-vinyl-spin' : ''}`}
            src={getV22AssetUrl('decor_vinyl_room')}
            alt={pickText(def.name, locale)}
          />
          <div style={{ fontSize: 12, color: '#6F5442' }}>
            {vinylMuted
              ? pickText(
                  { 'zh-CN': '当前默认静音（纯本地白噪音合成，不联网）', 'es-CL': 'Silenciado por defecto (audio local)' },
                  locale
                )
              : pickText(
                  { 'zh-CN': '正在轻声播放白噪音（切后台会自动暂停）', 'es-CL': 'Sonido ambiental activo' },
                  locale
                )}
          </div>
        </div>

        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="v22-action-row">
            <button
              type="button"
              className={`story-btn ${vinylPlaying ? 'moss' : 'primary'}`}
              onClick={() => void commitVinyl(!vinylPlaying, windLevel, rainLevel, purrLevel)}
            >
              {vinylPlaying
                ? pickText({ 'zh-CN': '暂停转盘', 'es-CL': 'Pausar vinilo' }, locale)
                : pickText({ 'zh-CN': '转动黑胶', 'es-CL': 'Girar vinilo' }, locale)}
            </button>
            <button
              type="button"
              className={`story-btn ${vinylMuted ? 'soft' : 'primary'}`}
              onClick={() => {
                const nextMuted = !vinylMuted;
                setVinylMuted(nextMuted);
                if (!nextMuted && !vinylPlaying) {
                  void commitVinyl(true, windLevel, rainLevel, purrLevel);
                }
              }}
            >
              {vinylMuted
                ? pickText({ 'zh-CN': '打开声音', 'es-CL': 'Activar sonido' }, locale)
                : pickText({ 'zh-CN': '静音', 'es-CL': 'Silenciar' }, locale)}
            </button>
          </div>

          <div className="v22-slider-row">
            <label htmlFor="v22-wind">
              {pickText({ 'zh-CN': '微风声', 'es-CL': 'Brisa' }, locale)}
            </label>
            <input
              id="v22-wind"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={windLevel}
              onChange={(e) => void commitVinyl(vinylPlaying, Number(e.target.value), rainLevel, purrLevel)}
            />
            <span>{Math.round(windLevel * 100)}%</span>
          </div>
          <div className="v22-slider-row">
            <label htmlFor="v22-rain">
              {pickText({ 'zh-CN': '细雨声', 'es-CL': 'Lluvia' }, locale)}
            </label>
            <input
              id="v22-rain"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={rainLevel}
              onChange={(e) => void commitVinyl(vinylPlaying, windLevel, Number(e.target.value), purrLevel)}
            />
            <span>{Math.round(rainLevel * 100)}%</span>
          </div>
          <div className="v22-slider-row">
            <label htmlFor="v22-purr">
              {pickText({ 'zh-CN': '呼噜声', 'es-CL': 'Ronroneo' }, locale)}
            </label>
            <input
              id="v22-purr"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={purrLevel}
              onChange={(e) => void commitVinyl(vinylPlaying, windLevel, rainLevel, Number(e.target.value))}
            />
            <span>{Math.round(purrLevel * 100)}%</span>
          </div>
        </div>
      </>
    );
  };

  const renderCorkboard = () => {
    return (
      <>
        <div className="v22-stage">
          <img
            className="v22-stage-img"
            src={getV22AssetUrl('decor_board_room')}
            alt={pickText(def.name, locale)}
            style={{ width: 168, height: 126 }}
          />
        </div>
        {ownedPostcards.length === 0 ? (
          <div className="story-card" style={{ fontSize: 13, color: '#6F5442' }}>
            {pickText(
              {
                'zh-CN': '还没有收集到明信片，等拆到明信片卡后就能钉在软木板上啦。',
                'es-CL': 'Aún no tienes postales para fijar en el corcho.',
              },
              locale
            )}
          </div>
        ) : (
          <div className="v22-postcard-grid">
            {ownedPostcards.map((cid) => {
              const cardDef = SERIES_1_BY_ID[cid];
              const isPinned = pinnedSet.has(cid);
              const review = reviewByCard.get(cid);
              return (
                <div key={cid} className={`v22-postcard-item ${isPinned ? 'pinned' : ''}`}>
                  <img src={getAssetUrl(cardDef.assetId)} alt={pickText(cardDef.name, locale)} />
                  <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                    {pickText(cardDef.name, locale)}
                  </div>
                  {review && (
                    <div style={{ fontSize: 11.5, color: '#6F5442', lineHeight: 1.35 }}>
                      “{review}”
                    </div>
                  )}
                  <button
                    type="button"
                    className={`story-btn ${isPinned ? 'soft' : 'moss'}`}
                    style={{ padding: '6px 10px', fontSize: 12 }}
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onToggleCorkboardPin(cid);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {isPinned
                      ? pickText({ 'zh-CN': '取下', 'es-CL': 'Quitar' }, locale)
                      : pickText({ 'zh-CN': '钉上软木板', 'es-CL': 'Fijar en el corcho' }, locale)}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const renderTapestry = () => (
    <div className="v22-stage">
      <img
        className="v22-stage-img"
        src={getV22AssetUrl('decor_tapestry_room')}
        alt={pickText(def.name, locale)}
      />
      <div style={{ fontSize: 13, color: '#6F5442', textAlign: 'center', lineHeight: 1.5 }}>
        {pickText(def.description, locale)}
      </div>
    </div>
  );

  const body = (() => {
    switch (goodId) {
      case 'home_moon_lamp':
        return renderMoonLamp();
      case 'home_mug_pair':
        return renderMugPair();
      case 'home_andes_globe':
        return renderSnowGlobe();
      case 'home_golden_plush':
        return renderPlush();
      case 'home_cookie_jar':
        return renderCookieJar();
      case 'home_handheld':
        return renderHandheld();
      case 'card_s1_decor_fairy_lights':
        return renderFairyLights();
      case 'card_s1_decor_vinyl':
        return renderVinyl();
      case 'card_s1_decor_corkboard':
        return renderCorkboard();
      case 'card_s1_decor_andes_rug':
        return renderTapestry();
    }
  })();

  return (
    <StorybookDrawer
      title={pickText(def.name, locale)}
      subtitle={pickText(def.description, locale)}
      locale={locale}
      onClose={onClose}
    >
      {body}
      <div className="v22-action-row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
        <button type="button" className="story-btn soft" onClick={onPlaceOrStore}>
          {pickText({ 'zh-CN': '去仓库调整位置', 'es-CL': 'Ajustar ubicación en bodega' }, locale)}
        </button>
      </div>
    </StorybookDrawer>
  );
};
