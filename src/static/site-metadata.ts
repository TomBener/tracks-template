import { t } from '@/utils/const';

interface ISiteMetadataResult {
  siteTitle: string;
  siteUrl: string;
  logo: string;
  /** the site's two parts: the activities, seen on the map or summed up,
   * and the journeys between cities */
  navLinks: {
    name: string;
    url?: string;
    views?: { name: string; url: string }[];
  }[];
}

const data: ISiteMetadataResult = {
  siteTitle: t('轨迹', 'Tracks'),
  siteUrl: 'https://example.com',
  // the site icon, from public/images
  logo: `${import.meta.env.BASE_URL}images/favicon.svg`,
  // router paths: the router adds the base path
  navLinks: [
    {
      name: t('运动', 'Activities'),
      views: [
        { name: t('地图', 'Map'), url: '/' },
        { name: t('统计', 'Stats'), url: '/summary' },
      ],
    },
    {
      name: t('旅程', 'Travel'),
      views: [
        { name: t('地图', 'Map'), url: '/travel' },
        { name: t('统计', 'Stats'), url: '/travel/summary' },
      ],
    },
  ],
};

export default data;
