import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import gibbonCss from "../gibbon/styles/index.css?url";

// The messenger uses localStorage, WebSockets and window APIs, so it renders only in the browser.
const GibbonApp = lazy(() => import("../gibbon/App"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "GibbonChat — мессенджер" },
      { name: "description", content: "GibbonChat — мессенджер в атмосфере тропических джунглей" },
      { property: "og:title", content: "GibbonChat — мессенджер" },
      { property: "og:description", content: "GibbonChat — мессенджер в атмосфере тропических джунглей" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;700&family=Fraunces:wght@600&display=swap",
      },
      { rel: "stylesheet", href: gibbonCss },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div id="root">
      <ClientOnly fallback={null}>
        <Suspense fallback={null}>
          <GibbonApp />
        </Suspense>
      </ClientOnly>
    </div>
  );
}
