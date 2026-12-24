import Layout from '@/components/Layout';
import { t } from '@/utils/const';

// shown when a page throws, most often because a tab left open across a
// redeploy asks for a chunk the new build no longer has
const ErrorPage = () => (
  <Layout>
    <div className="mx-auto w-full max-w-6xl px-4 py-16">
      <h1 className="text-4xl font-bold tracking-tight text-brand">
        {t('页面加载失败', 'This page failed to load')}
      </h1>
      <p className="mt-4 text-muted">
        {t('网站可能刚刚更新。', 'The site may have just been updated.')}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-6 rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-brand hover:text-brand"
      >
        {t('重新加载', 'Reload')}
      </button>
    </div>
  </Layout>
);

export default ErrorPage;
