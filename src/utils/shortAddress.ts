// The part of an activity's start address (location_country, from the sync's
// geocoder) that the page reads: its cities, its province or state, and its
// country, the last part. The rest (a shop, a street, a neighbourhood, a
// postcode) is left out of the page's data at the build (vite.config.ts),
// where it was a quarter of it; the list's search loads it when it is first
// used (searchAddress).
//   星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 310002, 中国
//   → 杭州市, 浙江省, 中国
// What the page reads from it: locationForActivity in
// utils.ts (a city or region in 市, 自治州, 特别行政区, 盟 or 地区, a
// province in 省 or 自治区, the country). A US or Austrian state ends in
// 州.
const READ = /[一-龥]{2,}(省|自治区|市|自治州|特别行政区|盟|地区)|州/;

export const shortAddress = (address: string): string => {
  // an old Keep address, with its coordinates
  if (address.includes("'latitude'")) return address;
  const parts = address.split(', ');
  return parts
    .filter((part, i) => i === parts.length - 1 || READ.test(part))
    .join(', ');
};

// What the list's search finds an activity by from its address: all of it
// but a postcode or a house number, a part that is only digits.
//   星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 310002, 中国
//   → 星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 中国
export const searchAddress = (address: string): string => {
  if (address.includes("'latitude'")) return address;
  return address
    .split(', ')
    .filter((part) => !/^\d+$/.test(part))
    .join(', ');
};
