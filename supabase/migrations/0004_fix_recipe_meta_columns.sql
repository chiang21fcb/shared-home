-- ============================================================================
-- 我们的小家 · Nuestro Hogar — Migration 0004: Fix _sh_recipe_meta & _sh_pet_keepsake_meta return columns
-- ============================================================================
-- Selects the exact 3 columns (t.rel, t.cat, t.ings) matching RETURNS TABLE(...)
-- instead of SELECT * (which included the filter column t.rid).
-- Also ensures _sh_pet_keepsake_meta explicitly projects (t.aid, t.slot, t.tt, t.st).

CREATE OR REPLACE FUNCTION public._sh_recipe_meta(p_recipe_id text)
RETURNS TABLE(is_relay boolean, category text, ingredients text[])
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT t.rel, t.cat, t.ings FROM (VALUES
    ('d01', false, 'daily',  ARRAY['ing_cn_shrimp']),
    ('d02', false, 'daily',  ARRAY['ing_cn_veggie','ing_cn_ribs']),
    ('d03', false, 'daily',  ARRAY['ing_cn_tofu','ing_cn_veggie']),
    ('d04', false, 'daily',  ARRAY['ing_cn_matcha','ing_cn_redbean']),
    ('d05', false, 'daily',  ARRAY['ing_cl_avocado']),
    ('d06', false, 'daily',  ARRAY['ing_cl_salmon','ing_cl_tomato']),
    ('d07', false, 'daily',  ARRAY['ing_cl_cheese','ing_cl_corn']),
    ('d08', false, 'daily',  ARRAY['ing_cl_avocado','ing_cl_tomato']),
    ('d09', false, 'fusion', ARRAY['ing_cn_matcha','ing_cl_salmon','ing_cl_avocado']),
    ('d10', false, 'fusion', ARRAY['ing_cn_shrimp','ing_cl_avocado']),
    ('d11', false, 'fusion', ARRAY['ing_cn_veggie','ing_cl_tomato']),
    ('d12', false, 'fusion', ARRAY['ing_cn_veggie','ing_cl_corn','ing_cl_cheese']),
    ('d13', false, 'fusion', ARRAY['ing_cl_salmon','ing_cl_tomato','ing_rare_mushroom']),
    ('d14', false, 'fusion', ARRAY['ing_cl_salmon','ing_rare_herb','ing_rare_honey']),
    ('d15', false, 'fusion', ARRAY['ing_cn_matcha','ing_cl_cheese']),
    ('d16', false, 'fusion', ARRAY['ing_cn_matcha','ing_cn_redbean','ing_cl_berry']),
    ('d17', true,  'relay',  ARRAY['ing_cn_ribs','ing_cl_corn','ing_cl_tomato']),
    ('d18', true,  'relay',  ARRAY['ing_cl_corn','ing_cl_cheese','ing_cn_ribs']),
    ('d19', true,  'relay',  ARRAY['ing_cn_shrimp','ing_cn_tofu','ing_cl_salmon','ing_rare_driedfish']),
    ('d20', true,  'relay',  ARRAY['ing_cn_matcha','ing_cl_berry','ing_rare_honey'])
  ) AS t(rid, rel, cat, ings)
  WHERE t.rid = p_recipe_id;
END;
$$;

CREATE OR REPLACE FUNCTION public._sh_pet_keepsake_meta(p_pet_id text)
RETURNS TABLE(asset_id text, shelf_slot integer, title jsonb, story jsonb)
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT t.aid, t.slot, t.tt, t.st FROM (VALUES
    ('c01','trinket_fish_cookie',4,  '{"zh-CN":"抹茶糖霜小鱼饼","es-CL":"Galletita de pez con matcha"}'::jsonb, '{"zh-CN":"暹罗猫在暖灯下替你藏好的酥脆抹茶小鱼干。","es-CL":"Guardada por el Gato Siamés junto a la lámpara tibia."}'::jsonb),
    ('c02','trinket_fish_cookie',5,  '{"zh-CN":"圆滚滚双倍鱼饼","es-CL":"Galletita doble de pescadito"}'::jsonb, '{"zh-CN":"大橘猫难得忍住没吃完，专程留了一块完整的小鱼饼。","es-CL":"El Gato Naranja resistió la tentación y te dejó una entera."}'::jsonb),
    ('c03','trinket_fish_cookie',6,  '{"zh-CN":"冰箱贴小鱼饼干","es-CL":"Galletita de pez del refri"}'::jsonb, '{"zh-CN":"奶牛猫巡逻冰箱后郑重颁发的「今日满仓勋章」。","es-CL":"Medalla oficial del Gato Vaquita tras vigilar el refrigerador."}'::jsonb),
    ('c04','trinket_marble',7,       '{"zh-CN":"暖阳折射玻璃珠","es-CL":"Canica de sol de ventana"}'::jsonb, '{"zh-CN":"三花猫在窗台晒太阳时滚过来的琥珀色小玻璃珠。","es-CL":"Una bolita tibia que la Gata Calicó encontró en el alféizar."}'::jsonb),
    ('c05','trinket_marble',8,       '{"zh-CN":"午夜星尘弹珠","es-CL":"Canica de estrellas nocturnas"}'::jsonb, '{"zh-CN":"黑猫在深夜守护留饭时悄悄放在餐桌旁的小宇宙。","es-CL":"Un pequeño universo que el Gato Negro dejó junto a tu cena."}'::jsonb),
    ('c06','trinket_fish_cookie',9,  '{"zh-CN":"慢炖锅黄油鱼饼","es-CL":"Galletita tibia de olla lenta"}'::jsonb, '{"zh-CN":"英短蓝猫伴着慢炖锅咕嘟声送来的温柔慢热回礼。","es-CL":"Un detalle lento y cariñoso del Gato Británico Azul."}'::jsonb),
    ('g01','trinket_pinecone',10,    '{"zh-CN":"玄关守门小松果","es-CL":"Piña guardiana de la entrada"}'::jsonb, '{"zh-CN":"大黄狗每天在门口等你们轮流推门回家时叼来的暖松果。","es-CL":"Traída con cariño por tu Perrito Dorado al esperarte en la puerta."}'::jsonb),
    ('g02','trinket_pinecone',11,    '{"zh-CN":"沙发底藏宝松果","es-CL":"Piña tesoro del sofá"}'::jsonb, '{"zh-CN":"德国腊肠犬摇着小短腿从沙发边捧出的秘密松果。","es-CL":"El tesoro escondido que el Perro Salchicha compartió contigo."}'::jsonb),
    ('g03','trinket_pinecone',12,    '{"zh-CN":"秋日烤栗香松果","es-CL":"Piña aromática de cocina"}'::jsonb, '{"zh-CN":"赤柴犬认证「跨半球大厨」后颁发的诚意小松果。","es-CL":"Un premio solemne del Shiba Inu por tantas comidas ricas."}'::jsonb),
    ('g04','trinket_marble',13,      '{"zh-CN":"霞光双色玻璃珠","es-CL":"Canica de atardecer compartido"}'::jsonb, '{"zh-CN":"柯基在沪圣霞光交汇时刻滚到你脚边的橘紫小弹珠。","es-CL":"Rodó hasta tus pies durante el encuentro del atardecer."}'::jsonb),
    ('g05','trinket_marble',14,      '{"zh-CN":"雪白云朵小地球","es-CL":"Bolita nube de Samoyedo"}'::jsonb, '{"zh-CN":"萨摩耶在暖锅旁笑眯眯送出的清澈地球小弹珠。","es-CL":"Una bolita luminosa regalada con la sonrisa del Samoyedo."}'::jsonb),
    ('g06','trinket_pinecone',15,    '{"zh-CN":"小管家巡逻松果","es-CL":"Piña de guardián del hogar"}'::jsonb, '{"zh-CN":"边境牧羊犬在见证互救与接力后亲手交托的信赖信物。","es-CL":"Símbolo de confianza del Border Collie tras cuidar juntos la casa."}'::jsonb)
  ) AS t(pid, aid, slot, tt, st)
  WHERE t.pid = p_pet_id;
END;
$$;
