// a prefecture's short name, as the pages show it: 成都市 → 成都,
// 伊犁哈萨克自治州 → 伊犁州, 阿坝藏族羌族自治州 → 阿坝州; any other name as it is
const PEOPLES =
  /(哈萨克|蒙古|柯尔克孜|白族|彝族|藏族|回族|苗族|侗族|傣族|壮族|羌族|土家族|哈尼族|景颇族|布依族|朝鲜族|傈僳族)+$/;
export const cityName = (name: string) =>
  name.endsWith('自治州')
    ? `${name.slice(0, -3).replace(PEOPLES, '')}州`
    : name.replace(/(市|地区)$/, '');
