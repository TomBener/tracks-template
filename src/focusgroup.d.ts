// focusgroup (src/hooks/useToolbar.ts) is newer than React's types: a
// string attribute React passes through as it is
import 'react';

declare module 'react' {
  // T: a merged interface must repeat React's type parameter as it is
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface HTMLAttributes<T> {
    focusgroup?: string;
  }
}
