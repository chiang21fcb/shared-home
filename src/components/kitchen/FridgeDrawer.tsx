import React, { useState } from 'react';
import { getAssetUrl } from '@/data/assets';
import { GAME_BALANCE, PLAYERS } from '@/data/config';
import {
  CL_BASKET_INGREDIENTS,
  CN_BASKET_INGREDIENTS,
  INGREDIENTS,
  PANTRY_STAPLES,
} from '@/data/ingredients';
import { RECIPE_LIST } from '@/data/recipes';
import { STAMPS } from '@/data/stamps';
import { StampPicker, StorybookDrawer } from '@/components/ui/StorybookDrawer';
import { OrdersPanel } from '@/components/together/TogetherPanels';
import { pickText, t } from '@/i18n';
import type { IngredientId, Locale, PlayerId, RecipeId, RoomSnapshot, StampId } from '@/types/game';

interface FridgeDrawerProps {
  snapshot: RoomSnapshot;
  seat: PlayerId;
  locale: Locale;
  nowMs: number;
  v2Enabled: boolean;
  onPostSticky: (content: string, stampId: StampId | null) => Promise<boolean>;
  onReplyRescueStamp: (stampId: StampId) => Promise<void>;
  onPlaceOrder: (recipeId: RecipeId) => Promise<boolean>;
  onWithdrawOrder: () => Promise<boolean>;
  onClose: () => void;
}

const RARE_IDS: IngredientId[] = [
  'ing_sp_herb',
  'ing_sp_driedfish',
  'ing_sp_mushroom',
  'ing_sp_honey',
];

export const FridgeDrawer: React.FC<FridgeDrawerProps> = ({
  snapshot,
  seat,
  locale,
  nowMs,
  v2Enabled,
  onPostSticky,
  onReplyRescueStamp,
  onPlaceOrder,
  onWithdrawOrder,
  onClose,
}) => {
  const [tab, setTab] = useState<'ingredients' | 'notes' | 'orders'>('ingredients');
  const [selectedIng, setSelectedIng] = useState<IngredientId | null>(null);
  const [noteText, setNoteText] = useState('');
  const [pickedStamp, setPickedStamp] = useState<StampId | null>(null);
  const [pickingRescueReply, setPickingRescueReply] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fridgeNotes = [...snapshot.notes]
    .filter((n) => n.type === 'fridge')
    .reverse()
    .slice(0, 14);

  const renderShelf = (title: string, ids: IngredientId[]) => (
    <div className="story-card">
      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 10 }}>{title}</div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
          gap: 8,
        }}
      >
        {ids.map((id) => {
          const def = INGREDIENTS[id];
          const qty = snapshot.inventory[id] ?? 0;
          const isSel = selectedIng === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelectedIng(isSel ? null : id)}
              style={{
                border: isSel ? '1.8px solid #4A3528' : '1.2px solid #DECAB1',
                background: qty > 0 ? '#FFFDF8' : '#F4ECE0',
                borderRadius: 14,
                padding: '8px 6px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                opacity: qty > 0 ? 1 : 0.72,
                textAlign: 'center',
              }}
            >
              <img
                src={getAssetUrl(id)}
                alt={pickText(def.name, locale)}
                style={{ width: 46, height: 46, objectFit: 'contain' }}
              />
              <span style={{ fontSize: 11.5, fontWeight: 600, lineHeight: 1.25 }}>
                {pickText(def.name, locale)}
              </span>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: qty > 0 ? '#6E9C59' : '#927764',
                  background: qty > 0 ? '#EDF5E8' : '#EAE0D2',
                  borderRadius: 999,
                  padding: '1px 8px',
                }}
              >
                × {qty}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const handleSubmitNote = async () => {
    const ok = await onPostSticky(noteText, pickedStamp);
    if (!ok) {
      setErrorMsg(t(locale, 'error.emptyNote'));
      return;
    }
    setErrorMsg('');
    setNoteText('');
    setPickedStamp(null);
  };

  return (
    <StorybookDrawer
      title={t(locale, 'fridge.title')}
      subtitle={t(locale, 'fridge.subtitle')}
      locale={locale}
      onClose={onClose}
    >
      <div className="story-tabs">
        <button
          type="button"
          className={`story-tab ${tab === 'ingredients' ? 'active' : ''}`}
          onClick={() => setTab('ingredients')}
        >
          {t(locale, 'fridge.ingredientsTab')}
        </button>
        <button
          type="button"
          className={`story-tab ${tab === 'notes' ? 'active' : ''}`}
          onClick={() => setTab('notes')}
        >
          {t(locale, 'fridge.notesTab')} ({fridgeNotes.length + (snapshot.care.rescueNote.active ? 1 : 0)})
        </button>
        {v2Enabled && (
          <button
            type="button"
            className={`story-tab ${tab === 'orders' ? 'active' : ''}`}
            onClick={() => setTab('orders')}
          >
            {t(locale, 'fridge.ordersTab')}
          </button>
        )}
      </div>

      {tab === 'orders' && v2Enabled ? (
        <OrdersPanel
          snapshot={snapshot}
          seat={seat}
          locale={locale}
          nowMs={nowMs}
          onPlaceOrder={onPlaceOrder}
          onWithdrawOrder={onWithdrawOrder}
        />
      ) : tab === 'ingredients' ? (
        <>
          {selectedIng && (
            <div className="story-card highlight" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <img
                src={getAssetUrl(selectedIng)}
                alt={selectedIng}
                style={{ width: 54, height: 54, objectFit: 'contain', flexShrink: 0 }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {pickText(INGREDIENTS[selectedIng].name, locale)}（×{snapshot.inventory[selectedIng] ?? 0}）
                </div>
                <div style={{ fontSize: 12, color: '#6F5442', marginTop: 2 }}>
                  {pickText(INGREDIENTS[selectedIng].originHint, locale)}
                </div>
                <div style={{ fontSize: 12, color: '#8C5A3C', marginTop: 6 }}>
                  <strong>{t(locale, 'fridge.canCook')}：</strong>
                  {RECIPE_LIST.filter((r) => r.ingredients.includes(selectedIng))
                    .map((r) => `${r.code} ${pickText(r.name, locale)}`)
                    .join(' · ')}
                </div>
              </div>
            </div>
          )}

          {renderShelf(t(locale, 'fridge.cnGroup'), CN_BASKET_INGREDIENTS)}
          {renderShelf(t(locale, 'fridge.clGroup'), CL_BASKET_INGREDIENTS)}
          {renderShelf(t(locale, 'fridge.rareGroup'), RARE_IDS)}

          <div className="story-card">
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>
              {t(locale, 'fridge.pantryTitle')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {PANTRY_STAPLES.map((p) => (
                <span
                  key={p.id}
                  style={{
                    background: '#FFFDF8',
                    border: '1px solid #DECAB1',
                    borderRadius: 999,
                    padding: '4px 10px',
                    fontSize: 12,
                  }}
                >
                  {pickText(p.name, locale)} ∞
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Teammate Rescue Note on Fridge! */}
          {snapshot.care.rescueNote.active && (
            <div className="story-card highlight" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <img
                  src={getAssetUrl('obj_fridge_rescue_note')}
                  alt="Rescue note"
                  style={{ width: 62, height: 62, objectFit: 'contain', flexShrink: 0 }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 800, fontSize: 14.5 }}>
                    {t(locale, 'fridge.rescueTitle')}
                  </div>
                  <div style={{ fontSize: 12.5, color: '#6F5442', marginTop: 3 }}>
                    {t(locale, 'fridge.rescueSub', {
                      actor: snapshot.care.rescueNote.rescuedBy
                        ? pickText(PLAYERS[snapshot.care.rescueNote.rescuedBy].shortLabel, locale)
                        : '',
                    })}
                  </div>
                </div>
              </div>
              {snapshot.care.rescueNote.replyStampId ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#6E9C59', fontWeight: 700 }}>
                  <img
                    src={getAssetUrl(snapshot.care.rescueNote.replyStampId)}
                    alt=""
                    style={{ width: 32, height: 32, objectFit: 'contain' }}
                  />
                  {t(locale, 'fridge.repliedStamp')}：{pickText(STAMPS[snapshot.care.rescueNote.replyStampId].name, locale)}
                </div>
              ) : (
                snapshot.care.rescueNote.rescuedBy !== seat && (
                  <>
                    <button
                      type="button"
                      className="story-btn primary"
                      onClick={() => setPickingRescueReply((v) => !v)}
                    >
                      {t(locale, 'fridge.replyStampBtn')}
                    </button>
                    {pickingRescueReply && (
                      <StampPicker
                        locale={locale}
                        selected={null}
                        onSelect={(st) => {
                          if (st) {
                            void onReplyRescueStamp(st);
                            setPickingRescueReply(false);
                          }
                        }}
                      />
                    )}
                  </>
                )
              )}
            </div>
          )}

          {/* Post a new fridge sticky note or zero-typing stamp */}
          <div className="story-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{t(locale, 'fridge.writeSticky')}</div>
            <textarea
              className="story-textarea"
              rows={2}
              maxLength={GAME_BALANCE.noteMaxLength}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={t(locale, 'fridge.stickyPlaceholder')}
            />
            <div style={{ fontSize: 12, color: '#6F5442' }}>
              {t(locale, 'fridge.pickStamp')}（{Array.from(noteText).length}/{GAME_BALANCE.noteMaxLength}）
            </div>
            <StampPicker locale={locale} selected={pickedStamp} onSelect={setPickedStamp} />
            {errorMsg && <div style={{ fontSize: 12.5, color: '#B54A32' }}>{errorMsg}</div>}
            <button type="button" className="story-btn primary" onClick={handleSubmitNote}>
              {t(locale, 'fridge.postSticky')}
            </button>
          </div>

          {/* Existing Fridge Notes */}
          {fridgeNotes.length === 0 ? (
            <div className="story-card" style={{ textAlign: 'center', color: '#6F5442', fontSize: 13 }}>
              {t(locale, 'fridge.noNotes')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {fridgeNotes.map((n) => (
                <div
                  key={n.id}
                  className="story-card"
                  style={{
                    background: n.author === 'cn' ? '#FFF8E3' : '#FFF1E8',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  {n.stampId && (
                    <img
                      src={getAssetUrl(n.stampId)}
                      alt={n.stampId}
                      style={{ width: 44, height: 44, objectFit: 'contain', flexShrink: 0 }}
                    />
                  )}
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 11.5, color: '#8C5A3C', fontWeight: 700 }}>
                      {pickText(PLAYERS[n.author].shortLabel, locale)} ·{' '}
                      {new Date(n.createdAt).toLocaleString(locale, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                    {n.content ? (
                      <div style={{ fontSize: 13.5, marginTop: 3, wordBreak: 'break-word' }}>{n.content}</div>
                    ) : n.stampId ? (
                      <div style={{ fontSize: 13, marginTop: 3, color: '#6F5442' }}>
                        {pickText(STAMPS[n.stampId].meaning, locale)}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </StorybookDrawer>
  );
};
