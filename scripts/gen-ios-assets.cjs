#!/usr/bin/env node
/**
 * 生成 iOS 图标与启动图（AppIcon.appiconset / Splash.imageset）。
 *
 * 为什么要有这个脚本：
 *   · npx cap add ios 只给出 Capacitor 模板的默认图标（一个蓝色 C），
 *     直接提审等于把别人的图标发到 App Store —— 必须换成品牌图标；
 *   · App Store 硬性要求：App 图标必须**不含透明通道**（带 alpha 的 PNG 会被
 *     App Store Connect 直接拒收，报 Invalid App Store Icon ... can't be
 *     transparent nor contain an alpha channel）。这里统一 flatten 到品牌底色；
 *   · 启动图要与 Android 同款：品牌暖米色 #FAF3E6 底 + 居中 logo，
 *     避免冷启动时 WebView 白底/黑底“闪一下”（与 capacitor.config 的
 *     backgroundColor 一起构成 启动图 → 壳 → 首帧 的同色过渡）。
 *
 * 修改品牌图后重跑：node scripts/gen-ios-assets.cjs
 * （源图：public/brand/logo.png，与 Android gen-icons.mjs / gen-splash.mjs 同源）
 */
const fs = require('fs')
const path = require('path')
const sharp = require('sharp')

const root = path.join(__dirname, '..')
const LOGO = path.join(root, 'public', 'brand', 'logo.png')
const ICON_DIR = path.join(root, 'ios', 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset')
const SPLASH_DIR = path.join(root, 'ios', 'App', 'App', 'Assets.xcassets', 'Splash.imageset')

/** 品牌暖米色：Android 启动图与图标卡片的底色（见 scripts/gen-icons.mjs 的 BRAND_BG） */
const BRAND_BG = '#FAF3E6'
/**
 * 图标取景：从源图中心裁 56% 再铺满 1024。
 *
 * 为什么不是"整张 logo.png 缩到图标里"：logo.png 是「白画布 + 居中奶油圆角卡片」的稿子，
 * 白画布与卡片底色只差几个色阶，任何按阈值找边界的做法都会把白边带进来 ——
 * 实测整张缩放到图标后，桌面上会看到一圈白环（真机装上极难看）。
 * 中心 56% 正好落在卡片内部（卡片约占源图 65% 宽），取到的是纯美术稿，
 * 由 iOS 自己套圆角遮罩，符合 iOS 图标"满幅"的惯例。
 */
const ICON_CROP_RATIO = 0.56
/** 启动图里 logo 占短边的比例（与 Android gen-splash.mjs 一致） */
const SPLASH_CONTENT_RATIO = 0.4
/** 启动图用源图前先裁掉 3% 白边（与 Android gen-app-icons.cjs 的 trim 一致），避免白圈 */
const EDGE_TRIM_RATIO = 0.03

/** 裁掉源图四周的白边，得到满幅的品牌稿（与 Android legacy 图标同源同裁法） */
async function trimmedArtwork() {
  const meta = await sharp(LOGO).metadata()
  const trim = Math.round(meta.width * EDGE_TRIM_RATIO)
  return sharp(LOGO)
    .extract({ left: trim, top: trim, width: meta.width - trim * 2, height: meta.height - trim * 2 })
    .png()
    .toBuffer()
}

async function makeIcon(size, outFile) {
  const meta = await sharp(LOGO).metadata()
  const crop = Math.round(meta.width * ICON_CROP_RATIO)
  const offset = Math.round((meta.width - crop) / 2)
  // 满幅图标：取卡片内部的美术稿铺满画布，圆角交给 iOS（不在图标里自己画圆角/留边框）
  await sharp(LOGO)
    .extract({ left: offset, top: offset, width: crop, height: crop })
    .resize(size, size, { fit: 'cover' })
    // flatten 铺平透明像素 + removeAlpha 彻底去掉 alpha 通道：
    // App Store Connect 校验的是「文件里有没有 alpha 通道」，只 flatten 仍会保留 4 通道而被拒。
    .flatten({ background: BRAND_BG })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(outFile)
  return outFile
}

async function makeSplash(size, outFile) {
  const inner = Math.round(size * SPLASH_CONTENT_RATIO)
  const logo = await sharp(await trimmedArtwork())
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
  await sharp({ create: { width: size, height: size, channels: 4, background: BRAND_BG } })
    .composite([{ input: logo, gravity: 'center' }])
    .flatten({ background: BRAND_BG })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(outFile)
  return outFile
}

async function main() {
  if (!fs.existsSync(LOGO)) {
    console.error('[gen-ios-assets] 缺少源图 public/brand/logo.png')
    process.exit(1)
  }
  if (!fs.existsSync(ICON_DIR)) {
    // 还没跑过 npx cap add ios：提示而不是报错（CI 只在 macOS 上建工程）
    console.warn('[gen-ios-assets] 未找到 ios/ 工程，先执行：npx cap add ios')
    process.exit(0)
  }

  const outputs = []
  // 1024×1024 单尺寸通用图标（Xcode 13+ 只需 @2x 一个文件，名称保持模板约定）
  outputs.push(await makeIcon(1024, path.join(ICON_DIR, 'AppIcon-512@2x.png')))

  // 启动图：模板固定三个 scale 文件，内容一致（LaunchScreen 用 scaleAspectFill 铺满）
  for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
    outputs.push(await makeSplash(2732, path.join(SPLASH_DIR, name)))
  }

  for (const file of outputs) {
    const { size } = fs.statSync(file)
    console.log('[gen-ios-assets] ' + path.relative(root, file) + '  ' + Math.round(size / 1024) + 'KB')
  }
  console.log('[gen-ios-assets] 完成：图标已 flatten（无 alpha），启动图统一品牌底色 ' + BRAND_BG)
}

main().catch((error) => {
  console.error('[gen-ios-assets] 失败：', error)
  process.exit(1)
})
