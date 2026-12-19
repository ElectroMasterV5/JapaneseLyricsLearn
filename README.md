<div align="center">

# 假名歌词本 · KanaLyric

**在国内 KTV 点日文歌，前奏一响，怎么又没标假名？**

为了少唱几句「啦啦啦」，就做了这本假名歌词本。🎤

汉字上方看假名，逐句对照中文和罗马音。横过手机，下一句提前出现在屏幕另一侧。

[![下载 APK](https://img.shields.io/badge/下载_APK-v1.7-10b981?style=for-the-badge&logo=android&logoColor=white)](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/releases/download/v1.7/KanaLyric-QQMusic-v1.7.apk)
![Android 8.0 及以上](https://img.shields.io/badge/Android-8.0%2B-334155?style=for-the-badge)
[![Android 构建](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/actions/workflows/build-apk.yml/badge.svg)](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/actions/workflows/build-apk.yml)

[版本更新](#版本更新) · [平台支持](#平台支持) · [开始跟唱](#开始跟唱) · [离线练习](#离线练习) · [常见问题](#常见问题) · [开发与构建](CONTRIBUTING.md) · [贡献者](#贡献者)

<img src="docs/images/ktv.png" width="900" alt="横屏 KTV 模式，左上当前句随时间变为琥珀金，右下预告下一句">

</div>

## 版本更新

[下载 v1.7 APK](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/releases/download/v1.7/KanaLyric-QQMusic-v1.7.apk) · [查看发布说明](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/releases/tag/v1.7)

### v1.7 · KTV 逐字跟唱

- **长音慢慢唱，停顿等一等。** 有逐字时间的句子会按字词的起止时间变色。进度条旁显示「逐字」或「估算」，缺少时间标记时按假名读音和标点估算。
- **旧歌单也能用。** 联网打开 KTV，应用会尝试从网易云匹配同一录音的逐字时间，保留原文、翻译和手动改音。匹配成功后，断网也能用。
- 在「Aa / 声纹」里查看匹配句数。想重新查询时，点「重抓」。

### v1.6 · 整曲声纹与离线识曲

- **从副歌开始也能认。** 联网识曲后，应用会尝试查找并核对完整音源。缓存成功后，同一录音换个位置播放，首页和歌词页都能优先在本机识别、对轨。
- **出门前一次备好。** 在歌单点「联网缓存整曲声纹」批量处理，也可以只更新某一首。已缓存的曲目会自动跳过。
- **没有公开完整版？** 在「Aa / 声纹」里选「听完整首」，确认后从头外放，也可以选择本地音频。应用只保存声纹，不保留录音或完整音频。

## 平台支持

| 平台 | 搜索与单曲 | 歌单导入与同步 |
| --- | --- | --- |
| QQ 音乐 | 搜索歌曲，读取原文、演唱假名与翻译 | 歌单链接、ID 或 QQ 账号 |
| 网易云音乐 | 搜索或粘贴 music.163.com 单曲链接，优先读取网易云歌词 | 公开歌单完整链接，以实际返回的曲目为准 |
| Apple Music | 搜索日本区曲库，或粘贴带地区的单曲链接 | 公开目录歌单，需要 Developer Token |
| Spotify | 粘贴 open.spotify.com 单曲链接，按标题手选歌词版本。曲库搜索需要 Access Token | 完整歌单链接，需要有读取权限的 Access Token |

Apple Music 和 Spotify 曲目按歌名、歌手和可用的时长信息匹配 QQ 音乐歌词。网易云缺少歌词时也会尝试匹配。不同录音版本可能无法匹配，受地区或权限限制的歌单可能只返回部分歌曲。

**验证范围** · 已联网验证网易云搜索、歌词和歌单同步，Apple Music 搜索与歌词匹配，以及 Spotify 单曲链接解析。需要令牌的功能已通过模拟响应测试，尚未使用真实授权账号验证。

**平台授权**可在「歌单链接」中展开。请使用自己已有的 [Apple Music 开发者令牌](https://developer.apple.com/documentation/applemusicapi) 或 [Spotify 访问令牌](https://developer.spotify.com/documentation/web-api/concepts/authorization)，不要输入客户端密钥或私钥。令牌仅保存在本次运行的内存中，不写入本地备份。浏览器预览时请求通过本地开发代理转发，请仅在可信环境下使用。

## 开始跟唱

1. **选一首歌。** [下载 v1.7 安装包](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/releases/download/v1.7/KanaLyric-QQMusic-v1.7.apk) 后，在「搜索歌曲」中选择平台，输入歌名或歌手。要导入整张歌单，请在「歌单链接」中粘贴完整分享网址。
2. **先读一遍。** 打开「假名注音」「中文译文」或「罗马音」。遇到特殊唱法，点汉字修改读音，可只改一处，也可应用到整首歌。
3. **跟着音乐唱。** 点歌词页右上角的平台按钮，在对应应用或浏览器中打开歌曲。点歌词左侧的时间戳从某句开始，或在外放音乐时点「听音对轨」。底部按钮可调整跟读速度和前后半秒的偏差。
4. **切到 KTV。** 两行歌词交替更新，唱完的一行换成下一句。在「Aa / 声纹」里挑选六种跟唱颜色、三种阅读背景，调整字号和行距。横屏时请开启系统自动旋转。

| 逐句跟读 | 字号与配色 | 歌单与声纹 |
| :---: | :---: | :---: |
| ![日文假名、罗马音和中文译文](docs/images/reader.png) | ![六种跟唱颜色和三种背景](docs/images/settings.png) | ![批量缓存和单曲更新入口](docs/images/playlist.png) |

*截图使用演示曲目，部分按钮名称与最新版略有不同。*

## 离线练习

建议在 Wi-Fi 下提前缓存。**歌词和声纹需要分别保存**，歌词用于离线阅读，声纹用于识别歌曲和定位进度。联网识曲后，应用会用时长和现场听到的声音校验网易云公开音源。只有试听片段或录音版本不符时，不会写入整曲声纹。

| 想做什么 | 操作 |
| --- | --- |
| 没有网络也能看歌词 | 打开歌单，点「一键离线保存整单假名+翻译」。已缓存的歌曲可以直接打开。 |
| 给歌单提前建库 | 在歌单中点「联网缓存整曲声纹」。自动跳过已缓存的歌曲，也可点单曲旁的「更新声纹」。 |
| 没有公开整曲音源 | 在「Aa / 声纹」点「听完整首」，确认后从头开始外放，保持前台。仅支持有时长信息且超过 30 秒、不超过 10 分钟的歌曲。也可选用本地音频。 |
| 换手机或重新安装 | 在首页点「Cookie」或「已登录」，导出离线备份 JSON。在新设备的同一位置恢复。 |

## 常见问题

**为什么歌词在动，听不到音乐？**

「播放跟读」控制歌词时间轴。音乐由 QQ 音乐或其他播放器播放。导入音频只提取声纹，应用不会额外保存整首音频。

**KTV 的「逐字」和「估算」有什么区别？**

进度条旁的提示对应当前这一句，同一首歌里也可能出现两种情况。

- **逐字**：颜色按字词的起止时间推进，遇到停顿会等待下一次起唱。多个字共用一个时间标记时，在该词内插值。
- **估算**：缺少时间数据或歌词对不上时，根据假名读音和标点分配时间，不保证与原唱完全同步。

外部播放器暂停或跳转后，需要重新听音对轨或手动调整时间轴。

**假名和翻译从哪里来？**

优先采用 QQ 音乐歌词中的演唱假名，缺少时用内置 kuromoji 词典辅助注音。中文翻译取决于曲目提供的数据。人名、特殊读法和多音字可能需要手动校对。

**哪些功能会联网？**

搜索和导入会访问对应平台。跨平台匹配歌词时，歌曲名和歌手名会发送到 QQ 音乐，查询逐字时间会使用网易云。登录信息保存在设备上，访问需要登录的内容时会用于 QQ 音乐请求。本地未命中时，在线识别会向 Shazam 发送音频指纹。整曲缓存会向网易云请求曲目信息和可用的完整音频。「听完整首」的录音仅在本机处理。需要完全离线时，可提前缓存并关闭网络。

<details>
<summary><b>安装包校验与更新注意事项</b></summary>

[GitHub Releases](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/releases) 提供适用于 Android 8.0 及以上的调试签名 APK。v1.7 与 v1.5、v1.6 签名一致，可覆盖安装。v1.7 安装包的 SHA-256 为

```text
f1bcb901b813cc2af1eeba3396ea2c457f41200adf783bda5b1df0c042d0212b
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
