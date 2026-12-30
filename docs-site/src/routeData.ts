import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const site = context.site;
  if (!site) return;

  const siteName = route.siteTitle;
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
  const canonical = new URL(context.url.pathname, site).href;
  const homeUrl = new URL(`${base}/`, site).href;
  const normalizedPath = context.url.pathname.replace(/\/+$/, '');
  const isHome = normalizedPath === base || normalizedPath === `${base}/ru`;
  const description = route.entry.data.description;

  const structuredData = isHome
    ? {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: siteName,
        url: canonical,
        inLanguage: route.lang,
        ...(description ? { description } : {}),
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: route.entry.data.title,
        ...(description ? { description } : {}),
        inLanguage: route.lang,
        url: canonical,
        isPartOf: { '@type': 'WebSite', name: siteName, url: homeUrl },
      };

  route.head.push({
    tag: 'script',
    attrs: { type: 'application/ld+json' },
    content: JSON.stringify(structuredData),
  });
});
