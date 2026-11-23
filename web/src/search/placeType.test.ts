import { describe, expect, it } from 'vitest';
import { placeTypeLabel } from './placeType';

describe('placeTypeLabel', () => {
  it.each([
    ['admin/4', '直轄市／縣市'],
    ['admin/8', '鄉鎮市區'],
    ['admin/9', '村里'],
    ['poi/amenity/restaurant', '餐廳'],
    ['poi/railway/station', '車站'],
    ['poi/public_transport/platform', '公車站'],
    // 子類別沒有中文時退回大類
    ['poi/shop/bakery', '商店'],
    ['poi/unknown/thing', '地點'],
    ['building/retail', '建物'],
    ['road/primary', '道路'],
    ['landuse/leisure/park', '公園'],
    ['landuse/landuse/', '土地使用'],
    ['water/reservoir', '水庫'],
    ['waterway/river', '河流'],
    ['something/else', '地點'],
  ])('%s → %s', (type, label) => {
    expect(placeTypeLabel(type)).toBe(label);
  });
});
