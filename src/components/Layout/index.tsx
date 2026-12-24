import React from 'react';
import Header from '@/components/Header';

/**
 * The page shell: header plus content. `fill` is the map page, and the
 * travel page laid out as it is: on a wide screen the map fills the window
 * and the header is the top of the panel that floats over it. Otherwise the
 * page scrolls as usual, under a header across its top.
 */
const Layout = ({
  children,
  fill = false,
}: React.PropsWithChildren<{ fill?: boolean }>) => {
  return (
    <div
      className={`relative flex flex-col ${
        fill ? 'min-h-dvh lg:h-dvh lg:overflow-hidden' : 'min-h-dvh'
      }`}
    >
      <Header floating={fill} />
      <main className="flex min-h-0 flex-1 flex-col">{children}</main>
    </div>
  );
};

export default Layout;
