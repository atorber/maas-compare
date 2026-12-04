import type { NextConfig } from 'next';

/**
 * 静态导出：部署到 GitHub Pages / 任意静态托管。
 * NEXT_PUBLIC_BASE_PATH 用于 GitHub Pages 项目页（https://<user>.github.io/<repo>），
 * 在 GitHub Actions 中自动注入为 `/${{ github.event.repository.name }}`；用户页或自定义域名留空。
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const nextConfig: NextConfig = {
  output: 'export',
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  // 构建期由 scripts/export-static.ts 生成 data/export/*.json，这里禁用 Next 对 data/ 的追踪干扰
  outputFileTracingRoot: import.meta.dirname,
};

export default nextConfig;
