import { Link, useLocation } from 'react-router';
import Layout from '@/components/Layout';
import { t } from '@/utils/const';

const NotFoundPage = () => {
  // keep ?lang= on the way back
  const { search } = useLocation();
  return (
    <Layout>
      <div className="mx-auto w-full max-w-6xl px-4 pt-10 pb-20 lg:px-5 lg:pt-14">
        <p className="eyebrow">{t('页面不存在', 'Page not found')}</p>
        <h1 className="mt-3 text-[clamp(4rem,17vw,8.5rem)] leading-[0.88] font-bold tracking-[-0.035em] [font-stretch:112%]">
          404
        </h1>
        <p className="mt-8 border-t border-line pt-5 text-muted">
          {t('这个地址下没有内容。', 'There is nothing at this address.')}{' '}
          <Link
            to={{ pathname: '/', search }}
            className="font-semibold text-brand hover:text-brand-strong"
          >
            {t('回到地图', 'Back to the map')}
          </Link>
        </p>
      </div>
    </Layout>
  );
};

export default NotFoundPage;
