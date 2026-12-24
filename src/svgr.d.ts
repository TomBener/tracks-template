// vite.config.ts runs vite-plugin-svgr on every '*.svg' with exportType
// 'named' / namedExport 'ReactComponent', so the module only exports the
// component. vite/client already declares the default URL export for
// '*.svg'; redeclaring it here would be a duplicate identifier and would
// promise an export svgr never emits.
declare module '*.svg' {
  import type { FC, SVGProps } from 'react';
  export const ReactComponent: FC<SVGProps<SVGSVGElement>>;
}
