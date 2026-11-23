import { formatValue } from '../map/featureInfo';

const ADMIN_TYPES: Readonly<Record<string, string>> = {
  'admin/4': '直轄市／縣市',
  'admin/7': '鄉鎮市區',
  'admin/8': '鄉鎮市區',
  'admin/9': '村里',
};

/**
 * Translates a value through the feature-info labels, or null when no label exists
 * (formatValue echoes unknown values back unchanged).
 *
 * Args:
 *   value: OSM tag value, e.g. `restaurant`.
 *
 * Returns:
 *   Chinese label, or null.
 */
function known(value: string | undefined): string | null {
  if (!value) return null;
  const label = formatValue('type', value);
  return label && label !== value ? label : null;
}

/**
 * Short Chinese label for a search result's type, shown under its name.
 *
 * Args:
 *   type: Index type string, e.g. `poi/amenity/restaurant`, `road/primary`, `admin/7`.
 *
 * Returns:
 *   Label such as `餐廳`, `道路`, `鄉鎮市區`.
 */
export function placeTypeLabel(type: string): string {
  const admin = ADMIN_TYPES[type];
  if (admin) return admin;
  const [kind, a, b] = type.split('/');
  switch (kind) {
    case 'poi':
      if (a === 'public_transport' && b === 'platform') return '公車站';
      return known(b) ?? known(a) ?? '地點';
    case 'building':
      return '建物';
    case 'road':
      return '道路';
    case 'landuse':
      return known(b) ?? known(a) ?? '區域';
    case 'water':
      return known(a) ?? '水域';
    case 'waterway':
      return known(a) ?? '水道';
    default:
      return '地點';
  }
}
