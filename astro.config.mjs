import { defineConfig } from 'astro/config';
import {remarkPublicInline} from './src/lib/public-inline-images.mjs';
export default defineConfig({
  output: 'static',
  markdown: {remarkPlugins:[remarkPublicInline]},
  compressHTML: true, // preserve Astro 6 whitespace behaviour
  trailingSlash: 'always',
});
