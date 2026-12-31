# MooMark 哞印

纯前端图片平铺水印工具，所有渲染与导出均在浏览器本地 Canvas 2D 完成，图片不会上传到任何服务器。可直接部署到 Cloudflare Pages 等静态托管平台。

## 功能

- 支持点击选择、拖拽上传和 `Ctrl+V` 粘贴图片（`PNG` / `JPG` / `JPEG`）。
- 实时预览平铺文字水印，支持调整文字、字号、透明度、旋转角度和颜色。
- 平铺密度根据画布尺寸自动适配，导出时保留原图分辨率与格式。
- 零额外运行时依赖，单张直接下载，多张逐个触发浏览器下载并自动避开重名。

## 本地开发

```bash
pnpm install
pnpm dev
```

## 常用检查

```bash
pnpm lint
pnpm test
pnpm build
pnpm preview
```

## 部署到 Cloudflare Workers Static Assets（自定义域名 `mark.example.com`）

本项目统一采用 **Cloudflare Workers 静态资产（Static Assets）** 部署流，与 `wrangler.jsonc` 配置一致。

### 1. 创建 Worker 并连接 Git 仓库

1. 登录 Cloudflare Dashboard，进入 **Workers & Pages** → **Create** → **Connect to Git**。
2. 选择本仓库，配置构建与部署命令：
   - **Build command**：`pnpm run build`
   - **Deploy command**：`npx wrangler deploy`
   - **Environment variables（可选）**：`NODE_VERSION = 22`，如平台提示 Corepack 可按需设置 `COREPACK_ENABLE_STRICT = 0`。
3. 保存并触发首次部署。`wrangler.jsonc`（`name: "moomark"`、`assets.directory: "./dist"`、`not_found_handling: "single-page-application"`）与 `public/_headers` 会自动生效。
4. **注意**：不要在 `public/_redirects` 添加 `/* /index.html 200` SPA 回退规则，以免与 `wrangler.jsonc` 的 `single-page-application` 模式冲突。

### 2. 绑定自定义域名 `mark.example.com`

前提：主域名 `example.com` 已接入当前 Cloudflare 账号的 DNS 托管。

进入该 Worker 项目的 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**，输入 `mark.example.com` 并保存；Cloudflare 会自动配置路由与 SSL/TLS 证书，等待状态变为 `Active` 即可通过 `https://mark.example.com` 访问。
