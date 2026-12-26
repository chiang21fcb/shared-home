import React, { useMemo, useState } from 'react';
import { StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { PLAYERS } from '@/data/config';
import { getV22AssetUrl, type V22AssetId } from '@/data/v22/assets';
import { PLACEABLE_GOODS, ROOM_SLOTS } from '@/data/v22/goods';
import { SERIES_1_BY_ID } from '@/data/v2Series';
import { formatStampLine } from '@/game/v2/format';
import { getCardState } from '@/game/v2/seriesState';
import {
  findSlotHoldingGood,
  getOwnedPlaceableGoods,
} from '@/game/v22/goodsEngine';
import { pickText } from '@/i18n';
import '@/styles/v22Goods.css';
import type {
  Locale,
  PlaceableGoodId,
  PlayerId,
  RoomSlotId,
  RoomSnapshot,
} from '@/types/game';

export interface GoodsWarehouseDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  initialFilter?: 'all' | 'placed' | 'stored';
  onPlaceGood: (goodId: PlaceableGoodId, slotId: RoomSlotId) => Promise<boolean>;
  onStoreGood: (slotId: RoomSlotId) => Promise<boolean>;
  onInteractGood: (goodId: PlaceableGoodId) => void;
  onOpenCatchGame: () => void;
  onExportSnapshotCopy?: () => void;
  onImportSnapshotCopy?: (raw: string) => Promise<void>;
  onClose: () => void;
}

type FilterMode = 'all' | 'placed' | 'stored';

export const GoodsWarehouseDrawer: React.FC<GoodsWarehouseDrawerProps> = ({
  snapshot,
  seat,
  locale,
  initialFilter = 'all',
  onPlaceGood,
  onStoreGood,
  onInteractGood,
  onOpenCatchGame,
  onExportSnapshotCopy,
  onImportSnapshotCopy,
  onClose,
}) => {
  const [filter, setFilter] = useState<FilterMode>(initialFilter);
  const [pendingSwap, setPendingSwap] = useState<{
    goodId: PlaceableGoodId;
    slotId: RoomSlotId;
    replacedGoodId: PlaceableGoodId;
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  void seat;

  const ownedGoods = useMemo(() => getOwnedPlaceableGoods(snapshot), [snapshot]);

  const placedCount = useMemo(
    () => ownedGoods.filter((gid) => Boolean(findSlotHoldingGood(snapshot, gid))).length,
    [ownedGoods, snapshot]
  );
  const storedCount = ownedGoods.length - placedCount;

  const filteredGoods = useMemo(() => {
    return ownedGoods.filter((gid) => {
      const placed = Boolean(findSlotHoldingGood(snapshot, gid));
      if (filter === 'placed') return placed;
      if (filter === 'stored') return !placed;
      return true;
    });
  }, [ownedGoods, snapshot, filter]);

  const requestPlace = async (goodId: PlaceableGoodId, slotId: RoomSlotId) => {
    const targetSlot = snapshot.goods.slots[slotId];
    if (!targetSlot) return;
    if (targetSlot.goodId && targetSlot.goodId !== goodId) {
      setPendingSwap({ goodId, slotId, replacedGoodId: targetSlot.goodId });
      return;
    }
    setBusyKey(`${goodId}:${slotId}`);
    try {
      await onPlaceGood(goodId, slotId);
      setPendingSwap(null);
    } finally {
      setBusyKey(null);
    }
  };

  const confirmSwap = async () => {
    if (!pendingSwap) return;
    setBusyKey(`${pendingSwap.goodId}:${pendingSwap.slotId}`);
    try {
      await onPlaceGood(pendingSwap.goodId, pendingSwap.slotId);
      setPendingSwap(null);
    } finally {
      setBusyKey(null);
    }
  };

  const handleStore = async (slotId: RoomSlotId) => {
    setBusyKey(`store:${slotId}`);
    try {
      await onStoreGood(slotId);
      setPendingSwap(null);
    } finally {
      setBusyKey(null);
    }
  };

  const handleImportSubmit = async () => {
    if (!onImportSnapshotCopy || !importText.trim()) return;
    setImportBusy(true);
    try {
      await onImportSnapshotCopy(importText.trim());
      setImportText('');
      setImportOpen(false);
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <StorybookDrawer
      title={pickText({ 'zh-CN': '居家好物仓库', 'es-CL': 'Bodega de cositas' }, locale)}
      subtitle={pickText(
        {
          'zh-CN': `已拥有 ${ownedGoods.length} 件 · 摆放中 ${placedCount} · 收纳中 ${storedCount}`,
          'es-CL': `${ownedGoods.length} en casa · ${placedCount} puestas · ${storedCount} guardadas`,
        },
        locale
      )}
      locale={locale}
      onClose={onClose}
    >
      {/* Slot filter */}
      <div className="v22-filter-row" role="tablist">
        {(
          [
            { id: 'all', label: { 'zh-CN': `全部 (${ownedGoods.length})`, 'es-CL': `Todo (${ownedGoods.length})` } },
            { id: 'placed', label: { 'zh-CN': `摆放中 (${placedCount})`, 'es-CL': `Puestas (${placedCount})` } },
            { id: 'stored', label: { 'zh-CN': `收纳中 (${storedCount})`, 'es-CL': `Guardadas (${storedCount})` } },
          ] as Array<{ id: FilterMode; label: { 'zh-CN': string; 'es-CL': string } }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={`v22-filter-chip ${filter === tab.id ? 'active' : ''}`}
            onClick={() => setFilter(tab.id)}
          >
            {pickText(tab.label, locale)}
          </button>
        ))}
      </div>

      {/* Permanent Christmas catch-game cartridge (stays playable even without home_handheld) */}
      {snapshot.christmas?.cartridgeUnlocked && filter !== 'stored' && (
        <div className="v22-good-card is-cartridge">
          <div className="v22-good-head">
            <div className="v22-good-thumb">
              <img
                src={getV22AssetUrl('catch_cartridge')}
                alt={pickText(
                  { 'zh-CN': '圣诞接礼物卡带', 'es-CL': 'Cartucho de Navidad' },
                  locale
                )}
              />
            </div>
            <div style={{ flex: 1 }}>
              <div className="v22-good-title-row">
                <span className="v22-good-name">
                  {pickText(
                    { 'zh-CN': '圣诞接礼物 · 永久卡带', 'es-CL': 'Atrapa los regalos · Cartucho' },
                    locale
                  )}
                </span>
                <span className="v22-badge placed">
                  {pickText({ 'zh-CN': '永久解锁', 'es-CL': 'Desbloqueado' }, locale)}
                </span>
              </div>
              <p className="v22-good-desc">
                {pickText(
                  {
                    'zh-CN': '活动开启后永久保留，即使没有抽到复古掌机也能随时开局、发送同种子挑战。',
                    'es-CL': 'Queda guardado para siempre, incluso sin la consola retro.',
                  },
                  locale
                )}
              </p>
            </div>
          </div>
          <div className="v22-action-row">
            <button type="button" className="story-btn moss" onClick={onOpenCatchGame}>
              {pickText({ 'zh-CN': '开始玩接礼物', 'es-CL': 'Jugar ahora' }, locale)}
            </button>
          </div>
        </div>
      )}

      {/* Owned home goods & expanded decor */}
      {filteredGoods.length === 0 ? (
        <div className="story-card" style={{ textAlign: 'center', fontSize: 13, color: '#6F5442' }}>
          {filter === 'placed'
            ? pickText(
                {
                  'zh-CN': '目前还没有摆出来的好物，去「全部」里挑一件摆进一楼吧。',
                  'es-CL': 'Todavía no hay objetos puestos en el primer piso.',
                },
                locale
              )
            : filter === 'stored'
              ? pickText(
                  {
                    'zh-CN': '所有好物都已经摆在屋里啦。',
                    'es-CL': 'Todas tus cositas ya están ubicadas en la casa.',
                  },
                  locale
                )
              : pickText(
                  {
                    'zh-CN': '还没有收到居家好物，先去信箱拆开欢迎卡包或集满印章兑换吧。',
                    'es-CL': 'Aún no tienes objetos del hogar. Abre tu sobre de bienvenida en el buzón.',
                  },
                  locale
                )}
        </div>
      ) : (
        <div className="v22-goods-list">
          {filteredGoods.map((goodId) => {
            const def = PLACEABLE_GOODS[goodId];
            const cardDef = SERIES_1_BY_ID[goodId];
            const cardState = getCardState(snapshot.series, goodId);
            const currentSlot = findSlotHoldingGood(snapshot, goodId);
            const isPlaced = Boolean(currentSlot);
            const isSwappingThis = pendingSwap?.goodId === goodId;

            return (
              <div
                key={goodId}
                className={`v22-good-card ${isPlaced ? 'is-placed' : ''}`}
                data-warehouse-good={goodId}
              >
                <div className="v22-good-head">
                  <div className="v22-good-thumb">
                    <img
                      src={getV22AssetUrl(def.roomAssetId as V22AssetId)}
                      alt={pickText(def.name, locale)}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="v22-good-title-row">
                      <span className="v22-good-name">{pickText(def.name, locale)}</span>
                      <span className={`v22-badge ${isPlaced ? 'placed' : ''}`}>
                        {isPlaced
                          ? pickText(
                              {
                                'zh-CN': `已摆放 · ${pickText(ROOM_SLOTS[currentSlot!.slotId].name, locale)}`,
                                'es-CL': `Puesto · ${pickText(ROOM_SLOTS[currentSlot!.slotId].name, locale)}`,
                              },
                              locale
                            )
                          : pickText({ 'zh-CN': '收纳中', 'es-CL': 'Guardado' }, locale)}
                      </span>
                      {cardDef?.rarity === 'sparkle' && (
                        <span className="v22-badge foil">
                          {pickText({ 'zh-CN': '闪卡', 'es-CL': 'Brillante' }, locale)}
                        </span>
                      )}
                    </div>
                    <p className="v22-good-desc">{pickText(def.description, locale)}</p>
                  </div>
                </div>

                {/* Provenance & dual-city timestamps */}
                <div className="v22-good-meta">
                  <span>
                    {cardState?.ownedAt
                      ? pickText(
                          {
                            'zh-CN': `获得：${
                              cardState.ownedBy
                                ? pickText(PLAYERS[cardState.ownedBy].shortLabel, locale)
                                : '—'
                            } · ${formatStampLine(cardState.ownedAt, locale)}`,
                            'es-CL': `Obtenido: ${
                              cardState.ownedBy
                                ? pickText(PLAYERS[cardState.ownedBy].shortLabel, locale)
                                : '—'
                            } · ${formatStampLine(cardState.ownedAt, locale)}`,
                          },
                          locale
                        )
                      : pickText({ 'zh-CN': '获得时间：—', 'es-CL': 'Obtenido: —' }, locale)}
                  </span>
                  {currentSlot?.placedAt && (
                    <span>
                      {pickText(
                        {
                          'zh-CN': `摆放：${
                            currentSlot.placedBy
                              ? pickText(PLAYERS[currentSlot.placedBy].shortLabel, locale)
                              : '—'
                          } · ${formatStampLine(currentSlot.placedAt, locale)}`,
                          'es-CL': `Ubicado: ${
                            currentSlot.placedBy
                              ? pickText(PLAYERS[currentSlot.placedBy].shortLabel, locale)
                              : '—'
                          } · ${formatStampLine(currentSlot.placedAt, locale)}`,
                        },
                        locale
                      )}
                    </span>
                  )}
                </div>

                {/* Compatible fixed slot chips */}
                <div className="v22-slot-picker">
                  {def.compatibleSlots.map((slotId) => {
                    const slotState = snapshot.goods.slots[slotId];
                    const isHere = slotState?.goodId === goodId;
                    const occupiedByOther =
                      slotState?.goodId && slotState.goodId !== goodId
                        ? PLACEABLE_GOODS[slotState.goodId]
                        : null;
                    return (
                      <button
                        key={slotId}
                        type="button"
                        disabled={isHere || busyKey !== null}
                        className={`v22-slot-chip ${isHere ? 'current' : occupiedByOther ? 'occupied' : ''}`}
                        onClick={() => void requestPlace(goodId, slotId)}
                      >
                        {pickText(ROOM_SLOTS[slotId].name, locale)}
                        {isHere
                          ? ' ✓'
                          : occupiedByOther
                            ? ` (${pickText(occupiedByOther.name, locale)})`
                            : ''}
                      </button>
                    );
                  })}
                </div>

                {/* Explicit swap confirmation when slot is occupied */}
                {isSwappingThis && pendingSwap && (
                  <div className="v22-swap-confirm">
                    <div>
                      {pickText(
                        {
                          'zh-CN': `「${pickText(
                            ROOM_SLOTS[pendingSwap.slotId].name,
                            locale
                          )}」目前放着「${pickText(
                            PLACEABLE_GOODS[pendingSwap.replacedGoodId].name,
                            locale
                          )}」。确认交换吗？被换下的好物会回到共享仓库。`,
                          'es-CL': `En «${pickText(
                            ROOM_SLOTS[pendingSwap.slotId].name,
                            locale
                          )}» ya está «${pickText(
                            PLACEABLE_GOODS[pendingSwap.replacedGoodId].name,
                            locale
                          )}». ¿Lo cambiamos? El anterior volverá a la bodega.`,
                        },
                        locale
                      )}
                    </div>
                    <div className="v22-action-row">
                      <button
                        type="button"
                        className="story-btn primary"
                        disabled={busyKey !== null}
                        onClick={() => void confirmSwap()}
                      >
                        {pickText({ 'zh-CN': '确认交换', 'es-CL': 'Confirmar cambio' }, locale)}
                      </button>
                      <button
                        type="button"
                        className="story-btn soft"
                        onClick={() => setPendingSwap(null)}
                      >
                        {pickText({ 'zh-CN': '取消', 'es-CL': 'Cancelar' }, locale)}
                      </button>
                    </div>
                  </div>
                )}

                {/* Primary one-tap actions */}
                <div className="v22-action-row">
                  <button
                    type="button"
                    className="story-btn primary"
                    onClick={() => onInteractGood(goodId)}
                  >
                    {pickText({ 'zh-CN': '互动看看', 'es-CL': 'Interactuar' }, locale)}
                  </button>
                  {isPlaced && currentSlot ? (
                    <button
                      type="button"
                      className="story-btn soft"
                      disabled={busyKey !== null}
                      onClick={() => void handleStore(currentSlot.slotId)}
                    >
                      {pickText({ 'zh-CN': '收回仓库', 'es-CL': 'Guardar' }, locale)}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="story-btn moss"
                      disabled={busyKey !== null}
                      onClick={() => void requestPlace(goodId, def.defaultSlotId)}
                    >
                      {pickText({ 'zh-CN': '摆回推荐位', 'es-CL': 'Colocar' }, locale)}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional local snapshot copy export / import (safe V2.1 -> V2.2 copy migration) */}
      {(onExportSnapshotCopy || onImportSnapshotCopy) && (
        <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontWeight: 700, fontSize: 13 }}>
            {pickText(
              { 'zh-CN': '本地存档副本', 'es-CL': 'Copia local de guardado' },
              locale
            )}
          </div>
          <div style={{ fontSize: 12, color: '#6F5442', lineHeight: 1.45 }}>
            {pickText(
              {
                'zh-CN': '导入只会生成或升级当前本地副本，不会覆盖旧环境数据。',
                'es-CL': 'Al importar solo se actualiza esta copia local sin tocar datos anteriores.',
              },
              locale
            )}
          </div>
          <div className="v22-action-row">
            {onExportSnapshotCopy && (
              <button type="button" className="story-btn soft" onClick={onExportSnapshotCopy}>
                {pickText({ 'zh-CN': '导出存档副本', 'es-CL': 'Exportar copia' }, locale)}
              </button>
            )}
            {onImportSnapshotCopy && (
              <button
                type="button"
                className="story-btn soft"
                onClick={() => setImportOpen((prev) => !prev)}
              >
                {pickText({ 'zh-CN': '导入 JSON 副本', 'es-CL': 'Importar copia JSON' }, locale)}
              </button>
            )}
          </div>
          {importOpen && onImportSnapshotCopy && (
            <>
              <textarea
                className="story-textarea"
                rows={4}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={pickText(
                  { 'zh-CN': '粘贴导出的存档 JSON…', 'es-CL': 'Pega aquí el JSON exportado…' },
                  locale
                )}
              />
              <button
                type="button"
                className="story-btn moss"
                disabled={importBusy || !importText.trim()}
                onClick={() => void handleImportSubmit()}
              >
                {pickText({ 'zh-CN': '确认导入副本', 'es-CL': 'Confirmar importación' }, locale)}
              </button>
            </>
          )}
        </div>
      )}
    </StorybookDrawer>
  );
};
