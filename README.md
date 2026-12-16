# SunPanel-Edgeone

**Sun-Panel 的 EdgeOne Makers 适配实验项目**（v0.1.0）。

当前仓库提供完整源码包。由于源码包以 Git 二进制分片方式存放，请先下载下列 7 个分片并按顺序合并。

## 获取源码

下载以下文件（点击文件后选择 Raw / Download）：

- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part00`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part01`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part02`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part03`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part04`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part05`
- `SunPanel-Edgeone-source-v0.1.0.tar.gz.part06`

将它们放在同一目录中，然后执行：

```bash
cat SunPanel-Edgeone-source-v0.1.0.tar.gz.part00 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part01 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part02 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part03 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part04 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part05 \
    SunPanel-Edgeone-source-v0.1.0.tar.gz.part06 \
    > SunPanel-Edgeone-source-v0.1.0.tar.gz

tar -xzf SunPanel-Edgeone-source-v0.1.0.tar.gz
cd SunPanel-Edgeone
```

## 本地检查

需要 Node.js 20.18 或更高版本。

```bash
npm install
npm run check
npm run build
```

## EdgeOne 部署说明

解压源码后，阅读 `docs/EDGEONE-SETUP.zh-CN.md`，按说明配置 Makers PostgreSQL、Blob 和环境变量，再进行部署。

## 当前范围与注意事项

这是一个**可继续开发的 v0.1 核心移植版本**，不是对原 Sun-Panel 全部功能的完整复刻。认证、API 核心、数据库结构/访问层、文件存储适配和基础管理界面已建立；原项目完整 Vue 前端、部分管理功能及真实 EdgeOne 线上联调仍需继续完善。

本地验证结果：
- `npm run check`：通过
- `npm run build`：通过

尚未完成真实 EdgeOne Makers PostgreSQL / Blob / Cloud Functions 生产环境联调。请先在测试环境部署并验证，不要直接用于存放重要数据。

## License

MIT。原项目及相关版权说明请见源码包内的 `LICENSE` 文件。
