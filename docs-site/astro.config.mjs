import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import { ragInkDark, ragInkLight } from './ec-themes.mjs';
import remarkMermaidPele from './remark-mermaid-pele.mjs';

const SITE_URL = 'https://dominion-academy.github.io';
const BASE = '/System-One-Models';

export default defineConfig({
  site: SITE_URL,
  base: BASE,
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMermaidPele],
    }),
  },
  integrations: [
    sitemap({
      i18n: {
        defaultLocale: 'root',
        locales: { root: 'en', ru: 'ru' },
      },
      serialize(item) {
        const links = item.links ?? [];
        const english = links.find((link) => link.lang === 'en');
        if (english) {
          item.links = [
            ...links.filter((link) => link.lang !== 'x-default'),
            { lang: 'x-default', url: english.url },
          ];
        }
        return item;
      },
    }),
    starlight({
      title: 'System One Models',
      favicon: '/favicon.svg',
      routeMiddleware: './src/routeData.ts',
      customCss: ['./src/styles/custom.css'],
      components: {
        Hero: './src/components/Hero.astro',
      },
      expressiveCode: {
        themes: [ragInkDark, ragInkLight],
        useStarlightUiThemeColors: false,
      },
      head: [
        {
          tag: 'meta',
          attrs: {
            property: 'og:image',
            content: `${SITE_URL}${BASE}/og.png`,
          },
        },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:alt',
            content: 'System One Models: Jev, Kev, Laya — an engraved squid beside the course title',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:image',
            content: `${SITE_URL}${BASE}/og.png`,
          },
        },
      ],
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        ru: { label: 'Русский', lang: 'ru' },
      },
      plugins: [starlightLinksValidator({ errorOnRelativeLinks: false })],
      sidebar: [
        {
          label: 'Start here',
          translations: { ru: 'С чего начать' },
          items: ['what-is-system-one', 'quickstart'],
        },
        {
          label: 'Core ideas',
          translations: { ru: 'Основы' },
          items: ['questions', 'ticket-triage'],
        },
        {
          label: 'Local models',
          translations: { ru: 'Локальные модели' },
          items: ['local-models', 'runtimes', 'finetuning'],
        },
        {
          label: 'Evaluation and calibration',
          translations: { ru: 'Оценка и калибровка' },
          items: ['calibration', 'thresholds', 'weaknesses-and-benchmarks'],
        },
        {
          label: 'System design',
          translations: { ru: 'System design' },
          items: ['patterns'],
        },
        {
          label: 'Production',
          translations: { ru: 'Production' },
          items: [
            'production',
            'production/questions-and-types',
            'production/reliability',
            'production/observability-and-cost',
          ],
        },
        {
          label: 'Practice',
          translations: { ru: 'Практика' },
          items: ['ticketdesk-app', 'final-project'],
        },
      ],
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/Dominion-Academy/System-One-Models',
        },
      ],
    }),
  ],
});
