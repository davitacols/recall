import React, { lazy, Suspense } from "react";
import { useDocsDrawer } from "./DocsDrawerContext";

export { DocsDrawerProvider, useDocsDrawer, DOCS_DRAWER_SHORTCUT_HINT } from "./DocsDrawerContext";

const Drawer = lazy(() => import("./DocsDrawer"));

export function DocsDrawer() {
  const { isOpen } = useDocsDrawer();
  if (!isOpen) return null;

  return (
    <Suspense fallback={null}>
      <Drawer />
    </Suspense>
  );
}
