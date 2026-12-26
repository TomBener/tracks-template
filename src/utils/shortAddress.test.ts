import { describe, expect, it } from 'vitest';
import { searchAddress, shortAddress } from './shortAddress';

describe('shortAddress', () => {
  it('keeps the city, the province and the country in China', () => {
    expect(
      shortAddress(
        '星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 310002, 中国'
      )
    ).toBe('杭州市, 浙江省, 中国');
    expect(shortAddress('武侯区, 成都市, 四川省, 中国')).toBe(
      '成都市, 四川省, 中国'
    );
  });

  it('keeps the state and the country abroad', () => {
    expect(
      shortAddress(
        'Boylston Street, Back Bay, Boston, Suffolk County, 马萨诸塞州;麻薩諸塞州;麻省, 02116, 美国;美國'
      )
    ).toBe('马萨诸塞州;麻薩諸塞州;麻省, 美国;美國');
    expect(
      shortAddress(
        'Marienplatz, Altstadt-Lehel, München, 巴伐利亚州, 80331, 德国'
      )
    ).toBe('巴伐利亚州, 德国');
  });

  it('leaves an address with coordinates whole', () => {
    const keep =
      "{'country': '中国', 'latitude': 30.27, 'longitude': 120.15}, 杭州市";
    expect(shortAddress(keep)).toBe(keep);
  });

  it('keeps all but the postcode for the search', () => {
    expect(
      searchAddress(
        '星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 310002, 中国'
      )
    ).toBe('星巴克, 南山路, 清波街道, 上城区, 杭州市, 浙江省, 中国');
    expect(
      searchAddress('Boylston Street, Back Bay, Boston, 麻省, 02116, 美国')
    ).toBe('Boylston Street, Back Bay, Boston, 麻省, 美国');
  });
});
