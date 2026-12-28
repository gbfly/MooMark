# Watermarker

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

## 部署到 Cloudflare Pages

连接仓库后使用以下构建配置：

- **Framework preset**：`Vite`
- **Build command**：`pnpm build`
- **Build output directory**：`dist`

`public/_headers` 已包含基础安全响应头，Cloudflare Pages 会自动生效。
