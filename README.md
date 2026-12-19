<div align="center">

# 假名歌词本 · KanaLyric

**看懂日语歌词，跟着原唱练习。**

汉字上方看假名，逐句对照中文和罗马音。横过手机，下一句提前出现在屏幕另一侧。

[![下载 APK](https://img.shields.io/badge/下载_APK-v1.2-10b981?style=for-the-badge&logo=android&logoColor=white)](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/raw/refs/heads/main/KanaLyric-QQMusic-v1.2.apk)
![Android 8.0 及以上](https://img.shields.io/badge/Android-8.0%2B-334155?style=for-the-badge)
[![Android 构建](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/actions/workflows/build-apk.yml/badge.svg)](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/actions/workflows/build-apk.yml)

[开始跟唱](#开始跟唱) · [离线练习](#离线练习) · [常见问题](#常见问题) · [开发与构建](CONTRIBUTING.md) · [贡献者](#贡献者)

<img src="docs/images/ktv.png" width="900" alt="横屏 KTV 模式，左上当前句随时间变为琥珀金，右下预告下一句">

</div>

## 开始跟唱

1. **选一首歌。** [下载 v1.2 安装包](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/raw/refs/heads/main/KanaLyric-QQMusic-v1.2.apk) 后打开应用，搜索歌名、歌手，或粘贴 QQ 音乐歌单链接。第一次使用也可以在「歌单链接」中试用日漫歌单示例。
2. **先读一遍。** 打开「假名注音」「中文译文」或「罗马音」。遇到特殊唱法，点汉字修改读音，可只改一处，也可应用到整首歌。
3. **跟着音乐唱。** 用 QQ 音乐或其他播放器播放歌曲。点歌词左侧的时间戳从某句开始，或在外放音乐时点「听音对轨」。底部按钮可调整跟读速度和前后半秒的偏差。
4. **切到 KTV。** 两行歌词交替更新，唱完的一行换成下一句。在「Aa / 声纹」里挑选六种跟唱颜色、三种阅读背景，调整字号和行距。横屏时请开启系统自动旋转。

| 逐句跟读 | 字号与配色 | 歌单与声纹 |
| :---: | :---: | :---: |
| ![日文假名、罗马音和中文译文](docs/images/reader.png) | ![六种跟唱颜色和三种背景](docs/images/settings.png) | ![批量缓存和单曲更新入口](docs/images/playlist.png) |

*截图取自应用的浏览器预览，曲目和歌词为演示用例。*

## 离线练习

| 想做什么 | 操作 |
| --- | --- |
| 没有网络也能看歌词 | 打开歌单，点「一键离线保存整单假名+翻译」。已缓存的歌曲可以直接打开。 |
| 跟着外放音乐自动找进度 | 在歌单中选「批量缓存声纹」，多选本地音频，核对文件名对应的歌曲后保存。歌词页会优先在本机匹配。 |
| 换成现场版或其他音源 | 点歌曲旁的「更新声纹」，选择对应版本的文件。批量导入默认跳过已有声纹。 |
| 换手机或重新安装 | 在首页点「Cookie」或「已登录」，导出离线备份 JSON。在新设备的同一位置恢复。 |

## 常见问题

**为什么歌词在动，听不到音乐？**

「播放跟读」控制歌词时间轴。音乐由 QQ 音乐或其他播放器播放。导入音频只提取声纹，应用不会额外保存整首音频。

**为什么有时歌词变色与发音不完全同步？**

应用根据相邻两句的起始时间估算句内进度。遇到长音、停顿或间奏时可能有偏差。点击时间戳可以重新定位，整首偏快或偏慢时可以用半秒按钮微调。

**假名和翻译从哪里来？**

优先采用 QQ 音乐歌词中的演唱假名，缺少时用内置 kuromoji 词典辅助注音。中文翻译取决于曲目提供的数据。人名、特殊读法和多音字可能需要手动校对。

**哪些功能会联网？**

搜索、导入歌单和获取歌词会访问 QQ 音乐。登录信息保存在设备上，访问需要登录的内容时会用于 QQ 音乐请求。首页听歌识曲和歌词页本地匹配失败后的在线识别会向 Shazam 发送音频指纹。需要完全离线时，可提前缓存并关闭网络。

<details>
<summary><b>安装包校验与更新注意事项</b></summary>

仓库提供 Android 8.0 及以上的调试签名 APK。v1.2 文件的 SHA-256 为

```text
03e929942148e3f32a6a8763c4ef959790c92bca651d0723d92ac6572bd37c7e
```

更新前请先备份。自行编译或 GitHub Actions 生成的调试包可能使用不同签名，无法直接覆盖现有安装。请妥善保管备份，其中可能包含歌单、个人改音和声纹数据。

</details>

## 贡献者

感谢参与假名歌词本开发与完善的 AI 编程助手。

| 贡献者 | 参与方式 |
| --- | --- |
| **Codex** · OpenAI | 协助实现 KTV 跟唱、声纹批量缓存、歌词配色，验证功能并整理项目文档。 |
| **Gemini** · Google | 参与项目开发，提供 AI 编程辅助。 |

感谢 kuromoji、React、Capacitor 等开源项目。欢迎[反馈问题或提出建议](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/issues/new/choose)，提交代码前请阅读[贡献指南](CONTRIBUTING.md)。
