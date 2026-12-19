# 参与假名歌词本开发

## 反馈问题

请在 [Issues](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/issues/new/choose) 中说明应用版本、设备和 Android 版本、操作步骤、预期与实际结果。布局问题请注明横竖屏及字体大小。反馈注音问题时，提供必要的短句和预期读音即可。

公开提交前请遮挡账号、头像、私人歌单和本机路径。请勿上传 Cookie、登录凭据、完整备份、签名文件或无权公开的音频。

## 本地运行

准备 Node.js 24 和 npm。在仓库根目录执行

```sh
npm ci
npm run dev
```

浏览器预览使用 Vite 开发代理。原生文件选择、麦克风权限和 QQ 音乐跳转建议在 Android 设备上复核。

## 验证改动

```sh
npm run lint -- src
npm test
npm run build
```

部分集成测试会访问 QQ 音乐等外部服务。只检查时间轴和文件名匹配时，可运行 `npm test -- src/__tests__/karaokeAndFingerprints.test.ts`。

## 构建 Android 调试包

安装 JDK 21 和 Android SDK 37，配置 Android SDK 路径。前端有改动时先重新同步资源。

```sh
npm run cap:sync
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Windows PowerShell 请将 Gradle 命令换为 `.\gradlew.bat assembleDebug`。也可以从 [GitHub Actions](https://github.com/ElectroMasterV5/JapaneseLyricsLearn/actions/workflows/build-apk.yml) 查看构建结果。签名不同的调试包无法相互覆盖，重装前请先导出备份。

## 提交改动

- 从 `main` 创建分支，一次提交聚焦一个问题。
- 在拉取请求中说明改动目的、验证方式和已知限制。界面改动欢迎附上使用演示数据的横竖屏截图。
- 新增设置时请为旧版数据提供默认值。修改歌词时间轴时，检查前奏、跳转、暂停和末句。
- 请勿提交本机 SDK 配置、生成的构建目录或测试用个人数据。
